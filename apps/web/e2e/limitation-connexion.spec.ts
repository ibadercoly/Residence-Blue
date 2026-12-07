import { ChildProcess, spawn } from 'child_process';
import * as path from 'path';
import { expect, test } from '@playwright/test';
import { createE2eUser, deleteE2eUsers } from './auth-e2e.helper';
import { execE2eNodeScript, getE2eDatabaseUrl, getE2eEnv } from './e2e-db.helper';

const repoRoot = path.resolve(__dirname, '../../..');
const LOCKOUT_API_PORT = '3019';
const LOCKOUT_WEB_PORT = '4219';
const LOCKOUT_BASE_URL = `http://127.0.0.1:${LOCKOUT_WEB_PORT}`;
const LOCKOUT_API_URL = `http://127.0.0.1:${LOCKOUT_API_PORT}`;

async function waitForHttpReady(url: string, timeoutMs = 45000): Promise<void> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Serveur en cours de démarrage
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Le serveur ${url} n’a pas répondu dans le délai imparti.`);
}

function clearBucketsForEmails(emails: string[]): void {
  const clean = emails.map((e) => e.trim().toLowerCase()).filter(Boolean);
  const script = `
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient();
    (async () => {
      await p.loginAttemptBucket.deleteMany({
        where: { OR: [{ email: { in: ${JSON.stringify(clean)} } }, { ipAddress: '127.0.0.1' }, { ipAddress: '::1' }] },
      }).catch(() => {});
      await p.$disconnect();
    })();
  `;
  execE2eNodeScript(script);
}

test.describe('Limitation des tentatives de connexion (E2E bout en bout avec blocage actif)', () => {
  let apiProc: ChildProcess | null = null;
  let webProc: ChildProcess | null = null;
  const createdEmails: string[] = [];

  test.beforeAll(async () => {
    const baseEnv = getE2eEnv();
    const apiEnv: NodeJS.ProcessEnv = {
      ...baseEnv,
      NODE_ENV: 'test',
      PORT: LOCKOUT_API_PORT,
      DATABASE_URL: getE2eDatabaseUrl(),
      AUTH_DISABLE_LOGIN_LOCKOUT: 'false',
      TRUSTED_PROXIES: '',
      COOKIE_SECURE: 'false',
      CORS_ORIGIN: `${LOCKOUT_BASE_URL},http://localhost:${LOCKOUT_WEB_PORT}`,
    };
    apiProc = spawn(process.execPath, ['apps/api/dist/main.js'], {
      cwd: repoRoot,
      env: apiEnv,
      stdio: 'ignore',
    });
    await waitForHttpReady(`${LOCKOUT_API_URL}/api/health`, 60000);

    webProc = spawn(process.execPath, ['scripts/serve-dist.mjs'], {
      cwd: repoRoot,
      env: {
        ...baseEnv,
        PORT: LOCKOUT_WEB_PORT,
        API_PORT: LOCKOUT_API_PORT,
      },
      stdio: 'ignore',
    });
    await waitForHttpReady(`${LOCKOUT_BASE_URL}/`, 30000);
  }, 90000);

  test.afterAll(() => {
    clearBucketsForEmails(createdEmails);
    deleteE2eUsers(createdEmails);
    if (webProc && !webProc.killed) {
      webProc.kill('SIGTERM');
    }
    if (apiProc && !apiProc.killed) {
      apiProc.kill('SIGTERM');
    }
  });

  test('avertissement après 3 échecs, blocage ciblé au 5e, autre compte sur même IP épargné et bouton Débloquer fonctionnel', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const alice = createE2eUser('RECEPTION');
    const bob = createE2eUser('RECEPTION');
    const dir = createE2eUser('DIRECTION');
    createdEmails.push(alice.email, bob.email, dir.email);
    clearBucketsForEmails([alice.email, bob.email, dir.email]);

    await page.goto(`${LOCKOUT_BASE_URL}/connexion`, { waitUntil: 'domcontentloaded' });
    await page.locator('#user-login').waitFor({ state: 'visible' });

    const errorBanner = page.locator('[data-test="error-banner"]');

    // Échecs 1 et 2 d'Alice -> "Identifiants incorrects."
    for (let i = 1; i <= 2; i++) {
      await expect(page.locator('#login-btn')).toBeEnabled({ timeout: 20000 });
      await page.locator('#user-login').fill(alice.email);
      await page.locator('#user-password').fill('MauvaisMotDePasse2026!');
      await page.locator('#login-btn').click();
      await expect(page.locator('#login-btn')).toBeEnabled({ timeout: 20000 });
      await expect(errorBanner).toBeVisible({ timeout: 10000 });
      await expect(errorBanner).toContainText('Identifiants incorrects.');
    }

    // 3e échec -> avertissement "Attention : il vous reste 2 essais."
    await page.locator('#user-login').fill(`  ${alice.email.toUpperCase()} `);
    await page.locator('#user-password').fill('MauvaisMotDePasse2026!');
    await page.locator('#login-btn').click();
    await expect(page.locator('#login-btn')).toBeEnabled({ timeout: 20000 });
    await expect(errorBanner).toContainText('Attention : il vous reste 2 essais.', { timeout: 10000 });

    // 4e échec -> "il vous reste 1 essai."
    await page.locator('#user-login').fill(alice.email);
    await page.locator('#user-password').fill('MauvaisMotDePasse2026!');
    await page.locator('#login-btn').click();
    await expect(page.locator('#login-btn')).toBeEnabled({ timeout: 20000 });
    await expect(errorBanner).toContainText('il vous reste 1 essai.', { timeout: 10000 });

    // 5e échec -> bloqué avec heure "Trop d'essais. Réessayez à HH:MM."
    await page.locator('#user-login').fill(alice.email);
    await page.locator('#user-password').fill('MauvaisMotDePasse2026!');
    await page.locator('#login-btn').click();
    await expect(page.locator('#login-btn')).toBeEnabled({ timeout: 20000 });
    await expect(errorBanner).toHaveText(/^Trop d'essais\. Réessayez à \d{2}:\d{2}\.$/, {
      timeout: 10000,
    });

    // Envoi d'un en-tête X-Forwarded-For falsifié : Alice reste bloquée
    const spoofRes = await page.request.post(`${LOCKOUT_API_URL}/api/auth/login`, {
      headers: { 'X-Forwarded-For': '198.51.100.222' },
      data: { login: alice.email, password: alice.password },
    });
    expect(spoofRes.status()).toBe(429);

    // Sur le même poste / même IP, Bob se connecte sans être affecté !
    await page.locator('#user-login').fill(bob.email);
    await page.locator('#user-password').fill(bob.password);
    await page.locator('#login-btn').click();
    await page.waitForURL('**/tableau-de-bord', { timeout: 30000, waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/tableau-de-bord/);

    // Bob (RECEPTION) ne peut pas appeler /debloquer -> 403
    const dirLoginApi = await page.request.post(`${LOCKOUT_API_URL}/api/auth/login`, {
      data: { login: dir.email, password: dir.password },
    });
    const dirAuth = await dirLoginApi.json();
    const bobLoginApi = await page.request.post(`${LOCKOUT_API_URL}/api/auth/login`, {
      data: { login: bob.email, password: bob.password },
    });
    const bobAuth = await bobLoginApi.json();

    const listRes = await page.request.get(`${LOCKOUT_API_URL}/api/administration/comptes`, {
      headers: { Authorization: `Bearer ${dirAuth.accessToken}` },
    });
    const accountsList = (await listRes.json()) as Array<{ id: string; email: string; isLocked?: boolean }>;
    const aliceCardData = accountsList.find((a) => a.email === alice.email);
    expect(aliceCardData?.isLocked).toBe(true);

    const forbiddenUnlock = await page.request.post(
      `${LOCKOUT_API_URL}/api/administration/comptes/${aliceCardData!.id}/debloquer`,
      { headers: { Authorization: `Bearer ${bobAuth.accessToken}` } },
    );
    expect(forbiddenUnlock.status()).toBe(403);

    // Se connecter en tant que Direction et cliquer sur "Débloquer" dans /administration
    await page.evaluate(() => {
      try {
        localStorage.clear();
        sessionStorage.clear();
      } catch {
        // Ignorer
      }
    });
    await page.goto(`${LOCKOUT_BASE_URL}/connexion`, { waitUntil: 'domcontentloaded' });
    await page.locator('#user-login').fill(dir.email);
    await page.locator('#user-password').fill(dir.password);
    await page.locator('#login-btn').click();
    await page.waitForURL('**/tableau-de-bord', { timeout: 30000, waitUntil: 'domcontentloaded' });

    await page.goto(`${LOCKOUT_BASE_URL}/administration`, { waitUntil: 'domcontentloaded' });
    const aliceCard = page.locator(`[data-testid="account-card-${alice.email}"]`);
    await expect(aliceCard).toBeVisible({ timeout: 20000 });
    await expect(aliceCard.locator('[data-testid="badge-locked-account"]')).toHaveText(/Bloqué/);

    const unlockBtn = aliceCard.locator(`[data-testid="btn-unlock-${aliceCardData!.id}"]`);
    await expect(unlockBtn).toBeVisible();
    await unlockBtn.click();

    await expect(page.locator('[data-testid="admin-feedback-banner"]')).toContainText('débloqué', {
      timeout: 15000,
    });
    await expect(aliceCard.locator('[data-testid="badge-locked-account"]')).toHaveCount(0);

    // Le compte directeur protégé n'a jamais de bouton Débloquer
    const protectedBadges = page.locator('[data-testid="badge-protected-director"]');
    await expect(protectedBadges).toHaveCount(1);

    // Alice peut maintenant se connecter à nouveau via /connexion
    await page.evaluate(() => {
      try {
        localStorage.clear();
        sessionStorage.clear();
      } catch {
        // Ignorer
      }
    });
    await page.goto(`${LOCKOUT_BASE_URL}/connexion`, { waitUntil: 'domcontentloaded' });
    await page.locator('#user-login').fill(alice.email);
    await page.locator('#user-password').fill(alice.password);
    await page.locator('#login-btn').click();
    await page.waitForURL('**/tableau-de-bord', { timeout: 30000, waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/tableau-de-bord/);
  });
});

import { test, expect } from '@playwright/test';
import { createE2eUser, deleteE2eUsers, getApiAuthHeaders, loginViaUi } from './auth-e2e.helper';
import { execE2eNodeScript } from './e2e-db.helper';

function runPrismaSnippet(js: string) {
  return execE2eNodeScript(js);
}

test.describe('Sécurité En Ligne — Vérifications Navigateur E2E', () => {
  const createdEmails: string[] = [];

  test.afterAll(() => {
    if (createdEmails.length > 0) {
      deleteE2eUsers(createdEmails);
    }
  });

  test('redirige toute route protégée vers /connexion sans authentification', async ({ page }) => {
    for (const protectedPath of ['/facturation', '/clients', '/tableau-de-bord', '/chambres']) {
      await page.goto(protectedPath);
      await page.waitForURL('**/connexion', { timeout: 25000 });
      expect(page.url()).toContain('/connexion');
    }
  });

  test('conserve le jeton en mémoire (aucun localStorage), rafraîchit par cookie httpOnly au rechargement et déconnecte proprement', async ({
    page,
    context,
  }) => {
    await page.goto('/connexion');
    await page.locator('#user-login').fill('fatou.ndiaye@residenceblue.sn');
    await page.locator('#user-password').fill('ThiesTeranga2024!');
    await page.locator('#login-btn').click();

    await page.waitForURL('**/tableau-de-bord', { timeout: 25000 });

    // 1. Aucun jeton dans localStorage ni sessionStorage
    const storageDump = await page.evaluate(() => ({
      localKeys: Object.keys(localStorage),
      sessionKeys: Object.keys(sessionStorage),
      authLegacy: localStorage.getItem('residence_blue_auth_session'),
    }));
    expect(storageDump.authLegacy).toBeNull();
    expect(storageDump.localKeys.join(',')).not.toMatch(/token|jwt|session|secret/i);
    expect(storageDump.sessionKeys.join(',')).not.toMatch(/token|jwt|session|secret/i);

    // 2. Cookie httpOnly présent côté navigateur (inaccessible en JS document.cookie)
    const cookies = await context.cookies();
    const refreshCookie = cookies.find((c) => c.name === 'rb_refresh_token');
    expect(refreshCookie).toBeDefined();
    expect(refreshCookie!.httpOnly).toBe(true);
    expect(refreshCookie!.sameSite).toBe('Strict');

    const docCookie = await page.evaluate(() => document.cookie);
    expect(docCookie).not.toContain('rb_refresh_token');

    // 3. Rechargement complet F5 -> session restaurée silencieusement par rotation de cookie
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForURL('**/tableau-de-bord', { timeout: 25000 });

    // 4. Déconnexion -> redirection /connexion et impossibilité d'accéder à /facturation
    await page.getByTestId('user-profile-dropdown-btn').click();
    await page.getByTestId('menu-logout-btn').click();
    await page.waitForURL('**/connexion', { timeout: 25000 });

    await page.goto('/facturation');
    await page.waitForURL('**/connexion', { timeout: 25000 });
  });

  test('connecte directement DIRECTION sans 2FA et affiche la liste des appareils dans ModalShell', async ({
    page,
  }) => {
    const uniqueEmail = `e2e.dir.${Date.now()}@residenceblue.sn`;
    const pwd = 'DirectionStrong2026#!';
    createdEmails.push(uniqueEmail);

    // Créer un utilisateur DIRECTION neuf en base avec argon2id
    runPrismaSnippet(`
      const argon2 = require('argon2');
      const { PrismaClient } = require('@prisma/client');
      const p = new PrismaClient();
      (async () => {
        const hash = await argon2.hash(${JSON.stringify(pwd)}, {
          type: argon2.argon2id,
          memoryCost: 19456,
          timeCost: 2,
          parallelism: 1,
        });
        await p.user.create({
          data: {
            email: ${JSON.stringify(uniqueEmail)},
            fullName: 'Directrice E2E',
            jobTitle: 'Directrice',
            role: 'DIRECTION',
            isActive: true,
            passwordHash: hash,
          },
        });
        await p.$disconnect();
      })();
    `);

    await page.goto('/connexion');
    await page.locator('#user-login').fill(uniqueEmail);
    await page.locator('#user-password').fill(pwd);
    await page.locator('#login-btn').click();

    await page.waitForURL('**/tableau-de-bord', { timeout: 25000 });

    // Modale Appareils connectés (ModalShellComponent) — visible pour DIRECTION / Admin
    await page.getByTestId('user-profile-dropdown-btn').click();
    await expect(page.getByTestId('menu-sessions-btn')).toBeVisible();
    await expect(page.getByTestId('menu-logout-btn')).toBeVisible();
    await page.getByTestId('menu-sessions-btn').click();
    await expect(page.getByTestId('sessions-modal')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('sessions-modal')).toContainText('Session actuelle');
  });

  test('masque « Appareils connectés » pour RECEPTION (desktop et mobile) et bloque GET /api/auth/sessions en 403', async ({
    page,
    request,
  }) => {
    const reception = createE2eUser('RECEPTION');
    createdEmails.push(reception.email);

    // 1. Vérification sécurité API directe : un employé RECEPTION reçoit 403 sur GET /api/auth/sessions
    const headers = await getApiAuthHeaders(request, reception.email, reception.password);
    const apiRes = await request.get('/api/auth/sessions', { headers });
    expect(apiRes.status()).toBe(403);

    // 2. Vérification UI Desktop : menu profil sans « Appareils connectés », déconnexion intacte
    await page.setViewportSize({ width: 1280, height: 800 });
    await loginViaUi(page, reception.email, reception.password);

    await page.getByTestId('user-profile-dropdown-btn').click();
    await expect(page.getByTestId('user-profile-dropdown')).toBeVisible();
    await expect(page.getByTestId('menu-logout-btn')).toBeVisible();
    await expect(page.getByTestId('menu-sessions-btn')).toHaveCount(0);
    await expect(page.getByTestId('user-profile-dropdown').getByText('Appareils connectés')).toHaveCount(0);

    // Fermer le menu via backdrop puis vérifier aussi le menu mobile (< 768 px)
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 360, height: 800 });
    await page.getByTestId('user-profile-dropdown-mobile-btn').click();
    await expect(page.getByTestId('user-profile-dropdown-mobile')).toBeVisible();
    await expect(page.getByTestId('theme-toggle-mobile')).toBeVisible();
    await expect(page.getByTestId('mobile-menu-sessions-btn')).toHaveCount(0);
    await expect(page.getByTestId('user-profile-dropdown-mobile').getByText('Appareils connectés')).toHaveCount(0);
  });
});

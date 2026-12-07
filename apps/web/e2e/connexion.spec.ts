import { test, expect } from '@playwright/test';
import { createE2eUser, deleteE2eUsers } from './auth-e2e.helper';
import { execE2eNodeScript } from './e2e-db.helper';

const createdEmails: string[] = [];

test.describe('Page de Connexion (/connexion)', () => {
  test.afterAll(() => {
    deleteE2eUsers(createdEmails);
  });

  test('affiche la carte centrée sans barre latérale, nom dynamique depuis GET /api/hotel-settings, et « Rester connecté » décoché par défaut', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/connexion', { waitUntil: 'domcontentloaded' });
    await page.locator('#user-login').waitFor({ state: 'visible' });

    await expect(page.locator('app-sidebar')).toHaveCount(0);
    await expect(page.locator('app-header')).toHaveCount(0);
    await expect(page.locator('nav[aria-label="Navigation mobile"]')).toHaveCount(0);

    await expect(page.getByRole('heading', { name: 'Connexion', level: 1 })).toBeVisible();
    await expect(page.getByTestId('connexion-hotel-name')).toContainText('Résidence Blue');
    await expect(page.getByTestId('connexion-brand-logo')).toBeVisible();

    const rememberCheckbox = page.locator('#remember-me');
    await expect(rememberCheckbox).not.toBeChecked();
    await expect(page.getByText('Rester connecté sur cet appareil (8 h)')).toBeVisible();

    // En HTTP local, « Connexion sécurisée » ne doit pas être affiché
    await expect(page.getByTestId('https-security-badge')).toHaveCount(0);
  });

  test('présente des champs vides (56px de haut, texte 18px) avec focus initial et bascule mot de passe', async ({
    page,
  }) => {
    await page.goto('/connexion', { waitUntil: 'domcontentloaded' });
    const loginInput = page.locator('#user-login');
    const pwdInput = page.locator('#user-password');
    const loginBtn = page.locator('#login-btn');
    const toggleBtn = page.locator('#toggle-pwd-btn');

    await expect(loginInput).toBeVisible();
    await expect(loginInput).toHaveValue('');
    await expect(pwdInput).toHaveValue('');
    await expect(loginInput).toBeFocused();

    const metrics = await page.evaluate(() => {
      const l = document.querySelector('#user-login') as HTMLElement;
      const p = document.querySelector('#user-password') as HTMLElement;
      const b = document.querySelector('#login-btn') as HTMLElement;
      return {
        loginH: Math.round(l.getBoundingClientRect().height),
        pwdH: Math.round(p.getBoundingClientRect().height),
        btnH: Math.round(b.getBoundingClientRect().height),
        loginFont: parseFloat(getComputedStyle(l).fontSize),
        pwdFont: parseFloat(getComputedStyle(p).fontSize),
        btnFont: parseFloat(getComputedStyle(b).fontSize),
      };
    });
    expect(metrics.loginH).toBe(56);
    expect(metrics.pwdH).toBe(56);
    expect(metrics.btnH).toBe(56);
    expect(metrics.loginFont).toBe(18);
    expect(metrics.pwdFont).toBe(18);
    expect(metrics.btnFont).toBe(20);

    await expect(pwdInput).toHaveAttribute('type', 'password');
    await toggleBtn.click();
    await expect(pwdInput).toHaveAttribute('type', 'text');
    await toggleBtn.click();
    await expect(pwdInput).toHaveAttribute('type', 'password');
  });

  test('validation vide, identifiants incorrects, compte désactivé, compte bloqué et protection double-clic', async ({
    page,
  }) => {
    await page.goto('/connexion', { waitUntil: 'domcontentloaded' });

    // 1. Soumission vide
    await page.locator('#login-btn').click();
    await expect(page.getByText('Veuillez saisir votre adresse e-mail.')).toBeVisible();
    await expect(page.getByText('Veuillez saisir votre mot de passe.')).toBeVisible();

    // 2. Identifiants incorrects
    await page.locator('#user-login').fill('inconnu@residenceblue.sn');
    await page.locator('#user-password').fill('MauvaisMdp123!');
    await page.locator('#login-btn').click();
    const errorBanner = page.locator('[data-test="error-banner"]');
    await expect(errorBanner).toBeVisible({ timeout: 15000 });
    await expect(errorBanner).toContainText('Identifiants incorrects');

    // 3. Double-clic sans double envoi (contexte sans Service Worker pour intercepter /api/auth/login)
    const isolatedCtx = await page.context().browser()!.newContext({ serviceWorkers: 'block' });
    const mockPage = await isolatedCtx.newPage();
    let loginPostCount = 0;
    await mockPage.route('**/api/auth/login', async (route) => {
      loginPostCount++;
      await new Promise((r) => setTimeout(r, 250));
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Identifiants incorrects.' }),
      });
    });
    await mockPage.goto('/connexion', { waitUntil: 'domcontentloaded' });
    await mockPage.locator('#user-login').fill('double@residenceblue.sn');
    await mockPage.locator('#user-password').fill('TestPass123!');
    await Promise.all([
      mockPage.locator('#login-btn').click(),
      mockPage.locator('#login-btn').click({ force: true }),
    ]);
    await expect(mockPage.locator('[data-test="error-banner"]')).toBeVisible({ timeout: 10000 });
    expect(loginPostCount).toBe(1);

    // 4. Réponse compte bloqué (429)
    await mockPage.unroute('**/api/auth/login');
    await mockPage.route('**/api/auth/login', async (route) => {
      await route.fulfill({
        status: 429,
        contentType: 'application/json',
        body: JSON.stringify({
          message: 'Trop de tentatives de connexion. Veuillez patienter avant de réessayer.',
        }),
      });
    });
    await mockPage.locator('#user-login').fill('bloque@residenceblue.sn');
    await mockPage.locator('#user-password').fill('TestPass123!');
    await mockPage.locator('#login-btn').click();
    await expect(mockPage.locator('[data-test="error-banner"]')).toContainText('Trop de tentatives');
    await isolatedCtx.close();

    // 5. Compte désactivé en base : même message générique sans révéler l'existence du compte
    const disabledUser = createE2eUser('RECEPTION');
    createdEmails.push(disabledUser.email);
    execE2eNodeScript(`
      const { PrismaClient } = require('@prisma/client');
      const p = new PrismaClient();
      (async () => {
        await p.user.update({ where: { email: ${JSON.stringify(disabledUser.email)} }, data: { isActive: false } });
        await p.$disconnect();
      })();
    `);
    await page.locator('#user-login').fill(disabledUser.email);
    await page.locator('#user-password').fill(disabledUser.password);
    await page.locator('#login-btn').click();
    await expect(errorBanner).toContainText('Identifiants incorrects', { timeout: 10000 });
  });

  test('« Mot de passe oublié ? » affiche le message direction et les téléphones dynamiques (ou aucun numéro si absents)', async ({
    page,
  }) => {
    // Avec paramètres retournés par le serveur réel
    await page.goto('/connexion', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Mot de passe oublié ?' }).click();
    const msg = page.getByTestId('forgot-password-message');
    await expect(msg).toBeVisible();
    await expect(msg).toContainText('Demandez à la direction de l’hôtel de réinitialiser votre mot de passe.');
    await expect(msg).toContainText('+221 33 954 18 68');

    // Avec route publique sans numéros : aucun numéro affiché ni inventé
    const isolatedCtx = await page.context().browser()!.newContext({ serviceWorkers: 'block' });
    const mockPage = await isolatedCtx.newPage();
    await mockPage.route('**/api/hotel-settings', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          hotelName: 'Résidence Test',
          tagline: 'Sous-titre test',
          fullAddress: '',
          supportPhone: '',
          secondaryPhones: '',
        }),
      });
    });
    await mockPage.goto('/connexion', { waitUntil: 'domcontentloaded' });
    await expect(mockPage.getByTestId('connexion-hotel-name')).toHaveText('Résidence Test');
    await mockPage.getByRole('button', { name: 'Mot de passe oublié ?' }).click();
    const mockMsg = mockPage.getByTestId('forgot-password-message');
    await expect(mockMsg).toBeVisible();
    await expect(mockMsg).toContainText('Demandez à la direction de l’hôtel de réinitialiser votre mot de passe.');
    await expect(mockMsg.locator('a[href^="tel:"]')).toHaveCount(0);
    await isolatedCtx.close();
  });

  test('mode hors ligne affiche l’affiche sans vidéo et le message Wi-Fi', async ({ page, context }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/connexion', { waitUntil: 'networkidle' });

    const videoRequestsOffline: string[] = [];
    page.on('request', (req) => {
      if (/\.(mp4|webm)(\?|$)/i.test(req.url())) {
        videoRequestsOffline.push(req.url());
      }
    });

    await context.setOffline(true);
    await expect(page.getByTestId('offline-notice')).toContainText('Pas de connexion internet. Vérifiez le Wi-Fi.');
    await expect(page.getByTestId('connexion-bg-video')).toHaveCount(0);
    await expect(page.getByTestId('connexion-poster-img')).toBeVisible();
    expect(videoRequestsOffline).toEqual([]);
    await context.setOffline(false);
  });

  test('connexion réussie redirige vers le tableau de bord et supprime la vidéo du DOM', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/connexion', { waitUntil: 'domcontentloaded' });
    await page.locator('#user-login').fill('fatou.ndiaye@residenceblue.sn');
    await page.locator('#user-password').fill('ThiesTeranga2024!');
    await page.locator('#login-btn').click();

    await page.waitForURL('**/tableau-de-bord', { timeout: 15000 });
    expect(page.url()).toContain('/tableau-de-bord');
    await expect(page.getByTestId('connexion-bg-video')).toHaveCount(0);
    await expect(page.locator('aside')).toBeVisible();
  });
});

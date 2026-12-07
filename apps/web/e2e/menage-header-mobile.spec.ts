import { expect, test } from '@playwright/test';
import { createE2eUser, deleteE2eUsers } from './auth-e2e.helper';

test.describe('Écran Ménage (/chambres, rôle HOUSEKEEPING) : Bouton Menu Mobile et garde-fous', () => {
  let hkUser = { email: '', password: '' };

  test.beforeAll(() => {
    hkUser = createE2eUser('HOUSEKEEPING');
  });

  test.afterAll(() => {
    if (hkUser.email) {
      deleteE2eUsers([hkUser.email]);
    }
  });

  test('bouton Menu mobile visible à 360px, ouvre la barre latérale sans scroll horizontal ni boutons interdits', async ({
    page,
  }) => {
    // 1. Desktop (1280x900) : bouton Menu mobile masqué (md:hidden) et aucun élément interdit
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/connexion', { waitUntil: 'domcontentloaded' });
    await page.locator('#user-login').fill(hkUser.email);
    await page.locator('#user-password').fill(hkUser.password);
    await page.locator('#login-btn').click();

    await page.waitForURL('**/chambres', { timeout: 30000, waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('menage-chambres-page')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('mobile-menu-toggle')).toBeHidden();
    await expect(page.getByTestId('header-global-search')).toHaveCount(0);
    await expect(page.getByTestId('header-new-reservation-btn')).toHaveCount(0);

    // 2. Mobile (360x740) : bouton Menu visible, aucun élément interdit, aucun débordement horizontal
    await page.setViewportSize({ width: 360, height: 740 });
    const mobileMenuBtn = page.getByTestId('mobile-menu-toggle');
    await expect(mobileMenuBtn).toBeVisible();
    await expect(page.getByTestId('mobile-logout-btn')).toBeVisible();

    // Éléments strictement interdits pour HOUSEKEEPING
    await expect(page.getByTestId('header-global-search')).toHaveCount(0);
    await expect(page.getByTestId('header-new-reservation-btn')).toHaveCount(0);
    await expect(page.getByTestId('header-new-reservation-mobile-btn')).toHaveCount(0);
    await expect(page.locator('nav[aria-label="Navigation mobile"]')).toHaveCount(0);
    for (const forbiddenRoute of [
      '/tableau-de-bord',
      '/planning',
      '/clients',
      '/facturation',
      '/restaurant',
      '/cuisine',
      '/rapports',
      '/parametres',
    ]) {
      await expect(page.locator(`a[href="${forbiddenRoute}"]`)).toHaveCount(0);
    }

    const mobileLayoutMetrics = await page.evaluate(() => {
      const mobileHeader = document.querySelector('app-header header.md\\:hidden') as HTMLElement | null;
      const menuBtn = document.querySelector('[data-testid="mobile-menu-toggle"]') as HTMLElement | null;
      const logoutBtn = document.querySelector('[data-testid="mobile-logout-btn"]') as HTMLElement | null;
      return {
        docScrollW: document.documentElement.scrollWidth,
        docClientW: document.documentElement.clientWidth,
        headerScrollW: mobileHeader?.scrollWidth ?? 0,
        headerClientW: mobileHeader?.clientWidth ?? 0,
        menuRight: menuBtn?.getBoundingClientRect().right ?? 999,
        logoutRight: logoutBtn?.getBoundingClientRect().right ?? 999,
      };
    });
    expect(mobileLayoutMetrics.docScrollW).toBeLessThanOrEqual(mobileLayoutMetrics.docClientW);
    expect(mobileLayoutMetrics.headerScrollW).toBeLessThanOrEqual(mobileLayoutMetrics.headerClientW);
    expect(mobileLayoutMetrics.menuRight).toBeLessThanOrEqual(360);
    expect(mobileLayoutMetrics.logoutRight).toBeLessThanOrEqual(360);

    // 3. Avant clic : barre latérale fermée hors écran à gauche
    const asideBefore = await page
      .getByTestId('app-sidebar-aside')
      .evaluate((el) => el.getBoundingClientRect().left);
    expect(asideBefore).toBeLessThan(0);

    // 4. Clic sur le bouton Menu : la barre latérale s'ouvre avec les liens autorisés
    await mobileMenuBtn.click();
    await expect
      .poll(async () =>
        page.getByTestId('app-sidebar-aside').evaluate((el) => Math.round(el.getBoundingClientRect().left)),
      )
      .toBe(0);
    await expect(page.getByTestId('nav-rooms')).toBeVisible();
    await expect(page.getByTestId('nav-mon-planning')).toBeVisible();
    await expect(page.getByTestId('sidebar-cook-logout-btn')).toBeVisible();

    // 5. Navigation fonctionnelle vers Mon planning puis retour sur l'écran Ménage (/chambres)
    await page.getByTestId('nav-mon-planning').click();
    await page.waitForURL('**/planning-personnel', { timeout: 20000, waitUntil: 'domcontentloaded' });
    await expect
      .poll(async () =>
        page.getByTestId('app-sidebar-aside').evaluate((el) => el.getBoundingClientRect().left),
      )
      .toBeLessThan(0);

    await page.getByTestId('mobile-menu-toggle').click();
    await expect
      .poll(async () =>
        page.getByTestId('app-sidebar-aside').evaluate((el) => Math.round(el.getBoundingClientRect().left)),
      )
      .toBe(0);
    await page.getByTestId('nav-rooms').click();
    await page.waitForURL('**/chambres', { timeout: 20000, waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('menage-chambres-page')).toBeVisible();

    // Fermeture via le bouton X mobile
    await page.getByTestId('mobile-menu-toggle').click();
    await expect
      .poll(async () =>
        page.getByTestId('app-sidebar-aside').evaluate((el) => Math.round(el.getBoundingClientRect().left)),
      )
      .toBe(0);
    await page.getByTestId('sidebar-close-mobile').click();
    await expect
      .poll(async () =>
        page.getByTestId('app-sidebar-aside').evaluate((el) => el.getBoundingClientRect().left),
      )
      .toBeLessThan(0);
  });
});

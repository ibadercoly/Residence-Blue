import { expect, test } from '@playwright/test';
import { createE2eUser, deleteE2eUsers } from './auth-e2e.helper';

test.describe('Écran Cuisine (/cuisine) : Mode Nuit et Menu Mobile', () => {
  let cookUser = { email: '', password: '' };

  test.beforeAll(() => {
    cookUser = createE2eUser('CUISINIER');
  });

  test.afterAll(() => {
    if (cookUser.email) {
      deleteE2eUsers([cookUser.email]);
    }
  });

  test('bouton Mode Nuit visible et fonctionnel sur /cuisine, et bouton Menu mobile ouvrant la barre latérale à 360px sans scroll horizontal', async ({
    page,
  }) => {
    // 1. Desktop (1280x900) : bouton Mode Nuit visible & fonctionnel, bouton Menu mobile masqué
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/connexion', { waitUntil: 'domcontentloaded' });
    await page.locator('#user-login').fill(cookUser.email);
    await page.locator('#user-password').fill(cookUser.password);
    await page.locator('#login-btn').click();
    await page.waitForURL('**/cuisine', { timeout: 30000, waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('cuisine-ecran-root')).toBeVisible();
    await expect(page.getByTestId('cuisine-topbar')).toBeVisible();

    const desktopThemeBtn = page.getByTestId('theme-toggle');
    await expect(desktopThemeBtn).toBeVisible();
    await expect(page.getByTestId('mobile-menu-toggle')).toBeHidden();

    // Bascule vers le mode nuit
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await desktopThemeBtn.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);

    // Retour au mode clair
    await desktopThemeBtn.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);

    const desktopOverflow = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
    }));
    expect(desktopOverflow.sw).toBeLessThanOrEqual(desktopOverflow.cw);

    // 2. Mobile (360x740) : bouton Menu hamburger visible, ouvre la barre latérale, et bouton Mode Nuit visible sans scroll horizontal
    await page.setViewportSize({ width: 360, height: 740 });
    const mobileMenuBtn = page.getByTestId('mobile-menu-toggle');
    await expect(mobileMenuBtn).toBeVisible();
    await expect(page.getByTestId('theme-toggle')).toBeVisible();

    const mobileOverflow = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
    }));
    expect(mobileOverflow.sw).toBeLessThanOrEqual(mobileOverflow.cw);

    // Avant clic : barre latérale hors écran à gauche
    const asideBefore = await page
      .getByTestId('app-sidebar-aside')
      .evaluate((el) => el.getBoundingClientRect().left);
    expect(asideBefore).toBeLessThan(0);

    // Clic sur le bouton Menu -> barre latérale ouverte
    await mobileMenuBtn.click();
    await expect
      .poll(async () =>
        page.getByTestId('app-sidebar-aside').evaluate((el) => Math.round(el.getBoundingClientRect().left)),
      )
      .toBe(0);
    await expect(page.getByTestId('sidebar-cook-name')).toBeVisible();
    await expect(page.getByTestId('nav-cuisine')).toBeVisible();

    // Fermeture via le bouton X mobile
    await page.getByTestId('sidebar-close-mobile').click();
    await expect
      .poll(async () =>
        page.getByTestId('app-sidebar-aside').evaluate((el) => el.getBoundingClientRect().left),
      )
      .toBeLessThan(0);
  });
});

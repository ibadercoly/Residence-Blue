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

  test('en-tête Cuisine Desktop (1280px et 1440px) : 3 zones alignées sans chevauchement ni débordement', async ({
    page,
  }) => {
    await page.goto('/connexion', { waitUntil: 'domcontentloaded' });
    await page.locator('#user-login').fill(cookUser.email);
    await page.locator('#user-password').fill(cookUser.password);
    await page.locator('#login-btn').click();
    await page.waitForURL('**/cuisine', { timeout: 30000, waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('cuisine-topbar')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);

    for (const vp of [
      { width: 1280, height: 800 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp);

      await expect(page.getByTestId('cuisine-header-left')).toBeVisible();
      await expect(page.getByTestId('cuisine-clock')).toBeVisible();
      await expect(page.getByTestId('cuisine-filter-ALL')).toBeVisible();
      await expect(page.getByTestId('cuisine-filter-ROOM')).toBeVisible();
      await expect(page.getByTestId('cuisine-filter-TABLE')).toBeVisible();
      await expect(page.getByTestId('cuisine-filter-TAKEAWAY')).toBeVisible();
      await expect(page.getByTestId('cuisine-active-count')).toBeVisible();
      await expect(page.getByTestId('cuisine-sse-status')).toBeVisible();
      await expect(page.getByTestId('cuisine-sound-toggle')).toBeVisible();
      await expect(page.getByTestId('theme-toggle')).toBeVisible();

      const metrics = await page.evaluate(() => {
        const topbar = document.querySelector('[data-testid="cuisine-topbar"]') as HTMLElement;
        const left = document.querySelector('[data-testid="cuisine-header-left"]') as HTMLElement;
        const filters = document.querySelector('[data-testid="cuisine-header-filters"]') as HTMLElement;
        const right = document.querySelector('[data-testid="cuisine-header-right"]') as HTMLElement;
        const queue = document.querySelector('[data-testid="cuisine-queue-column"]') as HTMLElement;

        const items = [
          document.querySelector('[data-testid="cuisine-clock"]') as HTMLElement,
          document.querySelector('[data-testid="cuisine-filter-ALL"]') as HTMLElement,
          document.querySelector('[data-testid="cuisine-filter-ROOM"]') as HTMLElement,
          document.querySelector('[data-testid="cuisine-filter-TABLE"]') as HTMLElement,
          document.querySelector('[data-testid="cuisine-filter-TAKEAWAY"]') as HTMLElement,
          document.querySelector('[data-testid="cuisine-active-count"]') as HTMLElement,
          document.querySelector('[data-testid="cuisine-sse-status"]') as HTMLElement,
          document.querySelector('[data-testid="cuisine-sound-toggle"]') as HTMLElement,
          document.querySelector('[data-testid="theme-toggle"]') as HTMLElement,
        ].filter(Boolean);

        const rects = items.map((el) => el.getBoundingClientRect());
        let anyOverlap = false;
        for (let i = 0; i < rects.length; i++) {
          for (let j = i + 1; j < rects.length; j++) {
            const a = rects[i];
            const b = rects[j];
            const overlapX = a.left < b.right - 1 && a.right > b.left + 1;
            const overlapY = a.top < b.bottom - 1 && a.bottom > b.top + 1;
            if (overlapX && overlapY) anyOverlap = true;
          }
        }

        const topRect = topbar.getBoundingClientRect();
        const queueRect = queue.getBoundingClientRect();
        return {
          sw: document.documentElement.scrollWidth,
          cw: document.documentElement.clientWidth,
          topbarHeight: Math.round(topRect.height),
          topbarBottom: Math.round(topRect.bottom),
          queueTop: Math.round(queueRect.top),
          anyOverlap,
          leftRight: Math.round(left.getBoundingClientRect().right),
          filtersLeft: Math.round(filters.getBoundingClientRect().left),
          filtersRight: Math.round(filters.getBoundingClientRect().right),
          rightLeft: Math.round(right.getBoundingClientRect().left),
          leftTop: Math.round(left.getBoundingClientRect().top),
          rightTop: Math.round(right.getBoundingClientRect().top),
        };
      });

      expect(metrics.sw).toBeLessThanOrEqual(metrics.cw);
      expect(metrics.anyOverlap).toBe(false);
      expect(metrics.topbarHeight).toBeGreaterThanOrEqual(72);
      expect(metrics.topbarBottom).toBeLessThanOrEqual(metrics.queueTop + 1);
      expect(metrics.leftRight).toBeLessThanOrEqual(metrics.filtersLeft);
      if (vp.width >= 1440) {
        expect(metrics.filtersRight).toBeLessThanOrEqual(metrics.rightLeft);
        expect(Math.abs(metrics.leftTop - metrics.rightTop)).toBeLessThanOrEqual(8);
      }
    }
  });
});

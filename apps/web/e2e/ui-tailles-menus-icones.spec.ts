import { expect, test } from '@playwright/test';
import { createE2eUser, deleteE2eUsers, loginViaUi } from './auth-e2e.helper';

test.describe('Tailles des menus et icônes de navigation (UI tactile & responsive)', () => {
  let dirUser = { email: '', password: '' };

  test.beforeAll(() => {
    dirUser = createE2eUser('DIRECTION');
  });

  test.afterAll(() => {
    if (dirUser.email) {
      deleteE2eUsers([dirUser.email]);
    }
  });

  test('menus et icônes agrandis (>= 44px tactiles, >= 24px icônes), mode nuit blanc, cliquables et 0 scroll horizontal sur 360/768/1024/1440 px', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginViaUi(page, dirUser.email, dirUser.password);
    await expect(page.getByTestId('nav-planning')).toBeVisible({ timeout: 20000 });
    await page.evaluate(() => document.fonts.ready);

    // 1. Vérifier les tailles agrandies dans la Sidebar et le Header sur Desktop (1440px)
    const desktopMetrics = await page.evaluate(() => {
      const navLinks = Array.from(
        document.querySelectorAll('[data-testid="sidebar-nav"] a, [data-testid="nav-planning-personnel"]'),
      ) as HTMLElement[];

      const linksInfo = navLinks.map((el) => {
        const rect = el.getBoundingClientRect();
        const svg = el.querySelector('svg, .material-symbols-outlined') as HTMLElement | null;
        const svgRect = svg ? svg.getBoundingClientRect() : new DOMRect();
        const label = el.querySelector('span:last-child') as HTMLElement | null;
        return {
          testId: el.getAttribute('data-testid'),
          fontSize: parseFloat(getComputedStyle(el).fontSize),
          height: Math.round(rect.height),
          iconWidth: Math.round(svgRect.width),
          iconHeight: Math.round(svgRect.height),
          labelOverflow: label ? label.scrollWidth > label.clientWidth + 1 : false,
        };
      });

      const headerIconSelectors = [
        '[data-testid="theme-toggle"] .material-symbols-outlined',
        '[data-testid="header-notifications-btn"] .material-symbols-outlined',
        '[data-testid="user-profile-dropdown-btn"] .material-symbols-outlined',
      ];
      const headerIcons = headerIconSelectors.map((sel) => {
        const el = document.querySelector(sel) as HTMLElement | null;
        const r = el ? el.getBoundingClientRect() : new DOMRect();
        return { sel, width: Math.round(r.width), height: Math.round(r.height) };
      });

      const footerText = document.querySelector('[data-testid="sidebar-version-footer"] span:first-child') as HTMLElement | null;
      return {
        linksInfo,
        headerIcons,
        footerFontSize: footerText ? parseFloat(getComputedStyle(footerText).fontSize) : 0,
      };
    });

    expect(desktopMetrics.linksInfo.length).toBeGreaterThanOrEqual(5);
    for (const item of desktopMetrics.linksInfo) {
      expect(item.fontSize, `Texte trop petit sur ${item.testId}`).toBeGreaterThanOrEqual(16);
      expect(item.height, `Zone tactile < 44px sur ${item.testId}`).toBeGreaterThanOrEqual(44);
      expect(item.iconWidth, `Largeur icône < 24px sur ${item.testId}`).toBeGreaterThanOrEqual(24);
      expect(item.iconHeight, `Hauteur icône < 24px sur ${item.testId}`).toBeGreaterThanOrEqual(24);
      expect(item.labelOverflow, `Libellé tronqué sur ${item.testId}`).toBe(false);
    }
    for (const hi of desktopMetrics.headerIcons) {
      expect(hi.width, `Icône header < 24px (${hi.sel})`).toBeGreaterThanOrEqual(24);
      expect(hi.height, `Icône header < 24px (${hi.sel})`).toBeGreaterThanOrEqual(24);
    }
    expect(desktopMetrics.footerFontSize).toBeGreaterThanOrEqual(14);

    // 2. Basculer en mode nuit et vérifier que le texte reste blanc / clair lisible
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const userName = document.querySelector('[data-testid="header-user-name"]') as HTMLElement;
          const themeBtn = document.querySelector('[data-testid="theme-toggle"]') as HTMLElement;
          const versionText = document.querySelector('[data-testid="sidebar-version-footer"] span') as HTMLElement;
          return {
            userColor: getComputedStyle(userName).color,
            themeColor: getComputedStyle(themeBtn).color,
            versionColor: getComputedStyle(versionText).color,
          };
        }),
      )
      .toEqual({
        userColor: 'rgb(255, 255, 255)',
        themeColor: 'rgb(255, 255, 255)',
        versionColor: 'rgb(255, 255, 255)',
      });
    await page.getByTestId('theme-toggle').click();

    // 3. Zéro scroll horizontal sur 360px, 768px, 1024px et 1440px + contrôle icônes/navigation mobile à 360px
    for (const width of [360, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(() => ({
        bodyScroll: document.body.scrollWidth,
        bodyClient: document.body.clientWidth,
        docScroll: document.documentElement.scrollWidth,
        docClient: document.documentElement.clientWidth,
      }));
      expect(overflow.bodyScroll, `Body overflow à ${width}px`).toBeLessThanOrEqual(overflow.bodyClient);
      expect(overflow.docScroll, `Doc overflow à ${width}px`).toBeLessThanOrEqual(overflow.docClient);

      if (width === 360) {
        const mobileMetrics = await page.evaluate(() => {
          const menuIcon = document.querySelector('[data-testid="mobile-menu-toggle"] .material-symbols-outlined') as HTMLElement;
          const bellIcon = document.querySelector('[data-testid="header-notifications-mobile-btn"] .material-symbols-outlined') as HTMLElement;
          const profileIcon = document.querySelector('[data-testid="user-profile-dropdown-mobile-btn"] .material-symbols-outlined') as HTMLElement;
          const navItems = Array.from(document.querySelectorAll('nav[aria-label="Navigation mobile"] a, nav[aria-label="Navigation mobile"] button')) as HTMLElement[];
          return {
            menuIconW: Math.round(menuIcon.getBoundingClientRect().width),
            bellIconW: Math.round(bellIcon.getBoundingClientRect().width),
            profileIconW: Math.round(profileIcon.getBoundingClientRect().width),
            navHeights: navItems.map((n) => Math.round(n.getBoundingClientRect().height)),
            navFontSizes: navItems.map((n) => parseFloat(getComputedStyle(n.querySelector('span:last-child')!).fontSize)),
            navIconWidths: navItems.map((n) => Math.round(n.querySelector('.material-symbols-outlined')!.getBoundingClientRect().width)),
          };
        });
        expect(mobileMetrics.menuIconW).toBeGreaterThanOrEqual(24);
        expect(mobileMetrics.bellIconW).toBeGreaterThanOrEqual(24);
        expect(mobileMetrics.profileIconW).toBeGreaterThanOrEqual(24);
        for (const h of mobileMetrics.navHeights) expect(h).toBeGreaterThanOrEqual(44);
        for (const fs of mobileMetrics.navFontSizes) expect(fs).toBeGreaterThanOrEqual(12);
        for (const iw of mobileMetrics.navIconWidths) expect(iw).toBeGreaterThanOrEqual(24);

        // Navigation mobile cliquable
        await page.getByTestId('mobile-nav-planning').click();
        await expect(page).toHaveURL(/\/planning$/);
      }
    }

    // 4. Navigation desktop cliquable
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId('nav-rooms').click();
    await expect(page).toHaveURL(/\/chambres$/);
    await page.getByTestId('nav-planning-personnel').click();
    await expect(page).toHaveURL(/\/planning-personnel$/);
  });
});

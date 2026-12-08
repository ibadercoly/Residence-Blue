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

  test('en-tête mobile (360px) : bouton Mode Nuit non tronqué et espacement icône/texte >= 12px sur Demandes en attente (clair et nuit)', async ({
    page,
  }) => {
    await page.route('**/api/shifts/replacements/pending', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '[]',
      });
    });

    await page.setViewportSize({ width: 360, height: 740 });
    await loginViaUi(page, dirUser.email, dirUser.password);
    await expect(page.getByTestId('demandes-en-attente-empty')).toBeVisible({ timeout: 20000 });
    await page.evaluate(() => document.fonts.ready);

    // 1. Aucun scroll horizontal à 360px
    const overflowLight = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
    }));
    expect(overflowLight.sw).toBeLessThanOrEqual(overflowLight.cw);

    // 2. Espacement icône/texte >= 12px en mode clair sur "Demandes en attente"
    const emptySpacingLight = await page.evaluate(() => {
      const box = document.querySelector('[data-testid="demandes-en-attente-empty"]') as HTMLElement;
      const icon = box.querySelector('.material-symbols-outlined') as HTMLElement;
      const label = box.querySelector('span:last-child') as HTMLElement;
      const boxCs = getComputedStyle(box);
      const labelCs = getComputedStyle(label);
      return {
        gapPx: label.getBoundingClientRect().left - icon.getBoundingClientRect().right,
        textBg: boxCs.backgroundColor,
        textColor: labelCs.color,
      };
    });
    expect(emptySpacingLight.gapPx).toBeGreaterThanOrEqual(12);
    expect(emptySpacingLight.textColor).not.toBe(emptySpacingLight.textBg);

    // 3. Ouvrir le menu profil mobile et vérifier que le bouton Mode Nuit n'est pas rogné par le header
    await page.getByTestId('user-profile-dropdown-mobile-btn').click();
    const dropdown = page.getByTestId('user-profile-dropdown-mobile');
    const mobileThemeBtn = page.getByTestId('theme-toggle-mobile');
    await expect(dropdown).toBeVisible();
    await expect(mobileThemeBtn).toBeVisible();

    const dropdownMetrics = await page.evaluate(() => {
      const bar = document.querySelector('app-header header.md\\:hidden > div') as HTMLElement;
      const menu = document.querySelector('[data-testid="user-profile-dropdown-mobile"]') as HTMLElement;
      const btn = document.querySelector('[data-testid="theme-toggle-mobile"]') as HTMLElement;
      const menuRect = menu.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      return {
        barOverflowY: getComputedStyle(bar).overflowY,
        menuBottom: menuRect.bottom,
        btnTop: btnRect.top,
        btnBottom: btnRect.bottom,
        btnHeight: Math.round(btnRect.height),
        viewportHeight: window.innerHeight,
      };
    });
    expect(dropdownMetrics.barOverflowY).not.toBe('hidden');
    expect(dropdownMetrics.btnHeight).toBeGreaterThanOrEqual(44);
    expect(dropdownMetrics.btnBottom).toBeLessThanOrEqual(dropdownMetrics.menuBottom + 1);
    expect(dropdownMetrics.btnBottom).toBeLessThanOrEqual(dropdownMetrics.viewportHeight);

    // 4. Activation du mode nuit depuis le menu mobile
    await mobileThemeBtn.click();
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // 5. Espacement icône/texte >= 12px et lisibilité en mode nuit + 0 scroll horizontal
    const emptySpacingDark = await page.evaluate(() => {
      const box = document.querySelector('[data-testid="demandes-en-attente-empty"]') as HTMLElement;
      const icon = box.querySelector('.material-symbols-outlined') as HTMLElement;
      const label = box.querySelector('span:last-child') as HTMLElement;
      const boxCs = getComputedStyle(box);
      const labelCs = getComputedStyle(label);
      return {
        sw: document.documentElement.scrollWidth,
        cw: document.documentElement.clientWidth,
        gapPx: label.getBoundingClientRect().left - icon.getBoundingClientRect().right,
        textBg: boxCs.backgroundColor,
        textColor: labelCs.color,
      };
    });
    expect(emptySpacingDark.sw).toBeLessThanOrEqual(emptySpacingDark.cw);
    expect(emptySpacingDark.gapPx).toBeGreaterThanOrEqual(12);
    expect(emptySpacingDark.textColor).not.toBe(emptySpacingDark.textBg);
  });
});

import { expect, Page, test } from '@playwright/test';
import { createE2eUser, deleteE2eUsers, loginViaUi } from './auth-e2e.helper';
import { execE2eNodeScript } from './e2e-db.helper';

/**
 * Suite E2E dédiée au Mode Nuit :
 * - Variables CSS (--rb-*), attribut html[data-theme="dark"] + classe .dark, persistance localStorage
 * - Contraste WCAG AA (>= 4.5:1) des textes, cartes, modales, tableaux et graphiques SVG
 * - Lignes paires (zebra striping #1A2428) dans les tableaux
 * - Barre latérale #2A3135 et logo encadré en cercle sans carré blanc
 * - Absence de fonds blancs forcés sur les pages Planning, Chambres, Restaurant, Facturation, Rapports
 * - Comportement responsive mobile 360x740 sans débordement horizontal
 */

interface DarkContrastAudit {
  bodyBg: string;
  sidebarBg: string;
  whiteBlocks: Array<{ tag: string; testId: string | null; text: string }>;
  lowContrastTexts: Array<{ tag: string; text: string; fg: string; bg: string; ratio: number }>;
  zeroDarkClassesInDom: number;
}

function cleanupRapportsSeed(): void {
  execE2eNodeScript(`
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient();
    (async () => {
      const invs = await p.invoice.findMany({
        where: { invoiceNumber: { startsWith: 'FA-E2E-DARK-' } },
        select: { id: true }
      });
      if (invs.length > 0) {
        const ids = invs.map(i => i.id);
        await p.payment.deleteMany({ where: { invoiceId: { in: ids } } });
        await p.invoiceLine.deleteMany({ where: { invoiceId: { in: ids } } });
        await p.invoice.deleteMany({ where: { id: { in: ids } } });
      }
      const resas = await p.reservation.findMany({
        where: { reference: { startsWith: 'RES-E2E-DARK-' } },
        select: { id: true }
      });
      if (resas.length > 0) {
        await p.reservation.deleteMany({ where: { id: { in: resas.map(r => r.id) } } });
      }
      await p.$disconnect();
    })();
  `);
}

function seedDarkRapportsAndBillingData(): void {
  execE2eNodeScript(`
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient();
    (async () => {
      const rooms = await p.room.findMany({ where: { isActive: true }, take: 3, orderBy: { number: 'asc' } });
      let guest = await p.guest.findFirst({ where: { phone: '+221770009977' } });
      if (!guest) {
        guest = await p.guest.create({
          data: {
            firstName: 'Aminata',
            lastName: 'Fall',
            fullName: 'Aminata Fall',
            phone: '+221770009977',
            nationality: 'Sénégalaise',
          }
        });
      }
      const now = new Date();
      const dStr = (offsetDays) => {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays));
        return d.toISOString().slice(0, 10);
      };
      const ts = Date.now();
      for (let i = 0; i < 3; i++) {
        const room = rooms[i % rooms.length];
        if (!room) continue;
        const resa = await p.reservation.create({
          data: {
            reference: 'RES-E2E-DARK-' + (i + 1) + '-' + ts,
            roomId: room.id,
            guestId: guest.id,
            checkInDate: new Date(dStr(-5 - i * 2) + 'T00:00:00.000Z'),
            checkOutDate: new Date(dStr(-4 - i * 2) + 'T00:00:00.000Z'),
            nights: 1,
            source: 'RECEPTION',
            status: 'CHECKED_OUT',
            totalFcfa: 45000,
          }
        });
        await p.invoice.create({
          data: {
            invoiceNumber: 'FA-E2E-DARK-' + (i + 1) + '-' + ts,
            documentType: 'INVOICE',
            isIssued: true,
            roomId: room.id,
            reservationId: resa.id,
            guestId: guest.id,
            subtotalHtFcfa: 40000,
            vatRatePercent: 10,
            vatAmountFcfa: 4000,
            totalFcfa: 44000,
            paidAmountFcfa: i === 0 ? 44000 : 15000,
            balanceFcfa: i === 0 ? 0 : 29000,
            status: i === 0 ? 'PAID' : 'PARTIAL',
            issuedAt: new Date(dStr(-1 - i) + 'T14:00:00.000Z'),
            lines: {
              create: [{
                description: 'Nuitée chambre ' + room.number,
                category: 'HEBERGEMENT',
                quantity: 1,
                unitPriceFcfa: 44000,
                totalPriceFcfa: 44000,
              }]
            },
            payments: {
              create: [{
                amountFcfa: i === 0 ? 44000 : 15000,
                method: i === 1 ? 'ORANGE_MONEY' : 'CASH',
                paidAt: new Date(dStr(-1 - i) + 'T14:30:00.000Z'),
              }]
            }
          }
        });
      }
      await p.$disconnect();
    })();
  `);
}

async function auditDarkSurfaceAndContrast(page: Page): Promise<DarkContrastAudit> {
  return page.evaluate(() => {
    const parseColor = (raw: string): [number, number, number, number] | null => {
      const m = raw.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (!m) return null;
      return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
    };

    const blend = (
      fg: [number, number, number, number],
      bg: [number, number, number],
    ): [number, number, number] => {
      const a = fg[3];
      return [
        Math.round(fg[0] * a + bg[0] * (1 - a)),
        Math.round(fg[1] * a + bg[1] * (1 - a)),
        Math.round(fg[2] * a + bg[2] * (1 - a)),
      ];
    };

    const luminance = (rgb: [number, number, number]): number => {
      const lin = rgb.map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    };

    const contrastRatio = (c1: [number, number, number], c2: [number, number, number]): number => {
      const l1 = luminance(c1);
      const l2 = luminance(c2);
      const hi = Math.max(l1, l2);
      const lo = Math.min(l1, l2);
      return (hi + 0.05) / (lo + 0.05);
    };

    const effectiveBg = (el: Element | null): [number, number, number] => {
      const chain: Element[] = [];
      let cur: Element | null = el;
      while (cur) {
        chain.push(cur);
        cur = cur.parentElement;
      }
      chain.reverse();
      let acc: [number, number, number] = [18, 24, 26]; // #12181A
      for (const node of chain) {
        const st = getComputedStyle(node);
        const parsed = parseColor(st.backgroundColor);
        if (parsed && parsed[3] > 0) {
          acc = blend(parsed, acc);
        }
      }
      return acc;
    };

    const whiteBlocks: DarkContrastAudit['whiteBlocks'] = [];
    const lowContrastTexts: DarkContrastAudit['lowContrastTexts'] = [];

    const mainEl = document.querySelector('main') ?? document.body;
    const elements = Array.from(mainEl.querySelectorAll('*'));

    for (const el of elements) {
      if (!(el instanceof HTMLElement)) continue;
      if (el.closest('.sr-only')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 12 || rect.height < 12) continue;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) continue;

      // Aucune grande carte ou panneau ne doit rester en blanc pur (#ffffff)
      if (rect.width >= 60 && rect.height >= 28 && !el.closest('[data-adapted-zone="true"]')) {
        const bg = parseColor(st.backgroundColor);
        if (bg && bg[3] >= 0.85 && bg[0] >= 245 && bg[1] >= 245 && bg[2] >= 245) {
          whiteBlocks.push({
            tag: el.tagName,
            testId: el.getAttribute('data-testid'),
            text: (el.innerText || '').trim().slice(0, 60),
          });
        }
      }

      // Vérifie les noeuds contenant directement du texte visible (hors disabled/badge/logo)
      const directText = Array.from(el.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE && (n.textContent || '').trim().length > 1)
        .map((n) => (n.textContent || '').trim())
        .join(' ');
      if (!directText) continue;
      if (st.textOverflow === 'clip' && rect.width < 4) continue;
      if (el.hasAttribute('disabled') || el.closest('[disabled]')) continue;
      if (el.classList.contains('material-symbols-outlined')) continue;

      const fgParsed = parseColor(st.color);
      if (!fgParsed || fgParsed[3] < 0.8) continue;
      const bg = effectiveBg(el);
      const fg = blend(fgParsed, bg);
      const ratio = contrastRatio(fg, bg);
      if (ratio < 4.5) {
        lowContrastTexts.push({
          tag: el.tagName,
          text: directText.slice(0, 50),
          fg: `rgb(${fg.join(',')})`,
          bg: `rgb(${bg.join(',')})`,
          ratio: Number(ratio.toFixed(2)),
        });
      }
    }

    const sidebarAside = document.querySelector('[data-testid="app-sidebar-aside"]');
    const sidebarBg = sidebarAside ? getComputedStyle(sidebarAside).backgroundColor : '';

    return {
      bodyBg: getComputedStyle(document.body).backgroundColor,
      sidebarBg,
      whiteBlocks,
      lowContrastTexts,
      zeroDarkClassesInDom: document.querySelectorAll('[class*="dark:"]').length,
    };
  });
}

test.describe('Mode Nuit complet : variables CSS, contraste, graphiques, modales, tableaux et mobile', () => {
  let dirUser = { email: '', password: '' };
  let secondUser = { email: '', password: '' };

  test.beforeAll(() => {
    dirUser = createE2eUser('DIRECTION');
    secondUser = createE2eUser('DIRECTION');
    seedDarkRapportsAndBillingData();
  });

  test.afterAll(() => {
    cleanupRapportsSeed();
    const toDelete = [dirUser.email, secondUser.email].filter(Boolean);
    if (toDelete.length > 0) deleteE2eUsers(toDelete);
  });

  test('Mode nuit cohérent sur toutes les pages principales, modales, graphiques et tableaux sans classe dark:*', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await loginViaUi(page, dirUser.email, dirUser.password);
    await expect(page.getByTestId('nav-planning')).toBeVisible();

    // 1. Par défaut en thème clair (aucune préférence utilisateur)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);

    // 2. Bascule via HeaderComponent + vérification persistance par utilisateur (theme_preference_<userId>)
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);

    const storageState = await page.evaluate(() => ({
      legacyKey: localStorage.getItem('rb_theme'),
      userPrefKeys: Object.keys(localStorage).filter((k) => k.startsWith('theme_preference_')),
      userPrefValues: Object.entries(localStorage)
        .filter(([k]) => k.startsWith('theme_preference_'))
        .map(([, v]) => v),
    }));
    expect(storageState.legacyKey).toBeNull();
    expect(storageState.userPrefKeys.length).toBe(1);
    expect(storageState.userPrefValues).toEqual(['dark']);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByTestId('nav-planning')).toBeVisible({ timeout: 20000 });

    // Barre latérale (#2A3135), textes blancs (#FFFFFF / #E2E8F0) et logo circulaire
    const sidebarAndHeaderColors = await page.evaluate(() => {
      const aside = document.querySelector('[data-testid="app-sidebar-aside"]');
      const img = document.querySelector('[data-testid="sidebar-brand-logo"]');
      const wrap = img?.parentElement;
      const brandTitle = aside?.querySelector('span.font-headline-sm');
      const navLink = document.querySelector('[data-testid="nav-planning"]');
      const headerName = document.querySelector('[data-testid="header-user-name"]');
      const headerRole = document.querySelector('[data-testid="header-user-role"]');
      return {
        asideBg: aside ? getComputedStyle(aside).backgroundColor : '',
        wrapRadius: wrap ? getComputedStyle(wrap).borderRadius : '',
        brandTitleColor: brandTitle ? getComputedStyle(brandTitle).color : '',
        navLinkColor: navLink ? getComputedStyle(navLink).color : '',
        headerNameColor: headerName ? getComputedStyle(headerName).color : '',
        headerRoleColor: headerRole ? getComputedStyle(headerRole).color : '',
      };
    });
    expect(sidebarAndHeaderColors.asideBg).toBe('rgb(42, 49, 53)');
    expect(sidebarAndHeaderColors.wrapRadius).toBe('9999px');
    expect(sidebarAndHeaderColors.brandTitleColor).toBe('rgb(255, 255, 255)');
    expect(sidebarAndHeaderColors.navLinkColor).toBe('rgb(255, 255, 255)');
    expect(sidebarAndHeaderColors.headerNameColor).toBe('rgb(255, 255, 255)');
    expect(sidebarAndHeaderColors.headerRoleColor).toBe('rgb(226, 232, 240)');

    // 3. Audit Planning + Modale de réservation (#1F2A2E / texte #FFFFFF)
    await page.getByTestId('nav-planning').click();
    await expect(page.getByTestId('planning-page')).toBeVisible();
    const planningAudit = await auditDarkSurfaceAndContrast(page);
    expect(planningAudit.bodyBg).toBe('rgb(18, 24, 26)');
    expect(planningAudit.whiteBlocks).toEqual([]);
    expect(planningAudit.lowContrastTexts).toEqual([]);
    expect(planningAudit.zeroDarkClassesInDom).toBe(0);

    await page.getByTestId('planning-header-new-btn').click();
    const resModal = page.getByTestId('reservation-modal-dialog');
    await expect(resModal).toBeVisible();
    const modalSurface = await resModal.evaluate((el) => {
      const title = document.getElementById('rb-res-title');
      return {
        bg: getComputedStyle(el).backgroundColor,
        titleColor: title ? getComputedStyle(title).color : '',
      };
    });
    expect(modalSurface.bg).toBe('rgb(31, 42, 46)');
    expect(modalSurface.titleColor).toBe('rgb(255, 255, 255)');
    await resModal.locator('[aria-label="Fermer la fenêtre"]').click();
    await expect(resModal).toBeHidden();

    // 4. Audit Chambres
    await page.getByTestId('nav-rooms').click();
    await expect(page.getByTestId('rooms-page')).toBeVisible();
    const roomsAudit = await auditDarkSurfaceAndContrast(page);
    expect(roomsAudit.whiteBlocks).toEqual([]);
    expect(roomsAudit.lowContrastTexts).toEqual([]);

    // 5. Audit Restaurant & Bar
    await page.getByTestId('nav-restaurant').click();
    await expect(page.getByTestId('restaurant-pos-page')).toBeVisible();
    const restaurantAudit = await auditDarkSurfaceAndContrast(page);
    expect(restaurantAudit.whiteBlocks).toEqual([]);
    expect(restaurantAudit.lowContrastTexts).toEqual([]);

    // 6. Audit Facturation + alternance Zebra (#1A2428)
    await page.getByTestId('nav-facturation').click();
    await expect(page.getByTestId('comptoir-table-scroll')).toBeVisible();
    const billingAudit = await auditDarkSurfaceAndContrast(page);
    expect(billingAudit.whiteBlocks).toEqual([]);
    expect(billingAudit.lowContrastTexts).toEqual([]);
    const billingZebra = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('[data-testid^="note-row-"]'));
      return rows.slice(0, 4).map((r) => getComputedStyle(r).backgroundColor);
    });
    if (billingZebra.length >= 2) {
      expect(billingZebra[1]).toBe('rgb(26, 36, 40)');
    }

    // 7. Audit Rapports : cartes #1F2A2E, axes/grilles/textes SVG lisibles, tableau zebra #1A2428
    await page.getByTestId('nav-rapports').click();
    await expect(page.getByTestId('rapports-page')).toBeVisible();
    await page.getByTestId('period-btn-30j').click();
    await expect(page.getByTestId('chart-revenue-evolution')).toBeVisible();

    const rapportsAudit = await auditDarkSurfaceAndContrast(page);
    expect(rapportsAudit.whiteBlocks).toEqual([]);
    expect(rapportsAudit.lowContrastTexts).toEqual([]);

    const svgMetrics = await page.evaluate(() => {
      const evoCard = document.querySelector('[data-testid="chart-revenue-evolution"]');
      const evoSvg = evoCard?.querySelector('svg');
      const gridLine = evoSvg?.querySelector('line[stroke-dasharray="4 4"]');
      const axisText = evoSvg?.querySelector('text.rb-axis-label');
      const dailyEvenRows = Array.from(document.querySelectorAll('[data-testid="daily-table-row"].rb-daily-zebra'));
      return {
        cardBg: evoCard ? getComputedStyle(evoCard).backgroundColor : '',
        gridStroke: gridLine?.getAttribute('stroke') ?? '',
        axisFill: axisText ? getComputedStyle(axisText).fill : '',
        dailyEvenBg: dailyEvenRows[0] ? getComputedStyle(dailyEvenRows[0]).backgroundColor : '',
      };
    });
    expect(svgMetrics.cardBg).toBe('rgb(31, 42, 46)');
    expect(svgMetrics.gridStroke).toBe('#334155');
    expect(svgMetrics.axisFill).toBe('rgb(226, 232, 240)');
    if (svgMetrics.dailyEvenBg) {
      expect(svgMetrics.dailyEvenBg).toBe('rgb(26, 36, 40)');
    }

    // 8. Vérification mobile 360x740 sur les écrans en mode nuit (0 débordement horizontal)
    await page.setViewportSize({ width: 360, height: 740 });
    const mobileNavTargets = [
      { navId: 'nav-planning', pageId: 'planning-page' },
      { navId: 'nav-rooms', pageId: 'rooms-page' },
      { navId: 'nav-restaurant', pageId: 'restaurant-pos-page' },
      { navId: 'nav-facturation', pageId: 'comptoir-table-scroll' },
      { navId: 'nav-rapports', pageId: 'rapports-page' },
    ];
    for (const target of mobileNavTargets) {
      await page.getByTestId('mobile-menu-toggle').click();
      await page.getByTestId(target.navId).click();
      await expect(page.getByTestId(target.pageId)).toBeVisible();
      const overflow = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        cw: document.documentElement.clientWidth,
        theme: document.documentElement.getAttribute('data-theme'),
      }));
      expect(overflow.theme).toBe('dark');
      expect(overflow.sw).toBeLessThanOrEqual(overflow.cw + 1);
    }
  });

  test('Isolation du mode nuit par utilisateur : retour au mode clair à la déconnexion et sans fuite entre comptes', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });

    // 1. Utilisateur A se connecte, active le mode nuit, puis se déconnecte
    await loginViaUi(page, dirUser.email, dirUser.password);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);

    await page.getByTestId('user-profile-dropdown-btn').click();
    await page.getByTestId('menu-logout-btn').click();
    await page.waitForURL('**/connexion', { timeout: 30000 });

    // L'écran de connexion revient automatiquement en mode clair
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);

    // 2. Utilisateur B se connecte sur le même navigateur : il reste en mode clair
    await loginViaUi(page, secondUser.email, secondUser.password);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);

    // 3. Déconnexion de B puis reconnexion de A : A retrouve sa préférence mode nuit
    await page.getByTestId('user-profile-dropdown-btn').click();
    await page.getByTestId('menu-logout-btn').click();
    await page.waitForURL('**/connexion', { timeout: 30000 });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await loginViaUi(page, dirUser.email, dirUser.password);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  });
});

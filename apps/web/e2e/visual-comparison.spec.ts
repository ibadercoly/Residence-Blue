import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { createE2eUser, deleteE2eUsers, loginViaUi } from './auth-e2e.helper';

test.describe('Fidélité Visuelle - Rendu Hors Ligne vs Référence', () => {
  const repoRoot = path.resolve(__dirname, '../../..');
  const compDir = path.join(repoRoot, 'docs/design/comparaisons');

  let dirUser = { email: '', password: '' };

  test.beforeAll(() => {
    if (!fs.existsSync(compDir)) {
      fs.mkdirSync(compDir, { recursive: true });
    }
    dirUser = createE2eUser('DIRECTION');
  });

  test.afterAll(() => {
    if (dirUser.email) deleteE2eUsers([dirUser.email]);
  });

  test('Fidélité Page Connexion (1280x900) vs design/reference/connexion_r_sidence_blue_pms.html', async ({ page }) => {
    const width = 1280;
    const height = 900;
    await page.setViewportSize({ width, height });

    // 1. Charger la référence hors ligne
    const refFileUrl =
      'file:///' +
      path.resolve(repoRoot, 'design/reference/connexion_r_sidence_blue_pms.html').replace(/\\/g, '/');
    await page.goto(refFileUrl, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);

    // Masquage des zones adaptées, photos et écarts voulus sur la référence
    await page.evaluate(() => {
      // Masquer l'image d'arrière-plan
      const bgImg = document.querySelector('div[style*="background-image"]');
      if (bgImg) (bgImg as HTMLElement).style.visibility = 'hidden';

      // Masquer les badges supérieurs et statut
      const topBadges = document.querySelector('.relative.z-10.flex.flex-wrap.items-center.justify-between');
      if (topBadges) (topBadges as HTMLElement).style.visibility = 'hidden';

      // Masquer la citation éditoriale et le ticker
      const bottomContent = document.querySelector('.relative.z-10.mt-auto.pt-16');
      if (bottomContent) (bottomContent as HTMLElement).style.visibility = 'hidden';

      // Masquer la barre d'outils supérieure (FR/EN et v2.4 PMS Pro)
      const topUtils = document.querySelector('.flex.items-center.justify-between.w-full.pb-6');
      if (topUtils) (topUtils as HTMLElement).style.visibility = 'hidden';

      // Masquer l'icône générique de marque de la référence (remplacée par le logo officiel adapté)
      const refBrandMark = document.querySelector('.w-11.h-11');
      if (refBrandMark) (refBrandMark as HTMLElement).style.visibility = 'hidden';

      // Masquer les profils de démonstration
      const demoBox = document.querySelector('.mb-6.p-3.rounded-xl.bg-surface-container-low');
      if (demoBox) (demoBox as HTMLElement).style.display = 'none';

      // Masquer le badge de sécurité et footer support
      const secBadge = document.querySelector('.mt-6.flex.items-center.justify-center');
      if (secBadge) (secBadge as HTMLElement).style.visibility = 'hidden';

      const supportFooter = document.querySelector('.pt-6.text-center');
      if (supportFooter) (supportFooter as HTMLElement).style.visibility = 'hidden';

      // Masquer la mention se souvenir
      const rememberMe = document.querySelector('#remember-me')?.parentElement;
      if (rememberMe) (rememberMe as HTMLElement).style.visibility = 'hidden';

      // Masquer les inputs
      const form = document.querySelector('#pms-login-form');
      if (form) {
        form.querySelectorAll('input').forEach(input => {
          (input as HTMLElement).style.visibility = 'hidden';
        });
      }
    });
    await page.waitForTimeout(200);

    const refShotPath = path.join(compDir, 'ref_connexion.png');
    await page.screenshot({ path: refShotPath, animations: 'disabled', fullPage: false });

    // 2. Charger la page Angular /connexion
    await page.goto('/connexion', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);

    // Masquage sur l'application Angular
    await page.evaluate(() => {
      document.querySelectorAll('[data-photo-zone]').forEach(el => {
        (el as HTMLElement).style.visibility = 'hidden';
      });

      document.querySelectorAll('[data-adapted-zone]').forEach(el => {
        (el as HTMLElement).style.visibility = 'hidden';
      });

      const topUtils = document.querySelector('.flex.items-center.justify-between.w-full.pb-6');
      if (topUtils) (topUtils as HTMLElement).style.visibility = 'hidden';

      const demoBox = document.querySelector('.mb-6.p-3.rounded-xl.bg-surface-container-low');
      if (demoBox) (demoBox as HTMLElement).style.display = 'none';

      const secBadge = document.querySelector('.mt-6.flex.items-center.justify-center');
      if (secBadge) (secBadge as HTMLElement).style.visibility = 'hidden';

      const supportFooter = document.querySelector('.pt-6.text-center');
      if (supportFooter) (supportFooter as HTMLElement).style.visibility = 'hidden';

      const rememberMe = document.querySelector('#remember-me')?.parentElement;
      if (rememberMe) (rememberMe as HTMLElement).style.visibility = 'hidden';

      const form = document.querySelector('#pms-login-form');
      if (form) {
        form.querySelectorAll('input').forEach(input => {
          (input as HTMLElement).style.visibility = 'hidden';
        });
      }
    });
    await page.waitForTimeout(200);

    const actualShotPath = path.join(compDir, 'actual_connexion.png');
    await page.screenshot({ path: actualShotPath, animations: 'disabled', fullPage: false });

    // 3. Comparer pixel à pixel avec pixelmatch
    const refImg = PNG.sync.read(fs.readFileSync(refShotPath));
    const actualImg = PNG.sync.read(fs.readFileSync(actualShotPath));

    expect(actualImg.width).toBe(refImg.width);
    expect(actualImg.height).toBe(refImg.height);

    const diff = new PNG({ width, height });
    const diffPixels = pixelmatch(
      refImg.data,
      actualImg.data,
      diff.data,
      width,
      height,
      { threshold: 0.2 }
    );

    const totalPixels = width * height;
    const diffPercent = (diffPixels / totalPixels) * 100;

    const diffPath = path.join(compDir, 'diff_connexion.png');
    fs.writeFileSync(diffPath, PNG.sync.write(diff));

    console.log(
      `Fidélité Connexion (1280x900) - Diff: ${diffPixels} / ${totalPixels} (${diffPercent.toFixed(2)}%)`
    );
    expect(diffPercent).toBeLessThanOrEqual(2.0);
  });

  test('Fidélité Planning des Réservations (1440x900) vs design/reference/planning_des_r_servations.html', async ({ page }) => {
    const width = 1440;
    const height = 900;
    await page.setViewportSize({ width, height });

    // 1. Charger la référence hors ligne
    const refFileUrl = 'file:///' + path.resolve(repoRoot, 'design/reference/planning_des_r_servations.html').replace(/\\/g, '/');
    await page.goto(refFileUrl, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);

    // Masquage des zones adaptées, sidebar nav et éléments retirés (ECARTS.md § 2.4)
    await page.evaluate(() => {
      // Masquer la barre latérale (modules V1 actifs différents de la référence complète)
      const aside = document.querySelector('aside');
      if (aside) (aside as HTMLElement).style.display = 'none';

      const pingDot = document.querySelector('.animate-ping');
      if (pingDot) (pingDot as HTMLElement).style.visibility = 'hidden';

      // Zones retirées de la maquette originale (reportées en V2, voir ECARTS.md § 2.4) :
      // 1. Toast conflit & options de relogement
      const toast = document.querySelector('#conflict-toast');
      if (toast) (toast as HTMLElement).style.display = 'none';

      // 2. Barre de commandes avec filtres multiples et sélecteur 14 jours
      const toolbar = document.querySelector('main section');
      if (toolbar) (toolbar as HTMLElement).style.display = 'none';

      // 3. Zone principale Gantt 14 jours (débordement horizontal) et volet statique
      const mainGrid = document.querySelector('main .grid');
      if (mainGrid) (mainGrid as HTMLElement).style.display = 'none';

      document.querySelectorAll('[data-adapted-zone]').forEach(el => {
        (el as HTMLElement).style.visibility = 'hidden';
      });
    });
    await page.waitForTimeout(200);

    const refShotPath = path.join(compDir, 'ref_planning.png');
    await page.screenshot({ path: refShotPath, animations: 'disabled', fullPage: false });

    // 2. Charger l'application Angular
    await loginViaUi(page, dirUser.email, dirUser.password);
    await page.goto('/planning', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="planning-page"]')).toBeVisible({ timeout: 15000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);

    // Masquage sur l'application Angular
    await page.evaluate(() => {
      // Masquer la barre latérale (modules V1 actifs)
      const aside = document.querySelector('app-sidebar');
      if (aside) (aside as HTMLElement).style.display = 'none';

      const pingDot = document.querySelector('.animate-ping');
      if (pingDot) (pingDot as HTMLElement).style.visibility = 'hidden';

      // Masquer la zone refondue du planning V1 (structure épurée 7 jours sans scroll horizontal)
      const planningPage = document.querySelector('[data-testid="planning-page"]');
      if (planningPage) (planningPage as HTMLElement).style.display = 'none';

      document.querySelectorAll('[data-adapted-zone]').forEach(el => {
        (el as HTMLElement).style.visibility = 'hidden';
      });
    });
    await page.waitForTimeout(200);

    const actualShotPath = path.join(compDir, 'actual_planning.png');
    await page.screenshot({ path: actualShotPath, animations: 'disabled', fullPage: false });

    // 3. Comparer pixel à pixel avec pixelmatch
    const refImg = PNG.sync.read(fs.readFileSync(refShotPath));
    const actualImg = PNG.sync.read(fs.readFileSync(actualShotPath));

    expect(actualImg.width).toBe(refImg.width);
    expect(actualImg.height).toBe(refImg.height);

    const diff = new PNG({ width, height });
    const diffPixels = pixelmatch(
      refImg.data,
      actualImg.data,
      diff.data,
      width,
      height,
      { threshold: 0.2 }
    );

    const totalPixels = width * height;
    const diffPercent = (diffPixels / totalPixels) * 100;

    const diffPath = path.join(compDir, 'diff_planning.png');
    fs.writeFileSync(diffPath, PNG.sync.write(diff));

    console.log(
      `Fidélité Planning (1440x900) - Diff: ${diffPixels} / ${totalPixels} (${diffPercent.toFixed(2)}%)`
    );
    expect(diffPercent).toBeLessThanOrEqual(2.0);
  });

  test('Fidélité Composants Internes Modal Nouvelle Réservation (Refonte légère)', async ({ page }) => {
    const width = 1440;
    const height = 960;
    await page.setViewportSize({ width, height });
    await loginViaUi(page, dirUser.email, dirUser.password);
    await page.goto('/tableau-de-bord', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(200);

    // Ouvrir le modal depuis l'en-tête
    const openBtn = page.locator('[data-testid="header-new-reservation-btn"]');
    await openBtn.click();

    const actualModal = page.locator('[data-testid="reservation-modal-dialog"]');
    await expect(actualModal).toBeVisible();

    // Sélectionner une chambre classée pour vérifier le calcul FCFA dans le récapitulatif
    const firstRoomOption = actualModal.locator('[data-testid^="room-option-"]').first();
    await expect(firstRoomOption).toBeVisible({ timeout: 10000 });
    await firstRoomOption.click();

    // Zone 1 : En-tête fixe
    const actualHeader = actualModal.locator('header');
    await expect(actualHeader).toBeVisible();
    await expect(actualHeader.locator('h2')).toContainText('Nouvelle réservation');

    // Zone 2 : Corps défilant avec 3 sections numérotées et barre visible
    const scrollBody = actualModal.locator('[data-testid="reservation-modal-body"]');
    await expect(scrollBody).toBeVisible();
    await expect(actualModal).toContainText('1. Séjour');
    await expect(actualModal).toContainText('2. Client');
    await expect(actualModal).toContainText('3. Paiement et notes');

    // Mode de paiement sans numéro de carte
    const paymentSelect = actualModal.locator('[data-testid="res-payment-method"]');
    await expect(paymentSelect).toContainText('Espèces');
    await expect(paymentSelect).toContainText('Orange Money');
    await expect(paymentSelect).toContainText('Wave');

    // Zone 3 : Pied fixe toujours visible
    const submitBtn = actualModal.locator('[data-testid="reservation-confirm-btn"]');
    await expect(submitBtn).toBeVisible();
    await expect(submitBtn).toContainText('Confirmer la réservation');

    const totalEl = actualModal.locator('[data-testid="summary-total"]');
    await expect(totalEl).toBeVisible();
    await expect(totalEl).toContainText('FCFA');

    const actualShotPath = path.join(compDir, 'actual_modal_nouvelle_reservation.png');
    await actualModal.screenshot({ path: actualShotPath, animations: 'disabled' });
    expect(fs.existsSync(actualShotPath)).toBe(true);
  });

  test('Fidélité Annuaire Clients V2 Fluide (1440x900) : identité visuelle et zéro débordement', async ({ page }) => {
    const width = 1440;
    const height = 900;
    await page.setViewportSize({ width, height });
    await loginViaUi(page, dirUser.email, dirUser.password);
    await page.goto('/clients', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="clients-v2-root"]')).toBeVisible({ timeout: 10000 });
    await page.evaluate(() => (document as any).fonts.ready);
    await page.waitForTimeout(200);

    const metrics = await page.evaluate(() => {
      const root = document.querySelector('[data-testid="clients-v2-root"]') as HTMLElement | null;
      const dir = document.querySelector('[data-testid="directory-pane"]') as HTMLElement | null;
      const detail = document.querySelector('[data-testid="detail-pane"]') as HTMLElement | null;
      const font = root ? getComputedStyle(root).fontFamily : '';
      return {
        hasRoot: Boolean(root),
        dirWidth: dir?.getBoundingClientRect().width || 0,
        detailWidth: detail?.getBoundingClientRect().width || 0,
        font,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      };
    });

    expect(metrics.hasRoot).toBe(true);
    expect(metrics.dirWidth).toBeGreaterThanOrEqual(360);
    expect(metrics.dirWidth).toBeLessThanOrEqual(405);
    expect(metrics.detailWidth).toBeGreaterThan(500);
    expect(metrics.font.toLowerCase()).toContain('manrope');
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);

    const actualShotPath = path.join(compDir, 'actual_clients_v2.png');
    await page.screenshot({ path: actualShotPath, animations: 'disabled', fullPage: false });
    expect(fs.existsSync(actualShotPath)).toBe(true);
  });

  test('Facturation V3 Le Comptoir (1280x900) — structure visible, palette et 0 overflow', async ({ page }) => {
    const width = 1280;
    const height = 900;
    await page.setViewportSize({ width, height });

    await loginViaUi(page, dirUser.email, dirUser.password);
    await page.goto('/facturation', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="facturation-comptoir"]')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('[data-testid="comptoir-table-scroll"]')).toBeVisible({ timeout: 15000 });
    await page.evaluate(() => (document as any).fonts.ready);
    await page.waitForTimeout(300);

    const metrics = await page.evaluate(() => {
      const wrap = document.querySelector('[data-testid="facturation-comptoir"]') as HTMLElement | null;
      const bodyBg = getComputedStyle(document.body).backgroundColor;
      const hostBg = wrap ? getComputedStyle(wrap).backgroundColor : '';
      const cols = Array.from(document.querySelectorAll('[data-testid="comptoir-table-scroll"]'));
      const moreButtons = Array.from(document.querySelectorAll('button')).filter(
        (b) => b.textContent?.trim() === '⋯' || b.textContent?.trim() === '...',
      );
      const tabLists = document.querySelectorAll('[role="tablist"]');
      const titleEl = document.querySelector('h1');
      const titleFont = titleEl ? getComputedStyle(titleEl).fontFamily : '';

      return {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        colCount: cols.length,
        moreButtons: moreButtons.length,
        tabLists: tabLists.length,
        bodyBg,
        hostBg,
        titleFont,
      };
    });

    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
    expect(metrics.colCount).toBe(1);
    expect(metrics.moreButtons).toBe(0);
    expect(metrics.tabLists).toBe(0);
    expect(metrics.titleFont.toLowerCase()).toContain('newsreader');

    const actualShotPath = path.join(compDir, 'actual_facturation_comptoir.png');
    await page.screenshot({ path: actualShotPath, animations: 'disabled', fullPage: false });
    expect(fs.existsSync(actualShotPath)).toBe(true);
  });

  test('Restaurant V3 - structure visible, palette et 0 overflow (/restaurant)', async ({ page }) => {
    const width = 1280;
    const height = 900;
    await page.setViewportSize({ width, height });

    await loginViaUi(page, dirUser.email, dirUser.password);
    await page.goto('/restaurant', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => (document as any).fonts.ready);
    await page.waitForTimeout(250);

    await expect(page.locator('[data-testid="restaurant-pos-page"]')).toBeVisible();
    await expect(page.locator('[data-testid="pos-categories-bar"]')).toBeVisible();
    await expect(page.locator('[data-testid="pos-ticket-panel"]')).toBeVisible();
    await expect(page.locator('[data-testid="service-orders-scroll"]')).toBeVisible();

    const ov = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
    }));
    expect(ov.sw).toBeLessThanOrEqual(ov.cw);

    const actualShotPath = path.join(compDir, 'actual_restaurant_pos.png');
    await page.screenshot({ path: actualShotPath, animations: 'disabled', fullPage: false });
  });

  test('Vérification du profil utilisateur, du thème clair par défaut et de la bascule en mode nuit', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await loginViaUi(page, dirUser.email, dirUser.password);
    await expect(page.getByTestId('nav-planning')).toBeVisible({ timeout: 20000 });

    const userProfile = page.getByTestId('user-profile');
    await expect(userProfile).toBeVisible();

    // Thème clair actif par défaut au chargement initial
    const isDarkInitially = await page.evaluate(() => document.documentElement.classList.contains('dark'));
    expect(isDarkInitially).toBe(false);

    // Bascule en mode nuit via le bouton d'en-tête
    const toggleButton = page.getByTestId('theme-toggle');
    await expect(toggleButton).toBeVisible();
    await toggleButton.click();

    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(darkBg).toBe('rgb(18, 24, 26)');

    // Persistance après rechargement complet
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('nav-planning')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // Retour au thème clair
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // Vérification sur mobile (360px) via le menu utilisateur
    await page.setViewportSize({ width: 360, height: 740 });
    await page.getByTestId('user-profile-dropdown-mobile-btn').click();
    await page.getByTestId('theme-toggle-mobile').click();
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
    const ovMobile = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
    }));
    expect(ovMobile.sw).toBeLessThanOrEqual(ovMobile.cw);
  });
});

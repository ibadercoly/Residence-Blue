import { test, expect } from '@playwright/test';
import { loginViaUi } from './auth-e2e.helper';

const SHORT_MONTHS_FR = [
  'janv.',
  'févr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
] as const;

function todayDakarIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Dakar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDaysIso(dateIso: string, deltaDays: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return utc.toISOString().slice(0, 10);
}

function formatPeriodLabel(firstIso: string, lastIso: string): string {
  const [fy, fm, fd] = firstIso.split('-').map(Number);
  const [ly, lm, ld] = lastIso.split('-').map(Number);
  const fDay = String(fd).padStart(2, '0');
  const lDay = String(ld).padStart(2, '0');
  const fMonth = SHORT_MONTHS_FR[fm - 1];
  const lMonth = SHORT_MONTHS_FR[lm - 1];
  if (fy === ly && fm === lm) {
    return `${fDay} – ${lDay} ${lMonth} ${ly}`;
  }
  if (fy === ly) {
    return `${fDay} ${fMonth} – ${lDay} ${lMonth} ${ly}`;
  }
  return `${fDay} ${fMonth} ${fy} – ${lDay} ${lMonth} ${ly}`;
}

test.describe('Écran Planning des Réservations (/planning)', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await loginViaUi(page, 'fatou.ndiaye@residenceblue.sn', 'ThiesTeranga2024!');
    await page.goto('/planning', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="planning-page"]')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('[data-testid="planning-desktop-grid"]')).toBeVisible({ timeout: 15000 });
  });

  test('devrait afficher la page de planning avec le conteneur principal et les onglets', async ({ page }) => {
    await expect(page.locator('h1')).toContainText('Planning');
    await expect(page.locator('[data-testid="planning-page"]')).toContainText(
      'Occupation des 12 chambres • Résidence Blue Thiès',
    );
    await expect(page.locator('[data-testid="planning-header-new-btn"]')).toBeVisible();
    await expect(page.locator('[data-testid="planning-tab-rooms"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-testid="planning-tab-seminar"]')).toBeVisible();
  });

  test('devrait afficher la barre de commande temporelle, les filtres (>= 44px) et la légende', async ({
    page,
  }) => {
    const todayIso = todayDakarIso();
    const expectedLabel = formatPeriodLabel(todayIso, addDaysIso(todayIso, 6));

    await expect(page.locator('[data-testid="btn-prev-week"]')).toBeVisible();
    await expect(page.locator('[data-testid="btn-today"]')).toContainText("Aujourd'hui");
    await expect(page.locator('[data-testid="btn-next-week"]')).toBeVisible();
    await expect(page.locator('[data-testid="planning-period-label"]')).toContainText(expectedLabel);
    await expect(page.locator('[data-testid="planning-search-input"]')).toBeVisible();

    for (const testId of ['btn-prev-week', 'btn-today', 'btn-next-week', 'filter-all', 'filter-free', 'filter-occupied']) {
      const box = await page.locator(`[data-testid="${testId}"]`).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }

    const legend = page.locator('[data-testid="planning-legend"]');
    await expect(legend).toBeVisible();
    await expect(legend).toContainText('Confirmée');
    await expect(legend).toContainText('En séjour');
    await expect(legend).toContainText("Départ aujourd'hui");
  });

  test('devrait afficher les 3 indicateurs du jour (Arrivées, Départs, Chambres libres)', async ({ page }) => {
    const metrics = page.locator('[data-testid="planning-daily-metrics"]');
    await expect(metrics).toBeVisible();
    await expect(metrics).toContainText("Arrivées aujourd'hui");
    await expect(metrics).toContainText("Départs aujourd'hui");
    await expect(metrics).toContainText('Chambres libres');

    const arrivals = Number((await page.locator('[data-testid="metric-arrivals"]').textContent())?.trim());
    const departures = Number((await page.locator('[data-testid="metric-departures"]').textContent())?.trim());
    const free = Number((await page.locator('[data-testid="metric-free"]').textContent())?.trim());

    expect(Number.isInteger(arrivals) && arrivals >= 0).toBe(true);
    expect(Number.isInteger(departures) && departures >= 0).toBe(true);
    expect(Number.isInteger(free) && free >= 0 && free <= 12).toBe(true);
  });

  test("devrait afficher les 12 chambres et la colonne Aujourd'hui mise en avant", async ({ page }) => {
    const gridBody = page.locator('[data-testid="grid-body"]');
    await expect(gridBody.locator('> div')).toHaveCount(12);

    const roomNumbers = ['101', '102', '103', '104', '105', '106', '201', '202', '203', '204', '301', '302'];
    for (const num of roomNumbers) {
      await expect(page.locator(`[data-testid="room-row-${num}"]`)).toBeVisible();
    }

    const todayCol = page.locator('[data-testid="day-header-0"]');
    await expect(todayCol).toHaveAttribute('data-is-today', 'true');
    await expect(todayCol).toHaveAttribute('data-date-iso', todayDakarIso());
    await expect(todayCol).toHaveClass(/bg-primary-container/);
  });

  test("devrait naviguer entre semaine précédente, semaine suivante et revenir à Aujourd'hui", async ({
    page,
  }) => {
    const todayIso = todayDakarIso();
    const currentLabel = formatPeriodLabel(todayIso, addDaysIso(todayIso, 6));
    const nextLabel = formatPeriodLabel(addDaysIso(todayIso, 7), addDaysIso(todayIso, 13));
    const prevLabel = formatPeriodLabel(addDaysIso(todayIso, -7), addDaysIso(todayIso, -1));

    const periodLabel = page.locator('[data-testid="planning-period-label"]');
    await expect(periodLabel).toContainText(currentLabel);

    await page.locator('[data-testid="btn-next-week"]').click();
    await expect(periodLabel).toContainText(nextLabel);

    await page.locator('[data-testid="btn-today"]').click();
    await expect(periodLabel).toContainText(currentLabel);

    await page.locator('[data-testid="btn-prev-week"]').click();
    await expect(periodLabel).toContainText(prevLabel);

    await page.locator('[data-testid="btn-today"]').click();
    await expect(periodLabel).toContainText(currentLabel);
  });

  test('devrait filtrer les chambres par recherche de numéro puis réinitialiser', async ({ page }) => {
    const searchInput = page.locator('[data-testid="planning-search-input"]');
    await searchInput.fill('301');

    await expect(page.locator('[data-testid="room-row-301"]')).toBeVisible();
    await expect(page.locator('[data-testid="room-row-101"]')).toHaveCount(0);

    await searchInput.fill('');
    await expect(page.locator('[data-testid="grid-body"] > div')).toHaveCount(12);
    await expect(page.locator('[data-testid="room-row-101"]')).toBeVisible();
  });

  test("devrait basculer entre l'onglet Chambres et l'onglet Salle de séminaire", async ({ page }) => {
    await page.locator('[data-testid="planning-tab-seminar"]').click();
    await expect(page.locator('[data-testid="planning-tab-seminar"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-testid="planning-page"]')).toContainText(
      'Calendrier de la salle de séminaire • Résidence Blue Thiès',
    );
    await expect(page.locator('[data-testid="planning-desktop-grid"]')).toHaveCount(0);

    await page.locator('[data-testid="planning-tab-rooms"]').click();
    await expect(page.locator('[data-testid="planning-tab-rooms"]')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-testid="planning-desktop-grid"]')).toBeVisible();
  });

  test('devrait ouvrir la modale Nouvelle réservation depuis le bouton en-tête et depuis une case libre', async ({
    page,
  }) => {
    await page.locator('[data-testid="planning-header-new-btn"]').click();
    const modal = page.locator('[data-testid="reservation-modal-dialog"]');
    await expect(modal).toBeVisible({ timeout: 10000 });
    await page.locator('[data-testid="reservation-modal-close"]').click();
    await expect(modal).not.toBeVisible();

    await page.locator('[data-testid="filter-free"]').click();
    const freeSlot = page.locator('[data-testid="grid-body"] [data-testid^="slot-"]').first();
    await expect(freeSlot).toBeVisible();
    await freeSlot.click();
    await expect(modal).toBeVisible({ timeout: 10000 });
    await page.locator('[data-testid="reservation-modal-close"]').click();
    await expect(modal).not.toBeVisible();
  });
});

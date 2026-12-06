import { test, expect, APIRequestContext } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { getApiAuthHeaders, loginViaUi } from './auth-e2e.helper';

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

async function createE2eGuest(
  request: APIRequestContext,
  headers: Record<string, string>,
  firstName: string,
  lastName: string,
): Promise<{ id: string; fullName: string }> {
  const res = await request.post('/api/guests', {
    headers,
    data: {
      civility: 'M.',
      firstName,
      lastName,
      phone: `+22177${Math.floor(1000000 + Math.random() * 8999999)}`,
      email: `${lastName.toLowerCase().replace(/[^a-z0-9]/g, '')}.${Date.now()}@e2e.residenceblue.sn`,
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  return res.json();
}

test.describe('Refonte Écran Planning - Zero Scroll Horizontal & Ergonomie', () => {
  const screenshotsDir = path.resolve(process.cwd(), 'docs/design/comparaisons');

  let headers: Record<string, string> = {};
  let todayIso = '';
  let mainRoomNumber = '';
  let freeRoomNumber = '';
  let guestMainName = '';
  let mainReservationId = '';
  let mainTotalFcfa = 0;
  let mainRemainingFcfa = 0;
  const createdReservationIds: string[] = [];

  test.beforeAll(async ({ playwright }) => {
    if (!fs.existsSync(screenshotsDir)) {
      fs.mkdirSync(screenshotsDir, { recursive: true });
    }

    const baseURL = process.env['E2E_BASE_URL'] || 'http://127.0.0.1:4201';
    const apiCtx = await playwright.request.newContext({ baseURL });
    try {
      headers = await getApiAuthHeaders(apiCtx);
      todayIso = todayDakarIso();
      const plus4 = addDaysIso(todayIso, 4);
      const minus2 = addDaysIso(todayIso, -2);
      const minus1 = addDaysIso(todayIso, -1);
      const plus2 = addDaysIso(todayIso, 2);
      const windowEnd = addDaysIso(todayIso, 7);

      const [roomsRes, initialResListRes] = await Promise.all([
        apiCtx.get('/api/rooms', { headers }),
        apiCtx.get('/api/reservations', { headers }),
      ]);
      expect(roomsRes.ok()).toBe(true);
      expect(initialResListRes.ok()).toBe(true);

      const rooms = (await roomsRes.json()) as Array<{
        id: string;
        number: string;
        category: string;
        isActive?: boolean;
        status?: string;
        isUnclassified?: boolean;
        tariffCategoryId?: string | null;
      }>;
      const initialList = (await initialResListRes.json()) as Array<{
        id: string;
        guestName?: string;
        roomNumber: string;
        checkInDate: string;
        checkOutDate: string;
        status: string;
      }>;
      // Nettoyer d'éventuelles réservations résiduelles d'un redémarrage de worker
      for (const r of initialList) {
        if (
          r.status !== 'CANCELLED' &&
          /(Refonte_|Depart_|Sejour_)/.test(r.guestName || '')
        ) {
          await apiCtx
            .post(`/api/reservations/${r.id}/cancel`, {
              headers,
            })
            .catch(() => {});
        }
      }
      const existing = (
        await (await apiCtx.get('/api/reservations', { headers })).json()
      ) as typeof initialList;

      const isBusyInWindow = (roomNumber: string) =>
        existing.some(
          (r) =>
            r.roomNumber === roomNumber &&
            r.status !== 'CANCELLED' &&
            r.checkInDate < windowEnd &&
            r.checkOutDate > minus2,
        );

      const availableRooms = rooms.filter(
        (r) =>
          r.isActive !== false &&
          r.status !== 'MAINTENANCE' &&
          !r.isUnclassified &&
          !String(r.category || '').toLowerCase().includes('classer') &&
          !isBusyInWindow(r.number),
      );
      expect(availableRooms.length).toBeGreaterThanOrEqual(4);

      const mainRoom =
        availableRooms.find((r) => r.number === '301') ??
        availableRooms.find((r) => r.category.toUpperCase() === 'SUITE') ??
        availableRooms[0];
      const departRoom = availableRooms.find((r) => r.number !== mainRoom.number)!;
      const stayRoom = availableRooms.find(
        (r) => r.number !== mainRoom.number && r.number !== departRoom.number,
      )!;
      const emptyRoom =
        availableRooms.find(
          (r) =>
            r.number === '106' &&
            r.number !== mainRoom.number &&
            r.number !== departRoom.number &&
            r.number !== stayRoom.number,
        ) ??
        availableRooms.find(
          (r) =>
            r.number !== mainRoom.number &&
            r.number !== departRoom.number &&
            r.number !== stayRoom.number,
        )!;

      mainRoomNumber = mainRoom.number;
      freeRoomNumber = emptyRoom.number;

      const suffix = Date.now().toString().slice(-5);
      const guestMain = await createE2eGuest(apiCtx, headers, 'Diop', `Refonte_${suffix}`);
      const guestDepart = await createE2eGuest(apiCtx, headers, 'Fall', `Depart_${suffix}`);
      const guestStay = await createE2eGuest(apiCtx, headers, 'Ndiaye', `Sejour_${suffix}`);
      guestMainName = guestMain.fullName;

      // 1. Arrivée aujourd'hui (4 nuits) -> visible en Arrivées + grille + test Prolonger
      const rMain = await apiCtx.post('/api/reservations', {
        headers,
        data: {
          guestId: guestMain.id,
          roomNumber: mainRoomNumber,
          checkInDate: todayIso,
          checkOutDate: plus4,
          adultsCount: 2,
          childrenCount: 0,
          depositFcfa: 50000,
          breakfastIncluded: true,
        },
      });
      expect(rMain.status(), await rMain.text()).toBe(201);
      const rMainBody = (await rMain.json()) as {
        id: string;
        totalFcfa: number;
        remainingFcfa: number;
      };
      mainReservationId = rMainBody.id;
      mainTotalFcfa = rMainBody.totalFcfa;
      mainRemainingFcfa = rMainBody.remainingFcfa;
      createdReservationIds.push(rMainBody.id);

      // 2. Départ aujourd'hui
      const rDepart = await apiCtx.post('/api/reservations', {
        headers,
        data: {
          guestId: guestDepart.id,
          roomNumber: departRoom.number,
          checkInDate: minus2,
          checkOutDate: todayIso,
          adultsCount: 1,
          childrenCount: 0,
          depositFcfa: 0,
        },
      });
      expect(rDepart.status(), await rDepart.text()).toBe(201);
      const rDepartBody = (await rDepart.json()) as { id: string };
      createdReservationIds.push(rDepartBody.id);

      // 3. En séjour aujourd'hui (check-in hier, départ après-demain)
      const rStay = await apiCtx.post('/api/reservations', {
        headers,
        data: {
          guestId: guestStay.id,
          roomNumber: stayRoom.number,
          checkInDate: minus1,
          checkOutDate: plus2,
          adultsCount: 1,
          childrenCount: 0,
          depositFcfa: 0,
        },
      });
      expect(rStay.status(), await rStay.text()).toBe(201);
      const rStayBody = (await rStay.json()) as { id: string };
      createdReservationIds.push(rStayBody.id);
      await apiCtx.post(`/api/reservations/${rStayBody.id}/check-in`, { headers });
    } finally {
      await apiCtx.dispose();
    }
  });

  test.afterAll(async ({ playwright }) => {
    const baseURL = process.env['E2E_BASE_URL'] || 'http://127.0.0.1:4201';
    const apiCtx = await playwright.request.newContext({ baseURL });
    try {
      const cleanupHeaders = headers.Authorization ? headers : await getApiAuthHeaders(apiCtx);
      for (const id of createdReservationIds) {
        await apiCtx
          .post(`/api/reservations/${id}/cancel`, {
            headers: cleanupHeaders,
          })
          .catch(() => {});
      }
    } finally {
      await apiCtx.dispose();
    }
  });

  test.beforeEach(async ({ page }) => {
    await loginViaUi(page, 'fatou.ndiaye@residenceblue.sn', 'ThiesTeranga2024!');
  });

  const viewports = [
    { width: 360, height: 740, label: 'mobile-small' },
    { width: 768, height: 1024, label: 'tablet' },
    { width: 1024, height: 768, label: 'desktop-compact' },
    { width: 1440, height: 900, label: 'desktop-wide' },
  ];

  for (const vp of viewports) {
    test(`Vérification stricte de non-débordement horizontal à ${vp.width}px (${vp.label})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/planning', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-testid="planning-page"]')).toBeVisible({ timeout: 10000 });
      if (vp.width < 768) {
        await expect(page.locator('[data-testid="planning-mobile-view"]')).toBeVisible();
      } else {
        await expect(page.locator('[data-testid="planning-desktop-grid"]')).toBeVisible();
      }

      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        bodyScrollWidth: document.body.scrollWidth,
        bodyClientWidth: document.body.clientWidth,
      }));

      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
      expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.bodyClientWidth);

      const shotPath = path.join(screenshotsDir, `planning_noscroll_${vp.width}px.png`);
      await page.screenshot({ path: shotPath, fullPage: false });
      expect(fs.existsSync(shotPath)).toBe(true);
    });
  }

  test("Structure complète : En-tête, 3 chiffres du jour, barre d'outils, grille 7 jours et légende", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/planning', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="planning-desktop-grid"]')).toBeVisible({
      timeout: 10000,
    });

    // 1. En-tête
    await expect(page.locator('h1')).toContainText('Planning');
    await expect(page.locator('[data-testid="planning-header-new-btn"]')).toBeVisible();

    // 2. Bande de 3 chiffres du jour
    const metricsSection = page.locator('[data-testid="planning-daily-metrics"]');
    await expect(metricsSection).toBeVisible();
    await expect(page.locator(`[data-testid="res-bar-${mainReservationId}"]`)).toBeVisible({
      timeout: 10000,
    });
    const arrivalsText = await page.locator('[data-testid="metric-arrivals"]').textContent();
    const departuresText = await page.locator('[data-testid="metric-departures"]').textContent();
    expect(Number(arrivalsText?.trim())).toBeGreaterThanOrEqual(1);
    expect(Number(departuresText?.trim())).toBeGreaterThanOrEqual(1);
    await expect(page.locator('[data-testid="metric-free"]')).toBeVisible();

    // 3. Barre d'outils (période dynamique Dakar)
    const toolbar = page.locator('[data-testid="planning-toolbar"]');
    await expect(toolbar).toBeVisible();
    const currentWeekLabel = formatPeriodLabel(todayIso, addDaysIso(todayIso, 6));
    const nextWeekLabel = formatPeriodLabel(addDaysIso(todayIso, 7), addDaysIso(todayIso, 13));
    await expect(page.locator('[data-testid="planning-period-label"]')).toContainText(
      currentWeekLabel,
    );

    await page.locator('[data-testid="btn-next-week"]').click();
    await expect(page.locator('[data-testid="planning-period-label"]')).toContainText(nextWeekLabel);

    await page.locator('[data-testid="btn-today"]').click();
    await expect(page.locator('[data-testid="planning-period-label"]')).toContainText(
      currentWeekLabel,
    );

    // Recherche par nom de client
    const searchInput = page.locator('[data-testid="planning-search-input"]');
    await searchInput.fill(guestMainName);
    await expect(page.locator(`[data-testid="room-row-${mainRoomNumber}"]`)).toBeVisible();
    await expect(page.locator(`[data-testid="room-row-${freeRoomNumber}"]`)).toHaveCount(0);

    // Effacer recherche
    await searchInput.fill('');
    await expect(page.locator(`[data-testid="room-row-${freeRoomNumber}"]`)).toBeVisible();

    // Filtre unique Toutes / Libres / Occupées
    await page.locator('[data-testid="filter-free"]').click();
    await expect(page.locator(`[data-testid="room-row-${freeRoomNumber}"]`)).toBeVisible();

    await page.locator('[data-testid="filter-all"]').click();
    await expect(page.locator('[data-testid="grid-body"] > div')).toHaveCount(12);

    // 4. Grille 7 jours et colonnes de jours
    const gridHeader = page.locator('[data-testid="grid-header"]');
    await expect(gridHeader).toBeVisible();
    for (let i = 0; i < 7; i++) {
      await expect(page.locator(`[data-testid="day-header-${i}"]`)).toBeVisible();
    }

    // Jour actuel surligné (jour 0)
    await expect(page.locator('[data-testid="day-header-0"]')).toHaveClass(/bg-primary-container/);

    // Légende sous la grille (3 couleurs seulement)
    const legend = page.locator('[data-testid="planning-legend"]');
    await expect(legend).toBeVisible();
    await expect(legend).toContainText('Confirmée');
    await expect(legend).toContainText('En séjour');
    await expect(legend).toContainText("Départ aujourd'hui");
  });

  test('Parcours réservation : ouverture sur case vide, refus doublon sur chambre occupée', async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/planning', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="planning-desktop-grid"]')).toBeVisible({
      timeout: 10000,
    });

    // 1. Clic sur une case vide (chambre libre, jour 2) -> ouvre Nouvelle réservation avec la chambre présélectionnée
    await page.locator(`[data-testid="slot-${freeRoomNumber}-2"]`).click();
    const modal = page.locator('[data-testid="reservation-modal-dialog"]');
    await expect(modal).toBeVisible({ timeout: 10000 });
    await expect(page.locator('[data-testid="res-checkin-input"]')).toHaveValue(
      addDaysIso(todayIso, 2),
    );
    await expect(page.locator('[data-testid="reservation-summary-desktop"]')).toContainText(
      `Ch. ${freeRoomNumber}`,
    );

    // Fermer la modale
    await page.locator('[data-testid="reservation-modal-close"]').click();
    await expect(modal).not.toBeVisible();

    // 2. Tentative de réservation en doublon sur chambre occupée :
    // - Côté UI : la chambre occupée n'est pas proposée dans available-rooms-list sur la période occupée
    await page.locator('[data-testid="planning-header-new-btn"]').click();
    await expect(modal).toBeVisible();
    await page.locator('[data-testid="res-checkin-input"]').fill(todayIso);
    await page.locator('[data-testid="res-checkout-input"]').fill(addDaysIso(todayIso, 4));
    await page.locator('[data-testid="category-filter-ALL"]').click();
    await expect(page.locator('[data-testid="available-rooms-list"]')).toBeVisible();
    await expect(page.locator(`[data-testid="room-option-${mainRoomNumber}"]`)).toHaveCount(0);

    // - Côté API : soumission directe sur chambre occupée -> 409 Conflict
    const dupGuest = await createE2eGuest(request, headers, 'Doublon', `Test_${Date.now()}`);
    const dupRes = await request.post('/api/reservations', {
      headers,
      data: {
        guestId: dupGuest.id,
        roomNumber: mainRoomNumber,
        checkInDate: todayIso,
        checkOutDate: addDaysIso(todayIso, 4),
        adultsCount: 1,
        childrenCount: 0,
      },
    });
    expect(dupRes.status()).toBe(409);

    // Fermer via Escape + confirmation intégrée de saisie non enregistrée
    await page.keyboard.press('Escape');
    const discardConfirm = page.locator('[data-testid="reservation-discard-confirm"]');
    if (await discardConfirm.isVisible().catch(() => false)) {
      await page.locator('[data-testid="reservation-discard-confirm-btn"]').click();
    }
    await expect(modal).not.toBeVisible();
  });

  test("Panneau de détail : 6 champs stricts, 4 boutons d'action et accessibilité Échap", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/planning', { waitUntil: 'domcontentloaded' });
    const bar = page.locator(`[data-testid="res-bar-${mainReservationId}"]`);
    await expect(bar).toBeVisible({ timeout: 10000 });
    await bar.click();

    const drawer = page.locator('[data-testid="planning-detail-drawer"]');
    await expect(drawer).toBeVisible();

    // Vérification des 6 champs
    await expect(page.locator('[data-testid="drawer-client-name"]')).toHaveText(guestMainName);
    await expect(page.locator('[data-testid="drawer-room-number"]')).toContainText(mainRoomNumber);
    await expect(page.locator('[data-testid="drawer-dates"]')).toContainText(todayIso);
    await expect(page.locator('[data-testid="drawer-nights"]')).toContainText('4 nuits');
    const fcfaRegex = (n: number) =>
      new RegExp(`${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '[\\s\\u00a0\\u202f]?')}\\s*FCFA`);
    await expect(page.locator('[data-testid="drawer-total"]')).toContainText(
      fcfaRegex(mainTotalFcfa),
    );
    await expect(page.locator('[data-testid="drawer-remaining"]')).toContainText(
      fcfaRegex(mainRemainingFcfa),
    );

    // Vérification des 4 boutons d'action
    await expect(page.locator('[data-testid="drawer-btn-modifier"]')).toBeVisible();
    await expect(page.locator('[data-testid="drawer-btn-prolonger"]')).toBeVisible();
    await expect(page.locator('[data-testid="drawer-btn-checkin-checkout"]')).toBeVisible();
    await expect(page.locator('[data-testid="drawer-btn-annuler"]')).toBeVisible();

    // Prolonger (+1 nuit)
    await page.locator('[data-testid="drawer-btn-prolonger"]').click();
    await expect(page.locator('[data-testid="drawer-nights"]')).toContainText('5 nuits', {
      timeout: 8000,
    });

    // Fermeture avec la touche Échap
    await page.keyboard.press('Escape');
    await expect(drawer).not.toBeVisible();
  });

  test('Version mobile (< 768 px) : disparition grille, sélecteur 7 pastilles, 3 sections, bouton flottant', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/planning', { waitUntil: 'domcontentloaded' });
    const mobileView = page.locator('[data-testid="planning-mobile-view"]');
    await expect(mobileView).toBeVisible({ timeout: 10000 });

    // La grille bureau est masquée
    await expect(page.locator('[data-testid="planning-desktop-grid"]')).toBeHidden();

    // Sélecteur 7 pastilles
    const pills = page.locator('[data-testid="mobile-day-selector"] button');
    await expect(pills).toHaveCount(7);

    // 3 sections présentes : Arrivées, Départs, En séjour
    await expect(mobileView).toContainText('Arrivées');
    await expect(mobileView).toContainText('Départs');
    await expect(mobileView).toContainText('En séjour');

    // Clic sur une carte mobile -> ouvre le panneau de détail en bas
    const firstMobileCard = page.locator(`[data-testid="mobile-card-${mainReservationId}"]`);
    await expect(firstMobileCard).toBeVisible({ timeout: 10000 });
    await firstMobileCard.click();

    const drawer = page.locator('[data-testid="planning-detail-drawer"]');
    await expect(drawer).toBeVisible();

    // Fermer le tiroir via le bouton close
    await page.locator('[data-testid="drawer-close-btn"]').click();
    await expect(drawer).not.toBeVisible();

    // Le bouton "+ Nouvelle réservation" reste fixé en bas
    const floatingBtn = page.locator('[data-testid="mobile-floating-new-btn"]');
    await expect(floatingBtn).toBeVisible();
  });
});

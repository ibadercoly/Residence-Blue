import { test, expect, APIRequestContext } from '@playwright/test';
import {
  createE2eUser,
  deleteE2eUsers,
  getApiAuthHeaders,
  loginViaUi,
} from './auth-e2e.helper';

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
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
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
      email: `secdepart.${Date.now()}@e2e.residenceblue.sn`,
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  return res.json();
}

test.describe('Sécurisation du workflow Check-out (Facturation / Chambres / Planning)', () => {
  test.describe.configure({ mode: 'serial' });

  const baseURL = process.env['E2E_BASE_URL'] || 'http://127.0.0.1:4201';
  let headers: Record<string, string> = {};
  let dirUser: { email: string; password: string } | null = null;
  let roomId = '';
  let roomNumber = '';
  let reservationId = '';
  let invoiceId = '';
  let guestName = '';

  test.beforeAll(async ({ playwright }) => {
    dirUser = createE2eUser('DIRECTION');
    const req = await playwright.request.newContext({ baseURL });
    try {
      headers = await getApiAuthHeaders(req);
      const todayIso = todayDakarIso();
      const checkOutIso = addDaysIso(todayIso, 2);

      const [availRes, roomsRes] = await Promise.all([
        req.get(`/api/rooms/available?checkIn=${todayIso}&checkOut=${checkOutIso}`, { headers }),
        req.get('/api/rooms', { headers }),
      ]);
      expect(availRes.status(), await availRes.text()).toBe(200);
      expect(roomsRes.status(), await roomsRes.text()).toBe(200);

      const availBody = (await availRes.json()) as {
        items?: Array<{ id: string; number: string }>;
      };
      const allRooms = (await roomsRes.json()) as Array<{
        id: string;
        number: string;
        status: string;
        isActive?: boolean;
      }>;
      const freeIds = new Set(
        allRooms.filter((r) => r.status === 'FREE' && r.isActive !== false).map((r) => r.id),
      );
      const pickedRoom = (availBody.items ?? []).find((r) => freeIds.has(r.id));
      expect(pickedRoom, 'Aucune chambre FREE disponible pour le test E2E').toBeTruthy();

      roomId = pickedRoom!.id;
      roomNumber = pickedRoom!.number;

      const guest = await createE2eGuest(req, headers, 'Ibrahima', `Depart${Date.now().toString().slice(-4)}`);
      guestName = guest.fullName;

      const createRes = await req.post('/api/reservations', {
        headers,
        data: {
          guestId: guest.id,
          roomNumber,
          checkInDate: todayIso,
          checkOutDate: checkOutIso,
          adultsCount: 1,
          childrenCount: 0,
          depositFcfa: 0,
        },
      });
      expect(createRes.status(), await createRes.text()).toBe(201);
      const created = await createRes.json();
      reservationId = created.id;

      const checkInRes = await req.post(`/api/reservations/${reservationId}/check-in`, { headers });
      expect(checkInRes.status(), await checkInRes.text()).toBe(200);

      const counterRes = await req.get(`/api/invoices/counter?search=${encodeURIComponent(guestName)}&limit=10`, {
        headers,
      });
      expect(counterRes.status(), await counterRes.text()).toBe(200);
      const counterBody = await counterRes.json();
      const inv =
        counterBody?.page?.items?.find((i: any) => i.reservationId === reservationId) ??
        counterBody?.page?.items?.[0];
      expect(inv?.id).toBeTruthy();
      invoiceId = inv.id;
    } finally {
      await req.dispose();
    }
  });

  test.afterAll(async ({ playwright }) => {
    const req = await playwright.request.newContext({ baseURL });
    try {
      if (dirUser && (roomId || reservationId)) {
        const dirHeaders = await getApiAuthHeaders(req, dirUser.email, dirUser.password);
        if (reservationId) {
          const resGet = await req.get(`/api/reservations/${reservationId}`, { headers: dirHeaders });
          if (resGet.ok()) {
            const body = await resGet.json();
            if (body.dbStatus !== 'CHECKED_OUT' && body.dbStatus !== 'CANCELLED') {
              await req.post(`/api/reservations/${reservationId}/check-out`, { headers: dirHeaders });
            }
          }
        }
        if (roomId) {
          await req.patch(`/api/rooms/${roomId}/status`, {
            headers: dirHeaders,
            data: { status: 'FREE', reason: 'Nettoyage E2E' },
          });
        }
      }
    } finally {
      await req.dispose();
      if (dirUser) {
        deleteE2eUsers([dirUser.email]);
      }
    }
  });

  test('1. Facturation : aucun bouton Check-out ni Clôturer sur la liste et sur la note (ouverte ou soldée)', async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await loginViaUi(page);

    await page.goto('/facturation', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="facturation-comptoir"]')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('[data-testid="comptoir-rows"]')).toContainText(guestName);
    await expect(
      page.locator('[data-testid="comptoir-rows"] button', { hasText: /Clôturer|Check-out/i }),
    ).toHaveCount(0);

    // Ouvrir la note ouverte : vérifier absence de bouton Check-out + info Planning visible
    await page.goto(`/facturation/${invoiceId}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="btn-download-pdf"]')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('[data-testid="btn-print-note"]')).toBeVisible();
    await expect(page.locator('[data-testid="btn-checkout"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="forced-checkout-box"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="checkout-planning-info"]')).toContainText(
      "Le départ du client s'effectue depuis le Planning.",
    );

    // Solder la note en totalité et vérifier que même soldée, aucun bouton Check-out n'apparaît
    await page.locator('[data-testid="pay-method-CASH"]').click();
    await page.locator('[data-testid="btn-solder"]').click();
    await page.locator('[data-testid="btn-submit-payment"]').click();
    await expect(page.locator('[data-testid="note-status-badge"]')).toContainText('Soldée');
    await expect(page.locator('[data-testid="btn-checkout"]')).toHaveCount(0);

    // Vérifier onglet "Soldées du jour" dans /facturation : pas de bouton Clôturer ni Check-out
    await page.goto('/facturation', { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="filter-pill-PAID_TODAY"]').click();
    await expect(page.locator('[data-testid="comptoir-rows"]')).toContainText(guestName);
    await expect(
      page.locator('[data-testid="comptoir-rows"] button', { hasText: /Clôturer|Check-out/i }),
    ).toHaveCount(0);

    // Sécurité API : POST /api/invoices/:id/checkout refusé (403)
    const apiCheckout = await request.post(`/api/invoices/${invoiceId}/checkout`, {
      headers,
      data: {},
    });
    expect(apiCheckout.status()).toBe(403);
  });

  test('2. Chambres : aucun bouton Check-in ni Libérer dans le DOM et transitions occupation API refusées (403)', async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await loginViaUi(page);

    await page.goto('/chambres', { waitUntil: 'domcontentloaded' });
    const card = page.locator(`.room-card[data-room-number="${roomNumber}"]`);
    await expect(card).toBeVisible({ timeout: 15000 });

    // Badge lecture seule "Occupée" présent, aucun bouton Check-in / Libérer / Check-out dans tout l'écran Chambres
    await expect(page.getByTestId(`room-occupation-badge-${roomNumber}`)).toContainText('Occupée');
    await expect(page.locator('[data-testid^="action-btn-check-in-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="action-btn-check-out-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="action-btn-release-disabled-"]')).toHaveCount(0);
    await expect(page.locator('button', { hasText: /^(Check-in|Libérer|Check-out)$/i })).toHaveCount(0);

    // Sécurité API : PATCH /api/rooms/:id/status OCCUPIED -> CLEANING refusé (403)
    const apiRoomCheckout = await request.patch(`/api/rooms/${roomId}/status`, {
      headers,
      data: { status: 'CLEANING', reason: 'Tentative hors Planning' },
    });
    expect(apiRoomCheckout.status()).toBe(403);

    // Sécurité API : PATCH /api/rooms/:id/status FREE -> OCCUPIED refusé (403) sur une chambre libre
    const roomsListRes = await request.get('/api/rooms', { headers });
    const roomsList = (await roomsListRes.json()) as Array<{ id: string; status: string }>;
    const anyFree = roomsList.find((r) => r.status === 'FREE');
    if (anyFree) {
      const apiRoomCheckin = await request.patch(`/api/rooms/${anyFree.id}/status`, {
        headers,
        data: { status: 'OCCUPIED', reason: 'Tentative check-in hors Planning' },
      });
      expect(apiRoomCheckin.status()).toBe(403);
    }
  });

  test('3. Planning -> Check-out (Parti gris clair) puis Ménage conserve Marquer propre (CLEANING -> FREE)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    // Depuis la vérification de l'interface Ménage, la validation CLEANING -> FREE est
    // réservée au Ménage et à la Direction : ce scénario valide donc le nettoyage en Direction.
    await loginViaUi(page, dirUser!.email, dirUser!.password);

    await page.goto('/planning', { waitUntil: 'domcontentloaded' });
    const bar = page.getByTestId(`res-bar-${reservationId}`);
    await expect(bar).toBeVisible({ timeout: 15000 });
    await expect(bar).toHaveClass(/bg-emerald-100/);

    await bar.click();
    const drawer = page.getByTestId('planning-detail-drawer');
    await expect(drawer).toBeVisible();
    const actionBtn = page.getByTestId('drawer-btn-checkin-checkout');
    await expect(actionBtn).toContainText('Check-out');

    const checkOutWait = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/reservations/${reservationId}/check-out`) &&
        res.request().method() === 'POST',
    );
    await actionBtn.click();
    const checkOutResp = await checkOutWait;
    expect(checkOutResp.status()).toBe(200);

    // La barre reste visible sur le planning en gris clair avec le badge "Parti"
    await expect(bar).toBeVisible({ timeout: 10000 });
    await expect(bar).toHaveAttribute('data-res-status', 'CHECKED_OUT');
    await expect(bar).toHaveClass(/bg-slate-200/);
    await expect(bar.getByTestId('res-bar-parti-badge')).toContainText('Parti');

    // Vérifier que la chambre est passée en CLEANING (badge « Libre » bleu) puis que le bouton « Ménage »
    // valide le nettoyage : la pastille redevient verte (CLEANING -> FREE).
    await page.goto('/chambres', { waitUntil: 'domcontentloaded' });
    const occupancyBadge = page.getByTestId(`room-occupation-badge-${roomNumber}`);
    await expect(occupancyBadge).toHaveAttribute('data-cleanliness', 'dirty', { timeout: 15000 });
    const markCleanBtn = page.getByTestId(`action-btn-mark-clean-${roomNumber}`);
    await expect(markCleanBtn).toBeVisible({ timeout: 15000 });
    await expect(markCleanBtn).toContainText('Ménage');
    await markCleanBtn.click();
    await expect(occupancyBadge).toContainText('Libre', { timeout: 15000 });
    await expect(occupancyBadge).toHaveAttribute('data-cleanliness', 'clean', { timeout: 15000 });
  });
});

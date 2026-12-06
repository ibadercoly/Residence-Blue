import { test, expect, Page } from '@playwright/test';
import { getApiAuthHeaders, loginViaUi } from './auth-e2e.helper';

function futureIso(daysFromToday: number): string {
  const now = new Date();
  now.setDate(now.getDate() + daysFromToday);
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function openModalFromHeader(page: Page): Promise<number> {
  const openBtn = page.locator('[data-testid="header-new-reservation-btn"]');
  await expect(openBtn).toBeVisible();
  return page.evaluate(async () => {
    const btn = document.querySelector('[data-testid="header-new-reservation-btn"]') as HTMLElement;
    const t0 = performance.now();
    btn.click();
    return new Promise<number>((resolve) => {
      const check = () => {
        const dlg = document.querySelector('[data-testid="reservation-modal-dialog"]');
        const inp = document.querySelector('[data-testid="res-checkin-input"]') as HTMLElement | null;
        if (dlg && inp) {
          resolve(performance.now() - t0);
          return;
        }
        requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    });
  });
}

test.describe('Refonte Fenêtre Nouvelle Réservation - E2E & Budget Performance', () => {
  const createdGuestIds: string[] = [];

  test.beforeEach(async ({ page }) => {
    await loginViaUi(page, 'fatou.ndiaye@residenceblue.sn', 'ThiesTeranga2024!');
  });

  test.afterEach(async ({ request }) => {
    const headers = await getApiAuthHeaders(request, 'fatou.ndiaye@residenceblue.sn');
    for (const guestId of createdGuestIds.splice(0)) {
      const gRes = await request.get(`/api/guests/${guestId}`, { headers });
      if (gRes.ok()) {
        const gData = await gRes.json();
        const reservations = Array.isArray(gData?.reservations) ? gData.reservations : [];
        for (const r of reservations) {
          if (r?.id) {
            await request.post(`/api/reservations/${r.id}/cancel`, { headers });
          }
        }
      }
    }
  });

  test('Budget performance strict : ouverture < 150 ms, frappe < 50 ms, <= 300 DOM, <= 2 API (< 20 Ko)', async ({
    page,
  }) => {
    await page.goto('/tableau-de-bord', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="kpis-section"]')).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(1000); // laisser le chargement initial et le prefetch on idle terminer avant de mesurer la modale

    // Préchauffer le chunk @defer lazy de la modale avant de mesurer sa réactivité pure (< 150 ms)
    await page.locator('[data-testid="header-new-reservation-btn"]').click();
    await expect(page.locator('[data-testid="reservation-modal-dialog"]')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('[data-testid="available-rooms-list"]')).toBeVisible({ timeout: 10000 });
    await page.locator('[data-testid="reservation-modal-close"]').click();
    await expect(page.locator('[data-testid="reservation-modal-dialog"]')).toHaveCount(0);
    await page.waitForTimeout(200);

    const openRequests: Array<{ url: string; bytes: number }> = [];
    page.on('response', async (resp) => {
      const url = resp.url();
      if (url.includes('/api/') && !url.includes('/stream')) {
        const lenHeader = Number(resp.headers()['content-length'] || 0);
        const bodyLen = lenHeader || (await resp.body().catch(() => Buffer.alloc(0))).length;
        openRequests.push({ url, bytes: bodyLen });
      }
    });

    const openMs = await openModalFromHeader(page);
    expect(openMs).toBeLessThan(150);

    const dialog = page.locator('[data-testid="reservation-modal-dialog"]');
    await expect(dialog).toBeVisible();
    await expect(page.locator('[data-testid="available-rooms-list"]')).toBeVisible();

    const domNodes = await dialog.evaluate((el) => el.querySelectorAll('*').length + 1);
    expect(domNodes).toBeLessThanOrEqual(300);

    const totalOpenBytes = openRequests.reduce((acc, r) => acc + r.bytes, 0);
    expect(openRequests.length).toBeLessThanOrEqual(2);
    expect(totalOpenBytes).toBeLessThan(20 * 1024);

    // Mesure de latence d'une frappe dans le champ recherche client (< 50 ms)
    const searchInput = page.locator('[data-testid="guest-search-input"]');
    await searchInput.focus();
    const keyMs = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const inp = document.querySelector('[data-testid="guest-search-input"]') as HTMLInputElement;
          const t0 = performance.now();
          inp.value = 'Diop';
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          requestAnimationFrame(() => resolve(performance.now() - t0));
        }),
    );
    expect(keyMs).toBeLessThan(50);
  });

  test('Responsive 360, 768, 1024 et 1440 px : 0 scroll horizontal + barre verticale visible', async ({
    page,
  }) => {
    const viewports = [
      { width: 360, height: 740 },
      { width: 768, height: 900 },
      { width: 1024, height: 800 },
      { width: 1440, height: 900 },
    ];

    for (const vp of viewports) {
      await page.setViewportSize(vp);
      await page.goto('/tableau-de-bord', { waitUntil: 'domcontentloaded' });
      const triggerTestId =
        vp.width < 768 ? 'header-new-reservation-mobile-btn' : 'header-new-reservation-btn';
      await page.locator(`[data-testid="${triggerTestId}"]`).click();

      const dialog = page.locator('[data-testid="reservation-modal-dialog"]');
      const scrollBody = page.locator('[data-testid="reservation-modal-body"]');
      await expect(dialog).toBeVisible();
      await expect(scrollBody).toBeVisible();

      const metrics = await page.evaluate(() => {
        const doc = document.documentElement;
        const body = document.querySelector('[data-testid="reservation-modal-body"]') as HTMLElement;
        return {
          docScrollW: doc.scrollWidth,
          docClientW: doc.clientWidth,
          bodyScrollW: body.scrollWidth,
          bodyClientW: body.clientWidth,
          bodyOffsetW: body.offsetWidth,
          overflowY: getComputedStyle(body).overflowY,
        };
      });

      expect(metrics.docScrollW).toBeLessThanOrEqual(metrics.docClientW);
      expect(metrics.bodyScrollW).toBeLessThanOrEqual(metrics.bodyClientW);
      expect(metrics.overflowY).toBe('scroll');
      expect(metrics.bodyOffsetW).toBeGreaterThan(metrics.bodyClientW);

      if (vp.width === 1440 || vp.width === 360) {
        await page.screenshot({
          path: `test-results/reservation-modal-${vp.width}px.png`,
          fullPage: false,
        });
      }

      await page.locator('[data-testid="reservation-cancel-btn"]').click();
    }
  });

  test('Parcours complet : client rapide + acompte Wave + persistance PostgreSQL après rechargement', async ({
    page,
  }) => {
    await page.goto('/planning', { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="header-new-reservation-btn"]').click();

    const checkIn = futureIso(20);
    const checkOut = futureIso(23);
    await page.locator('[data-testid="res-checkin-input"]').fill(checkIn);
    await page.locator('[data-testid="res-checkout-input"]').fill(checkOut);

    // Sélectionner la première chambre libre affichée
    const firstRoom = page.locator('[data-testid="available-rooms-list"] button').first();
    await expect(firstRoom).toBeVisible();
    await firstRoom.click();

    // Créer un client rapide sénégalais dans la même transaction
    await page.locator('[data-testid="toggle-quick-guest"]').click();
    const uniqueName = `Mariama Sow E2E ${Date.now()}`;
    await page.locator('[data-testid="quick-guest-name"]').fill(uniqueName);
    await page.locator('[data-testid="quick-guest-phone"]').fill('+221 77 812 34 56');

    // Acompte + Wave + source WhatsApp
    await page.locator('[data-testid="res-deposit-input"]').fill('25000');
    await page.locator('[data-testid="res-payment-method"]').selectOption('WAVE');
    await page.locator('[data-testid="res-tx-ref"]').fill('WAV-E2E-2026');
    await page.locator('[data-testid="res-source-select"]').selectOption('WHATSAPP');

    const postPromise = page.waitForResponse(
      (r) => r.url().includes('/api/reservations') && r.request().method() === 'POST',
    );
    await page.locator('[data-testid="reservation-confirm-btn"]').click();
    const postResp = await postPromise;
    expect(postResp.status()).toBe(201);
    const created = await postResp.json();
    if (created?.guestId) createdGuestIds.push(created.guestId);

    // Toast « Réservation enregistrée » visible et fenêtre fermée
    await expect(page.locator('[data-testid="reservation-modal-dialog"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="reservation-toast"]')).toContainText(
      'Réservation enregistrée',
    );

    // Vérifier la persistance après F5
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.goto('/clients', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(uniqueName);
  });

  test('Préremplissage depuis une case vide du Planning et depuis la fiche chambre', async ({
    page,
  }) => {
    // 1. Depuis une case vide du Planning (Chambre 106)
    await page.goto('/planning', { waitUntil: 'domcontentloaded' });
    const emptySlot = page.locator('[data-testid="slot-106-2"]');
    await emptySlot.click();

    await expect(page.locator('[data-testid="reservation-modal-dialog"]')).toBeVisible();
    await expect(page.locator('[data-testid="reservation-modal-subtitle"]')).toContainText(
      'Chambre 106',
    );
    await page.locator('[data-testid="reservation-modal-close"]').click();
    await expect(page.locator('[data-testid="reservation-modal-dialog"]')).toHaveCount(0);

    // 2. Depuis la fiche chambre
    await page.goto('/chambres', { waitUntil: 'domcontentloaded' });
    const cardBtn = page.locator('[data-testid^="room-card-"]').first();
    await cardBtn.click();

    const reserveRoomBtn = page.locator('[data-testid="btn-reserve-room"]');
    if ((await reserveRoomBtn.count()) > 0) {
      await reserveRoomBtn.click();
      await expect(page.locator('[data-testid="reservation-modal-dialog"]')).toBeVisible();
      await expect(page.locator('[data-testid="reservation-modal-subtitle"]')).toContainText(
        'Chambre',
      );
    }
  });
});

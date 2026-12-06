import { test, expect } from '@playwright/test';
import * as path from 'path';
import { createE2eUser, deleteE2eUsers, getApiAuthHeaders, loginViaUi } from './auth-e2e.helper';
import { execE2eNodeScript } from './e2e-db.helper';

const repoRoot = path.resolve(__dirname, '../../..');
const compDir = path.join(repoRoot, 'docs/design/comparaisons');

const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000004000000040802000000269309290000000970485973000003e8000003e801b57b526b0000000f4944415408996360c8284520e2380060130dd11622e1ad0000000049454e44ae426082',
  'hex',
);

function cleanupRestaurantE2eData() {
  execE2eNodeScript(`
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient();
    (async () => {
      const guests = await p.guest.findMany({
        where: { lastName: { startsWith: 'RestoE2E_' } },
        select: { id: true },
      });
      const gIds = guests.map((g) => g.id);
      const resList = gIds.length
        ? await p.reservation.findMany({ where: { guestId: { in: gIds } }, select: { id: true } })
        : [];
      const rIds = resList.map((r) => r.id);

      const orders = await p.restaurantOrder.findMany({
        where: {
          OR: [
            { ticketNumber: { startsWith: '#CMD-E2E-' } },
            { serverName: 'E2E Testeur' },
            ...(rIds.length ? [{ reservationId: { in: rIds } }] : []),
          ],
        },
        select: { id: true, invoiceId: true },
      });
      const oIds = orders.map((o) => o.id);
      const ordInvIds = orders.map((o) => o.invoiceId).filter(Boolean);
      if (oIds.length) {
        await p.restaurantOrderLine.deleteMany({ where: { orderId: { in: oIds } } });
        await p.restaurantOrder.deleteMany({ where: { id: { in: oIds } } });
      }
      if (gIds.length || ordInvIds.length) {
        const invs = await p.invoice.findMany({
          where: {
            OR: [
              ...(gIds.length ? [{ guestId: { in: gIds } }] : []),
              ...(ordInvIds.length ? [{ id: { in: ordInvIds } }] : []),
            ],
          },
          select: { id: true },
        });
        const invIds = invs.map((i) => i.id);
        if (invIds.length) {
          await p.payment.deleteMany({ where: { invoiceId: { in: invIds } } });
          await p.invoiceLine.deleteMany({ where: { invoiceId: { in: invIds } } });
          await p.invoice.deleteMany({ where: { id: { in: invIds } } });
        }
      }
      if (rIds.length) {
        await p.reservation.deleteMany({ where: { id: { in: rIds } } });
      }
      if (gIds.length) {
        await p.guest.deleteMany({ where: { id: { in: gIds } } });
      }
      const prods = await p.restaurantProduct.findMany({
        where: { name: { startsWith: 'E2E Plat ' } },
        select: { id: true },
      });
      if (prods.length) {
        const pIds = prods.map((x) => x.id);
        await p.restaurantOrderLine.deleteMany({ where: { productId: { in: pIds } } });
        await p.restaurantProduct.deleteMany({ where: { id: { in: pIds } } });
      }
      await p.$disconnect();
    })();
  `);
}

function seedCheckedInStayAndOrders(): { roomNumber: string } {
  let resultRoom = '103';
  const out = execE2eNodeScript(`
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient();
    (async () => {
      const rooms = await p.room.findMany({ orderBy: { number: 'asc' } });
      const activeRes = await p.reservation.findMany({
        where: { status: { in: ['CONFIRMED', 'CHECKED_IN'] } },
        select: { roomId: true },
      });
      const busyIds = new Set(activeRes.map((r) => r.roomId));
      const targetRoom = rooms.find((r) => !busyIds.has(r.id)) || rooms[rooms.length - 1] || rooms[0];
      const today = new Date();
      const checkIn = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 1));
      const checkOut = new Date(checkIn.getTime() + 4 * 86400000);
      const guest = await p.guest.create({
        data: {
          civility: 'Mme',
          firstName: 'Awa',
          lastName: 'RestoE2E_' + Date.now(),
          fullName: 'Awa RestoE2E_' + Date.now(),
          phone: '+221778889900',
        },
      });
      await p.reservation.create({
        data: {
          reference: 'RES-RE2E-' + Date.now(),
          guestId: guest.id,
          roomId: targetRoom.id,
          checkInDate: checkIn,
          checkOutDate: checkOut,
          nights: 4,
          status: 'CHECKED_IN',
          totalFcfa: 140000,
        },
      });
      for (let i = 1; i <= 12; i++) {
        await p.restaurantOrder.create({
          data: {
            ticketNumber: '#CMD-E2E-' + String(i).padStart(3, '0') + '-' + Date.now().toString().slice(-4),
            destinationType: 'TABLE',
            tableLabel: 'T' + ((i % 6) + 1),
            guestName: 'Client de passage',
            serverName: 'Moussa Fall',
            status: i <= 4 ? 'PENDING' : i <= 8 ? 'IN_PREPARATION' : 'SERVED',
            subtotalHtFcfa: 4091,
            vatAmountFcfa: 409,
            totalTtcFcfa: 4500,
            lines: {
              create: [{
                name: 'Thiéboudienne Royale',
                quantity: 1,
                unitPriceFcfa: 4500,
                totalPriceFcfa: 4500,
                prepStation: 'CUISINE',
              }],
            },
          },
        });
      }
      console.log('SEED_ROOM=' + targetRoom.number);
      await p.$disconnect();
    })();
  `);
  const m = /SEED_ROOM=([^\s]+)/.exec(out);
  if (m) resultRoom = m[1];
  return { roomNumber: resultRoom };
}

test.describe('Restaurant V3 — POS, Cuisine SSE/10s, Carte, Hors ligne & Facturation (base E2E)', () => {
  let dirUser = { email: '', password: '' };
  let cookUser = { email: '', password: '' };
  let seededRoomNumber = '104';

  test.beforeAll(() => {
    cleanupRestaurantE2eData();
    dirUser = createE2eUser('DIRECTION');
    cookUser = createE2eUser('CUISINIER');
    seededRoomNumber = seedCheckedInStayAndOrders().roomNumber;
  });

  test.afterAll(() => {
    cleanupRestaurantE2eData();
    const emails = [dirUser.email, cookUser.email].filter(Boolean);
    if (emails.length > 0) deleteE2eUsers(emails);
  });

  test('parcours complet POS -> Chambre -> Cuisine -> Facturation -> Carte 409 -> Responsive -> Hors ligne', async ({
    browser,
    page,
    context,
    request,
  }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginViaUi(page, dirUser.email, dirUser.password);

    // 1. Écran 1 (/restaurant) : structure, 0 menu caché, scrollbar > 10 lignes
    await page.goto('/restaurant', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="restaurant-pos-page"]')).toBeVisible();
    await expect(page.locator('[data-testid="pos-categories-bar"]')).toBeVisible();

    // Vérification chargement du menu < 500 ms côté API
    const headers = await getApiAuthHeaders(request, dirUser.email, dirUser.password);
    const t0 = Date.now();
    const catRes = await request.get('/api/restaurant/catalog', { headers });
    const elapsed = Date.now() - t0;
    expect(catRes.status()).toBe(200);
    expect(elapsed, `Chargement menu a pris ${elapsed}ms (> 500ms)`).toBeLessThan(500);

    const scrollCheck = await page.evaluate(() => {
      const box = document.querySelector('[data-testid="service-orders-scroll"]') as HTMLElement;
      return {
        offsetWidth: box.offsetWidth,
        clientWidth: box.clientWidth,
        rowCount: document.querySelectorAll('[data-testid^="service-order-row-"]').length,
      };
    });
    expect(scrollCheck.rowCount).toBeGreaterThan(10);
    expect(scrollCheck.offsetWidth).toBeGreaterThan(scrollCheck.clientWidth);

    // Capture desktop POS
    await page.screenshot({
      path: path.join(compDir, 'actual_restaurant_v3_pos_desktop.png'),
      fullPage: false,
    });

    // 3. Prendre commande sur chambre et mettre sur la chambre
    const thiebTile = page.locator('[data-product-name="Thiéboudienne Royale"]').first();
    await expect(thiebTile).toBeVisible();
    await thiebTile.click();
    await thiebTile.click();
    await expect(page.locator('[data-testid="pos-ticket-total"]')).toContainText('9 000 FCFA');

    await page.locator('[data-testid="dest-btn-ROOM"]').click();
    const roomSelect = page.locator('[data-testid="pos-room-select"]');
    const targetOptionValue = await roomSelect.evaluate((sel, roomNum) => {
      const opt = Array.from((sel as HTMLSelectElement).options).find((o) =>
        o.text.includes(`Ch. ${roomNum}`),
      );
      return opt?.value || '';
    }, seededRoomNumber);
    expect(targetOptionValue).toBeTruthy();
    await roomSelect.selectOption(targetOptionValue);

    await page.locator('[data-testid="btn-room-charge"]').click();
    await expect(page.locator('[data-testid="pos-success-banner"]')).toBeVisible({ timeout: 10000 });

    // Rechargement /restaurant : persistance PostgreSQL réelle
    await page.reload({ waitUntil: 'domcontentloaded' });
    const latestOrderRow = page.locator('[data-testid^="service-order-row-"]').first();
    await expect(latestOrderRow).toContainText(`Ch. ${seededRoomNumber}`);
    await expect(latestOrderRow).toContainText('9 000 FCFA');

    const latestOrderId = (await latestOrderRow.getAttribute('data-testid'))!.replace(
      'service-order-row-',
      '',
    );

    // 4. Écran 2 (/cuisine) : profil CUISINIER, 0 montant affiché, progression vers Prête
    const cookContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const cookPage = await cookContext.newPage();
    try {
      await cookPage.goto('/connexion', { waitUntil: 'domcontentloaded' });
      await cookPage.locator('#user-login').fill(cookUser.email);
      await cookPage.locator('#user-password').fill(cookUser.password);
      await cookPage.locator('#login-btn').click();
      await cookPage.waitForURL('**/cuisine', { timeout: 25000 });
      await expect(cookPage.locator('[data-testid="cuisine-ecran-root"]')).toBeVisible({
        timeout: 10000,
      });

      await cookPage.locator('[data-testid="cuisine-filter-ROOM"]').click();
      const kitchenCard = cookPage.locator(`[data-testid="cuisine-queue-card-${latestOrderId}"]`);
      await expect(kitchenCard).toBeVisible({ timeout: 10000 });
      await expect(kitchenCard).not.toContainText('FCFA');

      await cookPage.screenshot({
        path: path.join(compDir, 'actual_restaurant_v3_cuisine_desktop.png'),
        fullPage: false,
      });

      await kitchenCard.click();
      await cookPage.locator('[data-testid="cuisine-btn-all-available"]').click();
      await cookPage.locator('[data-testid="cuisine-prep-15"]').click();
      await expect(cookPage.locator('[data-testid="cuisine-countdown-box"]')).toBeVisible({
        timeout: 8000,
      });

      await cookPage.locator('[data-testid="cuisine-btn-mark-ready"]').click();
      await expect(cookPage.locator('[data-testid="cuisine-ready-banner"]')).toBeVisible({
        timeout: 8000,
      });

      // Vérifier 0 scroll horizontal sur /cuisine à 360, 768, 1024, 1440 px
      for (const w of [360, 768, 1024, 1440]) {
        await cookPage.setViewportSize({ width: w, height: 800 });
        await cookPage.waitForTimeout(120);
        const ovCook = await cookPage.evaluate(() => ({
          sw: document.documentElement.scrollWidth,
          cw: document.documentElement.clientWidth,
        }));
        expect(ovCook.sw, `Overflow détecté sur /cuisine à ${w}px`).toBeLessThanOrEqual(ovCook.cw);
      }
    } finally {
      await cookContext.close();
    }

    // 5. Vérifier que la ligne apparaît sur la note de facturation de la chambre
    await page.goto('/facturation', { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="comptoir-search-input"]').fill('RestoE2E');
    await page.waitForTimeout(350);
    const openLink = page.locator('[data-testid^="open-note-"]').first();
    await expect(openLink).toBeVisible();
    await openLink.click();
    await page.waitForURL('**/facturation/*');
    await expect(page.locator('[data-testid="category-group-RESTAURANT"]')).toContainText(
      'Thiéboudienne Royale',
    );

    // 6. Écran 3 (/restaurant/carte) : création produit + image + 409 sur produit utilisé
    await page.goto('/restaurant/carte', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="carte-admin-page"]')).toBeVisible();
    await page.locator('[data-testid="btn-new-product"]').click();
    const newProdName = `E2E Plat ${Date.now()}`;
    await page.locator('[data-testid="input-prod-name"]').fill(newProdName);
    await page.locator('[data-testid="input-prod-price"]').fill('3200');
    await page.locator('[data-testid="input-prod-photo"]').setInputFiles({
      name: 'plat.png',
      mimeType: 'image/png',
      buffer: TINY_PNG,
    });
    await page.locator('[data-testid="btn-save-product"]').click();
    await expect(page.locator('[data-testid="carte-success-banner"]')).toBeVisible({ timeout: 8000 });
    await expect(page.locator('[data-testid="carte-rows"]')).toContainText(newProdName);

    // Tenter de supprimer Thiéboudienne Royale (utilisé dans commandes) -> 409 + proposition Désactiver
    const thiebRow = page.locator('[data-testid^="carte-row-"]', { hasText: 'Thiéboudienne Royale' }).first();
    await thiebRow.locator('button', { hasText: 'Supprimer' }).click();
    await expect(page.locator('[data-testid="carte-error-banner"]')).toContainText('Désactiver');

    // 7. Zéro scroll horizontal à 360, 768, 1024, 1440 px sur /restaurant et /restaurant/carte
    const routeTestIds: Record<string, string> = {
      '/restaurant': 'restaurant-pos-page',
      '/restaurant/carte': 'carte-admin-page',
    };
    for (const route of ['/restaurant', '/restaurant/carte']) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await expect(page.locator(`[data-testid="${routeTestIds[route]}"]`)).toBeVisible({
        timeout: 10000,
      });
      for (const w of [360, 768, 1024, 1440]) {
        await page.setViewportSize({ width: w, height: 800 });
        await page.waitForTimeout(120);
        const ov = await page.evaluate(() => ({
          sw: document.documentElement.scrollWidth,
          cw: document.documentElement.clientWidth,
        }));
        expect(ov.sw, `Overflow détecté sur ${route} à ${w}px`).toBeLessThanOrEqual(ov.cw);
        if (route === '/restaurant' && w === 360) {
          await page.screenshot({
            path: path.join(compDir, 'actual_restaurant_v3_pos_mobile.png'),
            fullPage: false,
          });
        }
      }
    }

    // 8. Hors ligne : commande À emporter mise en file + rejouée une seule fois au retour réseau
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/restaurant', { waitUntil: 'domcontentloaded' });
    const beforeOrdersCount = await request
      .get('/api/restaurant/orders/page?offset=0&limit=50', { headers })
      .then((r) => r.json())
      .then((j) => j.total as number);

    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await expect(page.locator('[data-testid="pos-offline-banner"]')).toBeVisible();

    await page.locator('[data-product-name="Jus de Bissap Maison"]').first().click();
    await page.locator('[data-testid="dest-btn-TAKEAWAY"]').click();
    await page.locator('[data-testid="btn-send-kitchen"]').click();
    await expect(page.locator('[data-testid="pos-offline-pending-badge"]')).toBeVisible();
    await expect(page.locator('[data-testid="badge-sync-pending"]').first()).toBeVisible();

    // Retour en ligne -> synchronisation unique
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.locator('[data-testid="pos-offline-pending-badge"]')).toHaveCount(0, {
      timeout: 10000,
    });

    const afterOrdersCount = await request
      .get('/api/restaurant/orders/page?offset=0&limit=50', { headers })
      .then((r) => r.json())
      .then((j) => j.total as number);
    expect(afterOrdersCount).toBe(beforeOrdersCount + 1);
  });
});

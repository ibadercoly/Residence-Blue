import { test, expect } from '@playwright/test';
import { getApiAuthHeaders, loginViaUi } from './auth-e2e.helper';
import { execE2eNodeScript } from './e2e-db.helper';

test.describe('LOT 4 — Hors ligne, session 8h chiffrée et synchronisation outbox (BUG-018)', () => {
  test('passer hors ligne, créer une réservation, recharger la page (sans déconnexion), repasser en ligne et vérifier la synchro', async ({
    page,
    context,
    request,
  }) => {
    const tag = Date.now().toString().slice(-5);
    const guestName = `Client Offline ${tag}`;
    const guestPhone = `+22177${tag}99`;

    // Choisir un créneau futur libre garanti sur la chambre 105
    const futureStart = new Date();
    futureStart.setUTCDate(futureStart.getUTCDate() + 45);
    const checkInIso = futureStart.toISOString().slice(0, 10);
    const futureEnd = new Date(futureStart.getTime() + 2 * 86400000);
    const checkOutIso = futureEnd.toISOString().slice(0, 10);

    // Nettoyer d'éventuelles réservations sur 105 sur ce créneau
    execE2eNodeScript(`
      const { PrismaClient } = require('@prisma/client');
      (async () => {
        const prisma = new PrismaClient();
        const room = await prisma.room.findUnique({ where: { number: '105' } });
        if (room) {
          await prisma.room.update({ where: { id: room.id }, data: { status: 'FREE', maintenanceReason: null } });
          await prisma.reservation.deleteMany({
            where: {
              roomId: room.id,
              checkInDate: { lt: new Date('${checkOutIso}T00:00:00.000Z') },
              checkOutDate: { gt: new Date('${checkInIso}T00:00:00.000Z') },
            },
          });
        }
        await prisma.$disconnect();
      })();
    `);

    try {
      // 1. Connexion en ligne (enregistre la session chiffrée 8h dans IndexedDB)
      await loginViaUi(page, 'fatou.ndiaye@residenceblue.sn', 'ThiesTeranga2024!');

      // 2. Aller sur Planning pour charger le cache chambres + tarifs + réservations
      await page.goto('/planning');
      await expect(page.getByTestId('planning-page')).toBeVisible({ timeout: 15000 });

      // S'assurer que le Service Worker Angular est actif et contrôle la page avant la coupure réseau
      await expect
        .poll(
          () =>
            page.evaluate(async () => {
              if (!('serviceWorker' in navigator)) return false;
              const reg = await navigator.serviceWorker.ready;
              return Boolean(reg.active && navigator.serviceWorker.controller);
            }),
          { timeout: 15000, intervals: [300, 500, 1000] },
        )
        .toBe(true);
      await page.waitForTimeout(800);

      // 3. Passer le navigateur HORS LIGNE
      await context.setOffline(true);
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));

      // 4. Ouvrir la modale « Nouvelle réservation » et créer une réservation hors ligne
      await page.getByTestId('planning-header-new-btn').click();
      await expect(page.getByTestId('reservation-modal-dialog')).toBeVisible({ timeout: 10000 });

      await page.getByTestId('res-checkin-input').fill(checkInIso);
      await page.getByTestId('res-checkout-input').fill(checkOutIso);

      // Attendre que les chambres libres hors ligne apparaissent et choisir la 105
      const room105Btn = page.getByTestId('room-option-105');
      await expect(room105Btn).toBeVisible({ timeout: 10000 });
      await room105Btn.click();

      // Créer un nouveau client rapide hors ligne
      await page.getByTestId('toggle-quick-guest').click();
      await page.getByTestId('quick-guest-name').fill(guestName);
      await page.getByTestId('quick-guest-phone').fill(guestPhone);

      // Valider la réservation hors ligne
      const confirmBtn = page.getByTestId('reservation-confirm-btn');
      await expect(confirmBtn).toBeEnabled({ timeout: 10000 });
      await confirmBtn.click();

      // La modale doit se fermer (mise en file d'attente outbox)
      await expect(page.getByTestId('reservation-modal-dialog')).toHaveCount(0, { timeout: 10000 });

      // 5. Recharger complètement la page (F5) ALORS QU'ON EST TOUJOURS HORS LIGNE
      // Ne doit PAS rediriger vers /connexion (session locale chiffrée 8h)
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1500);
      expect(page.url()).not.toContain('/connexion');
      await expect(page.getByTestId('planning-page')).toBeVisible({ timeout: 15000 });

      // 6. Repasser EN LIGNE -> l'outbox synchronise automatiquement la réservation avec le serveur
      await context.setOffline(false);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));

      // Attendre que la réservation apparaisse côté serveur (avec polling borné)
      const headers = await getApiAuthHeaders(request, 'fatou.ndiaye@residenceblue.sn', 'ThiesTeranga2024!');
      await expect
        .poll(
          async () => {
            const res = await request.get('/api/reservations', { headers });
            if (!res.ok()) return 0;
            const list = await res.json();
            return list.filter((r: any) => r.guestName === guestName).length;
          },
          { timeout: 20000, intervals: [500, 1000, 1500] },
        )
        .toBe(1);
    } finally {
      await context.setOffline(false).catch(() => undefined);
      execE2eNodeScript(`
        const { PrismaClient } = require('@prisma/client');
        (async () => {
          const prisma = new PrismaClient();
          const guests = await prisma.guest.findMany({ where: { fullName: '${guestName}' }, select: { id: true } });
          for (const g of guests) {
            const resList = await prisma.reservation.findMany({ where: { guestId: g.id }, select: { id: true } });
            for (const r of resList) {
              await prisma.invoiceLine.deleteMany({ where: { invoice: { reservationId: r.id } } });
              await prisma.invoice.deleteMany({ where: { reservationId: r.id } });
              await prisma.reservation.deleteMany({ where: { id: r.id } });
            }
            await prisma.guest.deleteMany({ where: { id: g.id } });
          }
          await prisma.$disconnect();
        })();
      `);
    }
  });
});

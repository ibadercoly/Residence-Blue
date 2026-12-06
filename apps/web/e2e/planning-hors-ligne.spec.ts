import { test, expect } from '@playwright/test';
import { getApiAuthHeaders, loginViaUi } from './auth-e2e.helper';

test.describe('Planning - Fonctionnement Hors Ligne (Audit LOG-005)', () => {
  test.beforeEach(async ({ page }) => {
    await loginViaUi(page, 'fatou.ndiaye@residenceblue.sn', 'ThiesTeranga2024!');
  });

  test('Coupure réseau -> bandeau hors ligne -> check-in outbox (Idempotency-Key) -> retour réseau -> synchro sans doublon', async ({
    page,
    context,
    request,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // Le planning affiche la semaine courante : les réservations de démonstration
    // datent de novembre 2026, donc on crée notre propre réservation du jour.
    const headers = await getApiAuthHeaders(request);
    const roomsRes = await request.get('/api/rooms', { headers });
    expect(roomsRes.ok()).toBe(true);
    const rooms = (await roomsRes.json()) as Array<{
      id: string;
      number: string;
      isActive?: boolean;
    }>;
    const room = rooms.find((r) => r.isActive !== false) ?? rooms[0];
    expect(room).toBeTruthy();

    const todayIso = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Dakar',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const tomorrow = new Date(`${todayIso}T12:00:00.000Z`);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const tomorrowIso = tomorrow.toISOString().slice(0, 10);

    const guestRes = await request.post('/api/guests', {
      headers,
      data: {
        civility: 'M.',
        firstName: 'Test',
        lastName: `HorsLigne${Date.now().toString().slice(-4)}`,
        phone: `+22177${Math.floor(1000000 + Math.random() * 8999999)}`,
        nationality: 'Sénégalaise',
      },
    });
    expect(guestRes.ok()).toBe(true);
    const guest = (await guestRes.json()) as { id: string };

    const reservationRes = await request.post('/api/reservations', {
      headers,
      data: {
        guestId: guest.id,
        roomId: room.id,
        checkInDate: todayIso,
        checkOutDate: tomorrowIso,
        adultsCount: 1,
        childrenCount: 0,
        source: 'RECEPTION',
      },
    });
    expect(reservationRes.ok()).toBe(true);
    const created = (await reservationRes.json()) as { id: string };

    try {
      await page.goto('/planning');
      await page.waitForLoadState('domcontentloaded');

      const offlineBanner = page.locator('[data-testid="planning-offline-banner"]');

      // 0. Attendre que les réservations soient chargées depuis le serveur
      //    avant de couper le réseau (sinon la requête en cours échoue).
      const resBar = page.locator('[data-testid^="res-bar-"]').first();
      await expect(resBar).toBeVisible({ timeout: 15000 });

      // 1. Initialement en ligne : aucun bandeau hors ligne
      await expect(offlineBanner).toHaveCount(0);

      // 1bis. Attendre que le planning ait chargé ET persisté la réservation créée dans IndexedDB
      //       avant de couper le réseau (sinon relecture d'une copie locale périmée).
      await expect(page.locator(`[data-testid="res-bar-${created.id}"]`)).toBeVisible({ timeout: 20000 });
      await expect
        .poll(
          async () =>
            page.evaluate(async (id: string) => {
              const db: IDBDatabase = await new Promise((resolve, reject) => {
                const req = indexedDB.open('residence_blue_db');
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error);
              });
              const item = await new Promise((resolve, reject) => {
                const tx = db.transaction('reservations', 'readonly');
                const r = tx.objectStore('reservations').get(id);
                r.onsuccess = () => resolve(r.result ?? null);
                r.onerror = () => reject(r.error);
              });
              db.close();
              return Boolean(item);
            }, created.id),
          { timeout: 10000 },
        )
        .toBe(true);

      // 2. Coupure réseau
      await context.setOffline(true);
      await page.evaluate(() => {
        window.dispatchEvent(new Event('offline'));
      });

      // 3. Le bandeau hors ligne apparaît avec le message exact
      await expect(offlineBanner).toBeVisible();
      await expect(offlineBanner).toContainText(
        'Vous êtes hors ligne. Les modifications seront envoyées dès le retour du réseau.',
      );

      // 4. Clic sur la réservation créée pour ouvrir le tiroir (re-résolu après passage hors ligne)
      const offlineBar = page.locator(`[data-testid="res-bar-${created.id}"]`);
      await expect(offlineBar).toBeVisible({ timeout: 10000 });
      await offlineBar.click();

      const drawer = page.locator('[data-testid="planning-detail-drawer"]');
      await expect(drawer).toBeVisible();

      // 5. Exécution de l'action rapide (Check-in ou Check-out)
      const actionBtn = page.locator('[data-testid="drawer-btn-checkin-checkout"]');
      await expect(actionBtn).toBeVisible();
      await actionBtn.click();

      // 6. Optimistic UI : feedback avec mention hors ligne
      const feedback = page.locator('[data-testid="planning-feedback-message"]');
      await expect(feedback).toBeVisible();
      await expect(feedback).toContainText('hors ligne');

      // 7. Vérification de la présence dans l'Outbox IndexedDB avec Idempotency-Key UUID
      const readOutbox = async () =>
        page.evaluate(async () => {
          const db: IDBDatabase = await new Promise((resolve, reject) => {
            const req = indexedDB.open('residence_blue_db');
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
          });
          const items: any[] = await new Promise((resolve, reject) => {
            const tx = db.transaction('outbox', 'readonly');
            const reqAll = tx.objectStore('outbox').getAll();
            reqAll.onsuccess = () => resolve(reqAll.result);
            reqAll.onerror = () => reject(reqAll.error);
          });
          db.close();
          return items.filter((i) => i.type.startsWith('RESERVATION_'));
        });

      // L'enqueue est asynchrone : attendre qu'il soit réellement persisté.
      await expect.poll(async () => (await readOutbox()).length, { timeout: 10000 }).toBeGreaterThanOrEqual(1);
      const outboxItems = await readOutbox();

      expect(outboxItems.length).toBeGreaterThanOrEqual(1);
      const queuedAction = outboxItems[outboxItems.length - 1];
      expect(queuedAction.idempotencyKey).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );

      // 8. Rétablissement du réseau
      await context.setOffline(false);
      await page.evaluate(() => {
        window.dispatchEvent(new Event('online'));
      });

      // 9. Le bandeau hors ligne disparaît
      await expect(offlineBanner).toHaveCount(0);

      // 10. L'outbox se vide automatiquement après synchronisation avec le serveur
      await expect.poll(async () => {
        return await page.evaluate(async (queuedId: string) => {
          const db: IDBDatabase = await new Promise((resolve, reject) => {
            const req = indexedDB.open('residence_blue_db');
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
          });
          const items: any[] = await new Promise((resolve, reject) => {
            const tx = db.transaction('outbox', 'readonly');
            const reqAll = tx.objectStore('outbox').getAll();
            reqAll.onsuccess = () => resolve(reqAll.result);
            reqAll.onerror = () => reject(reqAll.error);
          });
          db.close();
          return items.filter((i) => i.id === queuedId).length;
        }, queuedAction.id);
      }, { timeout: 15000 }).toBe(0);
    } finally {
      await request.delete(`/api/reservations/${created.id}`, { headers }).catch(() => {});
      await request.delete(`/api/guests/${guest.id}`, { headers }).catch(() => {});
    }
  });
});

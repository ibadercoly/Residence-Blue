import { expect, Page, test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { NOT_PLANNED_TODAY_MESSAGE, getDakarServiceDateKey } from '@residence-blue/shared';
import { deleteE2eUsers, getApiAuthHeaders, loginViaUi } from './auth-e2e.helper';
import { execE2eNodeScript } from './e2e-db.helper';

const createdEmails: string[] = [];
const capturesDir = path.resolve(__dirname, '../../../docs/design/captures/equipe-du-jour');

function createStaffUser(params: {
  role: 'DIRECTION' | 'RECEPTION' | 'RESTAURANT' | 'CUISINE' | 'CUISINIER' | 'HOUSEKEEPING' | 'MAINTENANCE';
  fullName: string;
  scheduledToday: boolean;
}): { id: string; email: string; password: string } {
  const email = `e2e.staff.${params.role.toLowerCase()}.${Date.now()}.${Math.floor(Math.random() * 10000)}@residenceblue.sn`;
  const password = 'E2eStrongPass2026!';
  const todayKey = getDakarServiceDateKey(new Date());
  const id = execE2eNodeScript(`
    const argon2 = require('argon2');
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient();
    (async () => {
      const hash = await argon2.hash(${JSON.stringify(password)}, {
        type: argon2.argon2id,
        memoryCost: 19456,
        timeCost: 2,
        parallelism: 1,
      });
      const u = await p.user.create({
        data: {
          email: ${JSON.stringify(email)},
          fullName: ${JSON.stringify(params.fullName)},
          jobTitle: ${JSON.stringify(params.role)},
          role: ${JSON.stringify(params.role)},
          isActive: true,
          passwordHash: hash,
          totpEnabled: false,
        },
        select: { id: true },
      });
      if (${JSON.stringify(params.scheduledToday)}) {
        await p.workShift.create({
          data: {
            employeeId: u.id,
            date: new Date(${JSON.stringify(todayKey)} + 'T00:00:00.000Z'),
            heureDebut: '00:00',
            heureFin: '00:00',
            statut: 'PLANIFIE',
            teamName: 'Journée',
          },
        });
      }
      console.log(u.id);
      await p.$disconnect();
    })();
  `).trim();
  createdEmails.push(email);
  return { id, email, password };
}

function getTodayShiftsSnapshotAndClear(dateKey: string): string {
  return execE2eNodeScript(`
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient();
    (async () => {
      const targetDate = new Date(${JSON.stringify(dateKey)} + 'T00:00:00.000Z');
      const existing = await p.workShift.findMany({
        where: { date: targetDate },
      });
      if (existing.length > 0) {
        await p.workShift.deleteMany({ where: { date: targetDate } });
      }
      console.log(JSON.stringify(existing));
      await p.$disconnect();
    })();
  `);
}

function restoreTodayShiftsSnapshot(snapshotJson: string): void {
  if (!snapshotJson) return;
  execE2eNodeScript(`
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient();
    (async () => {
      const list = ${snapshotJson};
      if (list.length > 0) {
        await p.workShift.createMany({
          data: list.map((s) => ({
            id: s.id,
            employeeId: s.employeeId,
            date: new Date(s.date),
            templateId: s.templateId,
            heureDebut: s.heureDebut,
            heureFin: s.heureFin,
            statut: s.statut,
            teamName: s.teamName,
            isReplacement: s.isReplacement,
            replacedShiftId: s.replacedShiftId,
            notes: s.notes,
          })),
          skipDuplicates: true,
        }).catch(() => {});
      }
      await p.$disconnect();
    })();
  `);
}

function snapshotAndParkPreExistingKitchenOrders(): string {
  return execE2eNodeScript(`
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient();
    (async () => {
      const active = await p.restaurantOrder.findMany({
        where: {
          status: { in: ['PENDING', 'SENT_TO_KITCHEN', 'CONFIRMED', 'IN_PREPARATION', 'READY', 'AUTHORIZED'] },
        },
        select: { id: true, status: true, targetUserId: true, priseEnChargeById: true },
      });
      if (active.length > 0) {
        await p.restaurantOrder.updateMany({
          where: { id: { in: active.map((o) => o.id) } },
          data: { status: 'SERVED' },
        });
      }
      console.log(JSON.stringify(active));
      await p.$disconnect();
    })();
  `);
}

function restorePreExistingKitchenOrders(snapshotJson: string): void {
  if (!snapshotJson) return;
  execE2eNodeScript(`
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient();
    (async () => {
      const list = ${snapshotJson};
      for (const o of list) {
        await p.restaurantOrder.update({
          where: { id: o.id },
          data: {
            status: o.status,
            targetUserId: o.targetUserId,
            priseEnChargeById: o.priseEnChargeById,
          },
        }).catch(() => {});
      }
      await p.$disconnect();
    })();
  `);
}

function cleanupCiblageArtifacts(userEmails: string[], roomIdsToRestore: Array<{ id: string; status: string; assignedHousekeeperId: string | null }>): void {
  execE2eNodeScript(`
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient();
    (async () => {
      const users = await p.user.findMany({
        where: { email: { in: ${JSON.stringify(userEmails)} } },
        select: { id: true, fullName: true },
      });
      const ids = users.map((u) => u.id);
      const names = users.map((u) => u.fullName);

      if (ids.length > 0) {
        await p.workShift.deleteMany({ where: { employeeId: { in: ids } } });
      }

      const orders = await p.restaurantOrder.findMany({
        where: {
          OR: [
            ...(names.length ? [{ serverName: { in: names } }] : []),
            ...(ids.length ? [{ targetUserId: { in: ids } }, { priseEnChargeById: { in: ids } }] : []),
          ],
        },
        select: { id: true, invoiceId: true },
      });
      const orderIds = orders.map((o) => o.id);
      if (orderIds.length > 0) {
        await p.restaurantOrderEvent.deleteMany({ where: { orderId: { in: orderIds } } });
        await p.restaurantOrderLine.deleteMany({ where: { orderId: { in: orderIds } } });
        await p.restaurantOrder.deleteMany({ where: { id: { in: orderIds } } });
      }

      if (ids.length > 0) {
        await p.roomInterventionRequest.deleteMany({
          where: {
            OR: [
              { reportedById: { in: ids } },
              { approvedById: { in: ids } },
              { targetUserId: { in: ids } },
              { completedById: { in: ids } },
            ],
          },
        });
      }

      for (const r of ${JSON.stringify(roomIdsToRestore)}) {
        await p.room.update({
          where: { id: r.id },
          data: {
            status: r.status,
            assignedHousekeeperId: r.assignedHousekeeperId,
            maintenanceReason: null,
          },
        }).catch(() => {});
      }

      await p.notificationMessage.deleteMany({
        where: {
          OR: [
            { category: { in: ['STAFF', 'MAINTENANCE'] } },
            ...(orderIds.length ? [{ orderId: { in: orderIds } }] : []),
          ],
        },
      });
      await p.$disconnect();
    })();
  `);
}

async function loginAnyRoleViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/connexion');
  await page.locator('#user-login').fill(email);
  await page.locator('#user-password').fill(password);
  await page.locator('#login-btn').click();
  await page.waitForURL((u) => !u.pathname.endsWith('/connexion'), { timeout: 25000 });
}

async function assertNoHorizontalOverflow(page: Page, widths = [360, 768, 1024, 1440]): Promise<void> {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(150);
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(hasOverflow, `Horizontal overflow detected at width ${width}px on ${page.url()}`).toBe(false);
  }
}

test.describe('Équipe du jour — Ciblage 3 navigateurs, hors service et fin de journée', () => {
  const serviceDate = getDakarServiceDateKey(new Date());
  let savedSnapshot = '[]';
  let savedOrdersSnapshot = '[]';
  const roomsToRestore: Array<{ id: string; status: string; assignedHousekeeperId: string | null }> = [];

  test.beforeAll(() => {
    fs.mkdirSync(capturesDir, { recursive: true });
    savedSnapshot = getTodayShiftsSnapshotAndClear(serviceDate);
    savedOrdersSnapshot = snapshotAndParkPreExistingKitchenOrders();
  });

  test.afterAll(() => {
    cleanupCiblageArtifacts(createdEmails, roomsToRestore);
    deleteE2eUsers(createdEmails);
    restoreTodayShiftsSnapshot(savedSnapshot);
    restorePreExistingKitchenOrders(savedOrdersSnapshot);
  });

  test('1. 3 navigateurs simultanés : B de repos bloqué, A seul en service reçoit < 2s sans prix ni nom client, 403 par ID', async ({
    browser,
    request,
  }) => {
    test.setTimeout(150000);
    const assistant = createStaffUser({
      role: 'RESTAURANT',
      fullName: 'Astou Serveuse E2E',
      scheduledToday: false,
    });
    const cookA = createStaffUser({
      role: 'CUISINE',
      fullName: 'Moussa Cuisine E2E',
      scheduledToday: true,
    });
    const cookB = createStaffUser({
      role: 'CUISINE',
      fullName: 'Awa Repos E2E',
      scheduledToday: false,
    });

    const ctxAssist = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });

    try {
      const pageAssist = await ctxAssist.newPage();
      const pageA = await ctxA.newPage();
      const pageB = await ctxB.newPage();

      // Cuisinier B (repos) : uniquement message hors service, 0 commande, 0 bouton activation
      await loginAnyRoleViaUi(pageB, cookB.email, cookB.password);
      await pageB.goto('/cuisine');
      await expect(pageB.getByTestId('staff-off-duty-screen')).toBeVisible({ timeout: 15000 });
      await expect(pageB.getByTestId('staff-off-duty-screen')).toContainText(NOT_PLANNED_TODAY_MESSAGE);
      await expect(pageB.getByTestId('cuisine-queue-column')).toHaveCount(0);
      await expect(pageB.getByTestId('btn-end-my-day')).toHaveCount(0);
      await expect(pageB.getByTestId('notifications-bell-btn')).toHaveCount(0);
      await pageB.screenshot({ path: path.join(capturesDir, 'cuisine-hors-service-1280.png'), fullPage: false });

      // Cuisinier A (en service)
      await loginAnyRoleViaUi(pageA, cookA.email, cookA.password);
      await pageA.goto('/cuisine');
      await expect(pageA.getByTestId('btn-end-my-day')).toBeVisible({ timeout: 15000 });
      await expect(pageA.getByTestId('cuisine-sse-status')).toContainText('En direct', { timeout: 15000 });

      // Assistant Restaurant : 1 seul cuisinier -> "Pour : Moussa Cuisine E2E"
      await loginAnyRoleViaUi(pageAssist, assistant.email, assistant.password);
      await pageAssist.goto('/restaurant');
      await expect(pageAssist.getByTestId('pos-target-cook-single')).toContainText('Moussa Cuisine E2E', {
        timeout: 15000,
      });

      // Prendre 1 plat pour Table 1 et envoyer en cuisine
      await pageAssist.getByTestId('dest-btn-TABLE').click();
      await pageAssist.getByTestId('pos-table-input').fill('Table E2E 1');
      const firstAdd = pageAssist.locator('[data-testid^="btn-add-product-"]').first();
      await firstAdd.click();
      await pageAssist.getByTestId('btn-send-kitchen').click();
      await expect(pageAssist.getByTestId('pos-success-banner')).toBeVisible({ timeout: 10000 });

      // Cuisinier A reçoit automatiquement en direct (< 2s..4s) et NE voit NI FCFA NI nom du client
      await expect(pageA.getByTestId('cuisine-active-destination')).toContainText('Table E2E 1', {
        timeout: 8000,
      });
      const cookBody = await pageA.locator('[data-testid="cuisine-ecran-root"]').innerText();
      expect(cookBody).not.toMatch(/\bFCFA\b/i);
      expect(cookBody).not.toContain('Client de passage');

      // Cuisinier B reste strictement bloqué UI + API (403 sur commande & queue)
      await expect(pageB.getByTestId('staff-off-duty-screen')).toBeVisible();
      const cookAHeaders = await getApiAuthHeaders(request, cookA.email, cookA.password);
      const cookBHeaders = await getApiAuthHeaders(request, cookB.email, cookB.password);
      const listARes = await request.get('/api/restaurant/kitchen/orders', { headers: cookAHeaders });
      const ordersA = await listARes.json();
      expect(ordersA.length).toBeGreaterThan(0);
      const targetOrderId = ordersA[0].id;

      const directB = await request.get(`/api/restaurant/orders/${targetOrderId}`, { headers: cookBHeaders });
      expect(directB.status()).toBe(403);
      const queueB = await request.get('/api/restaurant/kitchen/orders', { headers: cookBHeaders });
      expect(queueB.status()).toBe(403);

      // Cuisinier B ne reçoit pas la liste des cuisiniers en service si 403
      await assertNoHorizontalOverflow(pageA, [768, 1024, 1440]);
      await assertNoHorizontalOverflow(pageB, [360, 768, 1024, 1440]);
    } finally {
      await ctxAssist.close();
      await ctxA.close();
      await ctxB.close();
    }
  });

  test('2. Deux cuisiniers en service : ciblage exclusif (403 ID), commande partagée « Pris par » et « Terminer ma journée » libère la commande', async ({
    browser,
    request,
  }) => {
    test.setTimeout(150000);
    // Nettoyage des artefacts créés par le test 1 avant de créer ceux du test 2
    cleanupCiblageArtifacts(createdEmails, []);

    const assistant = createStaffUser({
      role: 'RESTAURANT',
      fullName: 'Ousmane POS E2E',
      scheduledToday: false,
    });
    const cookA = createStaffUser({
      role: 'CUISINE',
      fullName: 'Moussa Deux E2E',
      scheduledToday: true,
    });
    const cookB = createStaffUser({
      role: 'CUISINE',
      fullName: 'Binta Deux E2E',
      scheduledToday: true,
    });

    const ctxAssist = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });

    try {
      const pageAssist = await ctxAssist.newPage();
      const pageA = await ctxA.newPage();
      const pageB = await ctxB.newPage();

      await loginAnyRoleViaUi(pageA, cookA.email, cookA.password);
      await loginAnyRoleViaUi(pageB, cookB.email, cookB.password);
      await loginAnyRoleViaUi(pageAssist, assistant.email, assistant.password);

      await pageA.goto('/cuisine');
      await pageB.goto('/cuisine');
      await pageAssist.goto('/restaurant');

      await expect(pageAssist.getByTestId('select-target-cook')).toBeVisible({ timeout: 15000 });
      await expect(pageA.getByTestId('cuisine-sse-status')).toContainText('En direct', { timeout: 15000 });
      await expect(pageB.getByTestId('cuisine-sse-status')).toContainText('En direct', { timeout: 15000 });

      // A) Commande ciblée sur Moussa Deux E2E -> invisible chez Binta + 403 direct ID
      await pageAssist.getByTestId('dest-btn-TABLE').click();
      await pageAssist.getByTestId('pos-table-input').fill('Table Moussa Only');
      await pageAssist.getByTestId('select-target-cook').selectOption(cookA.id);
      await pageAssist.locator('[data-testid^="btn-add-product-"]').first().click();
      await pageAssist.getByTestId('btn-send-kitchen').click();

      await expect(pageA.getByTestId('cuisine-ecran-root')).toContainText('Table Moussa Only', { timeout: 8000 });
      await pageB.waitForTimeout(1500);
      await expect(pageB.getByTestId('cuisine-ecran-root')).not.toContainText('Table Moussa Only');

      const cookAHeaders = await getApiAuthHeaders(request, cookA.email, cookA.password);
      const cookBHeaders = await getApiAuthHeaders(request, cookB.email, cookB.password);
      const aOrders = await (await request.get('/api/restaurant/kitchen/orders', { headers: cookAHeaders })).json();
      const targetedOrder = aOrders.find((o: any) => o.tableLabel === 'Table Moussa Only');
      expect(targetedOrder).toBeTruthy();

      const directTargetedB = await request.get(`/api/restaurant/orders/${targetedOrder.id}`, {
        headers: cookBHeaders,
      });
      expect(directTargetedB.status()).toBe(403);

      // B) Commande partagée ("Tous les cuisiniers en service") -> vue des deux -> Moussa accepte -> Binta voit "Pris par" & POS voit "Moussa Deux E2E prépare..."
      await pageAssist.getByTestId('dest-btn-TABLE').click();
      await pageAssist.getByTestId('pos-table-input').fill('Table Partagée');
      await pageAssist.getByTestId('select-target-cook').selectOption('');
      await pageAssist.locator('[data-testid^="btn-add-product-"]').first().click();
      await pageAssist.getByTestId('btn-send-kitchen').click();

      await expect(pageA.getByTestId('cuisine-ecran-root')).toContainText('Table Partagée', { timeout: 8000 });
      await expect(pageB.getByTestId('cuisine-ecran-root')).toContainText('Table Partagée', { timeout: 8000 });

      // Moussa prend la commande ciblée puis la commande partagée en préparation
      await pageA.getByTestId('cuisine-btn-all-available').click();
      await pageA.getByTestId('cuisine-prep-15').click();
      await expect(pageAssist.getByTestId(`order-status-${targetedOrder.id}`)).toContainText(
        'Moussa Deux E2E prépare',
        { timeout: 8000 },
      );

      // C) Moussa clique "Terminer ma journée" -> avertissement commande en cours -> confirme -> Moussa verrouillé et Binta voit la commande libérée !
      await pageA.getByTestId('btn-end-my-day').click();
      await expect(pageA.getByTestId('end-day-active-warning')).toBeVisible({ timeout: 8000 });
      await pageA.screenshot({ path: path.join(capturesDir, 'fin-de-journee-modal.png'), fullPage: false });
      await pageA.getByTestId('btn-confirm-end-day').click();

      await expect(pageA.getByTestId('staff-off-duty-screen')).toBeVisible({ timeout: 10000 });
      await expect(pageA.getByTestId('staff-off-duty-screen')).toContainText(NOT_PLANNED_TODAY_MESSAGE);

      // La commande libérée apparaît maintenant chez Binta (accessible via API/UI)
      await expect(pageB.getByTestId('cuisine-ecran-root')).toContainText('Table Moussa Only', {
        timeout: 8000,
      });

      await pageAssist.screenshot({ path: path.join(capturesDir, 'pos-ciblage-suivi-1440.png'), fullPage: false });
      await assertNoHorizontalOverflow(pageAssist, [360, 768, 1024, 1440]);
    } finally {
      await ctxAssist.close();
      await ctxA.close();
      await ctxB.close();
    }
  });

  test('3. Aucun cuisinier en service : alerte POS, remplaçant ajouté livre la commande, puis « Absent » coupe le cuisinier', async ({
    browser,
  }) => {
    test.setTimeout(150000);
    // Remettre tous les cuisiniers existants hors service pour aujourd'hui
    execE2eNodeScript(`
      const { PrismaClient } = require('@prisma/client');
      const p = new PrismaClient();
      (async () => {
        await p.workShift.deleteMany({
          where: {
            date: new Date(${JSON.stringify(serviceDate)} + 'T00:00:00.000Z'),
            employee: { role: { in: ['CUISINIER', 'CUISINE'] } },
          },
        });
        await p.$disconnect();
      })();
    `);

    const assistant = createStaffUser({
      role: 'RESTAURANT',
      fullName: 'Fatima Salle E2E',
      scheduledToday: false,
    });
    const rec = createStaffUser({
      role: 'RECEPTION',
      fullName: 'Diatou Réception E2E',
      scheduledToday: false,
    });
    const cookRep = createStaffUser({
      role: 'CUISINE',
      fullName: 'Samba Remplaçant E2E',
      scheduledToday: false,
    });

    const ctxAssist = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ctxRec = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ctxCook = await browser.newContext({ viewport: { width: 1280, height: 800 } });

    try {
      const pageAssist = await ctxAssist.newPage();
      const pageRec = await ctxRec.newPage();
      const pageCook = await ctxCook.newPage();

      await loginAnyRoleViaUi(pageAssist, assistant.email, assistant.password);
      await pageAssist.goto('/restaurant');

      // Bannière "Aucun cuisinier n'est en service : la commande attend" + "Prévenir la réception"
      await expect(pageAssist.getByTestId('pos-no-active-cook-warning')).toContainText(
        "Aucun cuisinier n'est en service : la commande attend",
        { timeout: 15000 },
      );
      await pageAssist.getByTestId('btn-alert-no-cook').click();
      await expect(pageAssist.getByTestId('btn-alert-no-cook')).toContainText('Réception prévenue', {
        timeout: 8000,
      });

      await pageAssist.getByTestId('dest-btn-TABLE').click();
      await pageAssist.getByTestId('pos-table-input').fill('Table En Attente');
      await pageAssist.locator('[data-testid^="btn-add-product-"]').first().click();
      await pageAssist.getByTestId('btn-send-kitchen').click();

      // Réception ouvre Accueil, ajoute Samba Remplaçant
      await loginViaUi(pageRec, rec.email, rec.password);
      await expect(pageRec.getByTestId('equipe-aucun-CUISINE')).toContainText(
        "Personne n'est en service en cuisine",
        { timeout: 15000 },
      );
      // Plusieurs bandeaux cuisine peuvent coexister (service vide + commande en attente) :
      // le premier bouton ouvre le même formulaire de remplacement.
      await pageRec.getByTestId('btn-alert-add-replacement-CUISINE').first().click();
      await pageRec.getByTestId('select-modal-replacement').selectOption(cookRep.id);
      await pageRec.getByTestId('btn-submit-replacement').click();
      await expect(pageRec.getByTestId('equipe-groupe-CUISINE')).toContainText('Remplaçant', {
        timeout: 10000,
      });

      // Samba ouvre /cuisine et reçoit la commande qui attendait
      await loginAnyRoleViaUi(pageCook, cookRep.email, cookRep.password);
      await pageCook.goto('/cuisine');
      await expect(pageCook.getByTestId('cuisine-ecran-root')).toContainText('Table En Attente', {
        timeout: 10000,
      });
      await expect(pageCook.getByTestId('cuisine-sse-status')).toContainText('En direct', { timeout: 10000 });

      // Réception clique "Absent aujourd’hui" sur le service de Samba -> Samba est coupé en direct
      await pageRec.locator('[data-testid^="btn-shift-absent-"]').first().click();
      await expect(pageCook.getByTestId('staff-off-duty-screen')).toBeVisible({ timeout: 15000 });
      await expect(pageCook.getByTestId('staff-off-duty-screen')).toContainText(NOT_PLANNED_TODAY_MESSAGE);
    } finally {
      await ctxAssist.close();
      await ctxRec.close();
      await ctxCook.close();
    }
  });

  test('4. Technique (2 techniciens) & Ménage (2 agents Confier à) : ciblage, 403 ID, aucune sélection côté Ménage et 0 overflow', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240000);
    // Choisir 2 chambres propres existantes et sauvegarder leur état
    const cleanRoomsJson = execE2eNodeScript(`
      const { PrismaClient } = require('@prisma/client');
      const p = new PrismaClient();
      (async () => {
        const rooms = await p.room.findMany({
          where: { isActive: true, status: 'FREE' },
          orderBy: { number: 'asc' },
          take: 2,
          select: { id: true, number: true, status: true, assignedHousekeeperId: true },
        });
        console.log(JSON.stringify(rooms));
        await p.$disconnect();
      })();
    `);
    const pickedRooms = JSON.parse(cleanRoomsJson) as Array<{
      id: string;
      number: string;
      status: string;
      assignedHousekeeperId: string | null;
    }>;
    expect(pickedRooms.length).toBe(2);
    roomsToRestore.push(...pickedRooms);

    // Mettre la chambre 2 en CLEANING temporairement pour tester Confier à
    execE2eNodeScript(`
      const { PrismaClient } = require('@prisma/client');
      const p = new PrismaClient();
      (async () => {
        await p.room.update({
          where: { id: ${JSON.stringify(pickedRooms[1].id)} },
          data: { status: 'CLEANING', assignedHousekeeperId: null },
        });
        await p.$disconnect();
      })();
    `);

    const dir = createStaffUser({ role: 'DIRECTION', fullName: 'Fatou Directrice E2E', scheduledToday: false });
    const rec = createStaffUser({ role: 'RECEPTION', fullName: 'Aminata Réception E2E', scheduledToday: false });
    const techA = createStaffUser({ role: 'MAINTENANCE', fullName: 'Ibou Tech A E2E', scheduledToday: true });
    const techB = createStaffUser({ role: 'MAINTENANCE', fullName: 'Modou Tech B E2E', scheduledToday: true });
    const hkA = createStaffUser({ role: 'HOUSEKEEPING', fullName: 'Rama Ménage A E2E', scheduledToday: true });
    const hkB = createStaffUser({ role: 'HOUSEKEEPING', fullName: 'Salimata Ménage B E2E', scheduledToday: true });

    const ctxDir = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ctxTechA = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const ctxTechB = await browser.newContext({ viewport: { width: 1280, height: 800 } });

    try {
      const pageDir = await ctxDir.newPage();
      const pageTechA = await ctxTechA.newPage();
      const pageTechB = await ctxTechB.newPage();

      // Réception signale une intervention ciblée sur Ibou Tech A E2E (via API pour rapidité, puis Direction approuve via UI)
      const recHeaders = await getApiAuthHeaders(request, rec.email, rec.password);
      const createIntRes = await request.post(`/api/rooms/${pickedRooms[0].id}/intervention`, {
        headers: recHeaders,
        data: { issueDescription: 'Clim E2E ne refroidit plus', targetUserId: techA.id },
      });
      expect(createIntRes.status()).toBe(201);
      const createdInt = await createIntRes.json();

      // Direction voit le technicien pré-sélectionné dans la liste et approuve
      await loginViaUi(pageDir, dir.email, dir.password);
      await pageDir.goto('/chambres');
      const selectTech = pageDir.getByTestId(`select-approve-technician-${createdInt.id}`);
      await expect(selectTech).toHaveValue(techA.id, { timeout: 15000 });
      await pageDir.getByTestId(`btn-approve-intervention-${createdInt.id}`).click();
      await expect(selectTech).toHaveCount(0, { timeout: 10000 });

      // Tech A voit son intervention + badge "Pour : Ibou Tech A E2E" ; Tech B ne la voit pas et reçoit 403 par ID
      await loginAnyRoleViaUi(pageTechA, techA.email, techA.password);
      await pageTechA.goto('/chambres');
      await expect(pageTechA.getByTestId(`maintenance-intervention-card-${createdInt.id}`)).toBeVisible({
        timeout: 15000,
      });
      await expect(pageTechA.getByTestId(`tech-target-${createdInt.id}`)).toContainText('Ibou Tech A E2E');
      await pageTechA.screenshot({ path: path.join(capturesDir, 'technique-ciblage-1280.png'), fullPage: false });
      await assertNoHorizontalOverflow(pageTechA, [360, 768, 1024, 1440]);

      await loginAnyRoleViaUi(pageTechB, techB.email, techB.password);
      await pageTechB.goto('/chambres');
      await expect(pageTechB.getByTestId('maintenance-approved-interventions-panel')).toBeVisible({
        timeout: 15000,
      });
      await expect(pageTechB.getByTestId(`maintenance-intervention-card-${createdInt.id}`)).toHaveCount(0);

      const techBHeaders = await getApiAuthHeaders(request, techB.email, techB.password);
      const forbiddenTechB = await request.get(`/api/rooms/interventions/${createdInt.id}`, {
        headers: techBHeaders,
      });
      expect(forbiddenTechB.status()).toBe(403);

      // Libérer les contextes Technique avant d'ouvrir Ménage (max 3 navigateurs simultanés)
      await ctxTechA.close();
      await ctxTechB.close();

      // Direction confie la chambre CLEANING pickedRooms[1] à Rama Ménage A E2E sur Accueil
      await pageDir.goto('/tableau-de-bord');
      await expect(pageDir.getByTestId(`select-housekeeper-${pickedRooms[1].id}`)).toBeVisible({ timeout: 15000 });
      await pageDir.getByTestId(`select-housekeeper-${pickedRooms[1].id}`).selectOption(hkA.id);
      await pageDir.getByTestId(`btn-confier-chambre-${pickedRooms[1].id}`).click();
      await expect(pageDir.getByTestId(`equipe-chambre-${pickedRooms[1].id}`)).toContainText(
        'Rama Ménage A E2E',
        { timeout: 10000 },
      );

      const ctxHkA = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const ctxHkB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      try {
        const pageHkA = await ctxHkA.newPage();
        const pageHkB = await ctxHkB.newPage();

        // Ménage A voit la chambre confiée avec badge + sa modale Signaler un problème n'a AUCUN sélecteur de technicien
        await loginAnyRoleViaUi(pageHkA, hkA.email, hkA.password);
        await pageHkA.goto('/chambres');
        await expect(pageHkA.getByTestId(`menage-assigned-${pickedRooms[1].number}`)).toContainText(
          'Confiée à : Rama Ménage A E2E',
          { timeout: 15000 },
        );
        await pageHkA.getByTestId(`menage-btn-report-${pickedRooms[1].number}`).first().click();
        await expect(pageHkA.getByTestId('menage-problem-modal')).toBeVisible({ timeout: 8000 });
        await expect(pageHkA.getByTestId('select-intervention-technician')).toHaveCount(0);
        await pageHkA.getByTestId('btn-cancel-intervention').click();
        await pageHkA.screenshot({ path: path.join(capturesDir, 'menage-confiee-1280.png'), fullPage: false });
        await assertNoHorizontalOverflow(pageHkA, [360, 768, 1024, 1440]);

        // Ménage B ne voit PAS la chambre confiée à Rama et reçoit 403 en direct ID
        await loginAnyRoleViaUi(pageHkB, hkB.email, hkB.password);
        await pageHkB.goto('/chambres');
        await expect(pageHkB.getByTestId('menage-chambres-page')).toBeVisible({ timeout: 15000 });
        await expect(pageHkB.getByTestId(`menage-card-cleaning-${pickedRooms[1].number}`)).toHaveCount(0);

        const hkBHeaders = await getApiAuthHeaders(request, hkB.email, hkB.password);
        const forbiddenHkB = await request.get(`/api/rooms/${pickedRooms[1].id}`, {
          headers: hkBHeaders,
        });
        expect(forbiddenHkB.status()).toBe(403);
      } finally {
        await ctxHkA.close().catch(() => {});
        await ctxHkB.close().catch(() => {});
      }
    } finally {
      await ctxDir.close().catch(() => {});
      await ctxTechA.close().catch(() => {});
      await ctxTechB.close().catch(() => {});
    }
  });
});

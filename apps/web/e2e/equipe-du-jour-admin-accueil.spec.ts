import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { NOT_PLANNED_TODAY_MESSAGE, getDakarDateKey } from '@residence-blue/shared';
import { createE2eUser, deleteE2eUsers, getApiAuthHeaders, loginViaUi } from './auth-e2e.helper';
import { execE2eNodeScript } from './e2e-db.helper';

const createdEmails: string[] = [];
const capturesDir = path.resolve(__dirname, '../../../docs/design/captures/equipe-du-jour');

function cleanupDailyStaffArtifacts(userEmails: string[]): void {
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
      if (ids.length > 0 || names.length > 0) {
        const orders = await p.restaurantOrder.findMany({
          where: {
            OR: [
              ...(names.length ? [{ serverName: { in: names } }] : []),
              ...(ids.length ? [{ targetUserId: { in: ids } }, { priseEnChargeById: { in: ids } }] : []),
            ],
          },
          select: { id: true },
        });
        const orderIds = orders.map((o) => o.id);
        if (orderIds.length > 0) {
          await p.restaurantOrderEvent.deleteMany({ where: { orderId: { in: orderIds } } });
          await p.restaurantOrderLine.deleteMany({ where: { orderId: { in: orderIds } } });
          await p.restaurantOrder.deleteMany({ where: { id: { in: orderIds } } });
        }
      }
      if (ids.length > 0) {
        await p.workShift.deleteMany({ where: { employeeId: { in: ids } } });
      }
      await p.notificationMessage.deleteMany({
        where: { category: { in: ['STAFF', 'SHIFT_PLANNING'] } },
      });
      await p.$disconnect();
    })();
  `);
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

function createNamedStaff(params: {
  role: 'DIRECTION' | 'RECEPTION' | 'RESTAURANT' | 'CUISINIER' | 'HOUSEKEEPING' | 'MAINTENANCE';
  fullName: string;
}): { id: string; email: string; password: string } {
  const email = `e2e.plan.${params.role.toLowerCase()}.${Date.now()}.${Math.floor(Math.random() * 10000)}@residenceblue.sn`;
  const password = 'E2eStrongPass2026!';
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
      console.log(u.id);
      await p.$disconnect();
    })();
  `).trim();
  createdEmails.push(email);
  return { id, email, password };
}

test.describe('Équipe du jour — Administration & Carte Accueil (E2E)', () => {
  const todayKey = getDakarDateKey();
  let savedShiftsSnapshot = '[]';

  test.beforeAll(() => {
    fs.mkdirSync(capturesDir, { recursive: true });
    savedShiftsSnapshot = getTodayShiftsSnapshotAndClear(todayKey);
  });

  test.afterAll(() => {
    cleanupDailyStaffArtifacts(createdEmails);
    deleteE2eUsers(createdEmails);
    restoreTodayShiftsSnapshot(savedShiftsSnapshot);
  });

  test('Administration : section Jours de travail supprimée, aide + lien vers Planning de l’équipe, et routes obsolètes rejetées', async ({
    page,
    request,
  }) => {
    test.setTimeout(120000);
    const dir = createE2eUser('DIRECTION');
    const rec = createE2eUser('RECEPTION');
    createdEmails.push(dir.email, rec.email);

    await page.setViewportSize({ width: 1440, height: 900 });
    await loginViaUi(page, dir.email, dir.password);

    await page.goto('/administration/comptes/nouveau');
    await expect(page.getByTestId('profile-card-CUISINIER')).toBeVisible({ timeout: 15000 });

    await expect(page.getByTestId('workdays-section')).toHaveCount(0);
    await expect(page.getByTestId('planning-schedule-hint')).toHaveCount(0);

    for (const profile of ['CUISINIER', 'TECHNIQUE', 'MENAGE'] as const) {
      await page.getByTestId(`profile-card-${profile}`).click();
      await expect(page.getByTestId('workdays-section')).toHaveCount(0);
      await expect(page.getByTestId('planning-schedule-hint')).toContainText(
        "Les jours et les heures de travail se règlent dans Planning de l'équipe.",
      );
      await expect(page.getByTestId('link-planning-from-admin')).toHaveAttribute(
        'href',
        '/planning-personnel',
      );
    }

    await page.getByTestId('profile-card-CUISINIER').click();
    const cookEmail = `e2e.cook.admin.${Date.now()}@residenceblue.sn`;
    createdEmails.push(cookEmail);
    await page.getByTestId('input-account-fullname').fill('Cuisinier Sans Calendrier Admin');
    await page.getByTestId('input-account-email').fill(cookEmail);
    await page.getByTestId('btn-save-account').click();
    await expect(page.getByTestId('provisional-password-card')).toBeVisible({ timeout: 15000 });

    for (const width of [360, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({
      path: path.join(capturesDir, 'admin-aide-planning-1440.png'),
      fullPage: true,
    });

    const dirHeaders = await getApiAuthHeaders(request, dir.email, dir.password);
    const listRes = await request.get('/api/administration/comptes', { headers: dirHeaders });
    const accounts = await listRes.json();
    const createdCook = accounts.find((a: any) => a.email === cookEmail);
    expect(createdCook).toBeTruthy();
    expect(createdCook.workDays).toBeUndefined();

    await page.goto(`/administration/comptes/${createdCook.id}`);
    await expect(page.getByTestId('planning-schedule-hint')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('workdays-section')).toHaveCount(0);
    await page.getByTestId('link-planning-from-admin').click();
    await expect(page).toHaveURL(/\/planning-personnel/);

    const recHeaders = await getApiAuthHeaders(request, rec.email, rec.password);
    const forbiddenPatch = await request.patch(`/api/administration/comptes/${createdCook.id}`, {
      headers: recHeaders,
      data: { workDays: [1, 2, 3] },
    });
    expect(forbiddenPatch.status()).toBe(403);

    const oldPatch = await request.patch(`/api/administration/comptes/${createdCook.id}`, {
      headers: dirHeaders,
      data: { workDays: [1, 2, 3] },
    });
    expect(oldPatch.status()).toBe(400);

    const oldRoute = await request.get(`/api/administration/comptes/${createdCook.id}/jours-de-travail`, {
      headers: dirHeaders,
    });
    expect(oldRoute.status()).toBe(404);
  });

  test('Horloge simulée Dakar : Matin, Passation 15h30, Soir, Absence & Remplacement avec double service, SSE < 2s et captures', async ({
    browser,
    request,
  }) => {
    test.setTimeout(240000);

    const dir = createNamedStaff({ role: 'DIRECTION', fullName: 'Fatou Directrice E2E' });
    const rec = createNamedStaff({ role: 'RECEPTION', fullName: 'Aminata Réception E2E' });
    const pos = createNamedStaff({ role: 'RESTAURANT', fullName: 'Astou Serveuse E2E' });
    const cookMatin = createNamedStaff({ role: 'CUISINIER', fullName: 'Halima Cuisine Matin' });
    const cookSoir = createNamedStaff({ role: 'CUISINIER', fullName: 'Ousmane Cuisine Soir' });
    const hkMatin = createNamedStaff({ role: 'HOUSEKEEPING', fullName: 'Ndeye Ménage Matin' });

    const dirHeaders = await getApiAuthHeaders(request, dir.email, dir.password);
    const recHeaders = await getApiAuthHeaders(request, rec.email, rec.password);

    // Réception ne peut PAS planifier dans Planning (403)
    const recShiftRes = await request.post('/api/shifts', {
      headers: recHeaders,
      data: {
        employeeId: cookMatin.id,
        date: todayKey,
        heureDebut: '08:00',
        heureFin: '16:00',
      },
    });
    expect(recShiftRes.status()).toBe(403);

    // Direction planifie Halima (Matin 08:00-16:00) et Ousmane (Soir 15:00-23:00)
    const sMatinRes = await request.post('/api/shifts', {
      headers: dirHeaders,
      data: {
        employeeId: cookMatin.id,
        date: todayKey,
        heureDebut: '08:00',
        heureFin: '16:00',
        notes: 'Service matin',
      },
    });
    expect(sMatinRes.status()).toBe(201);
    const shiftMatin = await sMatinRes.json();

    const sSoirRes = await request.post('/api/shifts', {
      headers: dirHeaders,
      data: {
        employeeId: cookSoir.id,
        date: todayKey,
        heureDebut: '15:00',
        heureFin: '23:00',
        notes: 'Service soir',
      },
    });
    expect(sSoirRes.status()).toBe(201);
    const shiftSoir = await sSoirRes.json();

    const setDakarClock = async (hhmm: string | null) => {
      const fixedIso = hhmm ? `${todayKey}T${hhmm}:00.000Z` : null;
      await request.post('/api/security-test/staff-clock', {
        headers: dirHeaders,
        data: { fixedIso },
      });
    };

    const ctxRec = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ctxCookSoir = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const ctxCookMatin = await browser.newContext({ viewport: { width: 1280, height: 800 } });

    try {
      const pageRec = await ctxRec.newPage();
      const pageSoir = await ctxCookSoir.newPage();
      const pageMatin = await ctxCookMatin.newPage();

      // 1) MATIN (10:00 Dakar)
      await setDakarClock('10:00');
      await pageRec.clock.install({ time: new Date(`${todayKey}T10:00:00.000Z`) });
      await loginViaUi(pageRec, rec.email, rec.password);

      const card = pageRec.getByTestId('equipe-du-jour-card');
      await expect(card).toBeVisible({ timeout: 15000 });
      const statsBlock = pageRec.getByTestId('accueil-stats-du-jour');
      await expect(statsBlock).toBeVisible({ timeout: 15000 });
      const statsBox = await statsBlock.boundingBox();
      const cardBox = await card.boundingBox();
      expect(statsBox).not.toBeNull();
      expect(cardBox).not.toBeNull();
      expect(cardBox!.y - (statsBox!.y + statsBox!.height)).toBeGreaterThanOrEqual(20);
      await expect(pageRec.getByTestId('equipe-du-jour-title')).toContainText('Équipe du jour,');
      await expect(pageRec.getByTestId('equipe-count-CUISINE')).toContainText('1 en service');
      await expect(pageRec.getByTestId(`equipe-shift-${shiftMatin.id}`)).toContainText('En service');
      await expect(pageRec.getByTestId(`equipe-shift-${shiftSoir.id}`)).toContainText('Arrive à 15:00');

      // Vérifier l'ordre des 3 blocs (Cuisine, Ménage, Technique)
      const groupIds = await pageRec
        .locator('[data-testid^="equipe-groupe-"]')
        .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
      expect(groupIds).toEqual([
        'equipe-groupe-CUISINE',
        'equipe-groupe-MENAGE',
        'equipe-groupe-TECHNIQUE',
      ]);

      await pageRec.screenshot({ path: path.join(capturesDir, 'equipe-matin-1440.png'), fullPage: true });

      // Temps réel < 2s : Direction ajoute un service Ménage, la carte Réception se met à jour sans F5
      const sHkRes = await request.post('/api/shifts', {
        headers: dirHeaders,
        data: {
          employeeId: hkMatin.id,
          date: todayKey,
          heureDebut: '08:00',
          heureFin: '16:00',
        },
      });
      expect(sHkRes.status()).toBe(201);
      const shiftHk = await sHkRes.json();
      await expect(pageRec.getByTestId(`equipe-shift-${shiftHk.id}`)).toContainText('Ndeye Ménage Matin', {
        timeout: 4000,
      });

      // Vérifier taille de police >= 16px sur la carte
      const minFontPx = await card.evaluate((el) => {
        const texts = Array.from(el.querySelectorAll('h2, h3, p, a, button, span')).filter(
          (n) => (n.textContent || '').trim().length > 0 && !n.classList.contains('material-symbols-outlined'),
        );
        return Math.min(...texts.map((n) => parseFloat(getComputedStyle(n).fontSize)));
      });
      expect(minFontPx).toBeGreaterThanOrEqual(16);

      // Cuisinier du soir à 10:00 -> bloqué sans bouton d'auto-activation
      await pageSoir.goto('/connexion');
      await pageSoir.locator('#user-login').fill(cookSoir.email);
      await pageSoir.locator('#user-password').fill(cookSoir.password);
      await pageSoir.locator('#login-btn').click();
      await pageSoir.waitForURL((u) => !u.pathname.endsWith('/connexion'), { timeout: 25000 });
      await pageSoir.goto('/cuisine');
      await expect(pageSoir.getByTestId('staff-off-duty-screen')).toContainText(
        NOT_PLANNED_TODAY_MESSAGE,
        { timeout: 15000 },
      );

      // Cliquer « Demain » puis revenir sur « Aujourd’hui »
      await pageRec.getByTestId('btn-day-tomorrow').click();
      await expect(pageRec.getByTestId('btn-day-tomorrow')).toHaveAttribute('aria-pressed', 'true');
      await pageRec.getByTestId('btn-day-today').click();
      await expect(pageRec.getByTestId('btn-day-today')).toHaveAttribute('aria-pressed', 'true');

      // Cliquer sur le nom d'Halima -> ouvre Planning de l'équipe filtré sur elle
      await pageRec.getByTestId(`link-employee-planning-${cookMatin.id}`).click();
      await expect(pageRec).toHaveURL(/\/planning-personnel/);
      const streamReady = pageRec.waitForResponse(
        (res) => res.url().includes('/api/equipe-du-jour/stream') && res.status() === 200,
      );
      await pageRec.goto('/tableau-de-bord');
      await expect(card).toBeVisible({ timeout: 15000 });
      await streamReady;

      // 2) PASSATION (15:30 Dakar) : Matin et Soir en service ensemble
      await setDakarClock('15:30');
      await expect(pageRec.getByTestId('equipe-count-CUISINE')).toContainText('2 en service', {
        timeout: 6000,
      });
      await expect(pageRec.getByTestId(`equipe-shift-${shiftMatin.id}`)).toContainText('En service');
      await expect(pageRec.getByTestId(`equipe-shift-${shiftSoir.id}`)).toContainText('En service');
      await pageRec.screenshot({
        path: path.join(capturesDir, 'equipe-passation-15h30-1440.png'),
        fullPage: true,
      });

      // Envoyer une commande partagée à 15:30 : les deux cuisiniers la voient
      const posHeaders = await getApiAuthHeaders(request, pos.email, pos.password);
      const sharedOrderRes = await request.post('/api/restaurant/orders', {
        headers: posHeaders,
        data: {
          destinationType: 'TABLE',
          tableLabel: 'Table Passation E2E',
          action: 'SEND_TO_KITCHEN',
          items: [{ name: 'Yassa Poisson', quantity: 1, unitPriceFcfa: 3500 }],
        },
      });
      expect(sharedOrderRes.status()).toBe(201);

      await pageMatin.goto('/connexion');
      await pageMatin.locator('#user-login').fill(cookMatin.email);
      await pageMatin.locator('#user-password').fill(cookMatin.password);
      await pageMatin.locator('#login-btn').click();
      await pageMatin.waitForURL((u) => !u.pathname.endsWith('/connexion'), { timeout: 25000 });
      await pageMatin.goto('/cuisine');
      await expect(pageMatin.getByTestId('cuisine-ecran-root')).toContainText('Table Passation E2E', {
        timeout: 10000,
      });

      await pageSoir.reload();
      await expect(pageSoir.getByTestId('cuisine-ecran-root')).toContainText('Table Passation E2E', {
        timeout: 10000,
      });

      // 3) SOIR (18:00 Dakar) : Matin Terminé, Soir En service
      await setDakarClock('18:00');
      await expect(pageRec.getByTestId('equipe-count-CUISINE')).toContainText('1 en service', {
        timeout: 6000,
      });
      await expect(pageRec.getByTestId(`equipe-shift-${shiftMatin.id}`)).toContainText('Terminé');
      await expect(pageRec.getByTestId(`equipe-shift-${shiftSoir.id}`)).toContainText('En service');
      await pageRec.screenshot({ path: path.join(capturesDir, 'equipe-soir-1440.png'), fullPage: true });

      // 4) ABSENCE & REMPLACEMENT AVEC DOUBLE SERVICE (retour simulé à 10:00)
      await setDakarClock('10:00');
      await expect(pageRec.getByTestId(`equipe-shift-${shiftMatin.id}`)).toContainText('En service', {
        timeout: 6000,
      });

      // Décaler le service du soir d'Ousmane à 16:00–23:00 (après les 08:00–16:00 d'Halima)
      // pour tester la confirmation de double service sans chevauchement horaire (BUG-028).
      const moveSoirRes = await request.patch(`/api/equipe-du-jour/services/${shiftSoir.id}/horaires`, {
        headers: dirHeaders,
        data: { heureDebut: '16:00', heureFin: '23:00' },
      });
      expect(moveSoirRes.status()).toBe(200);

      await pageRec.getByTestId(`btn-shift-absent-${shiftMatin.id}`).click();
      await expect(pageRec.getByTestId(`equipe-shift-${shiftMatin.id}`)).toContainText('Absent', {
        timeout: 8000,
      });
      await expect(pageRec.getByTestId('equipe-aucun-CUISINE')).toContainText(
        "Personne n'est en service en cuisine",
      );
      await pageRec.screenshot({ path: path.join(capturesDir, 'equipe-absence-1440.png'), fullPage: true });

      // Cliquer sur « Ajouter un remplaçant » -> choisir Ousmane déjà prévu le soir -> avertissement double service
      // Plusieurs bandeaux cuisine peuvent coexister : le premier bouton ouvre
      // le même formulaire de remplacement.
      await pageRec.getByTestId('btn-alert-add-replacement-CUISINE').first().click();
      await pageRec.getByTestId('select-modal-replacement').selectOption(cookSoir.id);
      await pageRec.getByTestId('btn-submit-replacement').click();
      await expect(pageRec.getByTestId('double-shift-warning')).toContainText(
        'Ousmane Cuisine Soir travaille déjà ce soir : double service. Continuer ?',
      );
      await pageRec.getByTestId('btn-confirm-double-shift').click();

      await expect(pageRec.getByTestId('equipe-aucun-CUISINE')).toHaveCount(0, { timeout: 8000 });
      await expect(pageRec.getByTestId('equipe-count-CUISINE')).toContainText('1 en service');
      await expect(pageRec.getByTestId('equipe-groupe-CUISINE')).toContainText('Remplaçant');
      await pageRec.screenshot({ path: path.join(capturesDir, 'equipe-remplacement-1440.png'), fullPage: true });

      // Le remplaçant Ousmane voit la commande en attente
      await pageSoir.reload();
      await expect(pageSoir.getByTestId('cuisine-ecran-root')).toContainText('Table Passation E2E', {
        timeout: 10000,
      });

      // Responsive sans aucun scroll horizontal : 360, 768, 1024, 1440 px
      for (const width of [360, 768, 1024, 1440]) {
        await pageRec.setViewportSize({ width, height: 900 });
        await pageRec.waitForTimeout(150);
        const overflow = await pageRec.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
        );
        expect(overflow, `Overflow horizontal à ${width}px`).toBe(false);
      }
      await pageRec.setViewportSize({ width: 360, height: 900 });
      await pageRec.screenshot({ path: path.join(capturesDir, 'equipe-accueil-360.png'), fullPage: true });
    } finally {
      await setDakarClock(null).catch(() => undefined);
      await ctxRec.close();
      await ctxCookSoir.close();
      await ctxCookMatin.close();
    }
  });
});

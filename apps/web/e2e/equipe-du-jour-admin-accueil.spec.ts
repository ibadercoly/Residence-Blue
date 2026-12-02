import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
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
        select: { id: true },
      });
      const ids = users.map((u) => u.id);
      if (ids.length > 0) {
        await p.workShift.deleteMany({ where: { employeeId: { in: ids } } });
      }
      await p.notificationMessage.deleteMany({ where: { category: { in: ['STAFF', 'SHIFT_PLANNING'] } } });
      await p.$disconnect();
    })();
  `);
}

function getTodayShiftsSnapshotAndClear(): string {
  return execE2eNodeScript(`
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient();
    (async () => {
      const todayKey = new Date().toISOString().slice(0, 10);
      const todayDate = new Date(todayKey + 'T00:00:00.000Z');
      const existing = await p.workShift.findMany({
        where: { date: todayDate },
      });
      if (existing.length > 0) {
        await p.workShift.deleteMany({ where: { date: todayDate } });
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

test.describe('Équipe du jour — Administration & Carte Accueil (E2E)', () => {
  let savedShiftsSnapshot = '[]';

  test.beforeAll(() => {
    fs.mkdirSync(capturesDir, { recursive: true });
    savedShiftsSnapshot = getTodayShiftsSnapshotAndClear();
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

    // Non-service (ASSISTANT_RECEPTION par défaut) -> section jours de travail absente, aide non affichée
    await expect(page.getByTestId('workdays-section')).toHaveCount(0);
    await expect(page.getByTestId('planning-schedule-hint')).toHaveCount(0);

    // Profils CUISINIER / TECHNIQUE / MENAGE -> aucune case des 7 jours, phrase d'aide + lien vers Planning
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

    // Vérifier qu'il n'y a pas de débordement horizontal sur 360, 768, 1024, 1440 px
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

    // API : aucune donnée workDays sur le compte créé, PATCH workDays rejeté (400/403), ancienne route 404
    const dirHeaders = await getApiAuthHeaders(request, dir.email, dir.password);
    const listRes = await request.get('/api/administration/comptes', { headers: dirHeaders });
    const accounts = await listRes.json();
    const createdCook = accounts.find((a: any) => a.email === cookEmail);
    expect(createdCook).toBeTruthy();
    expect(createdCook.workDays).toBeUndefined();

    // Édition du compte créé : même absence de section Jours de travail + lien fonctionnel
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

  test('Carte Accueil Équipe du jour : message orange, Remplaçant aujourd’hui, Absent aujourd’hui, recalcul serveur et 0 overflow', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const rec = createE2eUser('RECEPTION');
    const cook = createE2eUser('CUISINIER');
    createdEmails.push(rec.email, cook.email);

    // Mettre ce cuisinier en repos (workDays: [])
    execE2eNodeScript(`
      const { PrismaClient } = require('@prisma/client');
      const p = new PrismaClient();
      (async () => {
        await p.user.update({
          where: { email: ${JSON.stringify(cook.email)} },
          data: { fullName: 'Halima Cuisine E2E', workDays: [] },
        });
        await p.$disconnect();
      })();
    `);

    const cookId = execE2eNodeScript(`
      const { PrismaClient } = require('@prisma/client');
      const p = new PrismaClient();
      (async () => {
        const u = await p.user.findUniqueOrThrow({ where: { email: ${JSON.stringify(cook.email)} }, select: { id: true } });
        console.log(u.id);
        await p.$disconnect();
      })();
    `);

    await page.setViewportSize({ width: 1440, height: 900 });
    await loginViaUi(page, rec.email, rec.password);

    const card = page.getByTestId('equipe-du-jour-card');
    await expect(card).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('equipe-aucun-CUISINE')).toContainText(
      "Personne n'est en service en cuisine",
    );

    // Ajouter Halima comme remplaçante depuis la carte Accueil
    await page.getByTestId('select-replacement-CUISINE').selectOption(cookId);
    await page.getByTestId('btn-add-replacement-CUISINE').click();

    await expect(page.getByTestId(`equipe-membre-${cookId}`)).toContainText("Remplaçant aujourd'hui");
    await expect(page.getByTestId('equipe-aucun-CUISINE')).toHaveCount(0);

    // Rechargement : le serveur recalcule l'état depuis la base
    await page.reload();
    await expect(page.getByTestId(`equipe-membre-${cookId}`)).toContainText("Remplaçant aujourd'hui", {
      timeout: 15000,
    });

    await page.screenshot({ path: path.join(capturesDir, 'accueil-equipe-1440.png'), fullPage: true });

    // Vérifier responsive 360, 768, 1024, 1440 px sans débordement
    for (const width of [360, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
    }
    await page.setViewportSize({ width: 360, height: 900 });
    await page.screenshot({ path: path.join(capturesDir, 'accueil-equipe-360.png'), fullPage: true });

    // Marquer absente aujourd'hui
    await page.getByTestId(`btn-staff-absent-${cookId}`).click();
    await expect(page.getByTestId(`equipe-membre-${cookId}`)).toContainText("Absent aujourd'hui");
    await expect(page.getByTestId('equipe-aucun-CUISINE')).toContainText(
      "Personne n'est en service en cuisine",
    );
  });
});

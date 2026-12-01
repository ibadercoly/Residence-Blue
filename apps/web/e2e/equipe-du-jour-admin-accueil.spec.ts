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
        await p.dailyStaffException.deleteMany({ where: { userId: { in: ids } } });
      }
      await p.notificationMessage.deleteMany({ where: { category: 'STAFF' } });
      await p.$disconnect();
    })();
  `);
}

function getTestCooksWorkDaysSnapshot(): string {
  return execE2eNodeScript(`
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient();
    (async () => {
      const cooks = await p.user.findMany({
        where: { role: { in: ['CUISINIER', 'CUISINE'] }, isActive: true, deletedAt: null },
        select: { id: true, workDays: true },
      });
      const prev = cooks.map((c) => ({ id: c.id, workDays: c.workDays }));
      await p.user.updateMany({
        where: { id: { in: cooks.map((c) => c.id) } },
        data: { workDays: [] },
      });
      if (cooks.length > 0) {
        await p.dailyStaffException.deleteMany({
          where: { userId: { in: cooks.map((c) => c.id) } },
        });
      }
      console.log(JSON.stringify(prev));
      await p.$disconnect();
    })();
  `);
}

function restoreTestCooksWorkDays(snapshotJson: string): void {
  if (!snapshotJson) return;
  execE2eNodeScript(`
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient();
    (async () => {
      const prev = ${snapshotJson};
      for (const item of prev) {
        await p.user.update({
          where: { id: item.id },
          data: { workDays: item.workDays },
        }).catch(() => {});
      }
      await p.$disconnect();
    })();
  `);
}

test.describe('Équipe du jour — Administration (7 jours) & Carte Accueil (E2E)', () => {
  let savedCooksSnapshot = '[]';

  test.beforeAll(() => {
    fs.mkdirSync(capturesDir, { recursive: true });
    savedCooksSnapshot = getTestCooksWorkDaysSnapshot();
  });

  test.afterAll(() => {
    cleanupDailyStaffArtifacts(createdEmails);
    deleteE2eUsers(createdEmails);
    restoreTestCooksWorkDays(savedCooksSnapshot);
  });

  test('Direction gère les 7 jours de travail (aucun coché par défaut) et Réception est refusée (403)', async ({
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

    // Non-service (ASSISTANT_RECEPTION par défaut) -> section jours de travail absente
    await expect(page.getByTestId('workdays-section')).toHaveCount(0);

    // Profil CUISINIER -> 7 cases lundi..dimanche visibles, aucune cochée par défaut
    await page.getByTestId('profile-card-CUISINIER').click();
    await expect(page.getByTestId('workdays-section')).toBeVisible();
    await expect(page.getByTestId('workdays-summary')).toContainText('Aucun jour sélectionné');
    for (let day = 1; day <= 7; day++) {
      await expect(page.getByTestId(`workday-${day}`)).toHaveAttribute('aria-pressed', 'false');
    }

    // Cocher les 7 jours pour vérifier visuellement qu'aucun libellé ne déborde de son bouton
    for (let day = 1; day <= 7; day++) {
      await page.getByTestId(`workday-${day}`).click();
    }
    await expect(page.getByTestId('workdays-summary')).toContainText('7 jour(s) sélectionné(s).');
    for (const width of [1440, 360]) {
      await page.setViewportSize({ width, height: 900 });
      for (let day = 1; day <= 7; day++) {
        const clipped = await page.getByTestId(`workday-${day}`).evaluate(
          (el) => el.scrollWidth > el.clientWidth,
        );
        expect(clipped, `workday-${day} clipped at width ${width}`).toBe(false);
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId('workdays-section').screenshot({
      path: path.join(capturesDir, 'admin-workdays-1440.png'),
    });
    for (let day = 1; day <= 7; day++) {
      await page.getByTestId(`workday-${day}`).click();
    }
    await expect(page.getByTestId('workdays-summary')).toContainText('Aucun jour sélectionné');

    // Créer un compte cuisinier sans aucun jour coché
    const cookEmail = `e2e.cook.admin.${Date.now()}@residenceblue.sn`;
    createdEmails.push(cookEmail);
    await page.getByTestId('input-account-fullname').fill('Cuisinier Repos E2E');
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

    // Récupérer l'ID créé et vérifier que Réception reçoit 403 si elle tente de modifier workDays
    const dirHeaders = await getApiAuthHeaders(request, dir.email, dir.password);
    const listRes = await request.get('/api/administration/comptes', { headers: dirHeaders });
    const accounts = await listRes.json();
    const createdCook = accounts.find((a: any) => a.email === cookEmail);
    expect(createdCook).toBeTruthy();
    expect(createdCook.workDays).toEqual([]);

    const recHeaders = await getApiAuthHeaders(request, rec.email, rec.password);
    const forbiddenPatch = await request.patch(`/api/administration/comptes/${createdCook.id}`, {
      headers: recHeaders,
      data: { workDays: [1, 2, 3] },
    });
    expect(forbiddenPatch.status()).toBe(403);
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

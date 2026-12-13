import { test, expect, Page } from '@playwright/test';
import { createE2eUser, deleteE2eUsers } from './auth-e2e.helper';
import { execE2eNodeScript } from './e2e-db.helper';

/**
 * Lot « Vérification de l'interface Ménage » — temps réel entre deux rôles.
 *
 * Scénario (deux navigateurs réels, aucune API mockée) :
 *  - Navigateur A (Réception) demande le ménage de la chambre 101 (FREE -> CLEANING).
 *  - Navigateur B (Ménage) voit la chambre apparaître immédiatement via SSE /api/rooms/stream.
 *  - Navigateur B clique sur « Chambre nettoyée » (CLEANING -> FREE).
 *  - Navigateur A voit le badge redevenir vert « Libre » sans recharger la page.
 *  - Aucun défilement horizontal sur l'écran Ménage à 360 px.
 */
test.describe('Ménage — temps réel SSE entre Réception et Ménage', () => {
  let hkUser = { email: '', password: '' };

  const resetRooms = (room101Status: 'FREE' | 'CLEANING') => {
    execE2eNodeScript(`
      const { PrismaClient } = require('@prisma/client');
      (async () => {
        const prisma = new PrismaClient();
        const rooms = await prisma.room.findMany({
          where: { number: { in: ['101', '102', '103', '104'] } },
          select: { id: true },
        });
        if (rooms.length > 0) {
          await prisma.roomInterventionRequest.deleteMany({
            where: { roomId: { in: rooms.map((r) => r.id) } },
          });
        }
        await prisma.room.updateMany({
          where: { number: { in: ['101', '102', '103', '104'] } },
          data: {
            status: 'FREE',
            maintenanceReason: null,
            stayCleaningRequested: false,
            stayCleaningRequestedAt: null,
            stayCleaningCompletedAt: null,
          },
        });
        await prisma.room.updateMany({
          where: { number: '101' },
          data: { status: '${room101Status}' },
        });
        await prisma.room.updateMany({
          where: { number: '102' },
          data: { status: 'OCCUPIED' },
        });
        await prisma.$disconnect();
      })();
    `);
  };

  test.beforeAll(() => {
    hkUser = createE2eUser('HOUSEKEEPING');
    resetRooms('FREE');
  });

  test.afterAll(() => {
    resetRooms('FREE');
    if (hkUser.email) {
      deleteE2eUsers([hkUser.email]);
    }
  });

  test('Réception -> Ménage -> Réception : apparition immédiate, validation, retour au vert sans rechargement', async ({
    browser,
  }) => {
    test.setTimeout(180000);

    const baseURL = String(test.info().project.use.baseURL || 'http://localhost:4201');
    const contextA = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
    const contextB = await browser.newContext({ baseURL, serviceWorkers: 'allow' });

    try {
      const pageA = await contextA.newPage();
      const pageB = await contextB.newPage();

      // --- Navigateur A : Réception ---
      await pageA.setViewportSize({ width: 1280, height: 900 });
      await loginReception(pageA);
      await pageA.goto('/chambres', { waitUntil: 'domcontentloaded' });
      await pageA.locator('[data-testid="rooms-grid"]').waitFor({ state: 'visible' });

      const cardA = pageA.locator('.room-card[data-room-number="101"]');
      await expect(cardA).toBeVisible();
      const badgeA = cardA.locator('[data-testid="room-occupation-badge-101"]');
      await expect(badgeA).toHaveAttribute('data-cleanliness', 'clean');

      // --- Navigateur B : Ménage (compte HOUSEKEEPING en service) ---
      await pageB.setViewportSize({ width: 1280, height: 900 });
      await loginHousekeeping(pageB, hkUser.email, hkUser.password);
      await expect(pageB.getByTestId('menage-chambres-page')).toBeVisible({ timeout: 20000 });

      // La chambre 101 ne doit pas encore être dans la liste de tâches
      await expect(pageB.getByTestId('menage-card-cleaning-101')).toHaveCount(0);

      // --- A : la Réception demande le ménage ---
      await cardA.locator('[data-testid="action-btn-request-cleaning-101"]').click();
      await expect(badgeA).toHaveAttribute('data-cleanliness', 'dirty');

      // --- A : la Réception ne peut pas valider la propreté : action réservée au Ménage / Direction ---
      await expect(cardA.locator('[data-testid="action-btn-mark-clean-101"]')).toHaveCount(0);
      await expect(cardA.locator('[data-testid="room-cleaning-waiting-101"]')).toBeVisible();
      await expect(cardA.locator('[data-testid="room-cleaning-waiting-101"]')).toContainText(
        'En attente du Ménage',
      );

      // --- B : apparition immédiate via SSE, sans rechargement ---
      const cleaningCardB = pageB.getByTestId('menage-card-cleaning-101');
      await expect(cleaningCardB).toBeVisible({ timeout: 20000 });
      await expect(cleaningCardB).toContainText('À nettoyer');
      // Aucun bouton Check-in / Check-out sur l'écran Ménage
      await expect(pageB.getByTestId('menage-chambres-page')).not.toContainText('Check-out');

      // --- B : le Ménage valide le nettoyage ---
      await pageB.getByTestId('menage-btn-cleaned-101').click();
      await expect(pageB.getByTestId('menage-alert-success')).toContainText('chambre prête', {
        timeout: 15000,
      });
      await expect(cleaningCardB).toHaveCount(0);
      await expect(pageB.getByTestId('menage-card-free-101')).toBeVisible();

      // --- A : la chambre redevient verte sans rechargement de la page ---
      await expect(badgeA).toHaveAttribute('data-cleanliness', 'clean', { timeout: 25000 });
      await expect(badgeA).toHaveClass(/bg-emerald-50/);

      // --- Aucun scroll horizontal sur l'écran Ménage à 360 px ---
      await pageB.setViewportSize({ width: 360, height: 740 });
      await pageB.waitForTimeout(400);
      const metrics = await pageB.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
});

async function loginReception(page: Page): Promise<void> {
  await page.goto('/connexion', { waitUntil: 'domcontentloaded' });
  await page.locator('#user-login').fill('fatou.ndiaye@residenceblue.sn');
  await page.locator('#user-password').fill('ThiesTeranga2024!');
  await page.locator('#login-btn').click();
  await page.waitForURL('**/tableau-de-bord', { timeout: 45000, waitUntil: 'domcontentloaded' });
}

async function loginHousekeeping(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/connexion', { waitUntil: 'domcontentloaded' });
  await page.locator('#user-login').fill(email);
  await page.locator('#user-password').fill(password);
  await page.locator('#login-btn').click();
  await page.waitForURL('**/chambres', { timeout: 45000, waitUntil: 'domcontentloaded' });
}

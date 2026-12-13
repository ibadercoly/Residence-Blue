import { BrowserContext, expect, test } from '@playwright/test';
import { createE2eUser, deleteE2eUsers, loginViaUi } from './auth-e2e.helper';
import { execE2eNodeScript } from './e2e-db.helper';

test.describe('Ménage en séjour sur chambre occupée (Choix 1 + SSE)', () => {
  const hkEmail = `e2e.hk.stayclean.${Date.now()}@residenceblue.sn`;
  const hkPwd = 'StayCleanHk!2026';
  const createdEmails: string[] = [hkEmail];

  test.beforeAll(() => {
    execE2eNodeScript(`
      const { PrismaClient } = require('@prisma/client');
      const argon2 = require('argon2');
      (async () => {
        const prisma = new PrismaClient();
        const hash = await argon2.hash('${hkPwd}', {
          type: argon2.argon2id,
          memoryCost: 19456,
          timeCost: 2,
          parallelism: 1,
        });
        const hk = await prisma.user.upsert({
          where: { email: '${hkEmail}' },
          update: {
            fullName: 'Awa Ménage Séjour',
            role: 'HOUSEKEEPING',
            starterProfile: 'MENAGE',
            isActive: true,
            mustChangePassword: false,
            passwordHash: hash,
            screenAccess: {
              accueil: 'AUCUN', planning: 'AUCUN', chambres: 'LECTURE',
              clients: 'AUCUN', facturation: 'AUCUN', restaurant: 'AUCUN',
              cuisine: 'AUCUN', rapports: 'AUCUN',
            },
            specialPermissions: {
              voir_montants: false, encaisser_paiement: false,
              changer_etat_chambre: true, annuler_commande_ou_reservation: false,
            },
          },
          create: {
            email: '${hkEmail}',
            fullName: 'Awa Ménage Séjour',
            role: 'HOUSEKEEPING',
            starterProfile: 'MENAGE',
            isActive: true,
            mustChangePassword: false,
            passwordHash: hash,
            screenAccess: {
              accueil: 'AUCUN', planning: 'AUCUN', chambres: 'LECTURE',
              clients: 'AUCUN', facturation: 'AUCUN', restaurant: 'AUCUN',
              cuisine: 'AUCUN', rapports: 'AUCUN',
            },
            specialPermissions: {
              voir_montants: false, encaisser_paiement: false,
              changer_etat_chambre: true, annuler_commande_ou_reservation: false,
            },
          },
          select: { id: true },
        });
        const todayKey = new Date().toISOString().slice(0, 10);
        await prisma.workShift.create({
          data: {
            employeeId: hk.id,
            date: new Date(todayKey + 'T00:00:00.000Z'),
            heureDebut: '00:00',
            heureFin: '23:59',
            statut: 'PLANIFIE',
            teamName: 'Journée',
          },
        });
        await prisma.room.updateMany({
          where: { number: { in: ['101', '103'] } },
          data: {
            status: 'OCCUPIED',
            stayCleaningRequested: false,
            stayCleaningRequestedAt: null,
            stayCleaningCompletedAt: null,
            assignedHousekeeperId: null,
          },
        });
        await prisma.$disconnect();
      })();
    `);
  });

  test.afterAll(() => {
    deleteE2eUsers(createdEmails);
  });

  test('la Réception signale "client sorti" sur chambre 101 occupée -> apparaît en direct côté Ménage -> validation garde OCCUPIED et notifie la Réception', async ({
    browser,
  }) => {
    const recUser = createE2eUser('RECEPTION');
    createdEmails.push(recUser.email);

    const recCtx: BrowserContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const hkCtx: BrowserContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });

    const recPage = await recCtx.newPage();
    const hkPage = await hkCtx.newPage();

    try {
      await loginViaUi(recPage, recUser.email, recUser.password);
      await recPage.goto('/chambres', { waitUntil: 'domcontentloaded' });
      await expect(recPage.getByTestId('rooms-grid')).toBeVisible({ timeout: 15000 });

      await hkPage.goto('/connexion', { waitUntil: 'domcontentloaded' });
      await hkPage.locator('#user-login').fill(hkEmail);
      await hkPage.locator('#user-password').fill(hkPwd);
      await hkPage.locator('#login-btn').click();
      await hkPage.waitForURL('**/chambres', { timeout: 45000, waitUntil: 'domcontentloaded' });
      await expect(hkPage.getByTestId('menage-chambres-page')).toBeVisible({ timeout: 15000 });

      // 1. Choix 1 : côté Ménage, les chambres occupées 101 et 103 sont dans "Client présent" sans bouton "J'ai nettoyé"
      await expect(hkPage.getByTestId('menage-card-occupied-101')).toBeVisible();
      await expect(hkPage.getByTestId('menage-card-occupied-103')).toBeVisible();
      await expect(hkPage.getByTestId('menage-btn-cleaned-101')).toHaveCount(0);
      await expect(hkPage.getByTestId('menage-btn-cleaned-103')).toHaveCount(0);

      // Laisser les flux SSE s'initialiser
      await hkPage.waitForTimeout(800);
      await recPage.waitForTimeout(1000);

      // 2. La Réception clique sur "Ménage (client sorti)" pour la chambre 101 occupée
      await recPage.getByTestId('btn-request-stay-cleaning-101').click();
      await expect(recPage.getByTestId('room-card-stay-cleaning-badge-101')).toBeVisible({
        timeout: 10000,
      });

      // 3. Côté Ménage, la chambre 101 monte EN DIRECT dans "À nettoyer maintenant" avec badge "Client sorti · Occupée"
      await expect(hkPage.getByTestId('menage-card-cleaning-101')).toBeVisible({ timeout: 15000 });
      await expect(hkPage.getByTestId('menage-badge-client-out-101')).toContainText(
        'Client sorti · Occupée',
      );
      await expect(hkPage.getByTestId('menage-btn-cleaned-101')).toBeVisible();
      // La chambre 103 non demandée reste bloquée dans "Client présent"
      await expect(hkPage.getByTestId('menage-btn-cleaned-103')).toHaveCount(0);

      // 4. L'agent de ménage clique sur "J'ai nettoyé" pour la chambre 101
      await hkPage.getByTestId('menage-btn-cleaned-101').click();

      // 5. Côté Ménage, 101 redescend dans "Client présent" avec badge "Recouche faite" (toujours OCCUPIED, pas FREE)
      await expect(hkPage.getByTestId('menage-card-occupied-101')).toBeVisible({ timeout: 15000 });
      await expect(hkPage.getByTestId('menage-stay-cleaned-badge-101')).toBeVisible();
      await expect(hkPage.getByTestId('menage-card-free-101')).toHaveCount(0);

      // 6. Côté Réception, la carte 101 affiche le badge lecture seule Occupée (sans bouton Libérer/Check-out), affiche "Recouche effectuée" et une alerte/notification temps réel arrive
      await expect(recPage.getByTestId('room-occupation-badge-101')).toBeVisible({ timeout: 15000 });
      await expect(recPage.getByTestId('action-btn-check-out-101')).toHaveCount(0);
      await expect(recPage.getByTestId('room-card-stay-cleaned-badge-101')).toBeVisible({
        timeout: 15000,
      });
    } finally {
      await recCtx.close();
      await hkCtx.close();
    }
  });
});

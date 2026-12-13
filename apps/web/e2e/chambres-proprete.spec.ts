import { test, expect } from '@playwright/test';
import { loginViaUi } from './auth-e2e.helper';

/**
 * Lot 1 — Écran Chambres : distinction « Libre et propre » / « Libre et sale »
 * et bouton d'action « Ménage » sur les chambres libres.
 *
 * Correspondance avec les statuts de l'API (aucun champ `isClean` en base) :
 * - FREE     = libre et propre  -> badge « Libre » vert
 * - CLEANING = libre mais sale  -> badge « Libre » bleu
 * - OCCUPIED = client présent   -> badge « Occupée » ambre (inchangé)
 */
test.describe('Chambres — bouton Ménage et badges Libre propre/sale', () => {
  const rooms = [
    {
      id: '00000000-0000-4000-8000-000000000101',
      number: '101',
      floor: 1,
      category: 'Standard',
      status: 'FREE',
      amenities: ['Climatisation', 'Wi-Fi Fibre'],
      type: { id: 'type-standard', name: 'Standard', pricePerNight: 35000 },
    },
    {
      id: '00000000-0000-4000-8000-000000000102',
      number: '102',
      floor: 1,
      category: 'Standard',
      status: 'CLEANING',
      amenities: ['Climatisation', 'Wi-Fi Fibre'],
      type: { id: 'type-standard', name: 'Standard', pricePerNight: 35000 },
    },
    {
      id: '00000000-0000-4000-8000-000000000103',
      number: '103',
      floor: 1,
      category: 'Standard',
      status: 'OCCUPIED',
      amenities: ['Climatisation', 'Wi-Fi Fibre'],
      type: { id: 'type-standard', name: 'Standard', pricePerNight: 35000 },
    },
  ];

  let lastStatusPatch: { id: string; body: { status: string; reason?: string } } | null = null;

  test.beforeEach(async ({ page }) => {
    lastStatusPatch = null;

    // Réinitialisation propre de la base IndexedDB avant toute navigation
    await page.addInitScript(() => {
      try {
        indexedDB.deleteDatabase('residence_blue_db');
      } catch {
        // IndexedDB indisponible : le test continue avec le serveur mocké.
      }
    });

    // Liste des chambres : réponse déterministe pour les 3 états testés.
    await page.context().route(/\/api\/rooms(\?.*)?$/, async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(rooms),
        });
        return;
      }
      await route.continue();
    });

    // Changement de statut : on mémorise la requête et on répond OK.
    await page.context().route(/\/api\/rooms\/[^/]+\/status$/, async (route) => {
      const request = route.request();
      if (request.method() === 'PATCH') {
        const url = new URL(request.url());
        const segments = url.pathname.split('/');
        const roomId = segments[segments.length - 2];
        const body = request.postDataJSON() as { status: string; reason?: string };
        lastStatusPatch = { id: roomId, body };
        const room = rooms.find((item) => item.id === roomId);
        if (room) {
          room.status = body.status;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ...(room ?? { id: roomId }), status: body.status }),
        });
        return;
      }
      await route.continue();
    });

    await loginViaUi(page, 'aissatou.ba@residenceblue.sn', 'ThiesTeranga2024!');
    await page.goto('/chambres');
    await page.locator('[data-testid="rooms-grid"]').waitFor({ state: 'visible' });
  });

  test('chambre libre et propre : badge vert et bouton Ménage présent', async ({ page }) => {
    const card = page.locator('.room-card[data-room-number="101"]');
    await expect(card).toBeVisible();

    const badge = card.locator('[data-testid="room-occupation-badge-101"]');
    await expect(badge).toBeVisible();
    await expect(badge).toContainText('Libre');
    await expect(badge).toHaveAttribute('data-cleanliness', 'clean');
    await expect(badge).toHaveClass(/bg-emerald-50/);

    const cleaningButton = card.locator('[data-testid="action-btn-request-cleaning-101"]');
    await expect(cleaningButton).toBeVisible();
    await expect(cleaningButton.locator('.btn-text')).toHaveText('Ménage');

    // Règle absolue du lot : aucun bouton Check-in / Check-out sur la carte.
    await expect(card.locator('.actions-footer')).not.toContainText('Check-in');
    await expect(card.locator('.actions-footer')).not.toContainText('Check-out');
  });

  test('chambre libre mais sale : badge bleu et bouton Ménage présent', async ({ page }) => {
    const card = page.locator('.room-card[data-room-number="102"]');
    await expect(card).toBeVisible();

    const badge = card.locator('[data-testid="room-occupation-badge-102"]');
    await expect(badge).toBeVisible();
    await expect(badge).toContainText('Libre');
    await expect(badge).toHaveAttribute('data-cleanliness', 'dirty');
    await expect(badge).toHaveClass(/bg-blue-50/);

    const cleaningButton = card.locator('[data-testid="action-btn-mark-clean-102"]');
    await expect(cleaningButton).toBeVisible();
    await expect(cleaningButton.locator('.btn-text')).toHaveText('Ménage');
  });

  test('clic sur Ménage d’une chambre libre sale : la chambre passe au vert', async ({ page }) => {
    const card = page.locator('.room-card[data-room-number="102"]');
    const badge = card.locator('[data-testid="room-occupation-badge-102"]');

    await expect(badge).toHaveAttribute('data-cleanliness', 'dirty');
    await card.locator('[data-testid="action-btn-mark-clean-102"]').click();

    await expect(badge).toHaveAttribute('data-cleanliness', 'clean');
    await expect(badge).toHaveClass(/bg-emerald-50/);
    await expect(card.locator('[data-testid="action-btn-request-cleaning-102"]')).toBeVisible();

    expect(lastStatusPatch).toEqual({
      id: '00000000-0000-4000-8000-000000000102',
      body: { status: 'FREE', reason: 'Ménage achevé et contrôlé' },
    });
  });
});

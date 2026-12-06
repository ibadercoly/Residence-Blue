import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { createE2eUser, deleteE2eUsers, loginViaUi } from './auth-e2e.helper';

test.describe('Résidence Blue - Écran Chambres, Nouvel En-tête & Gestion Dynamique', () => {
  const screenshotsDir = path.resolve(__dirname, '../../../docs/design/captures/chambres');

  let dirUser = { email: '', password: '' };
  let recUser = { email: '', password: '' };

  test.beforeAll(() => {
    if (!fs.existsSync(screenshotsDir)) {
      fs.mkdirSync(screenshotsDir, { recursive: true });
    }
    dirUser = createE2eUser('DIRECTION');
    recUser = createE2eUser('RECEPTION');
  });

  test.afterAll(() => {
    const toDelete = [dirUser.email, recUser.email].filter(Boolean);
    if (toDelete.length > 0) deleteE2eUsers(toDelete);
  });

  function buildInitialMockRooms() {
    return [
      { id: 'room-101', number: '101', floor: 1, category: 'Standard', status: 'FREE', isActive: true, amenities: ['Climatisation', 'Wi-Fi Fibre'], type: { id: 'type-std', name: 'Standard', pricePerNight: 35000 } },
      { id: 'room-102', number: '102', floor: 1, category: 'Standard', status: 'FREE', isActive: true, amenities: ['Climatisation', 'Wi-Fi Fibre'], type: { id: 'type-std', name: 'Standard', pricePerNight: 35000 } },
      { id: 'room-103', number: '103', floor: 1, category: 'Standard', status: 'FREE', isActive: true, amenities: ['Climatisation', 'Wi-Fi Fibre'], type: { id: 'type-std', name: 'Standard', pricePerNight: 35000 } },
      { id: 'room-104', number: '104', floor: 1, category: 'Standard', status: 'FREE', isActive: true, amenities: ['Climatisation', 'Wi-Fi Fibre'], type: { id: 'type-std', name: 'Standard', pricePerNight: 35000 } },
      { id: 'room-105', number: '105', floor: 1, category: 'Standard', status: 'FREE', isActive: true, amenities: ['Climatisation', 'Wi-Fi Fibre'], type: { id: 'type-std', name: 'Standard', pricePerNight: 35000 } },
      { id: 'room-106', number: '106', floor: 1, category: 'Standard', status: 'FREE', isActive: true, amenities: ['Climatisation', 'Wi-Fi Fibre'], type: { id: 'type-std', name: 'Standard', pricePerNight: 35000 } },
      { id: 'room-201', number: '201', floor: 2, category: 'Deluxe', status: 'FREE', isActive: true, amenities: ['Climatisation', 'Balcon', 'Wi-Fi Fibre'], type: { id: 'type-dlx', name: 'Deluxe', pricePerNight: 55000 } },
      { id: 'room-202', number: '202', floor: 2, category: 'Deluxe', status: 'FREE', isActive: true, amenities: ['Climatisation', 'Balcon', 'Wi-Fi Fibre'], type: { id: 'type-dlx', name: 'Deluxe', pricePerNight: 55000 } },
      { id: 'room-203', number: '203', floor: 2, category: 'Deluxe', status: 'FREE', isActive: true, amenities: ['Climatisation', 'Balcon', 'Wi-Fi Fibre'], type: { id: 'type-dlx', name: 'Deluxe', pricePerNight: 55000 } },
      { id: 'room-204', number: '204', floor: 2, category: 'Deluxe', status: 'FREE', isActive: true, amenities: ['Climatisation', 'Balcon', 'Wi-Fi Fibre'], type: { id: 'type-dlx', name: 'Deluxe', pricePerNight: 55000 } },
      { id: 'room-301', number: '301', floor: 3, category: 'Suite', status: 'OCCUPIED', isActive: true, amenities: ['Climatisation', 'Baignoire', 'Wi-Fi Fibre'], type: { id: 'type-ste', name: 'Suite', pricePerNight: 95000 } },
      { id: 'room-302', number: '302', floor: 3, category: 'Suite', status: 'FREE', isActive: true, amenities: ['Climatisation', 'Baignoire', 'Wi-Fi Fibre'], type: { id: 'type-ste', name: 'Suite', pricePerNight: 95000 } },
    ];
  }

  async function installRoomMocks(page: import('@playwright/test').Page) {
    const mockRooms = buildInitialMockRooms();

    await page.context().route(/\/api\/rooms(\/.*)?(\?.*)?$/, async (route) => {
      const url = route.request().url();
      const method = route.request().method();

      if (url.includes('/api/rooms/available')) {
        const items = mockRooms
          .filter((r) => r.isActive && r.status !== 'MAINTENANCE')
          .map((r) => ({
            id: r.id,
            number: r.number,
            category: r.category,
            tariffCategoryId: null,
            tariffCategoryCode: null,
            isUnclassified: false,
            floor: r.floor,
            adultsCapacity: 2,
            childrenCapacity: 0,
            capacity: 2,
            pricePerNight: r.type.pricePerNight,
            breakfastIncluded: true,
          }));
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            checkIn: '2026-12-10',
            checkOut: '2026-12-11',
            nights: 1,
            total: items.length,
            rates: { vatRatePercent: 10, tourismTaxPerNightPerPerson: 1000, tourismTaxIncludesChildren: false },
            items,
          }),
        });
        return;
      }

      if (url.includes('/interventions') || url.includes('/alerts') || url.includes('/stream')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
        return;
      }

      if (method === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(mockRooms),
        });
        return;
      }

      if (method === 'POST' && url.endsWith('/api/rooms')) {
        const created = {
          id: 'room-401',
          number: '401',
          floor: 4,
          category: 'Confort',
          status: 'FREE',
          isActive: true,
          amenities: ['Climatisation', 'Wi-Fi Fibre'],
          type: { id: 'type-dlx', name: 'Confort', pricePerNight: 110000 },
        };
        mockRooms.push(created);
        await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(created) });
        return;
      }

      if (method === 'PATCH' && url.endsWith('/deactivate')) {
        const targetId = url.split('/').slice(-2)[0];
        const room = mockRooms.find((r) => r.id === targetId);
        if (room) room.isActive = false;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(room ?? { success: true }) });
        return;
      }

      if (method === 'PATCH') {
        const targetId = url.split('/').pop() ?? '';
        const room = mockRooms.find((r) => r.id === targetId);
        const body = route.request().postDataJSON?.() as {
          category?: string;
          floor?: number;
          description?: string;
          isActive?: boolean;
        } | null;
        if (room && body) {
          if (body.category) {
            room.category = body.category;
            room.type = { ...room.type, name: body.category };
          }
          if (body.floor !== undefined) room.floor = body.floor;
          if (body.isActive !== undefined) room.isActive = body.isActive;
        }
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(room ?? { success: true }) });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true }),
      });
    });

    await page.context().route(/\/api\/reservations(\?.*)?$/, async (route) => {
      if (route.request().method() === 'GET') {
        const today = new Date().toISOString().slice(0, 10);
        const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            {
              id: 'res-301-conflict',
              guestName: 'Mamadou Diop',
              roomNumber: '301',
              checkInDate: today,
              checkOutDate: tomorrow,
              status: 'EN_SEJOUR',
              statusLabel: 'En séjour',
            },
          ]),
        });
        return;
      }
      await route.continue();
    });
  }

  test('Aucun débordement horizontal à 360, 768, 1024 et 1440 px + captures en-tête', async ({ page }) => {
    await loginViaUi(page, dirUser.email, dirUser.password);
    await installRoomMocks(page);

    const viewports = [
      { width: 360, height: 740, name: '360px_mobile' },
      { width: 768, height: 1024, name: '768px_tablet' },
      { width: 1024, height: 768, name: '1024px_laptop' },
      { width: 1440, height: 900, name: '1440px_desktop' },
    ];

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/chambres', { waitUntil: 'domcontentloaded' });
      await page.locator('[data-testid="rooms-header"]').waitFor({ state: 'visible' });

      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        bodyScrollWidth: document.body.scrollWidth,
        bodyClientWidth: document.body.clientWidth,
      }));
      expect(metrics.scrollWidth, `Débordement html à ${vp.width}px`).toBeLessThanOrEqual(metrics.clientWidth);
      expect(metrics.bodyScrollWidth, `Débordement body à ${vp.width}px`).toBeLessThanOrEqual(metrics.bodyClientWidth);

      const header = page.locator('[data-testid="rooms-header"]');
      await expect(header).toBeVisible();
      await header.screenshot({ path: path.join(screenshotsDir, `header_${vp.name}.png`) });
    }
  });

  test('Parcours complet : Ajout, unicité, modification, conflits de désactivation et RBAC Réception', async ({ page }) => {
    let nativeDialogTriggered = false;
    page.on('dialog', async (dialog) => {
      nativeDialogTriggered = true;
      await dialog.dismiss();
    });

    await loginViaUi(page, dirUser.email, dirUser.password);
    await installRoomMocks(page);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/chambres', { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="rooms-page-title"]').waitFor({ state: 'visible' });

    await expect(page.locator('[data-testid="rooms-page-title"]')).toContainText('Chambres');
    await expect(page.locator('[data-testid="rooms-page-subtitle"]')).toContainText('12 chambres · Grand Standing, Thiès');
    await expect(page.locator('[data-testid="btn-add-room"]')).toBeVisible();
    await expect(page.locator('[data-testid="network-online-indicator"]')).toBeVisible();

    // 1. Ajoute une chambre (401, 4e étage, Confort, 110 000 FCFA)
    await page.locator('[data-testid="btn-add-room"]').click();
    await expect(page.locator('[data-testid="room-drawer"]')).toBeVisible();
    await expect(page.locator('[data-testid="drawer-title"]')).toContainText('Ajouter une chambre');

    await page.locator('[data-testid="input-room-number"]').fill('401');
    await page.locator('[data-testid="input-room-floor"]').fill('4');
    await page.locator('[data-testid="select-room-category"]').selectOption('Confort');
    await page.locator('[data-testid="input-room-description"]').fill('Chambre grand confort avec balcon sur patio.');

    await expect(page.locator('[data-testid="btn-save-room"]')).toBeEnabled();
    await page.locator('[data-testid="btn-save-room"]').click();

    // 2. Vérifie qu'elle apparaît dans la grille et que le titre affiche « 13 chambres »
    await expect(page.locator('[data-testid="room-drawer"]')).not.toBeVisible();
    await expect(page.locator('[data-testid="rooms-page-subtitle"]')).toContainText('13 chambres · Grand Standing, Thiès');

    const card401 = page.locator('.room-card[data-room-number="401"]');
    await expect(card401).toBeVisible();
    await expect(card401).toContainText('Confort');
    await expect(card401).toContainText('Étage 4');

    // Vérifier que la chambre 401 est disponible dans Nouvelle réservation
    await page.locator('[data-testid="header-new-reservation-btn"]').click();
    await expect(page.locator('[data-testid="reservation-modal-dialog"]')).toBeVisible();
    await expect(page.locator('[data-testid="available-rooms-list"]')).toBeVisible({ timeout: 10000 });
    await page.locator('[data-testid="category-filter-Confort"]').click();
    await expect(page.locator('[data-testid="available-rooms-list"]')).toBeVisible();
    const room401Option = page.locator('[data-testid="room-option-401"]');
    const showMoreRooms = page.locator('[data-testid="show-more-rooms"]');
    await expect(room401Option.or(showMoreRooms).first()).toBeVisible({ timeout: 10000 });
    if (!(await room401Option.isVisible()) && (await showMoreRooms.isVisible())) {
      await showMoreRooms.click({ timeout: 3000 }).catch(() => {});
    }
    await expect(room401Option).toBeVisible({ timeout: 10000 });
    await page.locator('[data-testid="reservation-modal-close"]').click();
    await expect(page.locator('[data-testid="reservation-modal-dialog"]')).toHaveCount(0);

    // 3. Tente d'ajouter une chambre avec le même numéro : vérifie le message d'erreur
    await page.locator('[data-testid="btn-add-room"]').click();
    await page.locator('[data-testid="input-room-number"]').fill('401');
    await expect(page.locator('[data-testid="error-room-number"]')).toBeVisible();
    await expect(page.locator('[data-testid="error-room-number"]')).toContainText('existe déjà');
    await expect(page.locator('[data-testid="btn-save-room"]')).toBeDisabled();
    await page.locator('[data-testid="btn-cancel-room"]').click();

    // 4. Modifie sa catégorie en Appartement et son étage
    const menuBtn401 = page.locator('[data-testid="room-menu-btn-401"]');
    await menuBtn401.click();
    await page.locator('[data-testid="menu-action-edit"]').click();

    await expect(page.locator('[data-testid="room-drawer"]')).toBeVisible();
    await expect(page.locator('[data-testid="drawer-title"]')).toContainText('Modifier la chambre 401');
    await expect(page.locator('[data-testid="select-room-category"]')).toHaveValue('Confort');

    await page.locator('[data-testid="select-room-category"]').selectOption('Appartement');
    await page.locator('[data-testid="btn-save-room"]').click();
    await expect(card401).toContainText('Appartement');

    // 5. Tente de désactiver une chambre occupée (301) via modale intégrée (sans confirm() natif)
    const menuBtn301 = page.locator('[data-testid="room-menu-btn-301"]');
    await menuBtn301.click();
    await page.locator('[data-testid="menu-action-deactivate"]').click();
    await expect(page.locator('[data-testid="modal-deactivate-room"]')).toBeVisible();
    await page.locator('[data-testid="btn-confirm-deactivate-room"]').click();

    await expect(page.locator('[data-testid="room-alert-error"]')).toBeVisible();
    await expect(page.locator('[data-testid="room-alert-error"]')).toContainText('Impossible de désactiver la chambre 301');

    // 6. Désactive la chambre 401 : vérifie qu'elle disparaît de Toutes et apparaît dans Inactives
    await menuBtn401.click();
    await page.locator('[data-testid="menu-action-deactivate"]').click();
    await expect(page.locator('[data-testid="modal-deactivate-room"]')).toBeVisible();
    await page.locator('[data-testid="btn-confirm-deactivate-room"]').click();

    await expect(page.locator('.room-card[data-room-number="401"]')).not.toBeVisible();
    const inactiveFilterPill = page.locator('[data-testid="filter-pill-inactive"]');
    await expect(inactiveFilterPill).toBeVisible();
    await expect(inactiveFilterPill).toContainText('Inactives');
    await expect(inactiveFilterPill).toContainText('(1)');

    await inactiveFilterPill.click();
    await expect(page.locator('.room-card[data-room-number="401"]')).toBeVisible();
    await expect(page.locator('.room-card[data-room-number="401"]')).toContainText('Inactive');
    expect(nativeDialogTriggered).toBe(false);

    // 7. Connexion avec un profil « Réception » : vérifier que + Ajouter et Modifier/Désactiver sont absents
    await loginViaUi(page, recUser.email, recUser.password);
    await page.goto('/chambres', { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="rooms-page-title"]').waitFor({ state: 'visible' });

    await expect(page.locator('[data-testid="btn-add-room"]')).not.toBeVisible();
    const menuBtn101 = page.locator('[data-testid="room-menu-btn-101"]');
    await menuBtn101.click();
    await expect(page.locator('[data-testid="menu-action-details"]')).toBeVisible();
    await expect(page.locator('[data-testid="menu-action-edit"]')).not.toBeVisible();
    await expect(page.locator('[data-testid="menu-action-deactivate"]')).not.toBeVisible();
  });
});

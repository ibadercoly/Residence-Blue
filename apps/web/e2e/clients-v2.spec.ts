import { expect, test } from '@playwright/test';
import * as path from 'path';
import { createE2eUser, deleteE2eUsers, getApiAuthHeaders, loginViaUi } from './auth-e2e.helper';

const CAPTURES_DIR = path.resolve(
  __dirname,
  '../../../docs/design/captures/clients',
);

test.describe('Clients V2 Fluide (E2E & Responsive)', () => {
  let dirUser = { email: '', password: '' };

  test.beforeAll(() => {
    dirUser = createE2eUser('DIRECTION');
  });

  test.afterAll(() => {
    if (dirUser.email) deleteE2eUsers([dirUser.email]);
  });

  test.beforeEach(async ({ page }) => {
    page.on('pageerror', (err) => console.error('PAGEERROR:', err.message));
    await loginViaUi(page, dirUser.email, dirUser.password);
  });

  test('aucun débordement horizontal à 360, 768, 1024 et 1440 px', async ({ page }) => {
    for (const width of [360, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 860 });
      await page.goto('/clients', { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('clients-v2-root')).toBeVisible();

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
    }
  });

  test('parcours complet : création rapide, doublon, recherche, clavier, édition en place + reload, rollback API, lien direct, suppression et captures', async ({
    page,
  }) => {
    const suffix = Date.now().toString().slice(-4);
    const fullName = `Mariama Sow ${suffix}`;
    const phone = `+221 77 612 ${suffix.slice(0, 2)} ${suffix.slice(2, 4)}`;
    const updatedCity = `Grand Standing, Thiès ${suffix}`;

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/clients', { waitUntil: 'domcontentloaded' });

    // Capture écran d'accueil (aucun client sélectionné)
    await expect(page.getByTestId('welcome-panel')).toBeVisible();
    await page.screenshot({ path: path.join(CAPTURES_DIR, 'accueil.png') });

    // 1. Création rapide (colonne droite, sans modale, 2 champs)
    await page.getByTestId('new-client-btn').click();
    await expect(page.getByTestId('quick-create-panel')).toBeVisible();
    await page.screenshot({ path: path.join(CAPTURES_DIR, 'fiche-vide.png') });

    await page.getByTestId('quick-fullname-input').fill(fullName);
    await page.getByTestId('quick-phone-input').fill(phone);
    await page.getByTestId('quick-phone-input').press('Enter');

    await expect(page.getByTestId('client-detail-panel')).toBeVisible();
    await expect(page.getByTestId('inline-display-fullName')).toContainText(fullName);

    // Récupérer l'ID depuis l'URL (/clients/:id)
    await page.waitForURL(/\/clients\/[0-9a-f-]+/i);
    const createdUrl = page.url();
    const createdId = createdUrl.split('/clients/')[1];

    // Capture de la fiche et de la liste chargée
    await page.screenshot({ path: path.join(CAPTURES_DIR, 'fiche.png') });
    await page.screenshot({ path: path.join(CAPTURES_DIR, 'liste-chargee.png') });

    // 2. Modification en place d'un champ (adresse) + rechargement page
    await page.getByTestId('inline-display-address').click();
    await page.getByTestId('inline-input-address').fill(updatedCity);
    const patchPromise = page.waitForResponse(
      (res) => res.url().includes(`/api/guests/${createdId}`) && res.request().method() === 'PATCH',
    );
    await page.getByTestId('inline-input-address').press('Enter');
    const patchRes = await patchPromise;
    expect(patchRes.ok()).toBe(true);
    await expect(page.getByTestId('inline-display-address')).toContainText(updatedCity);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('inline-display-address')).toContainText(updatedCity);

    // 3. Rollback sur échec de l'API
    await page.context().route(`**/api/guests/${createdId}`, async (route) => {
      if (route.request().method() === 'PATCH') {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Erreur simulée du serveur' }),
        });
      } else {
        await route.continue();
      }
    });

    await page.getByTestId('inline-display-nationality').click();
    await page.getByTestId('inline-input-nationality').fill('Ivoirienne');
    await page.getByTestId('inline-input-nationality').press('Enter');
    await expect(page.getByTestId('inline-error-banner')).toBeVisible();
    await expect(page.getByTestId('inline-display-nationality')).toContainText('Sénégalaise');
    await page.context().unroute(`**/api/guests/${createdId}`);

    // 4. Détection de doublon pendant la frappe
    await page.getByTestId('new-client-btn').click();
    await page.getByTestId('quick-fullname-input').fill(`Doublon ${suffix}`);
    await page.getByTestId('quick-phone-input').fill(phone);
    await expect(page.getByTestId('quick-duplicate-banner')).toBeVisible();
    await page.getByTestId('open-duplicate-btn').click();
    await expect(page.getByTestId('inline-display-fullName')).toContainText(fullName);

    // 5. Recherche instantanée + navigation clavier
    await page.getByTestId('directory-search').fill(suffix);
    await expect(page.getByTestId(`guest-row-${createdId}`)).toBeVisible();
    await page.getByTestId('directory-list').focus();
    await page.keyboard.press('ArrowDown');

    // 6. Lien direct vers une fiche
    await page.goto(`/clients/${createdId}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('inline-display-fullName')).toContainText(fullName);

    // 7. Suppression (DIRECTION + saisie du nom de famille)
    await page.getByTestId('detail-menu-btn').click();
    await page.getByTestId('menu-delete-guest').click();
    await expect(page.getByTestId('delete-confirm-box')).toBeVisible();
    await page.getByTestId('delete-confirm-input').fill(`Sow ${suffix}`);
    await page.getByTestId('delete-confirm-btn').click();
    await expect(page.getByTestId(`guest-row-${createdId}`)).toHaveCount(0);
  });

  test('parcours mobile (< 900 px) : liste -> fiche -> retour conserve la recherche', async ({
    page,
  }) => {
    const suffix = Date.now().toString().slice(-4);
    const fullName = `Ibrahima Fall ${suffix}`;
    const phone = `+221 76 701 ${suffix.slice(0, 2)} ${suffix.slice(2, 4)}`;

    const headers = await getApiAuthHeaders(page.request, dirUser.email, dirUser.password);
    // Créer via API pour un test mobile rapide et déterministe
    const createRes = await page.request.post('/api/guests', {
      headers,
      data: { fullName, phone },
    });
    expect(createRes.ok()).toBe(true);
    const created = await createRes.json();

    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/clients', { waitUntil: 'domcontentloaded' });

    await expect(page.getByTestId('directory-pane')).toBeVisible();
    await page.getByTestId('directory-search').fill(suffix);
    await expect(page.getByTestId(`guest-row-${created.id}`)).toBeVisible();

    await page.getByTestId(`guest-row-${created.id}`).click();
    await expect(page.getByTestId('detail-pane')).toBeVisible();
    await expect(page.getByTestId('mobile-back-btn')).toBeVisible();

    await page.getByTestId('mobile-back-btn').click();
    await expect(page.getByTestId('directory-pane')).toBeVisible();
    await expect(page.getByTestId('directory-search')).toHaveValue(suffix);

    // Nettoyage (suppression réservée DIRECTION, ignorer si 403 en session Réception)
    await page.request.delete(`/api/guests/${created.id}`, { headers }).catch(() => {});
  });

  test('mobile (360px) : boutons Nouveau client (>= 56px) et Modifier (>= 44x44px) visibles en clair et nuit sans scroll horizontal', async ({
    page,
  }) => {
    const suffix = Date.now().toString().slice(-4);
    const fullName = `Awa Diouf ${suffix}`;
    const phone = `+221 77 812 ${suffix.slice(0, 2)} ${suffix.slice(2, 4)}`;

    const headers = await getApiAuthHeaders(page.request, dirUser.email, dirUser.password);
    const createRes = await page.request.post('/api/guests', {
      headers,
      data: { fullName, phone },
    });
    expect(createRes.ok()).toBe(true);
    const created = await createRes.json();

    try {
      await page.setViewportSize({ width: 360, height: 780 });
      await page.goto('/clients', { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('directory-pane')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);

      await page.getByTestId('directory-search').fill(suffix);
      await expect(page.getByTestId(`guest-row-${created.id}`)).toBeVisible();

      // 1. Bouton FAB "Nouveau client" visible au-dessus de la barre de navigation mobile (>= 56px)
      const fab = page.getByTestId('mobile-new-client-fab');
      await expect(fab).toBeVisible();

      // 2. Bouton "Modifier" (icône crayon >= 44x44px) visible sur la carte client
      const editBtn = page.getByTestId(`guest-edit-btn-${created.id}`);
      await expect(editBtn).toBeVisible();

      const lightMetrics = await page.evaluate((guestId) => {
        const fabEl = document.querySelector('[data-testid="mobile-new-client-fab"]') as HTMLElement;
        const navEl = document.querySelector('nav[aria-label="Navigation mobile"]') as HTMLElement | null;
        const editEl = document.querySelector(`[data-testid="guest-edit-btn-${guestId}"]`) as HTMLElement;
        const fabRect = fabEl.getBoundingClientRect();
        const editRect = editEl.getBoundingClientRect();
        const navRect = navEl ? navEl.getBoundingClientRect() : null;
        return {
          sw: document.documentElement.scrollWidth,
          cw: document.documentElement.clientWidth,
          fabHeight: Math.round(fabRect.height),
          fabBottom: Math.round(fabRect.bottom),
          navTop: navRect ? Math.round(navRect.top) : 9999,
          editW: Math.round(editRect.width),
          editH: Math.round(editRect.height),
          fabColor: getComputedStyle(fabEl).color,
          fabBg: getComputedStyle(fabEl).backgroundColor,
          editColor: getComputedStyle(editEl).color,
          editBg: getComputedStyle(editEl).backgroundColor,
        };
      }, created.id);

      expect(lightMetrics.sw).toBeLessThanOrEqual(lightMetrics.cw);
      expect(lightMetrics.fabHeight).toBeGreaterThanOrEqual(56);
      expect(lightMetrics.fabBottom).toBeLessThanOrEqual(lightMetrics.navTop);
      expect(lightMetrics.editW).toBeGreaterThanOrEqual(44);
      expect(lightMetrics.editH).toBeGreaterThanOrEqual(44);
      expect(lightMetrics.fabColor).not.toBe(lightMetrics.fabBg);
      expect(lightMetrics.editColor).not.toBe(lightMetrics.editBg);

      // 3. Bascule en mode nuit via le menu profil mobile et vérification visibilité + 0 overflow
      await page.getByTestId('user-profile-dropdown-mobile-btn').click();
      await page.getByTestId('theme-toggle-mobile').click();
      await expect(page.locator('html')).toHaveClass(/\bdark\b/);

      const darkMetrics = await page.evaluate((guestId) => {
        const fabEl = document.querySelector('[data-testid="mobile-new-client-fab"]') as HTMLElement;
        const editEl = document.querySelector(`[data-testid="guest-edit-btn-${guestId}"]`) as HTMLElement;
        return {
          sw: document.documentElement.scrollWidth,
          cw: document.documentElement.clientWidth,
          fabColor: getComputedStyle(fabEl).color,
          fabBg: getComputedStyle(fabEl).backgroundColor,
          editColor: getComputedStyle(editEl).color,
          editBg: getComputedStyle(editEl).backgroundColor,
        };
      }, created.id);
      expect(darkMetrics.sw).toBeLessThanOrEqual(darkMetrics.cw);
      expect(darkMetrics.fabColor).not.toBe(darkMetrics.fabBg);
      expect(darkMetrics.editColor).not.toBe(darkMetrics.editBg);

      // 4. Clic sur le FAB "Nouveau client" -> ouvre le panneau de création rapide, puis retour
      await fab.click();
      await expect(page.getByTestId('quick-create-panel')).toBeVisible();
      await page.getByTestId('mobile-back-btn').click();
      await expect(page.getByTestId('directory-pane')).toBeVisible();

      // 5. Clic sur "Modifier" de la carte client -> ouvre la fiche client avec les données du client
      await editBtn.click();
      await expect(page.getByTestId('client-detail-panel')).toBeVisible();
      await expect(page.getByTestId('inline-display-fullName')).toContainText(fullName);
      await expect(page.getByTestId('inline-display-phone')).toContainText(phone);
    } finally {
      await page.request.delete(`/api/guests/${created.id}`, { headers }).catch(() => {});
    }
  });
});

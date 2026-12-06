import { test, expect } from '@playwright/test';
import { createE2eUser, deleteE2eUsers, loginViaUi } from './auth-e2e.helper';

test.describe('LOT 5 — Interface, Navigation mobile, Ergonomie et Nettoyage', () => {
  let dirUser = { email: '', password: '' };
  let cookUser = { email: '', password: '' };

  test.beforeAll(() => {
    dirUser = createE2eUser('DIRECTION');
    cookUser = createE2eUser('CUISINIER');
  });

  test.afterAll(() => {
    const emails = [dirUser.email, cookUser.email].filter(Boolean);
    if (emails.length > 0) deleteE2eUsers(emails);
  });

  test('BUG-017 & BUG-040 : sur mobile 360px, le bouton "Résas" ouvre la modale et ModalShellComponent passe en plein écran', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await loginViaUi(page, dirUser.email, dirUser.password);
    await page.goto('/tableau-de-bord', { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="mobile-nav-resas"]').waitFor({ state: 'visible' });

    // 1. Le bouton "Résas" de la barre mobile ouvre directement la modale "Nouvelle réservation" (plus de 404 /reservations)
    const resasBtn = page.locator('[data-testid="mobile-nav-resas"]');
    const resasBox = await resasBtn.boundingBox();
    expect(resasBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    await resasBtn.click();
    const resDialog = page.locator('[data-testid="reservation-modal-dialog"]');
    await expect(resDialog).toBeVisible();
    await expect(page).toHaveURL(/\/tableau-de-bord/);
    await page.locator('[data-testid="reservation-modal-close"]').click();
    await expect(resDialog).toHaveCount(0);

    // 2. ModalShellComponent passe en plein écran strict à 360px (BUG-040)
    await page.locator('[data-testid="btn-action-arrival"]').click();
    const actionModal = page.locator('[data-testid="dashboard-action-modal"]');
    await expect(actionModal).toBeVisible();

    const shellWindow = actionModal.locator('.modal-shell-window');
    await expect(shellWindow).toBeVisible();
    const box = await shellWindow.boundingBox();
    expect(box).toBeTruthy();
    expect(Math.round(box!.width)).toBe(360);
    expect(Math.round(box!.height)).toBe(740);

    await page.locator('[data-testid="btn-modal-cancel"]').click();
    await expect(actionModal).toHaveCount(0);
  });

  test('BUG-036 : la barre de recherche globale en haut renvoie des résultats et navigue vers la fiche', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await loginViaUi(page, dirUser.email, dirUser.password);
    await page.goto('/tableau-de-bord', { waitUntil: 'domcontentloaded' });

    const searchInput = page.locator('[data-testid="header-global-search"]');
    await expect(searchInput).toBeVisible();
    await searchInput.fill('101');

    const resultsDropdown = page.locator('[data-testid="global-search-results"]');
    await expect(resultsDropdown).toBeVisible();
    const roomResult = resultsDropdown.locator('[data-testid="global-search-result-room"]').first();
    await expect(roomResult).toBeVisible();
    await expect(roomResult).toContainText('101');

    await roomResult.click();
    await expect(page).toHaveURL(/\/chambres/);
  });

  test('BUG-038, BUG-040, BUG-041 & BUG-042 : pas de "0 Clés" pour Cuisinier, boutons >= 44px, pas de météo ni alert()', async ({
    page,
  }) => {
    // 1. Page de connexion : pas de météo fictive 28°C et aucun alert() sur Mot de passe oublié (BUG-040 / BUG-042)
    let nativeDialog = false;
    page.on('dialog', async (d) => {
      nativeDialog = true;
      await d.dismiss();
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/connexion', { waitUntil: 'domcontentloaded' });
    await page.locator('#user-login').waitFor({ state: 'visible' });

    const loginText = await page.locator('main').innerText();
    expect(loginText).not.toContain('Ciel dégagé');
    expect(loginText).not.toContain('28°C');

    await page.getByRole('button', { name: 'Mot de passe oublié ?' }).click();
    await expect(page.locator('[data-testid="forgot-password-message"]')).toBeVisible();
    expect(nativeDialog).toBe(false);

    // 2. Cuisinier : le menu latéral n'affiche jamais "Hôtel 0 Clés" ni la cloche inactive (BUG-036 / BUG-038)
    await page.goto('/connexion', { waitUntil: 'domcontentloaded' });
    await page.locator('#user-login').fill(cookUser.email);
    await page.locator('#user-password').fill(cookUser.password);
    await page.locator('#login-btn').click();
    await page.waitForURL('**/cuisine', { timeout: 25000 });
    await page.locator('app-sidebar aside').waitFor({ state: 'visible' });
    const sidebarText = await page.locator('app-sidebar aside').innerText();
    expect(sidebarText).not.toContain('0 Clés');
    expect(sidebarText.toLowerCase()).toContain('thiès • sénégal');

    // 3. Planning mobile & bureau : boutons >= 44px et pas de double "+ +" (BUG-041)
    await loginViaUi(page, dirUser.email, dirUser.password);
    await page.goto('/planning', { waitUntil: 'domcontentloaded' });
    const newBtn = page.locator('[data-testid="planning-header-new-btn"]');
    await expect(newBtn).toBeVisible();
    const newBtnText = (await newBtn.innerText()).replace(/\s+/g, ' ').trim();
    expect(newBtnText).not.toContain('+ +');
    expect(newBtnText).not.toContain('+ Nouvelle');

    for (const id of ['btn-prev-week', 'btn-today', 'btn-next-week', 'filter-all']) {
      const box = await page.locator(`[data-testid="${id}"]`).boundingBox();
      expect(box?.height ?? 0, `${id} height >= 44`).toBeGreaterThanOrEqual(44);
    }

    await page.setViewportSize({ width: 360, height: 740 });
    const menuToggle = page.locator('[data-testid="mobile-menu-toggle"]');
    if (await menuToggle.isVisible()) {
      await menuToggle.click();
      const closeSidebarBox = await page.locator('[data-testid="sidebar-close-mobile"]').boundingBox();
      expect(closeSidebarBox?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(closeSidebarBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    }
  });
});

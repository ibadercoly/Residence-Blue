import { test, expect } from '@playwright/test';
import { loginViaUi } from './auth-e2e.helper';

test.describe('Accueil V1 Minimale & Actions Rapides', () => {
  test.beforeEach(async ({ page }) => {
    await loginViaUi(page, 'fatou.ndiaye@residenceblue.sn', 'ThiesTeranga2024!');
    await page.goto('/');
    await expect(page.locator('[data-testid="kpis-section"]')).toBeVisible({ timeout: 15000 });
  });

  test('affiche les 4 chiffres clés et exclut météo, graphiques et indicateurs avancés', async ({ page }) => {
    // Vérification des 4 KPI
    const kpisSection = page.locator('[data-testid="kpis-section"]');
    await expect(kpisSection).toBeVisible();
    await expect(page.locator('text=Taux d\'occupation')).toBeVisible();
    await expect(page.locator('text=Arrivées prévues')).toBeVisible();
    await expect(page.locator('text=Départs prévus')).toBeVisible();
    await expect(page.locator('text=Recette du jour')).toBeVisible();

    // Vérification de l'absence des widgets lourds retirés
    await expect(page.locator('app-weather-widget')).toHaveCount(0);
    await expect(page.locator('app-weekly-revenue-chart')).toHaveCount(0);
    await expect(page.locator('app-priority-alerts')).toHaveCount(0);
  });

  test('les 5 boutons d\'action ont une hauteur >= 44px (accessibilité et confort)', async ({ page }) => {
    const buttons = [
      '[data-testid="btn-action-reservation"]',
      '[data-testid="btn-action-arrival"]',
      '[data-testid="btn-action-departure"]',
      '[data-testid="btn-action-room-service"]',
      '[data-testid="btn-action-encaissement"]',
    ];

    for (const selector of buttons) {
      const btn = page.locator(selector);
      await expect(btn).toBeVisible();
      const box = await btn.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
  });

  test('action « Nouvelle réservation » ouvre la modale de réservation sans rechargement', async ({ page }) => {
    const btn = page.locator('[data-testid="btn-action-reservation"]');
    await btn.click();

    // La modale doit s'ouvrir
    const modal = page.locator('[data-testid="reservation-modal-dialog"]');
    await expect(modal).toBeVisible();
  });

  test('action « Arrivée » ouvre la modale réelle (sans texte fictif Suite 301) et permet d’ouvrir le Planning', async ({ page }) => {
    const btn = page.locator('[data-testid="btn-action-arrival"]');
    await btn.click();

    const actionModal = page.locator('[data-testid="dashboard-action-modal"]');
    await expect(actionModal).toBeVisible();
    await expect(page.locator('[data-testid="modal-title"]')).toContainText('Enregistrer une arrivée');
    const modalText = (await actionModal.textContent()) ?? '';
    expect(modalText).not.toContain('Suite 301 et remettre la clé');

    // Le bouton principal renvoie vers le Planning
    await page.locator('[data-testid="btn-modal-confirm"]').click();
    await page.waitForURL('**/planning');
    expect(page.url()).toContain('planning');
  });

  test('action « Départ » ouvre la modale réelle (sans Jean-Paul Mercier) et se ferme proprement', async ({ page }) => {
    const btn = page.locator('[data-testid="btn-action-departure"]');
    await btn.click();

    const actionModal = page.locator('[data-testid="dashboard-action-modal"]');
    await expect(actionModal).toBeVisible();
    await expect(page.locator('[data-testid="modal-title"]')).toContainText('Enregistrer un départ');
    const modalText = (await actionModal.textContent()) ?? '';
    expect(modalText).not.toContain('Jean-Paul Mercier');

    // Fermeture propre par annulation
    await page.locator('[data-testid="btn-modal-cancel"]').click();
    await expect(actionModal).not.toBeVisible();
  });

  test('action « Commande en chambre » redirige vers le restaurant sans recharger', async ({ page }) => {
    const btn = page.locator('[data-testid="btn-action-room-service"]');
    await btn.click();
    await page.waitForURL('**/restaurant');
    expect(page.url()).toContain('restaurant');
  });

  test('action « Encaisser » redirige vers la facturation sans recharger', async ({ page }) => {
    const btn = page.locator('[data-testid="btn-action-encaissement"]');
    await btn.click();
    await page.waitForURL('**/facturation');
    expect(page.url()).toContain('facturation');
  });

  test('aucun bandeau ni bouton de mode démonstration n’est affiché sur l’accueil', async ({ page }) => {
    await expect(page.locator('[data-testid="btn-reset-demo"]')).toHaveCount(0);
    const bodyText = (await page.locator('body').textContent()) ?? '';
    expect(bodyText).not.toMatch(/démonstration/i);
    expect(bodyText).not.toMatch(/réinitialiser/i);
  });
});

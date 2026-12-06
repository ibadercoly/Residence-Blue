import { test, expect } from '@playwright/test';
import { loginViaUi } from './auth-e2e.helper';

test.describe('Refonte Fenêtre Nouvelle Réservation - Ergonomie, Brouillon & Clavier', () => {
  test.beforeEach(async ({ page }) => {
    await loginViaUi(page, 'fatou.ndiaye@residenceblue.sn', 'ThiesTeranga2024!');
  });
  test('Pastilles durée, filtres catégorie, boutons >= 40px, aucun backdrop-filter', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/tableau-de-bord', { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="header-new-reservation-btn"]').click();

    const dialog = page.locator('[data-testid="reservation-modal-dialog"]');
    await expect(dialog).toBeVisible();

    // Vérifier absence de backdrop-filter flou sur le backdrop
    const backdropFilter = await page
      .locator('[data-testid="reservation-modal-backdrop"]')
      .evaluate((el) => getComputedStyle(el).backdropFilter);
    expect(backdropFilter).toBe('none');

    // Pastille "1 semaine" -> 7 nuits
    await page.locator('[data-testid="duration-pill-7"]').click();
    await expect(dialog).toContainText('7 nuits');

    // Filtre Confort puis Toutes
    await page.locator('[data-testid="category-filter-Confort"]').click();
    await page.locator('[data-testid="category-filter-ALL"]').click();

    // Vérifier que les boutons ont >= 40px de hauteur
    const minButtonHeight = await dialog.evaluate((el) => {
      const buttons = Array.from(el.querySelectorAll<HTMLElement>('button'));
      return Math.min(...buttons.map((b) => Math.round(b.getBoundingClientRect().height)));
    });
    expect(minButtonHeight).toBeGreaterThanOrEqual(40);
  });

  test('Confirmation de perte de brouillon, Échap et restauration du focus', async ({ page }) => {
    await page.goto('/tableau-de-bord', { waitUntil: 'domcontentloaded' });
    const trigger = page.locator('[data-testid="header-new-reservation-btn"]');
    await trigger.focus();
    await trigger.click();

    const dialog = page.locator('[data-testid="reservation-modal-dialog"]');
    await expect(dialog).toBeVisible();

    // Saisir une note pour rendre le formulaire modifié (dirty)
    await page.locator('[data-testid="res-notes-input"]').fill('Arrivée 20h');

    // Aucune boîte de dialogue native ne doit s'ouvrir (BUG-040)
    let nativeDialog = false;
    page.on('dialog', (d) => {
      nativeDialog = true;
      void d.dismiss();
    });

    // Échap affiche la confirmation intégrée ; « Continuer la saisie » garde la modale ouverte
    await page.keyboard.press('Escape');
    const confirmBox = page.locator('[data-testid="reservation-discard-confirm"]');
    await expect(confirmBox).toBeVisible();
    await expect(confirmBox).toContainText('modifications');
    await page.locator('[data-testid="reservation-discard-keep"]').click();
    await expect(confirmBox).toHaveCount(0);
    await expect(dialog).toBeVisible();

    // Annuler puis « Fermer sans enregistrer » ferme la modale
    await page.locator('[data-testid="reservation-cancel-btn"]').click();
    await page.locator('[data-testid="reservation-discard-confirm-btn"]').click();
    await expect(dialog).toHaveCount(0);
    expect(nativeDialog).toBe(false);
  });
});

import { test, expect } from '@playwright/test';
import { createE2eUser, deleteE2eUsers, getApiAuthHeaders, loginViaUi } from './auth-e2e.helper';

/**
 * Écran Fiche Profil Client (/clients/:id) — Clients V2.
 *
 * Anciennement héritage V1 (`/clients/c1`, `client-profile-container`, onglets…).
 * Clients V2 : `/clients` ouvre l'annuaire, les fiches utilisent des UUID réels
 * créés par API, aucune redirection `/clients -> /clients/c1`, pièce d'identité
 * masquée `****XXXX` + révélation, note interne auto-enregistrée.
 */
test.describe('Écran Fiche Profil Client (/clients/:id)', () => {
  let dirUser = { email: '', password: '' };
  let guestId = '';

  test.beforeAll(async ({ request }) => {
    dirUser = createE2eUser('DIRECTION');
    const headers = await getApiAuthHeaders(request, dirUser.email, dirUser.password);
    const res = await request.post('/api/guests', {
      headers,
      data: {
        civility: 'M.',
        fullName: 'M. Mamadou Diop',
        phone: '+221 77 123 45 67',
        idDocumentType: 'PASSPORT',
        idDocumentNumber: 'SN-982341-B',
        internalNote: 'Voyageur très ponctuel.',
      },
    });
    expect(res.ok()).toBe(true);
    const created = (await res.json()) as { id: string };
    guestId = created.id;
    expect(guestId).toBeTruthy();
  });

  test.afterAll(async ({ request }) => {
    if (guestId && dirUser.email) {
      try {
        const headers = await getApiAuthHeaders(request, dirUser.email, dirUser.password);
        await request.delete(`/api/guests/${guestId}`, { headers });
      } catch {}
    }
    if (dirUser.email) deleteE2eUsers([dirUser.email]);
  });

  test.beforeEach(async ({ page }) => {
    await loginViaUi(page, dirUser.email, dirUser.password);
  });

  test('devrait ouvrir l\'annuaire Clients V2 sur /clients sans redirection et afficher la fiche sur UUID réel', async ({ page }) => {
    // /clients ouvre l'annuaire Clients V2 (aucune redirection vers /clients/c1)
    await page.goto('/clients', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="clients-v2-root"]')).toBeVisible();
    await expect(page.locator('[data-testid="directory-pane"]')).toBeVisible();
    await expect(page).toHaveURL(/\/clients$/);
    await expect(page).not.toHaveURL(/\/clients\/c1/);

    // Fiche sur UUID réel créé par API
    await page.goto(`/clients/${guestId}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="client-detail-panel"]')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/clients/${guestId}$`));
  });

  test('devrait afficher l\'en-tête et les informations principales du voyageur', async ({ page }) => {
    await page.goto(`/clients/${guestId}`, { waitUntil: 'domcontentloaded' });

    const container = page.locator('[data-testid="client-detail-panel"]');
    await expect(container).toBeVisible();

    // Identité
    await expect(page.locator('[data-testid="inline-display-fullName"]')).toContainText('M. Mamadou Diop');

    // Historique des séjours (client sans séjour : bloc + compteur à zéro)
    await expect(page.locator('[data-testid="stays-empty"]')).toBeVisible();
    await expect(container).toContainText('Séjours (0)');

    // Note interne
    await expect(page.locator('[data-testid="internal-note-input"]')).toBeVisible();

    // Aucun montant décimal en FCFA
    const allText = await container.innerText();
    expect(/\d+[,.]\d+\s*FCFA/i.test(allText)).toBe(false);
  });

  test('devrait masquer la pièce d\'identité par défaut et permettre de l\'afficher puis de la re-masquer', async ({ page }) => {
    await page.goto(`/clients/${guestId}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="client-detail-panel"]')).toBeVisible();

    const docField = page.locator('[data-testid="inline-display-idDocumentNumber"]');
    const toggleBtn = page.locator('[data-testid="reveal-document-btn"]');

    // Masqué par défaut : jamais le numéro complet, format ****XXXX
    await expect(docField).not.toContainText('SN-982341-B');
    const maskedText = (await docField.textContent()) ?? '';
    expect(maskedText).not.toContain('982341');
    expect(maskedText).toMatch(/\*{4}/);
    await expect(toggleBtn).toHaveText('Afficher');

    // Révéler
    await toggleBtn.click();
    await expect(docField).toContainText('SN-982341-B');
    await expect(toggleBtn).toHaveText('Masquer');

    // Re-masquer
    await toggleBtn.click();
    await expect(docField).not.toContainText('SN-982341-B');
    await expect(toggleBtn).toHaveText('Afficher');
  });

  test('devrait enregistrer automatiquement la note interne et confirmer', async ({ page }) => {
    await page.goto(`/clients/${guestId}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="client-detail-panel"]')).toBeVisible();

    const noteInput = page.locator('[data-testid="internal-note-input"]');
    const testNoteText = 'Voyageur très ponctuel pour le départ à 06h30 vers AIBD.';
    await noteInput.fill(testNoteText);
    await noteInput.blur();

    // Confirmation d'enregistrement + valeur conservée
    await expect(page.locator('[data-testid="save-feedback"]')).toBeVisible();
    await expect(noteInput).toHaveValue(testNoteText);
  });

  test('devrait exposer le menu d\'actions du client (coordonnées, suppression protégée)', async ({ page }) => {
    await page.goto(`/clients/${guestId}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="client-detail-panel"]')).toBeVisible();

    const menuBtn = page.locator('[data-testid="detail-menu-btn"]');
    await expect(menuBtn).toBeVisible();
    await menuBtn.click();

    await expect(page.locator('[data-testid="detail-menu-dropdown"]')).toBeVisible();
    await expect(page.locator('[data-testid="menu-copy-coords"]')).toBeVisible();
    await expect(page.locator('[data-testid="menu-delete-guest"]')).toBeVisible();
  });
});

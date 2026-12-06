import { test, expect } from '@playwright/test';
import { createE2eUser, deleteE2eUsers, getApiAuthHeaders, loginViaUi } from './auth-e2e.helper';

test.describe('Porte de Sécurité : Fiche Profil Client (/clients/:id)', () => {
  let dirUser = { email: '', password: '' };
  let testGuestId = '';

  test.beforeAll(async ({ request }) => {
    dirUser = createE2eUser('DIRECTION');
    const headers = await getApiAuthHeaders(request, dirUser.email, dirUser.password);
    const suffix = Date.now().toString().slice(-6);
    const res = await request.post('/api/guests', {
      headers,
      data: {
        fullName: `Client Secu ${suffix}`,
        phone: `+221 77 500 ${suffix.slice(0, 2)} ${suffix.slice(2, 4)}`,
        idDocumentType: 'PASSPORT',
        idDocumentNumber: 'SN982341B',
        internalNote: 'Initial note',
      },
    });
    expect(res.ok()).toBe(true);
    const created = (await res.json()) as { id: string };
    testGuestId = created.id;
  });

  test.afterAll(async ({ request }) => {
    if (testGuestId && dirUser.email) {
      try {
        const headers = await getApiAuthHeaders(request, dirUser.email, dirUser.password);
        await request.delete(`/api/guests/${testGuestId}`, { headers });
      } catch {}
    }
    if (dirUser.email) deleteE2eUsers([dirUser.email]);
  });

  test.beforeEach(async ({ page }) => {
    await loginViaUi(page, dirUser.email, dirUser.password);
    await page.goto(`/clients/${testGuestId}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="client-detail-panel"]')).toBeVisible({ timeout: 20000 });
  });

  test('Sécurité PII : Le numéro de passeport est masqué par défaut', async ({ page }) => {
    const passportField = page.locator('[data-testid="inline-display-idDocumentNumber"]');
    await expect(passportField).toBeVisible();

    const text = (await passportField.textContent()) ?? '';
    expect(text).not.toContain('982341');
    expect(text).toMatch(/[*•]/);
  });

  test('Sécurité XSS : La saisie de consignes/notes neutralise les injections HTML/JS', async ({ page }) => {
    let dialogTriggered = false;
    page.on('dialog', (dialog) => {
      dialogTriggered = true;
      void dialog.dismiss();
    });

    const noteInput = page.locator('[data-testid="internal-note-input"]');
    await expect(noteInput).toBeVisible();

    const xssPayload =
      '<img src="invalid-image" onerror="window.__xss_detected=true">' +
      '<script>window.__xss_script=true</script><b>Note Test</b>';

    await noteInput.fill(xssPayload);
    await noteInput.blur();

    await expect(page.locator('[data-testid="save-feedback"]')).toBeVisible();
    await expect(noteInput).toHaveValue(xssPayload);

    const xssDetected = await page.evaluate(
      () => (window as unknown as { __xss_detected?: boolean; __xss_script?: boolean }).__xss_detected ||
        (window as unknown as { __xss_script?: boolean }).__xss_script,
    );
    expect(xssDetected).toBeFalsy();
    expect(dialogTriggered).toBe(false);
  });

  test('Sécurité Réseau & CDN : Aucune fuite de données vers des domaines externes', async ({ page }) => {
    const externalRequests: string[] = [];

    page.on('request', (request) => {
      const url = request.url();
      if (!url.startsWith('http://localhost') && !url.startsWith('http://127.0.0.1') && !url.startsWith('data:') && !url.startsWith('blob:')) {
        externalRequests.push(url);
      }
    });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="client-detail-panel"]')).toBeVisible();

    // Tous les assets (images, icônes, polices) doivent être servis en local
    expect(externalRequests).toEqual([]);
  });

  test('Sécurité Monétaire : Aucun montant décimal en FCFA dans l\'interface', async ({ page }) => {
    const allText = await page.locator('[data-testid="client-detail-panel"]').innerText();

    // Regex pour détecter un montant FCFA avec virgule ou décimale (ex: 125,50 FCFA ou 125.50 FCFA)
    const decimalFcfaRegex = /\d+[,.]\d+\s*FCFA/i;
    expect(decimalFcfaRegex.test(allText)).toBe(false);
  });
});

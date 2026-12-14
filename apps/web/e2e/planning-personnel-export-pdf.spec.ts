import { expect, test } from '@playwright/test';
import { addDaysToDateKey, getDakarDateKey, getWeekStartMondayKey } from '@residence-blue/shared';
import {
  createE2eUser,
  deleteE2eUsers,
  getApiAuthHeaders,
  loginViaUi,
} from './auth-e2e.helper';

/**
 * Export PDF « Heures du personnel » depuis /planning-personnel.
 * - La Direction voit le bouton et télécharge un PDF réel de la semaine affichée.
 * - La Réception, qui consulte le planning global, ne voit jamais l'export (données de paie).
 */
test.describe('Planning du personnel — export PDF des heures', () => {
  let dirUser = { email: '', password: '' };
  let receptionUser = { email: '', password: '' };
  let staffUser = { email: '', password: '' };
  let createdShiftId = '';
  let weekFrom = '';
  let weekTo = '';

  test.beforeAll(async ({ request }) => {
    dirUser = createE2eUser('DIRECTION');
    receptionUser = createE2eUser('RECEPTION');
    staffUser = createE2eUser('HOUSEKEEPING', { skipDefaultShift: true });

    weekFrom = getWeekStartMondayKey(getDakarDateKey());
    weekTo = addDaysToDateKey(weekFrom, 6);

    const dirHeaders = await getApiAuthHeaders(request, dirUser.email, dirUser.password);
    const staffHeaders = await getApiAuthHeaders(request, staffUser.email, staffUser.password);
    const meRes = await request.get('/api/auth/me', { headers: staffHeaders });
    expect(meRes.status()).toBe(200);
    const meBody = await meRes.json();
    const staffId = String(meBody.user?.id || meBody.id);

    const createRes = await request.post('/api/shifts', {
      headers: dirHeaders,
      data: {
        employeeId: staffId,
        date: addDaysToDateKey(weekFrom, 1),
        heureDebut: '08:00',
        heureFin: '16:00',
        notes: 'Service E2E export heures',
      },
    });
    expect(createRes.status()).toBe(201);
    createdShiftId = String((await createRes.json()).id);
  });

  test.afterAll(async ({ request }) => {
    if (createdShiftId) {
      const dirHeaders = await getApiAuthHeaders(request, dirUser.email, dirUser.password).catch(
        () => null,
      );
      if (dirHeaders) {
        await request.delete(`/api/shifts/${createdShiftId}`, { headers: dirHeaders });
      }
    }
    deleteE2eUsers(
      [dirUser.email, receptionUser.email, staffUser.email].filter((email) => Boolean(email)),
    );
  });

  test('la Direction télécharge un PDF nommé pour la semaine affichée', async ({ page }) => {
    test.setTimeout(120000);

    await page.setViewportSize({ width: 1440, height: 900 });
    await loginViaUi(page, dirUser.email, dirUser.password);
    await page.goto('/planning-personnel', { waitUntil: 'domcontentloaded' });

    await page.getByTestId('planning-personnel-page').waitFor({ state: 'visible' });
    await page.getByTestId('tab-planning-global').click();

    const exportButton = page.getByTestId('btn-export-staff-hours-pdf');
    await expect(exportButton).toBeVisible();
    await expect(exportButton).toBeEnabled();

    const downloadPromise = page.waitForEvent('download', { timeout: 60000 });
    await exportButton.click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toBe(`heures-personnel-${weekFrom}_${weekTo}.pdf`);

    const stream = await download.createReadStream();
    let byteLength = 0;
    for await (const chunk of stream) {
      byteLength += Buffer.isBuffer(chunk) ? chunk.length : Buffer.from(chunk).length;
    }
    expect(byteLength).toBeGreaterThan(1000);

    await expect(page.getByTestId('staff-hours-export-error')).toHaveCount(0);
  });

  test('la Réception ne voit pas le bouton d’export des heures', async ({ page }) => {
    test.setTimeout(120000);

    await page.setViewportSize({ width: 1440, height: 900 });
    await loginViaUi(page, receptionUser.email, receptionUser.password);
    await page.goto('/planning-personnel', { waitUntil: 'domcontentloaded' });

    await page.getByTestId('planning-personnel-page').waitFor({ state: 'visible' });
    await page.getByTestId('tab-planning-global').click();

    await expect(page.getByTestId('btn-export-staff-hours-pdf')).toHaveCount(0);
    await expect(page.getByTestId('btn-open-create-shift')).toHaveCount(0);
  });
});

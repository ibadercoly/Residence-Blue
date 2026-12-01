import { expect, test } from '@playwright/test';
import { addDaysToDateKey, getDakarDateKey } from '@residence-blue/shared';
import {
  createE2eUser,
  deleteE2eUsers,
  getApiAuthHeaders,
  loginViaUi,
} from './auth-e2e.helper';
import { execE2eNodeScript } from './e2e-db.helper';

test.describe('Planning du personnel (E2E complet, isolation employé et responsive)', () => {
  const loginEmployeeViaUi = async (
    page: import('@playwright/test').Page,
    email: string,
    password: string,
    landingPattern: RegExp,
  ) => {
    await page.goto('/connexion');
    await page.locator('#user-login').fill(email);
    await page.locator('#user-password').fill(password);
    await page.locator('#login-btn').click();
    await page.waitForURL(landingPattern, { timeout: 25_000 });
  };

  const createdEmails: string[] = [];
  const createdShiftIds: string[] = [];

  let dirUser = { email: '', password: '' };
  let cookA = { email: '', password: '', id: '' };
  let cookB = { email: '', password: '', id: '' };
  let hkA = { email: '', password: '', id: '' };

  test.beforeAll(async ({ request }) => {
    dirUser = createE2eUser('DIRECTION');
    const uCookA = createE2eUser('CUISINIER');
    const uCookB = createE2eUser('CUISINIER');
    const uHkA = createE2eUser('HOUSEKEEPING');
    createdEmails.push(dirUser.email, uCookA.email, uCookB.email, uHkA.email);

    const dirHeaders = await getApiAuthHeaders(request, dirUser.email, dirUser.password);
    const empRes = await request.get('/api/shifts/employees', { headers: dirHeaders });
    expect(empRes.status()).toBe(200);
    const allEmps: Array<{ id: string; fullName: string; role: string }> = await empRes.json();

    // Récupérer les IDs exacts des comptes créés via /api/auth/me
    const fetchMe = async (email: string, password: string) => {
      const h = await getApiAuthHeaders(request, email, password);
      const r = await request.get('/api/auth/me', { headers: h });
      const body = await r.json();
      return String(body.user?.id || body.id);
    };

    cookA = { ...uCookA, id: await fetchMe(uCookA.email, uCookA.password) };
    cookB = { ...uCookB, id: await fetchMe(uCookB.email, uCookB.password) };
    hkA = { ...uHkA, id: await fetchMe(uHkA.email, uHkA.password) };
    expect(allEmps.some((e) => e.id === cookA.id)).toBe(true);
  });

  test.afterAll(() => {
    if (createdShiftIds.length > 0) {
      execE2eNodeScript(`
        const { PrismaClient } = require('@prisma/client');
        (async () => {
          const p = new PrismaClient();
          await p.workShift.deleteMany({ where: { id: { in: ${JSON.stringify(createdShiftIds)} } } });
          await p.$disconnect();
        })();
      `);
    }
    deleteE2eUsers(createdEmails);
  });

  test('5. Parcours complet : Direction crée shift -> A demande remplacement -> B accepte -> Direction approuve', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    const futureDate = addDaysToDateKey(getDakarDateKey(), 2);

    // 5.1 Direction se connecte et crée un shift sur /planning-personnel
    const dirCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const dirPage = await dirCtx.newPage();
    await loginViaUi(dirPage, dirUser.email, dirUser.password);

    await expect(dirPage.getByTestId('demandes-en-attente-card')).toBeVisible();
    await dirPage.getByTestId('nav-planning-personnel').click();
    await expect(dirPage).toHaveURL(/\/planning-personnel$/);
    await expect(dirPage.getByTestId('tab-planning-global')).toBeVisible();

    await dirPage.getByTestId('btn-open-create-shift').click();
    await expect(dirPage.getByTestId('modal-shift-form')).toBeVisible();
    await dirPage.getByTestId('shift-form-employee').selectOption(cookA.id);
    await dirPage.getByTestId('shift-form-date').fill(futureDate);
    await dirPage.getByTestId('shift-form-start').fill('08:00');
    await dirPage.getByTestId('shift-form-end').fill('16:00');
    await dirPage.getByTestId('shift-form-notes').fill('Service Matin E2E');
    await dirPage.getByTestId('btn-shift-form-save').click();

    await expect(dirPage.getByTestId('planning-success-banner')).toBeVisible();

    // Récupérer l'id du shift créé pour le nettoyage final
    const dirHeaders = await getApiAuthHeaders(request, dirUser.email, dirUser.password);
    const listRes = await request.get(`/api/shifts?date=${futureDate}`, { headers: dirHeaders });
    const listBody = await listRes.json();
    const createdShift = listBody.shifts.find((s: any) => s.employeeId === cookA.id);
    expect(createdShift).toBeTruthy();
    createdShiftIds.push(createdShift.id);

    // 5.2 Employé A va sur /planning-personnel et demande un remplacement à B
    const cookACtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const cookAPage = await cookACtx.newPage();
    await loginEmployeeViaUi(cookAPage, cookA.email, cookA.password, /\/cuisine$/);
    await cookAPage.getByTestId('nav-mon-planning').click();
    await expect(cookAPage).toHaveURL(/\/planning-personnel$/);

    const askBtn = cookAPage.getByTestId(`btn-je-ne-peux-pas-venir-${createdShift.id}`);
    await expect(askBtn).toBeVisible();
    await askBtn.click();

    await expect(cookAPage.getByTestId('modal-request-replacement')).toBeVisible();
    await cookAPage.getByTestId('select-replacement-colleague').selectOption(cookB.id);
    await cookAPage.getByTestId('input-replacement-motif').fill('Urgence familiale Thiès');
    await cookAPage.getByTestId('btn-submit-replacement-request').click();
    await expect(cookAPage.getByTestId('planning-success-banner')).toBeVisible();

    // 5.3 Employé B voit la demande reçue et l'accepte
    const cookBCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const cookBPage = await cookBCtx.newPage();
    await loginEmployeeViaUi(cookBPage, cookB.email, cookB.password, /\/cuisine$/);
    await cookBPage.getByTestId('nav-mon-planning').click();
    await expect(cookBPage).toHaveURL(/\/planning-personnel$/);

    const pendingRes = await request.get('/api/shifts/my-shifts', {
      headers: await getApiAuthHeaders(request, cookB.email, cookB.password),
    });
    const myBData = await pendingRes.json();
    const incomingReq = myBData.incomingRequests.find(
      (r: any) => r.shiftId === createdShift.id && r.statut === 'EN_ATTENTE_COLLEGUE',
    );
    expect(incomingReq).toBeTruthy();

    await cookBPage.getByTestId(`btn-repondre-remplacement-${incomingReq.id}`).click();
    await expect(cookBPage.getByTestId('modal-colleague-replacement')).toBeVisible();
    await cookBPage.getByTestId('btn-colleague-accept').click();
    await expect(cookBPage.getByTestId('planning-success-banner')).toBeVisible();

    // 5.4 Direction voit la demande sur l'accueil ("Demandes en attente") et l'approuve
    await dirPage.goto('/tableau-de-bord');
    await expect(dirPage.getByTestId(`demande-attente-item-${incomingReq.id}`)).toBeVisible();
    await dirPage.getByTestId(`btn-valider-demande-${incomingReq.id}`).click();
    await expect(dirPage.getByTestId('modal-valider-remplacement-accueil')).toBeVisible();
    await dirPage.getByTestId('btn-accueil-approve-replacement').click();
    await expect(dirPage.getByTestId(`demande-attente-item-${incomingReq.id}`)).toHaveCount(0);

    // 5.5 Employé B recharge Mon planning et voit le service assigné en statut Planifié
    await cookBPage.reload();
    await expect(cookBPage.getByTestId('my-shifts-list')).toContainText('08:00');
    await expect(cookBPage.getByTestId('my-shifts-list')).toContainText('Planifié');

    const afterBRes = await request.get('/api/shifts/my-shifts', {
      headers: await getApiAuthHeaders(request, cookB.email, cookB.password),
    });
    const afterB = await afterBRes.json();
    for (const s of afterB.shifts) {
      if (!createdShiftIds.includes(s.id)) createdShiftIds.push(s.id);
    }

    await dirCtx.close();
    await cookACtx.close();
    await cookBCtx.close();
  });

  test('6. Un employé ne voit que ses propres shifts sur Mon planning', async ({
    browser,
    request,
  }) => {
    const dateKey = addDaysToDateKey(getDakarDateKey(), 3);
    const dirHeaders = await getApiAuthHeaders(request, dirUser.email, dirUser.password);

    const resCook = await request.post('/api/shifts', {
      headers: dirHeaders,
      data: {
        employeeId: cookA.id,
        date: dateKey,
        heureDebut: '09:00',
        heureFin: '17:00',
        notes: 'Note Secrète Cuisine A',
      },
    });
    expect(resCook.status()).toBe(201);
    const cookShift = await resCook.json();
    createdShiftIds.push(cookShift.id);

    const resHk = await request.post('/api/shifts', {
      headers: dirHeaders,
      data: {
        employeeId: hkA.id,
        date: dateKey,
        heureDebut: '15:00',
        heureFin: '20:00',
        notes: 'Note Secrète Ménage A',
      },
    });
    expect(resHk.status()).toBe(201);
    const hkShift = await resHk.json();
    createdShiftIds.push(hkShift.id);

    const hkCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const hkPage = await hkCtx.newPage();
    await loginEmployeeViaUi(hkPage, hkA.email, hkA.password, /\/chambres$/);
    await hkPage.getByTestId('nav-mon-planning').click();
    await expect(hkPage).toHaveURL(/\/planning-personnel$/);

    await expect(hkPage.getByTestId('tab-planning-global')).toHaveCount(0);
    await expect(hkPage.getByTestId(`my-shift-card-${hkShift.id}`)).toBeVisible();
    await expect(hkPage.getByTestId(`my-shift-card-${cookShift.id}`)).toHaveCount(0);
    await expect(hkPage.getByTestId('my-shifts-list')).not.toContainText('Note Secrète Cuisine A');

    await hkCtx.close();
  });

  test('7. Responsive strict : aucun scroll horizontal à 360, 768, 1024 et 1440 px', async ({
    browser,
  }) => {
    const viewports = [360, 768, 1024, 1440];
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await loginViaUi(page, dirUser.email, dirUser.password);
    await page.goto('/planning-personnel');
    await expect(page.getByTestId('planning-personnel-page')).toBeVisible();

    for (const width of viewports) {
      await page.setViewportSize({ width, height: 900 });
      const overflow = await page.evaluate(() => {
        const doc = document.documentElement;
        return doc.scrollWidth > doc.clientWidth;
      });
      expect(overflow).toBe(false);
    }

    await ctx.close();
  });
});

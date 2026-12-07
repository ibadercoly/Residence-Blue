import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { addDaysToDateKey, getDakarDateKey } from '@residence-blue/shared';
import {
  createE2eUser,
  deleteE2eUsers,
  getApiAuthHeaders,
  loginViaUi,
} from './auth-e2e.helper';
import { execE2eNodeScript } from './e2e-db.helper';

const CAPTURES_DIR = path.resolve(
  __dirname,
  '../../../docs/design/captures/planning-equipe-entete',
);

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
  let techA = { email: '', password: '', id: '' };

  test.beforeAll(async ({ request }) => {
    fs.mkdirSync(CAPTURES_DIR, { recursive: true });
    dirUser = createE2eUser('DIRECTION');
    const uCookA = createE2eUser('CUISINIER', { skipDefaultShift: true });
    const uCookB = createE2eUser('CUISINIER', { skipDefaultShift: true });
    const uHkA = createE2eUser('HOUSEKEEPING', { skipDefaultShift: true });
    const uTechA = createE2eUser('MAINTENANCE', { skipDefaultShift: true });
    createdEmails.push(dirUser.email, uCookA.email, uCookB.email, uHkA.email, uTechA.email);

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
    const foundTech = allEmps.find((e) => e.role === 'MAINTENANCE');
    expect(allEmps.some((e) => e.id === cookA.id)).toBe(true);
    expect(foundTech).toBeTruthy();
    techA = { ...uTechA, id: String(foundTech!.id) };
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

  test('7. En-tête adaptatif (360/768/1024/1280/1440 px), dates sans zéro, filtres dynamiques, Aujourd hui et captures après', async ({
    browser,
    request,
  }) => {
    // Créer un shift sur la semaine courante pour vérifier cartes, filtres et captures
    const todayKey = getDakarDateKey();
    const dirHeaders = await getApiAuthHeaders(request, dirUser.email, dirUser.password);
    const shiftRes = await request.post('/api/shifts', {
      headers: dirHeaders,
      data: {
        employeeId: cookA.id,
        date: todayKey,
        heureDebut: '15:00',
        heureFin: '20:00',
      },
    });
    expect(shiftRes.status()).toBe(201);
    const seededShift = await shiftRes.json();
    createdShiftIds.push(seededShift.id);

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await loginViaUi(page, dirUser.email, dirUser.password);
    await page.goto('/planning-personnel');
    await expect(page.getByTestId('planning-personnel-page')).toBeVisible();
    await expect(page.getByTestId('global-planning-title')).toContainText("Planning de l'équipe");

    // 7.1 Pas de tableau <table> HTML sur desktop, CSS Grid actif + cartes de shift + Repos
    const desktopGrid = page.getByTestId('global-desktop-grid');
    await expect(desktopGrid).toBeVisible();
    await expect(desktopGrid.locator('table')).toHaveCount(0);
    await expect(page.getByTestId(`global-shift-cell-${seededShift.id}`)).toContainText('15:00 - 20:00');
    await expect(page.getByTestId(`global-shift-cell-${seededShift.id}`)).toContainText('Planifié');
    await expect(desktopGrid).toContainText('Repos');

    // 7.2 Navigation semaine : dates sans zéro initial + bouton Aujourd'hui désactivé sur semaine en cours
    const weekLabel = page.getByTestId('global-week-range-label');
    const weekSubtitle = page.getByTestId('global-planning-subtitle');
    const todayBtn = page.getByTestId('btn-today-week');

    const initialRange = (await weekLabel.innerText()).trim();
    const initialSub = (await weekSubtitle.innerText()).trim();
    expect(initialRange).not.toMatch(/\b0\d\s/);
    expect(initialSub).not.toMatch(/\b0\d\s/);
    await expect(todayBtn).toBeDisabled();

    await page.getByTestId('btn-next-week').click();
    await expect(weekLabel).not.toHaveText(initialRange);
    await expect(todayBtn).toBeEnabled();
    await expect(page.getByTestId('week-live-announcement')).toContainText('Semaine du');

    await page.getByTestId('btn-prev-week').click();
    await expect(weekLabel).toHaveText(initialRange);
    await expect(todayBtn).toBeDisabled();

    // Aller 2 semaines plus loin puis revenir avec "Aujourd'hui"
    await page.getByTestId('btn-next-week').click();
    await page.getByTestId('btn-next-week').click();
    await expect(todayBtn).toBeEnabled();
    await todayBtn.click();
    await expect(weekLabel).toHaveText(initialRange);
    await expect(todayBtn).toBeDisabled();

    // 7.3 Filtres dynamiques (radiogroup + aria-checked + filtrage réel de la grille)
    const radioGroup = page.getByTestId('global-role-filters');
    await expect(radioGroup).toHaveAttribute('role', 'radiogroup');
    await expect(page.getByTestId('filter-role-TOUS')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('filter-role-CUISINIER')).toContainText('Cuisine');
    await expect(page.getByTestId('filter-role-HOUSEKEEPING')).toContainText('Ménage');
    await expect(page.getByTestId('filter-role-MAINTENANCE')).toContainText('Technique');

    const totalRowsBefore = await desktopGrid.locator('.divide-y > .planning-grid-desktop').count();
    await page.getByTestId('filter-role-CUISINIER').click();
    await expect(page.getByTestId('filter-role-CUISINIER')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('filter-role-TOUS')).toHaveAttribute('aria-checked', 'false');
    const cookRowsCount = await desktopGrid.locator('.divide-y > .planning-grid-desktop').count();
    expect(cookRowsCount).toBeGreaterThan(0);
    expect(cookRowsCount).toBeLessThan(totalRowsBefore);
    await page.getByTestId('filter-role-TOUS').click();
    await expect(desktopGrid.locator('.divide-y > .planning-grid-desktop')).toHaveCount(totalRowsBefore);

    // Bouton Planifier ouvre la modale
    await page.getByTestId('btn-open-create-shift').click();
    await expect(page.getByTestId('modal-shift-form')).toBeVisible();
    await page.getByTestId('modal-shift-form').getByRole('button', { name: 'Fermer' }).first().click();
    await expect(page.getByTestId('modal-shift-form')).toBeHidden();

    // 7.4 Responsive strict aux 5 largeurs (360, 768, 1024, 1280, 1440 px) + captures après
    for (const width of [360, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(150);

      if (width < 1024) {
        await expect(page.getByTestId('global-mobile-cards')).toBeVisible();
        await expect(page.getByTestId('global-desktop-grid')).toBeHidden();
        await expect(page.getByTestId(`mobile-day-card-${todayKey}`)).toBeVisible();
        await expect(page.getByTestId(`mobile-shift-cell-${seededShift.id}`)).toContainText('15:00 - 20:00');
      } else {
        await expect(page.getByTestId('global-desktop-grid')).toBeVisible();
        await expect(page.getByTestId('global-mobile-cards')).toBeHidden();
      }

      const metrics = await page.evaluate(() => {
        const bodyOverflow = document.body.scrollWidth > document.body.clientWidth;
        const docOverflow =
          document.documentElement.scrollWidth > document.documentElement.clientWidth;

        // 4 blocs principaux de l'en-tête
        const blockSelectors = [
          { name: 'title', sel: '.team-header-title' },
          { name: 'nav', sel: '[data-testid="global-week-nav"]' },
          { name: 'filters', sel: '[data-testid="global-role-filters"]' },
          { name: 'action', sel: '[data-testid="btn-open-create-shift"]' },
        ];
        const blockRects = blockSelectors.map((b) => {
          const el = document.querySelector(b.sel);
          const r = el ? el.getBoundingClientRect() : new DOMRect();
          return { name: b.name, left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
        });

        let blockOverlap: string | null = null;
        for (let i = 0; i < blockRects.length; i += 1) {
          for (let j = i + 1; j < blockRects.length; j += 1) {
            const a = blockRects[i];
            const b = blockRects[j];
            const horiz = a.left < b.right - 1 && b.left < a.right - 1;
            const vert = a.top < b.bottom - 1 && b.top < a.bottom - 1;
            if (horiz && vert) {
              blockOverlap = `${a.name} <-> ${b.name}`;
            }
          }
        }

        // Hauteur >= 48px de toutes les commandes
        const controls = Array.from(
          document.querySelectorAll('[data-testid="global-toolbar"] button'),
        ).map((el) => {
          const r = el.getBoundingClientRect();
          return {
            testId: el.getAttribute('data-testid') || '',
            width: Math.round(r.width),
            height: Math.round(r.height),
            left: r.left,
            right: r.right,
          };
        });
        const tooShort = controls.filter((c) => c.width > 0 && c.height < 48);
        const outOfScreen = controls.filter(
          (c) => c.width > 0 && (c.left < -1 || c.right > window.innerWidth + 1),
        );

        // Libellés des filtres sur 1 seule ligne, sans débordement interne, même hauteur (et même largeur si sur 1 ligne)
        const segBtns = Array.from(
          document.querySelectorAll('[data-testid="global-role-filters"] [role="radio"]'),
        ).map((el) => {
          const r = el.getBoundingClientRect();
          const lbl = el.querySelector('[data-testid="filter-segment-label"]');
          const lblRects = lbl ? lbl.getClientRects().length : 0;
          const internalOverflow = el.scrollWidth > Math.ceil(r.width) + 2;
          return {
            top: Math.round(r.top),
            width: Math.round(r.width),
            height: Math.round(r.height),
            lblRects,
            internalOverflow,
          };
        });
        const wrappedLabels = segBtns.filter((s) => s.lblRects !== 1);
        const overflowingSegments = segBtns.filter((s) => s.internalOverflow);
        const segHeights = new Set(segBtns.map((s) => s.height));
        const allSameRow = new Set(segBtns.map((s) => s.top)).size === 1;
        const segWidthSpread =
          segBtns.length > 0
            ? Math.max(...segBtns.map((s) => s.width)) - Math.min(...segBtns.map((s) => s.width))
            : 0;

        return {
          bodyOverflow,
          docOverflow,
          blockOverlap,
          tooShort,
          outOfScreen,
          wrappedLabels,
          overflowingSegments,
          segHeightCount: segHeights.size,
          allSameRow,
          segWidthSpread,
        };
      });

      expect(metrics.bodyOverflow).toBe(false);
      expect(metrics.docOverflow).toBe(false);
      expect(metrics.blockOverlap).toBeNull();
      expect(metrics.tooShort).toEqual([]);
      expect(metrics.outOfScreen).toEqual([]);
      expect(metrics.wrappedLabels).toEqual([]);
      expect(metrics.overflowingSegments).toEqual([]);
      expect(metrics.segHeightCount).toBe(1);
      if (metrics.allSameRow) {
        expect(metrics.segWidthSpread).toBeLessThanOrEqual(2);
      }

      await page.getByTestId('global-toolbar').scrollIntoViewIfNeeded();
      await page.waitForTimeout(100);
      await page.screenshot({
        path: path.join(CAPTURES_DIR, `apres-${width}.png`),
        fullPage: false,
      });
    }

    await ctx.close();
  });

  test('8. Assistant(e) de réception accède au menu Planning personnel (lecture seule globale + Mon planning)', async ({
    browser,
    request,
  }) => {
    const todayKey = getDakarDateKey();
    const dirHeaders = await getApiAuthHeaders(request, dirUser.email, dirUser.password);
    const shiftRes = await request.post('/api/shifts', {
      headers: dirHeaders,
      data: {
        employeeId: cookA.id,
        date: todayKey,
        heureDebut: '09:00',
        heureFin: '15:00',
      },
    });
    expect(shiftRes.status()).toBe(201);
    const seededShift = await shiftRes.json();
    createdShiftIds.push(seededShift.id);

    const recUser = createE2eUser('RECEPTION', { skipDefaultShift: true });
    createdEmails.push(recUser.email);

    const recCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const recPage = await recCtx.newPage();
    await loginViaUi(recPage, recUser.email, recUser.password);

    // Le menu "Planning personnel" est visible dans la barre latérale (et non pas seulement "Mon planning")
    const navPlanningPers = recPage.getByTestId('nav-planning-personnel');
    await expect(navPlanningPers).toBeVisible();
    await expect(recPage.getByTestId('nav-mon-planning')).toHaveCount(0);

    await navPlanningPers.click();
    await expect(recPage).toHaveURL(/\/planning-personnel$/);
    await expect(recPage.getByTestId('planning-personnel-page')).toBeVisible();
    await expect(recPage.getByTestId('tab-planning-global')).toBeVisible();
    await expect(recPage.getByTestId('tab-mon-planning')).toBeVisible();
    await expect(recPage.getByTestId(`global-shift-cell-${seededShift.id}`)).toContainText('09:00 - 15:00');

    // Lecture seule : aucun bouton Planifier un service, ni modale d'édition au clic sur une cellule
    await expect(recPage.getByTestId('btn-open-create-shift')).toHaveCount(0);
    await recPage.getByTestId(`global-shift-cell-${seededShift.id}`).click();
    await expect(recPage.getByTestId('modal-shift-form')).toHaveCount(0);

    // Accès possible à l'onglet Mon planning
    await recPage.getByTestId('tab-mon-planning').click();
    await expect(recPage.getByTestId('section-mon-planning')).toBeVisible();

    await recCtx.close();
  });
});

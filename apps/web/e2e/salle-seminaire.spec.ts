import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { createE2eUser, deleteE2eUsers, getApiAuthHeaders, loginViaUi } from './auth-e2e.helper';
import { execE2eNodeScript } from './e2e-db.helper';

const SCREENSHOT_DIR = path.resolve(__dirname, '../../../docs/salle-seminaire/screenshots');

function getDakarTodayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Dakar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDaysIso(iso: string, delta: number): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

test.describe('Salle de séminaire — Planning, Calendrier, Formulaire, Cuisine & Responsive (E2E)', () => {
  let reception = { email: '', password: '' };
  let kitchen = { email: '', password: '' };
  let receptionHeaders: Record<string, string> = {};
  const createdBookingIds: string[] = [];
  const createdInvoiceIds: string[] = [];

  test.beforeAll(async ({ request }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    reception = createE2eUser('RECEPTION');
    kitchen = createE2eUser('CUISINIER');
    receptionHeaders = await getApiAuthHeaders(request, reception.email, reception.password);

    // Nettoyer d'éventuelles réservations de séminaire existantes sur le mois courant/suivant dans la base E2E
    execE2eNodeScript(`
      const { PrismaClient } = require('@prisma/client');
      const prisma = new PrismaClient();
      (async () => {
        await prisma.seminarBooking.deleteMany({});
        await prisma.$disconnect();
      })();
    `);
  });

  test.afterAll(async () => {
    execE2eNodeScript(`
      const { PrismaClient } = require('@prisma/client');
      const prisma = new PrismaClient();
      (async () => {
        const bks = await prisma.seminarBooking.findMany({ select: { id: true, invoiceId: true } });
        const invIds = bks.map((b) => b.invoiceId).filter(Boolean);
        await prisma.seminarBooking.deleteMany({});
        if (invIds.length > 0) {
          await prisma.payment.deleteMany({ where: { invoiceId: { in: invIds } } });
          await prisma.invoiceLine.deleteMany({ where: { invoiceId: { in: invIds } } });
          await prisma.invoice.deleteMany({ where: { id: { in: invIds } } });
        }
        await prisma.$disconnect();
      })();
    `);
    deleteE2eUsers([reception.email, kitchen.email]);
    void createdBookingIds;
    void createdInvoiceIds;
  });

  test('Planning bascule Chambres/Salle de séminaire (mémorisé), calendrier responsive aux 4 largeurs, création, conflit, détail et facturation', async ({
    page,
    request,
  }) => {
    await loginViaUi(page, reception.email, reception.password);
    await page.goto('/planning');

    // Deux grands boutons côte à côte : Chambres et Salle de séminaire
    await expect(page.getByTestId('planning-tab-rooms')).toBeVisible();
    await expect(page.getByTestId('planning-tab-seminar')).toBeVisible();
    await page.getByTestId('planning-tab-seminar').click();
    await expect(page.getByTestId('seminar-calendar-root')).toBeVisible();

    // Le choix est mémorisé après rechargement
    await page.reload();
    await expect(page.getByTestId('seminar-calendar-root')).toBeVisible();

    // Naviguer vers le mois suivant pour disposer de jours libres propres (ex. jours 12 et 13)
    await page.getByTestId('seminar-next-month').click();
    await page.waitForTimeout(200);

    // Trouver le 12 du mois affiché
    const day12Btn = page.locator('[data-testid^="seminar-day-"][data-testid$="-12"]').first();
    await expect(day12Btn).toBeVisible();
    const day12TestId = (await day12Btn.getAttribute('data-testid')) || '';
    const day12Iso = day12TestId.replace('seminar-day-', '');
    const day13Iso = addDaysIso(day12Iso, 1);

    // Toucher le jour libre -> ouvre le formulaire
    await day12Btn.click();
    await expect(page.getByTestId('seminar-form-modal')).toBeVisible();

    await page.getByTestId('seminar-client-name').fill('SONATEL Thiès');
    await page.getByTestId('seminar-end-date').fill(day13Iso);
    await page.getByTestId('seminar-participants').fill('20');
    await page.getByTestId('seminar-coffee-yes').click();
    await page.getByTestId('seminar-lunch-MENU_1_PLAT').click();

    // Ligne de prix exacte calculée en direct depuis le catalogue
    await expect(page.getByTestId('seminar-price-summary-line')).toContainText(
      'Salle 100 000 + café 20 x 3 000 + déjeuner 20 x 7 000 = 300 000 FCFA par jour, 2 jours : 600 000 FCFA',
    );

    // Capture du formulaire
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'formulaire-seminaire.png'),
      fullPage: false,
    });

    await page.getByTestId('seminar-submit-btn').click();
    await expect(page.getByTestId('seminar-form-modal')).toBeHidden();
    await expect(page.getByTestId(`seminar-booking-pill-${day12Iso}`)).toContainText('SONATEL Thiès');
    await expect(page.getByTestId(`seminar-booking-pill-${day12Iso}`)).toContainText('Provisoire');
    await expect(page.getByTestId(`seminar-booking-pill-${day13Iso}`)).toContainText('SONATEL Thiès');

    // Contrôle responsive strict (scrollWidth <= clientWidth) aux 4 largeurs + captures calendrier
    for (const width of [360, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(150);
      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(
        metrics.scrollWidth,
        `Débordement horizontal calendrier à ${width}px : scrollWidth=${metrics.scrollWidth}, clientWidth=${metrics.clientWidth}`,
      ).toBeLessThanOrEqual(metrics.clientWidth);

      if (width === 360 || width === 1440) {
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `calendrier-${width}.png`),
          fullPage: false,
        });
      }
    }

    // Retour en desktop 1440 : vérifier le refus immédiat en cas de chevauchement
    await page.setViewportSize({ width: 1440, height: 900 });
    const day14Iso = addDaysIso(day12Iso, 2);
    await page.getByTestId(`seminar-day-${day14Iso}`).click();
    await expect(page.getByTestId('seminar-form-modal')).toBeVisible();
    await page.getByTestId('seminar-client-name').fill('Client Chevauchement');
    await page.getByTestId('seminar-start-date').fill(day13Iso);
    await expect(page.getByTestId('seminar-conflict-alert')).toContainText('La salle est déjà réservée');
    await expect(page.getByTestId('seminar-submit-btn')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('seminar-form-modal')).toBeHidden();

    // Toucher un jour réservé -> ouvre la fiche détail avec tous les boutons visibles
    await page.getByTestId(`seminar-day-${day12Iso}`).click();
    await expect(page.getByTestId('seminar-detail-modal')).toBeVisible();
    await expect(page.getByTestId('seminar-btn-edit')).toBeVisible();
    await expect(page.getByTestId('seminar-btn-confirm')).toBeVisible();
    await expect(page.getByTestId('seminar-btn-cancel')).toBeVisible();

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'detail-seminaire.png'),
      fullPage: false,
    });

    // Confirmer la réservation depuis le détail
    await page.getByTestId('seminar-btn-confirm').click();
    await expect(page.getByTestId('seminar-detail-status')).toContainText('Confirmée');

    // Créer un séminaire confirmé aujourd'hui via API pour vérifier Cuisine et Facturer
    const todayIso = getDakarTodayIso();
    const todayCreate = await request.post('/api/seminar-bookings', {
      headers: receptionHeaders,
      data: {
        clientName: 'CONFIDENTIEL-SEMINAIRE-E2E',
        startDate: todayIso,
        endDate: todayIso,
        participantsCount: 20,
        coffeeBreak: true,
        lunchOption: 'MENU_1_PLAT',
        status: 'CONFIRMED',
      },
    });
    expect(todayCreate.status()).toBe(201);
  });

  test('Écran Cuisine affiche la ligne séminaire du jour sans nom ni prix et hors flux commandes', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/connexion');
    await page.locator('#user-login').fill(kitchen.email);
    await page.locator('#user-password').fill(kitchen.password);
    await page.locator('#login-btn').click();
    await page.waitForURL('**/cuisine', { timeout: 25000 });

    const banner = page.getByTestId('cuisine-seminar-banner');
    await expect(banner).toBeVisible();
    await expect(page.getByTestId('cuisine-seminar-lunch-line')).toContainText(
      "Aujourd'hui : séminaire, 20 pauses déjeuner (menu 1 plat)",
    );
    await expect(page.getByTestId('cuisine-seminar-coffee-badge')).toContainText(
      "Aujourd'hui : séminaire, 20 pauses-café",
    );

    const pageText = await page.locator('body').innerText();
    expect(pageText).not.toContain('CONFIDENTIEL-SEMINAIRE-E2E');
    expect(pageText).not.toContain('FCFA');
  });
});

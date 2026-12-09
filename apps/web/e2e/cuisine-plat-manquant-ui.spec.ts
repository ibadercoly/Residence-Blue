import { expect, Page, test } from '@playwright/test';
import { createE2eUser, deleteE2eUsers, getApiAuthHeaders } from './auth-e2e.helper';
import { execE2eNodeScript } from './e2e-db.helper';

async function signInAndWait(page: Page, user: { email: string; password: string }, urlPattern: string) {
  await page.goto('/connexion', { waitUntil: 'domcontentloaded' });
  await page.locator('#user-login').waitFor({ state: 'visible' });
  await page.locator('#user-login').fill(user.email);
  await page.locator('#user-password').fill(user.password);
  await page.locator('#login-btn').click();
  await page.waitForURL(urlPattern, { timeout: 30000, waitUntil: 'domcontentloaded' });
}

function cleanupOrders(prefix: string) {
  execE2eNodeScript(`
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient();
    (async () => {
      const orders = await p.restaurantOrder.findMany({
        where: { tableLabel: { startsWith: ${JSON.stringify(prefix)} } },
        select: { id: true },
      });
      const oIds = orders.map((o) => o.id);
      if (oIds.length) {
        await p.notificationMessage.deleteMany({ where: { orderId: { in: oIds } } });
        await p.restaurantOrderEvent.deleteMany({ where: { orderId: { in: oIds } } });
        await p.restaurantOrderLine.deleteMany({ where: { orderId: { in: oIds } } });
        await p.restaurantOrder.deleteMany({ where: { id: { in: oIds } } });
      }
      await p.$disconnect();
    })();
  `);
}

test.describe('Écran Cuisine (/cuisine) : refonte UI panneau plat manquant', () => {
  const tablePrefix = `Table UIManq_${Date.now()}`;
  let cookUser = { email: '', password: '' };
  let assistantUser = { email: '', password: '' };

  test.beforeAll(() => {
    cookUser = createE2eUser('CUISINIER');
    assistantUser = createE2eUser('RESTAURANT');
  });

  test.afterAll(() => {
    cleanupOrders(tablePrefix);
    const toDelete = [cookUser.email, assistantUser.email].filter(Boolean);
    if (toDelete.length) {
      deleteE2eUsers(toDelete);
    }
  });

  test('liste des plats visible (>= 56px), motifs 50/50 + Autre, boutons 30/70, croix X, 0 chevauchement (1024px & 1280px) et envoi fonctionnel', async ({
    browser,
    request,
  }) => {
    const assistantHeaders = await getApiAuthHeaders(
      request,
      assistantUser.email,
      assistantUser.password,
    );
    const catalogRes = await request.get('/api/restaurant/catalog', {
      headers: assistantHeaders,
    });
    expect(catalogRes.ok()).toBe(true);
    const catalog = await catalogRes.json();
    const kitchenProducts = (catalog.products || []).filter(
      (p: any) => p.status === 'AVAILABLE' && (p.prepStation || 'CUISINE') === 'CUISINE',
    );
    expect(kitchenProducts.length).toBeGreaterThanOrEqual(2);

    const createOrderRes = await request.post('/api/restaurant/orders', {
      headers: assistantHeaders,
      data: {
        destinationType: 'TABLE',
        tableLabel: `${tablePrefix} 1`,
        items: [
          { productId: kitchenProducts[0].id, quantity: 2 },
          { productId: kitchenProducts[1].id, quantity: 1 },
        ],
      },
    });
    expect(createOrderRes.status()).toBe(201);
    const createdOrder = await createOrderRes.json();
    const firstLine = createdOrder.items[0];
    const secondLine = createdOrder.items[1];

    const cookContext = await browser.newContext({ viewport: { width: 1024, height: 768 } });
    const assistantContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const cookPage = await cookContext.newPage();
    const assistantPage = await assistantContext.newPage();

    try {
      await signInAndWait(cookPage, cookUser, '**/cuisine');
      await signInAndWait(assistantPage, assistantUser, '**/tableau-de-bord');
      await assistantPage.goto('/restaurant', { waitUntil: 'domcontentloaded' });

      // Filtrer sur "Sur place" pour afficher directement la commande Table créée
      await cookPage.getByTestId('cuisine-filter-TABLE').click();
      const queueCard = cookPage.getByTestId(`cuisine-queue-card-${createdOrder.id}`);
      const activeDest = cookPage.getByTestId('cuisine-active-destination');
      await expect(queueCard.or(activeDest).first()).toBeVisible({ timeout: 10000 });
      if (await queueCard.isVisible().catch(() => false)) {
        await queueCard.click();
      }
      await expect(activeDest).toContainText(`${tablePrefix} 1`, { timeout: 10000 });

      // Ouvrir le panneau puis vérifier la fermeture par la croix (X) et réouvrir
      await cookPage.getByTestId('cuisine-btn-missing-dish').click();
      await expect(cookPage.getByTestId('cuisine-missing-panel')).toBeVisible();
      await expect(cookPage.getByTestId('cuisine-missing-close')).toBeVisible();
      await cookPage.getByTestId('cuisine-missing-close').click();
      await expect(cookPage.getByTestId('cuisine-missing-panel')).toBeHidden();

      await cookPage.getByTestId('cuisine-btn-missing-dish').click();
      await expect(cookPage.getByTestId('cuisine-missing-panel')).toBeVisible();

      // Vérifier la mise en page sur Tablette (1024x768) et Desktop (1280x800)
      for (const vp of [
        { width: 1024, height: 768 },
        { width: 1280, height: 800 },
      ]) {
        await cookPage.setViewportSize(vp);

        await expect(cookPage.getByTestId('cuisine-missing-title')).toBeVisible();
        const line1 = cookPage.getByTestId(`cuisine-missing-line-${firstLine.id}`);
        const line2 = cookPage.getByTestId(`cuisine-missing-line-${secondLine.id}`);
        await expect(line1).toBeVisible();
        await expect(line2).toBeVisible();
        await expect(line1).toContainText(firstLine.name);
        await expect(line1).toContainText(`× ${firstLine.quantity}`);
        await expect(line2).toContainText(secondLine.name);

        const layout = await cookPage.evaluate(
          ({ id1, id2 }) => {
            const rect = (sel: string) => {
              const el = document.querySelector(sel);
              if (!el) return null;
              const r = el.getBoundingClientRect();
              return {
                left: r.left,
                right: r.right,
                top: r.top,
                bottom: r.bottom,
                width: r.width,
                height: r.height,
              };
            };
            const overlaps = (a: ReturnType<typeof rect>, b: ReturnType<typeof rect>) => {
              if (!a || !b) return true;
              return (
                a.left < b.right - 1 &&
                a.right > b.left + 1 &&
                a.top < b.bottom - 1 &&
                a.bottom > b.top + 1
              );
            };
            const title = rect('[data-testid="cuisine-missing-title"]');
            const closeBtn = rect('[data-testid="cuisine-missing-close"]');
            const list = rect('[data-testid="cuisine-missing-dishes-list"]');
            const l1 = rect(`[data-testid="cuisine-missing-line-${id1}"]`);
            const l2 = rect(`[data-testid="cuisine-missing-line-${id2}"]`);
            const rStock = rect('[data-testid="cuisine-missing-reason-Plus de stock"]');
            const rCook = rect('[data-testid="cuisine-missing-reason-Cuisson impossible"]');
            const rOther = rect('[data-testid="cuisine-missing-reason-Autre"]');
            const reasons = rect('[data-testid="cuisine-missing-reasons"]');
            const cancel = rect('[data-testid="cuisine-missing-cancel"]');
            const submit = rect('[data-testid="cuisine-missing-submit"]');
            const actions = rect('[data-testid="cuisine-missing-actions"]');

            const pairs: Array<[ReturnType<typeof rect>, ReturnType<typeof rect>]> = [
              [title, closeBtn],
              [title, list],
              [l1, l2],
              [list, reasons],
              [rStock, rCook],
              [rStock, rOther],
              [rCook, rOther],
              [reasons, actions],
              [cancel, submit],
            ];
            return {
              overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
              anyOverlap: pairs.some(([a, b]) => overlaps(a, b)),
              l1Height: l1?.height ?? 0,
              l2Height: l2?.height ?? 0,
              stockSameRowAsCook:
                Boolean(rStock && rCook) && Math.abs((rStock?.top ?? 0) - (rCook?.top ?? 0)) <= 4,
              stockCookWidthDiff:
                rStock && rCook ? Math.abs(rStock.width - rCook.width) : 999,
              otherBelowAndFullWidth:
                Boolean(rOther && rStock && reasons) &&
                (rOther?.top ?? 0) >= (rStock?.bottom ?? 0) - 1 &&
                Math.abs((rOther?.width ?? 0) - (reasons?.width ?? 0)) <= 4,
              cancelRatio:
                cancel && actions && actions.width > 0 ? cancel.width / actions.width : 0,
              submitRatio:
                submit && actions && actions.width > 0 ? submit.width / actions.width : 0,
            };
          },
          { id1: firstLine.id, id2: secondLine.id },
        );

        expect(layout.overflowX).toBeLessThanOrEqual(0);
        expect(layout.anyOverlap).toBe(false);
        expect(layout.l1Height).toBeGreaterThanOrEqual(56);
        expect(layout.l2Height).toBeGreaterThanOrEqual(56);
        expect(layout.stockSameRowAsCook).toBe(true);
        expect(layout.stockCookWidthDiff).toBeLessThanOrEqual(4);
        expect(layout.otherBelowAndFullWidth).toBe(true);
        expect(layout.cancelRatio).toBeGreaterThanOrEqual(0.25);
        expect(layout.cancelRatio).toBeLessThanOrEqual(0.35);
        expect(layout.submitRatio).toBeGreaterThanOrEqual(0.65);
        expect(layout.submitRatio).toBeLessThanOrEqual(0.75);
      }

      // Vérifier aussi la bascule en mode nuit sans casse visuelle
      await cookPage.getByTestId('theme-toggle').click();
      await expect(cookPage.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expect(cookPage.getByTestId('cuisine-missing-panel')).toBeVisible();
      await cookPage.getByTestId('theme-toggle').click();
      await expect(cookPage.locator('html')).toHaveAttribute('data-theme', 'light');

      // Bouton Prévenir désactivé tant qu'aucun plat n'est coché
      const submitBtn = cookPage.getByTestId('cuisine-missing-submit');
      await expect(submitBtn).toBeDisabled();

      // Sélection d'un motif -> fond plein primary
      const cookReasonBtn = cookPage.getByTestId('cuisine-missing-reason-Cuisson impossible');
      await cookReasonBtn.click();
      await expect(cookReasonBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(cookReasonBtn).toHaveClass(/bg-primary/);

      // Cocher un plat -> bouton activé -> envoi réussi (logique existante)
      await cookPage.getByTestId(`cuisine-missing-line-${firstLine.id}`).click();
      await expect(submitBtn).toBeEnabled();

      const patchPromise = cookPage.waitForResponse(
        (res) =>
          res.request().method() === 'PATCH' &&
          res.url().includes(`/api/restaurant/orders/${createdOrder.id}/status`),
      );
      await submitBtn.click();
      const patchRes = await patchPromise;
      expect(patchRes.status()).toBe(200);

      await expect(cookPage.getByTestId('cuisine-missing-panel')).toBeHidden({ timeout: 8000 });
      await expect(cookPage.getByTestId(`cuisine-active-line-${firstLine.id}`)).toContainText(
        'Indisponible',
      );

      // L'assistant reçoit la notification de plat manquant
      await assistantPage.getByTestId('header-notifications-btn').click();
      await expect(assistantPage.getByTestId('header-notifications-dropdown')).toContainText(
        'Cuisson impossible',
        { timeout: 10000 },
      );
    } finally {
      await cookContext.close();
      await assistantContext.close();
    }
  });

  test('mobile (360px) : boutons "Oui, tout est là" et "Il manque un plat" empilés à 100% visibles sans coupure, ouverture du panneau, et côte à côte sur PC (1280px)', async ({
    browser,
    request,
  }) => {
    const assistantHeaders = await getApiAuthHeaders(
      request,
      assistantUser.email,
      assistantUser.password,
    );
    const catalogRes = await request.get('/api/restaurant/catalog', {
      headers: assistantHeaders,
    });
    expect(catalogRes.ok()).toBe(true);
    const catalog = await catalogRes.json();
    const kitchenProducts = (catalog.products || []).filter(
      (p: any) => p.status === 'AVAILABLE' && (p.prepStation || 'CUISINE') === 'CUISINE',
    );
    expect(kitchenProducts.length).toBeGreaterThanOrEqual(2);

    const createOrderRes = await request.post('/api/restaurant/orders', {
      headers: assistantHeaders,
      data: {
        destinationType: 'TABLE',
        tableLabel: `${tablePrefix} Mobile`,
        items: kitchenProducts.slice(0, 4).map((p: any) => ({ productId: p.id, quantity: 1 })),
      },
    });
    expect(createOrderRes.status()).toBe(201);
    const createdOrder = await createOrderRes.json();

    const cookContext = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const cookPage = await cookContext.newPage();

    try {
      await signInAndWait(cookPage, cookUser, '**/cuisine');

      await cookPage.getByTestId('cuisine-filter-TABLE').click();
      const queueCard = cookPage.getByTestId(`cuisine-queue-card-${createdOrder.id}`);
      const activeDest = cookPage.getByTestId('cuisine-active-destination');
      await expect(queueCard.or(activeDest).first()).toBeVisible({ timeout: 10000 });
      if (await queueCard.isVisible().catch(() => false)) {
        await queueCard.click();
      }
      await expect(activeDest).toContainText(`${tablePrefix} Mobile`, { timeout: 10000 });

      const allBtn = cookPage.getByTestId('cuisine-btn-all-available');
      const missingBtn = cookPage.getByTestId('cuisine-btn-missing-dish');
      await expect(allBtn).toBeVisible();
      await expect(missingBtn).toBeVisible();

      const mobileMetrics = await cookPage.evaluate(() => {
        const panel = document
          .querySelector('[data-testid="cuisine-detail-panel"]')
          ?.getBoundingClientRect();
        const container = document
          .querySelector('[data-testid="cuisine-accept-actions"]')
          ?.getBoundingClientRect();
        const all = document
          .querySelector('[data-testid="cuisine-btn-all-available"]')
          ?.getBoundingClientRect();
        const missing = document
          .querySelector('[data-testid="cuisine-btn-missing-dish"]')
          ?.getBoundingClientRect();
        return {
          overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          stackedVertically: Boolean(all && missing) && (missing?.top ?? 0) >= (all?.bottom ?? 0) - 1,
          allFullWidth: Boolean(all && container) && Math.abs((all?.width ?? 0) - (container?.width ?? 0)) <= 2,
          missingFullWidth:
            Boolean(missing && container) && Math.abs((missing?.width ?? 0) - (container?.width ?? 0)) <= 2,
          allInsidePanel: Boolean(all && panel) && (all?.bottom ?? 9999) <= (panel?.bottom ?? 0) + 1,
          missingInsidePanel:
            Boolean(missing && panel) && (missing?.bottom ?? 9999) <= (panel?.bottom ?? 0) + 1,
        };
      });

      expect(mobileMetrics.overflowX).toBeLessThanOrEqual(0);
      expect(mobileMetrics.stackedVertically).toBe(true);
      expect(mobileMetrics.allFullWidth).toBe(true);
      expect(mobileMetrics.missingFullWidth).toBe(true);
      expect(mobileMetrics.allInsidePanel).toBe(true);
      expect(mobileMetrics.missingInsidePanel).toBe(true);

      // Cliquer sur "Il manque un plat" ouvre bien le panneau de signalement sur mobile
      await missingBtn.click();
      await expect(cookPage.getByTestId('cuisine-missing-panel')).toBeVisible();
      await expect(cookPage.getByTestId('cuisine-missing-dishes-list')).toBeVisible();
      await cookPage.getByTestId('cuisine-missing-close').click();
      await expect(cookPage.getByTestId('cuisine-missing-panel')).toBeHidden();

      // Sur PC (1280px), les 2 boutons restent côte à côte
      await cookPage.setViewportSize({ width: 1280, height: 800 });
      await expect(allBtn).toBeVisible();
      await expect(missingBtn).toBeVisible();
      const desktopMetrics = await cookPage.evaluate(() => {
        const all = document
          .querySelector('[data-testid="cuisine-btn-all-available"]')
          ?.getBoundingClientRect();
        const missing = document
          .querySelector('[data-testid="cuisine-btn-missing-dish"]')
          ?.getBoundingClientRect();
        return {
          sideBySide:
            Boolean(all && missing) &&
            Math.abs((all?.top ?? 0) - (missing?.top ?? 0)) <= 4 &&
            (missing?.left ?? 0) >= (all?.right ?? 0) - 1,
        };
      });
      expect(desktopMetrics.sideBySide).toBe(true);
    } finally {
      await cookContext.close();
    }
  });
});

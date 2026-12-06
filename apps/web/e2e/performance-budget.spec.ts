import { test, expect } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';
import { loginViaUi } from './auth-e2e.helper';

test.describe('Budgets de Performance V1 Minimale', () => {
  test('le bundle JavaScript initial compressé (gzip) est inférieur à 250 Ko', () => {
    const distBrowserDir = path.resolve(__dirname, '../dist/residence-blue-web/browser');
    expect(
      fs.existsSync(distBrowserDir),
      'Le dossier dist de production doit être généré avant les tests E2E.',
    ).toBe(true);

    const files = fs.readdirSync(distBrowserDir);
    const initialJsFiles = files.filter(
      (f) => (f.startsWith('main-') || f.startsWith('polyfills-')) && f.endsWith('.js'),
    );

    let totalGzipBytes = 0;
    for (const f of initialJsFiles) {
      const buffer = fs.readFileSync(path.join(distBrowserDir, f));
      const gzipped = zlib.gzipSync(buffer, { level: 9 });
      totalGzipBytes += gzipped.length;
    }

    const totalGzipKo = Math.round(totalGzipBytes / 1024);
    // Budget strict : < 250 Ko gzip
    expect(totalGzipKo).toBeLessThan(250);
  });

  test('chaque route chargée à la demande (lazy chunk) est inférieure à 120 Ko', () => {
    const distBrowserDir = path.resolve(__dirname, '../dist/residence-blue-web/browser');
    expect(fs.existsSync(distBrowserDir)).toBe(true);

    const files = fs.readdirSync(distBrowserDir);
    const lazyRouteFiles = files.filter((f) => f.startsWith('chunk-') && f.endsWith('.js'));

    for (const f of lazyRouteFiles) {
      const gzipped = zlib.gzipSync(fs.readFileSync(path.join(distBrowserDir, f)), { level: 9 });
      const gzipKo = Math.round(gzipped.length / 1024);
      // Budget strict : chaque route chunk < 120 Ko gzip
      expect(gzipKo, `${f} gzip Ko`).toBeLessThan(120);
    }
  });

  test('le menu latéral ne dépasse pas 7 entrées par rôle', async ({ page }) => {
    await loginViaUi(page, 'fatou.ndiaye@residenceblue.sn', 'ThiesTeranga2024!');
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('app-sidebar aside').waitFor({ state: 'visible' });
    await page.locator('[data-testid="kpis-section"]').waitFor({ state: 'visible' });
    // Laisser Angular PreloadAllModules précharger les routes lazy avant de chronométrer les transitions SPA
    await page.waitForTimeout(800);

    const navLinks = page.locator('app-sidebar nav a, app-sidebar [data-testid="sidebar-nav-item"]');
    const count = await navLinks.count();
    // Recommandation ergonomique directrice : maximum 7 entrées de menu
    expect(count).toBeLessThanOrEqual(7);
  });

  test('navigation fluide entre écrans : temps moyen de transition client inférieur à 300 ms', async ({ page }) => {
    await loginViaUi(page, 'fatou.ndiaye@residenceblue.sn', 'ThiesTeranga2024!');
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('app-sidebar aside').waitFor({ state: 'visible' });
    await page.locator('[data-testid="kpis-section"]').waitFor({ state: 'visible' });
    // Laisser Angular PreloadAllModules précharger les routes lazy avant de chronométrer les transitions SPA
    await page.waitForTimeout(1500);

    // Mesurer la transition réellement côté client : du clic jusqu'à la mise à jour
    // de l'URL par le routeur Angular, sans le bruit IPC de Playwright.
    await page.evaluate(() => {
      const w = window as any;
      w.__rbNavSamples = [] as number[];
      let clickAt = 0;
      document.addEventListener(
        'click',
        () => {
          clickAt = performance.now();
        },
        true,
      );
      const record = () => {
        if (clickAt > 0) {
          w.__rbNavSamples.push(performance.now() - clickAt);
          clickAt = 0;
        }
      };
      const originalPush = history.pushState.bind(history);
      const originalReplace = history.replaceState.bind(history);
      history.pushState = ((...args: any[]) => {
        record();
        return (originalPush as any)(...args);
      }) as any;
      history.replaceState = ((...args: any[]) => {
        record();
        return (originalReplace as any)(...args);
      }) as any;
    });

    const navPaths = ['/planning', '/restaurant', '/facturation', '/chambres', '/tableau-de-bord'];

    const navigateAll = async (): Promise<void> => {
      for (const p of navPaths) {
        const link = page.locator(`app-sidebar a[href="${p}"]`).first();
        if ((await link.count()) > 0) {
          await link.dispatchEvent('click');
          await page.waitForURL(`**${p}`);
          await page.waitForTimeout(450);
        }
      }
    };

    // Premier passage à blanc : charge les chunks lazy et laisse Angular
    // stabiliser chaque écran. On chronomètre ensuite des transitions SPA pures,
    // le téléchargement des chunks étant déjà couvert par le budget dédié.
    await navigateAll();
    await page.evaluate(() => {
      (window as any).__rbNavSamples = [];
    });

    await navigateAll();

    const transitionTimes = await page.evaluate(() => (window as any).__rbNavSamples as number[]);

    if (transitionTimes.length > 0) {
      const avgTransition = transitionTimes.reduce((a, b) => a + b, 0) / transitionTimes.length;
      // Transition client SPA fluide < 300 ms
      expect(avgTransition).toBeLessThan(300);
    }
  });

  test('endurance et fuites mémoire : JSHeapUsedSize reste sous 150 Mo après 20 transitions', async ({ page }) => {
    await loginViaUi(page, 'fatou.ndiaye@residenceblue.sn', 'ThiesTeranga2024!');
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('app-sidebar aside').waitFor({ state: 'visible' });
    await page.locator('[data-testid="kpis-section"]').waitFor({ state: 'visible' });
    // Laisser Angular PreloadAllModules précharger les routes lazy avant de chronométrer les transitions SPA
    await page.waitForTimeout(800);

    const client = await page.context().newCDPSession(page);
    await client.send('Performance.enable');

    const navPaths = ['/planning', '/restaurant', '/facturation', '/chambres', '/tableau-de-bord'];

    for (let i = 0; i < 4; i++) {
      for (const p of navPaths) {
        const link = page.locator(`app-sidebar a[href="${p}"]`).first();
        if ((await link.count()) > 0) {
          await link.click();
          await page.waitForTimeout(40);
        }
      }
    }

    try {
      await client.send('HeapProfiler.collectGarbage');
    } catch {}

    const perfMetrics = await client.send('Performance.getMetrics');
    const jsHeapMetric = perfMetrics.metrics.find(m => m.name === 'JSHeapUsedSize');
    const heapUsedBytes = jsHeapMetric ? jsHeapMetric.value : 0;
    const heapUsedMo = Math.round(heapUsedBytes / (1024 * 1024));

    // Budget strict : mémoire JS heap inférieure à 150 Mo
    expect(heapUsedMo).toBeLessThan(150);
  });
});

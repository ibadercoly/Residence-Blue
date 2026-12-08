import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { execE2eNodeScript } from './e2e-db.helper';

const repoRoot = path.resolve(__dirname, '../../..');
const capturesDir = path.join(repoRoot, 'docs/connexion/captures/disposition-meteo');

function srgbToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function relativeLuminance(rgb: [number, number, number]): number {
  return 0.2126 * srgbToLinear(rgb[0]) + 0.7152 * srgbToLinear(rgb[1]) + 0.0722 * srgbToLinear(rgb[2]);
}

function contrastRatio(rgb1: [number, number, number], rgb2: [number, number, number]): number {
  const l1 = relativeLuminance(rgb1);
  const l2 = relativeLuminance(rgb2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function parseCssRgb(val: string): [number, number, number] | null {
  const m = val.match(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/i);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

const SAMPLE_WEATHER_DAY = {
  temperatureC: 31,
  weatherCode: 0,
  isDay: true,
  minTempC: 24,
  maxTempC: 33,
  label: 'Ciel dégagé',
  updatedAt: '2026-12-08T14:30:00.000Z',
};

test.describe('Écran Connexion — Disposition 2 colonnes, Horloge Dakar, Météo & Contrastes', () => {
  test.beforeAll(() => {
    fs.mkdirSync(capturesDir, { recursive: true });
  });

  test('Disposition 60/40 (1024, 1280, 1440), 40/60 (768), mobile 200 px (360), sans scroll horizontal et captures', async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(120000);
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      serviceWorkers: 'block',
    });
    const page = await context.newPage();

    const thirdPartyRequests: string[] = [];
    const allowedOrigin = new URL(baseURL!).origin;
    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('http://') || url.startsWith('https://')) {
        if (new URL(url).origin !== allowedOrigin) {
          thirdPartyRequests.push(url);
        }
      }
    });

    await page.route('**/api/meteo/publique', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(SAMPLE_WEATHER_DAY),
      });
    });

    const cases: Array<{ width: number; height: number }> = [
      { width: 360, height: 740 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1280, height: 900 },
      { width: 1440, height: 900 },
    ];

    for (const vp of cases) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`${baseURL}/connexion`, { waitUntil: 'networkidle' });
      await page.locator('#user-login').waitFor({ state: 'visible' });
      await expect(page.getByTestId('connexion-weather')).toBeVisible({ timeout: 10000 });

      const metrics = await page.evaluate(() => {
        const media = document.querySelector('[data-testid="auth-media-pane"]') as HTMLElement;
        const form = document.querySelector('[data-testid="auth-form-pane"]') as HTMLElement;
        const card = document.querySelector('[data-testid="connexion-card"]') as HTMLElement;
        const dateEl = document.querySelector('[data-testid="connexion-clock-date"]') as HTMLElement;
        const backdropEls = Array.from(document.querySelectorAll('app-auth-backdrop *')) as HTMLElement[];
        const hasBackdropBlur = backdropEls.some((el) => {
          const st = getComputedStyle(el) as unknown as { backdropFilter?: string; webkitBackdropFilter?: string };
          return (
            (st.backdropFilter && st.backdropFilter !== 'none') ||
            (st.webkitBackdropFilter && st.webkitBackdropFilter !== 'none')
          );
        });
        const mr = media.getBoundingClientRect();
        const fr = form.getBoundingClientRect();
        const cr = card.getBoundingClientRect();
        return {
          sw: document.documentElement.scrollWidth,
          cw: document.documentElement.clientWidth,
          mediaRect: { left: mr.left, top: mr.top, width: mr.width, height: mr.height },
          formRect: { left: fr.left, top: fr.top, width: fr.width, height: fr.height },
          cardWidth: cr.width,
          dateFontSize: parseFloat(getComputedStyle(dateEl).fontSize),
          hasBackdropBlur,
        };
      });

      expect(metrics.sw).toBeLessThanOrEqual(metrics.cw);
      expect(metrics.cardWidth).toBeLessThanOrEqual(420.5);
      expect(metrics.hasBackdropBlur).toBe(false);

      if (vp.width >= 1024) {
        expect(metrics.mediaRect.left).toBe(0);
        expect(metrics.mediaRect.width).toBeCloseTo(vp.width * 0.6, -1);
        expect(metrics.formRect.width).toBeCloseTo(vp.width * 0.4, -1);
        expect(metrics.formRect.left).toBeGreaterThanOrEqual(metrics.mediaRect.width - 2);
        expect(metrics.dateFontSize).toBe(56);
        await expect(page.getByTestId('toggle-video-pause-btn')).toBeVisible();
      } else if (vp.width >= 768) {
        expect(metrics.mediaRect.left).toBe(0);
        expect(metrics.mediaRect.width).toBeCloseTo(vp.width * 0.4, -1);
        expect(metrics.formRect.width).toBeCloseTo(vp.width * 0.6, -1);
        expect(metrics.formRect.left).toBeGreaterThanOrEqual(metrics.mediaRect.width - 2);
      } else {
        // Mobile 360 px : colonne unique, affiche fixe 200 px en haut, formulaire en dessous, aucune vidéo
        expect(Math.round(metrics.mediaRect.height)).toBe(200);
        expect(metrics.formRect.top).toBeGreaterThanOrEqual(199);
        expect(metrics.dateFontSize).toBe(28);
        await expect(page.getByTestId('connexion-bg-video')).toHaveCount(0);
        await expect(page.getByTestId('connexion-poster-img')).toBeVisible();
      }

      // Contenu météo complet
      await expect(page.getByTestId('connexion-weather-temp')).toHaveText('31 °C');
      await expect(page.getByTestId('connexion-weather-label')).toHaveText('Ciel dégagé');
      await expect(page.getByTestId('connexion-weather-minmax')).toHaveText('Min 24 °C · Max 33 °C');
      await expect(page.getByTestId('connexion-weather-city')).toHaveText('Thiès');
      await expect(page.getByTestId('weather-svg-sun-day')).toBeVisible();

      await page.screenshot({
        path: path.join(capturesDir, `connexion-${vp.width}x${vp.height}.png`),
        fullPage: false,
      });
    }

    expect(thirdPartyRequests).toEqual([]);
    await context.close();
  });

  test('Horloge Africa/Dakar exacte (indépendante du fuseau du poste), bascule à minuit et tick chaque minute sans annonce aria-live', async ({
    browser,
    baseURL,
  }) => {
    // Poste configuré sur Europe/Paris (UTC+1) -> à 23:59 UTC (23:59 Dakar), Paris affiche déjà le lendemain 00:59
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      timezoneId: 'Europe/Paris',
      serviceWorkers: 'block',
    });
    const page = await context.newPage();

    await page.clock.install({ time: new Date('2026-12-08T23:59:30.000Z') });
    await page.route('**/api/meteo/publique', (r) => r.fulfill({ status: 204 }));

    await page.goto(`${baseURL}/connexion`, { waitUntil: 'domcontentloaded' });
    await page.locator('#user-login').waitFor({ state: 'visible' });

    const clockBlock = page.getByTestId('connexion-clock-block');
    await expect(clockBlock).toHaveAttribute('aria-live', 'off');

    await expect(page.getByTestId('connexion-clock-weekday')).toHaveText('Mardi');
    await expect(page.getByTestId('connexion-clock-date')).toHaveText('8 décembre 2026');
    await expect(page.getByTestId('connexion-clock-time')).toHaveText('23:59');

    // Passage exact de minuit Africa/Dakar (+35 secondes)
    await page.clock.runFor(35_000);
    await expect(page.getByTestId('connexion-clock-weekday')).toHaveText('Mercredi');
    await expect(page.getByTestId('connexion-clock-date')).toHaveText('9 décembre 2026');
    await expect(page.getByTestId('connexion-clock-time')).toHaveText('00:00');

    // Changement à la minute suivante (+60 secondes)
    await page.clock.runFor(60_000);
    await expect(page.getByTestId('connexion-clock-time')).toHaveText('00:01');

    await context.close();
  });

  test('Météo en échec ou lente : seule la date s’affiche, aucun message d’erreur, connexion normale et style /changer-mot-de-passe identique', async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      serviceWorkers: 'block',
    });
    const page = await context.newPage();

    await page.route('**/api/meteo/publique', async (route) => {
      await route.fulfill({ status: 500, body: 'Server Error' });
    });

    await page.goto(`${baseURL}/connexion`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('connexion-clock-date')).toBeVisible();
    await expect(page.getByTestId('connexion-clock-time')).toBeVisible();
    await expect(page.getByTestId('connexion-weather')).toHaveCount(0);
    await expect(page.locator('[data-test="error-banner"]')).toHaveCount(0);

    // La connexion fonctionne normalement sans délai lié à la météo
    await page.locator('#user-login').fill('fatou.ndiaye@residenceblue.sn');
    await page.locator('#user-password').fill('ThiesTeranga2024!');
    await page.locator('#login-btn').click();
    await page.waitForURL('**/tableau-de-bord', { timeout: 20000 });
    await expect(page.getByTestId('connexion-bg-video')).toHaveCount(0);

    // Vérifier aussi le même style sur /changer-mot-de-passe pour un utilisateur mustChangePassword=true
    const tmpEmail = `e2e.pwd.${Date.now()}@residenceblue.sn`;
    execE2eNodeScript(`
      const argon2 = require('argon2');
      const { PrismaClient } = require('@prisma/client');
      const p = new PrismaClient();
      (async () => {
        const hash = await argon2.hash('Provisional2026!', { type: argon2.argon2id });
        await p.user.create({
          data: {
            email: ${JSON.stringify(tmpEmail)},
            fullName: 'E2E Must Change',
            role: 'RECEPTION',
            isActive: true,
            mustChangePassword: true,
            passwordHash: hash,
          },
        });
        await p.$disconnect();
      })();
    `);

    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    const page2 = await ctx2.newPage();
    try {
      await page2.goto(`${baseURL}/connexion`, { waitUntil: 'domcontentloaded' });
      await page2.locator('#user-login').fill(tmpEmail);
      await page2.locator('#user-password').fill('Provisional2026!');
      await page2.locator('#login-btn').click();
      await page2.waitForURL('**/changer-mot-de-passe', { timeout: 20000 });
      await expect(page2.getByTestId('auth-media-pane')).toBeVisible();
      await expect(page2.getByTestId('auth-form-pane')).toBeVisible();
      await expect(page2.getByTestId('connexion-clock-date')).toBeVisible();
    } finally {
      await ctx2.close();
      await context.close();
      execE2eNodeScript(`
        const { PrismaClient } = require('@prisma/client');
        const p = new PrismaClient();
        (async () => {
          await p.refreshToken.deleteMany({ where: { user: { email: ${JSON.stringify(tmpEmail)} } } }).catch(() => {});
          await p.user.deleteMany({ where: { email: ${JSON.stringify(tmpEmail)} } }).catch(() => {});
          await p.$disconnect();
        })();
      `);
    }
  });

  test('Contraste >= 4,5:1 des textes date, heure et météo sur la vidéo (début, milieu, fin)', async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      serviceWorkers: 'block',
    });
    const page = await context.newPage();

    await page.route('**/api/meteo/publique', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...SAMPLE_WEATHER_DAY, isDay: false }),
      });
    });

    await page.goto(`${baseURL}/connexion`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('connexion-bg-video')).toBeAttached({ timeout: 10000 });
    await expect(page.getByTestId('weather-svg-sun-night')).toBeVisible({ timeout: 10000 });

    for (const seekSec of [0, 4, 8]) {
      await page.evaluate((t) => {
        const v = document.querySelector('[data-testid="connexion-bg-video"]') as HTMLVideoElement | null;
        if (v && Number.isFinite(v.duration) && v.duration > 0) {
          v.currentTime = Math.min(t, Math.max(0, v.duration - 0.2));
        }
      }, seekSec);
      await page.waitForTimeout(100);

      // Échantillonnage pixel vidéo + voile (#030d17 à 80-95%) et couleur de texte réelle
      const checks = await page.evaluate(() => {
        const selectors = [
          '[data-testid="connexion-clock-weekday"]',
          '[data-testid="connexion-clock-date"]',
          '[data-testid="connexion-clock-time"]',
          '[data-testid="connexion-weather-temp"]',
          '[data-testid="connexion-weather-label"]',
          '[data-testid="connexion-weather-minmax"]',
          '[data-testid="toggle-video-pause-btn"]',
        ];
        const v = document.querySelector('[data-testid="connexion-bg-video"]') as HTMLVideoElement | null;
        let sampleRgb: [number, number, number] = [10, 37, 64];
        if (v && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
          const canvas = document.createElement('canvas');
          canvas.width = 16;
          canvas.height = 16;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(v, 0, Math.floor(v.videoHeight * 0.7), v.videoWidth, Math.floor(v.videoHeight * 0.3), 0, 0, 16, 16);
            const data = ctx.getImageData(0, 0, 16, 16).data;
            let maxLumRgb: [number, number, number] = [0, 0, 0];
            let maxSum = -1;
            for (let i = 0; i < data.length; i += 4) {
              const s = data[i] + data[i + 1] + data[i + 2];
              if (s > maxSum) {
                maxSum = s;
                maxLumRgb = [data[i], data[i + 1], data[i + 2]];
              }
            }
            // Voile inférieur sombre (from-[#030d17]/95 via-[#071c2c]/80) sur le pixel le plus clair
            const alpha = 0.8;
            sampleRgb = [
              Math.round(alpha * 7 + (1 - alpha) * maxLumRgb[0]),
              Math.round(alpha * 28 + (1 - alpha) * maxLumRgb[1]),
              Math.round(alpha * 44 + (1 - alpha) * maxLumRgb[2]),
            ];
          }
        }
        return {
          sampleRgb,
          items: selectors.map((sel) => {
            const el = document.querySelector(sel) as HTMLElement;
            return { sel, fg: getComputedStyle(el).color };
          }),
        };
      });

      for (const item of checks.items) {
        const fg = parseCssRgb(item.fg);
        expect(fg, `Couleur introuvable pour ${item.sel}`).not.toBeNull();
        const ratio = contrastRatio(fg!, checks.sampleRgb);
        expect(ratio, `Contraste < 4,5:1 à t=${seekSec}s pour ${item.sel}`).toBeGreaterThanOrEqual(4.5);
      }
    }

    await context.close();
  });

  test('Centrage vertical et horizontal de la carte (1920x1080, 1024x768, 360x800), 0 scroll horizontal et accès clavier mobile', async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      serviceWorkers: 'block',
    });
    const page = await context.newPage();

    await page.route('**/api/meteo/publique', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(SAMPLE_WEATHER_DAY),
      });
    });

    for (const vp of [
      { width: 1920, height: 1080 },
      { width: 1024, height: 768 },
      { width: 360, height: 800 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto(`${baseURL}/connexion`, { waitUntil: 'networkidle' });
      await page.locator('#user-login').waitFor({ state: 'visible' });

      const m = await page.evaluate(() => {
        const pane = document.querySelector('[data-testid="auth-form-pane"]') as HTMLElement;
        const card = document.querySelector('[data-testid="connexion-card"]') as HTMLElement;
        const pr = pane.getBoundingClientRect();
        const cr = card.getBoundingClientRect();
        return {
          sw: document.documentElement.scrollWidth,
          cw: document.documentElement.clientWidth,
          bodySw: document.body.scrollWidth,
          bodyCw: document.body.clientWidth,
          pane: { left: pr.left, top: pr.top, width: pr.width, height: pr.height, right: pr.right, bottom: pr.bottom },
          card: { left: cr.left, top: cr.top, width: cr.width, height: cr.height, right: cr.right, bottom: cr.bottom },
        };
      });

      expect(m.sw).toBeLessThanOrEqual(m.cw);
      expect(m.bodySw).toBeLessThanOrEqual(m.bodyCw);

      const paneCenterX = m.pane.left + m.pane.width / 2;
      const paneCenterY = m.pane.top + m.pane.height / 2;
      const cardCenterX = m.card.left + m.card.width / 2;
      const cardCenterY = m.card.top + m.card.height / 2;

      expect(Math.abs(cardCenterX - paneCenterX)).toBeLessThanOrEqual(4);
      expect(Math.abs(cardCenterY - paneCenterY)).toBeLessThanOrEqual(6);
      expect(m.card.left).toBeGreaterThanOrEqual(m.pane.left + 12);
      expect(m.card.right).toBeLessThanOrEqual(m.pane.right - 12);
    }

    // Mobile avec hauteur réduite (clavier virtuel) : pas de scroll horizontal et bouton accessible par défilement vertical
    await page.setViewportSize({ width: 360, height: 480 });
    await page.goto(`${baseURL}/connexion`, { waitUntil: 'networkidle' });
    await page.locator('#login-btn').scrollIntoViewIfNeeded();
    await expect(page.locator('#login-btn')).toBeVisible();
    const overflowShort = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
    }));
    expect(overflowShort.sw).toBeLessThanOrEqual(overflowShort.cw);

    await context.close();
  });
});

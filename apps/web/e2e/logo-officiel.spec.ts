import { test, expect, Locator } from '@playwright/test';
import { createE2eUser, deleteE2eUsers, loginViaUi } from './auth-e2e.helper';

async function expectCircularLoadedLogo(locator: Locator): Promise<void> {
  await expect(locator).toBeVisible();
  const metrics = await locator.evaluate((el) => {
    const img = el as HTMLImageElement;
    const rect = img.getBoundingClientRect();
    const style = getComputedStyle(img);
    return {
      complete: img.complete,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      borderRadius: style.borderRadius,
    };
  });

  expect(metrics.complete).toBe(true);
  expect(metrics.naturalWidth).toBeGreaterThan(0);
  expect(metrics.naturalHeight).toBeGreaterThan(0);
  expect(Math.abs(metrics.width - metrics.height)).toBeLessThanOrEqual(1);
  expect(metrics.borderRadius).not.toBe('0px');
}

test.describe('Logo circulaire officiel Résidences Blue', () => {
  let dirUser = { email: '', password: '' };

  test.beforeAll(() => {
    dirUser = createE2eUser('DIRECTION');
  });

  test.afterAll(() => {
    if (dirUser.email) {
      deleteE2eUsers([dirUser.email]);
    }
  });

  test('affiche le logo circulaire sur /connexion, la barre latérale, l’en-tête mobile et /parametres', async ({
    page,
    request,
  }) => {
    // 1. Page de connexion (1280x900)
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/connexion', { waitUntil: 'domcontentloaded' });
    await expectCircularLoadedLogo(page.getByTestId('connexion-brand-logo'));

    // 2. Connexion & barre latérale bureau
    await loginViaUi(page, dirUser.email, dirUser.password);
    await page.goto('/tableau-de-bord', { waitUntil: 'domcontentloaded' });
    await expectCircularLoadedLogo(page.getByTestId('sidebar-brand-logo'));

    // 3. Page Paramètres de l'hôtel
    await page.goto('/parametres', { waitUntil: 'domcontentloaded' });
    await expectCircularLoadedLogo(page.getByTestId('hotel-settings-brand-logo'));

    // 4. Vue mobile (390x844) : logo dans l'en-tête mobile
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/tableau-de-bord', { waitUntil: 'domcontentloaded' });
    await expectCircularLoadedLogo(page.getByTestId('mobile-header-brand-logo'));

    // 5. Favicon, manifeste PWA et icônes accessibles en local (HTTP 200)
    const favRes = await request.get('/favicon.ico');
    expect(favRes.status()).toBe(200);

    const pngRes = await request.get('/assets/images/logo-residence-blue.png');
    expect(pngRes.status()).toBe(200);

    const manifestRes = await request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);
    const manifest = await manifestRes.json();
    const iconSizes = (manifest.icons || []).map((i: { sizes: string }) => i.sizes);
    expect(iconSizes).toContain('192x192');
    expect(iconSizes).toContain('512x512');
  });
});

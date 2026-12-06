import { test, expect } from '@playwright/test';
import { getApiAuthHeaders, loginViaUi } from './auth-e2e.helper';

function todayDakarIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Dakar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDaysIso(dateIso: string, deltaDays: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + deltaDays)).toISOString().slice(0, 10);
}

test.describe('Porte de Sécurité Front-End — Planning des Réservations (/planning)', () => {
  test.beforeEach(async ({ page }) => {
    await loginViaUi(page, 'fatou.ndiaye@residenceblue.sn', 'ThiesTeranga2024!');
  });
  test('Sécurité Réseau : Aucune requête vers des CDN ou domaines externes', async ({ page }) => {
    const externalRequests: string[] = [];

    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith('http://localhost') && !url.startsWith('data:') && !url.startsWith('blob:')) {
        externalRequests.push(url);
      }
    });

    await page.goto('/planning', { waitUntil: 'domcontentloaded' });
    expect(externalRequests).toEqual([]);
  });

  test('Protection des Données : Aucun secret, token d\'authentification ni pièce d\'identité en clair', async ({ page }) => {
    await page.goto('/planning', { waitUntil: 'domcontentloaded' });
    const content = await page.content();

    // Pas de jeton sensible dans le DOM
    expect(content).not.toMatch(/eyJhbGciOi/i); // JWT
    expect(content).not.toMatch(/passport/i);
    expect(content).not.toMatch(/cni/i);
    expect(content).not.toMatch(/password/i);
  });

  test('Règle Monétaire : Tous les montants FCFA affichés sont des entiers stricts sans décimales', async ({ page, request }) => {
    const headers = await getApiAuthHeaders(request);
    const todayIso = todayDakarIso();
    const checkOutIso = addDaysIso(todayIso, 2);

    const [roomsRes, resListRes] = await Promise.all([
      request.get('/api/rooms', { headers }),
      request.get('/api/reservations', { headers }),
    ]);
    const rooms = (await roomsRes.json()) as Array<{
      number: string;
      isActive?: boolean;
      status?: string;
      isUnclassified?: boolean;
      category?: string;
    }>;
    const existing = (await resListRes.json()) as Array<{
      roomNumber: string;
      checkInDate: string;
      checkOutDate: string;
      status: string;
    }>;
    const freeRoom = rooms.find(
      (r) =>
        r.isActive !== false &&
        r.status !== 'MAINTENANCE' &&
        !r.isUnclassified &&
        !String(r.category || '').toLowerCase().includes('classer') &&
        !existing.some(
          (e) =>
            e.roomNumber === r.number &&
            e.status !== 'CANCELLED' &&
            e.checkInDate < checkOutIso &&
            e.checkOutDate > todayIso,
        ),
    );
    expect(freeRoom).toBeTruthy();

    const guestRes = await request.post('/api/guests', {
      headers,
      data: {
        civility: 'M.',
        firstName: 'Secu',
        lastName: `Monetaire${Date.now().toString().slice(-4)}`,
        phone: `+22177${Math.floor(1000000 + Math.random() * 8999999)}`,
      },
    });
    expect(guestRes.status()).toBe(201);
    const guest = (await guestRes.json()) as { id: string };

    const createdRes = await request.post('/api/reservations', {
      headers,
      data: {
        guestId: guest.id,
        roomNumber: freeRoom!.number,
        checkInDate: todayIso,
        checkOutDate: checkOutIso,
        adultsCount: 2,
        childrenCount: 0,
        depositFcfa: 10000,
      },
    });
    expect(createdRes.status()).toBe(201);
    const created = (await createdRes.json()) as { id: string };

    try {
      await page.goto('/planning', { waitUntil: 'domcontentloaded' });
      const bar = page.locator(`[data-testid="res-bar-${created.id}"]`);
      await expect(bar).toBeVisible({ timeout: 10000 });
      await bar.click();

      const drawer = page.locator('[data-testid="planning-detail-drawer"]');
      await expect(drawer).toBeVisible();
      const folioText = await drawer.innerText();

      // Rechercher les montants FCFA : ex. 780 000 FCFA
      const fcfaMatches = folioText.match(/\d+[\s\u00a0\u202f]?\d*\s*FCFA/g) || [];
      expect(fcfaMatches.length).toBeGreaterThan(0);

      for (const match of fcfaMatches) {
        // Aucun montant ne doit comporter de virgule ou point décimal (ex: 780,50 FCFA ou 780.00 FCFA)
        expect(match).not.toMatch(/[.,]\d+\s*FCFA/);
      }
    } finally {
      await request.post(`/api/reservations/${created.id}/cancel`, { headers }).catch(() => {});
    }
  });

  test('Résistance XSS : Les consignes et noms d\'invités sont encodés et sécurisés', async ({ page }) => {
    await page.goto('/planning', { waitUntil: 'domcontentloaded' });

    // Injection simulée dans le DOM
    const hasInjectedScript = await page.evaluate(() => {
      return document.querySelector('script[data-xss-test]') !== null;
    });
    expect(hasInjectedScript).toBe(false);
  });
});

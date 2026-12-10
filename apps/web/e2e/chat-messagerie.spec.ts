import { BrowserContext, expect, Page, test } from '@playwright/test';
import { createE2eUser, deleteE2eUsers, loginViaUi } from './auth-e2e.helper';
import { execE2eNodeScript } from './e2e-db.helper';

function cleanupChatMessages(): void {
  execE2eNodeScript(`
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient();
    (async () => {
      await p.chatMessage.deleteMany({
        where: {
          sender: {
            email: { startsWith: 'e2e.' }
          }
        }
      });
      await p.$disconnect();
    })();
  `);
}

async function installMediaRecorderMock(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const fakeStream = {
      getTracks: () => [{ stop: () => {} }],
    };
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => fakeStream,
      },
    });

    class MockMediaRecorder {
      state = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable: ((evt: any) => void) | null = null;
      onstop: (() => void) | null = null;

      static isTypeSupported(mime: string): boolean {
        return mime === 'audio/webm' || mime === 'audio/mp4';
      }

      constructor(_stream: any, options?: { mimeType?: string }) {
        if (options?.mimeType) {
          this.mimeType = options.mimeType;
        }
      }

      start(): void {
        this.state = 'recording';
      }

      stop(): void {
        if (this.state === 'inactive') return;
        this.state = 'inactive';
        const blob = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x6d, 0x6f, 0x63, 0x6b])], {
          type: this.mimeType,
        });
        if (typeof this.ondataavailable === 'function') {
          this.ondataavailable({ data: blob });
        }
        if (typeof this.onstop === 'function') {
          this.onstop();
        }
      }
    }

    (window as any).MediaRecorder = MockMediaRecorder;
  });
}

test.describe('Messagerie interne (Texte, Vocal, SSE & Sécurité)', () => {
  const createdEmails: string[] = [];

  test.afterAll(() => {
    cleanupChatMessages();
    deleteE2eUsers(createdEmails);
  });

  test('menu "Messagerie" juste avant "Paramètres", temps réel SSE texte + vocal entre Direction et Réception, blocage Cuisinier', async ({
    browser,
  }) => {
    const dirUser = createE2eUser('DIRECTION');
    const recUser = createE2eUser('RECEPTION');
    const cookUser = createE2eUser('CUISINIER');
    createdEmails.push(dirUser.email, recUser.email, cookUser.email);

    const dirContext: BrowserContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const recContext: BrowserContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });

    const dirPage = await dirContext.newPage();
    const recPage = await recContext.newPage();
    await installMediaRecorderMock(recPage);

    try {
      await loginViaUi(dirPage, dirUser.email, dirUser.password);
      await loginViaUi(recPage, recUser.email, recUser.password);

      // 1. Vérifie dans le menu latéral de la Direction que "Messagerie" est juste avant "Paramètres"
      const navOrder = await dirPage.evaluate(() => {
        const aside = document.querySelector('aside');
        if (!aside) return [];
        return Array.from(aside.querySelectorAll('a'))
          .map((a) => a.textContent?.trim() || '')
          .filter(Boolean);
      });
      const msgIdx = navOrder.findIndex((txt) => txt.includes('Messagerie'));
      const paramIdx = navOrder.findIndex((txt) => txt.includes('Paramètres'));
      expect(msgIdx).toBeGreaterThan(-1);
      expect(paramIdx).toBeGreaterThan(-1);
      expect(msgIdx).toBe(paramIdx - 1);

      // 2. Ouvre /messagerie des deux côtés et attend SSE "En direct"
      await dirPage.locator('a[href="/messagerie"]').first().click();
      await recPage.locator('a[href="/messagerie"]').first().click();

      await expect(dirPage.getByTestId('chat-live-badge')).toBeVisible({ timeout: 15000 });
      await expect(recPage.getByTestId('chat-live-badge')).toBeVisible({ timeout: 15000 });

      // 3. La Direction envoie "Bonjour" -> la Réception le reçoit en temps réel
      const uniqueGreeting = `Bonjour-${Date.now()}`;
      await dirPage.getByTestId('chat-text-input').fill(uniqueGreeting);
      await dirPage.getByTestId('chat-send-btn').click();

      await expect(dirPage.getByTestId('chat-messages-list')).toContainText(uniqueGreeting, {
        timeout: 10000,
      });
      await expect(recPage.getByTestId('chat-messages-list')).toContainText(uniqueGreeting, {
        timeout: 15000,
      });

      // 4. La Réception clique sur le micro, vérifie l'indicateur et envoie le vocal mocké -> Direction voit <audio>
      await recPage.getByTestId('chat-mic-btn').click();
      await expect(recPage.getByTestId('chat-recording-indicator')).toContainText(
        "En train d'enregistrer...",
      );
      await expect(recPage.getByTestId('chat-recording-cancel')).toBeVisible();
      await recPage.getByTestId('chat-recording-send').click();

      await expect(recPage.getByTestId('chat-audio-player').first()).toBeVisible({
        timeout: 15000,
      });
      await expect(dirPage.getByTestId('chat-audio-player').first()).toBeVisible({
        timeout: 15000,
      });

      // 5. Un utilisateur CUISINIER ne voit pas l'entrée Messagerie et est redirigé hors de /messagerie (+ 403 API)
      const cookContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const cookPage = await cookContext.newPage();
      try {
        await cookPage.goto('/connexion', { waitUntil: 'domcontentloaded' });
        await cookPage.locator('#user-login').fill(cookUser.email);
        await cookPage.locator('#user-password').fill(cookUser.password);
        await cookPage.locator('#login-btn').click();
        await cookPage.waitForURL('**/cuisine', { timeout: 45000, waitUntil: 'domcontentloaded' });
        await expect(cookPage.locator('a[href="/messagerie"]')).toHaveCount(0);
        await cookPage.goto('/messagerie', { waitUntil: 'domcontentloaded' });
        await cookPage.waitForURL('**/cuisine', { timeout: 15000, waitUntil: 'domcontentloaded' });
        await expect(cookPage.getByTestId('chat-composer')).toHaveCount(0);
      } finally {
        await cookContext.close();
      }
    } finally {
      await dirContext.close();
      await recContext.close();
    }
  });

  test('responsive mobile 360px sans scroll horizontal et champ de saisie toujours visible en bas', async ({
    browser,
  }) => {
    const recUser = createE2eUser('RECEPTION');
    createdEmails.push(recUser.email);

    const mobileContext = await browser.newContext({
      viewport: { width: 360, height: 640 },
    });
    const page = await mobileContext.newPage();

    try {
      await loginViaUi(page, recUser.email, recUser.password);
      await page.goto('/messagerie', { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('chat-page-root')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('chat-composer')).toBeVisible();
      await expect(page.getByTestId('chat-text-input')).toBeVisible();

      const layoutMetrics = await page.evaluate(() => {
        const composer = document.querySelector('[data-testid="chat-composer"]');
        const input = document.querySelector('[data-testid="chat-text-input"]');
        const composerRect = composer?.getBoundingClientRect();
        const inputRect = input?.getBoundingClientRect();
        return {
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          composerBottom: composerRect?.bottom ?? 0,
          inputBottom: inputRect?.bottom ?? 0,
          inputTop: inputRect?.top ?? 0,
        };
      });

      expect(layoutMetrics.scrollWidth).toBeLessThanOrEqual(layoutMetrics.innerWidth);
      expect(layoutMetrics.composerBottom).toBeLessThanOrEqual(layoutMetrics.innerHeight);
      expect(layoutMetrics.inputTop).toBeGreaterThan(0);
      expect(layoutMetrics.inputBottom).toBeLessThanOrEqual(layoutMetrics.innerHeight);
    } finally {
      await mobileContext.close();
    }
  });
});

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
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
          const ctx = new AudioCtx();
          if (ctx.state === 'suspended') {
            await ctx.resume();
          }
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          gain.gain.value = 0.05;
          osc.frequency.value = 440;
          const dest = ctx.createMediaStreamDestination();
          osc.connect(gain);
          gain.connect(dest);
          osc.start();
          (dest.stream as any).__ctx = ctx;
          (dest.stream as any).__osc = osc;
          const origGetTracks = dest.stream.getTracks.bind(dest.stream);
          dest.stream.getTracks = () =>
            origGetTracks().map((track) => {
              const origStop = track.stop.bind(track);
              track.stop = () => {
                try {
                  osc.stop();
                  void ctx.close();
                } catch {
                  // ignorer
                }
                origStop();
              };
              return track;
            });
          return dest.stream;
        },
      },
    });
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
    const cspErrors: string[] = [];
    for (const p of [dirPage, recPage]) {
      p.on('console', (msg) => {
        if (msg.type() === 'error' && /Content Security Policy|Refused to load media/i.test(msg.text())) {
          cspErrors.push(msg.text());
        }
      });
    }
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

      // 4. La Réception clique sur le micro, enregistre un vrai flux WebAudio, et envoie -> Direction lit le vocal sans erreur CSP
      await recPage.getByTestId('chat-mic-btn').click();
      await expect(recPage.getByTestId('chat-recording-indicator')).toContainText(
        "En train d'enregistrer...",
      );
      await expect(recPage.getByTestId('chat-recording-cancel')).toBeVisible();
      await recPage.waitForTimeout(700);
      await recPage.getByTestId('chat-recording-send').click();

      await expect(recPage.getByTestId('chat-audio-player').first()).toBeVisible({
        timeout: 15000,
      });
      const dirAudio = dirPage.getByTestId('chat-audio-player').first();
      await expect(dirAudio).toBeVisible({ timeout: 15000 });

      const playbackResult = await dirAudio.evaluate(async (el: HTMLAudioElement) => {
        if (el.readyState < 1) {
          await new Promise<void>((resolve) => {
            const done = () => resolve();
            el.addEventListener('loadedmetadata', done, { once: true });
            el.addEventListener('canplay', done, { once: true });
            el.addEventListener('error', done, { once: true });
            setTimeout(done, 4000);
          });
        }
        try {
          await el.play();
        } catch (err: any) {
          return {
            ok: false,
            playError: err?.message || String(err),
            mediaError: el.error?.code ?? null,
            readyState: el.readyState,
            src: el.currentSrc || el.src,
          };
        }
        return {
          ok: el.error === null && !el.paused,
          playError: null,
          mediaError: el.error?.code ?? null,
          readyState: el.readyState,
          src: el.currentSrc || el.src,
        };
      });
      expect(cspErrors).toEqual([]);
      expect(playbackResult.mediaError).toBeNull();
      expect(playbackResult.readyState).toBeGreaterThanOrEqual(1);
      expect(playbackResult.ok).toBe(true);

      // 5. La Direction sélectionne son message "Bonjour-..." et le supprime -> disparaît en temps réel des deux écrans
      const dirGreetingBubble = dirPage
        .locator('[data-testid^="chat-bubble-"]', { hasText: uniqueGreeting })
        .first();
      await dirGreetingBubble.click();
      await expect(dirPage.getByTestId('chat-selection-bar')).toBeVisible();
      await dirPage.getByTestId('chat-delete-selected-btn').click();

      await expect(dirPage.getByTestId('chat-messages-list')).not.toContainText(uniqueGreeting, {
        timeout: 10000,
      });
      await expect(recPage.getByTestId('chat-messages-list')).not.toContainText(uniqueGreeting, {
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

import { Injectable, computed, effect, inject, signal } from '@angular/core';
import {
  ChatMessageDto,
  ChatMessagesListResponse,
  ChatStreamEvent,
  Role,
  normalizeLegacyRole,
} from '@residence-blue/shared';
import { AuthService } from '../../core/services/auth.service';
import { NetworkService } from '../../core/offline/network.service';
import { OutboxService } from '../../core/offline/outbox.service';
import { playNotificationChime } from '../../core/utils/alert-audio.util';

const CHAT_CACHE_DB = 'residence_blue_chat_cache';
const MAX_CACHED_MESSAGES = 50;

interface CachedChatPayload {
  userId: string;
  items: ChatMessageDto[];
  updatedAt: number;
}

@Injectable({
  providedIn: 'root',
})
export class ChatService {
  private readonly authService = inject(AuthService, { optional: true });
  private readonly network = inject(NetworkService, { optional: true });
  private readonly outbox = inject(OutboxService, { optional: true });

  private sseAbort: AbortController | null = null;
  private sseReconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private lastEventId: number | null = null;
  private activeUserId: string | null = null;
  private readonly audioUrlCache = new Map<string, string>();
  private readonly audioUrlInFlight = new Map<string, Promise<string | null>>();

  readonly messages = signal<ChatMessageDto[]>([]);
  readonly unreadCount = signal<number>(0);
  readonly sseConnected = signal<boolean>(false);
  readonly loading = signal<boolean>(false);
  readonly sending = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly isChatOpen = signal<boolean>(false);
  readonly audioBlobUrls = signal<Record<string, string>>({});

  readonly canAccessChat = computed<boolean>(() => {
    const user = this.authService?.currentUser();
    if (!user || user.mustChangePassword) return false;
    if (this.authService?.isDirector()) return true;
    const role = normalizeLegacyRole(user.role);
    return role === Role.DIRECTION || role === Role.RECEPTION;
  });

  constructor() {
    effect(
      () => {
        const user = this.authService?.currentUser() ?? null;
        const canAccess = this.canAccessChat();
        if (!user || !canAccess) {
          this.resetSessionState();
          return;
        }
        if (this.activeUserId !== user.id) {
          this.resetSessionState();
          this.activeUserId = user.id;
          void this.initForUser(user.id);
        }
      },
      { allowSignalWrites: true },
    );

    if (typeof window !== 'undefined') {
      window.addEventListener('outbox-synced', () => {
        if (this.canAccessChat()) {
          void this.loadMessages();
        }
      });
    }
  }

  private isChatSoundEnabled(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      return (
        window.localStorage.getItem('rb_room_alert_sound_enabled') !== 'false' &&
        window.localStorage.getItem('residence_blue_room_alerts_sound') !== '0'
      );
    } catch {
      return true;
    }
  }

  private isOnline(): boolean {
    return this.network ? this.network.isOnline() : true;
  }

  private authHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      ...(this.authService?.getAuthHeaders() ?? {}),
      ...(extra || {}),
    };
  }

  private async apiFetch(url: string, init: RequestInit): Promise<Response> {
    if (this.authService && typeof this.authService.authenticatedFetch === 'function') {
      return this.authService.authenticatedFetch(url, init);
    }
    return fetch(url, { credentials: 'include', ...init });
  }

  private async initForUser(userId: string): Promise<void> {
    const cached = await this.readCache(userId);
    if (cached?.items?.length && this.messages().length === 0) {
      this.messages.set(cached.items);
      void this.preloadAudioForMessages(cached.items);
    }
    await this.refreshUnreadCount();
    this.connectStream();
  }

  setChatOpen(open: boolean): void {
    this.isChatOpen.set(open);
    if (open) {
      this.unreadCount.set(0);
    }
  }

  clearError(): void {
    this.errorMessage.set(null);
  }

  resetSessionState(): void {
    this.activeUserId = null;
    this.lastEventId = null;
    this.messages.set([]);
    this.unreadCount.set(0);
    this.errorMessage.set(null);
    this.stopStream();
    this.revokeAllAudioUrls();
  }

  stopStream(): void {
    if (this.sseReconnectTimer) {
      clearTimeout(this.sseReconnectTimer);
      this.sseReconnectTimer = null;
    }
    this.sseAbort?.abort();
    this.sseAbort = null;
    this.sseConnected.set(false);
  }

  async refreshUnreadCount(): Promise<void> {
    if (!this.canAccessChat() || !this.isOnline() || typeof fetch === 'undefined') return;
    try {
      const res = await this.apiFetch('/api/chat/unread-count', {
        method: 'GET',
        headers: this.authHeaders(),
      });
      if (res.ok) {
        const data = (await res.json()) as { unreadCount?: number };
        this.unreadCount.set(this.isChatOpen() ? 0 : Math.max(0, Number(data.unreadCount) || 0));
      }
    } catch {
      // Conservation du compteur local hors ligne
    }
  }

  async loadMessages(): Promise<void> {
    if (!this.canAccessChat()) return;
    if (!this.isOnline() || typeof fetch === 'undefined') {
      const uid = this.authService?.currentUser()?.id;
      if (uid) {
        const cached = await this.readCache(uid);
        if (cached?.items) {
          this.messages.set(cached.items);
        }
      }
      return;
    }

    this.loading.set(true);
    try {
      const res = await this.apiFetch('/api/chat/messages', {
        method: 'GET',
        headers: this.authHeaders(),
      });
      if (!res.ok) {
        this.errorMessage.set(await this.extractError(res, 'Impossible de charger la messagerie.'));
        return;
      }
      const data = (await res.json()) as ChatMessagesListResponse;
      const serverItems = Array.isArray(data.items) ? data.items : [];
      const offlinePending = this.messages().filter((m) => m.pendingOffline);
      const merged = this.mergeAndSortMessages(serverItems, offlinePending);
      this.messages.set(merged);
      this.unreadCount.set(Math.max(0, Number(data.unreadCount) || 0));
      const uid = this.authService?.currentUser()?.id;
      if (uid) {
        void this.writeCache(uid, serverItems);
      }
      void this.preloadAudioForMessages(merged);
    } catch {
      this.errorMessage.set('Erreur réseau lors du chargement des messages.');
    } finally {
      this.loading.set(false);
    }
  }

  async sendTextMessage(rawContent: string): Promise<boolean> {
    if (!this.canAccessChat()) return false;
    const content = rawContent.trim();
    if (!content) return false;

    const currentUser = this.authService?.currentUser();
    if (!currentUser) return false;

    this.clearError();
    const idempotencyKey = this.generateUuid();

    if (!this.isOnline()) {
      const pendingMsg: ChatMessageDto = {
        id: idempotencyKey,
        senderId: currentUser.id,
        senderName: currentUser.fullName || currentUser.email,
        senderRole: normalizeLegacyRole(currentUser.role),
        receiverId: null,
        content,
        type: 'TEXT',
        audioUrl: null,
        isRead: false,
        createdAt: new Date().toISOString(),
        pendingOffline: true,
      };
      this.messages.update((prev) => [...prev, pendingMsg]);
      if (this.outbox) {
        await this.outbox.enqueue('CHAT_SEND_TEXT', '/api/chat/messages', { content }, idempotencyKey);
      }
      return true;
    }

    this.sending.set(true);
    try {
      const res = await this.apiFetch('/api/chat/messages', {
        method: 'POST',
        headers: this.authHeaders({
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        }),
        body: JSON.stringify({ content }),
      });
      if (!res.ok) {
        this.errorMessage.set(await this.extractError(res, "Impossible d'envoyer le message."));
        return false;
      }
      const saved = (await res.json()) as ChatMessageDto;
      this.appendMessage(saved);
      return true;
    } catch {
      this.errorMessage.set("Erreur réseau lors de l'envoi du message.");
      return false;
    } finally {
      this.sending.set(false);
    }
  }

  async uploadAudioMessage(blob: Blob, mimeType?: string): Promise<boolean> {
    if (!this.canAccessChat()) return false;
    if (!this.isOnline()) {
      this.errorMessage.set("L'envoi de messages vocaux nécessite une connexion réseau.");
      return false;
    }

    this.clearError();
    this.sending.set(true);
    try {
      const resolvedMime = (mimeType || blob.type || 'audio/webm').split(';')[0].trim().toLowerCase();
      const safeMime = resolvedMime === 'audio/mp4' ? 'audio/mp4' : 'audio/webm';
      const ext = safeMime === 'audio/mp4' ? 'm4a' : 'webm';
      const file = new File([blob], `vocal.${ext}`, { type: safeMime });
      const formData = new FormData();
      formData.append('audio', file, `vocal.${ext}`);

      const res = await this.apiFetch('/api/chat/upload-audio', {
        method: 'POST',
        headers: this.authHeaders(),
        body: formData,
      });
      if (!res.ok) {
        this.errorMessage.set(await this.extractError(res, "Impossible d'envoyer le message vocal."));
        return false;
      }
      const data = (await res.json()) as { message?: ChatMessageDto; audioUrl?: string };
      if (data.message) {
        if (data.message.audioUrl) {
          const objectUrl = URL.createObjectURL(blob);
          this.setAudioObjectUrl(data.message.audioUrl, objectUrl);
        }
        this.appendMessage(data.message);
      }
      return true;
    } catch {
      this.errorMessage.set("Erreur réseau lors de l'envoi du message vocal.");
      return false;
    } finally {
      this.sending.set(false);
    }
  }

  canDeleteMessage(msg: ChatMessageDto): boolean {
    const user = this.authService?.currentUser();
    if (!user || !this.canAccessChat()) return false;
    if (msg.pendingOffline) return true;
    if (this.authService?.isDirector()) return true;
    return msg.senderId === user.id;
  }

  async deleteMessage(messageId: string): Promise<boolean> {
    if (!this.canAccessChat()) return false;
    const target = this.messages().find((m) => m.id === messageId);
    if (!target || !this.canDeleteMessage(target)) {
      return false;
    }

    if (target.pendingOffline) {
      this.removeLocalMessage(messageId);
      return true;
    }

    if (!this.isOnline()) {
      this.errorMessage.set('La suppression d’un message nécessite une connexion réseau.');
      return false;
    }

    this.clearError();
    this.sending.set(true);
    try {
      const res = await this.apiFetch(`/api/chat/messages/${encodeURIComponent(messageId)}`, {
        method: 'DELETE',
        headers: this.authHeaders(),
      });
      if (!res.ok) {
        this.errorMessage.set(await this.extractError(res, 'Impossible de supprimer ce message.'));
        return false;
      }
      this.removeLocalMessage(messageId);
      return true;
    } catch {
      this.errorMessage.set('Erreur réseau lors de la suppression du message.');
      return false;
    } finally {
      this.sending.set(false);
    }
  }

  connectStream(): void {
    this.sseAbort?.abort();
    this.sseAbort = null;
    if (!this.canAccessChat() || !this.isOnline() || typeof fetch === 'undefined') {
      return;
    }
    if (this.authService && !this.authService.isAuthenticated()) return;

    const controller = new AbortController();
    this.sseAbort = controller;

    const connectLoop = async () => {
      if (controller.signal.aborted) return;
      try {
        const headers: Record<string, string> = {
          Accept: 'text/event-stream',
          ...this.authHeaders(),
        };
        if (this.lastEventId !== null) {
          headers['Last-Event-ID'] = String(this.lastEventId);
        }
        const res = await fetch('/api/chat/stream', {
          method: 'GET',
          credentials: 'include',
          headers,
          signal: controller.signal,
        });
        if (res.status === 401 || res.status === 403) {
          this.sseConnected.set(false);
          return;
        }
        if (!res.ok || !res.body) {
          this.sseConnected.set(false);
          this.scheduleReconnect(controller, connectLoop);
          return;
        }

        this.sseConnected.set(true);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!controller.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            const idMatch = frame.match(/^id:\s*(\d+)/m);
            if (idMatch) {
              const parsedId = Number(idMatch[1]);
              if (!Number.isNaN(parsedId)) {
                this.lastEventId = parsedId;
              }
            }
            const dataMatch = frame.match(/^data:\s*(.+)$/m);
            if (!dataMatch) continue;
            try {
              const evt = JSON.parse(dataMatch[1]) as ChatStreamEvent;
              if (typeof evt.eventId === 'number') {
                this.lastEventId = evt.eventId;
              }
              this.applyStreamEvent(evt);
            } catch {
              // Trame SSE ignorée
            }
          }
        }
      } catch {
        // Reconnexion auto
      } finally {
        if (this.sseAbort === controller && !controller.signal.aborted) {
          this.sseConnected.set(false);
          this.scheduleReconnect(controller, connectLoop);
        }
      }
    };

    void connectLoop();
  }

  private scheduleReconnect(controller: AbortController, retryFn: () => Promise<void>): void {
    if (controller.signal.aborted) return;
    if (this.sseReconnectTimer) clearTimeout(this.sseReconnectTimer);
    this.sseReconnectTimer = setTimeout(() => {
      if (!controller.signal.aborted && this.sseAbort === controller) {
        void retryFn();
      }
    }, 3000);
  }

  applyStreamEvent(evt: ChatStreamEvent): void {
    if (evt.type === 'MESSAGE_CREATED' && evt.message) {
      const msg = evt.message;
      const alreadyExists = this.messages().some((m) => m.id === msg.id);
      this.appendMessage(msg);
      const currentUserId = this.authService?.currentUser()?.id;
      if (!alreadyExists && msg.senderId !== currentUserId) {
        if (!this.isChatOpen()) {
          this.unreadCount.update((c) => c + 1);
        }
        if (this.isChatSoundEnabled() && typeof window !== 'undefined') {
          playNotificationChime('CHAT');
        }
      }
      if (msg.type === 'AUDIO' && msg.audioUrl) {
        void this.ensureAudioObjectUrl(msg.audioUrl);
      }
    } else if (evt.type === 'MESSAGES_READ' && Array.isArray(evt.messageIds)) {
      const ids = new Set(evt.messageIds);
      this.messages.update((prev) =>
        prev.map((m) => (ids.has(m.id) ? { ...m, isRead: true } : m)),
      );
    } else if (evt.type === 'MESSAGE_DELETED' && evt.deletedMessageId) {
      this.removeLocalMessage(evt.deletedMessageId);
    }
  }

  private removeLocalMessage(messageId: string): void {
    const existing = this.messages().find((m) => m.id === messageId);
    if (existing?.audioUrl) {
      const cachedUrl = this.audioUrlCache.get(existing.audioUrl);
      if (cachedUrl) {
        try {
          URL.revokeObjectURL(cachedUrl);
        } catch {
          // Ignorer
        }
        this.audioUrlCache.delete(existing.audioUrl);
      }
      this.audioBlobUrls.update((curr) => {
        if (!existing.audioUrl || !(existing.audioUrl in curr)) return curr;
        const copy = { ...curr };
        delete copy[existing.audioUrl];
        return copy;
      });
    }

    this.messages.update((prev) => prev.filter((m) => m.id !== messageId));
    const uid = this.authService?.currentUser()?.id;
    if (uid) {
      void this.writeCache(uid, this.messages().filter((m) => !m.pendingOffline));
    }
  }

  private appendMessage(msg: ChatMessageDto): void {
    this.messages.update((prev) => {
      const withoutDup = prev.filter((m) => m.id !== msg.id && !(m.pendingOffline && m.content === msg.content));
      const next = [...withoutDup, msg].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      );
      return next.slice(-MAX_CACHED_MESSAGES);
    });
    const uid = this.authService?.currentUser()?.id;
    if (uid) {
      void this.writeCache(uid, this.messages().filter((m) => !m.pendingOffline));
    }
    if (msg.type === 'AUDIO' && msg.audioUrl) {
      void this.ensureAudioObjectUrl(msg.audioUrl);
    }
  }

  private mergeAndSortMessages(a: ChatMessageDto[], b: ChatMessageDto[]): ChatMessageDto[] {
    const map = new Map<string, ChatMessageDto>();
    for (const item of [...a, ...b]) {
      map.set(item.id, item);
    }
    return Array.from(map.values())
      .sort((x, y) => new Date(x.createdAt).getTime() - new Date(y.createdAt).getTime())
      .slice(-MAX_CACHED_MESSAGES);
  }

  async ensureAudioObjectUrl(audioUrl: string): Promise<string | null> {
    if (!audioUrl) return null;
    const cached = this.audioUrlCache.get(audioUrl);
    if (cached) return cached;

    const pending = this.audioUrlInFlight.get(audioUrl);
    if (pending) return pending;

    const task = (async () => {
      try {
        const res = await this.apiFetch(audioUrl, {
          method: 'GET',
          headers: this.authHeaders(),
        });
        if (!res.ok) return null;
        const rawBlob = await res.blob();
        const fallbackMime = audioUrl.toLowerCase().endsWith('.m4a') ? 'audio/mp4' : 'audio/webm';
        const blob =
          rawBlob.type && rawBlob.type !== 'application/octet-stream'
            ? rawBlob
            : new Blob([rawBlob], { type: fallbackMime });
        const objectUrl = URL.createObjectURL(blob);
        this.setAudioObjectUrl(audioUrl, objectUrl);
        return objectUrl;
      } catch {
        return null;
      } finally {
        this.audioUrlInFlight.delete(audioUrl);
      }
    })();

    this.audioUrlInFlight.set(audioUrl, task);
    return task;
  }

  private setAudioObjectUrl(audioUrl: string, objectUrl: string): void {
    const old = this.audioUrlCache.get(audioUrl);
    if (old && old !== objectUrl) {
      URL.revokeObjectURL(old);
    }
    this.audioUrlCache.set(audioUrl, objectUrl);
    this.audioBlobUrls.update((curr) => ({ ...curr, [audioUrl]: objectUrl }));
  }

  private async preloadAudioForMessages(items: ChatMessageDto[]): Promise<void> {
    for (const item of items) {
      if (item.type === 'AUDIO' && item.audioUrl && !this.audioUrlCache.has(item.audioUrl)) {
        void this.ensureAudioObjectUrl(item.audioUrl);
      }
    }
  }

  private revokeAllAudioUrls(): void {
    for (const url of this.audioUrlCache.values()) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignorer
      }
    }
    this.audioUrlCache.clear();
    this.audioUrlInFlight.clear();
    this.audioBlobUrls.set({});
  }

  private async extractError(res: Response, fallback: string): Promise<string> {
    try {
      const body = await res.json();
      if (Array.isArray(body?.message)) return body.message.join(' • ');
      if (typeof body?.message === 'string' && body.message.trim()) return body.message;
    } catch {
      // Ignorer
    }
    return fallback;
  }

  private generateUuid(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  private async openCacheDb(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === 'undefined') return null;
    return new Promise((resolve) => {
      try {
        const req = indexedDB.open(CHAT_CACHE_DB, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('messages')) {
            db.createObjectStore('messages', { keyPath: 'userId' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  private async readCache(userId: string): Promise<CachedChatPayload | null> {
    const db = await this.openCacheDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction('messages', 'readonly');
        const req = tx.objectStore('messages').get(userId);
        req.onsuccess = () => {
          db.close();
          resolve((req.result as CachedChatPayload) ?? null);
        };
        req.onerror = () => {
          db.close();
          resolve(null);
        };
      } catch {
        db.close();
        resolve(null);
      }
    });
  }

  private async writeCache(userId: string, items: ChatMessageDto[]): Promise<void> {
    const db = await this.openCacheDb();
    if (!db) return;
    const payload: CachedChatPayload = {
      userId,
      items: items.slice(-MAX_CACHED_MESSAGES),
      updatedAt: Date.now(),
    };
    try {
      const tx = db.transaction('messages', 'readwrite');
      tx.objectStore('messages').put(payload);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
    }
  }
}

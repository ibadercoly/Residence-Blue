import { signal } from '@angular/core';
import { Role } from '@residence-blue/shared';
import * as alertAudio from '../../core/utils/alert-audio.util';
import { ChatService } from './chat.service';

describe('ChatService (Web Unit)', () => {
  let service: ChatService;
  let onlineSignal = signal(true);
  let roleSignal = signal<Role | null>(Role.RECEPTION);
  let currentUserSignal = signal<any>({
    id: 'user-rec-1',
    email: 'reception@residenceblue.sn',
    fullName: 'Assistant Réception',
    role: Role.RECEPTION,
    mustChangePassword: false,
  });
  let mockOutbox: { enqueue: jest.Mock };
  let fetchMock: jest.Mock;

  beforeEach(() => {
    onlineSignal = signal(true);
    roleSignal = signal<Role | null>(Role.RECEPTION);
    currentUserSignal = signal<any>({
      id: 'user-rec-1',
      email: 'reception@residenceblue.sn',
      fullName: 'Assistant Réception',
      role: Role.RECEPTION,
      mustChangePassword: false,
    });
    mockOutbox = {
      enqueue: jest.fn(async () => 'outbox-1'),
    };
    fetchMock = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ unreadCount: 0 }),
    }));
    (global as any).fetch = fetchMock;

    service = new ChatService();
    (service as any).authService = {
      currentUser: currentUserSignal,
      currentRole: roleSignal,
      isDirector: () => roleSignal() === Role.DIRECTION,
      isAuthenticated: () => Boolean(currentUserSignal()),
      getAuthHeaders: () => ({ Authorization: 'Bearer test-token' }),
      authenticatedFetch: (url: string, init: RequestInit) => fetchMock(url, init),
    };
    (service as any).network = {
      isOnline: onlineSignal,
    };
    (service as any).outbox = mockOutbox;
  });

  afterEach(() => {
    service.stopStream();
    jest.restoreAllMocks();
  });

  it('autorise DIRECTION et RECEPTION mais refuse CUISINIER et MAINTENANCE', () => {
    expect(service.canAccessChat()).toBe(true);

    roleSignal.set(Role.CUISINIER);
    currentUserSignal.set({
      id: 'user-cook-1',
      email: 'cuisine@residenceblue.sn',
      fullName: 'Cuisinier',
      role: Role.CUISINIER,
      mustChangePassword: false,
    });
    expect(service.canAccessChat()).toBe(false);

    roleSignal.set(Role.MAINTENANCE);
    currentUserSignal.set({
      id: 'user-maint-1',
      email: 'maint@residenceblue.sn',
      fullName: 'Maintenance',
      role: Role.MAINTENANCE,
      mustChangePassword: false,
    });
    expect(service.canAccessChat()).toBe(false);
  });

  it('met en file d’attente (outbox) hors ligne et incrémente le compteur non lu sur SSE quand le chat est fermé', async () => {
    service.setChatOpen(false);
    onlineSignal.set(false);

    const queued = await service.sendTextMessage('Message hors ligne');
    expect(queued).toBe(true);
    expect(mockOutbox.enqueue).toHaveBeenCalledTimes(1);
    expect(
      service.messages().some((m) => m.pendingOffline && m.content === 'Message hors ligne'),
    ).toBe(true);

    service.applyStreamEvent({
      eventId: 10,
      type: 'MESSAGE_CREATED',
      timestamp: new Date().toISOString(),
      message: {
        id: 'sse-msg-1',
        senderId: 'user-dir-1',
        senderName: 'Directrice',
        senderRole: 'DIRECTION',
        receiverId: null,
        content: 'Bien reçu',
        type: 'TEXT',
        audioUrl: null,
        isRead: false,
        createdAt: new Date().toISOString(),
      },
    });
    expect(service.unreadCount()).toBe(1);
    expect(service.messages().some((m) => m.id === 'sse-msg-1')).toBe(true);

    // Événement SSE MESSAGE_DELETED retire le message instantanément
    service.applyStreamEvent({
      eventId: 11,
      type: 'MESSAGE_DELETED',
      deletedMessageId: 'sse-msg-1',
      timestamp: new Date().toISOString(),
    });
    expect(service.messages().some((m) => m.id === 'sse-msg-1')).toBe(false);
  });

  it('autorise la suppression de ses propres messages ou pour Direction, mais pas ceux d’un autre pour Réception', async () => {
    const recService = new ChatService();
    const ownMsg: any = {
      id: 'm-own',
      senderId: 'user-rec-1',
      senderName: 'Assistant',
      senderRole: 'RECEPTION',
      receiverId: null,
      content: 'Mon message',
      type: 'TEXT',
      audioUrl: null,
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    const otherMsg: any = { ...ownMsg, id: 'm-dir', senderId: 'user-dir-1', senderRole: 'DIRECTION' };

    (recService as any).authService = {
      currentUser: currentUserSignal,
      currentRole: roleSignal,
      isDirector: () => false,
      isAuthenticated: () => true,
      getAuthHeaders: () => ({ Authorization: 'Bearer test-token' }),
      authenticatedFetch: jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ deletedId: 'm-own' }) })),
    };
    (recService as any).network = { isOnline: signal(true) };

    recService.messages.set([ownMsg, otherMsg]);
    expect(recService.canDeleteMessage(ownMsg)).toBe(true);
    expect(recService.canDeleteMessage(otherMsg)).toBe(false);

    const ok = await recService.deleteMessage('m-own');
    expect(ok).toBe(true);
    expect(recService.messages().map((m) => m.id)).toEqual(['m-dir']);
    recService.stopStream();
  });

  it('émet une sonnerie à l’arrivée d’un message SSE de l’interlocuteur sauf si le son est coupé', () => {
    const chimeSpy = jest.spyOn(alertAudio, 'playNotificationChime').mockReturnValue(true);
    const prevWin = (global as any).window;
    const storageMap = new Map<string, string>();
    (global as any).window = {
      localStorage: {
        getItem: (k: string) => storageMap.get(k) ?? null,
      },
    };

    try {
      service.applyStreamEvent({
        eventId: 20,
        type: 'MESSAGE_CREATED',
        timestamp: new Date().toISOString(),
        message: {
          id: 'sse-sound-1',
          senderId: 'user-dir-1',
          senderName: 'Directrice',
          senderRole: 'DIRECTION',
          receiverId: null,
          content: 'Nouveau message',
          type: 'TEXT',
          audioUrl: null,
          isRead: false,
          createdAt: new Date().toISOString(),
        },
      });
      expect(chimeSpy).toHaveBeenCalledWith('CHAT');

      storageMap.set('rb_room_alert_sound_enabled', 'false');
      service.applyStreamEvent({
        eventId: 21,
        type: 'MESSAGE_CREATED',
        timestamp: new Date().toISOString(),
        message: {
          id: 'sse-sound-2',
          senderId: 'user-dir-1',
          senderName: 'Directrice',
          senderRole: 'DIRECTION',
          receiverId: null,
          content: 'Message coupé',
          type: 'TEXT',
          audioUrl: null,
          isRead: false,
          createdAt: new Date().toISOString(),
        },
      });
      expect(chimeSpy).toHaveBeenCalledTimes(1);
    } finally {
      (global as any).window = prevWin;
      chimeSpy.mockRestore();
    }
  });
});

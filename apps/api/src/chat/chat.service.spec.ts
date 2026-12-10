import { jest } from '@jest/globals';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { firstValueFrom, take } from 'rxjs';
import { PrismaService } from '../prisma/prisma.service';
import { MAX_CHAT_AUDIO_SIZE_BYTES, validateChatAudioBuffer } from './chat-audio.util';
import { ChatService } from './chat.service';

describe('ChatService (Tests Unitaires)', () => {
  let service: ChatService;
  let mockPrisma: any;
  let storedMessages: any[];
  let syncOps: any[];
  let tempMediaDir: string;

  beforeEach(() => {
    tempMediaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-chat-unit-'));
    process.env.CHAT_MEDIA_DIR = tempMediaDir;

    storedMessages = [];
    syncOps = [];

    mockPrisma = {
      user: {
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.id === 'rec-1') {
            return { id: 'rec-1', role: 'RECEPTION', isActive: true, deletedAt: null };
          }
          if (where.id === 'cook-1') {
            return { id: 'cook-1', role: 'CUISINIER', isActive: true, deletedAt: null };
          }
          return null;
        }),
      },
      chatMessage: {
        findMany: jest.fn(async () => [...storedMessages].reverse()),
        updateMany: jest.fn(async ({ where }: any) => {
          const ids = new Set<string>(where?.id?.in || []);
          let count = 0;
          for (const msg of storedMessages) {
            if (ids.has(msg.id)) {
              msg.isRead = true;
              count += 1;
            }
          }
          return { count };
        }),
        create: jest.fn(async ({ data }: any) => {
          const row = {
            id: `msg-${storedMessages.length + 1}`,
            senderId: data.senderId,
            receiverId: data.receiverId ?? null,
            content: data.content,
            type: data.type,
            audioUrl: data.audioUrl ?? null,
            isRead: Boolean(data.isRead),
            createdAt: new Date(Date.now() + storedMessages.length * 1000),
            sender: {
              id: data.senderId,
              fullName: data.senderId === 'dir-1' ? 'Directrice' : 'Réceptionniste',
              email: `${data.senderId}@residenceblue.sn`,
              role: data.senderId === 'dir-1' ? 'DIRECTION' : 'RECEPTION',
            },
          };
          storedMessages.push(row);
          return row;
        }),
        count: jest.fn(async ({ where }: any) => {
          const notSender = where?.senderId?.not;
          return storedMessages.filter((m) => !m.isRead && m.senderId !== notSender).length;
        }),
        findUnique: jest.fn(async ({ where }: any) =>
          storedMessages.find((m) => m.id === where.id) || null,
        ),
        delete: jest.fn(async ({ where }: any) => {
          const idx = storedMessages.findIndex((m) => m.id === where.id);
          if (idx === -1) return null;
          const [removed] = storedMessages.splice(idx, 1);
          return removed;
        }),
      },
      syncOperation: {
        findUnique: jest.fn(
          async ({ where }: any) =>
            syncOps.find((op) => op.idempotencyKey === where.idempotencyKey) || null,
        ),
        create: jest.fn(async ({ data }: any) => {
          syncOps.push(data);
          return data;
        }),
      },
    };

    service = new ChatService(mockPrisma as PrismaService);
  });

  afterEach(() => {
    delete process.env.CHAT_MEDIA_DIR;
    fs.rmSync(tempMediaDir, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  it('refuse l’accès aux rôles CUISINIER et MAINTENANCE (403 Forbidden)', async () => {
    await expect(
      service.listMessages({ id: 'cook-1', role: 'CUISINIER' }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.sendTextMessage({ id: 'maint-1', role: 'MAINTENANCE' }, { content: 'Test' }),
    ).rejects.toThrow(ForbiddenException);

    expect(() =>
      service.getStream({ id: 'cook-1', role: 'CUISINIER' }),
    ).toThrow(ForbiddenException);
  });

  it('envoie un message texte avec idempotencyKey sans dupliquer et diffuse en SSE filtré', async () => {
    const dirUser = { id: 'dir-1', role: 'DIRECTION', fullName: 'Directrice' };
    const recUser = { id: 'rec-1', role: 'RECEPTION', fullName: 'Réception' };

    const streamPromise = firstValueFrom(service.getStream(recUser).pipe(take(1)));

    const first = await service.sendTextMessage(
      dirUser,
      { content: '  Bonjour équipe  ' },
      'idem-chat-001',
    );
    expect(first.content).toBe('Bonjour équipe');
    expect(first.type).toBe('TEXT');

    const streamEvent = await streamPromise;
    expect(streamEvent.type).toBe('MESSAGE_CREATED');
    expect(streamEvent.message?.content).toBe('Bonjour équipe');

    // Rejeu idempotent : ne crée pas un deuxième message
    const replay = await service.sendTextMessage(
      dirUser,
      { content: '  Bonjour équipe  ' },
      'idem-chat-001',
    );
    expect(replay.id).toBe(first.id);
    expect(storedMessages).toHaveLength(1);
  });

  it('marque les messages reçus comme lus lors de l’ouverture (listMessages)', async () => {
    const dirUser = { id: 'dir-1', role: 'DIRECTION' };
    const recUser = { id: 'rec-1', role: 'RECEPTION' };

    await service.sendTextMessage(recUser, { content: 'Client 204 arrivé' });
    expect((await service.getUnreadCount(dirUser)).unreadCount).toBe(1);

    const res = await service.listMessages(dirUser);
    expect(res.unreadCount).toBe(0);
    expect(res.items[0].isRead).toBe(true);
    expect((await service.getUnreadCount(dirUser)).unreadCount).toBe(0);
  });

  it('valide les formats audio (webm/mp4 max 5 Mo) et rejette les autres formats ou tailles excessives', async () => {
    expect(() =>
      validateChatAudioBuffer('audio/mpeg', Buffer.from('fake-mp3')),
    ).toThrow(BadRequestException);

    expect(() =>
      validateChatAudioBuffer('audio/webm', Buffer.alloc(MAX_CHAT_AUDIO_SIZE_BYTES + 1)),
    ).toThrow(BadRequestException);

    expect(() =>
      validateChatAudioBuffer('audio/webm', Buffer.from('<script>alert(1)</script>')),
    ).toThrow(BadRequestException);

    const validWebm = await service.uploadAudioMessage(
      { id: 'rec-1', role: 'RECEPTION' },
      { mimetype: 'audio/webm;codecs=opus', buffer: Buffer.from('mock-webm-audio') },
    );
    expect(validWebm.message.type).toBe('AUDIO');
    expect(validWebm.audioUrl).toMatch(/^\/api\/chat\/audio\/.+\.webm$/);

    const validMp4 = await service.uploadAudioMessage(
      { id: 'dir-1', role: 'DIRECTION' },
      { mimetype: 'audio/mp4', buffer: Buffer.from('mock-mp4-audio') },
    );
    expect(validMp4.audioUrl).toMatch(/^\/api\/chat\/audio\/.+\.m4a$/);
  });

  it('permet la suppression d’un message (auteur ou Direction), bloque la Réception sur un message Direction et nettoie le fichier audio', async () => {
    const dirUser = { id: 'dir-1', role: 'DIRECTION' };
    const recUser = { id: 'rec-1', role: 'RECEPTION' };

    const dirMsg = await service.sendTextMessage(dirUser, { content: 'Consigne direction' });
    await expect(service.deleteMessage(recUser, dirMsg.id)).rejects.toThrow(ForbiddenException);

    const recAudio = await service.uploadAudioMessage(recUser, {
      mimetype: 'audio/webm',
      buffer: Buffer.from('audio-a-supprimer'),
    });
    const filename = path.basename(recAudio.audioUrl);
    expect(fs.existsSync(path.join(tempMediaDir, filename))).toBe(true);

    const delEventPromise = firstValueFrom(service.getStream(dirUser).pipe(take(1)));
    const delRes = await service.deleteMessage(recUser, recAudio.message.id);
    expect(delRes.deletedId).toBe(recAudio.message.id);
    expect(fs.existsSync(path.join(tempMediaDir, filename))).toBe(false);

    const delEvt = await delEventPromise;
    expect(delEvt.type).toBe('MESSAGE_DELETED');
    expect(delEvt.deletedMessageId).toBe(recAudio.message.id);

    // La Direction peut supprimer son propre message
    const delDir = await service.deleteMessage(dirUser, dirMsg.id);
    expect(delDir.deletedId).toBe(dirMsg.id);
  });
});

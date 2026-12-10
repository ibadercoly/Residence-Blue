import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { issueDbTestToken } from './auth-test.helper';

describe('Messagerie interne — API, SSE, Audio & Sécurité (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let baseUrl: string;
  let tempChatMediaDir: string;

  const roleTokens: Record<string, { token: string; userId: string }> = {};
  const createdMessageIds: string[] = [];

  beforeAll(async () => {
    tempChatMediaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-chat-e2e-'));
    process.env.CHAT_MEDIA_DIR = tempChatMediaDir;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    await app.listen(0);
    const addr = app.getHttpServer().address();
    const port = typeof addr === 'object' && addr ? addr.port : 3000;
    baseUrl = `http://127.0.0.1:${port}`;

    prisma = moduleFixture.get<PrismaService>(PrismaService);

    for (const role of ['DIRECTION', 'RECEPTION', 'CUISINIER', 'MAINTENANCE', 'COMPTABLE']) {
      roleTokens[role] = await issueDbTestToken(prisma, role, {
        email: `chat.e2e.${role.toLowerCase()}@residenceblue.sn`,
      });
    }
  });

  afterAll(async () => {
    if (createdMessageIds.length > 0) {
      await prisma.chatMessage.deleteMany({
        where: { id: { in: createdMessageIds } },
      });
    }
    await app.close();
    delete process.env.CHAT_MEDIA_DIR;
    fs.rmSync(tempChatMediaDir, { recursive: true, force: true });
  });

  it('refuse sans jeton (401) et renvoie 403 pour CUISINIER, MAINTENANCE et COMPTABLE', async () => {
    await request(app.getHttpServer()).get('/api/chat/messages').expect(401);
    await request(app.getHttpServer())
      .post('/api/chat/messages')
      .send({ content: 'Non autorisé' })
      .expect(401);

    for (const deniedRole of ['CUISINIER', 'MAINTENANCE', 'COMPTABLE']) {
      await request(app.getHttpServer())
        .get('/api/chat/messages')
        .set('Authorization', `Bearer ${roleTokens[deniedRole].token}`)
        .expect(403);

      await request(app.getHttpServer())
        .post('/api/chat/messages')
        .set('Authorization', `Bearer ${roleTokens[deniedRole].token}`)
        .send({ content: 'Tentative interdite' })
        .expect(403);

      await request(app.getHttpServer())
        .post('/api/chat/upload-audio')
        .set('Authorization', `Bearer ${roleTokens[deniedRole].token}`)
        .attach('audio', Buffer.from('mock-webm'), {
          filename: 'voice.webm',
          contentType: 'audio/webm',
        })
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/chat/stream')
        .set('Authorization', `Bearer ${roleTokens[deniedRole].token}`)
        .expect(403);
    }

    // Réception et Direction ont accès (200)
    await request(app.getHttpServer())
      .get('/api/chat/messages')
      .set('Authorization', `Bearer ${roleTokens['RECEPTION'].token}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/chat/messages')
      .set('Authorization', `Bearer ${roleTokens['DIRECTION'].token}`)
      .expect(200);
  });

  it('diffuse en temps réel via SSE un message de la Réception vers la Direction et gère les vocaux (audio/webm, 5 Mo max)', async () => {
    // 1. ValidationPayload rejette les champs inattendus
    await request(app.getHttpServer())
      .post('/api/chat/messages')
      .set('Authorization', `Bearer ${roleTokens['RECEPTION'].token}`)
      .send({ content: 'Test', extraForbidden: 'oops' })
      .expect(400);

    // 2. Ouvre le flux SSE côté Direction avant envoi par Réception
    const sseAbort = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/chat/stream`, {
      headers: {
        Accept: 'text/event-stream',
        Authorization: `Bearer ${roleTokens['DIRECTION'].token}`,
      },
      signal: sseAbort.signal,
    });
    expect(sseRes.status).toBe(200);
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();

    const readUntilMatch = async (needle: string): Promise<string> => {
      let acc = '';
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        const { done, value } = await Promise.race([
          reader.read(),
          new Promise<never>((_, reject) =>
            setTimeout(
              () => reject(new Error(`Timeout attente événement SSE (${needle}). Reçu: ${acc}`)),
              6000,
            ),
          ),
        ]);
        if (done) break;
        acc += decoder.decode(value, { stream: true });
        if (acc.includes(needle)) return acc;
      }
      throw new Error(`Événement SSE attendu non reçu (${needle}). Reçu: ${acc}`);
    };

    try {
      // 3. Réception envoie un message texte (clé idempotente unique par exécution)
      const idemKey = `chat-e2e-text-${Date.now()}`;
      const postTextRes = await request(app.getHttpServer())
        .post('/api/chat/messages')
        .set('Authorization', `Bearer ${roleTokens['RECEPTION'].token}`)
        .set('Idempotency-Key', idemKey)
        .send({ content: 'Client 204 souhaite un départ tardif' })
        .expect(201);

      const textMsgId = postTextRes.body.id as string;
      expect(textMsgId).toBeTruthy();
      createdMessageIds.push(textMsgId);

      // Rejeu idempotent
      const replayRes = await request(app.getHttpServer())
        .post('/api/chat/messages')
        .set('Authorization', `Bearer ${roleTokens['RECEPTION'].token}`)
        .set('Idempotency-Key', idemKey)
        .send({ content: 'Client 204 souhaite un départ tardif' })
        .expect(201);
      expect(replayRes.body.id).toBe(textMsgId);

      const ssePayload = await readUntilMatch(textMsgId);
      expect(ssePayload).toContain('Client 204 souhaite un départ tardif');

      // 4. Vérifie le compteur non lu avant/après ouverture par la Direction
      const unreadBefore = await request(app.getHttpServer())
        .get('/api/chat/unread-count')
        .set('Authorization', `Bearer ${roleTokens['DIRECTION'].token}`)
        .expect(200);
      expect(unreadBefore.body.unreadCount).toBeGreaterThanOrEqual(1);

      const dirList = await request(app.getHttpServer())
        .get('/api/chat/messages')
        .set('Authorization', `Bearer ${roleTokens['DIRECTION'].token}`)
        .expect(200);
      const foundText = (dirList.body.items as any[]).find((m) => m.id === textMsgId);
      expect(foundText).toBeTruthy();
      expect(foundText.isRead).toBe(true);

      const unreadAfter = await request(app.getHttpServer())
        .get('/api/chat/unread-count')
        .set('Authorization', `Bearer ${roleTokens['DIRECTION'].token}`)
        .expect(200);
      expect(unreadAfter.body.unreadCount).toBe(0);

      // 5. Upload d’un faux fichier audio valide (audio/webm) et vérification de l’URL retournée
      const audioRes = await request(app.getHttpServer())
        .post('/api/chat/upload-audio')
        .set('Authorization', `Bearer ${roleTokens['RECEPTION'].token}`)
        .attach('audio', Buffer.from('WEBM-MOCK-BYTES-E2E-12345'), {
          filename: 'vocal.webm',
          contentType: 'audio/webm',
        })
        .expect(201);

      expect(audioRes.body.audioUrl).toMatch(/^\/api\/chat\/audio\/.+\.webm$/);
      expect(audioRes.body.message.type).toBe('AUDIO');
      createdMessageIds.push(audioRes.body.message.id);

      // Lecture du fichier audio protégé pour DIRECTION, bloqué pour CUISINIER
      await request(app.getHttpServer())
        .get(audioRes.body.audioUrl)
        .set('Authorization', `Bearer ${roleTokens['DIRECTION'].token}`)
        .expect(200);

      await request(app.getHttpServer())
        .get(audioRes.body.audioUrl)
        .set('Authorization', `Bearer ${roleTokens['CUISINIER'].token}`)
        .expect(403);

      // 6. Rejet format non autorisé (audio/mpeg) et taille > 5 Mo
      await request(app.getHttpServer())
        .post('/api/chat/upload-audio')
        .set('Authorization', `Bearer ${roleTokens['RECEPTION'].token}`)
        .attach('audio', Buffer.from('fake-mp3-content'), {
          filename: 'bad.mp3',
          contentType: 'audio/mpeg',
        })
        .expect(400);

      const oversizedStatus = await request(app.getHttpServer())
        .post('/api/chat/upload-audio')
        .set('Authorization', `Bearer ${roleTokens['RECEPTION'].token}`)
        .attach('audio', Buffer.alloc(5 * 1024 * 1024 + 256, 1), {
          filename: 'too-big.webm',
          contentType: 'audio/webm',
        });
      expect([400, 413]).toContain(oversizedStatus.status);

      // 7. Suppression de message : validation UUID, blocage CUISINIER (403), et suppression + SSE MESSAGE_DELETED
      await request(app.getHttpServer())
        .delete('/api/chat/messages/not-a-uuid')
        .set('Authorization', `Bearer ${roleTokens['RECEPTION'].token}`)
        .expect(400);

      await request(app.getHttpServer())
        .delete(`/api/chat/messages/${textMsgId}`)
        .set('Authorization', `Bearer ${roleTokens['CUISINIER'].token}`)
        .expect(403);

      // La Réception supprime son message vocal -> fichier supprimé (404 ensuite) et événement SSE émis
      await request(app.getHttpServer())
        .delete(`/api/chat/messages/${audioRes.body.message.id}`)
        .set('Authorization', `Bearer ${roleTokens['RECEPTION'].token}`)
        .expect(200);

      const deleteSse = await readUntilMatch('MESSAGE_DELETED');
      expect(deleteSse).toContain(audioRes.body.message.id);

      await request(app.getHttpServer())
        .get(audioRes.body.audioUrl)
        .set('Authorization', `Bearer ${roleTokens['DIRECTION'].token}`)
        .expect(404);
    } finally {
      await reader.cancel().catch(() => undefined);
      sseAbort.abort();
    }
  });
});

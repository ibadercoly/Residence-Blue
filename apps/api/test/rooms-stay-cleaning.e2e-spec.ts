import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { issueDbTestToken } from './auth-test.helper';

describe('Ménage en séjour sur chambre occupée (Choix 1 + SSE) (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let baseUrl: string;
  let testRoomId: string;
  let originalRoomState: any;

  const roleTokens: Record<string, { token: string; userId: string }> = {};

  beforeAll(async () => {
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

    for (const role of ['DIRECTION', 'RECEPTION', 'HOUSEKEEPING', 'MAINTENANCE', 'CUISINIER']) {
      roleTokens[role] = await issueDbTestToken(prisma, role, {
        email: `stay.clean.${role.toLowerCase()}@residenceblue.sn`,
      });
    }

    const room = await prisma.room.findFirst({
      where: { isActive: true },
      orderBy: { number: 'asc' },
    });
    if (!room) {
      throw new Error('Aucune chambre active trouvée pour les tests.');
    }
    testRoomId = room.id;
    originalRoomState = {
      status: room.status,
      stayCleaningRequested: room.stayCleaningRequested,
      stayCleaningRequestedAt: room.stayCleaningRequestedAt,
      stayCleaningCompletedAt: room.stayCleaningCompletedAt,
      assignedHousekeeperId: room.assignedHousekeeperId,
    };

    await prisma.room.update({
      where: { id: testRoomId },
      data: {
        status: 'OCCUPIED',
        stayCleaningRequested: false,
        stayCleaningRequestedAt: null,
        stayCleaningCompletedAt: null,
        assignedHousekeeperId: null,
      },
    });
  });

  afterAll(async () => {
    if (testRoomId && originalRoomState) {
      await prisma.room.update({
        where: { id: testRoomId },
        data: originalRoomState,
      });
    }
    await app.close();
  });

  it('applique le Choix 1 strict, bloque les rôles non autorisés (403) et diffuse les notifications SSE dans les deux sens', async () => {
    // 1. Accès anonyme refusé (401)
    await request(app.getHttpServer())
      .post(`/api/rooms/${testRoomId}/stay-cleaning/request`)
      .expect(401);

    // 2. HOUSEKEEPING, MAINTENANCE et CUISINIER ne peuvent pas déclencher une demande client sorti (403)
    for (const denied of ['HOUSEKEEPING', 'MAINTENANCE', 'CUISINIER']) {
      await request(app.getHttpServer())
        .post(`/api/rooms/${testRoomId}/stay-cleaning/request`)
        .set('Authorization', `Bearer ${roleTokens[denied].token}`)
        .expect(403);
    }

    // 3. Choix 1 : tant que la Réception n'a pas demandé, HOUSEKEEPING ne peut pas valider ni passer OCCUPIED -> FREE (400 / 403)
    await request(app.getHttpServer())
      .post(`/api/rooms/${testRoomId}/stay-cleaning/complete`)
      .set('Authorization', `Bearer ${roleTokens['HOUSEKEEPING'].token}`)
      .expect(400);

    await request(app.getHttpServer())
      .patch(`/api/rooms/${testRoomId}/status`)
      .set('Authorization', `Bearer ${roleTokens['HOUSEKEEPING'].token}`)
      .send({ status: 'FREE' })
      .expect(400);

    // 4. Écoute SSE des chambres côté Ménage + notifications côté Réception
    const hkAbort = new AbortController();
    const recAbort = new AbortController();
    const hkSseRes = await fetch(`${baseUrl}/api/rooms/stream`, {
      headers: {
        Accept: 'text/event-stream',
        Authorization: `Bearer ${roleTokens['HOUSEKEEPING'].token}`,
      },
      signal: hkAbort.signal,
    });
    expect(hkSseRes.status).toBe(200);

    const recNotifRes = await fetch(`${baseUrl}/api/notifications/stream`, {
      headers: {
        Accept: 'text/event-stream',
        Authorization: `Bearer ${roleTokens['RECEPTION'].token}`,
      },
      signal: recAbort.signal,
    });
    expect(recNotifRes.status).toBe(200);

    const hkReader = hkSseRes.body!.getReader();
    const recReader = recNotifRes.body!.getReader();
    const decoder = new TextDecoder();

    const readUntil = async (
      reader: ReadableStreamDefaultReader<Uint8Array>,
      needle: string,
    ): Promise<string> => {
      let acc = '';
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        const { done, value } = await Promise.race([
          reader.read(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`Timeout SSE (${needle})`)), 6000),
          ),
        ]);
        if (done) break;
        acc += decoder.decode(value, { stream: true });
        if (acc.includes(needle)) return acc;
      }
      throw new Error(`Événement SSE non reçu (${needle}). Reçu: ${acc}`);
    };

    try {
      // 5. La Réception active "Client sorti -> ménage demandé" avec Idempotency-Key
      const reqKey = `stay-req-${Date.now()}`;
      const reqRes = await request(app.getHttpServer())
        .post(`/api/rooms/${testRoomId}/stay-cleaning/request`)
        .set('Authorization', `Bearer ${roleTokens['RECEPTION'].token}`)
        .set('Idempotency-Key', reqKey)
        .expect(200);

      expect(reqRes.body.status).toBe('OCCUPIED');
      expect(reqRes.body.stayCleaningRequested).toBe(true);

      // Rejeu idempotent
      const reqReplay = await request(app.getHttpServer())
        .post(`/api/rooms/${testRoomId}/stay-cleaning/request`)
        .set('Authorization', `Bearer ${roleTokens['RECEPTION'].token}`)
        .set('Idempotency-Key', reqKey)
        .expect(200);
      expect(reqReplay.body.stayCleaningRequested).toBe(true);

      // Le Ménage reçoit l'événement temps réel sur /api/rooms/stream
      const hkPayload = await readUntil(hkReader, '"stayCleaningRequested":true');
      expect(hkPayload).toContain(testRoomId);

      // 6. MAINTENANCE / CUISINIER / DIRECTION / RECEPTION refusés sur complete (403) :
      // seule l'équipe Ménage valide le nettoyage d'une chambre occupée.
      await request(app.getHttpServer())
        .post(`/api/rooms/${testRoomId}/stay-cleaning/complete`)
        .set('Authorization', `Bearer ${roleTokens['MAINTENANCE'].token}`)
        .expect(403);

      for (const role of ['DIRECTION', 'RECEPTION'] as const) {
        await request(app.getHttpServer())
          .post(`/api/rooms/${testRoomId}/stay-cleaning/complete`)
          .set('Authorization', `Bearer ${roleTokens[role].token}`)
          .expect(403);
      }

      // 7. HOUSEKEEPING valide le nettoyage ("J'ai nettoyé") -> chambre reste OCCUPIED !
      const doneKey = `stay-done-${Date.now()}`;
      const doneRes = await request(app.getHttpServer())
        .post(`/api/rooms/${testRoomId}/stay-cleaning/complete`)
        .set('Authorization', `Bearer ${roleTokens['HOUSEKEEPING'].token}`)
        .set('Idempotency-Key', doneKey)
        .expect(200);

      expect(doneRes.body.status).toBe('OCCUPIED');
      expect(doneRes.body.stayCleaningRequested).toBe(false);
      expect(doneRes.body.stayCleaningCompletedAt).toBeTruthy();

      // Vérifie en base que la chambre est toujours strictement OCCUPIED (jamais FREE)
      const dbRoom = await prisma.room.findUnique({ where: { id: testRoomId } });
      expect(dbRoom?.status).toBe('OCCUPIED');
      expect(dbRoom?.stayCleaningRequested).toBe(false);

      // La Réception reçoit la notification temps réel de recouche terminée
      const recNotifPayload = await readUntil(recReader, 'MENAGE_CHAMBRE_OCCUPEE_TERMINE');
      expect(recNotifPayload).toContain('nettoyée (client en séjour)');
    } finally {
      await hkReader.cancel().catch(() => undefined);
      await recReader.cancel().catch(() => undefined);
      hkAbort.abort();
      recAbort.abort();
    }
  });
});

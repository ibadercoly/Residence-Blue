import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import supertest from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { RoomStatus, Role } from '@residence-blue/shared';
import { ServerModuleConfigService } from '../src/common/services/server-module-config.service';
import { seedRooms } from '../prisma/seed';
import * as fs from 'fs';
import * as path from 'path';
import { getUploadsDir } from '../src/rooms/rooms-image.util';
import { issueDbTestToken } from './auth-test.helper';

const request: any = (supertest as any).default || supertest;

describe('API Chambres & Porte de Sécurité (E2E & Intégration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let testRoomId: string;
  let testRoomTypeId: string;
  let moduleConfigService: ServerModuleConfigService;
  const roleTokens: Record<string, string> = {};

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

    prisma = app.get<PrismaService>(PrismaService);
    moduleConfigService = app.get<ServerModuleConfigService>(ServerModuleConfigService);

    // RÈGLE POINT 4 DU PROMPT :
    // Les tests des modules désactivés continuent de s'exécuter avec l'interrupteur forcé à true dans les suites de test
    moduleConfigService.setModuleOverride('housekeeping', true);
    moduleConfigService.setModuleOverride('maintenance', true);
    for (const r of [Role.DIRECTION, Role.RECEPTION, Role.HOUSEKEEPING, Role.MAINTENANCE, Role.RESTAURANT, Role.SERVEUR, Role.COMPTABLE]) {
      roleTokens[r] = (await issueDbTestToken(prisma, r)).token;
    }

    // Récupérer une chambre du seed (101..302, possédant un historique) ou semer si absente
    const seedRoomNumbers = ['101', '102', '103', '104', '105', '106', '201', '202', '203', '204', '301', '302'];
    let existingRoom = await prisma.room.findFirst({
      where: { number: { in: seedRoomNumbers } },
      include: { type: true },
    });

    // Les suites de tests peuvent supprimer une chambre du seed : on restaure le jeu complet
    // (upsert par numéro, donc sans doublon) pour que les assertions de volume restent fiables.
    const seedRoomCount = await prisma.room.count({
      where: { number: { in: seedRoomNumbers } },
    });

    if (!existingRoom || seedRoomCount < seedRoomNumbers.length) {
      await seedRooms();
      existingRoom = await prisma.room.findFirst({
        where: { number: { in: seedRoomNumbers } },
        include: { type: true },
      });
    }

    if (existingRoom) {
      testRoomId = existingRoom.id;
      testRoomTypeId = existingRoom.typeId;
    }
  }, 30000);

  afterAll(async () => {
    if (prisma && testRoomId) {
      const testRoom = await prisma.room.findUnique({ where: { id: testRoomId } });
      await prisma.roomInterventionRequest.deleteMany({ where: { roomId: testRoomId } });
      if (testRoom) {
        await prisma.notificationMessage.deleteMany({
          where: { category: 'MAINTENANCE', roomNumber: testRoom.number },
        });
      }
      await prisma.room.update({
        where: { id: testRoomId },
        data: { status: RoomStatus.FREE, maintenanceReason: null },
      }).catch(() => {});
    }
    if (moduleConfigService) {
      moduleConfigService.resetOverrides();
    }
    if (app) {
      await app.close();
    }
  });

  describe('1. Accès et lecture des chambres (GET /api/rooms)', () => {
    it('doit refuser l’accès sans jeton Bearer (401 Unauthorized)', async () => {
      await request(app.getHttpServer()).get('/api/rooms').expect(401);
    });

    it('doit refuser l’accès si le rôle n’est pas autorisé (403 Forbidden)', async () => {
      await request(app.getHttpServer())
        .get('/api/rooms')
        .set('Authorization', `Bearer ${roleTokens[Role.SERVEUR]}`)
        .expect(403);
    });

    it('doit retourner la liste des chambres pour un rôle autorisé (ex: RECEPTION)', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/rooms')
        .set('Authorization', `Bearer ${roleTokens[Role.RECEPTION]}`)
        .expect(200);

      expect(Array.isArray(response.body)).toBe(true);
      expect(response.body.length).toBeGreaterThanOrEqual(12);
      expect(response.body[0]).toHaveProperty('number');
      expect(response.body[0]).toHaveProperty('status');
      expect(response.body[0]).toHaveProperty('type');
    });

    it('doit retourner le détail d’une chambre existante (GET /api/rooms/:id)', async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/rooms/${testRoomId}`)
        .set('Authorization', `Bearer ${roleTokens[Role.HOUSEKEEPING]}`)
        .expect(200);

      expect(response.body.id).toBe(testRoomId);
      expect(response.body.type).toBeDefined();
    });

    it('doit retourner 404 pour un ID de chambre inexistant (UUID valide)', async () => {
      const nonExistentId = '00000000-0000-0000-0000-000000000000';
      await request(app.getHttpServer())
        .get(`/api/rooms/${nonExistentId}`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .expect(404);
    });
  });

  describe('2. Transitions de statut et Machine à états (PATCH /api/rooms/:id/status)', () => {
    beforeEach(async () => {
      // Remettre la chambre de test à FREE avant chaque test
      await prisma.room.update({
        where: { id: testRoomId },
        data: { status: 'FREE' },
      });
    });

    it('doit autoriser le passage propreté (FREE -> CLEANING) pour RECEPTION et inscrire dans audit_log, mais refuser FREE -> OCCUPIED (403)', async () => {
      await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.RECEPTION]}`)
        .send({ status: RoomStatus.OCCUPIED })
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .send({ status: RoomStatus.OCCUPIED })
        .expect(403);

      const response = await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.RECEPTION]}`)
        .send({ status: RoomStatus.CLEANING })
        .expect(200);

      expect(response.body.status).toBe(RoomStatus.CLEANING);

      // Vérification dans l'audit_log (append-only)
      const auditEntry = await prisma.auditLog.findFirst({
        where: {
          entity: 'Room',
          entityId: testRoomId,
          action: { in: ['STATUS_CHANGE', 'ROOM_STATUS_CHANGE'] },
        },
        orderBy: { createdAt: 'desc' },
      });

      expect(auditEntry).toBeDefined();
      expect((auditEntry?.before as any)?.status).toBe('FREE');
      expect((auditEntry?.after as any)?.status).toBe('CLEANING');
    });

    it('doit refuser une transition illégale (OCCUPIED -> FREE sans passer par CLEANING)', async () => {
      // D'abord passer à OCCUPIED
      await prisma.room.update({
        where: { id: testRoomId },
        data: { status: 'OCCUPIED' },
      });

      // Tenter le retour direct à FREE
      const response = await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .send({ status: RoomStatus.FREE })
        .expect(400);

      expect(response.body.message).toContain('Transition interdite');

      // Tenter un check-out direct OCCUPIED -> CLEANING hors Planning -> 403 Forbidden
      await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.RECEPTION]}`)
        .send({ status: RoomStatus.CLEANING })
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .send({ status: RoomStatus.CLEANING })
        .expect(403);
    });

    it('doit autoriser HOUSEKEEPING à libérer la chambre (CLEANING -> FREE)', async () => {
      await prisma.room.update({
        where: { id: testRoomId },
        data: { status: 'CLEANING' },
      });

      const response = await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.HOUSEKEEPING]}`)
        .send({ status: RoomStatus.FREE })
        .expect(200);

      expect(response.body.status).toBe(RoomStatus.FREE);
    });

    it('doit réserver la validation de propreté (CLEANING -> FREE) à l’équipe Ménage : 403 pour RECEPTION et DIRECTION, 200 pour HOUSEKEEPING', async () => {
      await prisma.room.update({
        where: { id: testRoomId },
        data: { status: 'CLEANING' },
      });

      // La Réception ne peut pas annuler une demande de ménage ni remettre la chambre en vente
      await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.RECEPTION]}`)
        .send({ status: RoomStatus.FREE, reason: 'Validation par la réception' })
        .expect(403);

      // La Direction se contente de signaler le ménage : elle ne valide pas la propreté
      await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .send({ status: RoomStatus.FREE, reason: 'Contrôle direction' })
        .expect(403);

      const afterRefusals = await prisma.room.findUnique({ where: { id: testRoomId } });
      expect(afterRefusals?.status).toBe('CLEANING');

      // Le Ménage peut valider
      const hkRes = await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.HOUSEKEEPING]}`)
        .send({ status: RoomStatus.FREE, reason: 'Chambre nettoyée et prête' })
        .expect(200);
      expect(hkRes.body.status).toBe(RoomStatus.FREE);
    });

    it("doit interdire la validation de propreté par l'édition d'une chambre (PATCH /api/rooms/:id) pour RECEPTION et DIRECTION", async () => {
      await prisma.room.update({
        where: { id: testRoomId },
        data: { status: 'CLEANING' },
      });

      await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}`)
        .set('Authorization', `Bearer ${roleTokens[Role.RECEPTION]}`)
        .send({ status: RoomStatus.FREE })
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .send({ status: RoomStatus.FREE })
        .expect(403);

      const afterEdit = await prisma.room.findUnique({ where: { id: testRoomId } });
      expect(afterEdit?.status).toBe('CLEANING');
    });

    it('doit interdire à HOUSEKEEPING et RECEPTION de remettre une chambre MAINTENANCE en service (403) mais l’autoriser à DIRECTION et MAINTENANCE avec motif persisté', async () => {
      // 1. Verrou strict : impossible de passer en MAINTENANCE sans demande approuvée par la Direction
      await prisma.roomInterventionRequest.deleteMany({ where: { roomId: testRoomId } });
      await prisma.room.update({
        where: { id: testRoomId },
        data: { status: 'CLEANING', maintenanceReason: null },
      });

      await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.HOUSEKEEPING]}`)
        .send({ status: RoomStatus.MAINTENANCE, reason: "Fuite d'eau — lavabo" })
        .expect(403);

      // Constat par HOUSEKEEPING puis approbation par DIRECTION -> autorise le passage en MAINTENANCE
      const createdInt = await request(app.getHttpServer())
        .post(`/api/rooms/${testRoomId}/intervention`)
        .set('Authorization', `Bearer ${roleTokens[Role.HOUSEKEEPING]}`)
        .send({ issueDescription: "Fuite d'eau — lavabo" })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/rooms/interventions/${createdInt.body.id}/approve`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .expect(200);

      const reportRes = await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.HOUSEKEEPING]}`)
        .send({ status: RoomStatus.MAINTENANCE, reason: "Fuite d'eau — lavabo" })
        .expect(200);
      expect(reportRes.body.status).toBe(RoomStatus.MAINTENANCE);
      expect(reportRes.body.maintenanceReason).toBe("Fuite d'eau — lavabo");

      // Réception & Ménage voient le motif dans GET /api/rooms
      const listRec = await request(app.getHttpServer())
        .get('/api/rooms')
        .set('Authorization', `Bearer ${roleTokens[Role.RECEPTION]}`)
        .expect(200);
      const roomRec = listRec.body.find((r: any) => r.id === testRoomId);
      expect(roomRec.maintenanceReason).toBe("Fuite d'eau — lavabo");

      // 2. HOUSEKEEPING et RECEPTION ne peuvent PAS remettre en service (403)
      const hkForbid = await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.HOUSEKEEPING]}`)
        .send({ status: RoomStatus.FREE })
        .expect(403);
      expect(hkForbid.body.message).toContain('Seul le directeur ou le service technique');

      await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.HOUSEKEEPING]}`)
        .send({ status: RoomStatus.CLEANING })
        .expect(403);

      const recForbid = await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.RECEPTION]}`)
        .send({ status: RoomStatus.FREE })
        .expect(403);
      expect(recForbid.body.message).toContain('Seul le directeur ou le service technique');

      await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.RECEPTION]}`)
        .send({ status: RoomStatus.CLEANING })
        .expect(403);

      // 3. Profil Technique (MAINTENANCE) peut remettre en service et réinitialiser le motif
      const techRestore = await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.MAINTENANCE]}`)
        .send({ status: RoomStatus.CLEANING, reason: 'Réparé' })
        .expect(200);
      expect(techRestore.body.status).toBe(RoomStatus.CLEANING);
      expect(techRestore.body.maintenanceReason).toBeNull();

      // 4. Avec demande approuvée, passage en MAINTENANCE autorisé même depuis OCCUPIED
      await prisma.room.update({ where: { id: testRoomId }, data: { status: 'OCCUPIED', maintenanceReason: null } });
      await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.HOUSEKEEPING]}`)
        .send({ status: RoomStatus.MAINTENANCE, reason: 'Climatisation' })
        .expect(200);

      // 5. DIRECTION peut remettre en service directement en FREE
      const dirRestore = await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .send({ status: RoomStatus.FREE })
        .expect(200);
      expect(dirRestore.body.status).toBe(RoomStatus.FREE);
      expect(dirRestore.body.maintenanceReason).toBeNull();

      await prisma.roomInterventionRequest.deleteMany({ where: { roomId: testRoomId } });
    });

    it('doit interdire à RESTAURANT de modifier le statut d’une chambre (403 Forbidden)', async () => {
      await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.RESTAURANT]}`)
        .send({ status: RoomStatus.CLEANING })
        .expect(403);
    });

    it('doit rejeter un statut non valide (validation stricte du DTO)', async () => {
      await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .send({ status: 'INVALID_STATUS' })
        .expect(400);
    });

    it('doit rejeter les propriétés supplémentaires (forbidNonWhitelisted)', async () => {
      await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .send({
          status: RoomStatus.MAINTENANCE,
          injectionAttempt: "DROP TABLE rooms;",
        })
        .expect(400);
    });
  });

  describe('3. Gestion des Tarifs & Porte de Sécurité Tarifs', () => {
    it('doit refuser la modification de tarifs aux rôles non-DIRECTION (RECEPTION, HOUSEKEEPING, RESTAURANT)', async () => {
      await request(app.getHttpServer())
        .patch(`/api/room-types/${testRoomTypeId}`)
        .set('Authorization', `Bearer ${roleTokens[Role.RESTAURANT]}`)
        .send({ pricePerNight: 50000 })
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/api/room-types/${testRoomTypeId}`)
        .set('Authorization', `Bearer ${roleTokens[Role.RECEPTION]}`)
        .send({ pricePerNight: 40000 })
        .expect(403);
    });

    it('doit autoriser la modification de tarifs à DIRECTION', async () => {
      const response = await request(app.getHttpServer())
        .patch(`/api/room-types/${testRoomTypeId}`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .send({ pricePerNight: 36000 })
        .expect(200);

      expect(response.body.pricePerNight).toBe(36000);

      // Rétablir le tarif d'origine
      await request(app.getHttpServer())
        .patch(`/api/room-types/${testRoomTypeId}`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .send({ pricePerNight: 35000 })
        .expect(200);
    });

    it('doit REJETER les montants non entiers (protection stricte des décimaux FCFA)', async () => {
      await request(app.getHttpServer())
        .patch(`/api/room-types/${testRoomTypeId}`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .send({ pricePerNight: 35000.5 })
        .expect(400);
    });

    it('doit REJETER les montants négatifs', async () => {
      await request(app.getHttpServer())
        .patch(`/api/room-types/${testRoomTypeId}`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .send({ pricePerNight: -500 })
        .expect(400);
    });
  });

  describe('4. Idempotence & Mode Hors-ligne (SyncOperations)', () => {
    it('doit enregistrer une opération idempotente et renvoyer le même résultat si rejouée', async () => {
      const idempotencyKey = 'uuid-test-idempotency-key-' + Date.now();
      await prisma.room.update({ where: { id: testRoomId }, data: { status: RoomStatus.CLEANING } });

      // Première exécution : validation ménage (CLEANING -> FREE) par le Ménage
      const res1 = await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.HOUSEKEEPING]}`)
        .set('Idempotency-Key', idempotencyKey)
        .send({ status: RoomStatus.FREE })
        .expect(200);

      expect(res1.body.status).toBe(RoomStatus.FREE);

      // Rejeu immédiat avec la même clé idempotente
      const res2 = await request(app.getHttpServer())
        .patch(`/api/rooms/${testRoomId}/status`)
        .set('Authorization', `Bearer ${roleTokens[Role.HOUSEKEEPING]}`)
        .set('Idempotency-Key', idempotencyKey)
        .send({ status: RoomStatus.FREE })
        .expect(200);

      expect(res2.body).toEqual(res1.body);
    });
  });

  describe('5. Gestion des Images & Remplacement de Photo', () => {
    let imageTestRoomId: string;
    const png1 = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex',
    );
    const png2 = Buffer.from(
      '89504e470d0a1a0a0000000d494844520000000200000002080600000072b60d240000000c49444154789c636060600000000400012734270a0000000049454e44ae426082',
      'hex',
    );

    beforeAll(async () => {
      // Créer une chambre dédiée pour tester les images
      const created = await prisma.room.create({
        data: {
          number: '998',
          floor: 9,
          status: RoomStatus.FREE,
          typeId: testRoomTypeId,
        },
      });
      imageTestRoomId = created.id;
    });

    afterAll(async () => {
      await prisma.room.deleteMany({ where: { number: '998' } });
    });

    it('doit uploader une première image et retourner un chemin avec UUID', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/rooms/${imageTestRoomId}`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .attach('image', png1, 'first.png')
        .expect(200);

      expect(res.body.imageUrl).toBeDefined();
      expect(res.body.imageUrl).toMatch(/^\/api\/rooms\/images\/[a-f0-9-]+\.png$/);

      // Vérifier que le fichier existe physiquement sur le disque
      const filename = path.basename(res.body.imageUrl);
      const filePath = path.join(getUploadsDir(), filename);
      expect(fs.existsSync(filePath)).toBe(true);
    });

    it('doit remplacer une image existante, créer un nouveau fichier et supprimer l ancien', async () => {
      // Récupérer le chemin de la première image
      const before = await prisma.room.findUnique({ where: { id: imageTestRoomId } });
      const oldFilename = path.basename(before!.imageUrl!);
      const oldFilePath = path.join(getUploadsDir(), oldFilename);
      expect(fs.existsSync(oldFilePath)).toBe(true);

      // Upload de la seconde image
      const res = await request(app.getHttpServer())
        .patch(`/api/rooms/${imageTestRoomId}`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .attach('image', png2, 'second.png')
        .expect(200);

      expect(res.body.imageUrl).not.toBe(before!.imageUrl);
      expect(res.body.imageUrl).toMatch(/^\/api\/rooms\/images\/[a-f0-9-]+\.png$/);

      const newFilename = path.basename(res.body.imageUrl);
      const newFilePath = path.join(getUploadsDir(), newFilename);

      // Le nouveau fichier existe
      expect(fs.existsSync(newFilePath)).toBe(true);
      // L'ancien fichier a été supprimé sur disque
      expect(fs.existsSync(oldFilePath)).toBe(false);
    });

    it('doit conserver l image actuelle lors d une modification sans envoi d image', async () => {
      const before = await prisma.room.findUnique({ where: { id: imageTestRoomId } });

      const res = await request(app.getHttpServer())
        .patch(`/api/rooms/${imageTestRoomId}`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .send({ floor: 9 })
        .expect(200);

      expect(res.body.imageUrl).toBe(before!.imageUrl);

      const filename = path.basename(res.body.imageUrl);
      const filePath = path.join(getUploadsDir(), filename);
      expect(fs.existsSync(filePath)).toBe(true);
    });

    it('doit retirer la photo et supprimer le fichier sur disque avec removeImage', async () => {
      const before = await prisma.room.findUnique({ where: { id: imageTestRoomId } });
      const oldFilename = path.basename(before!.imageUrl!);
      const oldFilePath = path.join(getUploadsDir(), oldFilename);
      expect(fs.existsSync(oldFilePath)).toBe(true);

      const res = await request(app.getHttpServer())
        .patch(`/api/rooms/${imageTestRoomId}`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .send({ removeImage: true })
        .expect(200);

      expect(res.body.imageUrl).toBeNull();
      // Le fichier a été retiré du disque
      expect(fs.existsSync(oldFilePath)).toBe(false);
    });
  });

  describe('6. Suppression de Chambre', () => {
    let virginRoomId: string;
    const png = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex',
    );

    beforeEach(async () => {
      const created = await prisma.room.create({
        data: {
          number: '999',
          floor: 9,
          status: RoomStatus.FREE,
          typeId: testRoomTypeId,
        },
      });
      virginRoomId = created.id;
    });

    afterEach(async () => {
      await prisma.room.deleteMany({ where: { number: '999' } });
    });

    it('doit REFUSER la suppression si le rôle n est pas DIRECTION (403 Forbidden)', async () => {
      await request(app.getHttpServer())
        .delete(`/api/rooms/${virginRoomId}`)
        .set('Authorization', `Bearer ${roleTokens[Role.RECEPTION]}`)
        .expect(403);

      const stillExists = await prisma.room.findUnique({ where: { id: virginRoomId } });
      expect(stillExists).not.toBeNull();
    });

    it('doit REFUSER la suppression avec 409 Conflict si la chambre a un historique', async () => {
      // Historique créé explicitement : le test ne dépend plus du contenu résiduel de la base E2E.
      const guest = await prisma.guest.create({
        data: {
          firstName: 'Test',
          lastName: 'Historique',
          fullName: 'Test Historique',
          phone: '+221700000000',
        },
      });
      const reservation = await prisma.reservation.create({
        data: {
          reference: `E2E-ROOM-HISTORY-${Date.now()}`,
          guestId: guest.id,
          roomId: testRoomId,
          checkInDate: new Date('2026-01-10'),
          checkOutDate: new Date('2026-01-12'),
          nights: 2,
          totalFcfa: 70000,
        },
      });

      try {
        const res = await request(app.getHttpServer())
          .delete(`/api/rooms/${testRoomId}`)
          .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
          .expect(409);

        expect(res.body.message).toContain('réservation');
        expect(res.body.canDeactivate).toBe(true);

        const stillExists = await prisma.room.findUnique({ where: { id: testRoomId } });
        expect(stillExists).not.toBeNull();
      } finally {
        await prisma.reservation.deleteMany({ where: { id: reservation.id } });
        await prisma.guest.deleteMany({ where: { id: guest.id } });
      }
    });

    it('doit SUPPRIMER définitivement une chambre vierge et effacer son image (200 OK)', async () => {
      // On lui associe une image d'abord
      const patchRes = await request(app.getHttpServer())
        .patch(`/api/rooms/${virginRoomId}`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .attach('image', png, 'virgin.png')
        .expect(200);

      const filename = path.basename(patchRes.body.imageUrl);
      const filePath = path.join(getUploadsDir(), filename);
      expect(fs.existsSync(filePath)).toBe(true);

      // Suppression
      const res = await request(app.getHttpServer())
        .delete(`/api/rooms/${virginRoomId}`)
        .set('Authorization', `Bearer ${roleTokens[Role.DIRECTION]}`)
        .expect(200);

      expect(res.body.success).toBe(true);

      // N'existe plus en base
      const inDb = await prisma.room.findUnique({ where: { id: virginRoomId } });
      expect(inDb).toBeNull();

      // Fichier image supprimé du disque
      expect(fs.existsSync(filePath)).toBe(false);

      // Vérifier la trace dans AuditLog
      const audit = await prisma.auditLog.findFirst({
        where: { action: 'ROOM_DELETE', entityId: virginRoomId },
      });
      expect(audit).not.toBeNull();
      expect((audit!.before as any).number).toBe('999');
    });
  });
});

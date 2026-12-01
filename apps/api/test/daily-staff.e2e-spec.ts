import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import supertest from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { Role, RoomStatus } from '@residence-blue/shared';
import { seedRooms } from '../prisma/seed';
import { issueDbTestToken } from './auth-test.helper';

const request: any = (supertest as any).default || supertest;

/**
 * Équipe du jour : états de service (04:00 → 04:00, Dakar), exceptions,
 * ciblage par personne et fermeture des accès hors service.
 */
describe('Équipe du jour — Intégration & Sécurité (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const users: Record<string, { token: string; userId: string }> = {};
  const emails: Record<string, string> = {};
  let roomA: any;
  let roomAssigned: any;
  const createdOrderIds: string[] = [];
  const createdInterventionIds: string[] = [];
  const suiteStartedAt = new Date();

  const notify = (key: string) => `Bearer ${users[key].token}`;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    prisma = app.get(PrismaService);

    const definitions: Array<[string, string]> = [
      ['direction', Role.DIRECTION],
      ['reception', Role.RECEPTION],
      ['service', Role.RESTAURANT],
      ['cookA', Role.CUISINIER],
      ['cookB', Role.CUISINIER],
      ['cookC', Role.CUISINIER],
      ['techA', Role.MAINTENANCE],
      ['techB', Role.MAINTENANCE],
      ['hkA', Role.HOUSEKEEPING],
      ['hkB', Role.HOUSEKEEPING],
    ];
    for (const [key, role] of definitions) {
      const email = `daily.staff.${key}@residenceblue.sn`.toLowerCase();
      emails[key] = email;
      users[key] = await issueDbTestToken(prisma, role, { email, fullName: `Équipe ${key}` });
    }

    // Repartir de comptes en service tous les jours.
    await prisma.dailyStaffException.deleteMany({
      where: { userId: { in: Object.values(users).map((u) => u.userId) } },
    });
    await prisma.user.updateMany({
      where: { id: { in: Object.values(users).map((u) => u.userId) } },
      data: { workDays: [1, 2, 3, 4, 5, 6, 7] },
    });

    let rooms = await prisma.room.findMany({
      where: { number: { in: ['101', '102'] } },
      orderBy: { number: 'asc' },
    });
    if (rooms.length < 2) {
      await seedRooms();
      rooms = await prisma.room.findMany({
        where: { number: { in: ['101', '102'] } },
        orderBy: { number: 'asc' },
      });
    }
    roomA = rooms[0];
    roomAssigned = rooms[1];
  }, 60000);

  afterAll(async () => {
    if (createdOrderIds.length > 0) {
      await prisma.notificationMessage.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.restaurantOrder.deleteMany({ where: { id: { in: createdOrderIds } } });
    }
    if (createdInterventionIds.length > 0) {
      await prisma.roomInterventionRequest.deleteMany({
        where: { id: { in: createdInterventionIds } },
      });
    }
    await prisma.notificationMessage.deleteMany({
      where: {
        createdAt: { gte: suiteStartedAt },
        OR: [
          { category: 'STAFF' },
          ...(roomA && roomAssigned
            ? [{ category: 'MAINTENANCE', roomNumber: { in: [roomA.number, roomAssigned.number] } }]
            : []),
        ],
      },
    });
    await prisma.dailyStaffException.deleteMany({
      where: { userId: { in: Object.values(users).map((u) => u.userId) } },
    });
    if (roomA && roomAssigned) {
      await prisma.room.updateMany({
        where: { id: { in: [roomA.id, roomAssigned.id] } },
        data: { status: RoomStatus.FREE, maintenanceReason: null, assignedHousekeeperId: null },
      });
    }
    await app.close();
  }, 60000);

  it("refuse l'accès à la carte Équipe du jour aux comptes de service", async () => {
    await request(app.getHttpServer())
      .get('/api/equipe-du-jour')
      .set('Authorization', notify('cookA'))
      .expect(403);

    const res = await request(app.getHttpServer())
      .get('/api/equipe-du-jour')
      .set('Authorization', notify('reception'))
      .expect(200);
    expect(res.body.groups.map((g: any) => g.trade)).toEqual(['CUISINE', 'TECHNIQUE', 'MENAGE']);
    expect(Array.isArray(res.body.cleaningRooms)).toBe(true);
    expect(res.body.serviceDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('calcule le statut de service du compte connecté', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/equipe-du-jour/moi')
      .set('Authorization', notify('cookA'))
      .expect(200);
    expect(res.body.trade).toBe('CUISINE');
    expect(res.body.status).toBe('EN_SERVICE');
    expect(res.body.inService).toBe(true);
    expect(res.body.message).toBeNull();
  });

  it('seule la direction peut modifier les jours de travail', async () => {
    await request(app.getHttpServer())
      .patch(`/api/administration/comptes/${users.cookB.userId}`)
      .set('Authorization', notify('reception'))
      .send({ workDays: [1, 2, 3] })
      .expect(403);

    const res = await request(app.getHttpServer())
      .patch(`/api/administration/comptes/${users.cookB.userId}`)
      .set('Authorization', notify('direction'))
      .send({ workDays: [] })
      .expect(200);
    expect(res.body.workDays).toEqual([]);
  });

  it("ferme les données et les flux d'un compte qui n'est pas prévu aujourd'hui", async () => {
    const moi = await request(app.getHttpServer())
      .get('/api/equipe-du-jour/moi')
      .set('Authorization', notify('cookB'))
      .expect(200);
    expect(moi.body.status).toBe('REPOS');
    expect(moi.body.inService).toBe(false);
    expect(moi.body.message).toContain("Vous n'êtes pas prévu aujourd'hui");

    const kitchen = await request(app.getHttpServer())
      .get('/api/restaurant/kitchen/orders')
      .set('Authorization', notify('cookB'))
      .expect(403);
    expect(kitchen.body.message).toContain("Vous n'êtes pas prévu aujourd'hui");
  });

  it('ajoute un remplaçant et le remet en service', async () => {
    await request(app.getHttpServer())
      .post('/api/equipe-du-jour/remplacants')
      .set('Authorization', notify('direction'))
      .send({ userId: users.cookB.userId })
      .expect(200);

    const moi = await request(app.getHttpServer())
      .get('/api/equipe-du-jour/moi')
      .set('Authorization', notify('cookB'))
      .expect(200);
    expect(moi.body.status).toBe('REMPLACANT');
    expect(moi.body.inService).toBe(true);

    await request(app.getHttpServer())
      .get('/api/restaurant/kitchen/orders')
      .set('Authorization', notify('cookB'))
      .expect(200);
  });

  it('marque une absence et libère les commandes ciblées', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/restaurant/orders')
      .set('Authorization', notify('service'))
      .send({
        destinationType: 'TABLE',
        tableLabel: 'T1',
        action: 'SEND_TO_KITCHEN',
        targetUserId: users.cookA.userId,
        items: [{ name: 'Thieboudienne', quantity: 1, unitPriceFcfa: 3000 }],
      })
      .expect(201);
    createdOrderIds.push(created.body.id);
    expect(created.body.targetUserId).toBe(users.cookA.userId);

    await request(app.getHttpServer())
      .post('/api/equipe-du-jour/absences')
      .set('Authorization', notify('reception'))
      .send({ userId: users.cookA.userId })
      .expect(200);

    const order = await prisma.restaurantOrder.findUniqueOrThrow({ where: { id: created.body.id } });
    expect(order.targetUserId).toBeNull();

    const moi = await request(app.getHttpServer())
      .get('/api/equipe-du-jour/moi')
      .set('Authorization', notify('cookA'))
      .expect(200);
    expect(moi.body.status).toBe('ABSENT');
    expect(moi.body.inService).toBe(false);
  });

  it('termine la journée et ferme immédiatement les accès', async () => {
    await request(app.getHttpServer())
      .post('/api/equipe-du-jour/fin-de-journee')
      .set('Authorization', notify('cookC'))
      .expect(200);

    const moi = await request(app.getHttpServer())
      .get('/api/equipe-du-jour/moi')
      .set('Authorization', notify('cookC'))
      .expect(200);
    expect(moi.body.status).toBe('JOURNEE_TERMINEE');
    expect(moi.body.inService).toBe(false);
  });

  it('cible une commande par cuisinier et refuse les autres', async () => {
    // Remettre cookA en service pour ce test.
    await prisma.user.update({
      where: { id: users.cookA.userId },
      data: { workDays: [1, 2, 3, 4, 5, 6, 7] },
    });
    await prisma.dailyStaffException.deleteMany({
      where: { userId: users.cookA.userId, type: 'ABSENT' },
    });

    const created = await request(app.getHttpServer())
      .post('/api/restaurant/orders')
      .set('Authorization', notify('service'))
      .send({
        destinationType: 'TABLE',
        tableLabel: 'T2',
        action: 'SEND_TO_KITCHEN',
        targetUserId: users.cookA.userId,
        items: [{ name: 'Yassa poulet', quantity: 1, unitPriceFcfa: 3500 }],
      })
      .expect(201);
    createdOrderIds.push(created.body.id);

    const listA = await request(app.getHttpServer())
      .get('/api/restaurant/kitchen/orders')
      .set('Authorization', notify('cookA'))
      .expect(200);
    expect(listA.body.some((o: any) => o.id === created.body.id)).toBe(true);
    expect(listA.body.find((o: any) => o.id === created.body.id).targetUserName).toBeTruthy();

    const listB = await request(app.getHttpServer())
      .get('/api/restaurant/kitchen/orders')
      .set('Authorization', notify('cookB'))
      .expect(200);
    expect(listB.body.some((o: any) => o.id === created.body.id)).toBe(false);

    await request(app.getHttpServer())
      .patch(`/api/restaurant/orders/${created.body.id}/status`)
      .set('Authorization', notify('cookB'))
      .send({ status: 'CONFIRMED' })
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/restaurant/orders/${created.body.id}`)
      .set('Authorization', notify('cookB'))
      .expect(403);

    const directA = await request(app.getHttpServer())
      .get(`/api/restaurant/orders/${created.body.id}`)
      .set('Authorization', notify('cookA'))
      .expect(200);
    expect(directA.body.totalTtcFcfa).toBeUndefined();

    const moiWithTask = await request(app.getHttpServer())
      .get('/api/equipe-du-jour/moi')
      .set('Authorization', notify('cookA'))
      .expect(200);
    expect(moiWithTask.body.activeTaskCount).toBeGreaterThanOrEqual(1);

    await request(app.getHttpServer())
      .patch(`/api/restaurant/orders/${created.body.id}/status`)
      .set('Authorization', notify('cookA'))
      .send({ status: 'CONFIRMED' })
      .expect(200);
  });

  it('liste les cuisiniers et techniciens en service sans exposer l’accueil au POS', async () => {
    const cooksRes = await request(app.getHttpServer())
      .get('/api/equipe-du-jour/cuisiniers-en-service')
      .set('Authorization', notify('service'))
      .expect(200);
    expect(Array.isArray(cooksRes.body.cooks)).toBe(true);
    expect(cooksRes.body.cooks.some((c: any) => c.id === users.cookA.userId)).toBe(true);

    await request(app.getHttpServer())
      .get('/api/equipe-du-jour/techniciens-en-service')
      .set('Authorization', notify('service'))
      .expect(403);

    const techRes = await request(app.getHttpServer())
      .get('/api/equipe-du-jour/techniciens-en-service')
      .set('Authorization', notify('direction'))
      .expect(200);
    expect(techRes.body.technicians.some((t: any) => t.id === users.techA.userId)).toBe(true);
  });

  it('confie une chambre à une seule personne du Ménage', async () => {
    await prisma.room.update({
      where: { id: roomAssigned.id },
      data: { status: RoomStatus.CLEANING },
    });

    const assigned = await request(app.getHttpServer())
      .post(`/api/equipe-du-jour/chambres/${roomAssigned.id}/confier`)
      .set('Authorization', notify('reception'))
      .send({ housekeeperId: users.hkA.userId })
      .expect(200);
    expect(assigned.body.assignedHousekeeperId).toBe(users.hkA.userId);

    const listHkB = await request(app.getHttpServer())
      .get('/api/rooms')
      .set('Authorization', notify('hkB'))
      .expect(200);
    expect((listHkB.body as any[]).some((r) => r.id === roomAssigned.id)).toBe(false);

    const listHkA = await request(app.getHttpServer())
      .get('/api/rooms')
      .set('Authorization', notify('hkA'))
      .expect(200);
    expect((listHkA.body as any[]).some((r) => r.id === roomAssigned.id)).toBe(true);

    await request(app.getHttpServer())
      .get(`/api/rooms/${roomAssigned.id}`)
      .set('Authorization', notify('hkB'))
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/rooms/${roomAssigned.id}/status`)
      .set('Authorization', notify('hkB'))
      .send({ status: RoomStatus.FREE })
      .expect(403);
  });

  it('cible une panne vers un technicien et refuse les autres', async () => {
    const intervention = await request(app.getHttpServer())
      .post(`/api/rooms/${roomA.id}/intervention`)
      .set('Authorization', notify('hkA'))
      .send({ issueDescription: 'Climatisation en panne' })
      .expect(201);
    createdInterventionIds.push(intervention.body.id);

    const approved = await request(app.getHttpServer())
      .post(`/api/rooms/interventions/${intervention.body.id}/approve`)
      .set('Authorization', notify('direction'))
      .send({ targetUserId: users.techA.userId })
      .expect(200);
    expect(approved.body.targetUserId).toBe(users.techA.userId);

    await request(app.getHttpServer())
      .get(`/api/rooms/interventions/${intervention.body.id}`)
      .set('Authorization', notify('techB'))
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/rooms/${roomA.id}`)
      .set('Authorization', notify('techB'))
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/rooms/interventions/${intervention.body.id}/complete`)
      .set('Authorization', notify('techB'))
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/rooms/interventions/${intervention.body.id}`)
      .set('Authorization', notify('techA'))
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/rooms/interventions/${intervention.body.id}/complete`)
      .set('Authorization', notify('techA'))
      .expect(200);
  });
});

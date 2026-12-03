import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import supertest from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  Role,
  RoomStatus,
  addDaysToDateKey,
  getDakarDateKey,
} from '@residence-blue/shared';
import { seedRooms } from '../prisma/seed';
import { issueDbTestToken } from './auth-test.helper';
import { setTestStaffClockNow } from '../src/daily-staff/staff-day.util';

const request: any = (supertest as any).default || supertest;

/**
 * Équipe du jour & Planning comme source de vérité :
 * - Calcul serveur de l'état de service depuis WorkShift + heure Africa/Dakar
 * - Marge d'arrivée (-15 min), traversée de minuit, fin sans coupure brutale, passation
 * - RBAC strict : Direction seule planifie, Réception gère absence/remplacement/horaires du jour
 * - Alerte 1h avant service non couvert + avertissement double service + indisponibilité
 */
describe('Équipe du jour depuis Planning — Intégration & Sécurité (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const users: Record<string, { token: string; userId: string }> = {};
  const emails: Record<string, string> = {};
  let roomA: any;
  let roomAssigned: any;
  const createdOrderIds: string[] = [];
  const createdInterventionIds: string[] = [];
  let savedOtherShiftsOnBaseDate: any[] = [];
  const suiteStartedAt = new Date();
  const baseDateKey = getDakarDateKey();

  const bearer = (key: string) => `Bearer ${users[key].token}`;
  const atDakar = (hhmm: string, dateKey: string = baseDateKey) =>
    `${dateKey}T${hhmm}:00.000Z`;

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

    const suiteUserIds = Object.values(users).map((u) => u.userId);
    const baseUtc = new Date(`${baseDateKey}T00:00:00.000Z`);
    savedOtherShiftsOnBaseDate = await prisma.workShift.findMany({
      where: {
        date: baseUtc,
        employeeId: { notIn: suiteUserIds },
      },
    });
    if (savedOtherShiftsOnBaseDate.length > 0) {
      await prisma.workShift.deleteMany({
        where: { id: { in: savedOtherShiftsOnBaseDate.map((s) => s.id) } },
      });
    }
  }, 60000);

  afterAll(async () => {
    setTestStaffClockNow(null);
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
          { category: { in: ['STAFF', 'SHIFT_PLANNING'] } },
          ...(roomA && roomAssigned
            ? [{ category: 'MAINTENANCE', roomNumber: { in: [roomA.number, roomAssigned.number] } }]
            : []),
        ],
      },
    });
    await prisma.workShift.deleteMany({
      where: { employeeId: { in: Object.values(users).map((u) => u.userId) } },
    });
    if (savedOtherShiftsOnBaseDate.length > 0) {
      await prisma.workShift.createMany({
        data: savedOtherShiftsOnBaseDate.map((s) => ({
          id: s.id,
          employeeId: s.employeeId,
          date: s.date,
          templateId: s.templateId,
          heureDebut: s.heureDebut,
          heureFin: s.heureFin,
          statut: s.statut,
          teamName: s.teamName,
          isReplacement: s.isReplacement,
          replacedShiftId: s.replacedShiftId,
          notes: s.notes,
        })),
        skipDuplicates: true,
      });
    }
    if (roomA && roomAssigned) {
      await prisma.room.updateMany({
        where: { id: { in: [roomA.id, roomAssigned.id] } },
        data: { status: RoomStatus.FREE, maintenanceReason: null, assignedHousekeeperId: null },
      });
    }
    await app.close();
  }, 60000);

  async function resetStaffShiftsForDate(dateKey: string) {
    const ids = Object.values(users).map((u) => u.userId);
    const prevKey = addDaysToDateKey(dateKey, -1);
    const nextKey = addDaysToDateKey(dateKey, 1);
    await prisma.workShift.deleteMany({
      where: {
        employeeId: { in: ids },
        date: {
          gte: new Date(`${prevKey}T00:00:00.000Z`),
          lte: new Date(`${nextKey}T00:00:00.000Z`),
        },
      },
    });
  }

  it("refuse l'accès à la carte Équipe du jour aux comptes de service et respecte l'ordre Cuisine/Ménage/Technique", async () => {
    setTestStaffClockNow(atDakar('10:00'));
    await resetStaffShiftsForDate(baseDateKey);
    await prisma.workShift.create({
      data: {
        employeeId: users.cookA.userId,
        date: new Date(`${baseDateKey}T00:00:00.000Z`),
        heureDebut: '08:00',
        heureFin: '16:00',
        teamName: 'Matin',
      },
    });

    await request(app.getHttpServer())
      .get('/api/equipe-du-jour')
      .set('Authorization', bearer('cookA'))
      .expect(403);

    const res = await request(app.getHttpServer())
      .get('/api/equipe-du-jour')
      .set('Authorization', bearer('reception'))
      .expect(200);
    expect(res.body.groups.map((g: any) => g.trade)).toEqual(['CUISINE', 'MENAGE', 'TECHNIQUE']);
    expect(res.body.dayMode).toBe('today');
    expect(Array.isArray(res.body.alerts)).toBe(true);
    expect(Array.isArray(res.body.cleaningRooms)).toBe(true);
    expect(res.body.serviceDate).toBe(baseDateKey);
  });

  it('seule la direction planifie dans Planning (403 pour Réception et employés) et workDays est rejeté', async () => {
    setTestStaffClockNow(atDakar('10:00'));

    await request(app.getHttpServer())
      .post('/api/shifts')
      .set('Authorization', bearer('reception'))
      .send({
        employeeId: users.cookB.userId,
        date: baseDateKey,
        heureDebut: '15:00',
        heureFin: '23:00',
      })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/shifts')
      .set('Authorization', bearer('cookA'))
      .send({
        employeeId: users.cookB.userId,
        date: baseDateKey,
        heureDebut: '15:00',
        heureFin: '23:00',
      })
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/administration/comptes/${users.cookB.userId}`)
      .set('Authorization', bearer('direction'))
      .send({ workDays: [1, 2, 3] })
      .expect(400);

    await request(app.getHttpServer())
      .get(`/api/administration/comptes/${users.cookB.userId}/jours-de-travail`)
      .set('Authorization', bearer('direction'))
      .expect(404);
  });

  it("marge de 15 min avant début, traversée de minuit, et refus hors service sans bouton d'auto-activation", async () => {
    await resetStaffShiftsForDate(baseDateKey);

    await prisma.workShift.create({
      data: {
        employeeId: users.cookB.userId,
        date: new Date(`${baseDateKey}T00:00:00.000Z`),
        heureDebut: '15:00',
        heureFin: '23:00',
        teamName: 'Soir',
      },
    });
    await prisma.workShift.create({
      data: {
        employeeId: users.cookC.userId,
        date: new Date(`${baseDateKey}T00:00:00.000Z`),
        heureDebut: '22:00',
        heureFin: '06:00',
        teamName: 'Nuit',
      },
    });

    // 14:44 -> encore trop tôt pour 15:00
    setTestStaffClockNow(atDakar('14:44'));
    const moi1444 = await request(app.getHttpServer())
      .get('/api/equipe-du-jour/moi')
      .set('Authorization', bearer('cookB'))
      .expect(200);
    expect(moi1444.body.inService).toBe(false);
    expect(moi1444.body.message).toContain("Vous n'êtes pas prévu maintenant");

    await request(app.getHttpServer())
      .get('/api/restaurant/kitchen/orders')
      .set('Authorization', bearer('cookB'))
      .expect(403);

    // 14:45 -> ouverture à -15 min
    setTestStaffClockNow(atDakar('14:45'));
    const moi1445 = await request(app.getHttpServer())
      .get('/api/equipe-du-jour/moi')
      .set('Authorization', bearer('cookB'))
      .expect(200);
    expect(moi1445.body.inService).toBe(true);
    await request(app.getHttpServer())
      .get('/api/restaurant/kitchen/orders')
      .set('Authorization', bearer('cookB'))
      .expect(200);

    // 03:00 le lendemain -> service de nuit 22:00->06:00 toujours actif
    const nextDayKey = addDaysToDateKey(baseDateKey, 1);
    setTestStaffClockNow(atDakar('03:00', nextDayKey));
    const nightStatus = await request(app.getHttpServer())
      .get('/api/equipe-du-jour/moi')
      .set('Authorization', bearer('cookC'))
      .expect(200);
    expect(nightStatus.body.inService).toBe(true);

    // 06:05 le lendemain -> service de nuit terminé
    setTestStaffClockNow(atDakar('06:05', nextDayKey));
    const endedNight = await request(app.getHttpServer())
      .get('/api/equipe-du-jour/moi')
      .set('Authorization', bearer('cookC'))
      .expect(200);
    expect(endedNight.body.inService).toBe(false);
    expect(endedNight.body.message).toContain('Vous avez fini votre service');
  });

  it('passation (chevauchement 15h30) et fin sans coupure brutale après 16h00', async () => {
    await resetStaffShiftsForDate(baseDateKey);
    await prisma.workShift.createMany({
      data: [
        {
          employeeId: users.cookA.userId,
          date: new Date(`${baseDateKey}T00:00:00.000Z`),
          heureDebut: '08:00',
          heureFin: '16:00',
          teamName: 'Matin',
        },
        {
          employeeId: users.cookB.userId,
          date: new Date(`${baseDateKey}T00:00:00.000Z`),
          heureDebut: '15:00',
          heureFin: '23:00',
          teamName: 'Soir',
        },
      ],
    });

    // 15:30 passation -> les deux cuisiniers voient les nouvelles commandes
    setTestStaffClockNow(atDakar('15:30'));
    const cooks1530 = await request(app.getHttpServer())
      .get('/api/equipe-du-jour/cuisiniers-en-service')
      .set('Authorization', bearer('service'))
      .expect(200);
    expect(cooks1530.body.cooks.map((c: any) => c.id)).toEqual(
      expect.arrayContaining([users.cookA.userId, users.cookB.userId]),
    );

    let menuProduct = await prisma.restaurantProduct.findFirst({
      where: { status: 'ACTIVE', prepStation: 'CUISINE' },
    });
    if (!menuProduct) {
      const cat =
        (await prisma.restaurantCategory.findFirst()) ||
        (await prisma.restaurantCategory.create({
          data: { name: `Plats Staff ${Date.now()}`, displayOrder: 99 },
        }));
      menuProduct = await prisma.restaurantProduct.create({
        data: {
          name: `Thieboudienne Test ${Date.now()}`,
          categoryId: cat.id,
          priceFcfa: 3500,
          prepStation: 'CUISINE',
          status: 'ACTIVE',
        },
      });
    }

    const startedOrderRes = await request(app.getHttpServer())
      .post('/api/restaurant/orders')
      .set('Authorization', bearer('service'))
      .send({
        destinationType: 'TABLE',
        tableLabel: 'T-Passation',
        action: 'SEND_TO_KITCHEN',
        targetUserId: users.cookA.userId,
        items: [{ productId: menuProduct.id, quantity: 1 }],
      })
      .expect(201);
    createdOrderIds.push(startedOrderRes.body.id);

    await request(app.getHttpServer())
      .patch(`/api/restaurant/orders/${startedOrderRes.body.id}/status`)
      .set('Authorization', bearer('cookA'))
      .send({ status: 'IN_PREPARATION', tempsPreparationMinutes: 15 })
      .expect(200);

    // 16:05 -> cookA a dépassé 16:00 mais a une commande commencée :
    // garde l'accès pour la finir, ne reçoit AUCUNE nouvelle commande
    setTestStaffClockNow(atDakar('16:05'));

    const post1605NewOrder = await request(app.getHttpServer())
      .post('/api/restaurant/orders')
      .set('Authorization', bearer('service'))
      .send({
        destinationType: 'TABLE',
        tableLabel: 'T-Soir',
        action: 'SEND_TO_KITCHEN',
        items: [{ productId: menuProduct.id, quantity: 1 }],
      })
      .expect(201);
    createdOrderIds.push(post1605NewOrder.body.id);

    // Cibler cookA après 16:00 est refusé
    await request(app.getHttpServer())
      .post('/api/restaurant/orders')
      .set('Authorization', bearer('service'))
      .send({
        destinationType: 'TABLE',
        tableLabel: 'T-Refus',
        action: 'SEND_TO_KITCHEN',
        targetUserId: users.cookA.userId,
        items: [{ name: 'Grillade', quantity: 1, unitPriceFcfa: 4000 }],
      })
      .expect(400);

    const listCookAAfter16 = await request(app.getHttpServer())
      .get('/api/restaurant/kitchen/orders')
      .set('Authorization', bearer('cookA'))
      .expect(200);
    expect(listCookAAfter16.body.some((o: any) => o.id === startedOrderRes.body.id)).toBe(true);
    expect(listCookAAfter16.body.some((o: any) => o.id === post1605NewOrder.body.id)).toBe(false);

    const listCookB = await request(app.getHttpServer())
      .get('/api/restaurant/kitchen/orders')
      .set('Authorization', bearer('cookB'))
      .expect(200);
    expect(listCookB.body.some((o: any) => o.id === post1605NewOrder.body.id)).toBe(true);

    // Une fois la commande commencée terminée (READY), cookA n'a plus accès
    await request(app.getHttpServer())
      .patch(`/api/restaurant/orders/${startedOrderRes.body.id}/status`)
      .set('Authorization', bearer('cookA'))
      .send({ status: 'READY' })
      .expect(200);

    const moiAfterFinish = await request(app.getHttpServer())
      .get('/api/equipe-du-jour/moi')
      .set('Authorization', bearer('cookA'))
      .expect(200);
    expect(moiAfterFinish.body.inService).toBe(false);
    expect(moiAfterFinish.body.status).toBe('JOURNEE_TERMINEE');
  });

  it("alerte 1h avant service non couvert, avertissement double service, absence Réception et 'Je ne viendrai pas'", async () => {
    await resetStaffShiftsForDate(baseDateKey);
    const morningShift = await prisma.workShift.create({
      data: {
        employeeId: users.cookA.userId,
        date: new Date(`${baseDateKey}T00:00:00.000Z`),
        heureDebut: '08:00',
        heureFin: '16:00',
        teamName: 'Matin',
      },
    });
    // cookB est prévu le soir (15:00-23:00) pour tester l'avertissement double service
    await prisma.workShift.create({
      data: {
        employeeId: users.cookB.userId,
        date: new Date(`${baseDateKey}T00:00:00.000Z`),
        heureDebut: '15:00',
        heureFin: '23:00',
        teamName: 'Soir',
      },
    });

    // Réception marque cookA absent
    setTestStaffClockNow(atDakar('10:00'));
    await request(app.getHttpServer())
      .post('/api/equipe-du-jour/absences')
      .set('Authorization', bearer('reception'))
      .send({ shiftId: morningShift.id })
      .expect(200);

    // Tentative de remplacer cookA par cookB déjà prévu ce soir -> 409 double service
    const doubleShiftRes = await request(app.getHttpServer())
      .post('/api/equipe-du-jour/remplacants')
      .set('Authorization', bearer('reception'))
      .send({ userId: users.cookB.userId, replacedShiftId: morningShift.id })
      .expect(409);
    expect(doubleShiftRes.body.message).toContain('travaille déjà ce soir : double service. Continuer ?');

    // Confirmation double service -> 200 et cookB devient immédiatement en service à 10:00
    await request(app.getHttpServer())
      .post('/api/equipe-du-jour/remplacants')
      .set('Authorization', bearer('reception'))
      .send({
        userId: users.cookB.userId,
        replacedShiftId: morningShift.id,
        confirmDoubleShift: true,
      })
      .expect(200);

    const cookBStatus = await request(app.getHttpServer())
      .get('/api/equipe-du-jour/moi')
      .set('Authorization', bearer('cookB'))
      .expect(200);
    expect(cookBStatus.body.inService).toBe(true);
    expect(cookBStatus.body.status).toBe('REMPLACANT');

    // Réception modifie les heures pour cette journée
    const dayShift = await prisma.workShift.create({
      data: {
        employeeId: users.cookC.userId,
        date: new Date(`${baseDateKey}T00:00:00.000Z`),
        heureDebut: '09:00',
        heureFin: '14:00',
        teamName: 'Matin',
      },
    });
    await request(app.getHttpServer())
      .patch(`/api/equipe-du-jour/services/${dayShift.id}/horaires`)
      .set('Authorization', bearer('reception'))
      .send({ heureDebut: '08:30', heureFin: '14:30' })
      .expect(200);

    // cookC déclare « Je ne viendrai pas » -> retire uniquement son accès
    await request(app.getHttpServer())
      .post('/api/equipe-du-jour/indisponibilite')
      .set('Authorization', bearer('cookC'))
      .expect(200);
    // Si cookC n'a plus de shift prévu, un deuxième appel est refusé (403, jamais d'auto-activation)
    await request(app.getHttpServer())
      .post('/api/equipe-du-jour/indisponibilite')
      .set('Authorization', bearer('cookC'))
      .expect(403);

    // Retirer les shifts du soir et vérifier alerte 1h avant à 14:15
    await resetStaffShiftsForDate(baseDateKey);
    setTestStaffClockNow(atDakar('14:15'));
    const ov1415 = await request(app.getHttpServer())
      .get('/api/equipe-du-jour')
      .set('Authorization', bearer('reception'))
      .expect(200);
    expect(
      ov1415.body.alerts.some(
        (a: any) =>
          a.kind === 'UNCOVERED_UPCOMING' &&
          a.message === "Personne n'est prévu en cuisine ce soir à 15:00",
      ),
    ).toBe(true);
  });

  it('cible une chambre et une panne vers les personnes en service', async () => {
    setTestStaffClockNow(atDakar('10:00'));
    await resetStaffShiftsForDate(baseDateKey);
    await prisma.workShift.createMany({
      data: [
        {
          employeeId: users.techA.userId,
          date: new Date(`${baseDateKey}T00:00:00.000Z`),
          heureDebut: '08:00',
          heureFin: '16:00',
          teamName: 'Matin',
        },
        {
          employeeId: users.techB.userId,
          date: new Date(`${baseDateKey}T00:00:00.000Z`),
          heureDebut: '08:00',
          heureFin: '16:00',
          teamName: 'Matin',
        },
        {
          employeeId: users.hkA.userId,
          date: new Date(`${baseDateKey}T00:00:00.000Z`),
          heureDebut: '08:00',
          heureFin: '16:00',
          teamName: 'Matin',
        },
        {
          employeeId: users.hkB.userId,
          date: new Date(`${baseDateKey}T00:00:00.000Z`),
          heureDebut: '08:00',
          heureFin: '16:00',
          teamName: 'Matin',
        },
      ],
    });

    await prisma.room.update({
      where: { id: roomAssigned.id },
      data: { status: RoomStatus.CLEANING },
    });

    await request(app.getHttpServer())
      .post(`/api/equipe-du-jour/chambres/${roomAssigned.id}/confier`)
      .set('Authorization', bearer('reception'))
      .send({ housekeeperId: users.hkA.userId })
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/rooms/${roomAssigned.id}`)
      .set('Authorization', bearer('hkB'))
      .expect(403);

    const intervention = await request(app.getHttpServer())
      .post(`/api/rooms/${roomA.id}/intervention`)
      .set('Authorization', bearer('hkA'))
      .send({ issueDescription: 'Climatisation en panne' })
      .expect(201);
    createdInterventionIds.push(intervention.body.id);

    await request(app.getHttpServer())
      .post(`/api/rooms/interventions/${intervention.body.id}/approve`)
      .set('Authorization', bearer('direction'))
      .send({ targetUserId: users.techA.userId })
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/rooms/interventions/${intervention.body.id}`)
      .set('Authorization', bearer('techB'))
      .expect(403);
    await request(app.getHttpServer())
      .post(`/api/rooms/interventions/${intervention.body.id}/complete`)
      .set('Authorization', bearer('techA'))
      .expect(200);
  });
});

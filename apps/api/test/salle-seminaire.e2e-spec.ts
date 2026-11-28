import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaClient, Role } from '@prisma/client';
import * as supertest from 'supertest';
import { SEMINAR_SERVICE_CODES } from '@residence-blue/shared';
import { AppModule } from '../src/app.module';
import { SeminarService } from '../src/seminar/seminar.service';
import { addDaysDakarIso, getDakarTodayIso } from '../src/seminar/seminar-pricing.util';
import { issueDbTestToken } from './auth-test.helper';

const request: any = (supertest as any).default || supertest;

describe('Salle de séminaire — Données, Concurrence, Prix figé & Droits (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let directorToken: string;
  let receptionToken: string;
  let receptionNoAmountsToken: string;
  let housekeepingToken: string;
  let kitchenToken: string;
  let maintenanceToken: string;
  let comptableNoPlanningToken: string;

  const createdBookingIds: string[] = [];
  const createdInvoiceIds: string[] = [];
  const createdUserEmails: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaClient();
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

    const suffix = Date.now();
    const mkUser = async (
      role: Role,
      tag: string,
      opts?: { screenAccess?: Record<string, string>; specialPermissions?: Record<string, boolean> },
    ) => {
      const email = `sem.${tag}.${suffix}@residenceblue.sn`;
      createdUserEmails.push(email);
      const { token } = await issueDbTestToken(prisma, role, { email });
      if (opts) {
        await prisma.user.update({
          where: { email },
          data: {
            ...(opts.screenAccess ? { screenAccess: opts.screenAccess } : {}),
            ...(opts.specialPermissions ? { specialPermissions: opts.specialPermissions } : {}),
          },
        });
      }
      return token;
    };

    directorToken = await mkUser(Role.DIRECTION, 'dir');
    receptionToken = await mkUser(Role.RECEPTION, 'rec');
    receptionNoAmountsToken = await mkUser(Role.RECEPTION, 'rec-noamt', {
      specialPermissions: {
        voir_montants: false,
        encaisser: false,
        annuler_commande_ou_reservation: false,
        voir_journal: false,
      },
    });
    housekeepingToken = await mkUser(Role.HOUSEKEEPING, 'hk');
    kitchenToken = await mkUser(Role.CUISINIER, 'cui');
    maintenanceToken = await mkUser(Role.MAINTENANCE, 'tech');
    comptableNoPlanningToken = await mkUser(Role.COMPTABLE, 'comp', {
      screenAccess: {
        accueil: 'LECTURE',
        planning: 'AUCUN',
        chambres: 'AUCUN',
        clients: 'LECTURE',
        facturation: 'LECTURE',
        rapports: 'LECTURE',
        restaurant: 'AUCUN',
        cuisine: 'AUCUN',
        parametres: 'AUCUN',
      },
    });
  }, 60_000);

  afterAll(async () => {
    if (createdBookingIds.length > 0) {
      await prisma.seminarBooking.deleteMany({
        where: { id: { in: createdBookingIds } },
      });
    }
    if (createdInvoiceIds.length > 0) {
      await prisma.payment.deleteMany({ where: { invoiceId: { in: createdInvoiceIds } } });
      await prisma.invoiceLine.deleteMany({ where: { invoiceId: { in: createdInvoiceIds } } });
      await prisma.invoice.deleteMany({ where: { id: { in: createdInvoiceIds } } });
    }
    await prisma.notificationMessage.deleteMany({
      where: { category: 'SEMINAR', destinationLabel: { contains: 'E2E-VEILLE' } },
    });
    if (createdUserEmails.length > 0) {
      const users = await prisma.user.findMany({
        where: { email: { in: createdUserEmails } },
        select: { id: true },
      });
      const ids = users.map((u) => u.id);
      if (ids.length > 0) {
        await prisma.refreshToken.deleteMany({ where: { userId: { in: ids } } });
        await prisma.user.updateMany({ where: { id: { in: ids } }, data: { isActive: false } });
      }
    }
    await prisma.$disconnect();
    await app.close();
  });

  it('gère réservation simple, multi-jours, anti-chevauchement simultané, annulation libératrice et transitions', async () => {
    // 1. Réservation simple 2 jours (Provisoire) : 2029-04-12 au 2029-04-13
    const createRes = await request(app.getHttpServer())
      .post('/api/seminar-bookings')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({
        clientName: 'SONATEL Thiès',
        clientPhone: '+221 77 111 22 33',
        subject: 'Séminaire annuel',
        startDate: '2029-04-12',
        endDate: '2029-04-13',
        participantsCount: 20,
        coffeeBreak: true,
        lunchOption: 'MENU_1_PLAT',
        status: 'PROVISIONAL',
      });

    expect(createRes.status).toBe(201);
    createdBookingIds.push(createRes.body.id);
    expect(createRes.body.daysCount).toBe(2);
    expect(createRes.body.dailyTotalFcfa).toBe(300000);
    expect(createRes.body.totalFcfa).toBe(600000);
    expect(createRes.body.status).toBe('PROVISIONAL');
    expect(createRes.body.priceSummaryLine).toBe(
      'Salle 100 000 + café 20 x 3 000 + déjeuner 20 x 7 000 = 300 000 FCFA par jour, 2 jours : 600 000 FCFA',
    );

    // 2. Chevauchement partiel (2029-04-13 au 2029-04-15) refusé avec le message exact
    const overlapRes = await request(app.getHttpServer())
      .post('/api/seminar-bookings')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({
        clientName: 'Entreprise B',
        startDate: '2029-04-13',
        endDate: '2029-04-15',
        participantsCount: 10,
        coffeeBreak: false,
        lunchOption: 'NONE',
      });
    expect(overlapRes.status).toBe(409);
    expect(overlapRes.body.message).toBe(
      'La salle est déjà réservée du 12 au 13 avr. par SONATEL Thiès.',
    );

    // 3. Transition Provisoire -> Confirmée
    const confirmRes = await request(app.getHttpServer())
      .post(`/api/seminar-bookings/${createRes.body.id}/confirm`)
      .set('Authorization', `Bearer ${receptionToken}`);
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.status).toBe('CONFIRMED');

    // 4. Annulation sans motif refusée (400), puis avec motif acceptée -> libère les jours
    const cancelNoReason = await request(app.getHttpServer())
      .post(`/api/seminar-bookings/${createRes.body.id}/cancel`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({ reason: '' });
    expect(cancelNoReason.status).toBe(400);

    const cancelOk = await request(app.getHttpServer())
      .post(`/api/seminar-bookings/${createRes.body.id}/cancel`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({ reason: 'Reporté au mois suivant par le client' });
    expect(cancelOk.status).toBe(200);
    expect(cancelOk.body.status).toBe('CANCELLED');

    // 5. Deux requêtes SIMULTANÉES sur le créneau désormais libéré : UNE SEULE réussit (contrainte EXCLUDE USING gist)
    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/seminar-bookings')
        .set('Authorization', `Bearer ${receptionToken}`)
        .send({
          clientName: 'Concurrent Alpha',
          startDate: '2029-04-12',
          endDate: '2029-04-12',
          participantsCount: 12,
          coffeeBreak: false,
          lunchOption: 'NONE',
        }),
      request(app.getHttpServer())
        .post('/api/seminar-bookings')
        .set('Authorization', `Bearer ${receptionToken}`)
        .send({
          clientName: 'Concurrent Beta',
          startDate: '2029-04-12',
          endDate: '2029-04-12',
          participantsCount: 15,
          coffeeBreak: false,
          lunchOption: 'NONE',
        }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);
    const winner = r1.status === 201 ? r1 : r2;
    createdBookingIds.push(winner.body.id);
  });

  it('fige le prix après modification du catalogue, rejette un prix navigateur, et limite la surcharge à la DIRECTION', async () => {
    // 1. Prix envoyé par le navigateur rejeté (400)
    const tampered = await request(app.getHttpServer())
      .post('/api/seminar-bookings')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({
        clientName: 'Client Falsifié',
        startDate: '2029-05-10',
        endDate: '2029-05-10',
        participantsCount: 10,
        coffeeBreak: false,
        lunchOption: 'NONE',
        totalFcfa: 500,
      });
    expect(tampered.status).toBe(400);

    // 2. Surcharge manuelle refusée pour la réception (403)
    const recOverride = await request(app.getHttpServer())
      .post('/api/seminar-bookings')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({
        clientName: 'Client Réception',
        startDate: '2029-05-10',
        endDate: '2029-05-10',
        participantsCount: 10,
        coffeeBreak: false,
        lunchOption: 'NONE',
        overrideTotalFcfa: 80000,
        priceOverrideReason: 'Essai réception',
      });
    expect(recOverride.status).toBe(403);

    // 3. Surcharge manuelle acceptée pour la DIRECTION avec motif + journal
    const dirOverride = await request(app.getHttpServer())
      .post('/api/seminar-bookings')
      .set('Authorization', `Bearer ${directorToken}`)
      .send({
        clientName: 'Association Thiès',
        startDate: '2029-05-10',
        endDate: '2029-05-10',
        participantsCount: 10,
        coffeeBreak: false,
        lunchOption: 'NONE',
        overrideTotalFcfa: 85000,
        priceOverrideReason: 'Tarif associatif validé direction',
      });
    expect(dirOverride.status).toBe(201);
    createdBookingIds.push(dirOverride.body.id);
    expect(dirOverride.body.totalFcfa).toBe(85000);
    expect(dirOverride.body.priceOverriddenByDirector).toBe(true);

    const auditOverride = await prisma.auditLog.findFirst({
      where: { entity: 'SeminarBooking', entityId: dirOverride.body.id, action: 'SEMINAR_PRICE_OVERRIDE' },
    });
    expect(auditOverride).not.toBeNull();

    // 4. Réservation au prix catalogue puis changement du tarif salle -> ancienne réservation figée, nouvelle prend le nouveau tarif
    const beforeChange = await request(app.getHttpServer())
      .post('/api/seminar-bookings')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({
        clientName: 'Client Avant Hausse',
        startDate: '2029-05-15',
        endDate: '2029-05-15',
        participantsCount: 10,
        coffeeBreak: false,
        lunchOption: 'NONE',
      });
    expect(beforeChange.status).toBe(201);
    createdBookingIds.push(beforeChange.body.id);
    expect(beforeChange.body.totalFcfa).toBe(100000);

    const roomSvc = await prisma.extraServiceItem.findUnique({
      where: { code: SEMINAR_SERVICE_CODES.ROOM },
    });
    expect(roomSvc).not.toBeNull();
    const originalPrice = roomSvc!.priceFcfa;

    try {
      await prisma.extraServiceItem.update({
        where: { id: roomSvc!.id },
        data: { priceFcfa: 115000 },
      });

      // Ancienne réservation toujours figée à 100 000 FCFA
      const reloadedBefore = await request(app.getHttpServer())
        .get(`/api/seminar-bookings/${beforeChange.body.id}`)
        .set('Authorization', `Bearer ${receptionToken}`);
      expect(reloadedBefore.status).toBe(200);
      expect(reloadedBefore.body.totalFcfa).toBe(100000);

      // Nouvelle réservation prend 115 000 FCFA
      const afterChange = await request(app.getHttpServer())
        .post('/api/seminar-bookings')
        .set('Authorization', `Bearer ${receptionToken}`)
        .send({
          clientName: 'Client Après Hausse',
          startDate: '2029-05-16',
          endDate: '2029-05-16',
          participantsCount: 10,
          coffeeBreak: false,
          lunchOption: 'NONE',
        });
      expect(afterChange.status).toBe(201);
      createdBookingIds.push(afterChange.body.id);
      expect(afterChange.body.totalFcfa).toBe(115000);
    } finally {
      await prisma.extraServiceItem.update({
        where: { id: roomSvc!.id },
        data: { priceFcfa: originalPrice },
      });
    }
  });

  it('applique le RBAC strict (403 ménage, cuisinier, technicien, comptable sans Planning ; montants masqués sans voir_montants)', async () => {
    for (const token of [
      housekeepingToken,
      kitchenToken,
      maintenanceToken,
      comptableNoPlanningToken,
    ]) {
      const getRes = await request(app.getHttpServer())
        .get('/api/seminar-bookings')
        .set('Authorization', `Bearer ${token}`);
      expect(getRes.status).toBe(403);

      const postRes = await request(app.getHttpServer())
        .post('/api/seminar-bookings')
        .set('Authorization', `Bearer ${token}`)
        .send({
          clientName: 'Test Interdit',
          startDate: '2029-06-01',
          endDate: '2029-06-01',
          participantsCount: 5,
          coffeeBreak: false,
          lunchOption: 'NONE',
        });
      expect(postRes.status).toBe(403);
    }

    // Sans voir_montants : peut lire la liste Planning mais tous les montants sont masqués (null)
    const noAmtList = await request(app.getHttpServer())
      .get('/api/seminar-bookings?month=2029-05')
      .set('Authorization', `Bearer ${receptionNoAmountsToken}`);
    expect(noAmtList.status).toBe(200);
    expect(Array.isArray(noAmtList.body)).toBe(true);
    if (noAmtList.body.length > 0) {
      expect(noAmtList.body[0].totalFcfa).toBeNull();
      expect(noAmtList.body[0].dailyTotalFcfa).toBeNull();
      expect(noAmtList.body[0].priceSummaryLine).toBeNull();
    }
  });

  it('gère facturation unique liée (lignes & totaux exacts), annulée non facturable, info Cuisine sans nom ni prix, Accueil et cloche veille 17h', async () => {
    // 1. Créer une réservation confirmée pour facturation (2 jours, 20 pers., café + menu 1 plat => 600 000 FCFA)
    const toInvoice = await request(app.getHttpServer())
      .post('/api/seminar-bookings')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({
        clientName: 'SENELEC Thiès',
        billingNinea: '001122334 2G3',
        startDate: '2029-07-10',
        endDate: '2029-07-11',
        participantsCount: 20,
        coffeeBreak: true,
        lunchOption: 'MENU_1_PLAT',
        status: 'CONFIRMED',
      });
    expect(toInvoice.status).toBe(201);
    createdBookingIds.push(toInvoice.body.id);

    const invRes = await request(app.getHttpServer())
      .post(`/api/seminar-bookings/${toInvoice.body.id}/invoice`)
      .set('Authorization', `Bearer ${receptionToken}`);
    expect(invRes.status).toBe(201);
    const invoice = invRes.body.invoice;
    createdInvoiceIds.push(invoice.id);
    expect(invRes.body.booking.invoiceId).toBe(invoice.id);
    expect(invoice.totalFcfa).toBe(600000);
    expect(invoice.tourismTaxFcfa).toBe(0);
    expect(invoice.lines).toHaveLength(3);

    // 2e facturation refusée (409)
    const secondInv = await request(app.getHttpServer())
      .post(`/api/seminar-bookings/${toInvoice.body.id}/invoice`)
      .set('Authorization', `Bearer ${receptionToken}`);
    expect(secondInv.status).toBe(409);

    // 2. Réservation annulée non facturable (400)
    const toCancel = await request(app.getHttpServer())
      .post('/api/seminar-bookings')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({
        clientName: 'Client Annulé',
        startDate: '2029-07-20',
        endDate: '2029-07-20',
        participantsCount: 10,
        coffeeBreak: false,
        lunchOption: 'NONE',
        status: 'CONFIRMED',
      });
    expect(toCancel.status).toBe(201);
    createdBookingIds.push(toCancel.body.id);

    await request(app.getHttpServer())
      .post(`/api/seminar-bookings/${toCancel.body.id}/cancel`)
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({ reason: 'Annulation client test' });

    const invCancelled = await request(app.getHttpServer())
      .post(`/api/seminar-bookings/${toCancel.body.id}/invoice`)
      .set('Authorization', `Bearer ${receptionToken}`);
    expect(invCancelled.status).toBe(400);

    // 3. Séminaire du jour (date Dakar) -> info Cuisine (sans nom ni prix, hors flux commandes) + Accueil
    const todayIso = getDakarTodayIso();
    // Nettoyer d'éventuelles réservations actives sur todayIso dans residence_blue_e2e
    const existingToday = await prisma.seminarBooking.findMany({
      where: {
        status: { in: ['PROVISIONAL', 'CONFIRMED'] },
        startDate: { lte: new Date(`${todayIso}T00:00:00.000Z`) },
        endDate: { gte: new Date(`${todayIso}T00:00:00.000Z`) },
      },
    });
    if (existingToday.length > 0) {
      await prisma.seminarBooking.deleteMany({
        where: { id: { in: existingToday.map((b) => b.id) } },
      });
    }

    const todayRes = await request(app.getHttpServer())
      .post('/api/seminar-bookings')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({
        clientName: 'CONFIDENTIEL-ENTREPRISE-XYZ',
        startDate: todayIso,
        endDate: todayIso,
        participantsCount: 20,
        coffeeBreak: true,
        lunchOption: 'MENU_1_PLAT',
        status: 'CONFIRMED',
      });
    expect(todayRes.status).toBe(201);
    createdBookingIds.push(todayRes.body.id);

    // Cuisine lit /kitchen/today : pas de nom d'entreprise ni de prix !
    const kitchenRes = await request(app.getHttpServer())
      .get('/api/seminar-bookings/kitchen/today')
      .set('Authorization', `Bearer ${kitchenToken}`);
    expect(kitchenRes.status).toBe(200);
    expect(kitchenRes.body.hasSeminar).toBe(true);
    expect(kitchenRes.body.lunchLine).toBe(
      "Aujourd'hui : séminaire, 20 pauses déjeuner (menu 1 plat)",
    );
    expect(kitchenRes.body.coffeeBadge).toBe("Aujourd'hui : séminaire, 20 pauses-café");
    const rawKitchenJson = JSON.stringify(kitchenRes.body);
    expect(rawKitchenJson).not.toContain('CONFIDENTIEL-ENTREPRISE-XYZ');
    expect(rawKitchenJson).not.toContain('100000');
    expect(rawKitchenJson).not.toContain('300000');

    // Ne doit pas apparaître dans le flux des commandes Cuisine
    const kitchenOrdersRes = await request(app.getHttpServer())
      .get('/api/restaurant/orders')
      .set('Authorization', `Bearer ${kitchenToken}`);
    if (kitchenOrdersRes.status === 200) {
      expect(JSON.stringify(kitchenOrdersRes.body)).not.toContain('CONFIDENTIEL-ENTREPRISE-XYZ');
    }

    // Accueil : 1 ligne avec nom d'entreprise pour Réception
    const accueilRes = await request(app.getHttpServer())
      .get('/api/seminar-bookings/accueil/today')
      .set('Authorization', `Bearer ${receptionToken}`);
    expect(accueilRes.status).toBe(200);
    expect(accueilRes.body.hasSeminar).toBe(true);
    expect(accueilRes.body.summaryLine).toBe(
      "Séminaire aujourd'hui : CONFIDENTIEL-ENTREPRISE-XYZ, 20 personnes",
    );

    // 4. Notification cloche la veille à 17 h (heure de Dakar)
    const tomorrowIso = addDaysDakarIso(todayIso, 1);
    const existingTomorrow = await prisma.seminarBooking.findMany({
      where: {
        status: { in: ['PROVISIONAL', 'CONFIRMED'] },
        startDate: { lte: new Date(`${tomorrowIso}T00:00:00.000Z`) },
        endDate: { gte: new Date(`${tomorrowIso}T00:00:00.000Z`) },
      },
    });
    if (existingTomorrow.length > 0) {
      await prisma.seminarBooking.deleteMany({
        where: { id: { in: existingTomorrow.map((b) => b.id) } },
      });
    }

    const tomorrowRes = await request(app.getHttpServer())
      .post('/api/seminar-bookings')
      .set('Authorization', `Bearer ${receptionToken}`)
      .send({
        clientName: 'E2E-VEILLE Corp',
        startDate: tomorrowIso,
        endDate: tomorrowIso,
        participantsCount: 20,
        coffeeBreak: true,
        lunchOption: 'MENU_1_PLAT',
        status: 'CONFIRMED',
      });
    expect(tomorrowRes.status).toBe(201);
    createdBookingIds.push(tomorrowRes.body.id);

    const seminarService = app.get(SeminarService);
    // Avant 17h Dakar (16h59) -> 0 notif
    const before17 = await seminarService.dispatchEveReminders(new Date(`${todayIso}T16:59:00.000Z`));
    expect(before17).toBe(0);

    // À 17h05 Dakar -> 1 notif envoyée dans la cloche Réception & Direction
    const at17 = await seminarService.dispatchEveReminders(new Date(`${todayIso}T17:05:00.000Z`));
    expect(at17).toBeGreaterThanOrEqual(1);

    // Pas de doublon au second appel
    const secondCall = await seminarService.dispatchEveReminders(new Date(`${todayIso}T17:10:00.000Z`));
    expect(secondCall).toBe(0);

    const bellRes = await request(app.getHttpServer())
      .get('/api/notifications')
      .set('Authorization', `Bearer ${receptionToken}`);
    expect(bellRes.status).toBe(200);
    const seminarBell = (bellRes.body.items || []).find(
      (n: any) =>
        n.category === 'SEMINAR' &&
        n.title ===
          'Demain : séminaire, salle réservée, 20 participants, pause-café et déjeuner (menu)',
    );
    expect(seminarBell).toBeDefined();
  });
});

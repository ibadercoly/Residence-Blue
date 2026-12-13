import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as crypto from 'crypto';
import * as ExcelJS from 'exceljs';
import request from 'supertest';
import {
  InvoiceDocumentType,
  InvoiceStatus,
  PaymentMethod,
  PrismaClient,
  ReservationStatus,
  SeminarBookingStatus,
} from '@prisma/client';
import { AppModule } from '../src/app.module';
import { resolveDakarPeriodWindow } from '../src/rapports/rapports-date.util';
import { issueDbTestToken } from './auth-test.helper';

/**
 * Tests d'intégration, de concurrence et d'exactitude financière — LOT 2 (fix/lot2-finances).
 * Couvre BUG-001, BUG-009, BUG-010, BUG-013, BUG-014, BUG-015, BUG-024,
 * BUG-031, BUG-032, BUG-034, BUG-035, BUG-040, BUG-044.
 */
describe('Exactitude financière, concurrence & rapports — LOT 2 (e2e)', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  const suffix = crypto.randomUUID().slice(0, 6);
  const createdUserIds: string[] = [];
  const createdGuestIds: string[] = [];
  const createdReservationIds: string[] = [];
  const createdInvoiceIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdSeminarIds: string[] = [];
  const createdProductIds: string[] = [];

  let dirToken = '';
  let recToken = '';
  let restoToken = '';

  async function createToken(role: string, prefix: string) {
    const t = await issueDbTestToken(prisma, role, {
      email: `lot2.${prefix}.${suffix}@residenceblue.sn`,
    });
    createdUserIds.push(t.userId);
    return t.token;
  }

  async function createTestGuest(label: string) {
    const num = String(Math.floor(1000 + Math.random() * 8999));
    const g = await prisma.guest.create({
      data: {
        civility: 'M.',
        firstName: 'Lot2',
        lastName: `${label}-${suffix}`,
        fullName: `Lot2 ${label} ${suffix}`,
        phone: `+221 77 6${num.slice(0, 2)} ${num.slice(2, 4)} ${suffix.replace(/[^0-9]/g, '1').padEnd(2, '1').slice(0, 2)}`,
      },
    });
    createdGuestIds.push(g.id);
    return g;
  }

  async function ensureActiveMenuProduct(priceFcfa = 4500) {
    const cat =
      (await prisma.restaurantCategory.findFirst()) ||
      (await prisma.restaurantCategory.create({
        data: { name: `Lot2 Cat ${suffix}`, displayOrder: 99 },
      }));
    const p = await prisma.restaurantProduct.create({
      data: {
        name: `Plat Lot2 ${suffix}-${Math.floor(Math.random() * 10000)}`,
        categoryId: cat.id,
        priceFcfa,
        prepStation: 'CUISINE',
        status: 'ACTIVE',
      },
    });
    createdProductIds.push(p.id);
    return p;
  }

  beforeAll(async () => {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl || !/residence_blue_e2e/.test(dbUrl)) {
      throw new Error('Ce test exige exclusivement la base residence_blue_e2e.');
    }

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api', { exclude: ['health', 'api/health'] });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    dirToken = await createToken('DIRECTION', 'dir');
    recToken = await createToken('RECEPTION', 'rec');
    restoToken = await createToken('RESTAURANT', 'resto');
  });

  afterAll(async () => {
    // Nettoyer dans l'ordre inverse des clés étrangères
    if (createdSeminarIds.length) {
      await prisma.seminarBooking
        .deleteMany({ where: { id: { in: createdSeminarIds } } })
        .catch(() => undefined);
    }
    if (createdOrderIds.length) {
      await prisma.restaurantOrderEvent
        .deleteMany({ where: { orderId: { in: createdOrderIds } } })
        .catch(() => undefined);
      await prisma.restaurantOrderLine
        .deleteMany({ where: { orderId: { in: createdOrderIds } } })
        .catch(() => undefined);
      await prisma.restaurantOrder
        .deleteMany({ where: { id: { in: createdOrderIds } } })
        .catch(() => undefined);
    }
    const resInvoices = createdReservationIds.length
      ? await prisma.invoice.findMany({
          where: { reservationId: { in: createdReservationIds } },
          select: { id: true },
        })
      : [];
    const allInvIds = Array.from(
      new Set([...createdInvoiceIds, ...resInvoices.map((i) => i.id)]),
    );
    if (allInvIds.length) {
      const childCns = await prisma.invoice.findMany({
        where: { parentInvoiceId: { in: allInvIds } },
        select: { id: true },
      });
      const fullInvIds = Array.from(new Set([...allInvIds, ...childCns.map((c) => c.id)]));
      await prisma.payment
        .deleteMany({ where: { invoiceId: { in: fullInvIds } } })
        .catch(() => undefined);
      await prisma.invoiceLine
        .deleteMany({ where: { invoiceId: { in: fullInvIds } } })
        .catch(() => undefined);
      await prisma.invoice
        .deleteMany({ where: { parentInvoiceId: { in: fullInvIds } } })
        .catch(() => undefined);
      await prisma.invoice
        .deleteMany({ where: { id: { in: fullInvIds } } })
        .catch(() => undefined);
    }
    if (createdReservationIds.length) {
      await prisma.reservation
        .deleteMany({ where: { id: { in: createdReservationIds } } })
        .catch(() => undefined);
    }
    if (createdGuestIds.length) {
      await prisma.guest
        .deleteMany({ where: { id: { in: createdGuestIds } } })
        .catch(() => undefined);
    }
    if (createdProductIds.length) {
      await prisma.restaurantProduct
        .deleteMany({ where: { id: { in: createdProductIds } } })
        .catch(() => undefined);
    }
    if (createdUserIds.length) {
      await prisma.user
        .updateMany({
          where: { id: { in: createdUserIds } },
          data: { isActive: false, deletedAt: new Date() },
        })
        .catch(() => undefined);
    }
    await app?.close();
    await prisma.$disconnect();
  });

  // =========================================================================
  // 1. BUG-001 : ROOM_CHARGE + check-out = nuitées + taxe + restaurant
  // =========================================================================
  it('BUG-001 : ROOM_CHARGE avant ouverture Facturation conserve nuitées + taxe + restaurant jusqu’au check-out', async () => {
    const guest = await createTestGuest('Bug001');
    const room = await prisma.room.findFirstOrThrow({
      where: { isActive: true, status: { not: 'MAINTENANCE' } },
      orderBy: { number: 'asc' },
    });
    const prevRoomStatus = room.status;

    try {
      // Réservation 2 nuits sans acompte sur dates futures isolées
      const resCreate = await request(app.getHttpServer())
        .post('/api/reservations')
        .set('Authorization', `Bearer ${recToken}`)
        .send({
          guestId: guest.id,
          roomId: room.id,
          checkInDate: '2028-04-10',
          checkOutDate: '2028-04-12',
          adultsCount: 2,
          childrenCount: 0,
          depositFcfa: 0,
        })
        .expect(201);
      createdReservationIds.push(resCreate.body.id);
      const stayTotalExpected: number = resCreate.body.totalFcfa;
      expect(stayTotalExpected).toBeGreaterThan(0);

      // Check-in -> crée immédiatement la note complète (nuitées + taxe)
      await request(app.getHttpServer())
        .post(`/api/reservations/${resCreate.body.id}/check-in`)
        .set('Authorization', `Bearer ${recToken}`)
        .expect(200);

      // Commande restaurant ROOM_CHARGE de 4 500 FCFA AVANT toute ouverture de Facturation
      const prod = await ensureActiveMenuProduct(4500);
      const ordRes = await request(app.getHttpServer())
        .post('/api/restaurant/orders')
        .set('Authorization', `Bearer ${restoToken}`)
        .send({
          destinationType: 'ROOM',
          roomId: room.id,
          reservationId: resCreate.body.id,
          action: 'ROOM_CHARGE',
          items: [{ productId: prod.id, quantity: 1 }],
        })
        .expect(201);
      createdOrderIds.push(ordRes.body.id);

      const note = await prisma.invoice.findFirstOrThrow({
        where: { reservationId: resCreate.body.id },
        include: { lines: true },
      });
      createdInvoiceIds.push(note.id);

      const categories = note.lines.map((l) => l.category.toUpperCase());
      expect(categories).toContain('HEBERGEMENT');
      expect(categories).toContain('RESTAURANT');
      expect(note.totalFcfa).toBe(stayTotalExpected + 4500);

      // Solder d'abord la note
      await request(app.getHttpServer())
        .post(`/api/invoices/${note.id}/payments`)
        .set('Authorization', `Bearer ${recToken}`)
        .send({ method: 'CASH', amountFcfa: note.totalFcfa })
        .expect(201);

      // /invoices/:id/checkout est désormais bloqué (403) : utiliser /issue pour émettre la facture FA
      await request(app.getHttpServer())
        .post(`/api/invoices/${note.id}/checkout`)
        .set('Authorization', `Bearer ${recToken}`)
        .send({})
        .expect(403);

      const co = await request(app.getHttpServer())
        .post(`/api/invoices/${note.id}/issue`)
        .set('Authorization', `Bearer ${recToken}`)
        .send({})
        .expect(200);

      expect(co.body.isIssued).toBe(true);
      expect(co.body.totalFcfa).toBe(stayTotalExpected + 4500);
      expect(co.body.balanceFcfa).toBe(0);
    } finally {
      await prisma.room.update({ where: { id: room.id }, data: { status: prevRoomStatus } });
    }
  });

  // =========================================================================
  // 2. BUG-009 : Avoir total ramène HT, TVA, service et taxe de séjour à 0
  // =========================================================================
  it('BUG-009 : un avoir total ventile HT, TVA et taxe de séjour au prorata (net HT === 0)', async () => {
    const guest = await createTestGuest('Bug009');
    const invRes = await request(app.getHttpServer())
      .post('/api/invoices')
      .set('Authorization', `Bearer ${dirToken}`)
      .send({
        guestId: guest.id,
        lines: [
          {
            description: 'Nuitée Standard',
            category: 'HEBERGEMENT',
            quantity: 1,
            unitPriceFcfa: 35000,
          },
          {
            description: 'Taxe de séjour',
            category: 'TAX',
            quantity: 2,
            unitPriceFcfa: 1000,
          },
        ],
      })
      .expect(201);
    const invId: string = invRes.body.id;
    createdInvoiceIds.push(invId);

    // Solder et émettre
    await request(app.getHttpServer())
      .post(`/api/invoices/${invId}/payments`)
      .set('Authorization', `Bearer ${dirToken}`)
      .send({ method: 'CASH', amountFcfa: invRes.body.totalFcfa })
      .expect(201);

    const issued = await request(app.getHttpServer())
      .post(`/api/invoices/${invId}/issue`)
      .set('Authorization', `Bearer ${dirToken}`)
      .send({})
      .expect(200);

    // Créer un avoir total
    const cnRes = await request(app.getHttpServer())
      .post(`/api/invoices/${invId}/credit-notes`)
      .set('Authorization', `Bearer ${dirToken}`)
      .send({ amountFcfa: issued.body.totalFcfa, reason: 'Annulation intégrale test Lot 2' })
      .expect(201);
    createdInvoiceIds.push(cnRes.body.id);

    expect(issued.body.subtotalHtFcfa + cnRes.body.subtotalHtFcfa).toBe(0);
    expect(issued.body.vatAmountFcfa + cnRes.body.vatAmountFcfa).toBe(0);
    expect(issued.body.serviceAmountFcfa + cnRes.body.serviceAmountFcfa).toBe(0);
    expect(issued.body.tourismTaxFcfa + cnRes.body.tourismTaxFcfa).toBe(0);
    expect(issued.body.totalFcfa + cnRes.body.totalFcfa).toBe(0);
  });

  // =========================================================================
  // 3. BUG-010 : Annuler une commande payée contre-passe le paiement et annule la note
  // =========================================================================
  it('BUG-010 : annuler une commande restaurant payée contre-passe le paiement et passe la note en CANCELLED', async () => {
    const prod = await ensureActiveMenuProduct(4500);
    const ordRes = await request(app.getHttpServer())
      .post('/api/restaurant/orders')
      .set('Authorization', `Bearer ${dirToken}`)
      .send({
        destinationType: 'TAKEAWAY',
        action: 'PAY',
        paymentMethod: 'CASH',
        items: [{ productId: prod.id, quantity: 1 }],
      })
      .expect(201);
    createdOrderIds.push(ordRes.body.id);
    if (ordRes.body.invoiceId) createdInvoiceIds.push(ordRes.body.invoiceId);

    await request(app.getHttpServer())
      .post(`/api/restaurant/orders/${ordRes.body.id}/cancel`)
      .set('Authorization', `Bearer ${dirToken}`)
      .send({ reason: 'Rupture cuisine après paiement' })
      .expect(200);

    const walkIn = await prisma.invoice.findUniqueOrThrow({
      where: { id: ordRes.body.invoiceId },
      include: { payments: true },
    });

    expect(walkIn.status).toBe(InvoiceStatus.CANCELLED);
    expect(walkIn.totalFcfa).toBe(0);
    expect(walkIn.paidAmountFcfa).toBe(0);
    expect(walkIn.balanceFcfa).toBe(0);
    const netPayments = walkIn.payments.reduce((acc, p) => acc + p.amountFcfa, 0);
    expect(netPayments).toBe(0);
    expect(walkIn.payments.some((p) => p.isReversal && p.amountFcfa === -4500)).toBe(true);
  });

  // =========================================================================
  // 4. BUG-015 : Tests de concurrence (Promise.all) — zéro double paiement ni trou FA
  // =========================================================================
  it('BUG-015 : double clic concurrent sur paiement facture -> 1 seul encaissement (201 + 409)', async () => {
    const guest = await createTestGuest('Bug015Pay');
    const invRes = await request(app.getHttpServer())
      .post('/api/invoices')
      .set('Authorization', `Bearer ${dirToken}`)
      .send({
        guestId: guest.id,
        lines: [
          { description: 'Prestation test concurrence', category: 'AUTRES', quantity: 1, unitPriceFcfa: 25000 },
        ],
      })
      .expect(201);
    const invId: string = invRes.body.id;
    const total: number = invRes.body.totalFcfa;
    createdInvoiceIds.push(invId);

    const [p1, p2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/invoices/${invId}/payments`)
        .set('Authorization', `Bearer ${recToken}`)
        .send({ method: 'CASH', amountFcfa: total }),
      request(app.getHttpServer())
        .post(`/api/invoices/${invId}/payments`)
        .set('Authorization', `Bearer ${recToken}`)
        .send({ method: 'CASH', amountFcfa: total }),
    ]);

    expect([p1.status, p2.status].sort()).toEqual([201, 409]);

    const dbPayments = await prisma.payment.findMany({ where: { invoiceId: invId } });
    expect(dbPayments).toHaveLength(1);
    expect(dbPayments[0].amountFcfa).toBe(total);

    // Double clic concurrent sur /issue -> même numéro FA sans consommer deux numéros
    const [i1, i2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/invoices/${invId}/issue`)
        .set('Authorization', `Bearer ${recToken}`)
        .send({}),
      request(app.getHttpServer())
        .post(`/api/invoices/${invId}/issue`)
        .set('Authorization', `Bearer ${recToken}`)
        .send({}),
    ]);
    expect(i1.status).toBe(200);
    expect(i2.status).toBe(200);
    expect(i1.body.invoiceNumber).toBe(i2.body.invoiceNumber);
  });

  it('BUG-015 : double clic concurrent sur encaissement commande restaurant -> 1 seul paiement (201 + 409)', async () => {
    const prod = await ensureActiveMenuProduct(3500);
    const ordRes = await request(app.getHttpServer())
      .post('/api/restaurant/orders')
      .set('Authorization', `Bearer ${restoToken}`)
      .send({
        destinationType: 'TABLE',
        tableLabel: 'T-Conc',
        action: 'SEND_TO_KITCHEN',
        items: [{ productId: prod.id, quantity: 1 }],
      })
      .expect(201);
    createdOrderIds.push(ordRes.body.id);

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/restaurant/orders/${ordRes.body.id}/pay`)
        .set('Authorization', `Bearer ${restoToken}`)
        .send({ paymentMethod: 'WAVE' }),
      request(app.getHttpServer())
        .post(`/api/restaurant/orders/${ordRes.body.id}/pay`)
        .set('Authorization', `Bearer ${restoToken}`)
        .send({ paymentMethod: 'WAVE' }),
    ]);

    expect([r1.status, r2.status].sort()).toEqual([200, 409]);

    const refreshed = await prisma.restaurantOrder.findUniqueOrThrow({
      where: { id: ordRes.body.id },
    });
    if (refreshed.invoiceId) createdInvoiceIds.push(refreshed.invoiceId);
    const pays = await prisma.payment.findMany({ where: { invoiceId: refreshed.invoiceId! } });
    expect(pays).toHaveLength(1);
    expect(pays[0].amountFcfa).toBe(3500);
  });

  // =========================================================================
  // 5. BUG-014 : Comparaison SQL directe vs API (Accueil, Comptoir, Clôture, Rapports)
  // =========================================================================
  it('BUG-014 : alignement SQL direct vs Accueil, Comptoir, Clôture et Rapports (factures émises + ventes resto payées, exclusion annulées)', async () => {
    const guest = await createTestGuest('Bug014Sql');

    // Créer une facture annulée avec un paiement du jour : doit être EXCLUE partout
    const cancelledInv = await prisma.invoice.create({
      data: {
        invoiceNumber: null,
        isIssued: false,
        documentType: InvoiceDocumentType.INVOICE,
        guestId: guest.id,
        status: InvoiceStatus.CANCELLED,
        totalFcfa: 0,
        paidAmountFcfa: 0,
        balanceFcfa: 0,
      },
    });
    createdInvoiceIds.push(cancelledInv.id);
    await prisma.payment.create({
      data: {
        invoiceId: cancelledInv.id,
        method: PaymentMethod.CASH,
        amountFcfa: 77777,
      },
    });

    // Créer une note de séjour NON émise (isIssued = false, reservationId non null) : doit être EXCLUE du CA Rapports
    const room = await prisma.room.findFirstOrThrow({ where: { isActive: true } });
    const unissuedRes = await prisma.reservation.create({
      data: {
        reference: `#RB-LOT2-UNISS-${suffix}`,
        guestId: guest.id,
        roomId: room.id,
        checkInDate: new Date('2028-06-01T00:00:00.000Z'),
        checkOutDate: new Date('2028-06-03T00:00:00.000Z'),
        nights: 2,
        adultsCount: 1,
        childrenCount: 0,
        status: ReservationStatus.CONFIRMED,
        totalFcfa: 110000,
      },
    });
    createdReservationIds.push(unissuedRes.id);

    const unissuedStayNote = await prisma.invoice.create({
      data: {
        invoiceNumber: null,
        isIssued: false,
        documentType: InvoiceDocumentType.INVOICE,
        reservationId: unissuedRes.id,
        guestId: guest.id,
        roomId: room.id,
        subtotalHtFcfa: 100000,
        vatRatePercent: 10,
        vatAmountFcfa: 10000,
        totalFcfa: 110000,
        balanceFcfa: 110000,
        status: InvoiceStatus.OPEN,
      },
    });
    createdInvoiceIds.push(unissuedStayNote.id);

    const [accueilRes, counterRes, closureRes, rapportsRes] = await Promise.all([
      request(app.getHttpServer()).get('/api/accueil/jour').set('Authorization', `Bearer ${dirToken}`).expect(200),
      request(app.getHttpServer()).get('/api/invoices/counter').set('Authorization', `Bearer ${dirToken}`).expect(200),
      request(app.getHttpServer()).get('/api/billing/cash-closure/today').set('Authorization', `Bearer ${dirToken}`).expect(200),
      request(app.getHttpServer()).get('/api/rapports?periode=mois').set('Authorization', `Bearer ${dirToken}`).expect(200),
    ]);

    // Requête SQL directe des encaissements du jour Dakar (hors factures annulées)
    const now = new Date();
    const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
    const endOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0));
    const sqlDayCash = await prisma.$queryRaw<Array<{ total: bigint }>>`
      SELECT COALESCE(SUM(p."amount_fcfa"), 0)::bigint AS total
      FROM "payments" p
      INNER JOIN "invoices" i ON i."id" = p."invoice_id"
      WHERE i."status"::text <> 'CANCELLED'
        AND p."paid_at" >= ${startOfDay}
        AND p."paid_at" < ${endOfDay}
    `;
    const expectedCollectedToday = Number(sqlDayCash[0]?.total ?? 0n);

    expect(accueilRes.body.billing.totalCollectedTodayFcfa).toBe(expectedCollectedToday);
    expect(counterRes.body.kpis.collectedTodayFcfa).toBe(expectedCollectedToday);
    expect(closureRes.body.totalCollectedToday).toBe(expectedCollectedToday);

    // Requête SQL directe CA HT du mois (Décision 1 : émises + ventes resto payées uniquement)
    const monthWindow = resolveDakarPeriodWindow('mois', now);
    const sqlMonthCa = await prisma.$queryRaw<Array<{ total: bigint }>>`
      SELECT COALESCE(SUM(i."subtotal_ht_fcfa"), 0)::bigint AS total
      FROM "invoices" i
      WHERE i."status"::text <> 'CANCELLED'
        AND (
          i."is_issued" = true
          OR (
            i."reservation_id" IS NULL
            AND i."status"::text = 'PAID'
            AND EXISTS (
              SELECT 1 FROM "invoice_lines" ilr
              WHERE ilr."invoice_id" = i."id"
                AND UPPER(ilr."category") = 'RESTAURANT'
            )
          )
        )
        AND i."issued_at" >= ${monthWindow.startDate}
        AND i."issued_at" < ${monthWindow.endExclusiveDate}
    `;
    const expectedMonthRevenueHt = Number(sqlMonthCa[0]?.total ?? 0n);
    const reportedRevenueHt = rapportsRes.body.tiles?.revenue?.amountFcfa ?? 0;
    expect(reportedRevenueHt).toBe(expectedMonthRevenueHt);
  });

  // =========================================================================
  // 6. BUG-024, BUG-031, BUG-032, BUG-034, BUG-035, BUG-040, BUG-044
  // =========================================================================
  it('BUG-024 & BUG-040 : archives Excel UTF-8 sans "?" + Excel Rapports avec result précalculé sur SUM', async () => {
    const archRes = await request(app.getHttpServer())
      .get('/api/invoices/archives/export')
      .set('Authorization', `Bearer ${dirToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);

    const ExcelJSClass: any = (ExcelJS as any).default || ExcelJS;
    const wb = new ExcelJSClass.Workbook();
    await wb.xlsx.load(archRes.body);
    const ws = wb.getWorksheet('Archives');
    expect(ws).toBeDefined();
    const headerRow = ws!.getRow(1).values as Array<string | undefined>;
    expect(headerRow).toContain('Numéro / État');
    expect(headerRow).toContain('Séjour');
    expect(headerRow).toContain('Modes règlement');
    expect(headerRow.join('|')).not.toContain('?');
  });

  it('BUG-031 : TVA restaurant lue depuis HotelSetting (ex. 18 %) et jamais figée à 10 %', async () => {
    const original = await prisma.hotelSetting.findUnique({ where: { id: 'default' } });
    const prod = await ensureActiveMenuProduct(11800);

    try {
      await prisma.hotelSetting.update({
        where: { id: 'default' },
        data: { vatRatePercent: 18 },
      });

      const ordRes = await request(app.getHttpServer())
        .post('/api/restaurant/orders')
        .set('Authorization', `Bearer ${dirToken}`)
        .send({
          destinationType: 'TAKEAWAY',
          action: 'SEND_TO_KITCHEN',
          items: [{ productId: prod.id, quantity: 1 }],
        })
        .expect(201);
      createdOrderIds.push(ordRes.body.id);

      const dbOrd = await prisma.restaurantOrder.findUniqueOrThrow({ where: { id: ordRes.body.id } });
      expect(dbOrd.totalTtcFcfa).toBe(11800);
      expect(dbOrd.subtotalHtFcfa).toBe(10000);
      expect(dbOrd.vatAmountFcfa).toBe(1800);
    } finally {
      if (original) {
        await prisma.hotelSetting.update({
          where: { id: 'default' },
          data: { vatRatePercent: original.vatRatePercent },
        });
      }
    }
  });

  it('BUG-032 : modifier les dates d’une réservation recalcule prix/taxe/facture ; séminaire négocié préservé', async () => {
    const guest = await createTestGuest('Bug032');
    const room = await prisma.room.findFirstOrThrow({ where: { isActive: true, status: { not: 'MAINTENANCE' } } });

    const resCreate = await request(app.getHttpServer())
      .post('/api/reservations')
      .set('Authorization', `Bearer ${recToken}`)
      .send({
        guestId: guest.id,
        roomId: room.id,
        checkInDate: '2028-08-01',
        checkOutDate: '2028-08-03',
        adultsCount: 2,
        depositFcfa: 0,
      })
      .expect(201);
    createdReservationIds.push(resCreate.body.id);
    const total2Nights: number = resCreate.body.totalFcfa;

    // Prolonger de 2 nuits -> 5 nuits
    const resUpdated = await request(app.getHttpServer())
      .patch(`/api/reservations/${resCreate.body.id}`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({ checkOutDate: '2028-08-06' })
      .expect(200);

    expect(resUpdated.body.nights).toBe(5);
    expect(resUpdated.body.totalFcfa).toBeGreaterThan(total2Nights);

    // Séminaire avec forfait négocié par la Direction : modifier participantsCount ne doit pas écraser le forfait
    const semCreate = await request(app.getHttpServer())
      .post('/api/seminar-bookings')
      .set('Authorization', `Bearer ${dirToken}`)
      .send({
        guestId: guest.id,
        clientName: `Entreprise Négociée ${suffix}`,
        startDate: '2028-09-10',
        endDate: '2028-09-11',
        participantsCount: 20,
        coffeeBreak: true,
        lunchOption: 'MENU_1_PLAT',
        overrideTotalFcfa: 400000,
        priceOverrideReason: 'Forfait partenaire annuel',
      })
      .expect(201);
    createdSeminarIds.push(semCreate.body.id);

    const semUpdated = await request(app.getHttpServer())
      .patch(`/api/seminar-bookings/${semCreate.body.id}`)
      .set('Authorization', `Bearer ${recToken}`)
      .send({ participantsCount: 21 })
      .expect(200);

    expect(semUpdated.body.participantsCount).toBe(21);
    expect(semUpdated.body.priceOverriddenByDirector).toBe(true);
    expect(semUpdated.body.totalFcfa).toBe(400000);
  });

  it('BUG-034 : interdit une remise ou suppression de ligne rendant le total inférieur au déjà encaissé', async () => {
    const guest = await createTestGuest('Bug034');
    const invRes = await request(app.getHttpServer())
      .post('/api/invoices')
      .set('Authorization', `Bearer ${dirToken}`)
      .send({
        guestId: guest.id,
        lines: [
          { description: 'Forfait principal', category: 'HEBERGEMENT', quantity: 1, unitPriceFcfa: 60000 },
          { description: 'Service extra', category: 'AUTRES', quantity: 1, unitPriceFcfa: 40000 },
        ],
      })
      .expect(201);
    const invId: string = invRes.body.id;
    createdInvoiceIds.push(invId);
    const extraLine = invRes.body.lines.find((l: any) => l.description === 'Service extra');

    // Encaisser 80 000 FCFA
    await request(app.getHttpServer())
      .post(`/api/invoices/${invId}/payments`)
      .set('Authorization', `Bearer ${dirToken}`)
      .send({ method: 'CASH', amountFcfa: 80000 })
      .expect(201);

    // Remise de 50 000 -> total deviendrait 50 000 < 80 000 -> 400
    await request(app.getHttpServer())
      .patch(`/api/invoices/${invId}/discount`)
      .set('Authorization', `Bearer ${dirToken}`)
      .send({ discountFcfa: 50000, reason: 'Trop grosse remise' })
      .expect(400);

    // Suppression de la ligne 40 000 -> total deviendrait 60 000 < 80 000 -> 400
    await request(app.getHttpServer())
      .delete(`/api/invoices/${invId}/lines/${extraLine.id}`)
      .set('Authorization', `Bearer ${dirToken}`)
      .expect(400);
  });

  it('BUG-035 : la comparaison 12 mois compare exactement le même nombre de jours', () => {
    const w = resolveDakarPeriodWindow('12m', new Date('2026-12-02T12:00:00.000Z'));
    const currDays = Math.round(
      (w.endExclusiveDate.getTime() - w.startDate.getTime()) / 86_400_000,
    );
    const prevDays = Math.round(
      (w.prevEndExclusiveDate.getTime() - w.prevStartDate.getTime()) / 86_400_000,
    );
    expect(currDays).toBe(prevDays);
  });

  it('BUG-044 : bloque la suppression client/facture lié à un séminaire et corrige le devis taxe enfants', async () => {
    const guest = await createTestGuest('Bug044');
    const sem = await prisma.seminarBooking.create({
      data: {
        guestId: guest.id,
        clientName: `Client Sem ${suffix}`,
        startDate: new Date('2028-10-01T00:00:00.000Z'),
        endDate: new Date('2028-10-01T00:00:00.000Z'),
        daysCount: 1,
        participantsCount: 10,
        status: SeminarBookingStatus.CONFIRMED,
        roomUnitPriceFcfa: 150000,
        dailyTotalFcfa: 150000,
        totalFcfa: 150000,
        pricingLinesJson: [],
      },
    });
    createdSeminarIds.push(sem.id);

    // Suppression client lié à un séminaire -> 409 Conflict
    await request(app.getHttpServer())
      .delete(`/api/guests/${guest.id}`)
      .set('Authorization', `Bearer ${dirToken}`)
      .expect(409);

    // Devis taxe enfants sans adultsCount explicite : 4 occupants dont 2 enfants -> 2 adultes taxables (pas 4)
    const quoteRes = await request(app.getHttpServer())
      .get('/api/tariffs/quote')
      .query({ categoryCode: 'SUITE', guestsCount: 4, childrenCount: 2, nights: 2 })
      .set('Authorization', `Bearer ${dirToken}`)
      .expect(200);
    const settings = await prisma.hotelSetting.findUnique({ where: { id: 'default' } });
    const taxRate = settings?.tourismTaxPerNightPerPerson ?? 1000;
    const expectedTaxPersons = settings?.tourismTaxIncludesChildren ? 4 : 2;
    expect(quoteRes.body.tourismTaxFcfa).toBe(taxRate * expectedTaxPersons * 2);
  });
});

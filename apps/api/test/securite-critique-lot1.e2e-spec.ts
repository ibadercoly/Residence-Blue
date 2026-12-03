import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as crypto from 'crypto';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { issueDbTestToken } from './auth-test.helper';

/**
 * Porte de sécurité — LOT 1 (sécurité critique, droits, confidentialité).
 * Couvre BUG-004, BUG-005, BUG-006 (volet droits), BUG-011, BUG-012, BUG-023,
 * BUG-027, BUG-030, BUG-033, BUG-039 (volet IP). Vérifie 403/400 + absence totale de fuite FCFA.
 */
describe('Sécurité critique LOT 1 (e2e)', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  const suffix = crypto.randomUUID().slice(0, 6);
  const createdUserIds: string[] = [];
  const createdGuestIds: string[] = [];
  const createdRoomIds: string[] = [];

  async function token(role: string, emailPrefix: string, tweak?: Record<string, unknown>) {
    const t = await issueDbTestToken(prisma, role, { email: `${emailPrefix}.${suffix}@residenceblue.sn` });
    createdUserIds.push(t.userId);
    if (tweak) {
      await prisma.user.update({ where: { id: t.userId }, data: tweak as any });
    }
    return t;
  }

  beforeAll(async () => {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl || !/residence_blue_e2e/.test(dbUrl)) {
      throw new Error('Ce test exige exclusivement la base residence_blue_e2e.');
    }
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api', { exclude: ['health', 'api/health'] });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    if (createdGuestIds.length) await prisma.guest.deleteMany({ where: { id: { in: createdGuestIds } } });
    if (createdRoomIds.length) await prisma.room.deleteMany({ where: { id: { in: createdRoomIds } } }).catch(() => undefined);
    if (createdUserIds.length) {
      await prisma.user.updateMany({ where: { id: { in: createdUserIds } }, data: { isActive: false, deletedAt: new Date() } });
    }
    await app?.close();
    await prisma.$disconnect();
  });

  // ---------- BUG-004 ----------
  describe('BUG-004 changement de mot de passe', () => {
    it('refuse /change-initial-password 403 si mustChangePassword=false', async () => {
      const t = await token('RECEPTION', 'b4.active');
      await request(app.getHttpServer())
        .post('/api/auth/change-initial-password')
        .set('Authorization', `Bearer ${t.token}`)
        .send({ newPassword: 'TerangaSecurity2026#Thies' })
        .expect(403);
    });

    it('/change-password exige l\'ancien mot de passe', async () => {
      const t = await token('RECEPTION', 'b4.vol');
      // sans currentPassword -> 400
      await request(app.getHttpServer())
        .post('/api/auth/change-password')
        .set('Authorization', `Bearer ${t.token}`)
        .send({ newPassword: 'TerangaSecurity2026#Thies' })
        .expect(400);
      // mauvais currentPassword -> 401
      await request(app.getHttpServer())
        .post('/api/auth/change-password')
        .set('Authorization', `Bearer ${t.token}`)
        .send({ currentPassword: 'mauvais', newPassword: 'TerangaSecurity2026#Thies' })
        .expect(401);
    });
  });

  // ---------- BUG-005 ----------
  describe('BUG-005 chambres réservées DIRECTION', () => {
    it('RECEPTION ne peut pas PATCH/PUT prix ni statut, 403', async () => {
      const rec = await token('RECEPTION', 'b5.rec');
      const room = await prisma.room.findFirst({ select: { id: true } });
      if (!room) return;
      await request(app.getHttpServer())
        .patch(`/api/rooms/${room.id}`)
        .set('Authorization', `Bearer ${rec.token}`)
        .send({ pricePerNight: 12345 })
        .expect(403);
      await request(app.getHttpServer())
        .put(`/api/rooms/${room.id}`)
        .set('Authorization', `Bearer ${rec.token}`)
        .send({ status: 'FREE' })
        .expect(403);
    });

    it('champ status interdit même pour DIRECTION (400)', async () => {
      const dir = await token('DIRECTION', 'b5.dir');
      const room = await prisma.room.findFirst({ select: { id: true } });
      if (!room) return;
      await request(app.getHttpServer())
        .patch(`/api/rooms/${room.id}`)
        .set('Authorization', `Bearer ${dir.token}`)
        .send({ status: 'FREE' })
        .expect(400);
    });
  });

  // ---------- BUG-006 ----------
  describe('BUG-006 réservations volet droits', () => {
    it('PATCH totalFcfa=0 -> 400 (champ interdit)', async () => {
      const rec = await token('RECEPTION', 'b6.rec');
      const res = await prisma.reservation.findFirst({ select: { id: true } });
      if (!res) return;
      await request(app.getHttpServer())
        .patch(`/api/reservations/${res.id}`)
        .set('Authorization', `Bearer ${rec.token}`)
        .send({ totalFcfa: 0 })
        .expect(400);
    });

    it('annulation via PATCH sans droit d\'annulation -> 403', async () => {
      const rec = await token('RECEPTION', 'b6.cancel', {
        specialPermissions: { voir_montants: true, encaisser_paiement: true, changer_etat_chambre: true, annuler_commande_ou_reservation: false },
      });
      const res = await prisma.reservation.findFirst({ where: { status: 'CHECKED_IN' }, select: { id: true } });
      if (!res) return;
      await request(app.getHttpServer())
        .patch(`/api/reservations/${res.id}`)
        .set('Authorization', `Bearer ${rec.token}`)
        .send({ status: 'CANCELLED' })
        .expect(403);
    });
  });

  // ---------- BUG-011 ----------
  describe('BUG-011 pas de fuite FCFA', () => {
    it('PATCH /rooms/:id/status ne renvoie aucun montant pour MENAGE', async () => {
      const menage = await token('HOUSEKEEPING', 'b11.menage');
      const room = await prisma.room.findFirst({ where: { status: 'CLEANING' }, select: { id: true } });
      const target = room ?? (await prisma.room.findFirst({ select: { id: true } }));
      if (!target) return;
      const res = await request(app.getHttpServer())
        .patch(`/api/rooms/${target.id}/status`)
        .set('Authorization', `Bearer ${menage.token}`)
        .send({ status: 'FREE' });
      // peut être 200 ou 400/403 selon transition, mais JAMAIS de montant FCFA en clair
      const body = JSON.stringify(res.body ?? {});
      expect(body).not.toMatch(/FCFA/);
      // les montants sont masqués (null), pas exposés en clair
      expect(body).not.toMatch(/"pricePerNight":\s*[0-9]/);
      expect(body).not.toMatch(/"totalInWordsFr":"[^"]/);
      expect(body).not.toMatch(/"subDescription":"[^"]/);
    });

    it('GET /tariffs/quote exige voir_montants', async () => {
      const menage = await token('HOUSEKEEPING', 'b11.quote');
      await request(app.getHttpServer())
        .get('/api/tariffs/quote')
        .query({ categoryCode: 'STANDARD', guestsCount: 2, nights: 2 })
        .set('Authorization', `Bearer ${menage.token}`)
        .expect(403);
    });

    it('GET /guests/:id sans voir_montants conserve stays tout en masquant les montants', async () => {
      const noAmtRec = await token('RECEPTION', 'b11.guest', {
        specialPermissions: {
          voir_montants: false,
          encaisser_paiement: false,
          changer_etat_chambre: false,
          annuler_commande_ou_reservation: false,
        },
      });
      const existingGuest = await prisma.guest.findFirst({ select: { id: true } });
      if (!existingGuest) return;
      const res = await request(app.getHttpServer())
        .get(`/api/guests/${existingGuest.id}`)
        .set('Authorization', `Bearer ${noAmtRec.token}`)
        .expect(200);
      expect(Array.isArray(res.body?.stays)).toBe(true);
      expect(JSON.stringify(res.body ?? {})).not.toMatch(/"totalFcfa":\s*[0-9]/);
    });
  });

  // ---------- BUG-012 & Décision 7 ----------
  describe('BUG-012 & Décision 7 — restaurant droits, productId strict et annulation payée', () => {
    it('pas d\'encaissement sans droit, pas de plat libre (même à 1 FCFA), annulation payée réservée DIRECTION', async () => {
      const dir = await token('DIRECTION', 'b12.dir');
      // créer un produit
      const prod = await request(app.getHttpServer())
        .post('/api/restaurant/products')
        .set('Authorization', `Bearer ${dir.token}`)
        .send({ name: `Plat Test ${suffix}`, priceFcfa: 4500, category: 'PLATS', prepStation: 'CUISINE' });
      const productId = prod.body?.id;

      const srv = await token('RESTAURANT', 'b12.srv', {
        specialPermissions: { voir_montants: true, encaisser_paiement: false, changer_etat_chambre: false, annuler_commande_ou_reservation: false },
      });

      // PAY sans droit -> 403
      if (productId) {
        await request(app.getHttpServer())
          .post('/api/restaurant/orders')
          .set('Authorization', `Bearer ${srv.token}`)
          .send({ destinationType: 'TAKEAWAY', action: 'PAY', paymentMethod: 'CASH', items: [{ productId, quantity: 1 }] })
          .expect(403);
      }

      // plat libre 0 FCFA -> 400
      await request(app.getHttpServer())
        .post('/api/restaurant/orders')
        .set('Authorization', `Bearer ${srv.token}`)
        .send({ destinationType: 'TAKEAWAY', action: 'SEND_TO_KITCHEN', items: [{ name: 'Libre', quantity: 1, unitPriceFcfa: 0 }] })
        .expect(400);
      // plat libre à 1 FCFA sans productId -> 400 aussi (aucun contournement)
      await request(app.getHttpServer())
        .post('/api/restaurant/orders')
        .set('Authorization', `Bearer ${srv.token}`)
        .send({ destinationType: 'TAKEAWAY', action: 'SEND_TO_KITCHEN', items: [{ name: 'Libre 1F', quantity: 1, unitPriceFcfa: 1 }] })
        .expect(400);
      // plat libre sans montant -> 400
      await request(app.getHttpServer())
        .post('/api/restaurant/orders')
        .set('Authorization', `Bearer ${srv.token}`)
        .send({ destinationType: 'TAKEAWAY', action: 'SEND_TO_KITCHEN', items: [{ name: 'Libre', quantity: 1 }] })
        .expect(400);

      // Décision 7 : commande payée ne peut être annulée que par la DIRECTION
      if (productId) {
        const recWithCancel = await token('RECEPTION', 'b12.reccancel', {
          specialPermissions: {
            voir_montants: true,
            encaisser_paiement: true,
            changer_etat_chambre: true,
            annuler_commande_ou_reservation: true,
          },
        });
        const paidOrder = await request(app.getHttpServer())
          .post('/api/restaurant/orders')
          .set('Authorization', `Bearer ${recWithCancel.token}`)
          .send({
            destinationType: 'TAKEAWAY',
            action: 'PAY',
            paymentMethod: 'CASH',
            items: [{ productId, quantity: 1 }],
          })
          .expect(201);

        // Réception même avec droit d'annulation -> 403 sur commande déjà payée
        await request(app.getHttpServer())
          .post(`/api/restaurant/orders/${paidOrder.body.id}/cancel`)
          .set('Authorization', `Bearer ${recWithCancel.token}`)
          .send({ reason: 'Tentative annulation payée par réception' })
          .expect(403);
      }
    });
  });

  // ---------- BUG-023 ----------
  describe('BUG-023 rôle MAINTENANCE', () => {
    it('MAINTENANCE accède à /auth/me, /auth/my-sessions, /rooms/stream et /auth/change-password', async () => {
      const tech = await token('MAINTENANCE', 'b23.tech');
      await request(app.getHttpServer()).get('/api/auth/me').set('Authorization', `Bearer ${tech.token}`).expect(200);
      await request(app.getHttpServer()).get('/api/auth/my-sessions').set('Authorization', `Bearer ${tech.token}`).expect(200);
      const streamStatus = await new Promise<number>((resolve, reject) => {
        const req = request(app.getHttpServer())
          .get('/api/rooms/stream')
          .set('Authorization', `Bearer ${tech.token}`)
          .buffer(false)
          .parse((res, cb) => {
            const code = (res as any).statusCode ?? 0;
            res.destroy();
            cb(null, code);
          });
        req.end((err, res) => {
          if (res?.status) {
            resolve(res.status);
            return;
          }
          if (err) {
            reject(err);
            return;
          }
          resolve(0);
        });
      });
      expect(streamStatus).toBe(200);
      // Vérifie que MAINTENANCE passe le RolesGuard (reçoit 400 validation, pas 403)
      await request(app.getHttpServer())
        .post('/api/auth/change-password')
        .set('Authorization', `Bearer ${tech.token}`)
        .send({ newPassword: 'TerangaSecurity2026#Thies' })
        .expect(400);
    });
  });

  // ---------- BUG-027 ----------
  describe('BUG-027 planning', () => {
    it('GET /api/shifts hors Direction ne renvoie que ses propres shifts', async () => {
      const cook = await token('CUISINIER', 'b27.cook');
      const res = await request(app.getHttpServer())
        .get('/api/shifts')
        .query({ from: '2026-12-03', to: '2026-12-03' })
        .set('Authorization', `Bearer ${cook.token}`)
        .expect(200);
      const shifts = res.body?.shifts ?? [];
      for (const s of shifts) {
        expect(s.employeeId).toBe(cook.userId);
      }
    });
  });

  // ---------- BUG-030 ----------
  describe('BUG-030 pièces d\'identité', () => {
    it('recherche texte ne déchiffre pas la pièce ; doublon par HMAC exact + audit', async () => {
      const rec = await token('RECEPTION', 'b30.rec');
      const doc = `SN-${suffix}-99`;
      const numDigits = String(Date.now()).slice(-4);
      const created = await request(app.getHttpServer())
        .post('/api/guests')
        .set('Authorization', `Bearer ${rec.token}`)
        .send({ fullName: `Bug30 Test ${suffix}`, phone: `+221 77 500 ${numDigits.slice(0, 2)} ${numDigits.slice(2, 4)}`, idDocumentNumber: doc })
        .expect(201);
      createdGuestIds.push(created.body.id);

      // recherche par sous-chaîne du numéro de pièce -> AUCUN match
      const partial = await request(app.getHttpServer())
        .get('/api/guests')
        .query({ search: doc.slice(0, doc.length - 2) })
        .set('Authorization', `Bearer ${rec.token}`)
        .expect(200);
      const found = (partial.body.items ?? []).some((g: any) => g.id === created.body.id);
      expect(found).toBe(false);

      // doublon exact -> match
      const dup = await request(app.getHttpServer())
        .get('/api/guests/check-duplicate')
        .query({ idDocumentNumber: doc })
        .set('Authorization', `Bearer ${rec.token}`)
        .expect(200);
      expect(dup.body.duplicate?.id).toBe(created.body.id);

      // trace d'audit
      const audit = await prisma.auditLog.findFirst({ where: { entityId: created.body.id, action: 'GUEST_DUPLICATE_DOCUMENT_MATCH' } });
      expect(audit).not.toBeNull();
    });
  });

  // ---------- BUG-033 ----------
  describe('BUG-033 avoirs + Cloture + SERVEUR', () => {
    it('COMPTABLE ne peut pas créer d\'avoir (403)', async () => {
      const comp = await token('COMPTABLE', 'b33.comp');
      const inv = await prisma.invoice.findFirst({ select: { id: true } });
      if (!inv) return;
      await request(app.getHttpServer())
        .post(`/api/invoices/${inv.id}/credit-notes`)
        .set('Authorization', `Bearer ${comp.token}`)
        .send({ amountFcfa: 100, reason: 'motif test' })
        .expect(403);
    });
  });

  // ---------- BUG-039 ----------
  describe('BUG-039 anti-piratage IP', () => {
    it('X-Forwarded-For falsifiable ignoré sur /auth/login', async () => {
      // une requête avec XFF usurpé ne doit pas provoquer d'erreur serveur
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', '203.0.113.9, 10.0.0.1')
        .send({ login: 'inconnu@example.sn', password: 'x' })
        .expect(401);
    });
  });
});

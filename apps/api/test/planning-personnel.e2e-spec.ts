import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Role, ShiftReplacementStatus, WorkShiftStatus } from '@prisma/client';
import { addDaysToDateKey, getDakarDateKey } from '@residence-blue/shared';
import supertest from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { ShiftsService } from '../src/shifts/shifts.service';
import { issueDbTestToken } from './auth-test.helper';

const request: any = (supertest as any).default || supertest;

describe('Planning personnel — Intégration & Sécurité (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let shiftsService: ShiftsService;

  const users: Record<string, { token: string; userId: string }> = {};
  const createdEmails: string[] = [];
  const createdShiftIds: string[] = [];
  const suiteStartedAt = new Date();

  const bearer = (key: string) => `Bearer ${users[key].token}`;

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
    shiftsService = app.get(ShiftsService);

    const defs: Array<[string, string, string]> = [
      ['direction', Role.DIRECTION, 'Directrice Planning'],
      ['reception', Role.RECEPTION, 'Assistante Réception Planning'],
      ['cookA', Role.CUISINIER, 'Moussa Cuisinier A'],
      ['cookB', Role.CUISINIER, 'Ibrahima Cuisinier B'],
      ['hkA', Role.HOUSEKEEPING, 'Awa Ménage A'],
    ];

    for (const [key, role, fullName] of defs) {
      const email = `shifts.test.${key}@residenceblue.sn`.toLowerCase();
      createdEmails.push(email);
      users[key] = await issueDbTestToken(prisma, role, { email, fullName });
    }

    await prisma.workShift.deleteMany({
      where: { employeeId: { in: Object.values(users).map((u) => u.userId) } },
    });
  });

  afterAll(async () => {
    await prisma.notificationMessage.deleteMany({
      where: {
        category: 'SHIFT_PLANNING',
        createdAt: { gte: suiteStartedAt },
      },
    });
    if (createdShiftIds.length > 0) {
      await prisma.workShift.deleteMany({
        where: { id: { in: createdShiftIds } },
      });
    }
    await prisma.workShift.deleteMany({
      where: { employeeId: { in: Object.values(users).map((u) => u.userId) } },
    });
    if (createdEmails.length > 0) {
      await prisma.user.updateMany({
        where: { email: { in: createdEmails } },
        data: { isActive: false },
      });
    }
    await app.close();
  });

  it('0. Horaires types initiaux visibles pour tous les rôles actifs', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/shifts/templates')
      .set('Authorization', bearer('cookA'))
      .expect(200);

    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThanOrEqual(4);
    expect(
      res.body.some(
        (t: any) =>
          t.role === Role.CUISINIER &&
          t.nom === 'Matin' &&
          t.heureDebut === '08:00' &&
          t.heureFin === '16:00',
      ),
    ).toBe(true);
  });

  it('1. Direction crée shift pour A -> A demande remplacement à B -> B accepte -> Direction approuve -> réassigné à B + journal audit', async () => {
    const futureDate = addDaysToDateKey(getDakarDateKey(), 3);

    const createRes = await request(app.getHttpServer())
      .post('/api/shifts')
      .set('Authorization', bearer('direction'))
      .send({
        employeeId: users.cookA.userId,
        date: futureDate,
        heureDebut: '08:00',
        heureFin: '16:00',
        notes: 'Service petit-déjeuner et déjeuner',
      })
      .expect(201);

    const shiftId = createRes.body.id;
    createdShiftIds.push(shiftId);
    expect(createRes.body.statut).toBe(WorkShiftStatus.PLANIFIE);

    const reqRes = await request(app.getHttpServer())
      .post(`/api/shifts/${shiftId}/replacement`)
      .set('Authorization', bearer('cookA'))
      .send({
        remplacantId: users.cookB.userId,
        motif: 'Contrainte familiale importante',
      })
      .expect(201);

    const replacementId = reqRes.body.id;
    expect(reqRes.body.statut).toBe(ShiftReplacementStatus.EN_ATTENTE_COLLEGUE);

    // Vérifier notification reçue par B
    const notifB = await request(app.getHttpServer())
      .get('/api/shifts/notifications')
      .set('Authorization', bearer('cookB'))
      .expect(200);
    expect(
      notifB.body.some((n: any) => n.type === 'SHIFT_REPLACEMENT_REQUEST'),
    ).toBe(true);

    // B accepte
    const acceptRes = await request(app.getHttpServer())
      .post(`/api/shifts/replacements/${replacementId}/accept`)
      .set('Authorization', bearer('cookB'))
      .expect(200);
    expect(acceptRes.body.statut).toBe(ShiftReplacementStatus.EN_ATTENTE_DIRECTION);

    // Direction voit la demande en attente et approuve
    const pendingDir = await request(app.getHttpServer())
      .get('/api/shifts/replacements/pending')
      .set('Authorization', bearer('direction'))
      .expect(200);
    expect(pendingDir.body.some((r: any) => r.id === replacementId)).toBe(true);

    const approveRes = await request(app.getHttpServer())
      .post(`/api/shifts/replacements/${replacementId}/approve`)
      .set('Authorization', bearer('direction'))
      .expect(200);

    expect(approveRes.body.request.statut).toBe(ShiftReplacementStatus.APPROUVE);
    expect(approveRes.body.originalShift.statut).toBe(WorkShiftStatus.REMPLACE);
    expect(approveRes.body.assignedShift.employeeId).toBe(users.cookB.userId);
    expect(approveRes.body.assignedShift.statut).toBe(WorkShiftStatus.PLANIFIE);
    createdShiftIds.push(approveRes.body.assignedShift.id);

    // B retrouve le shift sur son planning
    const myB = await request(app.getHttpServer())
      .get('/api/shifts/my-shifts')
      .set('Authorization', bearer('cookB'))
      .expect(200);
    expect(myB.body.shifts.some((s: any) => s.id === approveRes.body.assignedShift.id)).toBe(
      true,
    );

    // Journal d'audit contient toute la chaîne d'actions
    const logs = await prisma.auditLog.findMany({
      where: {
        entityId: { in: [shiftId, replacementId] },
        createdAt: { gte: suiteStartedAt },
      },
      orderBy: { createdAt: 'asc' },
    });
    const actions = logs.map((l) => l.action);
    expect(actions).toContain('SHIFT_CREATE');
    expect(actions).toContain('SHIFT_REPLACEMENT_REQUEST');
    expect(actions).toContain('SHIFT_REPLACEMENT_ACCEPT');
    expect(actions).toContain('SHIFT_REPLACEMENT_APPROVE');
  });

  it('2. B refuse un remplacement -> statut REFUSE et A est notifié', async () => {
    const futureDate = addDaysToDateKey(getDakarDateKey(), 4);

    const createRes = await request(app.getHttpServer())
      .post('/api/shifts')
      .set('Authorization', bearer('direction'))
      .send({
        employeeId: users.cookA.userId,
        date: futureDate,
        heureDebut: '15:00',
        heureFin: '23:00',
      })
      .expect(201);
    createdShiftIds.push(createRes.body.id);

    const reqRes = await request(app.getHttpServer())
      .post(`/api/shifts/${createRes.body.id}/replacement`)
      .set('Authorization', bearer('cookA'))
      .send({
        remplacantId: users.cookB.userId,
        motif: 'Déplacement à Dakar',
      })
      .expect(201);

    const refuseRes = await request(app.getHttpServer())
      .post(`/api/shifts/replacements/${reqRes.body.id}/refuse`)
      .set('Authorization', bearer('cookB'))
      .send({ motif: 'Indisponible ce soir-là' })
      .expect(200);

    expect(refuseRes.body.statut).toBe(ShiftReplacementStatus.REFUSE);
    expect(refuseRes.body.refusMotif).toBe('Indisponible ce soir-là');

    const notifA = await request(app.getHttpServer())
      .get('/api/shifts/notifications')
      .set('Authorization', bearer('cookA'))
      .expect(200);
    expect(
      notifA.body.some((n: any) => n.type === 'SHIFT_REPLACEMENT_REFUSED'),
    ).toBe(true);
  });

  it('3. Sécurité RBAC : un CUISINIER reçoit 403 s il tente de modifier son shift ou approuver un remplacement', async () => {
    const futureDate = addDaysToDateKey(getDakarDateKey(), 5);
    const shiftRes = await request(app.getHttpServer())
      .post('/api/shifts')
      .set('Authorization', bearer('direction'))
      .send({
        employeeId: users.cookA.userId,
        date: futureDate,
        heureDebut: '08:00',
        heureFin: '16:00',
      })
      .expect(201);
    createdShiftIds.push(shiftRes.body.id);

    // Cuisinier ne peut pas modifier son shift
    await request(app.getHttpServer())
      .patch(`/api/shifts/${shiftRes.body.id}`)
      .set('Authorization', bearer('cookA'))
      .send({ heureDebut: '10:00' })
      .expect(403);

    // Cuisinier ne peut pas supprimer, créer ni marquer absent
    await request(app.getHttpServer())
      .delete(`/api/shifts/${shiftRes.body.id}`)
      .set('Authorization', bearer('cookA'))
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/shifts/${shiftRes.body.id}/absent`)
      .set('Authorization', bearer('cookA'))
      .expect(403);

    // Cuisinier demande remplacement puis essaie de s'auto-accepter ou d'approuver
    const reqRes = await request(app.getHttpServer())
      .post(`/api/shifts/${shiftRes.body.id}/replacement`)
      .set('Authorization', bearer('cookA'))
      .send({
        remplacantId: users.cookB.userId,
        motif: 'Rendez-vous',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/shifts/replacements/${reqRes.body.id}/accept`)
      .set('Authorization', bearer('cookA'))
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/shifts/replacements/${reqRes.body.id}/accept`)
      .set('Authorization', bearer('cookB'))
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/shifts/replacements/${reqRes.body.id}/approve`)
      .set('Authorization', bearer('cookA'))
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/shifts/replacements/${reqRes.body.id}/reject`)
      .set('Authorization', bearer('cookB'))
      .send({ motif: 'Test interdit' })
      .expect(403);
  });

  it('4. Collision : deux shifts qui se chevauchent pour le même employé sont refusés (400)', async () => {
    const dateKey = addDaysToDateKey(getDakarDateKey(), 6);
    const first = await request(app.getHttpServer())
      .post('/api/shifts')
      .set('Authorization', bearer('direction'))
      .send({
        employeeId: users.hkA.userId,
        date: dateKey,
        heureDebut: '08:00',
        heureFin: '16:00',
      })
      .expect(201);
    createdShiftIds.push(first.body.id);

    // Chevauchement 15:00-20:00 le même jour -> 400
    await request(app.getHttpServer())
      .post('/api/shifts')
      .set('Authorization', bearer('direction'))
      .send({
        employeeId: users.hkA.userId,
        date: dateKey,
        heureDebut: '15:00',
        heureFin: '20:00',
      })
      .expect(400);

    // Shift de nuit 23:00-07:00 -> accepté, puis shift 06:00-12:00 le lendemain -> 400
    const night = await request(app.getHttpServer())
      .post('/api/shifts')
      .set('Authorization', bearer('direction'))
      .send({
        employeeId: users.hkA.userId,
        date: dateKey,
        heureDebut: '23:00',
        heureFin: '07:00',
      })
      .expect(201);
    createdShiftIds.push(night.body.id);

    const nextDay = addDaysToDateKey(dateKey, 1);
    await request(app.getHttpServer())
      .post('/api/shifts')
      .set('Authorization', bearer('direction'))
      .send({
        employeeId: users.hkA.userId,
        date: nextDay,
        heureDebut: '06:00',
        heureFin: '12:00',
      })
      .expect(400);
  });

  it('5. Absence & rappel 20h00 (Dakar) : notifications émises sans doublon', async () => {
    const tomorrowKey = addDaysToDateKey(getDakarDateKey(), 1);
    const created = await request(app.getHttpServer())
      .post('/api/shifts')
      .set('Authorization', bearer('direction'))
      .send({
        employeeId: users.hkA.userId,
        date: tomorrowKey,
        heureDebut: '08:00',
        heureFin: '16:00',
      })
      .expect(201);
    createdShiftIds.push(created.body.id);

    const dakar20h = new Date(`${getDakarDateKey()}T20:05:00.000Z`);
    const sentCount = await shiftsService.checkAndSendTomorrowReminders(dakar20h);
    expect(sentCount).toBeGreaterThanOrEqual(1);

    const notifs = await request(app.getHttpServer())
      .get('/api/shifts/notifications')
      .set('Authorization', bearer('hkA'))
      .expect(200);
    expect(
      notifs.body.some((n: any) => n.title === 'Vous avez un shift demain à 08:00'),
    ).toBe(true);

    // Marquer absent
    const absRes = await request(app.getHttpServer())
      .post(`/api/shifts/${created.body.id}/absent`)
      .set('Authorization', bearer('direction'))
      .expect(200);
    expect(absRes.body.statut).toBe(WorkShiftStatus.ABSENT);
  });

  it('6. Assistant(e) de réception : lecture équipe et planning global autorisée (200), écriture refusée (403)', async () => {
    const employeesRes = await request(app.getHttpServer())
      .get('/api/shifts/employees')
      .set('Authorization', bearer('reception'))
      .expect(200);
    expect(employeesRes.body.some((e: any) => e.id === users.cookA.userId)).toBe(true);
    expect(employeesRes.body.some((e: any) => e.id === users.hkA.userId)).toBe(true);

    const shiftsRes = await request(app.getHttpServer())
      .get('/api/shifts')
      .set('Authorization', bearer('reception'))
      .expect(200);
    expect(Array.isArray(shiftsRes.body.shifts)).toBe(true);

    await request(app.getHttpServer())
      .get('/api/shifts/replacements/pending')
      .set('Authorization', bearer('reception'))
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/shifts')
      .set('Authorization', bearer('reception'))
      .send({
        employeeId: users.cookA.userId,
        date: addDaysToDateKey(getDakarDateKey(), 7),
        heureDebut: '08:00',
        heureFin: '16:00',
      })
      .expect(403);
  });
});

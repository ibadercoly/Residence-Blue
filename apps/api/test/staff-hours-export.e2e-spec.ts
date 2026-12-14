import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Role, WorkShiftStatus } from '@prisma/client';
import supertest from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { issueDbTestToken } from './auth-test.helper';

const request: any = (supertest as any).default || supertest;

/**
 * Export PDF « Heures du personnel » : génération réelle, accès Direction uniquement,
 * validation stricte des dates et traçabilité dans le journal d'audit chaîné.
 */
describe('Export PDF heures du personnel — Intégration & Sécurité (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const users: Record<string, { token: string; userId: string }> = {};
  const createdEmails: string[] = [];
  const createdShiftIds: string[] = [];

  const PERIOD = { from: '2026-01-05', to: '2026-01-11' };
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

    const defs: Array<[string, Role, string]> = [
      ['direction', Role.DIRECTION, 'Directrice Heures Personnel'],
      ['reception', Role.RECEPTION, 'Réception Heures Personnel'],
      ['housekeeping', Role.HOUSEKEEPING, 'Ménage Heures Personnel'],
    ];

    for (const [key, role, fullName] of defs) {
      const email = `staff.hours.${key}@residenceblue.sn`.toLowerCase();
      createdEmails.push(email);
      users[key] = await issueDbTestToken(prisma, role, { email, fullName });
    }

    // Services réels sur la période fixe (hors dates des autres suites) :
    // - journée normale terminée
    // - service de nuit terminé (passe minuit)
    // - absence (0 heure)
    const shiftDefs = [
      { date: '2026-01-05', heureDebut: '08:00', heureFin: '16:00', statut: WorkShiftStatus.TERMINE },
      { date: '2026-01-06', heureDebut: '23:00', heureFin: '07:00', statut: WorkShiftStatus.TERMINE },
      { date: '2026-01-07', heureDebut: '08:00', heureFin: '16:00', statut: WorkShiftStatus.ABSENT },
      { date: '2026-01-08', heureDebut: '09:00', heureFin: '12:00', statut: WorkShiftStatus.PLANIFIE },
    ];

    for (const def of shiftDefs) {
      const created = await prisma.workShift.create({
        data: {
          employeeId: users.housekeeping.userId,
          date: new Date(`${def.date}T00:00:00.000Z`),
          heureDebut: def.heureDebut,
          heureFin: def.heureFin,
          statut: def.statut,
        },
      });
      createdShiftIds.push(created.id);
    }
  });

  afterAll(async () => {
    if (createdShiftIds.length > 0) {
      await prisma.workShift.deleteMany({ where: { id: { in: createdShiftIds } } });
    }
    if (createdEmails.length > 0) {
      await prisma.user.updateMany({
        where: { email: { in: createdEmails } },
        data: { isActive: false },
      });
    }
    await app.close();
  });

  it('1. Direction : génère un PDF réel avec en-têtes binaires et fichier nommé', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/shifts/staff-hours/export?from=${PERIOD.from}&to=${PERIOD.to}`)
      .set('Authorization', bearer('direction'))
      .expect(200);

    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['content-disposition']).toContain(
      `heures-personnel-${PERIOD.from}_${PERIOD.to}.pdf`,
    );
    const body = Buffer.isBuffer(res.body)
      ? res.body
      : Buffer.from(res.text ?? '', 'latin1');
    expect(body.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(body.length).toBeGreaterThan(1000);
  });

  it('2. Mode octet-stream : nom de fichier exposé via X-Export-Filename', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/shifts/staff-hours/export?from=${PERIOD.from}&to=${PERIOD.to}`)
      .set('Authorization', bearer('direction'))
      .set('Accept', 'application/octet-stream')
      .expect(200);

    expect(res.headers['content-type']).toContain('application/octet-stream');
    expect(res.headers['x-export-filename']).toBe(
      `heures-personnel-${PERIOD.from}_${PERIOD.to}.pdf`,
    );
    expect(res.headers['content-disposition']).toBeUndefined();
  });

  it('3. Journal d\'audit chaîné : export tracé avec l\'acteur Direction', async () => {
    const entry = await prisma.auditLog.findFirst({
      where: {
        action: 'STAFF_HOURS_EXPORT_PDF',
        entityId: `${PERIOD.from}_${PERIOD.to}`,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(entry).toBeTruthy();
    expect(entry!.userId).toBe(users.direction.userId);
    expect(entry!.entity).toBe('WorkShift');
    const after = entry!.after as Record<string, unknown> | null;
    expect(after?.from).toBe(PERIOD.from);
    expect(after?.to).toBe(PERIOD.to);
    expect(after?.actorRole).toBe(Role.DIRECTION);
    expect(Number(after?.byteLength)).toBeGreaterThan(1000);
  });

  it('4. Rôles non autorisés : Réception et Ménage reçoivent 403', async () => {
    for (const key of ['reception', 'housekeeping']) {
      await request(app.getHttpServer())
        .get(`/api/shifts/staff-hours/export?from=${PERIOD.from}&to=${PERIOD.to}`)
        .set('Authorization', bearer(key))
        .expect(403);
    }
  });

  it('5. Sans authentification : 401', async () => {
    await request(app.getHttpServer())
      .get(`/api/shifts/staff-hours/export?from=${PERIOD.from}&to=${PERIOD.to}`)
      .expect(401);
  });

  it('6. Validation stricte des dates et des paramètres', async () => {
    const cases = [
      `?from=${PERIOD.to}&to=${PERIOD.from}`, // inversées
      '?from=2026-01-01&to=2026-03-01', // > 31 jours
      '?from=2026-02-31&to=2026-03-02', // date inexistante
      '?from=2026-01-05', // borne manquante
      '?from=05/01/2026&to=2026-01-11', // format invalide
      `?from=${PERIOD.from}&to=${PERIOD.to}&role=DIRECTION`, // paramètre inconnu
    ];

    for (const qs of cases) {
      await request(app.getHttpServer())
        .get(`/api/shifts/staff-hours/export${qs}`)
        .set('Authorization', bearer('direction'))
        .expect(400);
    }
  });

  it('7. Période sans service : export refusé (400) sans PDF vide', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/shifts/staff-hours/export?from=2030-01-07&to=2030-01-13')
      .set('Authorization', bearer('direction'))
      .expect(400);

    expect(JSON.stringify(res.body)).toContain('Aucun service');
  });
});

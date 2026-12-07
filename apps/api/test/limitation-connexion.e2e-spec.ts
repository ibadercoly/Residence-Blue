import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as express from 'express';
import request from 'supertest';
import { Role } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { resolveExpressTrustProxySetting } from '../src/auth/client-ip.util';
import { SanitizedExceptionFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { issueDbTestToken } from './auth-test.helper';
import { createManagedAccountForTest } from './managed-account-test.helper';

describe('Limitation des tentatives de connexion — Intégration & Porte de Sécurité', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdUserIds: string[] = [];
  const createdEmails: string[] = [];
  const createdTestIps = new Set<string>(['127.0.0.1', '::1']);
  const originalDisableLockout = process.env.AUTH_DISABLE_LOGIN_LOCKOUT;
  const originalTrustedProxies = process.env.TRUSTED_PROXIES;

  beforeAll(async () => {
    delete process.env.AUTH_DISABLE_LOGIN_LOCKOUT;
    delete process.env.TRUSTED_PROXIES;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    const expressApp = app.getHttpAdapter().getInstance();
    expressApp.disable('x-powered-by');
    expressApp.set('trust proxy', resolveExpressTrustProxySetting());
    app.use(express.json({ limit: '1mb' }));
    app.setGlobalPrefix('api', { exclude: ['health', 'api/health'] });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new SanitizedExceptionFilter());

    await app.init();
    prisma = moduleFixture.get<PrismaService>(PrismaService);
    await prisma.loginAttemptBucket.deleteMany({});
  }, 30000);

  afterEach(async () => {
    delete process.env.TRUSTED_PROXIES;
    delete process.env.AUTH_DISABLE_LOGIN_LOCKOUT;
    if (prisma) {
      await prisma.loginAttemptBucket.deleteMany({
        where: {
          OR: [
            ...(createdEmails.length > 0 ? [{ email: { in: createdEmails } }] : []),
            { ipAddress: { in: [...createdTestIps] } },
          ],
        },
      }).catch(() => {});
    }
  });

  afterAll(async () => {
    if (originalDisableLockout === undefined) {
      delete process.env.AUTH_DISABLE_LOGIN_LOCKOUT;
    } else {
      process.env.AUTH_DISABLE_LOGIN_LOCKOUT = originalDisableLockout;
    }
    if (originalTrustedProxies === undefined) {
      delete process.env.TRUSTED_PROXIES;
    } else {
      process.env.TRUSTED_PROXIES = originalTrustedProxies;
    }
    if (prisma) {
      await prisma.loginAttemptBucket.deleteMany({}).catch(() => {});
      if (createdUserIds.length > 0) {
        await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } }).catch(() => {});
        await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => {});
      }
    }
    if (app) {
      await app.close();
    }
  }, 30000);

  it('même IP Wi-Fi : 5 échecs d’Alice bloquent Alice (avec alerte au 3e), sans bloquer Bob qui se connecte', async () => {
    const dir = await issueDbTestToken(prisma, Role.DIRECTION);
    const ts = Date.now();
    const aliceEmail = `limit.alice.${ts}@residenceblue.sn`;
    const bobEmail = `limit.bob.${ts}@residenceblue.sn`;
    createdEmails.push(aliceEmail, bobEmail);

    const alice = await createManagedAccountForTest(app, dir.token, {
      email: aliceEmail,
      fullName: 'Alice Limitation',
      role: Role.RECEPTION,
      newPassword: 'AliceStrongPass2026!',
    });
    const bob = await createManagedAccountForTest(app, dir.token, {
      email: bobEmail,
      fullName: 'Bob Limitation',
      role: Role.SERVEUR,
      newPassword: 'BobStrongPass2026!',
    });
    createdUserIds.push(alice.id, bob.id);

    // 1 et 2 -> 401 simple
    for (let i = 1; i <= 2; i++) {
      const r = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ login: aliceEmail, password: 'WrongPassword123!' })
        .expect(401);
      expect(r.body.message).toBe('Identifiants incorrects.');
    }

    // 3 -> avertissement "Attention : il vous reste 2 essais." (avec espaces/majuscules)
    const r3 = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ login: `  ${aliceEmail.toUpperCase()} `, password: 'WrongPassword123!' })
      .expect(401);
    expect(r3.body.message).toContain('Attention : il vous reste 2 essais.');

    // 4 -> avertissement "Attention : il vous reste 1 essai."
    const r4 = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ login: aliceEmail, password: 'WrongPassword123!' })
      .expect(401);
    expect(r4.body.message).toContain('Attention : il vous reste 1 essai.');

    // 5 -> HTTP 429 "Trop d'essais. Réessayez à HH:MM."
    const r5 = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ login: aliceEmail, password: 'WrongPassword123!' })
      .expect(429);
    expect(r5.body.message).toMatch(/^Trop d'essais\. Réessayez à \d{2}:\d{2}\.$/);

    // Même depuis le Wi-Fi partagé, Bob se connecte immédiatement en 200
    const bobRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ login: bobEmail, password: 'BobStrongPass2026!' })
      .expect(200);
    expect(bobRes.body.status).toBe('AUTHENTICATED');

    // AuditLog contient LOGIN_LOCKED mais jamais le mot de passe testé
    const lockAudit = await prisma.auditLog.findFirst({
      where: { action: 'LOGIN_LOCKED', entityId: alice.id },
      orderBy: { createdAt: 'desc' },
    });
    expect(lockAudit).not.toBeNull();
    expect(JSON.stringify(lockAudit?.after)).toContain(aliceEmail);
    expect(JSON.stringify(lockAudit?.after)).not.toContain('WrongPassword123!');
  }, 30000);

  it('un en-tête X-Forwarded-For falsifié ne contourne pas le blocage et lit uniquement l’IP du proxy de confiance', async () => {
    const dir = await issueDbTestToken(prisma, Role.DIRECTION);
    const ts = Date.now();
    const userEmail = `limit.spoof.${ts}@residenceblue.sn`;
    createdEmails.push(userEmail);

    const acc = await createManagedAccountForTest(app, dir.token, {
      email: userEmail,
      fullName: 'Spoof Guard',
      role: Role.SERVEUR,
      newPassword: 'SpoofGuardStrong2026!',
    });
    createdUserIds.push(acc.id);

    // Sans TRUSTED_PROXIES : X-Forwarded-For différent à chaque requête est ignoré -> bloque au 5e échec
    for (let i = 1; i <= 4; i++) {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', `198.51.100.${i}`)
        .send({ login: userEmail, password: 'WrongSpoofPassword!' })
        .expect(401);
    }
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', '198.51.100.99')
      .send({ login: userEmail, password: 'WrongSpoofPassword!' })
      .expect(429);

    // Même en forgeant une 6e X-Forwarded-For, toujours bloqué car l'IP réelle reste 127.0.0.1
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', '203.0.113.123')
      .send({ login: userEmail, password: 'SpoofGuardStrong2026!' })
      .expect(429);

    // Avec TRUSTED_PROXIES=loopback (simule Nginx ajoutant l'IP réelle à droite), l'IP forgée à gauche est ignorée
    process.env.TRUSTED_PROXIES = 'loopback';
    const proxiedClientIp = '196.200.77.88';
    createdTestIps.add(proxiedClientIp);
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', `8.8.8.8, ${proxiedClientIp}`)
      .send({ login: userEmail, password: 'WrongSpoofPassword!' })
      .expect(401);

    // Vérifier en base que c'est bien proxiedClientIp (et jamais 8.8.8.8) qui a été enregistré
    const storedBucket = await prisma.loginAttemptBucket.findUnique({
      where: { key: `pair:${proxiedClientIp}:${userEmail}` },
    });
    expect(storedBucket).not.toBeNull();
    expect(storedBucket?.failures).toBe(1);
    const spoofBucket = await prisma.loginAttemptBucket.findUnique({
      where: { key: `pair:8.8.8.8:${userEmail}` },
    });
    expect(spoofBucket).toBeNull();
  }, 30000);

  it('bouton /api/administration/comptes/:id/debloquer : réservé Direction (403 sinon), interdit sur directeur, débloque réellement', async () => {
    const dir = await issueDbTestToken(prisma, Role.DIRECTION);
    const rec = await issueDbTestToken(prisma, Role.RECEPTION);
    const ts = Date.now();
    const lockedEmail = `limit.unlock.${ts}@residenceblue.sn`;
    createdEmails.push(lockedEmail);

    const target = await createManagedAccountForTest(app, dir.token, {
      email: lockedEmail,
      fullName: 'Compte à Débloquer',
      role: Role.SERVEUR,
      newPassword: 'UnlockableStrong2026!',
    });
    createdUserIds.push(target.id);

    // Bloquer ce compte par 5 échecs
    for (let i = 1; i <= 4; i++) {
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ login: lockedEmail, password: 'WrongUnlockPassword!' })
        .expect(401);
    }
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ login: lockedEmail, password: 'WrongUnlockPassword!' })
      .expect(429);

    // Liste admin indique isLocked: true
    const listBefore = await request(app.getHttpServer())
      .get('/api/administration/comptes')
      .set('Authorization', `Bearer ${dir.token}`)
      .expect(200);
    const foundBefore = (listBefore.body as any[]).find((c) => c.id === target.id);
    expect(foundBefore?.isLocked).toBe(true);

    // Un non-directeur reçoit 403
    await request(app.getHttpServer())
      .post(`/api/administration/comptes/${target.id}/debloquer`)
      .set('Authorization', `Bearer ${rec.token}`)
      .expect(403);

    // Le compte directeur protégé ne peut pas être débloqué via cette route
    const protectedDir = (listBefore.body as any[]).find((c) => c.isProtectedDirector);
    expect(protectedDir).toBeDefined();
    await request(app.getHttpServer())
      .post(`/api/administration/comptes/${protectedDir.id}/debloquer`)
      .set('Authorization', `Bearer ${dir.token}`)
      .expect(403);

    // La Direction débloque le compte ciblé
    const unlockRes = await request(app.getHttpServer())
      .post(`/api/administration/comptes/${target.id}/debloquer`)
      .set('Authorization', `Bearer ${dir.token}`)
      .expect(200);
    expect(unlockRes.body.isLocked).toBe(false);
    expect(unlockRes.body.lockedUntil).toBeNull();

    // L'AuditLog trace ADMIN_COMPTE_DEBLOQUE
    const unlockAudit = await prisma.auditLog.findFirst({
      where: { action: 'ADMIN_COMPTE_DEBLOQUE', entityId: target.id },
      orderBy: { createdAt: 'desc' },
    });
    expect(unlockAudit).not.toBeNull();

    // L'utilisateur peut maintenant se connecter immédiatement
    const loginOk = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ login: lockedEmail, password: 'UnlockableStrong2026!' })
      .expect(200);
    expect(loginOk.body.status).toBe('AUTHENTICATED');
  }, 30000);

  it('verrou compte 10 échecs multi-IP (blocage 5 min auto-levé) et plafond IP 30 échecs multi-e-mails', async () => {
    const dir = await issueDbTestToken(prisma, Role.DIRECTION);
    const ts = Date.now();
    const targetEmail = `limit.10ip.${ts}@residenceblue.sn`;
    createdEmails.push(targetEmail);

    const acc = await createManagedAccountForTest(app, dir.token, {
      email: targetEmail,
      fullName: 'Multi IP Target',
      role: Role.SERVEUR,
      newPassword: 'MultiIpStrong2026!',
    });
    createdUserIds.push(acc.id);

    process.env.TRUSTED_PROXIES = 'loopback';

    // 9 échecs depuis 9 IP distinctes -> toujours 401
    for (let i = 1; i <= 9; i++) {
      const ip = `198.51.101.${i}`;
      createdTestIps.add(ip);
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ login: targetEmail, password: 'WrongMultiIpPassword!' })
        .expect(401);
    }

    // 10e échec depuis une 10e IP -> blocage DB ~5 min (429)
    const ip10 = '198.51.101.10';
    createdTestIps.add(ip10);
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', ip10)
      .send({ login: targetEmail, password: 'WrongMultiIpPassword!' })
      .expect(429);

    const dbUser = await prisma.user.findUnique({ where: { id: acc.id } });
    expect(dbUser?.lockedUntil).not.toBeNull();
    const lockMs = (dbUser?.lockedUntil?.getTime() || 0) - Date.now();
    expect(lockMs).toBeGreaterThan(3 * 60 * 1000);
    expect(lockMs).toBeLessThanOrEqual(5 * 60 * 1000 + 5000);

    // Simulation expiration automatique du verrou 5 min en base
    await prisma.user.update({
      where: { id: acc.id },
      data: { lockedUntil: new Date(Date.now() - 1000) },
    });
    const ip11 = '198.51.101.11';
    createdTestIps.add(ip11);
    await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', ip11)
      .send({ login: targetEmail, password: 'MultiIpStrong2026!' })
      .expect(200);

    // Plafond IP seule : 30 échecs multi-e-mails sur une même IP ne bloque pas à 29 et bloque à 30
    const sprayIp = '198.51.102.50';
    createdTestIps.add(sprayIp);
    for (let i = 1; i <= 29; i++) {
      const unknownEmail = `spray.${ts}.${i}@residenceblue.sn`;
      createdEmails.push(unknownEmail);
      await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', sprayIp)
        .send({ login: unknownEmail, password: 'SprayAttemptPassword!' })
        .expect(401);
    }
    const email30 = `spray.${ts}.30@residenceblue.sn`;
    createdEmails.push(email30);
    const res30 = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', sprayIp)
      .send({ login: email30, password: 'SprayAttemptPassword!' })
      .expect(429);
    expect(res30.body.message).toMatch(/^Trop d'essais\. Réessayez à \d{2}:\d{2}\.$/);
  }, 45000);
});

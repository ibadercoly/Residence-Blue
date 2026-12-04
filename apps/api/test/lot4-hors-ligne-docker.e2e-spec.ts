import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { firstValueFrom, lastValueFrom, timeout } from 'rxjs';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  AuditService,
  computeAuditEntryHash,
  computeLegacyMigrationAuditHash,
  formatPgJsonbText,
} from '../src/common/audit/audit.service';
import { DailyStaffController } from '../src/daily-staff/daily-staff.controller';
import { SessionRevocationService } from '../src/auth/session-revocation.service';

describe('LOT 4 — Migrations, Audit SHA-256, Nginx SSE & Révocation SSE (e2e)', () => {
  let app: INestApplication;
  let auditService: AuditService;
  let dailyStaffController: DailyStaffController;
  let sessionRevocation: SessionRevocationService;

  const repoRoot = fs.existsSync(path.join(process.cwd(), 'docker'))
    ? process.cwd()
    : path.resolve(process.cwd(), '../..');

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

    auditService = moduleFixture.get<AuditService>(AuditService);
    dailyStaffController = moduleFixture.get<DailyStaffController>(DailyStaffController);
    sessionRevocation = moduleFixture.get<SessionRevocationService>(SessionRevocationService);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('BUG-019 : Migrations propres, Audit SHA-256 aligné et seed sans mot de passe en dur', () => {
    it('init.sql installe btree_gist, 20261115180000 protège ses GRANT et seed.ts utilise env + mustChangePassword', () => {
      const initSql = fs.readFileSync(path.join(repoRoot, 'docker/postgres/init.sql'), 'utf8');
      expect(initSql).toMatch(/CREATE EXTENSION IF NOT EXISTS btree_gist/i);

      const migSql = fs.readFileSync(
        path.join(
          repoRoot,
          'apps/api/prisma/migrations/20261115180000_restaurant_carte_infos/migration.sql',
        ),
        'utf8',
      );
      expect(migSql).toMatch(/IF EXISTS\s*\(\s*SELECT 1 FROM pg_roles WHERE rolname = 'app_user'/i);
      expect(migSql).toMatch(
        /IF EXISTS\s*\(\s*SELECT 1 FROM pg_roles WHERE rolname = 'app_readonly'/i,
      );

      const seedTs = fs.readFileSync(path.join(repoRoot, 'apps/api/prisma/seed.ts'), 'utf8');
      expect(seedTs).not.toContain('ThiesTeranga2024!');
      expect(seedTs).toContain('SEED_INITIAL_PASSWORD');
      expect(seedTs).toContain('mustChangePassword');
    });

    it('aligne la formule SHA-256 du journal d’audit avec les migrations (canonique et 20261112180000) et détecte les altérations', async () => {
      const createdAt = new Date('2026-12-03T12:00:00.000Z');
      const createdAtIso = createdAt.toISOString();

      // 1. Formule canonique des migrations 20261116* et d'AuditService (insensible à ON DELETE SET NULL)
      const canonicalPayload = [
        'GENESIS',
        '11111111-1111-4111-8111-111111111111',
        createdAtIso,
        'TEST_ACTION',
        'Reservation',
        'res-1',
        'null',
        '{"ok":true}',
        '127.0.0.1',
      ].join('|');
      const expectedCanonicalSha = crypto
        .createHash('sha256')
        .update(canonicalPayload, 'utf8')
        .digest('hex');

      const computedCanonical = computeAuditEntryHash({
        prevHash: 'GENESIS',
        id: '11111111-1111-4111-8111-111111111111',
        createdAtIso,
        action: 'TEST_ACTION',
        entity: 'Reservation',
        entityId: 'res-1',
        before: null,
        after: { ok: true },
        ip: '127.0.0.1',
      });
      expect(computedCanonical).toBe(expectedCanonicalSha);

      // 2. Formule historique exacte de la migration SQL 20261112180000 (seq + user_id + jsonb::text)
      const sqlPayload = [
        'GENESIS',
        '42',
        createdAtIso,
        '11111111-1111-4111-8111-111111111111',
        'TEST_ACTION',
        'Reservation',
        'res-1',
        'null',
        '{"ok": true}',
        '127.0.0.1',
      ].join('|');
      const expectedMigrationSha = crypto
        .createHash('sha256')
        .update(sqlPayload, 'utf8')
        .digest('hex');

      expect(formatPgJsonbText({ ok: true })).toBe('{"ok": true}');
      const legacyComputed = computeLegacyMigrationAuditHash(
        {
          prevHash: 'GENESIS',
          seq: 42,
          createdAtIso,
          userId: '11111111-1111-4111-8111-111111111111',
          action: 'TEST_ACTION',
          entity: 'Reservation',
          entityId: 'res-1',
          before: null,
          after: { ok: true },
          ip: '127.0.0.1',
        },
        'pg',
      );
      expect(legacyComputed).toBe(expectedMigrationSha);

      // Écrire une vraie entrée chaînée en base via AuditService et vérifier que l'empreinte est générée
      const logged = await auditService.log({
        action: 'LOT4_AUDIT_CHAIN_CHECK',
        entity: 'AuditLog',
        entityId: 'lot4-check',
        after: { verified: true },
        ip: '127.0.0.1',
      });
      expect(logged).toBeTruthy();
      expect(logged.entryHash).toHaveLength(64);
      expect(typeof logged.seq).toBe('number');

      // verifyChain valide une chaîne mixant l'ancienne migration 20261112180000 et les entrées canoniques suivantes
      const mixedValidPrisma = {
        auditLog: {
          findMany: async () => [
            {
              id: 'entry-mig',
              seq: 42,
              prevHash: 'GENESIS',
              entryHash: expectedMigrationSha,
              createdAt,
              userId: '11111111-1111-4111-8111-111111111111',
              action: 'TEST_ACTION',
              entity: 'Reservation',
              entityId: 'res-1',
              before: null,
              after: { ok: true },
              ip: '127.0.0.1',
            },
            {
              id: '22222222-2222-4222-8222-222222222222',
              seq: 43,
              prevHash: expectedMigrationSha,
              entryHash: computeAuditEntryHash({
                prevHash: expectedMigrationSha,
                id: '22222222-2222-4222-8222-222222222222',
                createdAtIso,
                action: 'NEXT_ACTION',
                entity: 'Reservation',
                entityId: 'res-1',
                before: null,
                after: { step: 2 },
                ip: '127.0.0.1',
              }),
              createdAt,
              userId: null,
              action: 'NEXT_ACTION',
              entity: 'Reservation',
              entityId: 'res-1',
              before: null,
              after: { step: 2 },
              ip: '127.0.0.1',
            },
          ],
        },
      } as unknown as PrismaService;
      const mixedVerifier = new AuditService(mixedValidPrisma);
      expect((await mixedVerifier.verifyChain()).valid).toBe(true);

      // Vérifier qu'une altération simulée est détectée par verifyChain
      const tamperedPrisma = {
        auditLog: {
          findMany: async () => [
            {
              id: '11111111-1111-4111-8111-111111111111',
              seq: 1,
              prevHash: 'GENESIS',
              entryHash: expectedCanonicalSha,
              createdAt,
              userId: '11111111-1111-4111-8111-111111111111',
              action: 'TAMPERED_ACTION',
              entity: 'Reservation',
              entityId: 'res-1',
              before: null,
              after: { ok: true },
              ip: '127.0.0.1',
            },
          ],
        },
      } as unknown as PrismaService;
      const verifier = new AuditService(tamperedPrisma);
      const check = await verifier.verifyChain();
      expect(check.valid).toBe(false);
    });
  });

  describe('BUG-020 : Configuration Nginx SSE & répétition des en-têtes de sécurité', () => {
    it('configure /api/.../stream (proxy_buffering off, proxy_read_timeout 3600s) et répète les 5 en-têtes dans chaque bloc add_header', () => {
      const conf = fs.readFileSync(path.join(repoRoot, 'apps/web/nginx.conf'), 'utf8');
      expect(conf).toMatch(/location\s+~\s+\/stream\$/);
      expect(conf).toMatch(/proxy_buffering\s+off;/);
      expect(conf).toMatch(/proxy_read_timeout\s+3600s;/);

      // Vérifier que chaque bloc location contenant add_header inclut bien CSP + HSTS + X-Frame-Options + X-Content-Type-Options
      const locationBlocks = conf.split(/location\s+/g).slice(1);
      const blocksWithAddHeader = locationBlocks.filter((b) => b.includes('add_header '));
      expect(blocksWithAddHeader.length).toBeGreaterThanOrEqual(7);
      for (const block of blocksWithAddHeader) {
        expect(block).toContain('Strict-Transport-Security');
        expect(block).toContain('X-Content-Type-Options');
        expect(block).toContain('X-Frame-Options');
        expect(block).toContain('Referrer-Policy');
        expect(block).toContain('Content-Security-Policy');
      }
    });
  });

  describe('BUG-037 : Révocation immédiate du flux SSE /api/equipe-du-jour/stream', () => {
    it('termine immédiatement le flux SSE streamOverview dès que SessionRevocationService révoque le compte', async () => {
      const targetUserId = '22222222-2222-4222-8222-222222222222';
      const stream$ = dailyStaffController.streamOverview({
        user: { id: targetUserId, role: 'RECEPTION' },
      } as any);

      // Attendre le premier heartbeat immédiat puis révoquer le compte
      const firstEvt = await firstValueFrom(stream$.pipe(timeout(2000)));
      expect((firstEvt as any).data.type).toBe('HEARTBEAT');

      const completedPromise = lastValueFrom(stream$.pipe(timeout(2000)));
      setTimeout(() => {
        sessionRevocation.notifyUserRevoked(targetUserId);
      }, 50);

      const finalEvt = await completedPromise;
      expect((finalEvt as any).data.type).toBe('HEARTBEAT');
    });
  });
});

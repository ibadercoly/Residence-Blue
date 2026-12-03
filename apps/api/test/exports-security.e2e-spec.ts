import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import supertest from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { sanitizeSpreadsheetCell } from '../src/common/utils/spreadsheet.util';
import { Role } from '@residence-blue/shared';
import { signMockTestToken } from './auth-test.helper';

const request: any = (supertest as any).default || supertest;

describe('Porte de Sécurité : Suppression du module Exports (BUG-013 / Décision 6) & anti-injection Excel', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        $connect: async () => {},
        $disconnect: async () => {},
        $queryRaw: async () => [{ 1: 1 }],
      })
      .compile();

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
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  describe('1. Protection contre l’injection de formules (CSV / Excel Formula Injection)', () => {
    it('doit neutraliser les formules commençant par =, +, -, @ avec une apostrophe', () => {
      expect(sanitizeSpreadsheetCell('=SUM(A1:A100)')).toBe("'=SUM(A1:A100)");
      expect(sanitizeSpreadsheetCell('+cmd|/C calc!A0')).toBe("'+cmd|/C calc!A0");
      expect(sanitizeSpreadsheetCell('-2+5')).toBe("'-2+5");
      expect(sanitizeSpreadsheetCell('@HYPERLINK("evil.com")')).toBe("'@HYPERLINK(\"evil.com\")");
    });

    it('ne doit pas altérer les valeurs normales et numériques', () => {
      expect(sanitizeSpreadsheetCell('Chambre Standard')).toBe('Chambre Standard');
      expect(sanitizeSpreadsheetCell('Mamadou Diop')).toBe('Mamadou Diop');
      expect(sanitizeSpreadsheetCell(45000)).toBe(45000);
      expect(sanitizeSpreadsheetCell(null)).toBe(null);
    });
  });

  describe('2. Module séparé Exports supprimé (Décision 6 — aucune donnée fictive exposée)', () => {
    it('retourne 404 sur /api/exports/download même pour DIRECTION', async () => {
      await request(app.getHttpServer())
        .get('/api/exports/download?type=CLIENTS_LIST_EXCEL')
        .set('Authorization', `Bearer ${signMockTestToken(Role.DIRECTION)}`)
        .expect(404);
    });

    it('retourne 404 sur /api/exports/audit même pour DIRECTION', async () => {
      await request(app.getHttpServer())
        .get('/api/exports/audit')
        .set('Authorization', `Bearer ${signMockTestToken(Role.DIRECTION)}`)
        .expect(404);
    });
  });
});

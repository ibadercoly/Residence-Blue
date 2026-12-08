import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as http from 'http';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { SanitizedExceptionFilter } from '../src/common/filters/http-exception.filter';
import { MeteoController } from '../src/meteo/meteo.controller';
import {
  METEO_CACHE_TTL_MS,
  METEO_STALE_MAX_AGE_MS,
  MeteoService,
} from '../src/meteo/meteo.service';

describe('GET /api/meteo/publique — Route publique météo (Intégration)', () => {
  let app: INestApplication;
  let meteoService: MeteoService;
  let meteoController: MeteoController;
  let mockServer: http.Server;
  let mockUpstreamPort = 0;

  let upstreamMode: 'ok' | 'error' | 'timeout' = 'ok';
  let upstreamCalls = 0;
  let simulatedNowMs = Date.UTC(2026, 11, 8, 14, 0, 0);

  const originalMeteoUrl = process.env.METEO_API_URL;
  const originalTrustedProxies = process.env.TRUSTED_PROXIES;

  beforeAll(async () => {
    mockServer = http.createServer((req, res) => {
      upstreamCalls += 1;
      if (upstreamMode === 'timeout') {
        // Ne répond pas dans le délai de 3 s
        setTimeout(() => {
          if (!res.writableEnded) {
            res.writeHead(504);
            res.end();
          }
        }, 4000);
        return;
      }
      if (upstreamMode === 'error') {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: true }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          latitude: 14.79,
          longitude: -16.93,
          elevation: 40,
          current: {
            temperature_2m: 31.2,
            weather_code: 0,
            is_day: 1,
          },
          daily: {
            temperature_2m_min: [23.8],
            temperature_2m_max: [33.4],
          },
        }),
      );
    });

    await new Promise<void>((resolve) => {
      mockServer.listen(0, '127.0.0.1', () => {
        const addr = mockServer.address() as { port: number };
        mockUpstreamPort = addr.port;
        resolve();
      });
    });

    process.env.METEO_API_URL = `http://127.0.0.1:${mockUpstreamPort}/v1/forecast`;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api', { exclude: ['health', 'api/health'] });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalFilters(new SanitizedExceptionFilter());
    await app.init();

    meteoService = moduleFixture.get(MeteoService);
    meteoController = moduleFixture.get(MeteoController);
    meteoService.configureForTest({ nowFn: () => simulatedNowMs });
  }, 30000);

  afterEach(() => {
    upstreamMode = 'ok';
    upstreamCalls = 0;
    simulatedNowMs = Date.UTC(2026, 11, 8, 14, 0, 0);
    meteoService.configureForTest({ nowFn: () => simulatedNowMs });
    meteoController.resetRateLimitForTest();
    if (originalTrustedProxies === undefined) {
      delete process.env.TRUSTED_PROXIES;
    } else {
      process.env.TRUSTED_PROXIES = originalTrustedProxies;
    }
  });

  afterAll(async () => {
    if (originalMeteoUrl === undefined) {
      delete process.env.METEO_API_URL;
    } else {
      process.env.METEO_API_URL = originalMeteoUrl;
    }
    if (originalTrustedProxies === undefined) {
      delete process.env.TRUSTED_PROXIES;
    } else {
      process.env.TRUSTED_PROXIES = originalTrustedProxies;
    }
    await app?.close();
    await new Promise<void>((resolve) => mockServer?.close(() => resolve()));
  });

  it('renvoie uniquement les 7 champs prévus sans auth, puis sert le 2e appel depuis le cache', async () => {
    const res1 = await request(app.getHttpServer()).get('/api/meteo/publique').expect(200);
    expect(upstreamCalls).toBe(1);
    expect(Object.keys(res1.body).sort()).toEqual([
      'isDay',
      'label',
      'maxTempC',
      'minTempC',
      'temperatureC',
      'updatedAt',
      'weatherCode',
    ]);
    expect(res1.body).toMatchObject({
      temperatureC: 31,
      weatherCode: 0,
      isDay: true,
      minTempC: 24,
      maxTempC: 33,
      label: 'Ciel dégagé',
    });

    simulatedNowMs += 5 * 60 * 1000;
    const res2 = await request(app.getHttpServer()).get('/api/meteo/publique').expect(200);
    expect(upstreamCalls).toBe(1);
    expect(res2.body).toEqual(res1.body);
  });

  it('conserve la dernière valeur jusqu’à 3 h en cas d’erreur amont puis renvoie 204 au-delà', async () => {
    const okRes = await request(app.getHttpServer()).get('/api/meteo/publique').expect(200);
    expect(upstreamCalls).toBe(1);

    // Cache expiré (> 30 min) + erreur amont (< 3 h) -> conserve la dernière valeur
    simulatedNowMs += METEO_CACHE_TTL_MS + 60_000;
    upstreamMode = 'error';
    const fallbackRes = await request(app.getHttpServer()).get('/api/meteo/publique').expect(200);
    expect(upstreamCalls).toBe(2);
    expect(fallbackRes.body).toEqual(okRes.body);

    // Au-delà de 3 h avec erreur amont -> HTTP 204 No Content
    simulatedNowMs += METEO_STALE_MAX_AGE_MS + 60_000;
    const expiredRes = await request(app.getHttpServer()).get('/api/meteo/publique').expect(204);
    expect(expiredRes.text).toBe('');
  });

  it('coupe au bout de 3 s sur une source bloquée et renvoie 204', async () => {
    upstreamMode = 'timeout';
    const started = Date.now();
    await request(app.getHttpServer()).get('/api/meteo/publique').expect(204);
    const elapsedMs = Date.now() - started;
    expect(elapsedMs).toBeGreaterThanOrEqual(2800);
    expect(elapsedMs).toBeLessThan(4000);
  }, 15000);

  it('applique la limite de 30 requêtes par minute et par adresse IP', async () => {
    for (let i = 1; i <= 30; i++) {
      await request(app.getHttpServer()).get('/api/meteo/publique').expect(200);
    }
    await request(app.getHttpServer()).get('/api/meteo/publique').expect(429);
  });
});

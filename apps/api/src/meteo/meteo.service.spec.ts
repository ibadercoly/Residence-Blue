import {
  DEFAULT_METEO_USER_AGENT,
  METEO_CACHE_TTL_MS,
  METEO_STALE_MAX_AGE_MS,
  MeteoService,
} from './meteo.service';

describe('MeteoService (MET Norway) — cache 30 min, repli 3 h, timeout 3 s et filtrage strict', () => {
  it('interroge MET Norway avec User-Agent identifié, arrondit en entiers, sert depuis le cache 30 min, garde 3 h sur erreur puis renvoie null', async () => {
    let nowMs = Date.UTC(2026, 11, 8, 12, 0, 0);
    let fetchCount = 0;
    let shouldFail = false;
    let seenHeaders: Record<string, string> | undefined;

    const service = new MeteoService();
    service.configureForTest({
      nowFn: () => nowMs,
      fetchFn: (async (_url: string, init?: RequestInit) => {
        fetchCount += 1;
        seenHeaders = init?.headers as Record<string, string>;
        if (shouldFail) {
          throw new Error('Upstream down');
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [-16.93, 14.79, 40] },
            properties: {
              timeseries: [
                {
                  time: '2026-12-08T06:00:00Z',
                  data: {
                    instant: { details: { air_temperature: 23.6 } },
                    next_6_hours: {
                      summary: { symbol_code: 'clearsky_day' },
                      details: { air_temperature_min: 23.6, air_temperature_max: 29.0 },
                    },
                  },
                },
                {
                  time: '2026-12-08T12:00:00Z',
                  data: {
                    instant: { details: { air_temperature: 31.4 } },
                    next_1_hours: { summary: { symbol_code: 'clearsky_day' } },
                    next_6_hours: {
                      summary: { symbol_code: 'clearsky_day' },
                      details: { air_temperature_min: 28.0, air_temperature_max: 33.2 },
                    },
                  },
                },
                {
                  time: '2026-12-09T12:00:00Z',
                  data: {
                    instant: { details: { air_temperature: 40.0 } },
                    next_1_hours: { summary: { symbol_code: 'rain' } },
                  },
                },
              ],
            },
          }),
        } as unknown as Response;
      }) as typeof fetch,
    });

    // 1er appel : interroge MET Norway
    const first = await service.getPublicWeather();
    expect(fetchCount).toBe(1);
    expect(seenHeaders?.['User-Agent']).toBe(DEFAULT_METEO_USER_AGENT);
    expect(first).toEqual({
      temperatureC: 31,
      weatherCode: 0,
      isDay: true,
      minTempC: 24,
      maxTempC: 33,
      label: 'Ciel dégagé',
      updatedAt: new Date(nowMs).toISOString(),
    });
    expect(Object.keys(first!).sort()).toEqual([
      'isDay',
      'label',
      'maxTempC',
      'minTempC',
      'temperatureC',
      'updatedAt',
      'weatherCode',
    ]);

    // 2e appel à +10 min : servi par le cache sans appeler la source
    nowMs += 10 * 60 * 1000;
    const second = await service.getPublicWeather();
    expect(fetchCount).toBe(1);
    expect(second).toEqual(first);

    // 3e appel après 31 min avec source en erreur : garde la dernière valeur (< 3 h)
    nowMs += METEO_CACHE_TTL_MS;
    shouldFail = true;
    const stale = await service.getPublicWeather();
    expect(fetchCount).toBe(2);
    expect(stale).toEqual(first);

    // 4e appel au-delà de 3 h avec source toujours en erreur : renvoie null (HTTP 204)
    nowMs += METEO_STALE_MAX_AGE_MS + 1000;
    const expired = await service.getPublicWeather();
    expect(fetchCount).toBe(3);
    expect(expired).toBeNull();
  });

  it('retourne null (204) si le premier appel échoue ou renvoie des données incomplètes', async () => {
    const service = new MeteoService();
    service.configureForTest({
      fetchFn: (async () => ({
        ok: true,
        status: 200,
        json: async () => ({ properties: { timeseries: [] } }),
      })) as unknown as typeof fetch,
    });

    const result = await service.getPublicWeather();
    expect(result).toBeNull();
  });
});

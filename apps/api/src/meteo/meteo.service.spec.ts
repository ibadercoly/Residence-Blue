import {
  METEO_CACHE_TTL_MS,
  METEO_STALE_MAX_AGE_MS,
  MeteoService,
} from './meteo.service';

describe('MeteoService — cache 30 min, repli 3 h, timeout 3 s et filtrage strict', () => {
  it('interroge la source pour Thiès, arrondit en entiers, sert depuis le cache 30 min puis conserve jusqu’à 3 h en cas d’erreur et renvoie null au-delà', async () => {
    let nowMs = Date.UTC(2026, 11, 8, 12, 0, 0);
    let fetchCount = 0;
    let shouldFail = false;

    const service = new MeteoService();
    service.configureForTest({
      nowFn: () => nowMs,
      fetchFn: (async () => {
        fetchCount += 1;
        if (shouldFail) {
          throw new Error('Upstream down');
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            latitude: 14.79,
            longitude: -16.93,
            generationtime_ms: 0.4,
            current: {
              temperature_2m: 31.4,
              weather_code: 0,
              is_day: 1,
            },
            daily: {
              temperature_2m_min: [23.6],
              temperature_2m_max: [33.2],
            },
          }),
        } as unknown as Response;
      }) as typeof fetch,
    });

    // 1er appel : interroge la source
    const first = await service.getPublicWeather();
    expect(fetchCount).toBe(1);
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
        json: async () => ({ current: {} }),
      })) as unknown as typeof fetch,
    });

    const result = await service.getPublicWeather();
    expect(result).toBeNull();
  });
});

import { Injectable, Logger } from '@nestjs/common';
import { PublicWeatherDto, resolveWeatherCodeInfo } from '@residence-blue/shared';

/** Coordonnées par défaut de Thiès (Grand Standing, Sénégal). */
export const THIES_LATITUDE = 14.79;
export const THIES_LONGITUDE = -16.93;
export const DEFAULT_METEO_API_URL = 'https://api.open-meteo.com/v1/forecast';

export const METEO_CACHE_TTL_MS = 30 * 60 * 1000;
export const METEO_STALE_MAX_AGE_MS = 3 * 60 * 60 * 1000;
export const METEO_FETCH_TIMEOUT_MS = 3_000;

interface CachedWeatherEntry {
  data: PublicWeatherDto;
  fetchedAtMs: number;
}

interface OpenMeteoResponse {
  current?: {
    temperature_2m?: unknown;
    weather_code?: unknown;
    is_day?: unknown;
  };
  daily?: {
    temperature_2m_min?: unknown[];
    temperature_2m_max?: unknown[];
  };
}

@Injectable()
export class MeteoService {
  private readonly logger = new Logger(MeteoService.name);
  private cache: CachedWeatherEntry | null = null;
  private inFlight: Promise<PublicWeatherDto | null> | null = null;

  /** Points d'extension injectables uniquement pour les tests déterministes. */
  private nowFn: () => number = () => Date.now();
  private fetchFn: typeof fetch = (...args) => fetch(...args);

  configureForTest(opts?: { nowFn?: () => number; fetchFn?: typeof fetch }): void {
    this.nowFn = opts?.nowFn ?? (() => Date.now());
    this.fetchFn = opts?.fetchFn ?? ((...args) => fetch(...args));
    this.cache = null;
    this.inFlight = null;
  }

  clearCacheForTest(): void {
    this.cache = null;
    this.inFlight = null;
  }

  private resolveCoordinates(): { latitude: number; longitude: number; baseUrl: string } {
    const rawLat = Number(process.env.METEO_LATITUDE);
    const rawLon = Number(process.env.METEO_LONGITUDE);
    const latitude = Number.isFinite(rawLat) ? rawLat : THIES_LATITUDE;
    const longitude = Number.isFinite(rawLon) ? rawLon : THIES_LONGITUDE;
    const baseUrl = process.env.METEO_API_URL?.trim() || DEFAULT_METEO_API_URL;
    return { latitude, longitude, baseUrl };
  }

  private buildUpstreamUrl(): string {
    const { latitude, longitude, baseUrl } = this.resolveCoordinates();
    const url = new URL(baseUrl);
    url.searchParams.set('latitude', String(latitude));
    url.searchParams.set('longitude', String(longitude));
    url.searchParams.set('current', 'temperature_2m,weather_code,is_day');
    url.searchParams.set('daily', 'temperature_2m_min,temperature_2m_max');
    url.searchParams.set('forecast_days', '1');
    url.searchParams.set('timezone', 'Africa/Dakar');
    return url.toString();
  }

  private parseUpstreamPayload(raw: OpenMeteoResponse, nowMs: number): PublicWeatherDto | null {
    const temp = Number(raw?.current?.temperature_2m);
    const code = Number(raw?.current?.weather_code);
    const isDayRaw = raw?.current?.is_day;
    const minRaw = Array.isArray(raw?.daily?.temperature_2m_min)
      ? Number(raw.daily.temperature_2m_min[0])
      : Number.NaN;
    const maxRaw = Array.isArray(raw?.daily?.temperature_2m_max)
      ? Number(raw.daily.temperature_2m_max[0])
      : Number.NaN;

    if (
      !Number.isFinite(temp) ||
      !Number.isFinite(code) ||
      !Number.isFinite(minRaw) ||
      !Number.isFinite(maxRaw)
    ) {
      return null;
    }

    const codeInfo = resolveWeatherCodeInfo(code);
    return {
      temperatureC: Math.round(temp),
      weatherCode: codeInfo.code,
      isDay: isDayRaw === 1 || isDayRaw === true,
      minTempC: Math.round(minRaw),
      maxTempC: Math.round(maxRaw),
      label: codeInfo.label,
      updatedAt: new Date(nowMs).toISOString(),
    };
  }

  private async fetchFromUpstream(nowMs: number): Promise<PublicWeatherDto | null> {
    const url = this.buildUpstreamUrl();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), METEO_FETCH_TIMEOUT_MS);

    try {
      const response = await this.fetchFn(url, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
        },
      });
      if (!response.ok) {
        this.logger.warn(`Source météo amont en erreur HTTP ${response.status}`);
        return null;
      }
      const json = (await response.json()) as OpenMeteoResponse;
      const parsed = this.parseUpstreamPayload(json, nowMs);
      if (!parsed) {
        this.logger.warn('Réponse météo amont invalide ou incomplète');
      }
      return parsed;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur inconnue';
      this.logger.warn(`Échec interrogation météo amont : ${msg}`);
      return null;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Retourne la météo publique filtrée pour Thiès ou null (HTTP 204) si aucune donnée fraîche
   * ou de repli (< 3 h) n'est disponible.
   */
  async getPublicWeather(): Promise<PublicWeatherDto | null> {
    const nowMs = this.nowFn();
    if (this.cache && nowMs - this.cache.fetchedAtMs < METEO_CACHE_TTL_MS) {
      return this.cache.data;
    }

    if (!this.inFlight) {
      this.inFlight = (async () => {
        const fresh = await this.fetchFromUpstream(this.nowFn());
        const doneMs = this.nowFn();
        if (fresh) {
          this.cache = { data: fresh, fetchedAtMs: doneMs };
          return fresh;
        }
        if (this.cache && doneMs - this.cache.fetchedAtMs <= METEO_STALE_MAX_AGE_MS) {
          return this.cache.data;
        }
        this.cache = null;
        return null;
      })().finally(() => {
        this.inFlight = null;
      });
    }

    return this.inFlight;
  }
}

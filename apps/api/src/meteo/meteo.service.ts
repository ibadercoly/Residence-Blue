import { Injectable, Logger } from '@nestjs/common';
import { PublicWeatherDto, resolveMetNoSymbolCode } from '@residence-blue/shared';

/** Coordonnées par défaut de Thiès (Grand Standing, Sénégal). */
export const THIES_LATITUDE = 14.79;
export const THIES_LONGITUDE = -16.93;
export const DEFAULT_METEO_API_URL =
  'https://api.met.no/weatherapi/locationforecast/2.0/compact';
export const DEFAULT_METEO_USER_AGENT =
  'ResidenceBluePMS/1.0 (+https://residenceblue.sn; contact@residenceblue.sn)';

export const METEO_CACHE_TTL_MS = 30 * 60 * 1000;
export const METEO_STALE_MAX_AGE_MS = 3 * 60 * 60 * 1000;
export const METEO_FETCH_TIMEOUT_MS = 3_000;

interface CachedWeatherEntry {
  data: PublicWeatherDto;
  fetchedAtMs: number;
}

interface MetNoTimeseriesEntry {
  time?: unknown;
  data?: {
    instant?: {
      details?: {
        air_temperature?: unknown;
      };
    };
    next_1_hours?: {
      summary?: {
        symbol_code?: unknown;
      };
    };
    next_6_hours?: {
      summary?: {
        symbol_code?: unknown;
      };
      details?: {
        air_temperature_min?: unknown;
        air_temperature_max?: unknown;
      };
    };
    next_12_hours?: {
      summary?: {
        symbol_code?: unknown;
      };
    };
  };
}

interface MetNoCompactResponse {
  properties?: {
    timeseries?: MetNoTimeseriesEntry[];
  };
}

const dakarDayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Dakar',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const dakarHourFormatter = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Africa/Dakar',
  hour: '2-digit',
  hourCycle: 'h23',
});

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

  private resolveConfig(): {
    latitude: number;
    longitude: number;
    baseUrl: string;
    userAgent: string;
  } {
    const rawLat = Number(process.env.METEO_LATITUDE);
    const rawLon = Number(process.env.METEO_LONGITUDE);
    const latitude = Number.isFinite(rawLat) ? rawLat : THIES_LATITUDE;
    const longitude = Number.isFinite(rawLon) ? rawLon : THIES_LONGITUDE;
    const baseUrl = process.env.METEO_API_URL?.trim() || DEFAULT_METEO_API_URL;
    const userAgent = process.env.METEO_USER_AGENT?.trim() || DEFAULT_METEO_USER_AGENT;
    return { latitude, longitude, baseUrl, userAgent };
  }

  private buildUpstreamUrl(): { url: string; userAgent: string } {
    const { latitude, longitude, baseUrl, userAgent } = this.resolveConfig();
    const url = new URL(baseUrl);
    url.searchParams.set('lat', latitude.toFixed(2));
    url.searchParams.set('lon', longitude.toFixed(2));
    return { url: url.toString(), userAgent };
  }

  private isDakarDaytime(nowMs: number): boolean {
    const hour = Number(dakarHourFormatter.format(new Date(nowMs)));
    return Number.isFinite(hour) && hour >= 7 && hour < 19;
  }

  private parseUpstreamPayload(raw: MetNoCompactResponse, nowMs: number): PublicWeatherDto | null {
    const series = raw?.properties?.timeseries;
    if (!Array.isArray(series) || series.length === 0) {
      return null;
    }

    // Sélectionner le créneau le plus proche de l'instant présent (sans dépasser de préférence)
    let currentEntry: MetNoTimeseriesEntry = series[0];
    let bestDiff = Number.POSITIVE_INFINITY;
    for (const item of series) {
      const ts = typeof item.time === 'string' ? Date.parse(item.time) : Number.NaN;
      if (!Number.isFinite(ts)) continue;
      const diff = Math.abs(nowMs - ts);
      if (ts <= nowMs + 30 * 60 * 1000 && diff < bestDiff) {
        bestDiff = diff;
        currentEntry = item;
      }
    }

    const currentTemp = Number(currentEntry.data?.instant?.details?.air_temperature);
    if (!Number.isFinite(currentTemp)) {
      return null;
    }

    const symbolRaw =
      currentEntry.data?.next_1_hours?.summary?.symbol_code ??
      currentEntry.data?.next_6_hours?.summary?.symbol_code ??
      currentEntry.data?.next_12_hours?.summary?.symbol_code ??
      'partlycloudy_day';
    const symbolInfo = resolveMetNoSymbolCode(
      typeof symbolRaw === 'string' ? symbolRaw : '',
      this.isDakarDaytime(nowMs),
    );

    // Calcul du minimum et du maximum du jour en fuseau Africa/Dakar
    const todayDakarKey = dakarDayFormatter.format(new Date(nowMs));
    const dayTemps: number[] = [];
    for (const item of series) {
      const ts = typeof item.time === 'string' ? Date.parse(item.time) : Number.NaN;
      if (!Number.isFinite(ts)) continue;
      if (dakarDayFormatter.format(new Date(ts)) !== todayDakarKey) continue;

      const tInstant = Number(item.data?.instant?.details?.air_temperature);
      if (Number.isFinite(tInstant)) dayTemps.push(tInstant);

      const tMin6 = Number(item.data?.next_6_hours?.details?.air_temperature_min);
      if (Number.isFinite(tMin6)) dayTemps.push(tMin6);

      const tMax6 = Number(item.data?.next_6_hours?.details?.air_temperature_max);
      if (Number.isFinite(tMax6)) dayTemps.push(tMax6);
    }

    if (dayTemps.length === 0) {
      dayTemps.push(currentTemp);
    }

    return {
      temperatureC: Math.round(currentTemp),
      weatherCode: symbolInfo.code,
      isDay: symbolInfo.isDay,
      minTempC: Math.round(Math.min(...dayTemps)),
      maxTempC: Math.round(Math.max(...dayTemps)),
      label: symbolInfo.label,
      updatedAt: new Date(nowMs).toISOString(),
    };
  }

  private async fetchFromUpstream(nowMs: number): Promise<PublicWeatherDto | null> {
    const { url, userAgent } = this.buildUpstreamUrl();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), METEO_FETCH_TIMEOUT_MS);

    try {
      const response = await this.fetchFn(url, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': userAgent,
        },
      });
      if (!response.ok) {
        this.logger.warn(`Source météo MET Norway en erreur HTTP ${response.status}`);
        return null;
      }
      const json = (await response.json()) as MetNoCompactResponse;
      const parsed = this.parseUpstreamPayload(json, nowMs);
      if (!parsed) {
        this.logger.warn('Réponse météo MET Norway invalide ou incomplète');
      }
      return parsed;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur inconnue';
      this.logger.warn(`Échec interrogation MET Norway : ${msg}`);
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

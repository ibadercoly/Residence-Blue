export type WeatherIconKind =
  | 'sun'
  | 'partly-cloudy'
  | 'cloudy'
  | 'fog'
  | 'rain'
  | 'storm';

export interface WeatherCodeInfo {
  code: number;
  label: string;
  icon: WeatherIconKind;
}

export interface PublicWeatherDto {
  temperatureC: number;
  weatherCode: number;
  isDay: boolean;
  minTempC: number;
  maxTempC: number;
  label: string;
  updatedAt: string;
}

const WEATHER_CODE_TABLE: Readonly<Record<number, { label: string; icon: WeatherIconKind }>> = {
  0: { label: 'Ciel dégagé', icon: 'sun' },
  1: { label: 'Peu nuageux', icon: 'partly-cloudy' },
  2: { label: 'Éclaircies', icon: 'partly-cloudy' },
  3: { label: 'Nuageux', icon: 'cloudy' },
  45: { label: 'Brouillard', icon: 'fog' },
  48: { label: 'Brouillard givrant', icon: 'fog' },
  51: { label: 'Bruine légère', icon: 'rain' },
  53: { label: 'Bruine modérée', icon: 'rain' },
  55: { label: 'Bruine dense', icon: 'rain' },
  56: { label: 'Bruine verglaçante', icon: 'rain' },
  57: { label: 'Bruine verglaçante', icon: 'rain' },
  61: { label: 'Pluie faible', icon: 'rain' },
  63: { label: 'Pluie modérée', icon: 'rain' },
  65: { label: 'Pluie forte', icon: 'rain' },
  66: { label: 'Pluie verglaçante', icon: 'rain' },
  67: { label: 'Pluie verglaçante', icon: 'rain' },
  71: { label: 'Grésil léger', icon: 'rain' },
  73: { label: 'Grésil modéré', icon: 'rain' },
  75: { label: 'Grésil fort', icon: 'rain' },
  77: { label: 'Grains de glace', icon: 'rain' },
  80: { label: 'Averses faibles', icon: 'rain' },
  81: { label: 'Averses modérées', icon: 'rain' },
  82: { label: 'Forte averse', icon: 'rain' },
  85: { label: 'Averses de grésil', icon: 'rain' },
  86: { label: 'Fortes averses de grésil', icon: 'rain' },
  95: { label: 'Orage', icon: 'storm' },
  96: { label: 'Orage avec grêle', icon: 'storm' },
  99: { label: 'Orage violent', icon: 'storm' },
};

const FALLBACK_WEATHER_INFO: { label: string; icon: WeatherIconKind } = {
  label: 'Temps variable',
  icon: 'partly-cloudy',
};

/**
 * Associe un code météo WMO à son libellé en français simple et son type d'icône.
 */
export function resolveWeatherCodeInfo(code: number): WeatherCodeInfo {
  const normalized = Number.isFinite(code) ? Math.trunc(code) : -1;
  const entry = WEATHER_CODE_TABLE[normalized] ?? FALLBACK_WEATHER_INFO;
  return {
    code: normalized,
    label: entry.label,
    icon: entry.icon,
  };
}

/**
 * Convertit un symbol_code MET Norway (Locationforecast 2.0) vers notre table de codes,
 * libellé en français et indicateur jour/nuit.
 */
export function resolveMetNoSymbolCode(
  symbolCode: string,
  fallbackIsDay: boolean = true,
): WeatherCodeInfo & { isDay: boolean } {
  const raw = typeof symbolCode === 'string' ? symbolCode.trim().toLowerCase() : '';
  const isDay = raw.endsWith('_day')
    ? true
    : raw.endsWith('_night') || raw.endsWith('_polartwilight')
      ? false
      : fallbackIsDay;

  const base = raw.replace(/_(day|night|polartwilight)$/, '');
  let mappedCode = 2;

  if (base === 'clearsky') {
    mappedCode = 0;
  } else if (base === 'fair') {
    mappedCode = 1;
  } else if (base === 'partlycloudy') {
    mappedCode = 2;
  } else if (base === 'cloudy') {
    mappedCode = 3;
  } else if (base === 'fog') {
    mappedCode = 45;
  } else if (base.includes('thunder')) {
    mappedCode = base.includes('heavy') ? 99 : 95;
  } else if (base.includes('heavyrain')) {
    mappedCode = base.includes('showers') ? 82 : 65;
  } else if (base.includes('lightrain')) {
    mappedCode = base.includes('showers') ? 80 : 61;
  } else if (base.includes('rain')) {
    mappedCode = base.includes('showers') ? 81 : 63;
  } else if (base.includes('sleet') || base.includes('snow')) {
    mappedCode = 73;
  }

  return {
    ...resolveWeatherCodeInfo(mappedCode),
    isDay,
  };
}

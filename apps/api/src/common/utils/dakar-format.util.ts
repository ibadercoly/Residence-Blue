const DAKAR_TIMEZONE = 'Africa/Dakar';

/**
 * Retourne l'année civile (ex. 2026) dans le fuseau Africa/Dakar (UTC+0).
 */
export function getDakarYear(date: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DAKAR_TIMEZONE,
    year: 'numeric',
  }).formatToParts(date);
  const yearPart = parts.find((p) => p.type === 'year')?.value;
  return yearPart ? Number(yearPart) : date.getUTCFullYear();
}

/**
 * Retourne la date ISO (AAAA-MM-JJ) dans le fuseau Africa/Dakar.
 */
export function getDakarDateIso(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DAKAR_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

/**
 * Formate une date en JJ/MM/AAAA dans le fuseau Africa/Dakar.
 */
export function formatDakarDateFr(input: Date | string): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return String(input);
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: DAKAR_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

/**
 * Formate une date et heure en JJ/MM/AAAA HH:mm dans le fuseau Africa/Dakar.
 */
export function formatDakarDateTimeFr(input: Date | string): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return String(input);
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: DAKAR_TIMEZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

/**
 * Formate une heure en HH:mm:ss dans le fuseau Africa/Dakar.
 */
export function formatDakarTimeFr(input: Date | string): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return String(input);
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: DAKAR_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(d);
}

/**
 * Formate un entier FCFA avec séparateur de milliers ASCII compatible Helvetica PDFKit
 * (ex. 1250000 -> "1 250 000 FCFA", -37000 -> "-37 000 FCFA").
 */
export function formatFcfaPdf(amount: number): string {
  const rounded = Math.round(Number(amount) || 0);
  const sign = rounded < 0 ? '-' : '';
  const digits = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${sign}${digits} FCFA`;
}

/**
 * Nettoie une chaîne pour un rendu propre en police standard Helvetica (PDFKit) :
 * remplace les flèches Unicode et espaces insécables étroits non supportés.
 */
export function pdfSafeText(text: string): string {
  return String(text ?? '')
    .replace(/\u2192/g, 'au')
    .replace(/[\u202f\u00a0]/g, ' ')
    .replace(/\u2014/g, '-')
    .replace(/\u2022/g, '-');
}

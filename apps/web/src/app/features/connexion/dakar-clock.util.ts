export interface DakarDateTimeParts {
  weekday: string;
  dateLabel: string;
  timeLabel: string;
  isoDateKey: string;
}

const DAKAR_TIME_ZONE = 'Africa/Dakar';

let dakarPartsFormatter: Intl.DateTimeFormat | null = null;
const MONTH_TO_NUMBER: Readonly<Record<string, string>> = {
  janvier: '01',
  février: '02',
  mars: '03',
  avril: '04',
  mai: '05',
  juin: '06',
  juillet: '07',
  août: '08',
  septembre: '09',
  octobre: '10',
  novembre: '11',
  décembre: '12',
};

function getDakarFormatter(): Intl.DateTimeFormat {
  if (!dakarPartsFormatter) {
    dakarPartsFormatter = new Intl.DateTimeFormat('fr-FR', {
      timeZone: DAKAR_TIME_ZONE,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  }
  return dakarPartsFormatter;
}

/**
 * Formate la date et l'heure courantes pour Thiès (fuseau Africa/Dakar),
 * indépendamment du fuseau horaire configuré sur le poste client.
 */
export function formatDakarDateTime(date: Date = new Date()): DakarDateTimeParts {
  const parts = getDakarFormatter().formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';

  const weekdayRaw = pick('weekday');
  const weekday =
    weekdayRaw.length > 0
      ? weekdayRaw.charAt(0).toUpperCase() + weekdayRaw.slice(1).toLowerCase()
      : '';

  const day = pick('day');
  const month = pick('month');
  const year = pick('year');
  const hourRaw = pick('hour');
  const minute = pick('minute').padStart(2, '0');
  const hour = (hourRaw === '24' ? '00' : hourRaw).padStart(2, '0');

  const monthNum = MONTH_TO_NUMBER[month.toLowerCase()] ?? '01';
  const dayPadded = day.padStart(2, '0');

  return {
    weekday,
    dateLabel: `${day} ${month} ${year}`,
    timeLabel: `${hour}:${minute}`,
    isoDateKey: `${year}-${monthNum}-${dayPadded}`,
  };
}

/**
 * Retourne le nombre de millisecondes restantes jusqu'au prochain changement de minute exact.
 */
export function msUntilNextMinute(nowMs: number = Date.now()): number {
  const remainder = ((nowMs % 60_000) + 60_000) % 60_000;
  const remaining = 60_000 - remainder;
  return remaining > 0 ? remaining : 60_000;
}

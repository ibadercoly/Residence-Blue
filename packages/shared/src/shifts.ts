/**
 * Types et utilitaires partagés pour le planning du personnel (équipes, horaires et remplacements).
 * Tous les calculs calendaires s'appuient sur le fuseau officiel Africa/Dakar (UTC+0, sans changement d'heure).
 */

export type WorkShiftStatus = 'PLANIFIE' | 'EN_COURS' | 'TERMINE' | 'ABSENT' | 'REMPLACE';

export type ShiftReplacementStatus =
  | 'EN_ATTENTE_COLLEGUE'
  | 'EN_ATTENTE_DIRECTION'
  | 'APPROUVE'
  | 'REFUSE';

export const WORK_SHIFT_STATUS_LABELS: Record<WorkShiftStatus, string> = {
  PLANIFIE: 'Planifié',
  EN_COURS: 'En cours',
  TERMINE: 'Terminé',
  ABSENT: 'Absent',
  REMPLACE: 'Remplacé',
};

export const SHIFT_REPLACEMENT_STATUS_LABELS: Record<ShiftReplacementStatus, string> = {
  EN_ATTENTE_COLLEGUE: 'En attente du collègue',
  EN_ATTENTE_DIRECTION: 'En attente de la Direction',
  APPROUVE: 'Approuvé',
  REFUSE: 'Refusé',
};

export const PLANNING_TRADE_LABELS: Record<string, string> = {
  CUISINIER: 'Cuisinier',
  CUISINE: 'Cuisinier',
  HOUSEKEEPING: 'Ménage',
  MAINTENANCE: 'Technique',
  RECEPTION: 'Réception',
  RESTAURANT: 'Restaurant',
  SERVEUR: 'Serveur',
  DIRECTION: 'Direction',
  COMPTABLE: 'Comptable',
};

export interface ShiftTemplateDto {
  id: string;
  role: string;
  nom: string;
  heureDebut: string;
  heureFin: string;
  actif: boolean;
}

export interface ShiftEmployeeSummaryDto {
  id: string;
  fullName: string;
  role: string;
  jobTitle?: string | null;
}

export interface ShiftReplacementRequestDto {
  id: string;
  shiftId: string;
  demandeurId: string;
  remplacantId: string;
  motif: string;
  statut: ShiftReplacementStatus;
  refusMotif?: string | null;
  createdAt: string;
  decidedAt?: string | null;
  demandeur?: ShiftEmployeeSummaryDto;
  remplacant?: ShiftEmployeeSummaryDto;
  shift?: {
    id: string;
    date: string;
    heureDebut: string;
    heureFin: string;
    statut: WorkShiftStatus;
    notes?: string | null;
    employee?: ShiftEmployeeSummaryDto;
  };
}

export interface WorkShiftDto {
  id: string;
  employeeId: string;
  date: string; // YYYY-MM-DD (date de début à Dakar)
  templateId?: string | null;
  teamName?: string | null;
  isReplacement?: boolean;
  replacedShiftId?: string | null;
  heureDebut: string; // HH:MM
  heureFin: string; // HH:MM
  statut: WorkShiftStatus;
  notes?: string | null;
  createdAt: string;
  employee?: ShiftEmployeeSummaryDto;
  template?: ShiftTemplateDto | null;
  replacementRequests?: ShiftReplacementRequestDto[];
  pendingOffline?: boolean;
}

export interface ShiftNotificationDto {
  id: string;
  type: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  title: string;
  detail: string;
  link: string;
  createdAt: string;
  readAt: string | null;
}

const HH_MM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/** Vérifie qu'une heure suit strictement le format HH:MM (00:00 à 23:59). */
export function isValidHhMm(value: string): boolean {
  return HH_MM_REGEX.test(String(value || '').trim());
}

/** Convertit "HH:MM" en minutes depuis minuit [0..1439]. */
export function parseTimeToMinutes(hhMm: string): number {
  const match = HH_MM_REGEX.exec(String(hhMm || '').trim());
  if (!match) {
    throw new Error(`Format horaire invalide: "${hhMm}". Format attendu HH:MM.`);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Retourne la date YYYY-MM-DD dans le fuseau Africa/Dakar (UTC+0). */
export function getDakarDateKey(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Dakar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/** Retourne l'heure courante en minutes depuis 00:00 dans Africa/Dakar. */
export function getDakarTimeMinutes(date: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Dakar',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return hour * 60 + minute;
}

/** Ajoute un nombre de jours (positif ou négatif) à une date YYYY-MM-DD (UTC/Dakar). */
export function addDaysToDateKey(dateKey: string, days: number): string {
  if (!DATE_KEY_REGEX.test(dateKey)) {
    throw new Error(`Format de date invalide: "${dateKey}". Format attendu YYYY-MM-DD.`);
  }
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Retourne le lundi YYYY-MM-DD de la semaine contenant dateKey. */
export function getWeekStartMondayKey(dateKey: string): string {
  if (!DATE_KEY_REGEX.test(dateKey)) {
    throw new Error(`Format de date invalide: "${dateKey}".`);
  }
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0=dimanche .. 6=samedi
  const diffToMonday = day === 0 ? -6 : 1 - day;
  return addDaysToDateKey(dateKey, diffToMonday);
}

/**
 * Durée d'un service en minutes.
 * Si heureFin <= heureDebut (ex: 23:00 -> 07:00), le service se termine le lendemain.
 */
export function computeShiftDurationMinutes(heureDebut: string, heureFin: string): number {
  if (!isValidHhMm(heureDebut) || !isValidHhMm(heureFin)) {
    throw new Error(
      `Horaire invalide: "${heureDebut}" - "${heureFin}". Format attendu HH:MM.`,
    );
  }
  const startMin = parseTimeToMinutes(heureDebut);
  let endMin = parseTimeToMinutes(heureFin);
  if (endMin <= startMin) {
    endMin += 24 * 60;
  }
  return endMin - startMin;
}

/** Formate une durée en minutes au format lisible français : "8 h", "7 h 30", "0 h". */
export function formatDurationHoursMinutes(minutes: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(minutes) ? minutes : 0));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return mins === 0 ? `${hours} h` : `${hours} h ${String(mins).padStart(2, '0')}`;
}

/**
 * Calcule les bornes absolues [startMs, endMs] d'un service dans Africa/Dakar (UTC+0).
 * Si heureFin <= heureDebut (ex: 23:00 -> 07:00), le service se termine le lendemain.
 */
export function computeShiftWindowMs(
  dateKey: string,
  heureDebut: string,
  heureFin: string,
): { startMs: number; endMs: number } {
  if (!DATE_KEY_REGEX.test(dateKey)) {
    throw new Error(`Format de date invalide: "${dateKey}".`);
  }
  const startMin = parseTimeToMinutes(heureDebut);
  const durationMinutes = computeShiftDurationMinutes(heureDebut, heureFin);
  const [y, m, d] = dateKey.split('-').map(Number);
  const midnightMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0);
  return {
    startMs: midnightMs + startMin * 60_000,
    endMs: midnightMs + startMin * 60_000 + durationMinutes * 60_000,
  };
}

/** Indique si deux services (même avec chevauchement après minuit) ont un recouvrement horaire réel. */
export function doShiftWindowsOverlap(
  a: { date: string; heureDebut: string; heureFin: string },
  b: { date: string; heureDebut: string; heureFin: string },
): boolean {
  const winA = computeShiftWindowMs(a.date, a.heureDebut, a.heureFin);
  const winB = computeShiftWindowMs(b.date, b.heureDebut, b.heureFin);
  return winA.startMs < winB.endMs && winB.startMs < winA.endMs;
}

/** Indique s'il est 20h00 ou plus à Dakar (fenêtre du rappel veille au soir). */
export function isShiftReminderWindowDakar(date: Date = new Date()): boolean {
  return getDakarTimeMinutes(date) >= 20 * 60;
}

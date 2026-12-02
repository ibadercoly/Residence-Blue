/**
 * Équipe du jour & ciblage par personne de service (Cuisine, Ménage, Technique).
 *
 * Le Planning de l'équipe (services planifiés WorkShift) est l'UNIQUE source de
 * vérité pour déterminer qui travaille, quel jour et à quelle heure en heure
 * officielle Africa/Dakar (UTC+0, sans changement d'heure).
 */

import {
  WorkShiftStatus,
  computeShiftWindowMs,
  getDakarDateKey,
  getDakarTimeMinutes,
  parseTimeToMinutes,
} from './shifts';

export type StaffTrade = 'CUISINE' | 'MENAGE' | 'TECHNIQUE';

export type StaffDayStatus =
  | 'EN_SERVICE'
  | 'REMPLACANT'
  | 'REPOS'
  | 'ABSENT'
  | 'JOURNEE_TERMINEE';

export type ShiftPresenceStatus =
  | 'EN_SERVICE'
  | 'ARRIVE_BIENTOT'
  | 'TERMINE'
  | 'ABSENT'
  | 'REMPLACANT';

export const STAFF_TRADE_ORDER: ReadonlyArray<StaffTrade> = ['CUISINE', 'MENAGE', 'TECHNIQUE'];

export const STAFF_TRADE_LABELS: Record<StaffTrade, string> = {
  CUISINE: 'Cuisine',
  MENAGE: 'Ménage',
  TECHNIQUE: 'Technique',
};

export const SHIFT_EARLY_ARRIVAL_MINUTES = 15;

export const NOT_PLANNED_TODAY_MESSAGE =
  "Vous n'êtes pas prévu maintenant. Si vous remplacez quelqu'un, demandez à la réception.";

export const SERVICE_FINISHED_MESSAGE =
  "Vous avez fini votre service. Vous n'êtes pas prévu maintenant. Si vous remplacez quelqu'un, demandez à la réception.";

export interface DailyStaffShiftRowDto {
  shiftId: string;
  employeeId: string;
  employeeName: string;
  trade: StaffTrade;
  date: string;
  teamLabel: string;
  heureDebut: string;
  heureFin: string;
  shiftStatut: WorkShiftStatus;
  presenceStatus: ShiftPresenceStatus;
  statusLabel: string;
  inService: boolean;
  isReplacement: boolean;
  replacedShiftId?: string | null;
  replacedEmployeeName?: string | null;
  notes?: string | null;
}

export interface DailyStaffReplacementCandidateDto {
  id: string;
  fullName: string;
  email: string;
  inServiceNow: boolean;
  otherShiftsSummary: string | null;
  hasEveningOrSameDayShift: boolean;
}

export interface DailyStaffAlertDto {
  trade: StaffTrade;
  kind: 'UNCOVERED_UPCOMING' | 'NO_STAFF_IN_SERVICE';
  message: string;
  heureDebut?: string;
}

/** @deprecated Transitoire avant refonte carte Accueil (commit 3). */
export const WORKDAY_LABELS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 1, label: 'Lundi' },
  { value: 2, label: 'Mardi' },
  { value: 3, label: 'Mercredi' },
  { value: 4, label: 'Jeudi' },
  { value: 5, label: 'Vendredi' },
  { value: 6, label: 'Samedi' },
  { value: 7, label: 'Dimanche' },
];

/** @deprecated Transitoire avant refonte carte Accueil (commit 3). */
export interface DailyStaffMemberDto {
  id: string;
  fullName: string;
  email: string;
  jobTitle: string | null;
  trade: StaffTrade;
  workDays: number[];
  status: StaffDayStatus;
  statusLabel: string;
  inService: boolean;
  exception: null;
}

export interface DailyStaffGroupDto {
  trade: StaffTrade;
  label: string;
  inServiceCount: number;
  shifts: DailyStaffShiftRowDto[];
  candidates: DailyStaffReplacementCandidateDto[];
  members: DailyStaffMemberDto[];
}

export interface HousekeepingRoomToAssignDto {
  id: string;
  number: string;
  floor: number;
  assignedHousekeeperId: string | null;
  assignedHousekeeperName: string | null;
}

export interface DailyStaffOverviewDto {
  dayMode: 'today' | 'tomorrow';
  serviceDate: string;
  todayDate: string;
  tomorrowDate: string;
  weekday: number;
  currentTimeDakar: string;
  groups: DailyStaffGroupDto[];
  alerts: DailyStaffAlertDto[];
  cleaningRooms: HousekeepingRoomToAssignDto[];
}

export interface MyStaffDayStatusDto {
  serviceDate: string;
  weekday: number;
  trade: StaffTrade | null;
  status: StaffDayStatus;
  inService: boolean;
  inServiceForNew: boolean;
  finishingAssignedTasks: boolean;
  hasCancelableShiftToday: boolean;
  currentShift?: {
    id: string;
    teamLabel: string;
    heureDebut: string;
    heureFin: string;
    date: string;
  } | null;
  nextShiftToday?: {
    id: string;
    teamLabel: string;
    heureDebut: string;
    heureFin: string;
  } | null;
  message: string | null;
  activeTaskCount?: number;
}

export interface ShiftEvalInput {
  id: string;
  employeeId?: string;
  date: string;
  heureDebut: string;
  heureFin: string;
  statut: WorkShiftStatus | string;
  teamName?: string | null;
  isReplacement?: boolean | null;
  template?: { nom?: string | null } | null;
  notes?: string | null;
}

/** Date calendaire courante à Dakar (YYYY-MM-DD). */
export function getDakarServiceDateKey(now: Date = new Date()): string {
  return getDakarDateKey(now);
}

/** Numéro de jour ISO (1 = lundi … 7 = dimanche) d'une date AAAA-MM-JJ. */
export function getIsoWeekdayFromServiceDateKey(serviceDate: string): number {
  const day = new Date(`${serviceDate}T00:00:00.000Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

/** Libellé lisible d'une équipe ("Matin", "Soir", "Nuit") pour un service. */
export function deriveShiftTeamLabel(shift: {
  teamName?: string | null;
  template?: { nom?: string | null } | null;
  heureDebut: string;
  heureFin: string;
}): string {
  const explicit = String(shift.teamName || shift.template?.nom || '').trim();
  if (explicit) return explicit;
  const startMin = parseTimeToMinutes(shift.heureDebut);
  const endMin = parseTimeToMinutes(shift.heureFin);
  if (endMin <= startMin || startMin >= 21 * 60) {
    return 'Nuit';
  }
  if (startMin < 12 * 60) {
    return 'Matin';
  }
  return 'Soir';
}

export function shiftPresenceLabel(
  presence: ShiftPresenceStatus,
  heureDebut: string,
  genderHint: 'f' | 'm' = 'f',
): string {
  switch (presence) {
    case 'EN_SERVICE':
      return 'En service';
    case 'REMPLACANT':
      return genderHint === 'm' ? 'Remplaçant' : 'Remplaçante';
    case 'ARRIVE_BIENTOT':
      return `Arrive à ${heureDebut}`;
    case 'TERMINE':
      return 'Terminé';
    case 'ABSENT':
      return 'Absent';
  }
}

/** Évalue le statut temps réel d'un service planifié par rapport à l'heure de Dakar. */
export function evaluateShiftPresence(
  shift: ShiftEvalInput,
  now: Date = new Date(),
): {
  presenceStatus: ShiftPresenceStatus;
  statusLabel: string;
  inServiceNow: boolean;
  startMs: number;
  endMs: number;
  teamLabel: string;
} {
  const { startMs, endMs } = computeShiftWindowMs(shift.date, shift.heureDebut, shift.heureFin);
  const earlyStartMs = startMs - SHIFT_EARLY_ARRIVAL_MINUTES * 60_000;
  const nowMs = now.getTime();
  const teamLabel = deriveShiftTeamLabel(shift);
  const statut = String(shift.statut).toUpperCase();

  let presenceStatus: ShiftPresenceStatus;
  let inServiceNow = false;

  if (statut === 'ABSENT' || statut === 'REMPLACE') {
    presenceStatus = 'ABSENT';
  } else if (statut === 'TERMINE' || nowMs >= endMs) {
    presenceStatus = 'TERMINE';
  } else if (nowMs >= earlyStartMs && nowMs < endMs) {
    presenceStatus = shift.isReplacement ? 'REMPLACANT' : 'EN_SERVICE';
    inServiceNow = true;
  } else {
    presenceStatus = 'ARRIVE_BIENTOT';
  }

  return {
    presenceStatus,
    statusLabel: shiftPresenceLabel(presenceStatus, shift.heureDebut),
    inServiceNow,
    startMs,
    endMs,
    teamLabel,
  };
}

/** Calcule l'état complet d'un employé à partir de ses services planifiés (hier/aujourd'hui) et tâches en cours. */
export function computeUserStaffDayStateFromShifts(params: {
  shifts: ShiftEvalInput[];
  now: Date;
  activeTaskCount?: number;
}): Omit<MyStaffDayStatusDto, 'trade'> {
  const { shifts, now } = params;
  const activeTaskCount = Math.max(0, Number(params.activeTaskCount ?? 0));
  const serviceDate = getDakarDateKey(now);
  const weekday = getIsoWeekdayFromServiceDateKey(serviceDate);
  const nowMs = now.getTime();
  const [y, m, d] = serviceDate.split('-').map(Number);
  const todayMidnightMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0);

  const evaluated = shifts
    .map((s) => ({
      raw: s,
      ...evaluateShiftPresence(s, now),
    }))
    .filter((entry) => {
      // Ignorer un service de la veille qui s'est terminé avant minuit (aujourd'hui)
      if (entry.raw.date !== serviceDate && entry.endMs <= todayMidnightMs) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.startMs - b.startMs);

  const activeShifts = evaluated.filter((e) => e.inServiceNow);
  const cancelableShifts = evaluated.filter(
    (e) =>
      (e.raw.statut === 'PLANIFIE' || e.raw.statut === 'EN_COURS') &&
      e.endMs > nowMs &&
      (e.raw.date === serviceDate || e.inServiceNow),
  );
  const upcomingToday = evaluated.filter(
    (e) =>
      (e.raw.statut === 'PLANIFIE' || e.raw.statut === 'EN_COURS') &&
      e.startMs - SHIFT_EARLY_ARRIVAL_MINUTES * 60_000 > nowMs &&
      e.raw.date === serviceDate,
  );
  const nextShift = upcomingToday[0]
    ? {
        id: upcomingToday[0].raw.id,
        teamLabel: upcomingToday[0].teamLabel,
        heureDebut: upcomingToday[0].raw.heureDebut,
        heureFin: upcomingToday[0].raw.heureFin,
      }
    : null;

  if (activeShifts.length > 0) {
    const primary = activeShifts[0];
    const hasReplacement = activeShifts.some((s) => s.presenceStatus === 'REMPLACANT');
    return {
      serviceDate,
      weekday,
      status: hasReplacement ? 'REMPLACANT' : 'EN_SERVICE',
      inService: true,
      inServiceForNew: true,
      finishingAssignedTasks: false,
      hasCancelableShiftToday: cancelableShifts.length > 0,
      currentShift: {
        id: primary.raw.id,
        teamLabel: primary.teamLabel,
        heureDebut: primary.raw.heureDebut,
        heureFin: primary.raw.heureFin,
        date: primary.raw.date,
      },
      nextShiftToday: nextShift,
      message: null,
      activeTaskCount,
    };
  }

  // Fin de service sans coupure brutale : l'heure de fin vient de passer mais des tâches commencées restent actives
  const recentlyEndedEligible = evaluated.filter(
    (e) =>
      (e.raw.statut === 'PLANIFIE' || e.raw.statut === 'EN_COURS') &&
      e.endMs <= nowMs &&
      e.endMs > todayMidnightMs,
  );

  if (recentlyEndedEligible.length > 0 && activeTaskCount > 0) {
    const last = recentlyEndedEligible[recentlyEndedEligible.length - 1];
    return {
      serviceDate,
      weekday,
      status: 'EN_SERVICE',
      inService: true,
      inServiceForNew: false,
      finishingAssignedTasks: true,
      hasCancelableShiftToday: cancelableShifts.length > 0,
      currentShift: {
        id: last.raw.id,
        teamLabel: last.teamLabel,
        heureDebut: last.raw.heureDebut,
        heureFin: last.raw.heureFin,
        date: last.raw.date,
      },
      nextShiftToday: nextShift,
      message: null,
      activeTaskCount,
    };
  }

  const finishedToday = evaluated.some(
    (e) =>
      (e.raw.statut === 'TERMINE' ||
        ((e.raw.statut === 'PLANIFIE' || e.raw.statut === 'EN_COURS') && e.endMs <= nowMs)) &&
      e.endMs > todayMidnightMs,
  );
  if (finishedToday && !nextShift) {
    return {
      serviceDate,
      weekday,
      status: 'JOURNEE_TERMINEE',
      inService: false,
      inServiceForNew: false,
      finishingAssignedTasks: false,
      hasCancelableShiftToday: false,
      currentShift: null,
      nextShiftToday: null,
      message: SERVICE_FINISHED_MESSAGE,
      activeTaskCount: 0,
    };
  }

  const absentToday = evaluated.some(
    (e) => String(e.raw.statut).toUpperCase() === 'ABSENT' && e.raw.date === serviceDate,
  );
  if (absentToday && !nextShift) {
    return {
      serviceDate,
      weekday,
      status: 'ABSENT',
      inService: false,
      inServiceForNew: false,
      finishingAssignedTasks: false,
      hasCancelableShiftToday: false,
      currentShift: null,
      nextShiftToday: null,
      message: NOT_PLANNED_TODAY_MESSAGE,
      activeTaskCount: 0,
    };
  }

  return {
    serviceDate,
    weekday,
    status: 'REPOS',
    inService: false,
    inServiceForNew: false,
    finishingAssignedTasks: false,
    hasCancelableShiftToday: cancelableShifts.length > 0,
    currentShift: null,
    nextShiftToday: nextShift,
    message: NOT_PLANNED_TODAY_MESSAGE,
    activeTaskCount: 0,
  };
}

export function formatDakarTimeHhMm(now: Date = new Date()): string {
  const mins = getDakarTimeMinutes(now);
  const hh = String(Math.floor(mins / 60) % 24).padStart(2, '0');
  const mm = String(mins % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function isInServiceStatus(status: StaffDayStatus): boolean {
  return status === 'EN_SERVICE' || status === 'REMPLACANT';
}

export function staffStatusLabel(status: StaffDayStatus): string {
  switch (status) {
    case 'EN_SERVICE':
      return 'En service';
    case 'REMPLACANT':
      return 'Remplaçant';
    case 'ABSENT':
      return 'Absent';
    case 'JOURNEE_TERMINEE':
      return 'Terminé';
    default:
      return 'Repos';
  }
}

export function isStaffTrade(value: unknown): value is StaffTrade {
  return value === 'CUISINE' || value === 'TECHNIQUE' || value === 'MENAGE';
}

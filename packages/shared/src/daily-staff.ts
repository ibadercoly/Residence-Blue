/**
 * Équipe du jour : jours de travail, exceptions du jour et ciblage des
 * informations par personne de service (Cuisine, Technique, Ménage).
 *
 * La journée de service va de 04:00 à 04:00, heure de Dakar (GMT, sans heure
 * d'été). Aucun état n'est envoyé par le navigateur : le serveur recalcule tout
 * à partir de la base et de la date de Dakar.
 */

export type StaffTrade = 'CUISINE' | 'TECHNIQUE' | 'MENAGE';

export type StaffDayStatus =
  | 'EN_SERVICE'
  | 'REMPLACANT'
  | 'REPOS'
  | 'ABSENT'
  | 'JOURNEE_TERMINEE';

export type StaffExceptionType = 'ABSENT' | 'REMPLACEMENT' | 'FIN_DE_JOURNEE';

/** Jours de travail : 1 = lundi … 7 = dimanche (norme ISO-8601). */
export type WorkDayNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const WORKDAY_LABELS: ReadonlyArray<{ value: WorkDayNumber; label: string }> = [
  { value: 1, label: 'Lundi' },
  { value: 2, label: 'Mardi' },
  { value: 3, label: 'Mercredi' },
  { value: 4, label: 'Jeudi' },
  { value: 5, label: 'Vendredi' },
  { value: 6, label: 'Samedi' },
  { value: 7, label: 'Dimanche' },
];

export const STAFF_TRADE_LABELS: Record<StaffTrade, string> = {
  CUISINE: 'Cuisine',
  TECHNIQUE: 'Technique',
  MENAGE: 'Ménage',
};

export const NOT_PLANNED_TODAY_MESSAGE =
  "Vous n'êtes pas prévu aujourd'hui. Si vous remplacez quelqu'un, demandez à la réception.";

export interface StaffDayExceptionDto {
  type: StaffExceptionType;
  createdById: string | null;
  createdByName: string | null;
  createdAt: string;
}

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
  exception: StaffDayExceptionDto | null;
}

export interface DailyStaffGroupDto {
  trade: StaffTrade;
  label: string;
  inServiceCount: number;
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
  serviceDate: string;
  weekday: number;
  groups: DailyStaffGroupDto[];
  cleaningRooms: HousekeepingRoomToAssignDto[];
}

export interface MyStaffDayStatusDto {
  serviceDate: string;
  weekday: number;
  trade: StaffTrade | null;
  status: StaffDayStatus;
  inService: boolean;
  message: string | null;
  activeTaskCount?: number;
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** Date de service (04:00 → 04:00, Dakar) au format AAAA-MM-JJ. */
export function getDakarServiceDateKey(now: Date = new Date()): string {
  const start = new Date(now.getTime());
  if (start.getUTCHours() < 4) {
    start.setTime(start.getTime() - ONE_DAY_MS);
  }
  return start.toISOString().slice(0, 10);
}

/** Numéro de jour ISO (1 = lundi … 7 = dimanche) d'une date de service. */
export function getIsoWeekdayFromServiceDateKey(serviceDate: string): number {
  const day = new Date(`${serviceDate}T00:00:00.000Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

export function isWorkDaySelected(workDays: number[] | null | undefined, weekday: number): boolean {
  return Array.isArray(workDays) && workDays.includes(weekday);
}

export function computeStaffDayStatus(params: {
  workDays: number[] | null | undefined;
  weekday: number;
  exceptions: Array<{ type: StaffExceptionType }>;
}): StaffDayStatus {
  const types = new Set((params.exceptions || []).map((e) => e.type));
  if (types.has('ABSENT')) return 'ABSENT';
  if (types.has('FIN_DE_JOURNEE')) return 'JOURNEE_TERMINEE';
  if (isWorkDaySelected(params.workDays, params.weekday)) return 'EN_SERVICE';
  if (types.has('REMPLACEMENT')) return 'REMPLACANT';
  return 'REPOS';
}

export function isInServiceStatus(status: StaffDayStatus): boolean {
  return status === 'EN_SERVICE' || status === 'REMPLACANT';
}

export function staffStatusLabel(status: StaffDayStatus): string {
  switch (status) {
    case 'EN_SERVICE':
      return 'En service';
    case 'REMPLACANT':
      return "Remplaçant aujourd'hui";
    case 'ABSENT':
      return "Absent aujourd'hui";
    case 'JOURNEE_TERMINEE':
      return 'Journée terminée';
    default:
      return 'Repos';
  }
}

export function isStaffTrade(value: unknown): value is StaffTrade {
  return value === 'CUISINE' || value === 'TECHNIQUE' || value === 'MENAGE';
}

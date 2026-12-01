import { Role } from '@prisma/client';
import {
  StaffDayStatus,
  StaffExceptionType,
  StaffTrade,
  computeStaffDayStatus,
  getDakarServiceDateKey,
  getIsoWeekdayFromServiceDateKey,
  isHousekeepingAccount,
  isInServiceStatus,
  isKitchenAccount,
  normalizeLegacyRole,
} from '@residence-blue/shared';

export { getDakarServiceDateKey } from '@residence-blue/shared';

export const STAFF_ROLES: Role[] = [
  Role.CUISINIER,
  Role.CUISINE,
  Role.HOUSEKEEPING,
  Role.MAINTENANCE,
];

/** Métier de service d'un compte, ou null si le compte n'est pas un métier ciblé. */
export function resolveStaffTrade(user: any): StaffTrade | null {
  if (!user) return null;
  if (isKitchenAccount(user)) return 'CUISINE';
  if (isHousekeepingAccount(user)) return 'MENAGE';
  const normalized = normalizeLegacyRole(user.role || '');
  if (normalized === Role.MAINTENANCE) return 'TECHNIQUE';
  return null;
}

export interface StaffDayState {
  serviceDate: string;
  weekday: number;
  trade: StaffTrade | null;
  status: StaffDayStatus;
  inService: boolean;
  exception: {
    type: StaffExceptionType;
    createdById: string | null;
    createdByName: string | null;
    createdAt: string;
  } | null;
}

const EXCEPTION_PRIORITY: StaffExceptionType[] = ['ABSENT', 'FIN_DE_JOURNEE', 'REMPLACEMENT'];

function pickException(rows: any[]): StaffDayState['exception'] {
  if (!rows || rows.length === 0) return null;
  const sorted = [...rows].sort(
    (a, b) =>
      EXCEPTION_PRIORITY.indexOf(a.type as StaffExceptionType) -
      EXCEPTION_PRIORITY.indexOf(b.type as StaffExceptionType),
  );
  const row = sorted[0];
  return {
    type: row.type as StaffExceptionType,
    createdById: row.createdById ?? null,
    createdByName: row.createdByName ?? null,
    createdAt:
      row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
  };
}

/** Calcule l'état de service d'un utilisateur déjà chargé avec ses exceptions du jour. */
export function computeStateFromUser(user: any, now: Date = new Date()): StaffDayState {
  const serviceDate = getDakarServiceDateKey(now);
  const weekday = getIsoWeekdayFromServiceDateKey(serviceDate);
  const trade = resolveStaffTrade(user);
  if (!trade) {
    return {
      serviceDate,
      weekday,
      trade: null,
      status: 'EN_SERVICE',
      inService: true,
      exception: null,
    };
  }
  const rows: any[] = Array.isArray(user.staffDayExceptions) ? user.staffDayExceptions : [];
  const status = computeStaffDayStatus({
    workDays: user.workDays || [],
    weekday,
    exceptions: rows.map((r) => ({ type: r.type as StaffExceptionType })),
  });
  return {
    serviceDate,
    weekday,
    trade,
    status,
    inService: isInServiceStatus(status),
    exception: pickException(rows),
  };
}

/** Charge l'utilisateur et ses exceptions du jour puis calcule son état de service. */
export async function loadStaffDayState(
  prisma: any,
  userId: string,
  now: Date = new Date(),
): Promise<StaffDayState | null> {
  if (!userId) return null;
  const serviceDate = getDakarServiceDateKey(now);
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null, isActive: true },
    select: {
      id: true,
      role: true,
      workDays: true,
      starterProfile: true,
      staffDayExceptions: { where: { serviceDate } },
    },
  });
  if (!user) return null;
  return computeStateFromUser(user, now);
}

/** Annotation de service pour une liste d'utilisateurs (équipe du jour). */
export function annotateUser(user: any, now: Date = new Date()) {
  const state = computeStateFromUser(user, now);
  return { user, state };
}

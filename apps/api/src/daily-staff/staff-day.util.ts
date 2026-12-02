import { Role } from '@prisma/client';
import {
  MyStaffDayStatusDto,
  StaffDayStatus,
  StaffTrade,
  addDaysToDateKey,
  computeUserStaffDayStateFromShifts,
  getDakarServiceDateKey,
  getIsoWeekdayFromServiceDateKey,
  isHousekeepingAccount,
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

let testClockFixedMs: number | null = null;

/**
 * Horloge de service côté serveur : en production/développement, retourne toujours l'heure système réelle.
 * En environnement de test uniquement (NODE_ENV=test), une horloge fixe peut être injectée pour E2E.
 */
export function getStaffClockNow(): Date {
  if (process.env.NODE_ENV === 'test' && testClockFixedMs !== null) {
    return new Date(testClockFixedMs);
  }
  return new Date();
}

/** Définit une horloge de test (strictement sans effet hors NODE_ENV=test). */
export function setTestStaffClockNow(isoOrNull: string | null): string | null {
  if (process.env.NODE_ENV !== 'test') {
    return null;
  }
  if (!isoOrNull) {
    testClockFixedMs = null;
    return null;
  }
  const parsed = Date.parse(isoOrNull);
  if (Number.isNaN(parsed)) {
    throw new Error('Horodatage de test invalide.');
  }
  testClockFixedMs = parsed;
  return new Date(parsed).toISOString();
}

/** Métier de service d'un compte, ou null si le compte n'est pas un métier ciblé. */
export function resolveStaffTrade(user: any): StaffTrade | null {
  if (!user) return null;
  if (isKitchenAccount(user)) return 'CUISINE';
  if (isHousekeepingAccount(user)) return 'MENAGE';
  const normalized = normalizeLegacyRole(user.role || '');
  if (normalized === Role.MAINTENANCE) return 'TECHNIQUE';
  return null;
}

export interface StaffDayState extends MyStaffDayStatusDto {
  trade: StaffTrade | null;
}

export function formatDbDateKey(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return String(value).slice(0, 10);
}

export function toDateOnlyUtc(dateKey: string): Date {
  return new Date(`${dateKey}T00:00:00.000Z`);
}

/** Compte les tâches déjà commencées / confiées à l'employé pour son métier. */
export async function countActiveStaffTasks(
  prisma: any,
  userId: string,
  trade: StaffTrade,
  now: Date = getStaffClockNow(),
): Promise<number> {
  if (trade === 'CUISINE') {
    const windowStart = new Date(Math.min(now.getTime(), Date.now()) - 18 * 60 * 60 * 1000);
    return prisma.restaurantOrder.count({
      where: {
        createdAt: { gte: windowStart },
        OR: [{ targetUserId: userId }, { priseEnChargeById: userId }],
        status: {
          in: [
            'PENDING',
            'SENT_TO_KITCHEN',
            'CONFIRMED',
            'CONFIRMEE',
            'IN_PREPARATION',
            'EN_PREPARATION',
          ],
        },
      },
    });
  }
  if (trade === 'TECHNIQUE') {
    return prisma.roomInterventionRequest.count({
      where: { targetUserId: userId, status: 'APPROVED' },
    });
  }
  return prisma.room.count({
    where: { assignedHousekeeperId: userId, status: 'CLEANING' as any },
  });
}

/**
 * Calcule l'état complet d'un employé uniquement depuis ses services planifiés
 * (`WorkShift`) et l'heure officielle de Dakar.
 */
export async function loadStaffDayState(
  prisma: any,
  userId: string,
  now: Date = getStaffClockNow(),
): Promise<StaffDayState | null> {
  if (!userId) return null;
  const serviceDate = getDakarServiceDateKey(now);
  const yesterdayDate = addDaysToDateKey(serviceDate, -1);
  const weekday = getIsoWeekdayFromServiceDateKey(serviceDate);

  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null, isActive: true },
    select: {
      id: true,
      role: true,
      starterProfile: true,
    },
  });
  if (!user) return null;

  const trade = resolveStaffTrade(user);
  if (!trade) {
    return {
      serviceDate,
      weekday,
      trade: null,
      status: 'EN_SERVICE' as StaffDayStatus,
      inService: true,
      inServiceForNew: true,
      finishingAssignedTasks: false,
      hasCancelableShiftToday: false,
      currentShift: null,
      nextShiftToday: null,
      message: null,
      activeTaskCount: 0,
    };
  }

  const [rawShifts, activeTaskCount] = await Promise.all([
    prisma.workShift.findMany({
      where: {
        employeeId: userId,
        date: {
          gte: toDateOnlyUtc(yesterdayDate),
          lte: toDateOnlyUtc(serviceDate),
        },
      },
      include: {
        template: { select: { nom: true } },
      },
      orderBy: [{ date: 'asc' }, { heureDebut: 'asc' }],
    }),
    countActiveStaffTasks(prisma, userId, trade, now),
  ]);

  const shifts = rawShifts.map((s: any) => ({
    id: s.id,
    employeeId: s.employeeId,
    date: formatDbDateKey(s.date),
    heureDebut: s.heureDebut,
    heureFin: s.heureFin,
    statut: s.statut,
    teamName: s.teamName ?? null,
    isReplacement: Boolean(s.isReplacement),
    template: s.template ?? null,
    notes: s.notes ?? null,
  }));

  const computed = computeUserStaffDayStateFromShifts({
    shifts,
    now,
    activeTaskCount,
  });

  return {
    ...computed,
    trade,
  };
}

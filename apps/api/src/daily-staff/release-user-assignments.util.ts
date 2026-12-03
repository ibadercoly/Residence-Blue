import { ShiftReplacementStatus, WorkShiftStatus } from '@prisma/client';
import { getDakarDateKey } from '@residence-blue/shared';
import { toDateOnlyUtc } from './staff-day.util';

export const ACTIVE_STAFF_ORDER_STATUSES = [
  'PENDING',
  'SENT_TO_KITCHEN',
  'CONFIRMED',
  'CONFIRMEE',
  'IN_PREPARATION',
  'EN_PREPARATION',
];

export interface ReleasedStaffAssignments {
  releasedOrderIds: string[];
  releasedInterventionIds: string[];
  releasedRoomIds: string[];
}

/**
 * Libère immédiatement toutes les tâches en cours (commandes cuisine, pannes approuvées,
 * chambres assignées) d'un employé absent, remplacé, désactivé ou supprimé (BUG-028 & BUG-029).
 */
export async function releaseUserAssignmentsInTx(
  tx: any,
  userId: string,
): Promise<ReleasedStaffAssignments> {
  const orders = await tx.restaurantOrder.findMany({
    where: {
      OR: [{ targetUserId: userId }, { priseEnChargeById: userId }],
      status: { in: ACTIVE_STAFF_ORDER_STATUSES },
    },
    select: { id: true },
  });
  if (orders.length > 0) {
    await tx.restaurantOrder.updateMany({
      where: { id: { in: orders.map((o: any) => o.id) } },
      data: {
        targetUserId: null,
        priseEnChargeById: null,
        priseEnChargeByName: null,
        priseEnChargeAt: null,
        preparingAt: null,
        tempsPreparationMinutes: null,
        heureFinPrevue: null,
        status: 'PENDING',
        statut: 'ENVOYEE',
      },
    });
  }

  const interventions = await tx.roomInterventionRequest.findMany({
    where: { targetUserId: userId, status: 'APPROVED' },
    select: { id: true, roomId: true },
  });
  if (interventions.length > 0) {
    await tx.roomInterventionRequest.updateMany({
      where: { id: { in: interventions.map((i: any) => i.id) } },
      data: { targetUserId: null },
    });
  }

  const rooms = await tx.room.findMany({
    where: { assignedHousekeeperId: userId },
    select: { id: true },
  });
  if (rooms.length > 0) {
    await tx.room.updateMany({
      where: { id: { in: rooms.map((r: any) => r.id) } },
      data: { assignedHousekeeperId: null },
    });
  }

  return {
    releasedOrderIds: orders.map((o: any) => o.id),
    releasedInterventionIds: interventions.map((i: any) => i.id),
    releasedRoomIds: rooms.map((r: any) => r.id),
  };
}

/**
 * Annule (passe en ABSENT) tous les services d'aujourd'hui et futurs d'un employé
 * désactivé ou supprimé, et refuse ses demandes de remplacement en attente (BUG-029).
 */
export async function cancelFutureShiftsForEmployeeInTx(
  tx: any,
  userId: string,
  reason: string,
  referenceDate: Date = new Date(),
): Promise<number> {
  const todayKey = getDakarDateKey(referenceDate);
  const todayUtc = toDateOnlyUtc(todayKey);

  const shiftsToCancel = await tx.workShift.findMany({
    where: {
      employeeId: userId,
      date: { gte: todayUtc },
      statut: { in: [WorkShiftStatus.PLANIFIE, WorkShiftStatus.EN_COURS] },
    },
    select: { id: true },
  });

  if (shiftsToCancel.length > 0) {
    const shiftIds = shiftsToCancel.map((s: any) => s.id);
    await tx.workShift.updateMany({
      where: { id: { in: shiftIds } },
      data: {
        statut: WorkShiftStatus.ABSENT,
        notes: reason,
      },
    });
  }

  await tx.shiftReplacementRequest.updateMany({
    where: {
      OR: [{ demandeurId: userId }, { remplacantId: userId }],
      statut: {
        in: [
          ShiftReplacementStatus.EN_ATTENTE_COLLEGUE,
          ShiftReplacementStatus.EN_ATTENTE_DIRECTION,
        ],
      },
    },
    data: {
      statut: ShiftReplacementStatus.REFUSE,
      refusMotif: reason,
      decidedAt: referenceDate,
    },
  });

  return shiftsToCancel.length;
}

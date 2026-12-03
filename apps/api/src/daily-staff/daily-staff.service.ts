import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Role, WorkShiftStatus } from '@prisma/client';
import {
  DailyStaffAlertDto,
  DailyStaffGroupDto,
  DailyStaffOverviewDto,
  DailyStaffReplacementCandidateDto,
  DailyStaffShiftRowDto,
  NOT_PLANNED_TODAY_MESSAGE,
  STAFF_TRADE_LABELS,
  STAFF_TRADE_ORDER,
  StaffTrade,
  addDaysToDateKey,
  computeShiftWindowMs,
  computeUserStaffDayStateFromShifts,
  deriveShiftTeamLabel,
  evaluateShiftPresence,
  formatDakarTimeHhMm,
  isValidHhMm,
} from '@residence-blue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { appendChainedAuditLog } from '../common/audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SessionRevocationService } from '../auth/session-revocation.service';
import {
  STAFF_ROLES,
  formatDbDateKey,
  getDakarServiceDateKey,
  getStaffClockNow,
  loadStaffDayState,
  resolveStaffTrade,
  toDateOnlyUtc,
} from './staff-day.util';
import { StaffEventsService } from './staff-events.service';
import {
  DashboardReplacementDto,
  StaffTargetUserDto,
  UpdateDayShiftHoursDto,
} from './dto/daily-staff.dto';

export interface ServiceActor {
  id: string;
  fullName?: string | null;
  role?: string | null;
}

const ACTIVE_ORDER_STATUSES = [
  'PENDING',
  'SENT_TO_KITCHEN',
  'CONFIRMED',
  'CONFIRMEE',
  'IN_PREPARATION',
  'EN_PREPARATION',
];

const TRADE_LOCATIVE: Record<StaffTrade, string> = {
  CUISINE: 'en cuisine',
  MENAGE: 'en ménage',
  TECHNIQUE: 'en technique',
};

@Injectable()
export class DailyStaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly staffEvents: StaffEventsService,
    @Optional() private readonly sessionRevocation?: SessionRevocationService,
  ) {}

  async getState(userId: string | undefined, now: Date = getStaffClockNow()) {
    if (!userId) return null;
    return loadStaffDayState(this.prisma, userId, now);
  }

  async getMyStatus(user: any, now: Date = getStaffClockNow()) {
    const trade = resolveStaffTrade(user);
    if (!trade) {
      const serviceDate = getDakarServiceDateKey(now);
      return {
        serviceDate,
        weekday: new Date(`${serviceDate}T00:00:00.000Z`).getUTCDay() || 7,
        trade: null,
        status: 'EN_SERVICE' as const,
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

    const state = await this.getState(user?.id, now);
    if (!state) {
      const serviceDate = getDakarServiceDateKey(now);
      return {
        serviceDate,
        weekday: new Date(`${serviceDate}T00:00:00.000Z`).getUTCDay() || 7,
        trade,
        status: 'REPOS' as const,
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

    return state;
  }

  async assertInService(user: any, now: Date = getStaffClockNow()): Promise<void> {
    const trade = resolveStaffTrade(user);
    if (!trade) return;
    const state = await this.getState(user?.id, now);
    if (!state || !state.inService) {
      throw new ForbiddenException(NOT_PLANNED_TODAY_MESSAGE);
    }
  }

  async getCooksInService(
    now: Date = getStaffClockNow(),
  ): Promise<Array<{ id: string; fullName: string }>> {
    return this.getTradeMembersInService('CUISINE', [Role.CUISINIER, Role.CUISINE], now);
  }

  async getTechniciansInService(
    now: Date = getStaffClockNow(),
  ): Promise<Array<{ id: string; fullName: string }>> {
    return this.getTradeMembersInService('TECHNIQUE', [Role.MAINTENANCE], now);
  }

  private async getTradeMembersInService(
    trade: StaffTrade,
    roles: Role[],
    now: Date = getStaffClockNow(),
  ): Promise<Array<{ id: string; fullName: string }>> {
    const todayDate = getDakarServiceDateKey(now);
    const yesterdayDate = addDaysToDateKey(todayDate, -1);

    const users = await this.prisma.user.findMany({
      where: {
        role: { in: roles as any },
        isActive: true,
        deletedAt: null,
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        starterProfile: true,
        workShifts: {
          where: {
            date: {
              gte: toDateOnlyUtc(yesterdayDate),
              lte: toDateOnlyUtc(todayDate),
            },
          },
          include: {
            template: { select: { nom: true } },
          },
        },
      },
      orderBy: { fullName: 'asc' },
    });

    return users
      .filter((u) => {
        if (resolveStaffTrade(u) !== trade) return false;
        const shifts = (u.workShifts || []).map((s) => ({
          id: s.id,
          employeeId: s.employeeId,
          date: formatDbDateKey(s.date),
          heureDebut: s.heureDebut,
          heureFin: s.heureFin,
          statut: s.statut,
          teamName: s.teamName ?? null,
          isReplacement: Boolean(s.isReplacement),
          template: s.template ?? null,
        }));
        const computed = computeUserStaffDayStateFromShifts({ shifts, now, activeTaskCount: 0 });
        return computed.inServiceForNew;
      })
      .map((u) => ({ id: u.id, fullName: u.fullName || u.email }));
  }

  async notifyNoCookInService(
    actor?: ServiceActor | null,
    ticketNumber?: string | null,
    now: Date = getStaffClockNow(),
  ): Promise<{ notified: boolean; serviceDate: string }> {
    const serviceDate = getDakarServiceDateKey(now);
    const cooks = await this.getCooksInService(now);
    if (cooks.length > 0) {
      return { notified: false, serviceDate };
    }
    const actorLabel = actor?.fullName?.trim() || 'Le service';
    const detail = ticketNumber
      ? `${actorLabel} signale la commande ${ticketNumber} en attente : ajoutez un remplaçant depuis l'accueil.`
      : `${actorLabel} signale une commande en attente : ajoutez un remplaçant depuis l'accueil.`;
    await this.notifications.createStaffDayNotification({
      type: 'AUCUN_CUISINIER',
      severity: 'CRITICAL',
      title: "Personne n'est en service en cuisine : la commande attend.",
      detail,
      link: '/tableau-de-bord',
      importantAlert: true,
    });
    this.staffEvents.emitOverviewChanged('no_cook_alert', serviceDate);
    return { notified: true, serviceDate };
  }

  async assertTargetCookInService(
    targetUserId: string,
    now: Date = getStaffClockNow(),
  ): Promise<void> {
    const state = await loadStaffDayState(this.prisma, targetUserId, now);
    if (!state) {
      throw new BadRequestException('Le cuisinier choisi est introuvable.');
    }
    if (state.trade !== 'CUISINE' || !state.inServiceForNew) {
      throw new BadRequestException("Le cuisinier choisi n'est pas en service actuellement.");
    }
  }

  /**
   * Alerte 1 heure avant un service planifiable (horaire type) s'il n'y a personne de prévu
   * sur ce métier pour ce créneau aujourd'hui à Dakar.
   */
  async checkAndAlertUncoveredUpcomingShifts(
    now: Date = getStaffClockNow(),
  ): Promise<DailyStaffAlertDto[]> {
    const todayDate = getDakarServiceDateKey(now);
    const nowMs = now.getTime();
    const oneHourMs = 60 * 60_000;

    const [templates, todayShifts] = await Promise.all([
      this.prisma.shiftTemplate.findMany({
        where: { actif: true },
        orderBy: [{ role: 'asc' }, { heureDebut: 'asc' }],
      }),
      this.prisma.workShift.findMany({
        where: {
          date: toDateOnlyUtc(todayDate),
          statut: { in: [WorkShiftStatus.PLANIFIE, WorkShiftStatus.EN_COURS] },
          employee: { isActive: true, deletedAt: null },
        },
        include: {
          employee: { select: { id: true, role: true, starterProfile: true } },
        },
      }),
    ]);

    const alerts: DailyStaffAlertDto[] = [];
    const seenKeys = new Set<string>();

    for (const tpl of templates) {
      const trade = resolveStaffTrade({ role: tpl.role });
      if (!trade) continue;
      if (!isValidHhMm(tpl.heureDebut) || !isValidHhMm(tpl.heureFin)) continue;

      const { startMs, endMs: tplEndMs } = computeShiftWindowMs(
        todayDate,
        tpl.heureDebut,
        tpl.heureFin,
      );
      const msUntilStart = startMs - nowMs;
      // Fenêtre [1 heure avant, heure de début)
      if (msUntilStart < 0 || msUntilStart > oneHourMs) {
        continue;
      }

      const dedupSlot = `${trade}:${tpl.heureDebut}`;
      if (seenKeys.has(dedupSlot)) continue;
      seenKeys.add(dedupSlot);

      const probeMs = startMs + 5 * 60_000;
      const minRequiredEndMs = Math.min(tplEndMs, startMs + 2 * 60 * 60_000);
      const covered = todayShifts.some((s) => {
        if (resolveStaffTrade(s.employee) !== trade) return false;
        const win = computeShiftWindowMs(formatDbDateKey(s.date), s.heureDebut, s.heureFin);
        return win.startMs <= probeMs && win.endMs >= minRequiredEndMs;
      });
      if (covered) continue;

      const momentLabel =
        tpl.nom.toLowerCase().includes('soir') || tpl.heureDebut >= '15:00'
          ? 'ce soir'
          : tpl.heureDebut < '12:00'
            ? 'ce matin'
            : 'cet après-midi';
      const message = `Personne n'est prévu ${TRADE_LOCATIVE[trade]} ${momentLabel} à ${tpl.heureDebut}`;

      alerts.push({
        trade,
        kind: 'UNCOVERED_UPCOMING',
        message,
        heureDebut: tpl.heureDebut,
      });

      const dedupKey = `UNCOVERED_SHIFT:${trade}:${todayDate}:${tpl.heureDebut}`;
      const alreadySent = await this.prisma.notificationMessage.findFirst({
        where: { category: 'STAFF', guestName: dedupKey },
        select: { id: true },
      });
      if (!alreadySent) {
        await this.notifications.createStaffDayNotification({
          type: 'SERVICE_NON_COUVERT',
          severity: 'CRITICAL',
          title: message,
          detail: "Planifiez un service ou ajoutez un remplaçant depuis l'accueil.",
          link: '/tableau-de-bord',
          importantAlert: true,
          dedupKey,
        });
      }
    }

    return alerts;
  }

  async getOverview(
    dayMode: 'today' | 'tomorrow' = 'today',
    now: Date = getStaffClockNow(),
  ): Promise<DailyStaffOverviewDto> {
    const todayDate = getDakarServiceDateKey(now);
    const yesterdayDate = addDaysToDateKey(todayDate, -1);
    const tomorrowDate = addDaysToDateKey(todayDate, 1);
    const serviceDate = dayMode === 'tomorrow' ? tomorrowDate : todayDate;

    const [y, m, d] = serviceDate.split('-').map(Number);
    const selectedMidnightMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0);

    const [users, shifts, upcomingAlerts, waitingKitchenOrders, rooms] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          role: { in: STAFF_ROLES as any },
          isActive: true,
          deletedAt: null,
        },
        select: {
          id: true,
          fullName: true,
          email: true,
          jobTitle: true,
          role: true,
          starterProfile: true,
        },
        orderBy: { fullName: 'asc' },
      }),
      this.prisma.workShift.findMany({
        where: {
          date: {
            gte: toDateOnlyUtc(yesterdayDate),
            lte: toDateOnlyUtc(tomorrowDate),
          },
          employee: { isActive: true, deletedAt: null },
        },
        include: {
          employee: {
            select: {
              id: true,
              fullName: true,
              email: true,
              role: true,
              starterProfile: true,
            },
          },
          template: { select: { nom: true } },
          replacedShift: {
            select: {
              id: true,
              employee: { select: { fullName: true, email: true } },
            },
          },
        },
        orderBy: [{ date: 'asc' }, { heureDebut: 'asc' }],
      }),
      dayMode === 'today' ? this.checkAndAlertUncoveredUpcomingShifts(now) : Promise.resolve([]),
      dayMode === 'today'
        ? this.prisma.restaurantOrder.count({
            where: {
              createdAt: { gte: new Date(now.getTime() - 12 * 60 * 60 * 1000) },
              status: { in: ['PENDING', 'SENT_TO_KITCHEN', 'CONFIRMED', 'CONFIRMEE'] },
              targetUserId: null,
            },
          })
        : Promise.resolve(0),
      this.prisma.room.findMany({
        where: { status: 'CLEANING' as any, isActive: true },
        select: {
          id: true,
          number: true,
          floor: true,
          assignedHousekeeperId: true,
          assignedHousekeeper: { select: { fullName: true, email: true } },
        },
        orderBy: [{ floor: 'asc' }, { number: 'asc' }],
      }),
    ]);

    const groups: DailyStaffGroupDto[] = STAFF_TRADE_ORDER.map((trade) => {
      const tradeUsers = users.filter((u) => resolveStaffTrade(u) === trade);

      const shiftRows: DailyStaffShiftRowDto[] = [];
      for (const s of shifts) {
        if (resolveStaffTrade(s.employee) !== trade) continue;
        const shiftDate = formatDbDateKey(s.date);
        const evalResult = evaluateShiftPresence(
          {
            id: s.id,
            employeeId: s.employeeId,
            date: shiftDate,
            heureDebut: s.heureDebut,
            heureFin: s.heureFin,
            statut: s.statut,
            teamName: s.teamName,
            isReplacement: s.isReplacement,
            template: s.template,
          },
          now,
        );

        const isSelectedDay = shiftDate === serviceDate;
        const isOvernightFromYesterdayToday =
          dayMode === 'today' &&
          shiftDate === yesterdayDate &&
          evalResult.endMs > selectedMidnightMs;

        if (!isSelectedDay && !isOvernightFromYesterdayToday) continue;

        // Ne pas afficher deux lignes si un shift original a été remplacé directement et qu'un remplaçant le couvre
        if (s.statut === WorkShiftStatus.REMPLACE) continue;

        const employeeName = s.employee?.fullName || s.employee?.email || 'Employé';
        const replacedEmployeeName =
          s.replacedShift?.employee?.fullName || s.replacedShift?.employee?.email || null;

        shiftRows.push({
          shiftId: s.id,
          employeeId: s.employeeId,
          employeeName,
          trade,
          date: shiftDate,
          teamLabel: evalResult.teamLabel,
          heureDebut: s.heureDebut,
          heureFin: s.heureFin,
          shiftStatut: s.statut as any,
          presenceStatus: evalResult.presenceStatus,
          statusLabel: evalResult.statusLabel,
          inService: dayMode === 'today' ? evalResult.inServiceNow : false,
          isReplacement: Boolean(s.isReplacement),
          replacedShiftId: s.replacedShiftId ?? null,
          replacedEmployeeName,
          notes: s.notes ?? null,
        });
      }

      shiftRows.sort((a, b) => {
        if (a.heureDebut !== b.heureDebut) return a.heureDebut.localeCompare(b.heureDebut);
        return a.employeeName.localeCompare(b.employeeName);
      });

      const candidates: DailyStaffReplacementCandidateDto[] = tradeUsers.map((u) => {
        const userShiftsOnSelectedDay = shifts.filter(
          (s) =>
            s.employeeId === u.id &&
            formatDbDateKey(s.date) === serviceDate &&
            s.statut !== WorkShiftStatus.ABSENT &&
            s.statut !== WorkShiftStatus.REMPLACE,
        );
        const userTodayEval = shifts
          .filter((s) => s.employeeId === u.id)
          .some((s) =>
            evaluateShiftPresence(
              {
                id: s.id,
                date: formatDbDateKey(s.date),
                heureDebut: s.heureDebut,
                heureFin: s.heureFin,
                statut: s.statut,
                isReplacement: s.isReplacement,
                template: s.template,
              },
              now,
            ).inServiceNow,
          );

        const summary =
          userShiftsOnSelectedDay.length > 0
            ? userShiftsOnSelectedDay
                .map(
                  (s) =>
                    `${deriveShiftTeamLabel({ teamName: s.teamName, template: s.template, heureDebut: s.heureDebut, heureFin: s.heureFin })} ${s.heureDebut}–${s.heureFin}`,
                )
                .join(', ')
            : null;

        return {
          id: u.id,
          fullName: u.fullName || u.email,
          email: u.email,
          inServiceNow: userTodayEval,
          otherShiftsSummary: summary,
          hasEveningOrSameDayShift: userShiftsOnSelectedDay.length > 0,
        };
      });

      return {
        trade,
        label: STAFF_TRADE_LABELS[trade],
        inServiceCount: shiftRows.filter((row) => row.inService).length,
        shifts: shiftRows,
        candidates,
      };
    });

    const alerts: DailyStaffAlertDto[] = [...upcomingAlerts];
    const cuisineGroup = groups.find((g) => g.trade === 'CUISINE');
    if (dayMode === 'today' && cuisineGroup && cuisineGroup.inServiceCount === 0) {
      alerts.push({
        trade: 'CUISINE',
        kind: 'NO_STAFF_IN_SERVICE',
        message:
          waitingKitchenOrders > 0
            ? "Personne n'est en service en cuisine : commande en attente"
            : "Personne n'est en service en cuisine",
      });
    }

    return {
      dayMode,
      serviceDate,
      todayDate,
      tomorrowDate,
      weekday: new Date(`${serviceDate}T00:00:00.000Z`).getUTCDay() || 7,
      currentTimeDakar: formatDakarTimeHhMm(now),
      groups,
      alerts,
      cleaningRooms: rooms.map((r) => ({
        id: r.id,
        number: r.number,
        floor: r.floor,
        assignedHousekeeperId: r.assignedHousekeeperId ?? null,
        assignedHousekeeperName:
          r.assignedHousekeeper?.fullName || r.assignedHousekeeper?.email || null,
      })),
    };
  }

  /** BUG-027 : /equipe-du-jour limité à aujourd'hui / demain (heure de Dakar). */
  private assertServiceDateWindow(dateKey: string, now: Date): void {
    const today = getDakarServiceDateKey(now);
    const tomorrow = addDaysToDateKey(today, 1);
    if (dateKey !== today && dateKey !== tomorrow) {
      throw new BadRequestException(
        'Action limitée aux services d’aujourd’hui et de demain.',
      );
    }
  }

  /** Déclare une absence directement dans le Planning de l'équipe (Réception & Direction). */
  async addAbsence(
    actor: ServiceActor,
    input: string | StaffTargetUserDto,
    ip?: string,
    now: Date = getStaffClockNow(),
  ) {
    const dto: StaffTargetUserDto =
      typeof input === 'string' ? { userId: input } : input || {};
    const todayDate = getDakarServiceDateKey(now);
    const targetDate = dto.date || todayDate;

    let shift: any = null;
    if (dto.shiftId) {
      shift = await this.prisma.workShift.findUnique({
        where: { id: dto.shiftId },
        include: {
          employee: { select: { id: true, email: true, fullName: true, role: true, starterProfile: true } },
          template: { select: { nom: true } },
        },
      });
      if (!shift) throw new NotFoundException('Service introuvable.');
    } else if (dto.userId) {
      const target = await this.findStaffUser(dto.userId);
      const yesterdayDate = addDaysToDateKey(todayDate, -1);
      const candidates = await this.prisma.workShift.findMany({
        where: {
          employeeId: target.id,
          date: {
            gte: toDateOnlyUtc(targetDate === todayDate ? yesterdayDate : targetDate),
            lte: toDateOnlyUtc(targetDate),
          },
          statut: { in: [WorkShiftStatus.PLANIFIE, WorkShiftStatus.EN_COURS] },
        },
        include: {
          employee: { select: { id: true, email: true, fullName: true, role: true, starterProfile: true } },
          template: { select: { nom: true } },
        },
        orderBy: [{ date: 'asc' }, { heureDebut: 'asc' }],
      });

      shift =
        candidates.find((c) => {
          const shiftDate = formatDbDateKey(c.date);
          return evaluateShiftPresence(
            {
              id: c.id,
              date: shiftDate,
              heureDebut: c.heureDebut,
              heureFin: c.heureFin,
              statut: c.statut,
            },
            now,
          ).inServiceNow;
        }) ||
        candidates.find((c) => formatDbDateKey(c.date) === targetDate) ||
        candidates[0];
    }

    if (!shift) {
      throw new BadRequestException('Aucun service planifié à marquer absent pour cette journée.');
    }

    // BUG-027 : limité à aujourd'hui / demain.
    this.assertServiceDateWindow(formatDbDateKey(shift.date), now);

    const trade = resolveStaffTrade(shift.employee);
    if (!trade) {
      throw new BadRequestException("Ce compte ne fait pas partie de l'équipe de service.");
    }

    const shiftDateKey = formatDbDateKey(shift.date);
    const released = await this.prisma.$transaction(async (tx) => {
      await tx.workShift.update({
        where: { id: shift.id },
        data: { statut: WorkShiftStatus.ABSENT },
      });

      const rel =
        shiftDateKey === todayDate ||
        evaluateShiftPresence(
          {
            id: shift.id,
            date: shiftDateKey,
            heureDebut: shift.heureDebut,
            heureFin: shift.heureFin,
            statut: shift.statut,
          },
          now,
        ).inServiceNow
          ? await this.releaseUserAssignments(tx, shift.employeeId)
          : { releasedOrderIds: [], releasedRoomIds: [] };

      await appendChainedAuditLog(tx, {
        userId: actor.id,
        action: 'STAFF_DAY_ABSENT',
        entity: 'WorkShift',
        entityId: shift.id,
        ip: ip || null,
        before: { statut: shift.statut },
        after: {
          shiftId: shift.id,
          userId: shift.employeeId,
          fullName: shift.employee.fullName,
          trade,
          date: shiftDateKey,
          heureDebut: shift.heureDebut,
          heureFin: shift.heureFin,
          statut: WorkShiftStatus.ABSENT,
          releasedOrders: rel.releasedOrderIds.length,
        },
      });

      return rel;
    });

    const postState = await loadStaffDayState(this.prisma, shift.employeeId, now);
    if (!postState?.inService) {
      this.sessionRevocation?.notifyUserRevoked(shift.employeeId);
    }
    this.afterRelease(released);
    this.staffEvents.emitOverviewChanged('absence', shiftDateKey);

    const label = STAFF_TRADE_LABELS[trade].toLowerCase();
    await this.notifications.createStaffDayNotification({
      type: 'STAFF_ABSENT',
      severity: 'WARNING',
      title: `${shift.employee.fullName || shift.employee.email} est marqué absent le ${shiftDateKey} (${label}, ${shift.heureDebut}–${shift.heureFin}).`,
      detail: 'Les tâches en attente sont proposées aux autres personnes en service.',
      link: '/tableau-de-bord',
      importantAlert: true,
    });

    return { ok: true, shiftId: shift.id, serviceDate: shiftDateKey };
  }

  /** Ajoute un remplaçant directement dans le Planning de l'équipe (Réception & Direction). */
  async addReplacement(
    actor: ServiceActor,
    input: string | DashboardReplacementDto,
    ip?: string,
    now: Date = getStaffClockNow(),
  ) {
    const dto: DashboardReplacementDto =
      typeof input === 'string' ? { userId: input } : input;
    const target = await this.findStaffUser(dto.userId);
    const trade = resolveStaffTrade(target);
    if (!trade) {
      throw new BadRequestException("Ce compte ne fait pas partie de l'équipe de service.");
    }

    const todayDate = getDakarServiceDateKey(now);
    let targetDate = dto.date || todayDate;
    let heureDebut = dto.heureDebut;
    let heureFin = dto.heureFin;
    let teamName: string | null = null;
    let templateId: string | null = null;
    let replacedShift: any = null;

    if (dto.replacedShiftId) {
      replacedShift = await this.prisma.workShift.findUnique({
        where: { id: dto.replacedShiftId },
        include: {
          employee: { select: { id: true, fullName: true, email: true, role: true, starterProfile: true } },
          template: { select: { id: true, nom: true } },
        },
      });
      if (!replacedShift) {
        throw new NotFoundException('Service à remplacer introuvable.');
      }
      if (resolveStaffTrade(replacedShift.employee) !== trade) {
        throw new BadRequestException('Le remplaçant doit appartenir au même métier.');
      }
      targetDate = formatDbDateKey(replacedShift.date);
      const effectiveStart = heureDebut || replacedShift.heureDebut;
      const effectiveEnd = heureFin || replacedShift.heureFin;
      heureDebut = effectiveStart;
      heureFin = effectiveEnd;
      teamName = deriveShiftTeamLabel({
        teamName: replacedShift.teamName,
        template: replacedShift.template,
        heureDebut: effectiveStart,
        heureFin: effectiveEnd,
      });
      templateId = replacedShift.templateId ?? null;
    }

    if (!heureDebut || !heureFin) {
      const nowTime = formatDakarTimeHhMm(now);
      const matchingTemplate = await this.resolveDefaultTemplateForWindow(
        target.role,
        targetDate,
        todayDate,
        nowTime,
      );
      if (matchingTemplate) {
        templateId = matchingTemplate.id;
        teamName = matchingTemplate.nom;
        heureDebut = heureDebut || matchingTemplate.heureDebut;
        heureFin = heureFin || matchingTemplate.heureFin;
      } else {
        heureDebut = heureDebut || (targetDate === todayDate ? nowTime : '08:00');
        heureFin = heureFin || (heureDebut >= '15:00' ? '23:00' : '16:00');
        teamName = teamName || deriveShiftTeamLabel({ heureDebut, heureFin });
      }
    } else if (!teamName) {
      teamName = deriveShiftTeamLabel({ heureDebut, heureFin });
    }

    // BUG-027 : limité à aujourd'hui / demain (3 métiers de service déjà contrôlés par resolveStaffTrade).
    this.assertServiceDateWindow(targetDate, now);

    // Vérifier si le remplaçant est déjà prévu ce jour-là (ex: le soir) -> avertissement double service
    const existingSameDayShifts = await this.prisma.workShift.findMany({
      where: {
        employeeId: target.id,
        date: toDateOnlyUtc(targetDate),
        statut: { in: [WorkShiftStatus.PLANIFIE, WorkShiftStatus.EN_COURS] },
      },
      include: { template: { select: { nom: true } } },
      orderBy: { heureDebut: 'asc' },
    });

    if (existingSameDayShifts.length > 0 && !dto.confirmDoubleShift) {
      const personName = target.fullName || target.email;
      const hasEvening = existingSameDayShifts.some((s) => s.heureDebut >= '14:00');
      const message = hasEvening
        ? `${personName} travaille déjà ce soir : double service. Continuer ?`
        : `${personName} travaille déjà à un autre service ce jour-là : double service. Continuer ?`;
      throw new ConflictException({
        code: 'DOUBLE_SHIFT_CONFIRM_REQUIRED',
        message,
        existingShifts: existingSameDayShifts.map((s) => ({
          id: s.id,
          heureDebut: s.heureDebut,
          heureFin: s.heureFin,
          teamLabel: deriveShiftTeamLabel(s),
        })),
      });
    }

    const created = await this.prisma.$transaction(async (tx) => {
      if (
        replacedShift &&
        (replacedShift.statut === WorkShiftStatus.PLANIFIE ||
          replacedShift.statut === WorkShiftStatus.EN_COURS)
      ) {
        await tx.workShift.update({
          where: { id: replacedShift.id },
          data: { statut: WorkShiftStatus.REMPLACE },
        });
      }

      const shift = await tx.workShift.create({
        data: {
          employeeId: target.id,
          date: toDateOnlyUtc(targetDate),
          templateId,
          heureDebut,
          heureFin,
          statut: WorkShiftStatus.PLANIFIE,
          teamName,
          isReplacement: true,
          replacedShiftId: replacedShift?.id ?? null,
          notes: replacedShift
            ? `Remplacement de ${replacedShift.employee?.fullName || replacedShift.employee?.email}`
            : `Remplacement ajouté par ${actor.fullName || 'la réception'}`,
        },
      });

      await appendChainedAuditLog(tx, {
        userId: actor.id,
        action: 'STAFF_DAY_REPLACEMENT',
        entity: 'WorkShift',
        entityId: shift.id,
        ip: ip || null,
        before: replacedShift ? { replacedShiftId: replacedShift.id } : null,
        after: {
          shiftId: shift.id,
          userId: target.id,
          fullName: target.fullName,
          trade,
          date: targetDate,
          heureDebut,
          heureFin,
          teamName,
          isReplacement: true,
          doubleServiceConfirmed: existingSameDayShifts.length > 0,
        },
      });

      return shift;
    });

    if (replacedShift && targetDate === todayDate) {
      await this.prisma.$transaction((tx) =>
        this.releaseUserAssignments(tx, replacedShift.employeeId),
      );
      this.sessionRevocation?.notifyUserRevoked(replacedShift.employeeId);
    }

    this.staffEvents.emitOverviewChanged('replacement', targetDate);
    if (trade === 'CUISINE') {
      const pendingOrders = await this.prisma.restaurantOrder.findMany({
        where: {
          createdAt: { gte: new Date(now.getTime() - 12 * 60 * 60 * 1000) },
          status: { in: ['PENDING', 'SENT_TO_KITCHEN', 'CONFIRMED'] },
          targetUserId: null,
        },
        select: { id: true },
      });
      this.staffEvents.emitOrdersReleased(pendingOrders.map((o) => o.id));
    }

    const label = STAFF_TRADE_LABELS[trade].toLowerCase();
    await this.notifications.createStaffDayNotification({
      type: 'STAFF_REMPLACANT',
      severity: 'INFO',
      title: `${target.fullName || target.email} assure le remplacement (${label}, ${heureDebut}–${heureFin}).`,
      detail: 'Le planning de l’équipe a été mis à jour.',
      link: '/tableau-de-bord',
    });

    await this.notifications.createShiftNotification({
      type: 'SHIFT_REPLACEMENT_APPROVED',
      severity: 'INFO',
      title: `Service de remplacement attribué (${heureDebut}–${heureFin})`,
      detail: `Vous remplacez l'équipe du ${targetDate} de ${heureDebut} à ${heureFin}.`,
      targetUserIds: [target.id],
    });

    return { ok: true, shiftId: created.id, serviceDate: targetDate };
  }

  /** Modifie uniquement les heures d'un service pour la journée (Réception & Direction). */
  async updateDayShiftHours(
    actor: ServiceActor,
    shiftId: string,
    dto: UpdateDayShiftHoursDto,
    ip?: string,
  ) {
    const existing = await this.prisma.workShift.findUnique({
      where: { id: shiftId },
      include: {
        employee: { select: { id: true, fullName: true, email: true, role: true, starterProfile: true } },
        template: { select: { nom: true } },
      },
    });
    if (!existing) {
      throw new NotFoundException('Service introuvable.');
    }
    if (
      existing.statut === WorkShiftStatus.ABSENT ||
      existing.statut === WorkShiftStatus.REMPLACE
    ) {
      throw new BadRequestException("Impossible de modifier les heures d'un service annulé.");
    }

    const shiftDateKey = formatDbDateKey(existing.date);
    // BUG-027 : limité à aujourd'hui / demain.
    this.assertServiceDateWindow(shiftDateKey, getStaffClockNow());
    // BUG-027 : 3 métiers de service uniquement (Cuisine, Ménage, Technique).
    if (!resolveStaffTrade(existing.employee)) {
      throw new BadRequestException("Ce compte ne fait pas partie de l'équipe de service.");
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.workShift.update({
        where: { id: shiftId },
        data: {
          heureDebut: dto.heureDebut,
          heureFin: dto.heureFin,
          teamName:
            existing.teamName ||
            deriveShiftTeamLabel({
              template: existing.template,
              heureDebut: dto.heureDebut,
              heureFin: dto.heureFin,
            }),
        },
      });

      await appendChainedAuditLog(tx, {
        userId: actor.id,
        action: 'STAFF_DAY_HOURS_UPDATED',
        entity: 'WorkShift',
        entityId: shiftId,
        ip: ip || null,
        before: { heureDebut: existing.heureDebut, heureFin: existing.heureFin },
        after: { heureDebut: dto.heureDebut, heureFin: dto.heureFin, date: shiftDateKey },
      });

      return saved;
    });

    this.staffEvents.emitOverviewChanged('hours_updated', shiftDateKey);

    await this.notifications.createStaffDayNotification({
      type: 'SHIFT_HOURS_UPDATED',
      severity: 'INFO',
      title: `Horaires modifiés pour ${existing.employee.fullName || existing.employee.email} : ${dto.heureDebut}–${dto.heureFin}`,
      detail: `Service du ${shiftDateKey} mis à jour depuis l'accueil.`,
      link: '/tableau-de-bord',
    });

    await this.notifications.createShiftNotification({
      type: 'SHIFT_UPDATED',
      severity: 'INFO',
      title: `Vos horaires du ${shiftDateKey} ont changé`,
      detail: `Nouveau créneau : ${dto.heureDebut}–${dto.heureFin}.`,
      targetUserIds: [existing.employeeId],
    });

    return {
      ok: true,
      shiftId: updated.id,
      date: shiftDateKey,
      heureDebut: updated.heureDebut,
      heureFin: updated.heureFin,
    };
  }

  /**
   * « Je ne viendrai pas » : retire uniquement l'accès de l'employé connecté pour
   * son service du jour (jamais pour s'activer) et alerte Réception + Direction.
   */
  async declareUnavailable(
    actor: ServiceActor,
    ip?: string,
    now: Date = getStaffClockNow(),
  ) {
    const target = await this.findStaffUser(actor.id);
    const trade = resolveStaffTrade(target);
    if (!trade) {
      throw new BadRequestException("Ce compte ne fait pas partie de l'équipe de service.");
    }

    const todayDate = getDakarServiceDateKey(now);
    const yesterdayDate = addDaysToDateKey(todayDate, -1);

    const shifts = await this.prisma.workShift.findMany({
      where: {
        employeeId: actor.id,
        date: { gte: toDateOnlyUtc(yesterdayDate), lte: toDateOnlyUtc(todayDate) },
        statut: { in: [WorkShiftStatus.PLANIFIE, WorkShiftStatus.EN_COURS] },
      },
      orderBy: [{ date: 'asc' }, { heureDebut: 'asc' }],
    });

    const eligible = shifts.filter((s) => {
      const shiftDate = formatDbDateKey(s.date);
      const ev = evaluateShiftPresence(
        {
          id: s.id,
          date: shiftDate,
          heureDebut: s.heureDebut,
          heureFin: s.heureFin,
          statut: s.statut,
        },
        now,
      );
      return ev.endMs > now.getTime() && (shiftDate === todayDate || ev.inServiceNow);
    });

    if (eligible.length === 0) {
      throw new ForbiddenException(NOT_PLANNED_TODAY_MESSAGE);
    }

    const released = await this.prisma.$transaction(async (tx) => {
      await tx.workShift.updateMany({
        where: { id: { in: eligible.map((s) => s.id) } },
        data: { statut: WorkShiftStatus.ABSENT },
      });
      const res = await this.releaseUserAssignments(tx, actor.id);
      await appendChainedAuditLog(tx, {
        userId: actor.id,
        action: 'STAFF_SELF_UNAVAILABLE',
        entity: 'WorkShift',
        entityId: eligible[0].id,
        ip: ip || null,
        before: { statut: eligible[0].statut },
        after: {
          shiftIds: eligible.map((s) => s.id),
          userId: actor.id,
          fullName: target.fullName,
          trade,
          serviceDate: todayDate,
          releasedOrders: res.releasedOrderIds.length,
        },
      });
      return res;
    });

    this.sessionRevocation?.notifyUserRevoked(actor.id);
    this.afterRelease(released);
    this.staffEvents.emitOverviewChanged('self_unavailable', todayDate);

    const label = STAFF_TRADE_LABELS[trade].toLowerCase();
    await this.notifications.createStaffDayNotification({
      type: 'STAFF_ABSENT',
      severity: 'CRITICAL',
      title: `${target.fullName || target.email} a signalé qu'il ne viendra pas aujourd'hui (${label}).`,
      detail: 'Ajoutez un remplaçant depuis la carte Équipe du jour.',
      link: '/tableau-de-bord',
      importantAlert: true,
    });

    return {
      ok: true,
      serviceDate: todayDate,
      releasedOrders: released.releasedOrderIds.length,
    };
  }

  /** Termine la journée d'un employé actuellement en service (`TERMINE`). */
  async endMyDay(
    actor: ServiceActor,
    ip?: string,
    now: Date = getStaffClockNow(),
  ) {
    const target = await this.findStaffUser(actor.id);
    const trade = resolveStaffTrade(target);
    if (!trade) {
      throw new BadRequestException("Ce compte ne fait pas partie de l'équipe de service.");
    }
    const state = await loadStaffDayState(this.prisma, actor.id, now);
    if (!state || !state.inService) {
      throw new ForbiddenException(NOT_PLANNED_TODAY_MESSAGE);
    }

    const todayDate = getDakarServiceDateKey(now);
    const yesterdayDate = addDaysToDateKey(todayDate, -1);
    const shifts = await this.prisma.workShift.findMany({
      where: {
        employeeId: actor.id,
        date: { gte: toDateOnlyUtc(yesterdayDate), lte: toDateOnlyUtc(todayDate) },
        statut: { in: [WorkShiftStatus.PLANIFIE, WorkShiftStatus.EN_COURS] },
      },
    });

    const activeShiftIds = shifts
      .filter((s) => {
        const shiftDate = formatDbDateKey(s.date);
        const ev = evaluateShiftPresence(
          {
            id: s.id,
            date: shiftDate,
            heureDebut: s.heureDebut,
            heureFin: s.heureFin,
            statut: s.statut,
          },
          now,
        );
        return ev.inServiceNow || (state.finishingAssignedTasks && ev.endMs <= now.getTime());
      })
      .map((s) => s.id);

    const released = await this.prisma.$transaction(async (tx) => {
      if (activeShiftIds.length > 0) {
        await tx.workShift.updateMany({
          where: { id: { in: activeShiftIds } },
          data: { statut: WorkShiftStatus.TERMINE },
        });
      }
      const res = await this.releaseUserAssignments(tx, actor.id);
      await appendChainedAuditLog(tx, {
        userId: actor.id,
        action: 'STAFF_DAY_ENDED',
        entity: 'WorkShift',
        entityId: activeShiftIds[0] || actor.id,
        ip: ip || null,
        before: null,
        after: {
          shiftIds: activeShiftIds,
          userId: actor.id,
          fullName: target.fullName,
          trade,
          serviceDate: todayDate,
          releasedOrders: res.releasedOrderIds.length,
        },
      });
      return res;
    });

    this.sessionRevocation?.notifyUserRevoked(actor.id);
    this.afterRelease(released);
    this.staffEvents.emitOverviewChanged('day_ended', todayDate);

    return {
      ok: true,
      serviceDate: todayDate,
      releasedOrders: released.releasedOrderIds.length,
    };
  }

  async assignCleaningRoom(
    actor: ServiceActor,
    roomId: string,
    housekeeperId: string | null | undefined,
    ip?: string,
    now: Date = getStaffClockNow(),
  ) {
    const room = await this.prisma.room.findUnique({ where: { id: roomId } });
    if (!room) {
      throw new NotFoundException('Chambre introuvable.');
    }
    if (String(room.status) !== 'CLEANING') {
      throw new BadRequestException("Cette chambre n'est pas à nettoyer.");
    }

    let housekeeper: { id: string; fullName: string | null; email: string } | null = null;
    if (housekeeperId) {
      const target = await this.findStaffUser(housekeeperId);
      const state = await loadStaffDayState(this.prisma, target.id, now);
      if (resolveStaffTrade(target) !== 'MENAGE') {
        throw new BadRequestException('Choisissez un compte du Ménage.');
      }
      if (!state || !state.inServiceForNew) {
        throw new BadRequestException("Cette personne du Ménage n'est pas en service actuellement.");
      }
      housekeeper = { id: target.id, fullName: target.fullName, email: target.email };
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.room.update({
        where: { id: roomId },
        data: { assignedHousekeeperId: housekeeper?.id ?? null },
      });
      await appendChainedAuditLog(tx, {
        userId: actor.id,
        action: 'HOUSEKEEPING_ROOM_ASSIGNED',
        entity: 'Room',
        entityId: roomId,
        ip: ip || null,
        before: { assignedHousekeeperId: room.assignedHousekeeperId ?? null },
        after: {
          roomNumber: room.number,
          assignedHousekeeperId: housekeeper?.id ?? null,
          assignedHousekeeperName: housekeeper?.fullName || housekeeper?.email || null,
        },
      });
    });

    this.staffEvents.emitOverviewChanged('room_assigned', getDakarServiceDateKey(now));

    return {
      ok: true,
      roomId,
      assignedHousekeeperId: housekeeper?.id ?? null,
      assignedHousekeeperName: housekeeper?.fullName || housekeeper?.email || null,
    };
  }

  private async resolveDefaultTemplateForWindow(
    role: Role,
    targetDate: string,
    todayDate: string,
    nowTime: string,
  ) {
    const templateRole = role === Role.CUISINE ? Role.CUISINIER : role;
    const templates = await this.prisma.shiftTemplate.findMany({
      where: { role: templateRole, actif: true },
      orderBy: { heureDebut: 'asc' },
    });
    if (templates.length === 0) return null;

    if (targetDate === todayDate) {
      const matching = templates.find((t) => {
        const win = computeShiftWindowMs(targetDate, t.heureDebut, t.heureFin);
        const nowWin = computeShiftWindowMs(targetDate, nowTime, nowTime);
        return nowWin.startMs >= win.startMs - 15 * 60_000 && nowWin.startMs < win.endMs;
      });
      if (matching) return matching;
    }

    return templates.find((t) => t.nom === 'Matin') || templates[0];
  }

  private async findStaffUser(userId: string) {
    if (!userId) throw new NotFoundException('Compte introuvable.');
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null, isActive: true },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        starterProfile: true,
      },
    });
    if (!user) throw new NotFoundException('Compte introuvable.');
    return user;
  }

  /** Libère les commandes, pannes et chambres d'une personne qui n'est plus en service. */
  private async releaseUserAssignments(tx: any, userId: string) {
    const orders = await tx.restaurantOrder.findMany({
      where: {
        OR: [{ targetUserId: userId }, { priseEnChargeById: userId }],
        status: { in: ACTIVE_ORDER_STATUSES },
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
      releasedRoomIds: rooms.map((r: any) => r.id),
    };
  }

  private afterRelease(released: {
    releasedOrderIds: string[];
    releasedRoomIds: string[];
  }): void {
    this.staffEvents.emitOrdersReleased(released.releasedOrderIds);
    this.staffEvents.emitRoomsReleased(released.releasedRoomIds);
  }
}

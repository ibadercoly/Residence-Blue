import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  DailyStaffGroupDto,
  DailyStaffOverviewDto,
  MyStaffDayStatusDto,
  NOT_PLANNED_TODAY_MESSAGE,
  Role,
  STAFF_TRADE_LABELS,
  StaffTrade,
  staffStatusLabel,
} from '@residence-blue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { appendChainedAuditLog } from '../common/audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SessionRevocationService } from '../auth/session-revocation.service';
import {
  STAFF_ROLES,
  computeStateFromUser,
  loadStaffDayState,
  resolveStaffTrade,
} from './staff-day.util';
import { StaffEventsService } from './staff-events.service';

const ACTIVE_ORDER_STATUSES = [
  'PENDING',
  'SENT_TO_KITCHEN',
  'CONFIRMED',
  'CONFIRME',
  'IN_PREPARATION',
  'EN_PREPARATION',
];

export interface ServiceActor {
  id: string;
  fullName?: string | null;
  role?: string | null;
}

@Injectable()
export class DailyStaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly staffEvents: StaffEventsService,
    @Optional() private readonly sessionRevocation?: SessionRevocationService,
  ) {}

  /** État de service d'un compte, recalculé depuis la base et la date de Dakar. */
  async getState(userId: string, now: Date = new Date()) {
    return loadStaffDayState(this.prisma, userId, now);
  }

  async getMyStatus(user: any, now: Date = new Date()): Promise<MyStaffDayStatusDto> {
    const state = await this.getState(user?.id, now);
    if (!state) {
      throw new NotFoundException('Compte introuvable.');
    }
    const activeTaskCount =
      state.trade && state.inService && user?.id
        ? await this.countActiveAssignments(user.id, state.trade)
        : 0;
    return {
      serviceDate: state.serviceDate,
      weekday: state.weekday,
      trade: state.trade,
      status: state.status,
      inService: state.inService,
      message: state.trade && !state.inService ? NOT_PLANNED_TODAY_MESSAGE : null,
      activeTaskCount,
    };
  }

  /** Refuse l'accès à un compte de service qui n'est pas prévu aujourd'hui. */
  async assertInService(user: any, now: Date = new Date()): Promise<void> {
    const trade = resolveStaffTrade(user);
    if (!trade) return;
    const state = await this.getState(user?.id, now);
    if (!state || !state.inService) {
      throw new ForbiddenException(NOT_PLANNED_TODAY_MESSAGE);
    }
  }

  async getCooksInService(now: Date = new Date()): Promise<Array<{ id: string; fullName: string }>> {
    return this.getTradeMembersInService('CUISINE', [Role.CUISINIER, Role.CUISINE], now);
  }

  async getTechniciansInService(
    now: Date = new Date(),
  ): Promise<Array<{ id: string; fullName: string }>> {
    return this.getTradeMembersInService('TECHNIQUE', [Role.MAINTENANCE], now);
  }

  private async getTradeMembersInService(
    trade: StaffTrade,
    roles: Role[],
    now: Date = new Date(),
  ): Promise<Array<{ id: string; fullName: string }>> {
    const serviceDate = this.getServiceDate(now);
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
        workDays: true,
        starterProfile: true,
        staffDayExceptions: { where: { serviceDate } },
      },
      orderBy: { fullName: 'asc' },
    });
    return users
      .filter((u) => {
        const state = computeStateFromUser(u, now);
        return state.trade === trade && state.inService;
      })
      .map((u) => ({ id: u.id, fullName: u.fullName || u.email }));
  }

  async notifyNoCookInService(
    actor?: ServiceActor | null,
    ticketNumber?: string | null,
    now: Date = new Date(),
  ): Promise<{ notified: boolean; serviceDate: string }> {
    const serviceDate = this.getServiceDate(now);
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
      title: "Aucun cuisinier n'est en service : la commande attend.",
      detail,
      link: '/tableau-de-bord',
      importantAlert: true,
    });
    return { notified: true, serviceDate };
  }

  async assertTargetCookInService(targetUserId: string, now: Date = new Date()): Promise<void> {
    const serviceDate = this.getServiceDate(now);
    const user = await this.prisma.user.findFirst({
      where: { id: targetUserId, isActive: true, deletedAt: null },
      select: {
        id: true,
        role: true,
        workDays: true,
        starterProfile: true,
        staffDayExceptions: { where: { serviceDate } },
      },
    });
    if (!user) {
      throw new BadRequestException('Le cuisinier choisi est introuvable.');
    }
    const state = computeStateFromUser(user, now);
    if (state.trade !== 'CUISINE' || !state.inService) {
      throw new BadRequestException("Le cuisinier choisi n'est pas en service aujourd'hui.");
    }
  }

  async getOverview(now: Date = new Date()): Promise<DailyStaffOverviewDto> {
    const serviceDate = this.getServiceDate(now);
    const users = await this.prisma.user.findMany({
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
        workDays: true,
        starterProfile: true,
        staffDayExceptions: { where: { serviceDate } },
      },
      orderBy: { fullName: 'asc' },
    });

    const groups: DailyStaffGroupDto[] = (['CUISINE', 'TECHNIQUE', 'MENAGE'] as StaffTrade[]).map(
      (trade) => {
        const members = users
          .filter((u) => resolveStaffTrade(u) === trade)
          .map((u) => {
            const state = computeStateFromUser(u, now);
            return {
              id: u.id,
              fullName: u.fullName || u.email,
              email: u.email,
              jobTitle: u.jobTitle ?? null,
              trade,
              workDays: u.workDays || [],
              status: state.status,
              statusLabel: staffStatusLabel(state.status),
              inService: state.inService,
              exception: state.exception,
            };
          });
        return {
          trade,
          label: STAFF_TRADE_LABELS[trade],
          inServiceCount: members.filter((m) => m.inService).length,
          members,
        };
      },
    );

    const rooms = await this.prisma.room.findMany({
      where: { status: 'CLEANING' as any, isActive: true },
      select: {
        id: true,
        number: true,
        floor: true,
        assignedHousekeeperId: true,
        assignedHousekeeper: { select: { fullName: true, email: true } },
      },
      orderBy: [{ floor: 'asc' }, { number: 'asc' }],
    });

    return {
      serviceDate,
      weekday: new Date(`${serviceDate}T00:00:00.000Z`).getUTCDay() || 7,
      groups,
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

  async addAbsence(
    actor: ServiceActor,
    targetUserId: string,
    ip?: string,
    now: Date = new Date(),
  ) {
    const target = await this.findStaffUser(targetUserId);
    const trade = resolveStaffTrade(target);
    if (!trade) {
      throw new BadRequestException("Ce compte ne fait pas partie de l'équipe de service.");
    }
    const serviceDate = this.getServiceDate(now);
    const released = await this.prisma.$transaction(async (tx) => {
      await tx.dailyStaffException.upsert({
        where: {
          userId_serviceDate_type: {
            userId: targetUserId,
            serviceDate,
            type: 'ABSENT',
          },
        },
        create: {
          userId: targetUserId,
          serviceDate,
          type: 'ABSENT',
          createdById: actor.id,
          createdByName: actor.fullName || null,
        },
        update: {
          createdById: actor.id,
          createdByName: actor.fullName || null,
          createdAt: now,
        },
      });
      const result = await this.releaseUserAssignments(tx, targetUserId);
      await appendChainedAuditLog(tx, {
        userId: actor.id,
        action: 'STAFF_DAY_ABSENT',
        entity: 'DailyStaffException',
        entityId: targetUserId,
        ip: ip || null,
        before: null,
        after: {
          userId: targetUserId,
          fullName: target.fullName,
          trade,
          serviceDate,
          releasedOrders: result.releasedOrderIds.length,
        },
      });
      return result;
    });

    this.sessionRevocation?.notifyUserRevoked(targetUserId);
    this.afterRelease(released);
    const label = STAFF_TRADE_LABELS[trade].toLowerCase();
    await this.notifications.createStaffDayNotification({
      type: 'STAFF_ABSENT',
      severity: 'WARNING',
      title: `${target.fullName || target.email} est marqué absent aujourd'hui (${label}).`,
      detail: `Les informations qui lui étaient destinées sont proposées aux autres personnes de service.`,
      link: '/tableau-de-bord',
    });
    return { ok: true, serviceDate };
  }

  async addReplacement(
    actor: ServiceActor,
    targetUserId: string,
    ip?: string,
    now: Date = new Date(),
  ) {
    const target = await this.findStaffUser(targetUserId);
    const trade = resolveStaffTrade(target);
    if (!trade) {
      throw new BadRequestException("Ce compte ne fait pas partie de l'équipe de service.");
    }
    const state = computeStateFromUser(target, now);
    if (state.inService) {
      throw new BadRequestException("Cette personne est déjà en service aujourd'hui.");
    }
    const serviceDate = this.getServiceDate(now);
    await this.prisma.$transaction(async (tx) => {
      await tx.dailyStaffException.upsert({
        where: {
          userId_serviceDate_type: {
            userId: targetUserId,
            serviceDate,
            type: 'REMPLACEMENT',
          },
        },
        create: {
          userId: targetUserId,
          serviceDate,
          type: 'REMPLACEMENT',
          createdById: actor.id,
          createdByName: actor.fullName || null,
        },
        update: {
          createdById: actor.id,
          createdByName: actor.fullName || null,
          createdAt: now,
        },
      });
      await appendChainedAuditLog(tx, {
        userId: actor.id,
        action: 'STAFF_DAY_REPLACEMENT',
        entity: 'DailyStaffException',
        entityId: targetUserId,
        ip: ip || null,
        before: null,
        after: {
          userId: targetUserId,
          fullName: target.fullName,
          trade,
          serviceDate,
        },
      });
    });

    const label = STAFF_TRADE_LABELS[trade].toLowerCase();
    await this.notifications.createStaffDayNotification({
      type: 'STAFF_REMPLACANT',
      severity: 'INFO',
      title: `${target.fullName || target.email} est ajouté comme remplaçant en ${label} aujourd'hui.`,
      detail: 'Il reçoit dès maintenant les informations en attente pour son métier.',
      link: '/tableau-de-bord',
    });
    return { ok: true, serviceDate };
  }

  async endMyDay(
    actor: ServiceActor,
    ip?: string,
    now: Date = new Date(),
  ) {
    const target = await this.findStaffUser(actor.id);
    const trade = resolveStaffTrade(target);
    if (!trade) {
      throw new BadRequestException("Ce compte ne fait pas partie de l'équipe de service.");
    }
    const state = computeStateFromUser(target, now);
    if (!state.inService) {
      throw new ForbiddenException(NOT_PLANNED_TODAY_MESSAGE);
    }
    const serviceDate = this.getServiceDate(now);
    const released = await this.prisma.$transaction(async (tx) => {
      await tx.dailyStaffException.upsert({
        where: {
          userId_serviceDate_type: {
            userId: actor.id,
            serviceDate,
            type: 'FIN_DE_JOURNEE',
          },
        },
        create: {
          userId: actor.id,
          serviceDate,
          type: 'FIN_DE_JOURNEE',
          createdById: actor.id,
          createdByName: actor.fullName || null,
        },
        update: {
          createdAt: now,
        },
      });
      const result = await this.releaseUserAssignments(tx, actor.id);
      await appendChainedAuditLog(tx, {
        userId: actor.id,
        action: 'STAFF_DAY_ENDED',
        entity: 'DailyStaffException',
        entityId: actor.id,
        ip: ip || null,
        before: null,
        after: {
          userId: actor.id,
          fullName: target.fullName,
          trade,
          serviceDate,
          releasedOrders: result.releasedOrderIds.length,
        },
      });
      return result;
    });

    this.sessionRevocation?.notifyUserRevoked(actor.id);
    this.afterRelease(released);
    return {
      ok: true,
      serviceDate,
      releasedOrders: released.releasedOrderIds.length,
    };
  }

  async assignCleaningRoom(
    actor: ServiceActor,
    roomId: string,
    housekeeperId: string | null | undefined,
    ip?: string,
    now: Date = new Date(),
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
      const targetTrade = resolveStaffTrade(target);
      if (targetTrade !== 'MENAGE') {
        throw new BadRequestException('Choisissez un compte du Ménage.');
      }
      const state = computeStateFromUser(target, now);
      if (!state.inService) {
        throw new BadRequestException("Cette personne du Ménage n'est pas en service aujourd'hui.");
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

    return {
      ok: true,
      roomId,
      assignedHousekeeperId: housekeeper?.id ?? null,
      assignedHousekeeperName: housekeeper?.fullName || housekeeper?.email || null,
    };
  }

  private getServiceDate(now: Date): string {
    return computeStateFromUser({ role: null }, now).serviceDate;
  }

  private async findStaffUser(userId: string) {
    if (!userId) throw new NotFoundException('Compte introuvable.');
    const serviceDate = this.getServiceDate(new Date());
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null, isActive: true },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        starterProfile: true,
        workDays: true,
        staffDayExceptions: { where: { serviceDate } },
      },
    });
    if (!user) throw new NotFoundException('Compte introuvable.');
    return user;
  }

  private async countActiveAssignments(userId: string, trade: StaffTrade): Promise<number> {
    if (trade === 'CUISINE') {
      return this.prisma.restaurantOrder.count({
        where: {
          OR: [{ targetUserId: userId }, { priseEnChargeById: userId }],
          status: { in: ACTIVE_ORDER_STATUSES },
        },
      });
    }
    if (trade === 'TECHNIQUE') {
      return this.prisma.roomInterventionRequest.count({
        where: { targetUserId: userId, status: 'APPROVED' },
      });
    }
    return this.prisma.room.count({
      where: { assignedHousekeeperId: userId, status: 'CLEANING' as any },
    });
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

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { Prisma, Role, ShiftReplacementStatus, WorkShiftStatus } from '@prisma/client';
import {
  addDaysToDateKey,
  deriveShiftTeamLabel,
  doShiftWindowsOverlap,
  getDakarDateKey,
  getWeekStartMondayKey,
  isShiftReminderWindowDakar,
  normalizeLegacyRole,
} from '@residence-blue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { appendChainedAuditLog } from '../common/audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { StaffEventsService } from '../daily-staff/staff-events.service';
import { DailyStaffService } from '../daily-staff/daily-staff.service';
import { releaseUserAssignmentsInTx } from '../daily-staff/release-user-assignments.util';
import { SessionRevocationService } from '../auth/session-revocation.service';
import {
  CreateReplacementDto,
  CreateShiftDto,
  ListShiftsQueryDto,
  RefuseReplacementDto,
  UpdateShiftDto,
} from './dto/shifts.dto';

export interface ShiftActor {
  id: string;
  fullName?: string | null;
  role?: string | null;
}

const EMPLOYEE_SELECT = {
  id: true,
  fullName: true,
  role: true,
  jobTitle: true,
} as const;

const ACTIVE_SHIFT_STATUSES: WorkShiftStatus[] = [
  WorkShiftStatus.PLANIFIE,
  WorkShiftStatus.EN_COURS,
  WorkShiftStatus.TERMINE,
];

function toDateOnlyUtc(dateKey: string): Date {
  return new Date(`${dateKey}T00:00:00.000Z`);
}

function toDateKeyFromDb(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return String(value).slice(0, 10);
}

function normalizeTeamRole(role: string | null | undefined): string {
  const normalized = String(normalizeLegacyRole(role || '')).toUpperCase();
  if (normalized === 'CUISINE' || normalized === 'CUISINIER') {
    return 'CUISINIER';
  }
  return normalized;
}

function expandRoleFilter(role?: string): Role[] | undefined {
  if (!role || role.toUpperCase() === 'TOUS') return undefined;
  const upper = role.trim().toUpperCase();
  if (upper === 'CUISINIER' || upper === 'CUISINE') {
    return [Role.CUISINIER, Role.CUISINE];
  }
  if (Object.values(Role).includes(upper as Role)) {
    return [upper as Role];
  }
  return undefined;
}

function formatShiftResponse(shift: any) {
  return {
    id: shift.id,
    employeeId: shift.employeeId,
    date: toDateKeyFromDb(shift.date),
    templateId: shift.templateId ?? null,
    teamName: shift.teamName ?? deriveShiftTeamLabel(shift),
    isReplacement: Boolean(shift.isReplacement),
    replacedShiftId: shift.replacedShiftId ?? null,
    heureDebut: shift.heureDebut,
    heureFin: shift.heureFin,
    statut: shift.statut,
    notes: shift.notes ?? null,
    createdAt:
      shift.createdAt instanceof Date
        ? shift.createdAt.toISOString()
        : String(shift.createdAt),
    employee: shift.employee ?? undefined,
    template: shift.template ?? null,
    replacementRequests: Array.isArray(shift.replacementRequests)
      ? shift.replacementRequests.map(formatReplacementResponse)
      : undefined,
  };
}

function formatReplacementResponse(req: any) {
  return {
    id: req.id,
    shiftId: req.shiftId,
    demandeurId: req.demandeurId,
    remplacantId: req.remplacantId,
    motif: req.motif,
    statut: req.statut,
    refusMotif: req.refusMotif ?? null,
    createdAt:
      req.createdAt instanceof Date ? req.createdAt.toISOString() : String(req.createdAt),
    decidedAt:
      req.decidedAt instanceof Date
        ? req.decidedAt.toISOString()
        : req.decidedAt
          ? String(req.decidedAt)
          : null,
    demandeur: req.demandeur ?? undefined,
    remplacant: req.remplacant ?? undefined,
    shift: req.shift
      ? {
          id: req.shift.id,
          date: toDateKeyFromDb(req.shift.date),
          heureDebut: req.shift.heureDebut,
          heureFin: req.shift.heureFin,
          statut: req.shift.statut,
          notes: req.shift.notes ?? null,
          employee: req.shift.employee ?? undefined,
        }
      : undefined,
  };
}

@Injectable()
export class ShiftsService implements OnModuleInit, OnModuleDestroy {
  private reminderTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly staffEvents?: StaffEventsService,
    @Optional() private readonly dailyStaffService?: DailyStaffService,
    @Optional() private readonly sessionRevocation?: SessionRevocationService,
  ) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV !== 'test' && !this.reminderTimer) {
      this.reminderTimer = setInterval(() => {
        void this.checkAndSendTomorrowReminders().catch(() => undefined);
        void this.dailyStaffService?.checkAndAlertUncoveredUpcomingShifts().catch(() => undefined);
      }, 60_000);
      this.reminderTimer.unref?.();
    }
  }

  onModuleDestroy(): void {
    if (this.reminderTimer) {
      clearInterval(this.reminderTimer);
      this.reminderTimer = null;
    }
  }

  private assertDirectionActor(actor: ShiftActor | undefined): asserts actor is ShiftActor {
    const normalized = String(normalizeLegacyRole(actor?.role || '')).toUpperCase();
    if (!actor?.id || normalized !== 'DIRECTION') {
      throw new ForbiddenException('Action réservée à la Direction.');
    }
  }

  private async assertNoEmployeeOverlap(
    client: Prisma.TransactionClient | PrismaService,
    params: {
      employeeId: string;
      dateKey: string;
      heureDebut: string;
      heureFin: string;
      excludeShiftId?: string;
    },
  ): Promise<void> {
    const minDate = toDateOnlyUtc(addDaysToDateKey(params.dateKey, -1));
    const maxDate = toDateOnlyUtc(addDaysToDateKey(params.dateKey, 1));
    const candidateShifts = await client.workShift.findMany({
      where: {
        employeeId: params.employeeId,
        date: { gte: minDate, lte: maxDate },
        statut: { in: ACTIVE_SHIFT_STATUSES },
        ...(params.excludeShiftId ? { id: { not: params.excludeShiftId } } : {}),
      },
    });

    for (const existing of candidateShifts) {
      const existingDateKey = toDateKeyFromDb(existing.date);
      if (
        doShiftWindowsOverlap(
          {
            date: params.dateKey,
            heureDebut: params.heureDebut,
            heureFin: params.heureFin,
          },
          {
            date: existingDateKey,
            heureDebut: existing.heureDebut,
            heureFin: existing.heureFin,
          },
        )
      ) {
        throw new BadRequestException(
          `Chevauchement détecté avec un service existant (${existingDateKey} de ${existing.heureDebut} à ${existing.heureFin}).`,
        );
      }
    }
  }

  async listTemplates() {
    return this.prisma.shiftTemplate.findMany({
      where: { actif: true },
      orderBy: [{ role: 'asc' }, { nom: 'asc' }],
    });
  }

  async listEmployees(actor: ShiftActor, sameRoleOnly = false) {
    const normalizedActorRole = String(normalizeLegacyRole(actor?.role || '')).toUpperCase();
    const isDirection = normalizedActorRole === 'DIRECTION';
    const canListFullTeam = isDirection || normalizedActorRole === 'RECEPTION';

    let roleFilter: Role[] | undefined;
    if (!canListFullTeam || sameRoleOnly) {
      roleFilter = expandRoleFilter(actor.role || undefined) ?? [];
    } else {
      roleFilter = [
        Role.CUISINIER,
        Role.CUISINE,
        Role.HOUSEKEEPING,
        Role.MAINTENANCE,
        Role.RECEPTION,
        Role.RESTAURANT,
        Role.SERVEUR,
      ];
    }

    const users = await this.prisma.user.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        role: { in: roleFilter },
        id: canListFullTeam && !sameRoleOnly ? undefined : { not: actor.id },
      },
      select: EMPLOYEE_SELECT,
      orderBy: [{ role: 'asc' }, { fullName: 'asc' }],
    });
    return users;
  }

  async listShifts(query: ListShiftsQueryDto) {
    const todayKey = getDakarDateKey();
    let dateFrom = todayKey;
    let dateTo = todayKey;

    if (query.date) {
      dateFrom = query.date;
      dateTo = query.date;
    } else if (query.from && query.to) {
      dateFrom = query.from;
      dateTo = query.to;
    } else {
      dateFrom = getWeekStartMondayKey(todayKey);
      dateTo = addDaysToDateKey(dateFrom, 6);
    }

    const roles = expandRoleFilter(query.role);

    const shifts = await this.prisma.workShift.findMany({
      where: {
        date: {
          gte: toDateOnlyUtc(dateFrom),
          lte: toDateOnlyUtc(dateTo),
        },
        // BUG-029 : exclure les employés désactivés ou supprimés du planning
        employee: {
          isActive: true,
          deletedAt: null,
          ...(roles ? { role: { in: roles } } : {}),
        },
      },
      include: {
        employee: { select: EMPLOYEE_SELECT },
        template: true,
        replacementRequests: {
          include: {
            demandeur: { select: EMPLOYEE_SELECT },
            remplacant: { select: EMPLOYEE_SELECT },
          },
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: [{ date: 'asc' }, { heureDebut: 'asc' }],
    });

    return {
      from: dateFrom,
      to: dateTo,
      shifts: shifts.map(formatShiftResponse),
    };
  }

  async listMyShifts(actor: ShiftActor) {
    const todayKey = getDakarDateKey();
    const yesterdayKey = addDaysToDateKey(todayKey, -1);
    const endKey = addDaysToDateKey(todayKey, 7);

    const [rawShifts, incomingRequests, outgoingRequests] = await Promise.all([
      this.prisma.workShift.findMany({
        where: {
          employeeId: actor.id,
          date: {
            // BUG-028 : inclure la veille pour capturer les services de nuit (ex. 23:00–07:00) qui passent minuit
            gte: toDateOnlyUtc(yesterdayKey),
            lte: toDateOnlyUtc(endKey),
          },
        },
        include: {
          employee: { select: EMPLOYEE_SELECT },
          template: true,
          replacementRequests: {
            include: {
              demandeur: { select: EMPLOYEE_SELECT },
              remplacant: { select: EMPLOYEE_SELECT },
            },
            orderBy: { createdAt: 'desc' },
          },
        },
        orderBy: [{ date: 'asc' }, { heureDebut: 'asc' }],
      }),
      this.prisma.shiftReplacementRequest.findMany({
        where: { remplacantId: actor.id },
        include: {
          demandeur: { select: EMPLOYEE_SELECT },
          remplacant: { select: EMPLOYEE_SELECT },
          shift: {
            include: {
              employee: { select: EMPLOYEE_SELECT },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
      this.prisma.shiftReplacementRequest.findMany({
        where: { demandeurId: actor.id },
        include: {
          demandeur: { select: EMPLOYEE_SELECT },
          remplacant: { select: EMPLOYEE_SELECT },
          shift: {
            include: {
              employee: { select: EMPLOYEE_SELECT },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
    ]);

    // BUG-028 : ne conserver les services de la veille que s'ils passent minuit (ex. 23:00–07:00)
    const shifts = rawShifts.filter((s) => {
      const shiftDateKey = toDateKeyFromDb(s.date);
      if (shiftDateKey >= todayKey) return true;
      return s.heureFin <= s.heureDebut;
    });

    return {
      today: todayKey,
      until: endKey,
      shifts: shifts.map(formatShiftResponse),
      incomingRequests: incomingRequests.map(formatReplacementResponse),
      outgoingRequests: outgoingRequests.map(formatReplacementResponse),
    };
  }

  async listPendingReplacementsForDirection(actor: ShiftActor) {
    this.assertDirectionActor(actor);
    const items = await this.prisma.shiftReplacementRequest.findMany({
      where: { statut: ShiftReplacementStatus.EN_ATTENTE_DIRECTION },
      include: {
        demandeur: { select: EMPLOYEE_SELECT },
        remplacant: { select: EMPLOYEE_SELECT },
        shift: {
          include: {
            employee: { select: EMPLOYEE_SELECT },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    return items.map(formatReplacementResponse);
  }

  async createShift(actor: ShiftActor, dto: CreateShiftDto, ip?: string | null) {
    this.assertDirectionActor(actor);

    const employee = await this.prisma.user.findFirst({
      where: { id: dto.employeeId, isActive: true, deletedAt: null },
      select: EMPLOYEE_SELECT,
    });
    if (!employee) {
      throw new NotFoundException('Employé introuvable ou inactif.');
    }

    let templateNom: string | null = null;
    if (dto.templateId) {
      const tpl = await this.prisma.shiftTemplate.findUnique({ where: { id: dto.templateId } });
      if (!tpl) {
        throw new BadRequestException('Horaire type introuvable.');
      }
      templateNom = tpl.nom;
    }

    const created = await this.prisma.$transaction(async (tx) => {
      await this.assertNoEmployeeOverlap(tx, {
        employeeId: employee.id,
        dateKey: dto.date,
        heureDebut: dto.heureDebut,
        heureFin: dto.heureFin,
      });

      const shift = await tx.workShift.create({
        data: {
          employeeId: employee.id,
          date: toDateOnlyUtc(dto.date),
          templateId: dto.templateId ?? null,
          teamName: deriveShiftTeamLabel({
            teamName: templateNom,
            heureDebut: dto.heureDebut,
            heureFin: dto.heureFin,
          }),
          heureDebut: dto.heureDebut,
          heureFin: dto.heureFin,
          statut: WorkShiftStatus.PLANIFIE,
          notes: dto.notes ?? null,
        },
        include: {
          employee: { select: EMPLOYEE_SELECT },
          template: true,
        },
      });

      await appendChainedAuditLog(tx, {
        userId: actor.id,
        action: 'SHIFT_CREATE',
        entity: 'WorkShift',
        entityId: shift.id,
        after: {
          employeeId: shift.employeeId,
          date: dto.date,
          heureDebut: shift.heureDebut,
          heureFin: shift.heureFin,
          templateId: shift.templateId,
          statut: shift.statut,
        },
        ip: ip ?? null,
      });

      return shift;
    });

    this.staffEvents?.emitOverviewChanged('shift_created', dto.date);
    return formatShiftResponse(created);
  }

  async updateShift(
    actor: ShiftActor,
    shiftId: string,
    dto: UpdateShiftDto,
    ip?: string | null,
  ) {
    this.assertDirectionActor(actor);

    const existing = await this.prisma.workShift.findUnique({
      where: { id: shiftId },
      include: { employee: { select: EMPLOYEE_SELECT }, template: true },
    });
    if (!existing) {
      throw new NotFoundException('Service introuvable.');
    }

    const nextDateKey = dto.date ?? toDateKeyFromDb(existing.date);
    const nextStart = dto.heureDebut ?? existing.heureDebut;
    const nextEnd = dto.heureFin ?? existing.heureFin;
    const nextStatus = (dto.statut as WorkShiftStatus | undefined) ?? existing.statut;
    const nextTemplateId =
      dto.templateId === undefined ? existing.templateId : dto.templateId;

    if (nextTemplateId) {
      const tpl = await this.prisma.shiftTemplate.findUnique({ where: { id: nextTemplateId } });
      if (!tpl) {
        throw new BadRequestException('Horaire type introuvable.');
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (ACTIVE_SHIFT_STATUSES.includes(nextStatus)) {
        await this.assertNoEmployeeOverlap(tx, {
          employeeId: existing.employeeId,
          dateKey: nextDateKey,
          heureDebut: nextStart,
          heureFin: nextEnd,
          excludeShiftId: existing.id,
        });
      }

      const saved = await tx.workShift.update({
        where: { id: shiftId },
        data: {
          date: toDateOnlyUtc(nextDateKey),
          heureDebut: nextStart,
          heureFin: nextEnd,
          templateId: nextTemplateId,
          statut: nextStatus,
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        },
        include: {
          employee: { select: EMPLOYEE_SELECT },
          template: true,
        },
      });

      await appendChainedAuditLog(tx, {
        userId: actor.id,
        action: 'SHIFT_UPDATE',
        entity: 'WorkShift',
        entityId: shiftId,
        before: {
          date: toDateKeyFromDb(existing.date),
          heureDebut: existing.heureDebut,
          heureFin: existing.heureFin,
          statut: existing.statut,
          notes: existing.notes,
        },
        after: {
          date: nextDateKey,
          heureDebut: saved.heureDebut,
          heureFin: saved.heureFin,
          statut: saved.statut,
          notes: saved.notes,
        },
        ip: ip ?? null,
      });

      return saved;
    });

    this.staffEvents?.emitOverviewChanged('shift_updated', nextDateKey);
    return formatShiftResponse(updated);
  }

  async deleteShift(actor: ShiftActor, shiftId: string, ip?: string | null) {
    this.assertDirectionActor(actor);

    const existing = await this.prisma.workShift.findUnique({
      where: { id: shiftId },
    });
    if (!existing) {
      throw new NotFoundException('Service introuvable.');
    }

    await this.prisma.$transaction(async (tx) => {
      await appendChainedAuditLog(tx, {
        userId: actor.id,
        action: 'SHIFT_DELETE',
        entity: 'WorkShift',
        entityId: shiftId,
        before: {
          employeeId: existing.employeeId,
          date: toDateKeyFromDb(existing.date),
          heureDebut: existing.heureDebut,
          heureFin: existing.heureFin,
          statut: existing.statut,
        },
        ip: ip ?? null,
      });

      await tx.workShift.delete({ where: { id: shiftId } });
    });

    this.staffEvents?.emitOverviewChanged('shift_deleted', toDateKeyFromDb(existing.date));
    return { ok: true, id: shiftId };
  }

  async markAbsent(actor: ShiftActor, shiftId: string, ip?: string | null) {
    this.assertDirectionActor(actor);

    const existing = await this.prisma.workShift.findUnique({
      where: { id: shiftId },
      include: {
        employee: { select: EMPLOYEE_SELECT },
        replacementRequests: true,
      },
    });
    if (!existing) {
      throw new NotFoundException('Service introuvable.');
    }
    const hasApprovedReplacement =
      existing.statut === WorkShiftStatus.REMPLACE ||
      existing.replacementRequests.some(
        (r) => r.statut === ShiftReplacementStatus.APPROUVE,
      );
    if (hasApprovedReplacement) {
      throw new BadRequestException('Ce service a déjà été remplacé.');
    }
    if (existing.statut === WorkShiftStatus.ABSENT) {
      throw new BadRequestException('Ce service est déjà marqué absent.');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.shiftReplacementRequest.updateMany({
        where: {
          shiftId,
          statut: {
            in: [
              ShiftReplacementStatus.EN_ATTENTE_COLLEGUE,
              ShiftReplacementStatus.EN_ATTENTE_DIRECTION,
            ],
          },
        },
        data: {
          statut: ShiftReplacementStatus.REFUSE,
          refusMotif: 'Service marqué absent par la Direction',
          decidedAt: new Date(),
        },
      });

      const saved = await tx.workShift.update({
        where: { id: shiftId },
        data: { statut: WorkShiftStatus.ABSENT },
        include: {
          employee: { select: EMPLOYEE_SELECT },
          template: true,
        },
      });

      // BUG-028 : libérer immédiatement les tâches en cours (commandes, pannes, chambres) de l'employé absent
      const released = await releaseUserAssignmentsInTx(tx, existing.employeeId);

      await appendChainedAuditLog(tx, {
        userId: actor.id,
        action: 'SHIFT_MARK_ABSENT',
        entity: 'WorkShift',
        entityId: shiftId,
        before: { statut: existing.statut },
        after: {
          statut: WorkShiftStatus.ABSENT,
          employeeId: existing.employeeId,
          releasedOrders: released.releasedOrderIds.length,
          releasedInterventions: released.releasedInterventionIds.length,
          releasedRooms: released.releasedRoomIds.length,
        },
        ip: ip ?? null,
      });

      return { saved, released };
    });

    const dateKey = toDateKeyFromDb(updated.saved.date);
    const todayKey = getDakarDateKey();
    const yesterdayKey = addDaysToDateKey(todayKey, -1);

    this.staffEvents?.emitOrdersReleased(updated.released.releasedOrderIds);
    this.staffEvents?.emitRoomsReleased(updated.released.releasedRoomIds);
    if (dateKey === todayKey || (dateKey === yesterdayKey && updated.saved.heureFin <= updated.saved.heureDebut)) {
      this.sessionRevocation?.notifyUserRevoked(updated.saved.employeeId);
    }

    await this.notifications.createShiftNotification({
      type: 'SHIFT_ABSENT',
      severity: 'WARNING',
      title: `Absence enregistrée (${updated.saved.employee?.fullName || 'Employé'})`,
      detail: `Service du ${dateKey} (${updated.saved.heureDebut}–${updated.saved.heureFin}) marqué absent.`,
      targetRoles: ['DIRECTION'],
      targetUserIds: [updated.saved.employeeId],
      importantAlert: true,
    });

    this.staffEvents?.emitOverviewChanged('shift_absent', dateKey);
    return formatShiftResponse(updated.saved);
  }

  async requestReplacement(
    actor: ShiftActor,
    shiftId: string,
    dto: CreateReplacementDto,
    ip?: string | null,
  ) {
    const shift = await this.prisma.workShift.findUnique({
      where: { id: shiftId },
      include: {
        employee: { select: EMPLOYEE_SELECT },
        replacementRequests: true,
      },
    });
    if (!shift) {
      throw new NotFoundException('Service introuvable.');
    }

    if (shift.employeeId !== actor.id) {
      throw new ForbiddenException(
        'Seul l’employé affecté à ce service peut demander un remplacement.',
      );
    }
    if (shift.statut !== WorkShiftStatus.PLANIFIE) {
      throw new BadRequestException(
        'Seul un service planifié peut faire l’objet d’une demande de remplacement.',
      );
    }

    const shiftDateKey = toDateKeyFromDb(shift.date);
    if (shiftDateKey < getDakarDateKey()) {
      throw new BadRequestException('Impossible de demander un remplacement sur un service passé.');
    }

    if (dto.remplacantId === actor.id) {
      throw new BadRequestException('Vous ne pouvez pas vous proposer comme remplaçant.');
    }

    const hasPending = shift.replacementRequests.some(
      (r) =>
        r.statut === ShiftReplacementStatus.EN_ATTENTE_COLLEGUE ||
        r.statut === ShiftReplacementStatus.EN_ATTENTE_DIRECTION,
    );
    if (hasPending) {
      throw new BadRequestException(
        'Une demande de remplacement est déjà en cours pour ce service.',
      );
    }

    const remplacant = await this.prisma.user.findFirst({
      where: { id: dto.remplacantId, isActive: true, deletedAt: null },
      select: EMPLOYEE_SELECT,
    });
    if (!remplacant) {
      throw new NotFoundException('Collègue remplaçant introuvable.');
    }

    if (normalizeTeamRole(shift.employee.role) !== normalizeTeamRole(remplacant.role)) {
      throw new BadRequestException(
        'Le remplaçant doit appartenir à la même équipe (même poste).',
      );
    }

    await this.assertNoEmployeeOverlap(this.prisma, {
      employeeId: remplacant.id,
      dateKey: shiftDateKey,
      heureDebut: shift.heureDebut,
      heureFin: shift.heureFin,
    });

    const created = await this.prisma.$transaction(async (tx) => {
      const request = await tx.shiftReplacementRequest.create({
        data: {
          shiftId,
          demandeurId: actor.id,
          remplacantId: remplacant.id,
          motif: dto.motif,
          statut: ShiftReplacementStatus.EN_ATTENTE_COLLEGUE,
        },
        include: {
          demandeur: { select: EMPLOYEE_SELECT },
          remplacant: { select: EMPLOYEE_SELECT },
          shift: { include: { employee: { select: EMPLOYEE_SELECT } } },
        },
      });

      await appendChainedAuditLog(tx, {
        userId: actor.id,
        action: 'SHIFT_REPLACEMENT_REQUEST',
        entity: 'ShiftReplacementRequest',
        entityId: request.id,
        after: {
          shiftId,
          demandeurId: actor.id,
          remplacantId: remplacant.id,
          motif: dto.motif,
          statut: request.statut,
        },
        ip: ip ?? null,
      });

      return request;
    });

    await this.notifications.createShiftNotification({
      type: 'SHIFT_REPLACEMENT_REQUEST',
      severity: 'WARNING',
      title: `Demande de remplacement de ${created.demandeur.fullName}`,
      detail: `Le ${shiftDateKey} (${shift.heureDebut}–${shift.heureFin}) — Motif : ${dto.motif}`,
      targetUserIds: [remplacant.id],
      importantAlert: true,
    });

    return formatReplacementResponse(created);
  }

  async acceptReplacement(actor: ShiftActor, requestId: string, ip?: string | null) {
    const req = await this.prisma.shiftReplacementRequest.findUnique({
      where: { id: requestId },
      include: {
        demandeur: { select: EMPLOYEE_SELECT },
        remplacant: { select: EMPLOYEE_SELECT },
        shift: { include: { employee: { select: EMPLOYEE_SELECT } } },
      },
    });
    if (!req) {
      throw new NotFoundException('Demande de remplacement introuvable.');
    }
    if (req.remplacantId !== actor.id) {
      throw new ForbiddenException(
        'Seul le collègue proposé peut accepter cette demande.',
      );
    }
    if (req.statut !== ShiftReplacementStatus.EN_ATTENTE_COLLEGUE) {
      throw new BadRequestException('Cette demande n’est plus en attente du collègue.');
    }

    const shiftDateKey = toDateKeyFromDb(req.shift.date);
    await this.assertNoEmployeeOverlap(this.prisma, {
      employeeId: req.remplacantId,
      dateKey: shiftDateKey,
      heureDebut: req.shift.heureDebut,
      heureFin: req.shift.heureFin,
    });

    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.shiftReplacementRequest.update({
        where: { id: requestId },
        data: { statut: ShiftReplacementStatus.EN_ATTENTE_DIRECTION },
        include: {
          demandeur: { select: EMPLOYEE_SELECT },
          remplacant: { select: EMPLOYEE_SELECT },
          shift: { include: { employee: { select: EMPLOYEE_SELECT } } },
        },
      });

      await appendChainedAuditLog(tx, {
        userId: actor.id,
        action: 'SHIFT_REPLACEMENT_ACCEPT',
        entity: 'ShiftReplacementRequest',
        entityId: requestId,
        before: { statut: req.statut },
        after: { statut: saved.statut, shiftId: req.shiftId },
        ip: ip ?? null,
      });

      return saved;
    });

    await this.notifications.createShiftNotification({
      type: 'SHIFT_REPLACEMENT_ACCEPTED_BY_COLLEAGUE',
      severity: 'INFO',
      title: `${updated.remplacant.fullName} accepte de remplacer ${updated.demandeur.fullName}`,
      detail: `Service du ${shiftDateKey} (${req.shift.heureDebut}–${req.shift.heureFin}) en attente de validation Direction.`,
      targetRoles: ['DIRECTION'],
      targetUserIds: [updated.demandeurId],
      importantAlert: true,
    });

    return formatReplacementResponse(updated);
  }

  async refuseReplacement(
    actor: ShiftActor,
    requestId: string,
    dto: RefuseReplacementDto,
    ip?: string | null,
  ) {
    const req = await this.prisma.shiftReplacementRequest.findUnique({
      where: { id: requestId },
      include: {
        demandeur: { select: EMPLOYEE_SELECT },
        remplacant: { select: EMPLOYEE_SELECT },
        shift: { include: { employee: { select: EMPLOYEE_SELECT } } },
      },
    });
    if (!req) {
      throw new NotFoundException('Demande de remplacement introuvable.');
    }
    if (req.remplacantId !== actor.id) {
      throw new ForbiddenException(
        'Seul le collègue proposé peut refuser cette demande.',
      );
    }
    if (req.statut !== ShiftReplacementStatus.EN_ATTENTE_COLLEGUE) {
      throw new BadRequestException('Cette demande n’est plus en attente du collègue.');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.shiftReplacementRequest.update({
        where: { id: requestId },
        data: {
          statut: ShiftReplacementStatus.REFUSE,
          refusMotif: dto.motif,
          decidedAt: new Date(),
        },
        include: {
          demandeur: { select: EMPLOYEE_SELECT },
          remplacant: { select: EMPLOYEE_SELECT },
          shift: { include: { employee: { select: EMPLOYEE_SELECT } } },
        },
      });

      await appendChainedAuditLog(tx, {
        userId: actor.id,
        action: 'SHIFT_REPLACEMENT_REFUSE',
        entity: 'ShiftReplacementRequest',
        entityId: requestId,
        before: { statut: req.statut },
        after: { statut: saved.statut, refusMotif: dto.motif },
        ip: ip ?? null,
      });

      return saved;
    });

    const shiftDateKey = toDateKeyFromDb(req.shift.date);
    await this.notifications.createShiftNotification({
      type: 'SHIFT_REPLACEMENT_REFUSED',
      severity: 'WARNING',
      title: `${updated.remplacant.fullName} a refusé le remplacement`,
      detail: `Service du ${shiftDateKey} (${req.shift.heureDebut}–${req.shift.heureFin}) — Motif : ${dto.motif}`,
      targetUserIds: [updated.demandeurId],
      importantAlert: true,
    });

    return formatReplacementResponse(updated);
  }

  async approveReplacement(actor: ShiftActor, requestId: string, ip?: string | null) {
    this.assertDirectionActor(actor);

    const req = await this.prisma.shiftReplacementRequest.findUnique({
      where: { id: requestId },
      include: {
        demandeur: { select: EMPLOYEE_SELECT },
        remplacant: { select: EMPLOYEE_SELECT },
        shift: { include: { employee: { select: EMPLOYEE_SELECT }, template: true } },
      },
    });
    if (!req) {
      throw new NotFoundException('Demande de remplacement introuvable.');
    }
    if (req.statut !== ShiftReplacementStatus.EN_ATTENTE_DIRECTION) {
      throw new BadRequestException(
        'Cette demande doit avoir été acceptée par le collègue avant validation.',
      );
    }

    const shiftDateKey = toDateKeyFromDb(req.shift.date);

    const result = await this.prisma.$transaction(async (tx) => {
      await this.assertNoEmployeeOverlap(tx, {
        employeeId: req.remplacantId,
        dateKey: shiftDateKey,
        heureDebut: req.shift.heureDebut,
        heureFin: req.shift.heureFin,
      });

      const originalShift = await tx.workShift.update({
        where: { id: req.shiftId },
        data: {
          statut: WorkShiftStatus.REMPLACE,
          notes: req.shift.notes
            ? `${req.shift.notes} | Remplacé par ${req.remplacant.fullName}`
            : `Remplacé par ${req.remplacant.fullName}`,
        },
        include: {
          employee: { select: EMPLOYEE_SELECT },
          template: true,
        },
      });

      const assignedShift = await tx.workShift.create({
        data: {
          employeeId: req.remplacantId,
          date: req.shift.date,
          templateId: req.shift.templateId,
          heureDebut: req.shift.heureDebut,
          heureFin: req.shift.heureFin,
          statut: WorkShiftStatus.PLANIFIE,
          teamName: deriveShiftTeamLabel(req.shift),
          isReplacement: true,
          replacedShiftId: req.shiftId,
          notes: `Remplacement de ${req.demandeur.fullName}`,
        },
        include: {
          employee: { select: EMPLOYEE_SELECT },
          template: true,
        },
      });

      const savedRequest = await tx.shiftReplacementRequest.update({
        where: { id: requestId },
        data: {
          statut: ShiftReplacementStatus.APPROUVE,
          decidedAt: new Date(),
        },
        include: {
          demandeur: { select: EMPLOYEE_SELECT },
          remplacant: { select: EMPLOYEE_SELECT },
          shift: { include: { employee: { select: EMPLOYEE_SELECT } } },
        },
      });

      await appendChainedAuditLog(tx, {
        userId: actor.id,
        action: 'SHIFT_REPLACEMENT_APPROVE',
        entity: 'ShiftReplacementRequest',
        entityId: requestId,
        before: { statut: req.statut, originalEmployeeId: req.demandeurId },
        after: {
          statut: savedRequest.statut,
          originalShiftId: originalShift.id,
          assignedShiftId: assignedShift.id,
          reassignedEmployeeId: req.remplacantId,
        },
        ip: ip ?? null,
      });

      return { savedRequest, originalShift, assignedShift };
    });

    await this.notifications.createShiftNotification({
      type: 'SHIFT_REPLACEMENT_APPROVED',
      severity: 'INFO',
      title: 'Remplacement approuvé par la Direction',
      detail: `${result.savedRequest.remplacant.fullName} remplace ${result.savedRequest.demandeur.fullName} le ${shiftDateKey} (${req.shift.heureDebut}–${req.shift.heureFin}).`,
      targetUserIds: [req.demandeurId, req.remplacantId],
      importantAlert: true,
    });

    this.staffEvents?.emitOverviewChanged('shift_replacement_approved', shiftDateKey);

    return {
      request: formatReplacementResponse(result.savedRequest),
      originalShift: formatShiftResponse(result.originalShift),
      assignedShift: formatShiftResponse(result.assignedShift),
      reassignedEmployeeId: req.remplacantId,
    };
  }

  async rejectReplacement(
    actor: ShiftActor,
    requestId: string,
    dto: RefuseReplacementDto,
    ip?: string | null,
  ) {
    this.assertDirectionActor(actor);

    const req = await this.prisma.shiftReplacementRequest.findUnique({
      where: { id: requestId },
      include: {
        demandeur: { select: EMPLOYEE_SELECT },
        remplacant: { select: EMPLOYEE_SELECT },
        shift: { include: { employee: { select: EMPLOYEE_SELECT } } },
      },
    });
    if (!req) {
      throw new NotFoundException('Demande de remplacement introuvable.');
    }
    if (req.statut !== ShiftReplacementStatus.EN_ATTENTE_DIRECTION) {
      throw new BadRequestException(
        'Cette demande n’est pas en attente de validation par la Direction.',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.shiftReplacementRequest.update({
        where: { id: requestId },
        data: {
          statut: ShiftReplacementStatus.REFUSE,
          refusMotif: dto.motif,
          decidedAt: new Date(),
        },
        include: {
          demandeur: { select: EMPLOYEE_SELECT },
          remplacant: { select: EMPLOYEE_SELECT },
          shift: { include: { employee: { select: EMPLOYEE_SELECT } } },
        },
      });

      await appendChainedAuditLog(tx, {
        userId: actor.id,
        action: 'SHIFT_REPLACEMENT_REJECT',
        entity: 'ShiftReplacementRequest',
        entityId: requestId,
        before: { statut: req.statut },
        after: { statut: saved.statut, refusMotif: dto.motif },
        ip: ip ?? null,
      });

      return saved;
    });

    const shiftDateKey = toDateKeyFromDb(req.shift.date);
    await this.notifications.createShiftNotification({
      type: 'SHIFT_REPLACEMENT_REJECTED',
      severity: 'WARNING',
      title: 'Remplacement refusé par la Direction',
      detail: `Service du ${shiftDateKey} (${req.shift.heureDebut}–${req.shift.heureFin}) — Motif : ${dto.motif}`,
      targetUserIds: [req.demandeurId, req.remplacantId],
      importantAlert: true,
    });

    return formatReplacementResponse(updated);
  }

  /** Rappel veille au soir à 20h00 (heure Africa/Dakar) : "Vous avez un shift demain à HH:MM". */
  async checkAndSendTomorrowReminders(now: Date = new Date()): Promise<number> {
    if (!isShiftReminderWindowDakar(now)) {
      return 0;
    }

    const tomorrowKey = addDaysToDateKey(getDakarDateKey(now), 1);
    const tomorrowShifts = await this.prisma.workShift.findMany({
      where: {
        date: toDateOnlyUtc(tomorrowKey),
        statut: WorkShiftStatus.PLANIFIE,
      },
      include: {
        employee: { select: EMPLOYEE_SELECT },
      },
    });
    if (tomorrowShifts.length === 0) return 0;

    const dedupKeys = tomorrowShifts.map((s) => `SHIFT_REMINDER:${s.id}:${tomorrowKey}`);
    const existing = await this.prisma.notificationMessage.findMany({
      where: {
        category: 'SHIFT_PLANNING',
        type: 'SHIFT_REMINDER',
        guestName: { in: dedupKeys },
      },
      select: { guestName: true },
    });
    const sentSet = new Set(existing.map((e) => e.guestName).filter(Boolean));

    let count = 0;
    for (const shift of tomorrowShifts) {
      const dedupKey = `SHIFT_REMINDER:${shift.id}:${tomorrowKey}`;
      if (sentSet.has(dedupKey)) continue;

      await this.notifications.createShiftNotification({
        type: 'SHIFT_REMINDER',
        severity: 'INFO',
        title: `Vous avez un shift demain à ${shift.heureDebut}`,
        detail: `Service prévu le ${tomorrowKey} de ${shift.heureDebut} à ${shift.heureFin}.`,
        targetUserIds: [shift.employeeId],
        dedupKey,
      });
      count += 1;
    }

    return count;
  }
}

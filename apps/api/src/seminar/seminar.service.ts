import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, SeminarBookingStatus, SeminarLunchOption } from '@prisma/client';
import {
  SeminarBookingDto,
  SeminarBookingLineSnapshot,
  SeminarCatalogPricesDto,
  SeminarQuoteResponseDto,
  hasSpecialPermission,
  isDirectorAccount,
} from '@residence-blue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { TariffsService } from '../tariffs/tariffs.service';
import { appendChainedAuditLog } from '../common/audit/audit.service';
import {
  CancelSeminarBookingDto,
  CreateSeminarBookingDto,
  ListSeminarBookingsQueryDto,
  SeminarQuoteQueryDto,
  UpdateSeminarBookingDto,
} from './dto/seminar.dto';
import {
  calculateSeminarBookingPrice,
  extractSeminarCatalogPrices,
  formatSeminarConflictMessage,
  formatSeminarPriceSummaryLine,
  parseDakarDateStrict,
} from './seminar-pricing.util';

export interface SeminarActorContext {
  user?: any;
  userId?: string | null;
  actorName?: string | null;
  actorRole?: string | null;
  ip?: string | null;
}

@Injectable()
export class SeminarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tariffsService: TariffsService,
  ) {}

  private canViewAmounts(user: any): boolean {
    if (!user) return false;
    return isDirectorAccount(user) || hasSpecialPermission(user, 'voir_montants');
  }

  private async loadCatalogItems() {
    await this.tariffsService.ensureRealDataLoaded();
    return this.prisma.extraServiceItem.findMany({
      where: { isActive: true },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
    });
  }

  private toDateIso(value: Date | string): string {
    if (value instanceof Date) {
      return value.toISOString().slice(0, 10);
    }
    return String(value).slice(0, 10);
  }

  private formatBooking(row: any, showAmounts: boolean): SeminarBookingDto {
    const startDate = this.toDateIso(row.startDate);
    const endDate = this.toDateIso(row.endDate);
    const rawLines = Array.isArray(row.pricingLinesJson)
      ? (row.pricingLinesJson as SeminarBookingLineSnapshot[])
      : [];

    const summaryLine = showAmounts
      ? formatSeminarPriceSummaryLine({
          roomUnitPriceFcfa: row.roomUnitPriceFcfa,
          coffeeBreak: Boolean(row.coffeeBreak),
          coffeeUnitPriceFcfa: row.coffeeUnitPriceFcfa ?? 0,
          lunchOption: row.lunchOption,
          lunchUnitPriceFcfa: row.lunchUnitPriceFcfa ?? 0,
          participantsCount: row.participantsCount,
          dailyTotalFcfa: row.dailyTotalFcfa,
          daysCount: row.daysCount,
          totalFcfa: row.totalFcfa,
          priceOverriddenByDirector: Boolean(row.priceOverriddenByDirector),
        })
      : null;

    return {
      id: row.id,
      guestId: row.guestId ?? null,
      clientName: row.clientName,
      clientPhone: row.clientPhone ?? null,
      billingNinea: row.billingNinea ?? null,
      subject: row.subject ?? null,
      startDate,
      endDate,
      daysCount: row.daysCount,
      participantsCount: row.participantsCount,
      coffeeBreak: Boolean(row.coffeeBreak),
      lunchOption: row.lunchOption,
      roomUnitPriceFcfa: showAmounts ? row.roomUnitPriceFcfa : null,
      coffeeUnitPriceFcfa: showAmounts ? row.coffeeUnitPriceFcfa : null,
      lunchUnitPriceFcfa: showAmounts ? row.lunchUnitPriceFcfa : null,
      dailyTotalFcfa: showAmounts ? row.dailyTotalFcfa : null,
      totalFcfa: showAmounts ? row.totalFcfa : null,
      pricingLines: showAmounts ? rawLines : [],
      priceSummaryLine: summaryLine,
      priceOverriddenByDirector: Boolean(row.priceOverriddenByDirector),
      priceOverrideReason: row.priceOverrideReason ?? null,
      priceOverriddenByName: row.priceOverriddenByName ?? null,
      status: row.status,
      cancellationReason: row.cancellationReason ?? null,
      cancelledAt: row.cancelledAt ? new Date(row.cancelledAt).toISOString() : null,
      cancelledByName: row.cancelledByName ?? null,
      confirmedAt: row.confirmedAt ? new Date(row.confirmedAt).toISOString() : null,
      confirmedByName: row.confirmedByName ?? null,
      invoiceId: row.invoiceId ?? null,
      invoiceNumber: row.invoice?.invoiceNumber ?? null,
      createdByName: row.createdByName ?? null,
      createdAt: new Date(row.createdAt).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  }

  private async findOverlappingBooking(
    db: Prisma.TransactionClient | PrismaService,
    startDate: Date,
    endDate: Date,
    excludeBookingId?: string,
  ) {
    return db.seminarBooking.findFirst({
      where: {
        status: { in: [SeminarBookingStatus.PROVISIONAL, SeminarBookingStatus.CONFIRMED] },
        startDate: { lte: endDate },
        endDate: { gte: startDate },
        ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}),
      },
      orderBy: { startDate: 'asc' },
    });
  }

  private isExclusionConstraintError(err: any): boolean {
    if (!err) return false;
    const msg = String(err?.message || '');
    const metaCode = String(err?.meta?.code || err?.code || '');
    return (
      metaCode === '23P01' ||
      msg.includes('23P01') ||
      msg.includes('seminar_bookings_no_overlap_active') ||
      msg.includes('exclusion constraint')
    );
  }

  async getCatalogPrices(user: any): Promise<SeminarCatalogPricesDto> {
    const items = await this.loadCatalogItems();
    const showAmounts = this.canViewAmounts(user);
    if (!showAmounts) {
      return {
        roomPriceFcfa: null,
        coffeePriceFcfa: null,
        lunchMenuPriceFcfa: null,
        lunchBuffetPriceFcfa: null,
      };
    }
    return extractSeminarCatalogPrices(items);
  }

  async list(query: ListSeminarBookingsQueryDto, user: any): Promise<SeminarBookingDto[]> {
    const showAmounts = this.canViewAmounts(user);
    const where: Prisma.SeminarBookingWhereInput = {};

    if (query.includeCancelled !== 'true') {
      // Par défaut on renvoie toutes les réservations actives ; si month est demandé, on inclut aussi les annulées uniquement si demandé
    }

    if (query.month) {
      const [y, m] = query.month.split('-').map(Number);
      const firstDay = new Date(Date.UTC(y, m - 1, 1));
      const lastDay = new Date(Date.UTC(y, m, 0));
      where.startDate = { lte: lastDay };
      where.endDate = { gte: firstDay };
    } else if (query.from || query.to) {
      if (query.to) {
        where.startDate = { lte: parseDakarDateStrict(query.to, 'fin') };
      }
      if (query.from) {
        where.endDate = { gte: parseDakarDateStrict(query.from, 'début') };
      }
    }

    if (query.includeCancelled === 'false') {
      where.status = { not: SeminarBookingStatus.CANCELLED };
    }

    const rows = await this.prisma.seminarBooking.findMany({
      where,
      include: {
        invoice: { select: { id: true, invoiceNumber: true } },
      },
      orderBy: [{ startDate: 'asc' }, { createdAt: 'asc' }],
    });

    return rows.map((row) => this.formatBooking(row, showAmounts));
  }

  async findOne(id: string, user: any): Promise<SeminarBookingDto> {
    const row = await this.prisma.seminarBooking.findUnique({
      where: { id },
      include: {
        invoice: { select: { id: true, invoiceNumber: true } },
      },
    });
    if (!row) {
      throw new NotFoundException('Réservation de salle de séminaire introuvable.');
    }
    return this.formatBooking(row, this.canViewAmounts(user));
  }

  async quote(query: SeminarQuoteQueryDto, user: any): Promise<SeminarQuoteResponseDto> {
    const catalogItems = await this.loadCatalogItems();
    const coffeeBreak = query.coffeeBreak === 'true' || query.coffeeBreak === '1';
    const lunchOption = (query.lunchOption || 'NONE') as SeminarLunchOption;

    const breakdown = calculateSeminarBookingPrice({
      startDateIso: query.startDate,
      endDateIso: query.endDate,
      participantsCount: query.participantsCount,
      coffeeBreak,
      lunchOption,
      catalogItems,
    });

    const startDate = parseDakarDateStrict(query.startDate, 'début');
    const endDate = parseDakarDateStrict(query.endDate, 'fin');
    const conflict = await this.findOverlappingBooking(
      this.prisma,
      startDate,
      endDate,
      query.excludeBookingId,
    );

    const showAmounts = this.canViewAmounts(user);
    const maskedBreakdown = showAmounts
      ? breakdown
      : {
          ...breakdown,
          roomUnitPriceFcfa: null,
          coffeeUnitPriceFcfa: null,
          lunchUnitPriceFcfa: null,
          dailyTotalFcfa: null,
          totalFcfa: null,
          summaryLine: null,
          lines: [],
        };

    return {
      available: !conflict,
      conflictBookingId: conflict?.id ?? null,
      conflictMessage: conflict
        ? formatSeminarConflictMessage(
            this.toDateIso(conflict.startDate),
            this.toDateIso(conflict.endDate),
            conflict.clientName,
            true,
          )
        : null,
      breakdown: maskedBreakdown,
    };
  }

  async create(dto: CreateSeminarBookingDto, actor: SeminarActorContext): Promise<SeminarBookingDto> {
    const hasOverride =
      dto.overrideTotalFcfa !== undefined && dto.overrideTotalFcfa !== null;
    if (hasOverride && !isDirectorAccount(actor.user)) {
      throw new ForbiddenException(
        'Seule la direction peut fixer un tarif manuel pour la salle de séminaire.',
      );
    }

    let resolvedClientName = (dto.clientName || '').trim();
    let resolvedClientPhone = dto.clientPhone?.trim() || null;
    let resolvedGuestId: string | null = dto.guestId || null;

    if (resolvedGuestId) {
      const guest = await this.prisma.guest.findUnique({ where: { id: resolvedGuestId } });
      if (!guest) {
        throw new NotFoundException('Fiche client introuvable.');
      }
      if (!resolvedClientName) {
        resolvedClientName = (guest.companyName || guest.fullName || '').trim();
      }
      if (!resolvedClientPhone) {
        resolvedClientPhone = guest.phone || null;
      }
    }

    if (resolvedClientName.length < 2) {
      throw new BadRequestException('Le nom du client ou de l’entreprise est obligatoire.');
    }

    const startDate = parseDakarDateStrict(dto.startDate, 'début');
    const endDate = parseDakarDateStrict(dto.endDate, 'fin');
    const catalogItems = await this.loadCatalogItems();
    const breakdown = calculateSeminarBookingPrice({
      startDateIso: dto.startDate,
      endDateIso: dto.endDate,
      participantsCount: dto.participantsCount,
      coffeeBreak: dto.coffeeBreak,
      lunchOption: dto.lunchOption as SeminarLunchOption,
      catalogItems,
      overrideTotalFcfa: hasOverride ? dto.overrideTotalFcfa : null,
      priceOverrideReason: hasOverride ? dto.priceOverrideReason : null,
    });

    const initialStatus =
      dto.status === 'CONFIRMED'
        ? SeminarBookingStatus.CONFIRMED
        : SeminarBookingStatus.PROVISIONAL;

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const overlap = await this.findOverlappingBooking(tx, startDate, endDate);
        if (overlap) {
          throw new ConflictException(
            formatSeminarConflictMessage(
              this.toDateIso(overlap.startDate),
              this.toDateIso(overlap.endDate),
              overlap.clientName,
              true,
            ),
          );
        }

        const now = new Date();
        const row = await tx.seminarBooking.create({
          data: {
            guestId: resolvedGuestId,
            clientName: resolvedClientName,
            clientPhone: resolvedClientPhone,
            billingNinea: dto.billingNinea?.trim() || null,
            subject: dto.subject?.trim() || null,
            startDate,
            endDate,
            daysCount: breakdown.daysCount,
            participantsCount: breakdown.participantsCount,
            coffeeBreak: breakdown.coffeeBreak,
            lunchOption: breakdown.lunchOption as SeminarLunchOption,
            roomUnitPriceFcfa: breakdown.roomUnitPriceFcfa!,
            coffeeUnitPriceFcfa: breakdown.coffeeUnitPriceFcfa ?? 0,
            lunchUnitPriceFcfa: breakdown.lunchUnitPriceFcfa ?? 0,
            dailyTotalFcfa: breakdown.dailyTotalFcfa!,
            totalFcfa: breakdown.totalFcfa!,
            pricingLinesJson: breakdown.lines as unknown as Prisma.InputJsonValue,
            priceOverriddenByDirector: hasOverride,
            priceOverrideReason: hasOverride ? dto.priceOverrideReason!.trim() : null,
            priceOverriddenById: hasOverride ? actor.userId || null : null,
            priceOverriddenByName: hasOverride ? actor.actorName || null : null,
            status: initialStatus,
            confirmedAt: initialStatus === SeminarBookingStatus.CONFIRMED ? now : null,
            confirmedById: initialStatus === SeminarBookingStatus.CONFIRMED ? actor.userId || null : null,
            confirmedByName: initialStatus === SeminarBookingStatus.CONFIRMED ? actor.actorName || null : null,
            createdById: actor.userId || null,
            createdByName: actor.actorName || null,
          },
          include: {
            invoice: { select: { id: true, invoiceNumber: true } },
          },
        });

        await appendChainedAuditLog(tx, {
          userId: actor.userId || null,
          action: hasOverride ? 'SEMINAR_PRICE_OVERRIDE' : 'SEMINAR_BOOKING_CREATED',
          entity: 'SeminarBooking',
          entityId: row.id,
          before: null,
          after: {
            clientName: row.clientName,
            startDate: dto.startDate,
            endDate: dto.endDate,
            participantsCount: row.participantsCount,
            coffeeBreak: row.coffeeBreak,
            lunchOption: row.lunchOption,
            status: row.status,
            totalFcfa: row.totalFcfa,
            priceOverriddenByDirector: row.priceOverriddenByDirector,
            priceOverrideReason: row.priceOverrideReason,
          },
          ip: actor.ip || null,
        });

        return row;
      });

      return this.formatBooking(created, this.canViewAmounts(actor.user));
    } catch (err: any) {
      if (err instanceof ConflictException || err instanceof BadRequestException || err instanceof ForbiddenException) {
        throw err;
      }
      if (this.isExclusionConstraintError(err)) {
        const conflict = await this.findOverlappingBooking(this.prisma, startDate, endDate);
        throw new ConflictException(
          conflict
            ? formatSeminarConflictMessage(
                this.toDateIso(conflict.startDate),
                this.toDateIso(conflict.endDate),
                conflict.clientName,
                true,
              )
            : formatSeminarConflictMessage(dto.startDate, dto.endDate, null, false),
        );
      }
      throw err;
    }
  }

  async update(
    id: string,
    dto: UpdateSeminarBookingDto,
    actor: SeminarActorContext,
  ): Promise<SeminarBookingDto> {
    const existing = await this.prisma.seminarBooking.findUnique({
      where: { id },
      include: { invoice: { select: { id: true, invoiceNumber: true } } },
    });
    if (!existing) {
      throw new NotFoundException('Réservation de salle de séminaire introuvable.');
    }
    if (existing.status === SeminarBookingStatus.CANCELLED) {
      throw new BadRequestException('Une réservation annulée ne peut plus être modifiée.');
    }
    if (existing.invoiceId) {
      throw new BadRequestException('Une réservation déjà facturée ne peut plus être modifiée.');
    }

    const hasOverride =
      dto.overrideTotalFcfa !== undefined && dto.overrideTotalFcfa !== null;
    if (hasOverride && !isDirectorAccount(actor.user)) {
      throw new ForbiddenException(
        'Seule la direction peut fixer un tarif manuel pour la salle de séminaire.',
      );
    }

    const nextStartIso = dto.startDate ?? this.toDateIso(existing.startDate);
    const nextEndIso = dto.endDate ?? this.toDateIso(existing.endDate);
    const nextStartDate = parseDakarDateStrict(nextStartIso, 'début');
    const nextEndDate = parseDakarDateStrict(nextEndIso, 'fin');
    const nextParticipants = dto.participantsCount ?? existing.participantsCount;
    const nextCoffee = dto.coffeeBreak ?? existing.coffeeBreak;
    const nextLunch = (dto.lunchOption ?? existing.lunchOption) as SeminarLunchOption;

    const pricingInputsChanged =
      nextStartIso !== this.toDateIso(existing.startDate) ||
      nextEndIso !== this.toDateIso(existing.endDate) ||
      nextParticipants !== existing.participantsCount ||
      nextCoffee !== existing.coffeeBreak ||
      nextLunch !== existing.lunchOption ||
      hasOverride;

    let pricePatch: Prisma.SeminarBookingUncheckedUpdateInput = {};
    if (pricingInputsChanged) {
      const catalogItems = await this.loadCatalogItems();
      const breakdown = calculateSeminarBookingPrice({
        startDateIso: nextStartIso,
        endDateIso: nextEndIso,
        participantsCount: nextParticipants,
        coffeeBreak: nextCoffee,
        lunchOption: nextLunch,
        catalogItems,
        overrideTotalFcfa: hasOverride ? dto.overrideTotalFcfa : null,
        priceOverrideReason: hasOverride ? dto.priceOverrideReason : null,
      });
      pricePatch = {
        daysCount: breakdown.daysCount,
        roomUnitPriceFcfa: breakdown.roomUnitPriceFcfa!,
        coffeeUnitPriceFcfa: breakdown.coffeeUnitPriceFcfa ?? 0,
        lunchUnitPriceFcfa: breakdown.lunchUnitPriceFcfa ?? 0,
        dailyTotalFcfa: breakdown.dailyTotalFcfa!,
        totalFcfa: breakdown.totalFcfa!,
        pricingLinesJson: breakdown.lines as unknown as Prisma.InputJsonValue,
        priceOverriddenByDirector: hasOverride,
        priceOverrideReason: hasOverride ? dto.priceOverrideReason!.trim() : null,
        priceOverriddenById: hasOverride ? actor.userId || null : null,
        priceOverriddenByName: hasOverride ? actor.actorName || null : null,
      };
    }

    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        const overlap = await this.findOverlappingBooking(tx, nextStartDate, nextEndDate, id);
        if (overlap) {
          throw new ConflictException(
            formatSeminarConflictMessage(
              this.toDateIso(overlap.startDate),
              this.toDateIso(overlap.endDate),
              overlap.clientName,
              true,
            ),
          );
        }

        const row = await tx.seminarBooking.update({
          where: { id },
          data: {
            ...(dto.guestId !== undefined ? { guestId: dto.guestId || null } : {}),
            ...(dto.clientName !== undefined ? { clientName: dto.clientName.trim() } : {}),
            ...(dto.clientPhone !== undefined ? { clientPhone: dto.clientPhone.trim() || null } : {}),
            ...(dto.billingNinea !== undefined ? { billingNinea: dto.billingNinea.trim() || null } : {}),
            ...(dto.subject !== undefined ? { subject: dto.subject.trim() || null } : {}),
            startDate: nextStartDate,
            endDate: nextEndDate,
            participantsCount: nextParticipants,
            coffeeBreak: nextCoffee,
            lunchOption: nextLunch,
            ...pricePatch,
          },
          include: { invoice: { select: { id: true, invoiceNumber: true } } },
        });

        await appendChainedAuditLog(tx, {
          userId: actor.userId || null,
          action: hasOverride ? 'SEMINAR_PRICE_OVERRIDE' : 'SEMINAR_BOOKING_UPDATED',
          entity: 'SeminarBooking',
          entityId: row.id,
          before: {
            clientName: existing.clientName,
            startDate: this.toDateIso(existing.startDate),
            endDate: this.toDateIso(existing.endDate),
            participantsCount: existing.participantsCount,
            coffeeBreak: existing.coffeeBreak,
            lunchOption: existing.lunchOption,
            totalFcfa: existing.totalFcfa,
          },
          after: {
            clientName: row.clientName,
            startDate: nextStartIso,
            endDate: nextEndIso,
            participantsCount: row.participantsCount,
            coffeeBreak: row.coffeeBreak,
            lunchOption: row.lunchOption,
            totalFcfa: row.totalFcfa,
            priceOverriddenByDirector: row.priceOverriddenByDirector,
            priceOverrideReason: row.priceOverrideReason,
          },
          ip: actor.ip || null,
        });

        return row;
      });

      return this.formatBooking(updated, this.canViewAmounts(actor.user));
    } catch (err: any) {
      if (err instanceof ConflictException || err instanceof BadRequestException || err instanceof ForbiddenException) {
        throw err;
      }
      if (this.isExclusionConstraintError(err)) {
        const conflict = await this.findOverlappingBooking(this.prisma, nextStartDate, nextEndDate, id);
        throw new ConflictException(
          conflict
            ? formatSeminarConflictMessage(
                this.toDateIso(conflict.startDate),
                this.toDateIso(conflict.endDate),
                conflict.clientName,
                true,
              )
            : formatSeminarConflictMessage(nextStartIso, nextEndIso, null, false),
        );
      }
      throw err;
    }
  }

  async confirm(id: string, actor: SeminarActorContext): Promise<SeminarBookingDto> {
    const existing = await this.prisma.seminarBooking.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Réservation de salle de séminaire introuvable.');
    }
    if (existing.status === SeminarBookingStatus.CANCELLED) {
      throw new BadRequestException('Impossible de confirmer une réservation annulée.');
    }
    if (existing.status === SeminarBookingStatus.CONFIRMED) {
      return this.findOne(id, actor.user);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.seminarBooking.update({
        where: { id },
        data: {
          status: SeminarBookingStatus.CONFIRMED,
          confirmedAt: new Date(),
          confirmedById: actor.userId || null,
          confirmedByName: actor.actorName || null,
        },
        include: { invoice: { select: { id: true, invoiceNumber: true } } },
      });

      await appendChainedAuditLog(tx, {
        userId: actor.userId || null,
        action: 'SEMINAR_BOOKING_CONFIRMED',
        entity: 'SeminarBooking',
        entityId: row.id,
        before: { status: existing.status },
        after: { status: row.status, confirmedByName: row.confirmedByName },
        ip: actor.ip || null,
      });

      return row;
    });

    return this.formatBooking(updated, this.canViewAmounts(actor.user));
  }

  async cancel(
    id: string,
    dto: CancelSeminarBookingDto,
    actor: SeminarActorContext,
  ): Promise<SeminarBookingDto> {
    const existing = await this.prisma.seminarBooking.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Réservation de salle de séminaire introuvable.');
    }
    if (existing.status === SeminarBookingStatus.CANCELLED) {
      throw new BadRequestException('Cette réservation est déjà annulée.');
    }
    if (existing.invoiceId) {
      throw new BadRequestException(
        'Une réservation déjà facturée ne peut pas être annulée ici (créez un avoir dans Facturation).',
      );
    }

    const reason = dto.reason.trim();
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.seminarBooking.update({
        where: { id },
        data: {
          status: SeminarBookingStatus.CANCELLED,
          cancellationReason: reason,
          cancelledAt: new Date(),
          cancelledById: actor.userId || null,
          cancelledByName: actor.actorName || null,
        },
        include: { invoice: { select: { id: true, invoiceNumber: true } } },
      });

      await appendChainedAuditLog(tx, {
        userId: actor.userId || null,
        action: 'SEMINAR_BOOKING_CANCELLED',
        entity: 'SeminarBooking',
        entityId: row.id,
        before: { status: existing.status },
        after: { status: row.status, cancellationReason: reason },
        ip: actor.ip || null,
      });

      return row;
    });

    return this.formatBooking(updated, this.canViewAmounts(actor.user));
  }
}

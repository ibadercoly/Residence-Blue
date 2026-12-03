import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import PDFDocument from 'pdfkit';
import * as ExcelJS from 'exceljs';
import { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { RoomEventsService } from '../rooms/room-events.service';
import { appendChainedAuditLog } from '../common/audit/audit.service';
import { drawCircularOfficialLogo } from '../common/pdf-logo.helper';
import {
  ArchivesQueryDto,
  CheckoutInvoiceDto,
  CounterQueryDto,
  CreateCreditNoteDto,
  CreateInvoiceDto,
  CreateInvoiceLineDto,
  CreatePaymentDto,
  ReversePaymentDto,
  RoomRestaurantChargeDto,
  UpdateDiscountDto,
} from './dto/billing.dto';
import {
  InvoiceDocumentType,
  InvoiceStatus,
  PaymentMethod,
  Prisma,
  ReservationStatus,
  RoomStatus,
} from '@prisma/client';
import {
  BillingArchivesResponse,
  BillingCounterResponse,
  BillingLineCategory,
  BillingNoteDetail,
  BillingPaymentMethod,
  BillingSummaryCard,
  numberToFrenchWordsFcfa,
} from '@residence-blue/shared';
import { sanitizeSpreadsheetCell } from '../common/utils/spreadsheet.util';
import {
  formatDakarDateFr,
  formatDakarDateTimeFr,
  formatDakarTimeFr,
  formatFcfaPdf,
  pdfSafeText,
} from '../common/utils/dakar-format.util';
import {
  ensureStayNoteForReservationInTx,
  lockInvoiceForUpdate,
} from './billing-totals.helper';
import {
  buildArchivesWhere,
  buildBillingOrderBy,
  buildCounterWhere,
  formatSummaryCardRow,
  getUtcDayBounds,
  resolveInvoiceDisplayNumber,
} from './billing-queries.helper';

export interface BillingActorContext {
  actorRole: string;
  actorName: string;
  actorId?: string;
  ip?: string;
  idempotencyKey?: string;
  overrideServiceRatePercent?: number;
}

const METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Espèces',
  ORANGE_MONEY: 'Orange Money',
  WAVE: 'Wave',
  CARD: 'Carte',
  BANK_TRANSFER: 'Virement',
};

const CATEGORY_LABELS: Record<BillingLineCategory, string> = {
  HEBERGEMENT: 'Hébergement',
  RESTAURANT: 'Restaurant',
  PISCINE: 'Piscine',
  BLANCHISSERIE: 'Blanchisserie',
  AUTRES: 'Autres',
};

@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly roomEvents?: RoomEventsService,
  ) {}

  private isUuid(val?: string | null): boolean {
    return !!val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());
  }

  private normalizePaymentMethod(raw: string): PaymentMethod {
    const upper = (raw || 'CASH').toUpperCase();
    if (upper === 'WAVE') return PaymentMethod.WAVE;
    if (upper === 'ORANGE_MONEY' || upper === 'OM') return PaymentMethod.ORANGE_MONEY;
    if (upper === 'CARD' || upper === 'CARTE' || upper === 'CARTE_TPE') return PaymentMethod.CARD;
    if (upper === 'BANK_TRANSFER' || upper === 'VIREMENT') return PaymentMethod.BANK_TRANSFER;
    return PaymentMethod.CASH;
  }

  private normalizeCategory(raw?: string | null): BillingLineCategory {
    const upper = (raw || 'HEBERGEMENT').toUpperCase();
    if (upper === 'HEBERGEMENT' || upper === 'ROOM') return 'HEBERGEMENT';
    if (upper === 'RESTAURANT') return 'RESTAURANT';
    if (upper === 'PISCINE' || upper === 'POOL') return 'PISCINE';
    if (upper === 'BLANCHISSERIE' || upper === 'HOUSEKEEPING') return 'BLANCHISSERIE';
    return 'AUTRES';
  }

  private assertNoCardPan(transactionRef?: string | null): void {
    if (!transactionRef) return;
    const compact = transactionRef.replace(/[\s-]/g, '');
    if (/^\d{13,19}$/.test(compact)) {
      throw new BadRequestException(
        'Aucun numéro de carte bancaire ne doit être saisi dans la référence de transaction.',
      );
    }
  }

  private async getHotelSettings(tx: Prisma.TransactionClient | PrismaService = this.prisma) {
    let settings = await tx.hotelSetting.findUnique({ where: { id: 'default' } });
    if (!settings) {
      settings = await tx.hotelSetting.create({ data: { id: 'default' } });
    }
    return settings;
  }

  /**
   * Retourne l'année civile en cours dans le fuseau officiel du Sénégal (Africa/Dakar),
   * indépendamment du fuseau horaire configuré sur le serveur.
   */
  getDakarYear(reference: Date = new Date()): number {
    const yearStr = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Dakar',
      year: 'numeric',
    }).format(reference);
    return Number(yearStr);
  }

  /**
   * Calcule la taxe de séjour en entiers FCFA selon le paramétrage hôtel
   * (adultes seuls par défaut, ou adultes + enfants si tourismTaxIncludesChildren = true).
   */
  computeTourismTaxFcfa(params: {
    ratePerNightPerPerson: number;
    adultsCount: number;
    childrenCount: number;
    nights: number;
    includesChildren: boolean;
    overrideFcfa?: number | null;
  }): { taxablePersons: number; quantity: number; amountFcfa: number } {
    const safeNights = Math.max(1, Math.round(params.nights || 1));
    const safeAdults = Math.max(0, Math.round(params.adultsCount || 0));
    const safeChildren = Math.max(0, Math.round(params.childrenCount || 0));
    const taxablePersons = params.includesChildren ? safeAdults + safeChildren : safeAdults;
    const quantity = taxablePersons * safeNights;

    if (params.overrideFcfa && params.overrideFcfa > 0) {
      return {
        taxablePersons,
        quantity,
        amountFcfa: Math.round(params.overrideFcfa),
      };
    }

    const safeRate = Math.max(0, Math.round(params.ratePerNightPerPerson || 0));
    return {
      taxablePersons,
      quantity,
      amountFcfa: Math.max(0, safeRate * quantity),
    };
  }

  /**
   * Calcule les totaux strictement en entiers FCFA selon les taux lus des Paramètres.
   * Règle d'arrondi : arithmétique demi-supérieur (Math.round) ; la TVA est toujours
   * calculée par différence exacte (TTC − HT − service) pour garantir zéro écart au franc près.
   */
  computeInvoiceTotals(params: {
    lines: Array<{ category?: string | null; totalPriceFcfa: number }>;
    discountFcfa: number;
    depositFcfa: number;
    paidAmountFcfa: number;
    vatRatePercent: number;
    serviceRatePercent: number;
    isCreditNote?: boolean;
  }) {
    const vatRate = Math.max(0, Math.round(params.vatRatePercent || 0));
    const serviceRate = Math.max(0, Math.round(params.serviceRatePercent || 0));

    if (params.isCreditNote) {
      const signedSum = params.lines.reduce((s, l) => s + l.totalPriceFcfa, 0);
      const absTotal = Math.abs(signedSum);
      const absHt =
        vatRate > 0 ? Math.round((absTotal * 100) / (100 + vatRate)) : absTotal;
      const absService =
        serviceRate > 0 ? Math.round((absHt * serviceRate) / 100) : 0;
      const absBaseWithService = absHt + absService;
      const absTtcTarget =
        serviceRate > 0
          ? vatRate > 0
            ? Math.round((absBaseWithService * (100 + vatRate)) / 100)
            : absBaseWithService
          : absTotal;
      const absVat = vatRate > 0 ? absTtcTarget - absBaseWithService : 0;
      return {
        grossLinesFcfa: signedSum,
        subtotalHtFcfa: -absHt,
        serviceAmountFcfa: -absService,
        vatAmountFcfa: -absVat,
        tourismTaxFcfa: 0,
        totalFcfa: -(absHt + absService + absVat),
        balanceFcfa: 0,
        status: InvoiceStatus.PAID,
      };
    }

    const tourismTaxFcfa = params.lines
      .filter((l) => (l.category || '').toUpperCase() === 'TAX')
      .reduce((acc, l) => acc + l.totalPriceFcfa, 0);

    const grossLinesFcfa = params.lines
      .filter((l) => (l.category || '').toUpperCase() !== 'TAX')
      .reduce((acc, l) => acc + l.totalPriceFcfa, 0);

    const safeDiscount = Math.max(0, Math.min(Math.round(params.discountFcfa || 0), grossLinesFcfa));
    const netPrestations = Math.max(0, grossLinesFcfa - safeDiscount);

    const subtotalHtFcfa =
      vatRate > 0 ? Math.round((netPrestations * 100) / (100 + vatRate)) : netPrestations;

    const serviceAmountFcfa =
      serviceRate > 0 ? Math.round((subtotalHtFcfa * serviceRate) / 100) : 0;

    const baseWithService = subtotalHtFcfa + serviceAmountFcfa;
    const totalPrestationsTtc =
      serviceRate > 0
        ? vatRate > 0
          ? Math.round((baseWithService * (100 + vatRate)) / 100)
          : baseWithService
        : netPrestations;

    // Différence exacte TTC − base HT (+ service) : garantit subtotal + service + vat === totalPrestationsTtc
    const vatAmountFcfa = vatRate > 0 ? totalPrestationsTtc - baseWithService : 0;

    const totalFcfa = subtotalHtFcfa + serviceAmountFcfa + vatAmountFcfa + tourismTaxFcfa;
    const settledTotal = Math.max(0, Math.round(params.depositFcfa || 0) + Math.round(params.paidAmountFcfa || 0));
    const balanceFcfa = Math.max(0, totalFcfa - settledTotal);

    const status =
      balanceFcfa === 0 && totalFcfa > 0
        ? InvoiceStatus.PAID
        : settledTotal > 0
          ? InvoiceStatus.PARTIAL
          : InvoiceStatus.OPEN;

    return {
      grossLinesFcfa,
      discountFcfa: safeDiscount,
      subtotalHtFcfa,
      serviceAmountFcfa,
      vatAmountFcfa,
      tourismTaxFcfa,
      totalFcfa,
      balanceFcfa,
      status,
    };
  }

  private checkDiscountThreshold(
    grossLinesFcfa: number,
    discountFcfa: number,
    thresholdPercent: number | null,
    actorRole: string,
  ): void {
    if (discountFcfa <= 0) return;
    if (discountFcfa > grossLinesFcfa) {
      throw new BadRequestException('La remise ne peut pas dépasser le montant des prestations.');
    }
    if (actorRole === 'DIRECTION') return;

    const effectiveThreshold = thresholdPercent ?? 0;
    const maxAllowedFcfa = Math.floor((grossLinesFcfa * effectiveThreshold) / 100);
    if (discountFcfa > maxAllowedFcfa) {
      throw new ForbiddenException(
        `Remise supérieure au seuil autorisé (${effectiveThreshold} %, soit max ${maxAllowedFcfa} FCFA) : réservée à la DIRECTION.`,
      );
    }
  }

  /**
   * Numérotation séquentielle sans trou avec verrou PostgreSQL dans la transaction :
   * FA-AAAA-NNNN pour les factures, AV-AAAA-NNNN pour les avoirs.
   */
  async nextSequenceNumber(
    tx: Prisma.TransactionClient,
    docType: 'FA' | 'AV',
    referenceDate: Date = new Date(),
  ): Promise<string> {
    const year = this.getDakarYear(referenceDate);
    const key = `${docType}-${year}`;
    const rows = await tx.$queryRaw<Array<{ last_seq: number }>>`
      INSERT INTO "invoice_sequences" ("id", "doc_type", "year", "last_seq")
      VALUES (${key}, ${docType}, ${year}, 1)
      ON CONFLICT ("id") DO UPDATE
      SET "last_seq" = "invoice_sequences"."last_seq" + 1
      RETURNING "last_seq"
    `;
    const seq = rows[0]?.last_seq ?? 1;
    return `${docType}-${year}-${String(seq).padStart(4, '0')}`;
  }

  private async recalculateAndPersist(
    tx: Prisma.TransactionClient,
    invoiceId: string,
    overrideDiscountFcfa?: number,
  ) {
    const inv = await tx.invoice.findUnique({
      where: { id: invoiceId },
      include: { lines: true, payments: true },
    });
    if (!inv) {
      throw new NotFoundException(`Facture "${invoiceId}" introuvable.`);
    }

    const settings = await this.getHotelSettings(tx);
    const vatRatePercent = settings.vatRatePercent ?? 0;
    const serviceRatePercent = settings.serviceRatePercent ?? 0;

    const paidAmountFcfa = inv.payments.reduce((acc, p) => acc + p.amountFcfa, 0);
    const discountFcfa =
      overrideDiscountFcfa !== undefined ? overrideDiscountFcfa : inv.discountFcfa;

    const computed = this.computeInvoiceTotals({
      lines: inv.lines,
      discountFcfa,
      depositFcfa: inv.depositFcfa,
      paidAmountFcfa,
      vatRatePercent,
      serviceRatePercent,
      isCreditNote: inv.documentType === InvoiceDocumentType.CREDIT_NOTE,
    });

    const isCancelled = inv.status === InvoiceStatus.CANCELLED;
    const nextStatus = isCancelled ? InvoiceStatus.CANCELLED : computed.status;

    return tx.invoice.update({
      where: { id: invoiceId },
      data: {
        discountFcfa: computed.discountFcfa ?? discountFcfa,
        vatRatePercent,
        serviceRatePercent,
        subtotalHtFcfa: computed.subtotalHtFcfa,
        serviceAmountFcfa: computed.serviceAmountFcfa,
        vatAmountFcfa: computed.vatAmountFcfa,
        tourismTaxFcfa: computed.tourismTaxFcfa,
        totalFcfa: computed.totalFcfa,
        paidAmountFcfa,
        balanceFcfa: computed.balanceFcfa,
        status: nextStatus,
        settledAt:
          nextStatus === InvoiceStatus.PAID ? inv.settledAt || new Date() : null,
      },
      include: this.detailInclude,
    });
  }

  private readonly detailInclude = {
    lines: { orderBy: { createdAt: 'asc' as const } },
    payments: {
      orderBy: { paidAt: 'desc' as const },
      include: { receivedBy: true },
    },
    guest: true,
    room: true,
    reservation: true,
    parentInvoice: true,
    creditNotes: { orderBy: { issuedAt: 'desc' as const } },
  };

  /**
   * BUG-001 / BUG-015 : Synchronise automatiquement vers leurs notes ouvertes :
   * - les réservations actives/en séjour qui n'ont pas encore de note OU dont la note ouverte
   *   ne contient pas encore la ligne HEBERGEMENT (ex. créée par un ROOM_CHARGE préalable)
   * - les commandes restaurant facturées sur la chambre non encore rattachées à une ligne de facture
   */
  private async syncOpenStayNotesAndRoomOrders(): Promise<void> {
    const settings = await this.getHotelSettings();
    const vatRatePercent = settings.vatRatePercent ?? 0;
    const serviceRatePercent = settings.serviceRatePercent ?? 0;

    // 1. Garantir une note complète (HEBERGEMENT + TAX) pour chaque réservation active/en séjour
    const activeReservations = await this.prisma.reservation.findMany({
      where: {
        status: {
          in: [ReservationStatus.CONFIRMED, ReservationStatus.CHECKED_IN],
        },
        OR: [
          {
            invoices: {
              none: {
                documentType: InvoiceDocumentType.INVOICE,
                status: { not: InvoiceStatus.CANCELLED },
              },
            },
          },
          {
            invoices: {
              some: {
                documentType: InvoiceDocumentType.INVOICE,
                isIssued: false,
                status: { not: InvoiceStatus.CANCELLED },
                lines: { none: { category: 'HEBERGEMENT' } },
              },
            },
          },
        ],
      },
      select: { id: true },
    });

    for (const res of activeReservations) {
      await this.prisma.$transaction(
        async (tx) => {
          await ensureStayNoteForReservationInTx(tx, res.id);
        },
        { maxWait: 10000, timeout: 15000 },
      );
    }

    // 2. Rattacher automatiquement les commandes Restaurant sur chambre sans invoiceId
    const unlinkedRoomOrders = await this.prisma.restaurantOrder.findMany({
      where: {
        destinationType: 'ROOM',
        invoiceId: null,
        status: { not: 'CANCELLED' },
        OR: [{ roomId: { not: null } }, { reservationId: { not: null } }],
      },
      include: { lines: true, room: true },
    });

    for (const ord of unlinkedRoomOrders) {
      await this.prisma.$transaction(async (tx) => {
        let resolvedResId = ord.reservationId || null;
        if (!resolvedResId && ord.roomId) {
          const activeRes = await tx.reservation.findFirst({
            where: {
              roomId: ord.roomId,
              status: ReservationStatus.CHECKED_IN,
            },
            orderBy: { createdAt: 'desc' },
            select: { id: true },
          });
          resolvedResId = activeRes?.id || null;
        }

        let targetInvoice: { id: string } | null = null;
        if (resolvedResId) {
          targetInvoice = await ensureStayNoteForReservationInTx(tx, resolvedResId);
        } else if (ord.roomId) {
          targetInvoice = await tx.invoice.findFirst({
            where: {
              isIssued: false,
              documentType: InvoiceDocumentType.INVOICE,
              status: { not: InvoiceStatus.CANCELLED },
              roomId: ord.roomId,
            },
            orderBy: { createdAt: 'desc' },
            select: { id: true },
          });
          if (!targetInvoice) {
            targetInvoice = await tx.invoice.create({
              data: {
                invoiceNumber: null,
                isIssued: false,
                documentType: InvoiceDocumentType.INVOICE,
                roomId: ord.roomId,
                vatRatePercent,
                serviceRatePercent,
                status: InvoiceStatus.OPEN,
              },
              select: { id: true },
            });
          }
        }

        if (targetInvoice) {
          const invoiceId = targetInvoice.id;
          await lockInvoiceForUpdate(tx, invoiceId);
          const alreadyLinked = await tx.invoiceLine.count({
            where: { invoiceId, sourceOrderId: ord.id },
          });
          if (alreadyLinked === 0) {
            for (const l of ord.lines) {
              await tx.invoiceLine.create({
                data: {
                  invoiceId,
                  dateLabel: formatDakarDateFr(ord.createdAt),
                  description: `${l.name} (${ord.ticketNumber})`,
                  subDescription: `Restaurant • ${ord.serverName}`,
                  category: 'RESTAURANT',
                  quantity: l.quantity,
                  quantityLabel: `${l.quantity}`,
                  unitPriceFcfa: l.unitPriceFcfa,
                  totalPriceFcfa: l.totalPriceFcfa,
                  isSystem: true,
                  sourceOrderId: ord.id,
                },
              });
            }
            await tx.restaurantOrder.update({
              where: { id: ord.id },
              data: { invoiceId },
            });
            await this.recalculateAndPersist(tx, invoiceId);
          }
        }
      });
    }
  }

  private async formatDetail(inv: any): Promise<BillingNoteDetail> {
    const settings = await this.getHotelSettings();
    const reversedIds = new Set<string>(
      (inv.payments || [])
        .filter((p: any) => p.isReversal && p.reversedPaymentId)
        .map((p: any) => p.reversedPaymentId),
    );

    const startIso = inv.reservation?.checkInDate
      ? new Date(inv.reservation.checkInDate).toISOString().slice(0, 10)
      : null;
    const endIso = inv.reservation?.checkOutDate
      ? new Date(inv.reservation.checkOutDate).toISOString().slice(0, 10)
      : null;
    const stayLabel =
      startIso && endIso
        ? `${formatDakarDateFr(startIso)} → ${formatDakarDateFr(endIso)}`
        : `Créée le ${formatDakarDateFr(inv.createdAt)}`;

    return {
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      displayNumber: resolveInvoiceDisplayNumber(inv),
      documentType: inv.documentType,
      isIssued: inv.isIssued,
      status: inv.status,
      reservationId: inv.reservationId,
      reservationStatus: inv.reservation?.status || null,
      guestId: inv.guestId,
      guestName: inv.guest?.fullName || inv.billingCompanyName || 'Client de passage',
      phone: inv.guest?.phone || '',
      roomId: inv.roomId,
      roomNumber: inv.room?.number || '—',
      roomCategory: inv.room?.category || 'Standard',
      stayStartDate: startIso,
      stayEndDate: endIso,
      stayLabel,
      nights: inv.reservation?.nights ?? 1,
      adultsCount: inv.reservation?.adultsCount ?? 1,
      lines: (inv.lines || []).map((l: any) => ({
        id: l.id,
        dateLabel: l.dateLabel || formatDakarDateFr(l.createdAt),
        description: l.description,
        subDescription: l.subDescription || '',
        category: this.normalizeCategory(l.category),
        rawCategory: l.category,
        quantity: l.quantity,
        unitPriceFcfa: l.unitPriceFcfa,
        totalPriceFcfa: l.totalPriceFcfa,
        isSystem: !!l.isSystem,
      })),
      subtotalHtFcfa: inv.subtotalHtFcfa,
      discountFcfa: inv.discountFcfa || 0,
      serviceRatePercent: inv.serviceRatePercent ?? (settings.serviceRatePercent ?? 0),
      serviceAmountFcfa: inv.serviceAmountFcfa || 0,
      vatRatePercent: inv.vatRatePercent ?? (settings.vatRatePercent ?? 0),
      vatAmountFcfa: inv.vatAmountFcfa,
      tourismTaxFcfa: inv.tourismTaxFcfa,
      totalFcfa: inv.totalFcfa,
      depositFcfa: inv.depositFcfa,
      paidAmountFcfa: inv.paidAmountFcfa,
      balanceFcfa: inv.balanceFcfa,
      totalInWordsFr: numberToFrenchWordsFcfa(inv.totalFcfa),
      payments: (inv.payments || []).map((p: any) => ({
        id: p.id,
        method: p.method as BillingPaymentMethod,
        methodLabel: METHOD_LABELS[p.method as PaymentMethod] || p.method,
        amountFcfa: p.amountFcfa,
        transactionRef: p.transactionRef,
        receivedByName: p.receivedBy?.fullName || p.receivedByName || 'Réception',
        paidAt: new Date(p.paidAt).toISOString(),
        isReversal: !!p.isReversal,
        reversedPaymentId: p.reversedPaymentId || null,
        reversalReason: p.reversalReason || null,
        alreadyReversed: reversedIds.has(p.id),
      })),
      parentInvoiceId: inv.parentInvoiceId || null,
      parentInvoiceNumber: inv.parentInvoice?.invoiceNumber || null,
      creditNotes: (inv.creditNotes || []).map((cn: any) => ({
        id: cn.id,
        invoiceNumber: cn.invoiceNumber,
        totalFcfa: cn.totalFcfa,
        reason: cn.reason,
        issuedAt: new Date(cn.issuedAt).toISOString(),
      })),
      reason: inv.reason || null,
      forcedCheckout: !!inv.forcedCheckout,
      forcedCheckoutReason: inv.forcedCheckoutReason || null,
      settings: {
        vatRatePercent: settings.vatRatePercent ?? null,
        serviceRatePercent: settings.serviceRatePercent ?? null,
        tourismTaxPerNightPerPerson: settings.tourismTaxPerNightPerPerson ?? null,
        discountThresholdPercent: settings.discountThresholdPercent ?? null,
      },
      canCheckout: inv.documentType === InvoiceDocumentType.INVOICE && inv.balanceFcfa === 0 && inv.status !== InvoiceStatus.CANCELLED,
      issuedAt: new Date(inv.issuedAt).toISOString(),
      settledAt: inv.settledAt ? new Date(inv.settledAt).toISOString() : null,
    };
  }

  private readonly listSelect = {
    id: true,
    invoiceNumber: true,
    documentType: true,
    isIssued: true,
    status: true,
    guestId: true,
    billingCompanyName: true,
    totalFcfa: true,
    depositFcfa: true,
    paidAmountFcfa: true,
    balanceFcfa: true,
    parentInvoiceId: true,
    createdAt: true,
    issuedAt: true,
    updatedAt: true,
    guest: { select: { id: true, fullName: true } },
    room: { select: { number: true } },
    reservation: { select: { checkInDate: true, checkOutDate: true } },
  };

  async getCounterSummary(query: CounterQueryDto): Promise<BillingCounterResponse> {
    const limit = Math.min(50, Math.max(1, query.limit ?? 50));
    const offset = Math.max(0, query.offset ?? 0);
    if (offset === 0) {
      await this.syncOpenStayNotesAndRoomOrders();
    }

    const bounds = getUtcDayBounds();
    const where = buildCounterWhere(query, bounds);
    const orderBy = buildBillingOrderBy(query.sortBy, query.sortOrder);

    const [rows, total, unpaidAgg, departuresTodayToSettleCount, todayPayments] = await Promise.all([
      this.prisma.invoice.findMany({
        where,
        select: this.listSelect,
        orderBy,
        skip: offset,
        take: limit,
      }),
      this.prisma.invoice.count({ where }),
      this.prisma.invoice.aggregate({
        where: {
          documentType: InvoiceDocumentType.INVOICE,
          isIssued: false,
          status: { in: [InvoiceStatus.OPEN, InvoiceStatus.PARTIAL] },
          balanceFcfa: { gt: 0 },
        },
        _sum: { balanceFcfa: true },
        _count: { _all: true },
      }),
      this.prisma.invoice.count({
        where: {
          documentType: InvoiceDocumentType.INVOICE,
          isIssued: false,
          status: { in: [InvoiceStatus.OPEN, InvoiceStatus.PARTIAL] },
          balanceFcfa: { gt: 0 },
          reservation: {
            checkOutDate: { gte: bounds.startOfDay, lt: bounds.endOfDay },
            status: { notIn: [ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW] },
          },
        },
      }),
      this.prisma.payment.findMany({
        where: {
          paidAt: { gte: bounds.startOfDay, lt: bounds.endOfDay },
          invoice: { status: { not: InvoiceStatus.CANCELLED } },
        },
        select: { method: true, amountFcfa: true },
      }),
    ]);

    const byMethod = {
      CASH: 0,
      ORANGE_MONEY: 0,
      WAVE: 0,
      CARD: 0,
      BANK_TRANSFER: 0,
    };

    for (const p of todayPayments) {
      byMethod[p.method] = (byMethod[p.method] || 0) + p.amountFcfa;
    }

    const totalTodayFcfa =
      byMethod.CASH + byMethod.ORANGE_MONEY + byMethod.WAVE + byMethod.CARD + byMethod.BANK_TRANSFER;

    const items: BillingSummaryCard[] = rows.map((inv) => formatSummaryCardRow(inv, bounds));

    return {
      kpis: {
        toCollectFcfa: unpaidAgg._sum.balanceFcfa ?? 0,
        collectedTodayFcfa: totalTodayFcfa,
        unpaidCount: unpaidAgg._count._all ?? 0,
        departuresTodayToSettleCount,
      },
      dailyCash: {
        dateIso: bounds.todayIso,
        totalTodayFcfa,
        byMethod,
      },
      page: {
        items,
        total,
        offset,
        limit,
        hasMore: offset + items.length < total,
      },
    };
  }

  async getArchives(query: ArchivesQueryDto): Promise<BillingArchivesResponse> {
    const limit = Math.min(50, Math.max(1, query.limit ?? 50));
    const offset = Math.max(0, query.offset ?? 0);
    const bounds = getUtcDayBounds();
    const where = buildArchivesWhere(query);
    const orderBy = buildBillingOrderBy(query.sortBy, query.sortOrder);

    const [rows, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where,
        select: {
          ...this.listSelect,
          payments: {
            where: { isReversal: false },
            select: { method: true, isReversal: true },
          },
        },
        orderBy,
        skip: offset,
        take: limit,
      }),
      this.prisma.invoice.count({ where }),
    ]);

    const items: BillingSummaryCard[] = rows.map((inv) => formatSummaryCardRow(inv, bounds));
    return {
      page: {
        items,
        total,
        offset,
        limit,
        hasMore: offset + items.length < total,
      },
    };
  }

  async streamArchivesExport(
    query: ArchivesQueryDto,
    actor: BillingActorContext,
    res: Response,
  ): Promise<void> {
    const bounds = getUtcDayBounds();
    const where = buildArchivesWhere(query);
    const orderBy = buildBillingOrderBy(query.sortBy, query.sortOrder);

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="archives-facturation-${bounds.todayIso}.xlsx"`,
    );

    const ExcelJSClass: any = (ExcelJS as any).default || ExcelJS;
    const workbook = new ExcelJSClass.stream.xlsx.WorkbookWriter({
      stream: res,
      useStyles: true,
      useSharedStrings: true,
    });
    const sheet = workbook.addWorksheet('Archives');
    // BUG-024 : libellés UTF-8 français propres + pagination par lots sans coupure silencieuse à 2 000 lignes
    sheet.columns = [
      { header: 'Numéro / État', key: 'number', width: 20 },
      { header: 'Client', key: 'guest', width: 28 },
      { header: 'Chambre', key: 'room', width: 10 },
      { header: 'Séjour', key: 'stay', width: 24 },
      { header: 'Total FCFA', key: 'total', width: 14 },
      { header: 'Reste FCFA', key: 'balance', width: 14 },
      { header: 'Statut', key: 'status', width: 18 },
      { header: 'Modes règlement', key: 'methods', width: 24 },
    ];

    const BATCH_SIZE = 500;
    let skip = 0;
    let totalExported = 0;

    while (true) {
      const batch = await this.prisma.invoice.findMany({
        where,
        select: {
          ...this.listSelect,
          payments: {
            where: { isReversal: false },
            select: { method: true, isReversal: true },
          },
        },
        orderBy,
        skip,
        take: BATCH_SIZE,
      });

      if (batch.length === 0) break;

      for (const inv of batch) {
        const card = formatSummaryCardRow(inv, bounds);
        const statusLabel =
          card.documentType === 'CREDIT_NOTE'
            ? 'Avoir'
            : card.status === 'PAID'
              ? card.isIssued ? 'Émise' : 'Soldée à clôturer'
              : card.status === 'PARTIAL'
                ? 'Partielle'
                : card.status === 'CANCELLED'
                  ? 'Annulée'
                  : 'À régler';
        const methodsLabel = (card.paymentMethods || [])
          .map((m) => METHOD_LABELS[m as PaymentMethod] || m)
          .join(', ');
        sheet
          .addRow({
            number: sanitizeSpreadsheetCell(card.displayNumber),
            guest: sanitizeSpreadsheetCell(card.guestName),
            room: sanitizeSpreadsheetCell(card.roomNumber),
            stay: sanitizeSpreadsheetCell(card.stayLabel),
            total: card.totalFcfa,
            balance: card.balanceFcfa,
            status: sanitizeSpreadsheetCell(statusLabel),
            methods: sanitizeSpreadsheetCell(methodsLabel || '—'),
          })
          .commit();
        totalExported += 1;
      }

      if (batch.length < BATCH_SIZE) break;
      skip += BATCH_SIZE;
    }

    sheet.commit();
    await workbook.commit();

    await appendChainedAuditLog(this.prisma, {
      userId: actor.actorId || null,
      action: 'ARCHIVES_EXPORT',
      entity: 'Invoice',
      entityId: bounds.todayIso,
      ip: actor.ip || null,
      after: { count: totalExported, actorRole: actor.actorRole },
    });
  }

  async findAll() {
    await this.syncOpenStayNotesAndRoomOrders();
    const invoices = await this.prisma.invoice.findMany({
      include: this.detailInclude,
      orderBy: { issuedAt: 'desc' },
      take: 100,
    });
    return Promise.all(invoices.map((i) => this.formatDetail(i)));
  }

  async findOne(id: string): Promise<BillingNoteDetail> {
    if (!this.isUuid(id)) {
      throw new NotFoundException(`Facture "${id}" introuvable.`);
    }
    await this.syncOpenStayNotesAndRoomOrders();
    const inv = await this.prisma.invoice.findUnique({
      where: { id },
      include: this.detailInclude,
    });
    if (!inv) {
      throw new NotFoundException(`Facture "${id}" introuvable.`);
    }
    return this.formatDetail(inv);
  }

  async create(dto: CreateInvoiceDto, actor: BillingActorContext): Promise<BillingNoteDetail> {
    const settings = await this.getHotelSettings();
    let resolvedRoomId = this.isUuid(dto.roomId) ? dto.roomId!.trim() : null;
    if (!resolvedRoomId && dto.roomNumber) {
      const r = await this.prisma.room.findUnique({ where: { number: dto.roomNumber.trim() } });
      if (r) resolvedRoomId = r.id;
    }

    const linesInput = dto.lines || [];
    const preparedLines = await Promise.all(
      linesInput.map(async (l) => {
        const qty = Math.max(1, Math.round(l.quantity || 1));
        if (l.extraServiceId) {
          const svc = await this.prisma.extraServiceItem.findUnique({
            where: { id: l.extraServiceId },
          });
          if (!svc || !svc.isActive) {
            throw new NotFoundException('Prestation du catalogue introuvable ou inactive.');
          }
          const unit = svc.priceFcfa;
          const total = qty * unit;
          const unitPlural = qty > 1 ? `${svc.unitLabel}s` : svc.unitLabel;
          return {
            dateLabel: l.dateLabel || new Date().toLocaleDateString('fr-FR'),
            description: l.description?.trim() || svc.name,
            subDescription: l.subDescription?.trim() || `${qty} ${unitPlural} × ${unit} FCFA`,
            category: 'AUTRES',
            quantity: qty,
            quantityLabel: l.quantityLabel || `${qty} ${unitPlural}`,
            unitPriceFcfa: unit,
            totalPriceFcfa: total,
            isSystem: false,
          };
        }
        const desc = (l.description || '').trim();
        if (!desc) {
          throw new BadRequestException('Le libellé de la ligne est obligatoire.');
        }
        if (l.unitPriceFcfa === undefined || l.unitPriceFcfa === null) {
          throw new BadRequestException('Le prix unitaire en FCFA est obligatoire.');
        }
        const unit = Math.round(l.unitPriceFcfa);
        const total = qty * unit;
        return {
          dateLabel: l.dateLabel || formatDakarDateFr(new Date()),
          description: desc,
          subDescription: l.subDescription?.trim() || null,
          category: l.category === 'TAX' ? 'TAX' : this.normalizeCategory(l.category),
          quantity: qty,
          quantityLabel: l.quantityLabel || `${qty}`,
          unitPriceFcfa: unit,
          totalPriceFcfa: total,
          isSystem: false,
        };
      }),
    );

    const grossLines = preparedLines
      .filter((l) => l.category !== 'TAX')
      .reduce((acc, l) => acc + l.totalPriceFcfa, 0);
    const discountFcfa = Math.round(dto.discountFcfa || 0);
    this.checkDiscountThreshold(
      grossLines,
      discountFcfa,
      settings.discountThresholdPercent ?? null,
      actor.actorRole,
    );

    const depositFcfa = Math.round(dto.depositFcfa || 0);
    const effectiveServiceRate =
      actor.overrideServiceRatePercent !== undefined
        ? actor.overrideServiceRatePercent
        : settings.serviceRatePercent ?? 0;
    const computed = this.computeInvoiceTotals({
      lines: preparedLines,
      discountFcfa,
      depositFcfa,
      paidAmountFcfa: 0,
      vatRatePercent: settings.vatRatePercent ?? 0,
      serviceRatePercent: effectiveServiceRate,
    });

    const created = await this.prisma.$transaction(async (tx) => {
      const inv = await tx.invoice.create({
        data: {
          invoiceNumber: null,
          documentType: InvoiceDocumentType.INVOICE,
          isIssued: false,
          reservationId: this.isUuid(dto.reservationId) ? dto.reservationId!.trim() : null,
          guestId: this.isUuid(dto.guestId) ? dto.guestId!.trim() : null,
          roomId: resolvedRoomId,
          discountFcfa,
          vatRatePercent: settings.vatRatePercent ?? 0,
          serviceRatePercent: effectiveServiceRate,
          subtotalHtFcfa: computed.subtotalHtFcfa,
          serviceAmountFcfa: computed.serviceAmountFcfa,
          vatAmountFcfa: computed.vatAmountFcfa,
          tourismTaxFcfa: computed.tourismTaxFcfa,
          totalFcfa: computed.totalFcfa,
          depositFcfa,
          paidAmountFcfa: 0,
          balanceFcfa: computed.balanceFcfa,
          status: computed.status,
          settledAt: computed.status === InvoiceStatus.PAID ? new Date() : null,
          billingCompanyName: dto.billingCompanyName?.trim() || null,
          billingNinea: dto.billingNinea?.trim() || null,
          billingAddress: dto.billingAddress?.trim() || null,
          lines: { create: preparedLines },
        },
        include: this.detailInclude,
      });

      await appendChainedAuditLog(tx, {
        userId: actor.actorId || null,
        action: 'INVOICE_CREATE',
        entity: 'Invoice',
        entityId: inv.id,
        ip: actor.ip || null,
        after: {
          id: inv.id,
          totalFcfa: inv.totalFcfa,
          discountFcfa: inv.discountFcfa,
          actorRole: actor.actorRole,
        },
      });

      return inv;
    });

    return this.formatDetail(created);
  }

  async addRoomRestaurantCharge(
    roomNumber: string,
    dto: RoomRestaurantChargeDto,
    actor: BillingActorContext,
  ) {
    const room = await this.prisma.room.findUnique({ where: { number: roomNumber.trim() } });
    if (!room) {
      throw new NotFoundException(`Chambre ${roomNumber} introuvable.`);
    }

    await this.syncOpenStayNotesAndRoomOrders();

    let openNote = await this.prisma.invoice.findFirst({
      where: {
        roomId: room.id,
        isIssued: false,
        documentType: InvoiceDocumentType.INVOICE,
        status: { not: InvoiceStatus.CANCELLED },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!openNote) {
      const activeRes = await this.prisma.reservation.findFirst({
        where: {
          roomId: room.id,
          status: { in: [ReservationStatus.CHECKED_IN, ReservationStatus.CONFIRMED] },
        },
        orderBy: { status: 'desc' },
      });
      if (!activeRes) {
        throw new BadRequestException(
          `Aucun séjour actif sur la chambre ${room.number} pour imputer une consommation restaurant.`,
        );
      }
      const settings = await this.getHotelSettings();
      openNote = await this.prisma.invoice.create({
        data: {
          invoiceNumber: null,
          isIssued: false,
          documentType: InvoiceDocumentType.INVOICE,
          reservationId: activeRes.id,
          guestId: activeRes.guestId,
          roomId: room.id,
          vatRatePercent: settings.vatRatePercent ?? 0,
          serviceRatePercent: settings.serviceRatePercent ?? 0,
          status: InvoiceStatus.OPEN,
        },
      });
    }

    return this.addLine(
      openNote.id,
      {
        description: dto.description,
        category: 'RESTAURANT',
        quantity: dto.quantity ?? 1,
        unitPriceFcfa: dto.unitPriceFcfa,
        dateLabel: dto.dateLabel,
      },
      actor,
    );
  }

  async addLine(id: string, dto: CreateInvoiceLineDto, actor: BillingActorContext) {
    if (!this.isUuid(id)) {
      throw new NotFoundException(`Note "${id}" introuvable.`);
    }
    const existing = await this.prisma.invoice.findUnique({
      where: { id },
      include: { lines: true, payments: true },
    });
    if (!existing) throw new NotFoundException(`Facture "${id}" introuvable.`);

    if (existing.isIssued) {
      throw new BadRequestException(
        'Une facture émise est immuable et ne peut pas être modifiée. Créez un avoir pour toute correction.',
      );
    }
    if (existing.status === InvoiceStatus.CANCELLED) {
      throw new BadRequestException("Impossible d'ajouter une ligne à une facture annulée.");
    }

    const qty = Math.max(1, Math.round(dto.quantity || 1));
    let requestedCat = dto.category ? this.normalizeCategory(dto.category) : 'RESTAURANT';
    let resolvedDescription = (dto.description || '').trim();
    let resolvedSubDescription = dto.subDescription?.trim() || null;
    let resolvedQuantityLabel = dto.quantityLabel || `${qty}`;
    let unit = dto.unitPriceFcfa !== undefined && dto.unitPriceFcfa !== null
      ? Math.round(dto.unitPriceFcfa)
      : 0;

    if (dto.extraServiceId) {
      const svc = await this.prisma.extraServiceItem.findUnique({
        where: { id: dto.extraServiceId },
      });
      if (!svc || !svc.isActive) {
        throw new NotFoundException('Prestation du catalogue introuvable ou inactive.');
      }
      requestedCat = 'AUTRES';
      resolvedDescription = resolvedDescription || svc.name;
      unit = svc.priceFcfa;
      const unitPlural = qty > 1 ? `${svc.unitLabel}s` : svc.unitLabel;
      resolvedQuantityLabel = dto.quantityLabel || `${qty} ${unitPlural}`;
      resolvedSubDescription =
        resolvedSubDescription || `${qty} ${unitPlural} × ${unit} FCFA`;
    } else {
      if (!resolvedDescription) {
        throw new BadRequestException('Le libellé de la ligne est obligatoire.');
      }
      if (dto.unitPriceFcfa === undefined || dto.unitPriceFcfa === null) {
        throw new BadRequestException('Le prix unitaire en FCFA est obligatoire.');
      }
    }

    if (actor.actorRole === 'RESTAURANT' && requestedCat !== 'RESTAURANT') {
      throw new ForbiddenException(
        'Le rôle RESTAURANT ne peut ajouter que des lignes de catégorie RESTAURANT.',
      );
    }

    const lineTotal = qty * unit;

    const updated = await this.prisma.$transaction(async (tx) => {
      const line = await tx.invoiceLine.create({
        data: {
          invoiceId: id,
          dateLabel: dto.dateLabel || new Date().toLocaleDateString('fr-FR'),
          description: resolvedDescription,
          subDescription: resolvedSubDescription,
          category: requestedCat,
          quantity: qty,
          quantityLabel: resolvedQuantityLabel,
          unitPriceFcfa: unit,
          totalPriceFcfa: lineTotal,
        },
      });

      const inv = await this.recalculateAndPersist(tx, id);

      await appendChainedAuditLog(tx, {
        userId: actor.actorId || null,
        action: 'INVOICE_LINE_ADD',
        entity: 'InvoiceLine',
        entityId: line.id,
        ip: actor.ip || null,
        after: {
          invoiceId: id,
          category: requestedCat,
          description: line.description,
          quantity: qty,
          unitPriceFcfa: unit,
          totalPriceFcfa: lineTotal,
          actorRole: actor.actorRole,
        },
      });

      return inv;
    });

    // RESTAURANT ne voit ni totaux généraux ni caisse
    if (actor.actorRole === 'RESTAURANT') {
      return {
        restrictedView: true,
        lineAdded: true,
        invoiceId: updated.id,
        roomNumber: updated.room?.number || null,
        category: requestedCat,
        description: resolvedDescription,
        quantity: qty,
        totalPriceFcfa: lineTotal,
      };
    }

    return this.formatDetail(updated);
  }

  async updateDiscount(
    id: string,
    dto: UpdateDiscountDto,
    actor: BillingActorContext,
  ): Promise<BillingNoteDetail> {
    if (!this.isUuid(id)) {
      throw new NotFoundException(`Facture "${id}" introuvable.`);
    }

    const discountFcfa = Math.round(dto.discountFcfa);

    const updated = await this.prisma.$transaction(async (tx) => {
      await lockInvoiceForUpdate(tx, id);
      const existing = await tx.invoice.findUnique({
        where: { id },
        include: { lines: true, payments: true },
      });
      if (!existing) throw new NotFoundException(`Facture "${id}" introuvable.`);
      if (existing.isIssued || existing.documentType === InvoiceDocumentType.CREDIT_NOTE) {
        throw new BadRequestException(
          'Une facture émise est immuable et sa remise ne peut plus être modifiée.',
        );
      }
      if (existing.status === InvoiceStatus.CANCELLED) {
        throw new BadRequestException(
          'Impossible de modifier la remise d’une facture annulée.',
        );
      }

      const settings = await this.getHotelSettings(tx);
      const grossLines = existing.lines
        .filter((l) => l.category.toUpperCase() !== 'TAX')
        .reduce((acc, l) => acc + l.totalPriceFcfa, 0);

      this.checkDiscountThreshold(
        grossLines,
        discountFcfa,
        settings.discountThresholdPercent ?? null,
        actor.actorRole,
      );

      // BUG-034 : interdire une remise rendant le total inférieur au montant déjà encaissé
      const paidAmountFcfa = existing.payments.reduce((acc, p) => acc + p.amountFcfa, 0);
      const settledTotal = Math.max(0, existing.depositFcfa + paidAmountFcfa);
      const preview = this.computeInvoiceTotals({
        lines: existing.lines,
        discountFcfa,
        depositFcfa: existing.depositFcfa,
        paidAmountFcfa,
        vatRatePercent: settings.vatRatePercent ?? 0,
        serviceRatePercent: settings.serviceRatePercent ?? 0,
      });
      if (preview.totalFcfa < settledTotal) {
        throw new BadRequestException(
          `Remise impossible : le nouveau total (${preview.totalFcfa} FCFA) serait inférieur au montant déjà encaissé (${settledTotal} FCFA).`,
        );
      }

      const inv = await this.recalculateAndPersist(tx, id, discountFcfa);
      await appendChainedAuditLog(tx, {
        userId: actor.actorId || null,
        action: 'INVOICE_DISCOUNT_UPDATE',
        entity: 'Invoice',
        entityId: id,
        ip: actor.ip || null,
        before: { discountFcfa: existing.discountFcfa },
        after: { discountFcfa, reason: dto.reason?.trim() || null, actorRole: actor.actorRole },
      });
      return inv;
    });

    return this.formatDetail(updated);
  }

  async addPayment(
    id: string,
    dto: CreatePaymentDto,
    actor: BillingActorContext,
  ): Promise<BillingNoteDetail> {
    if (!this.isUuid(id)) {
      throw new NotFoundException(`Facture "${id}" introuvable.`);
    }

    this.assertNoCardPan(dto.transactionRef);

    const idempotencyKey = actor.idempotencyKey?.trim();
    if (idempotencyKey) {
      const existingPayment = await this.prisma.payment.findUnique({
        where: { idempotencyKey },
      });
      if (existingPayment) {
        return this.findOne(existingPayment.invoiceId);
      }
    }

    const amount = Math.round(dto.amountFcfa);
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new BadRequestException('Le montant encaissé doit être un entier strictement positif.');
    }

    const method = this.normalizePaymentMethod(dto.method);

    try {
      const updated = await this.prisma.$transaction(
        async (tx) => {
          // BUG-015 : verrou exclusif FOR UPDATE pour empêcher tout double paiement concurrent
          await lockInvoiceForUpdate(tx, id);
          const existing = await tx.invoice.findUnique({
            where: { id },
            include: { payments: true, lines: true },
          });
          if (!existing) {
            throw new NotFoundException(`Facture "${id}" introuvable.`);
          }
          if (existing.documentType === InvoiceDocumentType.CREDIT_NOTE) {
            throw new BadRequestException("Impossible d'encaisser sur un avoir.");
          }
          if (existing.status === InvoiceStatus.CANCELLED) {
            throw new BadRequestException("Impossible d'encaisser sur une facture annulée.");
          }

          if (idempotencyKey) {
            const replay = await tx.payment.findUnique({ where: { idempotencyKey } });
            if (replay) {
              return tx.invoice.findUnique({ where: { id }, include: this.detailInclude });
            }
          }

          const alreadyPaid = existing.payments.reduce((acc, p) => acc + p.amountFcfa, 0);
          const currentBalance = Math.max(0, existing.totalFcfa - existing.depositFcfa - alreadyPaid);
          if (currentBalance <= 0) {
            throw new ConflictException('Cette note est déjà intégralement soldée.');
          }
          if (amount > currentBalance) {
            throw new BadRequestException(
              `Le montant encaissé (${amount} FCFA) dépasse le reste à payer (${currentBalance} FCFA).`,
            );
          }

          const payment = await tx.payment.create({
            data: {
              invoiceId: id,
              method,
              amountFcfa: amount,
              transactionRef: dto.transactionRef?.trim() || null,
              receivedById: actor.actorId || null,
              receivedByName: actor.actorName,
              idempotencyKey: idempotencyKey || null,
            },
          });

          const inv = await this.recalculateAndPersist(tx, id);

          await appendChainedAuditLog(tx, {
            userId: actor.actorId || null,
            action: 'PAYMENT_CREATE',
            entity: 'Payment',
            entityId: payment.id,
            ip: actor.ip || null,
            after: {
              invoiceId: id,
              method: payment.method,
              amountFcfa: payment.amountFcfa,
              transactionRef: payment.transactionRef,
              receivedByName: actor.actorName,
              remainingBalanceFcfa: inv.balanceFcfa,
            },
          });

          return inv;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 10000, timeout: 15000 },
      );

      return this.formatDetail(updated);
    } catch (err: any) {
      if (
        idempotencyKey &&
        (err?.code === 'P2002' || String(err?.message || '').includes('idempotency_key'))
      ) {
        return this.findOne(id);
      }
      if (err?.code === 'P2034') {
        throw new ConflictException('Conflit concurrent lors de l’encaissement, veuillez réessayer.');
      }
      throw err;
    }
  }

  async reversePayment(
    invoiceId: string,
    paymentId: string,
    dto: ReversePaymentDto,
    actor: BillingActorContext,
  ): Promise<BillingNoteDetail> {
    if (actor.actorRole !== 'DIRECTION') {
      throw new ForbiddenException("L'annulation d'un paiement par écriture inverse est réservée à la DIRECTION.");
    }
    if (!this.isUuid(invoiceId) || !this.isUuid(paymentId)) {
      throw new NotFoundException('Facture ou paiement introuvable.');
    }

    const updated = await this.prisma.$transaction(
      async (tx) => {
        // BUG-015 : verrou exclusif FOR UPDATE sur la facture parente contre double contre-passation
        await lockInvoiceForUpdate(tx, invoiceId);
        const original = await tx.payment.findUnique({ where: { id: paymentId } });
        if (!original || original.invoiceId !== invoiceId) {
          throw new NotFoundException(`Paiement "${paymentId}" introuvable sur cette facture.`);
        }
        if (original.isReversal || original.amountFcfa <= 0) {
          throw new BadRequestException("Impossible d'annuler une écriture d'annulation.");
        }

        const existingReversal = await tx.payment.findFirst({
          where: { reversedPaymentId: paymentId, isReversal: true },
        });
        if (existingReversal) {
          throw new ConflictException('Ce paiement a déjà fait l’objet d’une écriture inverse.');
        }

        const reversal = await tx.payment.create({
          data: {
            invoiceId,
            method: original.method,
            amountFcfa: -original.amountFcfa,
            transactionRef: original.transactionRef ? `ANNUL-${original.transactionRef}` : null,
            receivedById: actor.actorId || null,
            receivedByName: actor.actorName,
            isReversal: true,
            reversedPaymentId: original.id,
            reversalReason: dto.reason.trim(),
          },
        });

        const inv = await this.recalculateAndPersist(tx, invoiceId);

        await appendChainedAuditLog(tx, {
          userId: actor.actorId || null,
          action: 'PAYMENT_REVERSE',
          entity: 'Payment',
          entityId: reversal.id,
          ip: actor.ip || null,
          before: { originalPaymentId: original.id, amountFcfa: original.amountFcfa },
          after: {
            invoiceId,
            reversalAmountFcfa: reversal.amountFcfa,
            reason: dto.reason.trim(),
            balanceFcfa: inv.balanceFcfa,
          },
        });

        return inv;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 10000, timeout: 15000 },
    );

    return this.formatDetail(updated);
  }

  async checkoutAndIssue(
    id: string,
    dto: CheckoutInvoiceDto,
    actor: BillingActorContext,
  ): Promise<BillingNoteDetail> {
    if (!this.isUuid(id)) {
      throw new NotFoundException(`Facture "${id}" introuvable.`);
    }

    const updated = await this.prisma.$transaction(
      async (tx) => {
        // BUG-015 : verrou exclusif FOR UPDATE contre double émission et trous de numérotation FA
        await lockInvoiceForUpdate(tx, id);
        const inv = await tx.invoice.findUnique({
          where: { id },
          include: { reservation: true, room: true },
        });
        if (!inv) {
          throw new NotFoundException(`Facture "${id}" introuvable.`);
        }
        if (inv.documentType === InvoiceDocumentType.CREDIT_NOTE) {
          throw new BadRequestException("Un avoir ne peut pas déclencher de check-out.");
        }
        if (inv.status === InvoiceStatus.CANCELLED) {
          throw new BadRequestException("Impossible d'émettre une facture annulée.");
        }

        const hasBalance = inv.balanceFcfa > 0;
        if (hasBalance) {
          if (!dto.force) {
            throw new BadRequestException(
              `Check-out refusé : il reste ${inv.balanceFcfa} FCFA à régler sur cette note.`,
            );
          }
          if (actor.actorRole !== 'DIRECTION') {
            throw new ForbiddenException(
              'Le check-out forcé avec un reste à payer est réservé exclusivement à la DIRECTION.',
            );
          }
          if (!dto.reason || dto.reason.trim().length < 5) {
            throw new BadRequestException(
              'Un motif obligatoire (au moins 5 caractères) est requis pour un check-out forcé.',
            );
          }
        }

        let assignedNumber = inv.invoiceNumber;
        let issuedNow = false;
        if (!inv.isIssued || !assignedNumber) {
          assignedNumber = await this.nextSequenceNumber(tx, 'FA');
          issuedNow = true;
        }

        await tx.invoice.update({
          where: { id },
          data: {
            invoiceNumber: assignedNumber,
            isIssued: true,
            issuedAt: issuedNow ? new Date() : inv.issuedAt,
            forcedCheckout: hasBalance ? true : inv.forcedCheckout,
            forcedCheckoutReason: hasBalance ? dto.reason!.trim() : inv.forcedCheckoutReason,
          },
          include: this.detailInclude,
        });

        if (inv.reservationId && inv.reservation?.status !== ReservationStatus.CHECKED_OUT) {
          await tx.reservation.update({
            where: { id: inv.reservationId },
            data: {
              status: ReservationStatus.CHECKED_OUT,
              checkedOutAt: new Date(),
            },
          });
        }

        let roomBroadcast: {
          roomId: string;
          roomNumber: string;
          previousStatus: RoomStatus;
        } | null = null;
        if (inv.roomId) {
          const roomBefore = await tx.room.findUnique({
            where: { id: inv.roomId },
            select: { id: true, number: true, status: true },
          });
          await tx.room.update({
            where: { id: inv.roomId },
            data: { status: RoomStatus.CLEANING },
          });
          if (roomBefore) {
            roomBroadcast = {
              roomId: roomBefore.id,
              roomNumber: roomBefore.number,
              previousStatus: roomBefore.status,
            };
          }
        }

        await appendChainedAuditLog(tx, {
          userId: actor.actorId || null,
          action: hasBalance ? 'FORCED_CHECKOUT' : 'INVOICE_ISSUE',
          entity: 'Invoice',
          entityId: id,
          ip: actor.ip || null,
          after: {
            invoiceNumber: assignedNumber,
            reservationId: inv.reservationId,
            roomId: inv.roomId,
            balanceFcfa: inv.balanceFcfa,
            forcedCheckout: !!hasBalance,
            reason: dto.reason?.trim() || null,
            actorRole: actor.actorRole,
          },
        });

        const detail = await tx.invoice.findUnique({ where: { id }, include: this.detailInclude });
        return { detail, roomBroadcast };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 10000, timeout: 15000 },
    );

    if (updated.roomBroadcast) {
      this.roomEvents?.emitRoomStatus({
        roomId: updated.roomBroadcast.roomId,
        roomNumber: updated.roomBroadcast.roomNumber,
        status: RoomStatus.CLEANING as any,
        previousStatus: updated.roomBroadcast.previousStatus as any,
        reason: 'Check-out facturation — ménage requis',
      });
    }

    return this.formatDetail(updated.detail);
  }

  async createCreditNote(
    parentId: string,
    dto: CreateCreditNoteDto,
    actor: BillingActorContext,
  ): Promise<BillingNoteDetail> {
    if (!this.isUuid(parentId)) {
      throw new NotFoundException(`Facture "${parentId}" introuvable.`);
    }

    const creditNote = await this.prisma.$transaction(
      async (tx) => {
        // BUG-015 : verrou exclusif FOR UPDATE sur la facture parente contre double avoir concurrent
        await lockInvoiceForUpdate(tx, parentId);
        const parent = await tx.invoice.findUnique({
          where: { id: parentId },
          include: { creditNotes: true },
        });
        if (!parent) {
          throw new NotFoundException(`Facture "${parentId}" introuvable.`);
        }
        if (!parent.isIssued || parent.documentType !== InvoiceDocumentType.INVOICE) {
          throw new BadRequestException(
            'Un avoir ne peut être créé que sur une facture émise (FA-AAAA-NNNN).',
          );
        }

        const alreadyCreditedTotal = parent.creditNotes.reduce(
          (acc, cn) => acc + Math.abs(cn.totalFcfa),
          0,
        );
        const alreadyCreditedHt = parent.creditNotes.reduce(
          (acc, cn) => acc + Math.abs(cn.subtotalHtFcfa),
          0,
        );
        const alreadyCreditedService = parent.creditNotes.reduce(
          (acc, cn) => acc + Math.abs(cn.serviceAmountFcfa),
          0,
        );
        const alreadyCreditedVat = parent.creditNotes.reduce(
          (acc, cn) => acc + Math.abs(cn.vatAmountFcfa),
          0,
        );
        const alreadyCreditedTax = parent.creditNotes.reduce(
          (acc, cn) => acc + Math.abs(cn.tourismTaxFcfa),
          0,
        );

        const remainingCreditable = Math.max(0, parent.totalFcfa - alreadyCreditedTotal);
        if (remainingCreditable <= 0) {
          throw new BadRequestException('Cette facture a déjà fait l’objet d’un avoir total.');
        }

        const amount =
          dto.amountFcfa !== undefined ? Math.round(dto.amountFcfa) : remainingCreditable;
        if (amount <= 0 || amount > remainingCreditable) {
          throw new BadRequestException(
            `Le montant de l'avoir (${amount} FCFA) doit être compris entre 1 et ${remainingCreditable} FCFA.`,
          );
        }

        const creditNumber = await this.nextSequenceNumber(tx, 'AV');
        const settings = await this.getHotelSettings(tx);
        const vatRate = parent.vatRatePercent ?? (settings.vatRatePercent ?? 0);
        const serviceRate = parent.serviceRatePercent ?? (settings.serviceRatePercent ?? 0);

        // BUG-009 : ventilation exacte au prorata de la facture parente (HT, Service, TVA, Taxe de séjour).
        // Si l'avoir solde tout le montant créditable restant, net HT / Service / TVA / Taxe === exactement 0.
        const remHt = Math.max(0, parent.subtotalHtFcfa - alreadyCreditedHt);
        const remService = Math.max(0, parent.serviceAmountFcfa - alreadyCreditedService);
        const remVat = Math.max(0, parent.vatAmountFcfa - alreadyCreditedVat);
        const remTax = Math.max(0, parent.tourismTaxFcfa - alreadyCreditedTax);

        let cnHt = 0;
        let cnService = 0;
        let cnVat = 0;
        let cnTax = 0;

        if (amount === remainingCreditable) {
          cnHt = remHt;
          cnService = remService;
          cnVat = remVat;
          cnTax = remTax;
          const exactSum = cnHt + cnService + cnVat + cnTax;
          if (exactSum !== amount) {
            cnHt = Math.max(0, cnHt + (amount - exactSum));
          }
        } else {
          const denom = Math.max(1, parent.totalFcfa);
          cnTax = Math.min(remTax, Math.round((parent.tourismTaxFcfa * amount) / denom));
          cnService = Math.min(remService, Math.round((parent.serviceAmountFcfa * amount) / denom));
          cnHt = Math.min(remHt, Math.round((parent.subtotalHtFcfa * amount) / denom));
          cnVat = amount - cnHt - cnService - cnTax;
          if (cnVat < 0) {
            cnHt = Math.max(0, cnHt + cnVat);
            cnVat = 0;
          } else if (cnVat > remVat) {
            const overflow = cnVat - remVat;
            cnVat = remVat;
            cnHt = Math.min(remHt, cnHt + overflow);
          }
          const finalDiff = amount - (cnHt + cnService + cnVat + cnTax);
          if (finalDiff !== 0) {
            cnHt = Math.max(0, cnHt + finalDiff);
          }
        }

        const cnPrestationsTtc = cnHt + cnService + cnVat;
        const todayDakarLabel = formatDakarDateFr(new Date());
        const creditLines: Prisma.InvoiceLineCreateWithoutInvoiceInput[] = [];
        if (cnPrestationsTtc > 0 || cnTax === 0) {
          creditLines.push({
            dateLabel: todayDakarLabel,
            description: `Avoir sur facture ${parent.invoiceNumber} : ${dto.reason.trim()}`,
            category: 'AUTRES',
            quantity: 1,
            quantityLabel: '1',
            unitPriceFcfa: -cnPrestationsTtc,
            totalPriceFcfa: -cnPrestationsTtc,
            isSystem: true,
          });
        }
        if (cnTax > 0) {
          creditLines.push({
            dateLabel: todayDakarLabel,
            description: `Avoir taxe de séjour (${parent.invoiceNumber})`,
            category: 'TAX',
            quantity: 1,
            quantityLabel: '1',
            unitPriceFcfa: -cnTax,
            totalPriceFcfa: -cnTax,
            isSystem: true,
          });
        }

        const cn = await tx.invoice.create({
          data: {
            invoiceNumber: creditNumber,
            documentType: InvoiceDocumentType.CREDIT_NOTE,
            isIssued: true,
            parentInvoiceId: parent.id,
            reason: dto.reason.trim(),
            reservationId: parent.reservationId,
            guestId: parent.guestId,
            roomId: parent.roomId,
            vatRatePercent: vatRate,
            serviceRatePercent: serviceRate,
            subtotalHtFcfa: -cnHt,
            serviceAmountFcfa: -cnService,
            vatAmountFcfa: -cnVat,
            tourismTaxFcfa: -cnTax,
            totalFcfa: -amount,
            depositFcfa: 0,
            paidAmountFcfa: 0,
            balanceFcfa: 0,
            status: InvoiceStatus.PAID,
            settledAt: new Date(),
            lines: {
              create: creditLines,
            },
          },
          include: this.detailInclude,
        });

        await appendChainedAuditLog(tx, {
          userId: actor.actorId || null,
          action: 'CREDIT_NOTE_CREATE',
          entity: 'Invoice',
          entityId: cn.id,
          ip: actor.ip || null,
          after: {
            creditNumber,
            parentInvoiceId: parent.id,
            parentInvoiceNumber: parent.invoiceNumber,
            totalFcfa: cn.totalFcfa,
            reason: dto.reason.trim(),
            actorRole: actor.actorRole,
          },
        });

        return cn;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 10000, timeout: 15000 },
    );

    return this.formatDetail(creditNote);
  }

  async removeLine(id: string, lineId: string, actor: BillingActorContext): Promise<BillingNoteDetail> {
    if (!this.isUuid(id) || !this.isUuid(lineId)) {
      throw new NotFoundException('Note ou ligne introuvable.');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await lockInvoiceForUpdate(tx, id);
      const inv = await tx.invoice.findUnique({
        where: { id },
        include: { lines: true, payments: true },
      });
      if (!inv) throw new NotFoundException(`Facture "${id}" introuvable.`);
      if (inv.isIssued || inv.documentType === InvoiceDocumentType.CREDIT_NOTE) {
        throw new BadRequestException(
          'Une facture émise ou un avoir est immuable : impossible de supprimer une ligne.',
        );
      }
      if (inv.status === InvoiceStatus.CANCELLED) {
        throw new BadRequestException('Impossible de modifier une facture annulée.');
      }

      const line = inv.lines.find((l) => l.id === lineId);
      if (!line) throw new NotFoundException(`Ligne "${lineId}" introuvable.`);
      if (line.isSystem || (line.category || '').toUpperCase() === 'TAX') {
        throw new BadRequestException('Les lignes système (nuitées, taxes, restaurant auto) ne peuvent pas être supprimées.');
      }

      // BUG-034 : interdire la suppression d'une ligne rendant le total inférieur au déjà encaissé
      const settings = await this.getHotelSettings(tx);
      const paidAmountFcfa = inv.payments.reduce((acc, p) => acc + p.amountFcfa, 0);
      const settledTotal = Math.max(0, inv.depositFcfa + paidAmountFcfa);
      const remainingLines = inv.lines.filter((l) => l.id !== lineId);
      const preview = this.computeInvoiceTotals({
        lines: remainingLines,
        discountFcfa: inv.discountFcfa,
        depositFcfa: inv.depositFcfa,
        paidAmountFcfa,
        vatRatePercent: settings.vatRatePercent ?? 0,
        serviceRatePercent: settings.serviceRatePercent ?? 0,
      });
      if (preview.totalFcfa < settledTotal) {
        throw new BadRequestException(
          `Suppression impossible : le nouveau total (${preview.totalFcfa} FCFA) serait inférieur au montant déjà encaissé (${settledTotal} FCFA).`,
        );
      }

      await tx.invoiceLine.delete({ where: { id: lineId } });
      const recalculated = await this.recalculateAndPersist(tx, id);

      await appendChainedAuditLog(tx, {
        userId: actor.actorId || null,
        action: 'INVOICE_LINE_DELETE',
        entity: 'InvoiceLine',
        entityId: lineId,
        ip: actor.ip || null,
        before: { invoiceId: id, description: line.description, totalPriceFcfa: line.totalPriceFcfa },
        after: { invoiceId: id, newTotalFcfa: recalculated.totalFcfa },
      });

      return recalculated;
    });

    return this.formatDetail(updated);
  }

  async removeOrBlockIssued(id: string, actor: BillingActorContext) {
    if (!this.isUuid(id)) {
      throw new NotFoundException(`Facture "${id}" introuvable.`);
    }
    const existing = await this.prisma.invoice.findUnique({
      where: { id },
      include: { payments: true },
    });
    if (!existing) throw new NotFoundException(`Facture "${id}" introuvable.`);

    if (existing.isIssued) {
      throw new BadRequestException(
        'Une facture émise est immuable et ne peut pas être supprimée. Créez un avoir pour toute correction.',
      );
    }

    if (existing.payments.length > 0) {
      throw new BadRequestException(
        "Cette note comporte des paiements enregistrés : annulez-les par écriture inverse ou émettez un avoir.",
      );
    }

    // BUG-044 : éviter un crash 500 sur la contrainte FK Restrict de SeminarBooking
    const linkedSeminarCount = await this.prisma.seminarBooking.count({
      where: { invoiceId: id },
    });
    if (linkedSeminarCount > 0) {
      throw new BadRequestException(
        'Cette note est liée à une réservation de salle de séminaire et ne peut pas être supprimée directement.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await appendChainedAuditLog(tx, {
        userId: actor.actorId || null,
        action: 'INVOICE_DELETE',
        entity: 'Invoice',
        entityId: existing.id,
        ip: actor.ip || null,
        before: { id: existing.id, totalFcfa: existing.totalFcfa },
      });
      await tx.invoice.delete({ where: { id } });
    });

    return { deleted: true, id };
  }

  async streamInvoicePdf(
    id: string,
    actor: BillingActorContext,
    res: Response,
  ): Promise<void> {
    const detail = await this.findOne(id);
    const settings = await this.getHotelSettings();

    const safeNumber = (detail.invoiceNumber || `NOTE-OUVERTE-${detail.id.slice(0, 8)}`).replace(
      /[^a-zA-Z0-9_-]/g,
      '_',
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="facture-${safeNumber}.pdf"`);

    const doc = new PDFDocument({ margin: 40, size: 'A4' });
    doc.pipe(res);

    // Logo circulaire officiel (découpe strictement circulaire)
    const logoRendered = drawCircularOfficialLogo(doc, 40, 38, 48, settings.invoiceLogoPath);

    if (!logoRendered) {
      doc.save();
      doc.circle(64, 62, 22).fill('#00666f');
      doc.fillColor('#ffffff').fontSize(15).text('RB', 42, 55, { width: 44, align: 'center' });
      doc.restore();
    }

    // En-tête hôtel (Paramètres)
    doc.fillColor('#161d20').fontSize(16).text(settings.legalName || settings.hotelName, 98, 40);
    doc.fillColor('#3d494a').fontSize(9);
    doc.text(`${settings.fullAddress} • Tél : ${settings.supportPhone}`, 98, 60);
    doc.text(`NINEA : ${settings.ninea} • RCCM : ${settings.rccm}`, 98, 73);

    doc.moveDown(1.8);
    doc.strokeColor('#bdc9ca').lineWidth(1).moveTo(40, doc.y).lineTo(555, doc.y).stroke();
    doc.moveDown(0.8);

    // Titre document & client
    const docTitle =
      detail.documentType === 'CREDIT_NOTE'
        ? `AVOIR N° ${detail.displayNumber}`
        : detail.isIssued
          ? `FACTURE N° ${detail.displayNumber}`
          : `NOTE DE SÉJOUR OUVERTE (Proforma)`;

    doc.fillColor('#00666f').fontSize(14).text(pdfSafeText(docTitle));
    doc.fillColor('#161d20').fontSize(10);
    doc.text(`Date d'édition : ${formatDakarDateFr(detail.issuedAt)}`);
    if (detail.parentInvoiceNumber) {
      doc.text(`Facture d'origine liée : ${detail.parentInvoiceNumber}`);
    }
    doc.text(pdfSafeText(`Client : ${detail.guestName}${detail.phone ? ` - ${detail.phone}` : ''}`));
    doc.text(
      pdfSafeText(`Chambre : ${detail.roomNumber} (${detail.roomCategory}) - ${detail.stayLabel}`),
    );
    doc.moveDown(0.8);

    // Lignes groupées par catégorie (BUG-040 : séparateur de milliers + alignement propre sans chevauchement)
    const categories: BillingLineCategory[] = [
      'HEBERGEMENT',
      'RESTAURANT',
      'PISCINE',
      'BLANCHISSERIE',
      'AUTRES',
    ];
    const extraTaxLines = detail.lines.filter((l) => l.rawCategory === 'TAX');

    const renderInvoiceLine = (description: string, qty: number, unitFcfa: number, totalFcfa: number) => {
      const yRow = doc.y;
      const leftText = pdfSafeText(`- ${description} (${qty} x ${formatFcfaPdf(unitFcfa)})`);
      const rightText = formatFcfaPdf(totalFcfa);
      doc.fillColor('#161d20').fontSize(9.5).text(leftText, 48, yRow, { width: 372 });
      const nextY = doc.y;
      doc.fillColor('#161d20').fontSize(9.5).text(rightText, 425, yRow, { width: 130, align: 'right' });
      doc.y = Math.max(nextY, doc.y);
      doc.x = 40;
    };

    for (const cat of categories) {
      const catLines = detail.lines.filter(
        (l) => l.category === cat && l.rawCategory !== 'TAX',
      );
      if (catLines.length === 0) continue;

      doc.fillColor('#00666f').fontSize(10).text(CATEGORY_LABELS[cat].toUpperCase(), 40);
      for (const l of catLines) {
        renderInvoiceLine(l.description, l.quantity, l.unitPriceFcfa, l.totalPriceFcfa);
      }
      doc.moveDown(0.3);
    }

    if (extraTaxLines.length > 0) {
      doc.fillColor('#00666f').fontSize(10).text('TAXE DE SÉJOUR', 40);
      for (const l of extraTaxLines) {
        renderInvoiceLine(l.description, l.quantity, l.unitPriceFcfa, l.totalPriceFcfa);
      }
      doc.moveDown(0.3);
    }

    // Totaux (BUG-040 : montants formatés avec séparateur de milliers)
    doc.moveDown(0.5);
    doc.strokeColor('#bdc9ca').lineWidth(0.5).moveTo(40, doc.y).lineTo(555, doc.y).stroke();
    doc.moveDown(0.5);
    doc.fillColor('#161d20').fontSize(10);
    doc.text(`Sous-total HT : ${formatFcfaPdf(detail.subtotalHtFcfa)}`, 40, doc.y, { width: 515, align: 'right' });
    if (detail.discountFcfa > 0) {
      doc.text(`Remise : -${formatFcfaPdf(detail.discountFcfa)}`, 40, doc.y, { width: 515, align: 'right' });
    }
    doc.text(`Service (${detail.serviceRatePercent} %) : ${formatFcfaPdf(detail.serviceAmountFcfa)}`, 40, doc.y, { width: 515, align: 'right' });
    doc.text(`TVA (${detail.vatRatePercent} %) : ${formatFcfaPdf(detail.vatAmountFcfa)}`, 40, doc.y, { width: 515, align: 'right' });
    doc.text(`Taxe de séjour : ${formatFcfaPdf(detail.tourismTaxFcfa)}`, 40, doc.y, { width: 515, align: 'right' });
    doc.moveDown(0.3);
    doc.fillColor('#00666f').fontSize(12).text(`TOTAL TTC : ${formatFcfaPdf(detail.totalFcfa)}`, 40, doc.y, { width: 515, align: 'right' });
    doc.fillColor('#161d20').fontSize(10).text(`Acompte / Déjà réglé : ${formatFcfaPdf(detail.depositFcfa + detail.paidAmountFcfa)}`, 40, doc.y, { width: 515, align: 'right' });
    doc.fillColor(detail.balanceFcfa > 0 ? '#ba1a1a' : '#00666f')
      .fontSize(11)
      .text(`RESTE À PAYER : ${formatFcfaPdf(detail.balanceFcfa)}`, 40, doc.y, { width: 515, align: 'right' });

    // Paiements (BUG-035 : dates en heure de Dakar)
    if (detail.payments.length > 0) {
      doc.moveDown(0.8);
      doc.fillColor('#00666f').fontSize(10).text('HISTORIQUE DES PAIEMENTS', 40);
      for (const p of detail.payments) {
        doc
          .fillColor('#161d20')
          .fontSize(9)
          .text(
            pdfSafeText(
              `- ${formatDakarDateTimeFr(p.paidAt)} - ${p.methodLabel} : ${formatFcfaPdf(p.amountFcfa)}` +
                (p.transactionRef ? ` (Réf: ${p.transactionRef})` : '') +
                ` - Par ${p.receivedByName}`,
            ),
            40,
          );
      }
    }

    // Montant en lettres en français
    doc.moveDown(1);
    doc
      .fillColor('#161d20')
      .fontSize(10)
      .text(pdfSafeText(`Arrêtée la présente pièce à la somme de : ${detail.totalInWordsFr}.`), 40);

    doc.end();

    await appendChainedAuditLog(this.prisma, {
      userId: actor.actorId || null,
      action: 'INVOICE_PDF_EXPORT',
      entity: 'Invoice',
      entityId: detail.id,
      ip: actor.ip || null,
      after: { invoiceNumber: detail.displayNumber, actorRole: actor.actorRole },
    });
  }

  async streamCashClosureExport(
    format: 'pdf' | 'excel',
    actor: BillingActorContext,
    res: Response,
  ): Promise<void> {
    const now = new Date();
    const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
    const endOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0));
    const dateIso = startOfDay.toISOString().slice(0, 10);

    const [settings, payments] = await Promise.all([
      this.getHotelSettings(),
      this.prisma.payment.findMany({
        where: {
          paidAt: { gte: startOfDay, lt: endOfDay },
          invoice: { status: { not: InvoiceStatus.CANCELLED } },
        },
        include: { invoice: { include: { guest: true, room: true } }, receivedBy: true },
        orderBy: { paidAt: 'asc' },
      }),
    ]);

    const byMethod = new Map<PaymentMethod, number>([
      [PaymentMethod.CASH, 0],
      [PaymentMethod.ORANGE_MONEY, 0],
      [PaymentMethod.WAVE, 0],
      [PaymentMethod.CARD, 0],
      [PaymentMethod.BANK_TRANSFER, 0],
    ]);

    let totalFcfa = 0;
    for (const p of payments) {
      byMethod.set(p.method, (byMethod.get(p.method) ?? 0) + p.amountFcfa);
      totalFcfa += p.amountFcfa;
    }

    if (format === 'excel') {
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="cloture-caisse-${dateIso}.xlsx"`,
      );

      const ExcelJSClass: any = (ExcelJS as any).default || ExcelJS;
      const workbook = new ExcelJSClass.stream.xlsx.WorkbookWriter({
        stream: res,
        useStyles: true,
        useSharedStrings: true,
      });

      const sheet = workbook.addWorksheet('Clôture du jour');
      sheet.columns = [
        { header: 'Heure', key: 'time', width: 12 },
        { header: 'Facture', key: 'invoice', width: 18 },
        { header: 'Client', key: 'guest', width: 24 },
        { header: 'Chambre', key: 'room', width: 10 },
        { header: 'Mode', key: 'method', width: 18 },
        { header: 'Référence', key: 'ref', width: 22 },
        { header: 'Montant FCFA', key: 'amount', width: 16 },
        { header: 'Encaissé par', key: 'actor', width: 20 },
      ];

      for (const p of payments) {
        sheet
          .addRow({
            time: formatDakarTimeFr(p.paidAt),
            invoice: sanitizeSpreadsheetCell(p.invoice?.invoiceNumber || 'Note ouverte'),
            guest: sanitizeSpreadsheetCell(p.invoice?.guest?.fullName || 'Client'),
            room: sanitizeSpreadsheetCell(p.invoice?.room?.number || '—'),
            method: sanitizeSpreadsheetCell(METHOD_LABELS[p.method] || p.method),
            ref: sanitizeSpreadsheetCell(p.transactionRef || ''),
            amount: p.amountFcfa,
            actor: sanitizeSpreadsheetCell(p.receivedBy?.fullName || p.receivedByName || 'Réception'),
          })
          .commit();
      }

      sheet
        .addRow({
          time: 'TOTAL',
          invoice: '',
          guest: '',
          room: '',
          method: 'TOUS MODES',
          ref: `${payments.length} opération(s)`,
          amount: totalFcfa,
          actor: '',
        })
        .commit();

      sheet.commit();
      await workbook.commit();
    } else {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="cloture-caisse-${dateIso}.pdf"`);

      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      doc.pipe(res);
      const hasClosureLogo = drawCircularOfficialLogo(doc, 40, 38, 44, settings.invoiceLogoPath);
      const closureHeaderX = hasClosureLogo ? 94 : 40;
      doc
        .fillColor('#161d20')
        .fontSize(15)
        .text(`${settings.legalName || settings.hotelName} — CLÔTURE DE CAISSE`, closureHeaderX, 42);
      doc
        .fillColor('#3d494a')
        .fontSize(9.5)
        .text(
          `${settings.fullAddress} • NINEA : ${settings.ninea} • RCCM : ${settings.rccm}`,
          closureHeaderX,
          62,
        );
      doc.x = 40;
      doc.y = 92;
      doc.strokeColor('#bdc9ca').lineWidth(1).moveTo(40, doc.y).lineTo(555, doc.y).stroke();
      doc.moveDown(0.6);
      doc.fillColor('#00666f').fontSize(12).text(`Journée du ${formatDakarDateFr(startOfDay)}`);
      doc.moveDown(0.8);

      for (const [m, val] of byMethod.entries()) {
        doc.fillColor('#161d20').fontSize(10).text(pdfSafeText(`- ${METHOD_LABELS[m]} : ${formatFcfaPdf(val)}`));
      }

      doc.moveDown(0.5);
      doc.fillColor('#00666f').fontSize(12).text(`TOTAL ENCAISSÉ : ${formatFcfaPdf(totalFcfa)}`);
      doc.fillColor('#161d20').fontSize(10).text(pdfSafeText(`Soit : ${numberToFrenchWordsFcfa(totalFcfa)}`));
      doc.moveDown(0.8);

      if (payments.length > 0) {
        doc.fillColor('#00666f').fontSize(10).text('DÉTAIL DES OPÉRATIONS');
        for (const p of payments) {
          doc
            .fillColor('#161d20')
            .fontSize(9)
            .text(
              pdfSafeText(
                `${formatDakarTimeFr(p.paidAt)} - ${p.invoice?.invoiceNumber || 'Note ouverte'} - ` +
                  `${p.invoice?.guest?.fullName || 'Client'} - ${METHOD_LABELS[p.method]} : ${formatFcfaPdf(p.amountFcfa)}`,
              ),
            );
        }
      }

      doc.moveDown(1);
      doc.fillColor('#3d494a').fontSize(9).text(`Exporté par ${actor.actorName} (${actor.actorRole})`);
      doc.end();
    }

    await appendChainedAuditLog(this.prisma, {
      userId: actor.actorId || null,
      action: 'CASH_CLOSURE_EXPORT',
      entity: 'CashClosure',
      entityId: dateIso,
      ip: actor.ip || null,
      after: {
        format,
        dateIso,
        totalFcfa,
        operationsCount: payments.length,
        actorRole: actor.actorRole,
      },
    });
  }
}

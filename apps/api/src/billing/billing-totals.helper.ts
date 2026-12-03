import { NotFoundException } from '@nestjs/common';
import { InvoiceDocumentType, InvoiceStatus, Prisma } from '@prisma/client';

export interface ComputedInvoiceTotals {
  grossLinesFcfa: number;
  discountFcfa?: number;
  subtotalHtFcfa: number;
  serviceAmountFcfa: number;
  vatAmountFcfa: number;
  tourismTaxFcfa: number;
  totalFcfa: number;
  balanceFcfa: number;
  status: InvoiceStatus;
}

/**
 * Verrouille une ligne facture en base (SELECT ... FOR UPDATE) dans la transaction courante
 * afin d'empêcher les doubles paiements, doubles émissions et doubles avoirs concurrents (BUG-015).
 */
export async function lockInvoiceForUpdate(
  tx: Prisma.TransactionClient,
  invoiceId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "invoices" WHERE "id" = ${invoiceId}::uuid FOR UPDATE`;
}

/**
 * Verrouille une réservation en base (SELECT ... FOR UPDATE) dans la transaction courante
 * afin d'empêcher la création de deux notes de séjour concurrentes (BUG-001 / BUG-015).
 */
export async function lockReservationForUpdate(
  tx: Prisma.TransactionClient,
  reservationId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "reservations" WHERE "id" = ${reservationId}::uuid FOR UPDATE`;
}

/**
 * Calcule les totaux d'une facture/note strictement en entiers FCFA.
 */
export function computeInvoiceTotalsData(params: {
  lines: Array<{ category?: string | null; totalPriceFcfa: number }>;
  discountFcfa: number;
  depositFcfa: number;
  paidAmountFcfa: number;
  vatRatePercent: number;
  serviceRatePercent: number;
  isCreditNote?: boolean;
}): ComputedInvoiceTotals {
  const vatRate = Math.max(0, Math.round(params.vatRatePercent || 0));
  const serviceRate = Math.max(0, Math.round(params.serviceRatePercent || 0));

  if (params.isCreditNote) {
    const signedTax = params.lines
      .filter((l) => (l.category || '').toUpperCase() === 'TAX')
      .reduce((acc, l) => acc + l.totalPriceFcfa, 0);
    const signedPrestations = params.lines
      .filter((l) => (l.category || '').toUpperCase() !== 'TAX')
      .reduce((acc, l) => acc + l.totalPriceFcfa, 0);
    const absPrestations = Math.abs(signedPrestations);
    const absTax = Math.abs(signedTax);

    const absHt =
      vatRate > 0 ? Math.round((absPrestations * 100) / (100 + vatRate)) : absPrestations;
    const absService =
      serviceRate > 0 ? Math.round((absHt * serviceRate) / 100) : 0;
    const absBaseWithService = absHt + absService;
    const absTtcPrestations =
      serviceRate > 0
        ? vatRate > 0
          ? Math.round((absBaseWithService * (100 + vatRate)) / 100)
          : absBaseWithService
        : absPrestations;
    const absVat = vatRate > 0 ? absTtcPrestations - absBaseWithService : 0;

    return {
      grossLinesFcfa: signedPrestations,
      subtotalHtFcfa: -absHt,
      serviceAmountFcfa: -absService,
      vatAmountFcfa: -absVat,
      tourismTaxFcfa: -absTax,
      totalFcfa: -(absHt + absService + absVat + absTax),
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

  const vatAmountFcfa = vatRate > 0 ? totalPrestationsTtc - baseWithService : 0;

  const totalFcfa = subtotalHtFcfa + serviceAmountFcfa + vatAmountFcfa + tourismTaxFcfa;
  const settledTotal = Math.max(
    0,
    Math.round(params.depositFcfa || 0) + Math.round(params.paidAmountFcfa || 0),
  );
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

/**
 * Recalcule et persiste les totaux d'une facture/note dans une transaction Prisma.
 */
export async function recalculateInvoiceTotalsInTx(
  tx: Prisma.TransactionClient,
  invoiceId: string,
  options?: { overrideServiceRatePercent?: number },
): Promise<{
  totalFcfa: number;
  balanceFcfa: number;
  paidAmountFcfa: number;
  status: InvoiceStatus;
}> {
  const inv = await tx.invoice.findUnique({
    where: { id: invoiceId },
    include: { lines: true, payments: true },
  });
  if (!inv) {
    throw new NotFoundException(`Facture "${invoiceId}" introuvable.`);
  }

  const settings = await tx.hotelSetting.findUnique({ where: { id: 'default' } });
  const vatRatePercent = settings?.vatRatePercent ?? 0;
  const serviceRatePercent =
    options?.overrideServiceRatePercent !== undefined
      ? options.overrideServiceRatePercent
      : settings?.serviceRatePercent ?? 0;

  const paidAmountFcfa = inv.payments.reduce((acc, p) => acc + p.amountFcfa, 0);
  const computed = computeInvoiceTotalsData({
    lines: inv.lines,
    discountFcfa: inv.discountFcfa,
    depositFcfa: inv.depositFcfa,
    paidAmountFcfa,
    vatRatePercent,
    serviceRatePercent,
    isCreditNote: inv.documentType === InvoiceDocumentType.CREDIT_NOTE,
  });

  const isCancelled = inv.status === InvoiceStatus.CANCELLED;
  const nextStatus = isCancelled ? InvoiceStatus.CANCELLED : computed.status;

  await tx.invoice.update({
    where: { id: invoiceId },
    data: {
      discountFcfa: computed.discountFcfa ?? inv.discountFcfa,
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
      settledAt: nextStatus === InvoiceStatus.PAID ? inv.settledAt || new Date() : null,
    },
  });

  return {
    totalFcfa: computed.totalFcfa,
    balanceFcfa: computed.balanceFcfa,
    paidAmountFcfa,
    status: nextStatus,
  };
}

/**
 * BUG-001 / BUG-015 / BUG-032 / BUG-044 :
 * Garantit qu'une réservation possède une note de séjour complète (nuitées + taxe de séjour)
 * dans la transaction courante, avec verrou PostgreSQL FOR UPDATE sur la réservation.
 * - Si aucune note ouverte n'existe, elle est créée avec les lignes HEBERGEMENT + TAX + acompte/remise.
 * - Si une note ouverte existe mais manque la ligne HEBERGEMENT (ex. créée par un ROOM_CHARGE)
 *   ou si syncExistingLines=true (modification de réservation), les lignes système sont ajoutées/mises à jour.
 */
export async function ensureStayNoteForReservationInTx(
  tx: Prisma.TransactionClient,
  reservationId: string,
  options?: { syncExistingLines?: boolean },
) {
  await lockReservationForUpdate(tx, reservationId);

  const res = await tx.reservation.findUnique({
    where: { id: reservationId },
    include: { room: true },
  });
  if (!res) {
    throw new NotFoundException(`Réservation "${reservationId}" introuvable.`);
  }

  const settings = await tx.hotelSetting.findUnique({ where: { id: 'default' } });
  const vatRatePercent = settings?.vatRatePercent ?? 0;
  const serviceRatePercent = settings?.serviceRatePercent ?? 0;
  const tourismTaxRate = settings?.tourismTaxPerNightPerPerson ?? 1000;
  const tourismTaxIncludesChildren = settings?.tourismTaxIncludesChildren ?? false;

  const safeNights = Math.max(1, res.nights || 1);
  const frozenRate =
    typeof (res as any).ratePerNightFcfa === 'number' && (res as any).ratePerNightFcfa > 0
      ? (res as any).ratePerNightFcfa
      : Math.max(
          0,
          Math.round(
            (res.totalFcfa - (res.tourismTaxFcfa ?? 0) + (res.discountFcfa ?? 0)) / safeNights,
          ),
        );
  const ratePerNight = frozenRate;
  const accTotal = Math.max(0, ratePerNight * safeNights);
  const checkInStr = new Date(res.checkInDate).toISOString().slice(0, 10);

  const safeAdults = Math.max(0, Math.round(res.adultsCount || 0));
  const safeChildren = Math.max(0, Math.round(res.childrenCount || 0));
  const taxablePersons = tourismTaxIncludesChildren ? safeAdults + safeChildren : safeAdults;
  const taxQuantity = taxablePersons * safeNights;
  const tourismTax =
    res.tourismTaxFcfa && res.tourismTaxFcfa > 0
      ? Math.round(res.tourismTaxFcfa)
      : Math.max(0, Math.round(tourismTaxRate) * taxQuantity);

  const tariffNote = (res as any).priceOverriddenByDirector
    ? 'Prix fixé par la direction'
    : ((res as any).tariffLabel || '');
  const subParts = [`${safeNights} nuit(s) × ${ratePerNight} FCFA`];
  if (tariffNote) subParts.push(tariffNote);

  const roomDesc = `Séjour Chambre ${res.room?.number || ''} (${res.room?.category || 'À classer'})`.trim();
  const personLabel = tourismTaxIncludesChildren ? 'personne(s)' : 'adulte(s)';

  const hebLineData: Prisma.InvoiceLineCreateWithoutInvoiceInput = {
    dateLabel: checkInStr,
    description: roomDesc,
    subDescription: subParts.join(' • '),
    category: 'HEBERGEMENT',
    quantity: safeNights,
    quantityLabel: `${safeNights}n`,
    unitPriceFcfa: ratePerNight,
    totalPriceFcfa: accTotal,
    isSystem: true,
  };

  const taxLineData: Prisma.InvoiceLineCreateWithoutInvoiceInput | null =
    tourismTax > 0
      ? {
          dateLabel: checkInStr,
          description: 'Taxe de séjour',
          subDescription: `${taxablePersons} ${personLabel} × ${safeNights} nuit(s)`,
          category: 'TAX',
          quantity: taxQuantity,
          quantityLabel: `${taxQuantity}`,
          unitPriceFcfa: tourismTaxRate,
          totalPriceFcfa: tourismTax,
          isSystem: true,
        }
      : null;

  const existingOpenNote = await tx.invoice.findFirst({
    where: {
      reservationId: res.id,
      documentType: InvoiceDocumentType.INVOICE,
      isIssued: false,
      status: { not: InvoiceStatus.CANCELLED },
    },
    include: { lines: true, payments: true },
    orderBy: { createdAt: 'desc' },
  });

  if (!existingOpenNote) {
    const linesData = taxLineData ? [hebLineData, taxLineData] : [hebLineData];
    const computed = computeInvoiceTotalsData({
      lines: linesData,
      discountFcfa: res.discountFcfa,
      depositFcfa: res.depositFcfa,
      paidAmountFcfa: 0,
      vatRatePercent,
      serviceRatePercent,
    });

    return tx.invoice.create({
      data: {
        invoiceNumber: null,
        documentType: InvoiceDocumentType.INVOICE,
        isIssued: false,
        reservationId: res.id,
        guestId: res.guestId,
        roomId: res.roomId,
        discountFcfa: res.discountFcfa,
        vatRatePercent,
        serviceRatePercent,
        subtotalHtFcfa: computed.subtotalHtFcfa,
        serviceAmountFcfa: computed.serviceAmountFcfa,
        vatAmountFcfa: computed.vatAmountFcfa,
        tourismTaxFcfa: computed.tourismTaxFcfa,
        totalFcfa: computed.totalFcfa,
        depositFcfa: res.depositFcfa,
        paidAmountFcfa: 0,
        balanceFcfa: computed.balanceFcfa,
        status: computed.status,
        settledAt: computed.status === InvoiceStatus.PAID ? new Date() : null,
        lines: { create: linesData },
      },
    });
  }

  // Note ouverte déjà existante : vérifier présence de HEBERGEMENT / TAX ou synchroniser après modif
  await lockInvoiceForUpdate(tx, existingOpenNote.id);
  const existingHeb = existingOpenNote.lines.find(
    (l) => (l.category || '').toUpperCase() === 'HEBERGEMENT' && l.isSystem,
  );
  const anyHeb = existingOpenNote.lines.find(
    (l) => (l.category || '').toUpperCase() === 'HEBERGEMENT',
  );
  const existingTax = existingOpenNote.lines.find(
    (l) => (l.category || '').toUpperCase() === 'TAX',
  );

  let changed = false;

  if (!anyHeb) {
    await tx.invoiceLine.create({
      data: { invoiceId: existingOpenNote.id, ...hebLineData },
    });
    changed = true;
  } else if (options?.syncExistingLines && existingHeb) {
    await tx.invoiceLine.update({
      where: { id: existingHeb.id },
      data: {
        dateLabel: hebLineData.dateLabel,
        description: hebLineData.description,
        subDescription: hebLineData.subDescription,
        quantity: hebLineData.quantity,
        quantityLabel: hebLineData.quantityLabel,
        unitPriceFcfa: hebLineData.unitPriceFcfa,
        totalPriceFcfa: hebLineData.totalPriceFcfa,
      },
    });
    changed = true;
  }

  if (taxLineData) {
    if (!existingTax) {
      await tx.invoiceLine.create({
        data: { invoiceId: existingOpenNote.id, ...taxLineData },
      });
      changed = true;
    } else if (options?.syncExistingLines) {
      await tx.invoiceLine.update({
        where: { id: existingTax.id },
        data: {
          dateLabel: taxLineData.dateLabel,
          subDescription: taxLineData.subDescription,
          quantity: taxLineData.quantity,
          quantityLabel: taxLineData.quantityLabel,
          unitPriceFcfa: taxLineData.unitPriceFcfa,
          totalPriceFcfa: taxLineData.totalPriceFcfa,
        },
      });
      changed = true;
    }
  } else if (options?.syncExistingLines && existingTax) {
    await tx.invoiceLine.delete({ where: { id: existingTax.id } });
    changed = true;
  }

  // Synchroniser chambre, client et acompte si la facture n'a pas déjà converti l'acompte en paiement
  const patchData: Prisma.InvoiceUncheckedUpdateInput = {};
  if (existingOpenNote.roomId !== res.roomId) {
    patchData.roomId = res.roomId;
    changed = true;
  }
  if (!existingOpenNote.guestId && res.guestId) {
    patchData.guestId = res.guestId;
    changed = true;
  }
  if (
    existingOpenNote.depositFcfa === 0 &&
    existingOpenNote.payments.length === 0 &&
    res.depositFcfa > 0
  ) {
    patchData.depositFcfa = res.depositFcfa;
    changed = true;
  }
  if (Object.keys(patchData).length > 0) {
    await tx.invoice.update({
      where: { id: existingOpenNote.id },
      data: patchData,
    });
  }

  if (changed) {
    await recalculateInvoiceTotalsInTx(tx, existingOpenNote.id);
  }

  return tx.invoice.findUniqueOrThrow({ where: { id: existingOpenNote.id } });
}

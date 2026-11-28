import { BadRequestException } from '@nestjs/common';
import {
  SEMINAR_SERVICE_CODES,
  SeminarBookingLineSnapshot,
  SeminarCatalogPricesDto,
  SeminarLunchOption,
  SeminarPriceBreakdownDto,
} from '@residence-blue/shared';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const FRENCH_MONTHS_SHORT = [
  'janv.',
  'févr.',
  'mars',
  'avr.',
  'mai',
  'juin',
  'juil.',
  'août',
  'sept.',
  'oct.',
  'nov.',
  'déc.',
] as const;

export interface SeminarCatalogItemInput {
  code: string;
  name: string;
  unit: string;
  unitLabel: string;
  priceFcfa: number;
  isActive: boolean;
}

export interface SeminarPriceCalculationInput {
  startDateIso: string;
  endDateIso: string;
  participantsCount: number;
  coffeeBreak: boolean;
  lunchOption: SeminarLunchOption;
  catalogItems: SeminarCatalogItemInput[];
  overrideTotalFcfa?: number | null;
  priceOverrideReason?: string | null;
}

export function formatFcfaNumberSpace(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/**
 * Retourne la date du jour (YYYY-MM-DD) dans le fuseau Africa/Dakar (UTC+0 permanent).
 */
export function getDakarTodayIso(referenceDate: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Dakar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(referenceDate);
}

/**
 * Retourne l'heure (0..23) dans le fuseau Africa/Dakar.
 */
export function getDakarHour(referenceDate: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Dakar',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(referenceDate);
  const hourPart = parts.find((p) => p.type === 'hour')?.value ?? '0';
  return Number(hourPart) % 24;
}

/**
 * Ajoute N jours calendaires à une date YYYY-MM-DD en fuseau Africa/Dakar (UTC+0).
 */
export function addDaysDakarIso(isoDate: string, deltaDays: number): string {
  const d = parseDakarDateStrict(isoDate, 'date');
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

/**
 * Convertit YYYY-MM-DD en Date UTC minuit (identique à minuit Africa/Dakar) avec validation stricte.
 */
export function parseDakarDateStrict(isoDate: string, fieldLabel: string): Date {
  const trimmed = String(isoDate || '').trim();
  if (!ISO_DATE_RE.test(trimmed)) {
    throw new BadRequestException(`Format de ${fieldLabel} invalide (attendu AAAA-MM-JJ).`);
  }
  const [y, m, d] = trimmed.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    throw new BadRequestException(`Date de ${fieldLabel} inexistante (${trimmed}).`);
  }
  return date;
}

/**
 * Nombre de jours inclusifs entre startDateIso et endDateIso (>= 1).
 */
export function computeSeminarDaysCount(startDateIso: string, endDateIso: string): number {
  const start = parseDakarDateStrict(startDateIso, 'début');
  const end = parseDakarDateStrict(endDateIso, 'fin');
  if (end.getTime() < start.getTime()) {
    throw new BadRequestException(
      'La date de fin doit être égale ou postérieure à la date de début (au moins un jour).',
    );
  }
  const diffDays = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  if (diffDays > 60) {
    throw new BadRequestException('La durée maximale d’une réservation de salle est de 60 jours.');
  }
  return diffDays;
}

/**
 * Formate le message exact de refus de double réservation :
 * - 1 jour : « La salle est déjà réservée le 12 déc. par SONATEL. »
 * - plusieurs jours (même mois) : « La salle est déjà réservée du 12 au 13 déc. par SONATEL. »
 * - plusieurs jours (mois différents) : « La salle est déjà réservée du 30 nov. au 2 déc. par SONATEL. »
 * Le nom n'est montré qu'aux profils qui ont accès au Planning.
 */
export function formatSeminarConflictMessage(
  startDateIso: string,
  endDateIso: string,
  clientName: string | null | undefined,
  canShowClientName: boolean,
): string {
  const start = parseDakarDateStrict(startDateIso, 'début');
  const end = parseDakarDateStrict(endDateIso, 'fin');
  const d1 = start.getUTCDate();
  const m1 = FRENCH_MONTHS_SHORT[start.getUTCMonth()];
  const d2 = end.getUTCDate();
  const m2 = FRENCH_MONTHS_SHORT[end.getUTCMonth()];

  let period: string;
  if (startDateIso === endDateIso) {
    period = `le ${d1} ${m1}`;
  } else if (start.getUTCMonth() === end.getUTCMonth() && start.getUTCFullYear() === end.getUTCFullYear()) {
    period = `du ${d1} au ${d2} ${m2}`;
  } else {
    period = `du ${d1} ${m1} au ${d2} ${m2}`;
  }

  const safeName = canShowClientName && clientName?.trim() ? clientName.trim() : null;
  if (safeName) {
    return `La salle est déjà réservée ${period} par ${safeName}.`;
  }
  return period.endsWith('.')
    ? `La salle est déjà réservée ${period}`
    : `La salle est déjà réservée ${period}.`;
}

export function extractSeminarCatalogPrices(
  catalogItems: SeminarCatalogItemInput[],
): SeminarCatalogPricesDto {
  const findPrice = (code: string): number | null => {
    const item = catalogItems.find((i) => i.code === code && i.isActive);
    return item && Number.isInteger(item.priceFcfa) && item.priceFcfa > 0 ? item.priceFcfa : null;
  };
  return {
    roomPriceFcfa: findPrice(SEMINAR_SERVICE_CODES.ROOM),
    coffeePriceFcfa: findPrice(SEMINAR_SERVICE_CODES.COFFEE),
    lunchMenuPriceFcfa: findPrice(SEMINAR_SERVICE_CODES.LUNCH_MENU),
    lunchBuffetPriceFcfa: findPrice(SEMINAR_SERVICE_CODES.LUNCH_BUFFET),
  };
}

/**
 * Formate la ligne claire demandée :
 * « Salle 100 000 + café 20 x 3 000 + déjeuner 20 x 7 000 = 300 000 FCFA par jour, 2 jours : 600 000 FCFA »
 */
export function formatSeminarPriceSummaryLine(params: {
  roomUnitPriceFcfa: number;
  coffeeBreak: boolean;
  coffeeUnitPriceFcfa: number;
  lunchOption: SeminarLunchOption;
  lunchUnitPriceFcfa: number;
  participantsCount: number;
  dailyTotalFcfa: number;
  daysCount: number;
  totalFcfa: number;
  priceOverriddenByDirector?: boolean;
}): string {
  const daysWord = params.daysCount > 1 ? `${params.daysCount} jours` : '1 jour';
  if (params.priceOverriddenByDirector) {
    return `Prix fixé par la direction : ${formatFcfaNumberSpace(params.totalFcfa)} FCFA pour ${daysWord}`;
  }

  const parts: string[] = [`Salle ${formatFcfaNumberSpace(params.roomUnitPriceFcfa)}`];
  if (params.coffeeBreak) {
    parts.push(`café ${params.participantsCount} x ${formatFcfaNumberSpace(params.coffeeUnitPriceFcfa)}`);
  }
  if (params.lunchOption !== 'NONE') {
    parts.push(`déjeuner ${params.participantsCount} x ${formatFcfaNumberSpace(params.lunchUnitPriceFcfa)}`);
  }
  return `${parts.join(' + ')} = ${formatFcfaNumberSpace(params.dailyTotalFcfa)} FCFA par jour, ${daysWord} : ${formatFcfaNumberSpace(params.totalFcfa)} FCFA`;
}

/**
 * Fonction de calcul unique côté serveur : lit tous les prix depuis le catalogue ExtraServiceItem.
 * Ne contient AUCUN prix en dur.
 */
export function calculateSeminarBookingPrice(
  input: SeminarPriceCalculationInput,
): SeminarPriceBreakdownDto {
  const daysCount = computeSeminarDaysCount(input.startDateIso, input.endDateIso);
  const participants = Math.round(Number(input.participantsCount));
  if (!Number.isInteger(participants) || participants < 1) {
    throw new BadRequestException('Le nombre de participants doit être un entier positif (au moins 1).');
  }

  const byCode = new Map(
    input.catalogItems.filter((c) => c.isActive).map((c) => [c.code, c]),
  );

  const roomItem = byCode.get(SEMINAR_SERVICE_CODES.ROOM);
  if (!roomItem || !Number.isInteger(roomItem.priceFcfa) || roomItem.priceFcfa <= 0) {
    throw new BadRequestException(
      'Le tarif de la salle de séminaire est introuvable dans le catalogue des prestations.',
    );
  }

  const lines: SeminarBookingLineSnapshot[] = [
    {
      code: roomItem.code,
      name: roomItem.name,
      unit: 'DAY',
      unitLabel: roomItem.unitLabel || 'journée',
      unitPriceFcfa: roomItem.priceFcfa,
      quantity: daysCount,
      daysCount,
      totalFcfa: roomItem.priceFcfa * daysCount,
    },
  ];

  let coffeeUnitPriceFcfa = 0;
  if (input.coffeeBreak) {
    const coffeeItem = byCode.get(SEMINAR_SERVICE_CODES.COFFEE);
    if (!coffeeItem || !Number.isInteger(coffeeItem.priceFcfa) || coffeeItem.priceFcfa <= 0) {
      throw new BadRequestException(
        'Le tarif de la pause-café est introuvable dans le catalogue des prestations.',
      );
    }
    coffeeUnitPriceFcfa = coffeeItem.priceFcfa;
    const totalQty = participants * daysCount;
    lines.push({
      code: coffeeItem.code,
      name: coffeeItem.name,
      unit: 'PERSON',
      unitLabel: coffeeItem.unitLabel || 'personne',
      unitPriceFcfa: coffeeItem.priceFcfa,
      quantity: totalQty,
      daysCount,
      totalFcfa: coffeeItem.priceFcfa * totalQty,
    });
  }

  let lunchUnitPriceFcfa = 0;
  if (input.lunchOption !== 'NONE') {
    const lunchCode =
      input.lunchOption === 'MENU_1_PLAT'
        ? SEMINAR_SERVICE_CODES.LUNCH_MENU
        : SEMINAR_SERVICE_CODES.LUNCH_BUFFET;
    const lunchItem = byCode.get(lunchCode);
    if (!lunchItem || !Number.isInteger(lunchItem.priceFcfa) || lunchItem.priceFcfa <= 0) {
      throw new BadRequestException(
        'Le tarif de la pause déjeuner sélectionnée est introuvable dans le catalogue des prestations.',
      );
    }
    lunchUnitPriceFcfa = lunchItem.priceFcfa;
    const totalQty = participants * daysCount;
    lines.push({
      code: lunchItem.code,
      name: lunchItem.name,
      unit: 'PERSON',
      unitLabel: lunchItem.unitLabel || 'personne',
      unitPriceFcfa: lunchItem.priceFcfa,
      quantity: totalQty,
      daysCount,
      totalFcfa: lunchItem.priceFcfa * totalQty,
    });
  }

  const catalogDailyTotal =
    roomItem.priceFcfa +
    (input.coffeeBreak ? coffeeUnitPriceFcfa * participants : 0) +
    (input.lunchOption !== 'NONE' ? lunchUnitPriceFcfa * participants : 0);
  const catalogTotal = catalogDailyTotal * daysCount;

  const hasOverride =
    input.overrideTotalFcfa !== undefined && input.overrideTotalFcfa !== null;
  if (hasOverride) {
    const manualTotal = Math.round(Number(input.overrideTotalFcfa));
    if (!Number.isInteger(manualTotal) || manualTotal <= 0) {
      throw new BadRequestException('Le prix négocié doit être un entier positif en FCFA.');
    }
    if (!input.priceOverrideReason || input.priceOverrideReason.trim().length < 3) {
      throw new BadRequestException(
        'Un motif obligatoire (3 caractères minimum) est requis pour fixer un prix manuel.',
      );
    }
    const manualDaily = Math.round(manualTotal / daysCount);
    const overriddenLines: SeminarBookingLineSnapshot[] = [
      {
        code: roomItem.code,
        name: `Forfait salle de séminaire négocié (${daysCount} ${daysCount > 1 ? 'jours' : 'jour'}, ${participants} pers.)`,
        unit: 'DAY',
        unitLabel: 'forfait',
        unitPriceFcfa: manualTotal,
        quantity: 1,
        daysCount,
        totalFcfa: manualTotal,
      },
    ];
    return {
      daysCount,
      participantsCount: participants,
      coffeeBreak: input.coffeeBreak,
      lunchOption: input.lunchOption,
      roomUnitPriceFcfa: roomItem.priceFcfa,
      coffeeUnitPriceFcfa,
      lunchUnitPriceFcfa,
      dailyTotalFcfa: manualDaily,
      totalFcfa: manualTotal,
      summaryLine: formatSeminarPriceSummaryLine({
        roomUnitPriceFcfa: roomItem.priceFcfa,
        coffeeBreak: input.coffeeBreak,
        coffeeUnitPriceFcfa,
        lunchOption: input.lunchOption,
        lunchUnitPriceFcfa,
        participantsCount: participants,
        dailyTotalFcfa: manualDaily,
        daysCount,
        totalFcfa: manualTotal,
        priceOverriddenByDirector: true,
      }),
      lines: overriddenLines,
    };
  }

  return {
    daysCount,
    participantsCount: participants,
    coffeeBreak: input.coffeeBreak,
    lunchOption: input.lunchOption,
    roomUnitPriceFcfa: roomItem.priceFcfa,
    coffeeUnitPriceFcfa,
    lunchUnitPriceFcfa,
    dailyTotalFcfa: catalogDailyTotal,
    totalFcfa: catalogTotal,
    summaryLine: formatSeminarPriceSummaryLine({
      roomUnitPriceFcfa: roomItem.priceFcfa,
      coffeeBreak: input.coffeeBreak,
      coffeeUnitPriceFcfa,
      lunchOption: input.lunchOption,
      lunchUnitPriceFcfa,
      participantsCount: participants,
      dailyTotalFcfa: catalogDailyTotal,
      daysCount,
      totalFcfa: catalogTotal,
      priceOverriddenByDirector: false,
    }),
    lines,
  };
}

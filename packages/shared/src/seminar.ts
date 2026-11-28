/**
 * Types partagés pour la réservation de la salle de séminaire (Résidence Blue, Thiès).
 * Tous les montants sont en FCFA entiers stricts, lus depuis le catalogue ExtraServiceItem.
 */

export type SeminarBookingStatus = 'PROVISIONAL' | 'CONFIRMED' | 'CANCELLED';

export type SeminarLunchOption = 'NONE' | 'MENU_1_PLAT' | 'BUFFET_2_PLATS';

export const SEMINAR_SERVICE_CODES = {
  ROOM: 'SALLE_SEMINAIRE',
  COFFEE: 'PAUSE_CAFE',
  LUNCH_MENU: 'PAUSE_DEJEUNER_MENU_1_PLAT',
  LUNCH_BUFFET: 'PAUSE_DEJEUNER_BUFFET_2_PLATS',
} as const;

export interface SeminarCatalogPricesDto {
  roomPriceFcfa: number | null;
  coffeePriceFcfa: number | null;
  lunchMenuPriceFcfa: number | null;
  lunchBuffetPriceFcfa: number | null;
}

export interface SeminarBookingLineSnapshot {
  code: string;
  name: string;
  unit: 'DAY' | 'PERSON';
  unitLabel: string;
  unitPriceFcfa: number;
  quantity: number;
  daysCount: number;
  totalFcfa: number;
}

export interface SeminarPriceBreakdownDto {
  daysCount: number;
  participantsCount: number;
  coffeeBreak: boolean;
  lunchOption: SeminarLunchOption;
  roomUnitPriceFcfa: number | null;
  coffeeUnitPriceFcfa: number | null;
  lunchUnitPriceFcfa: number | null;
  dailyTotalFcfa: number | null;
  totalFcfa: number | null;
  summaryLine: string | null;
  lines: SeminarBookingLineSnapshot[];
}

export interface SeminarQuoteResponseDto {
  available: boolean;
  conflictMessage: string | null;
  conflictBookingId?: string | null;
  breakdown: SeminarPriceBreakdownDto;
}

export interface SeminarBookingDto {
  id: string;
  guestId: string | null;
  clientName: string;
  clientPhone: string | null;
  billingNinea: string | null;
  subject: string | null;
  startDate: string; // YYYY-MM-DD (Africa/Dakar)
  endDate: string; // YYYY-MM-DD (Africa/Dakar, inclusif)
  daysCount: number;
  participantsCount: number;
  coffeeBreak: boolean;
  lunchOption: SeminarLunchOption;
  roomUnitPriceFcfa: number | null;
  coffeeUnitPriceFcfa: number | null;
  lunchUnitPriceFcfa: number | null;
  dailyTotalFcfa: number | null;
  totalFcfa: number | null;
  pricingLines: SeminarBookingLineSnapshot[];
  priceSummaryLine: string | null;
  priceOverriddenByDirector: boolean;
  priceOverrideReason: string | null;
  priceOverriddenByName: string | null;
  status: SeminarBookingStatus;
  cancellationReason: string | null;
  cancelledAt: string | null;
  cancelledByName: string | null;
  confirmedAt: string | null;
  confirmedByName: string | null;
  invoiceId: string | null;
  invoiceNumber: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SeminarKitchenTodayDto {
  dateDakarIso: string;
  hasSeminar: boolean;
  participantsCount: number;
  coffeeBreak: boolean;
  lunchOption: SeminarLunchOption;
  lunchLine: string | null; // Ex: « Aujourd'hui : séminaire, 20 pauses déjeuner (menu 1 plat) »
  coffeeBadge: string | null; // Ex: « Aujourd'hui : séminaire, 20 pauses-café »
}

export interface SeminarAccueilTodayDto {
  dateDakarIso: string;
  hasSeminar: boolean;
  clientName: string | null;
  participantsCount: number;
  summaryLine: string | null; // Ex: « Séminaire aujourd'hui : SONATEL, 20 personnes »
}

import { signal } from '@angular/core';
import { SeminarBookingDto, SeminarCatalogPricesDto } from '@residence-blue/shared';
import { SeminarService } from '../../../core/services/seminar.service';
import { SeminarCalendarComponent } from './seminar-calendar.component';

function createMockSeminarService(opts?: {
  bookings?: SeminarBookingDto[];
  canViewAmounts?: boolean;
  canWritePlanning?: boolean;
  isDirector?: boolean;
}): SeminarService {
  const catalog: SeminarCatalogPricesDto = {
    roomPriceFcfa: 100000,
    coffeePriceFcfa: 3000,
    lunchMenuPriceFcfa: 7000,
    lunchBuffetPriceFcfa: 10000,
  };
  return {
    bookings: signal(opts?.bookings ?? []),
    catalogPrices: signal(catalog),
    loading: signal(false),
    saving: signal(false),
    errorMessage: signal<string | null>(null),
    successMessage: signal<string | null>(null),
    canViewAmounts: signal(opts?.canViewAmounts ?? true),
    canWritePlanning: signal(opts?.canWritePlanning ?? true),
    isDirector: signal(opts?.isDirector ?? false),
    clearMessages: jest.fn(),
    loadCatalog: jest.fn().mockResolvedValue(catalog),
    loadMonth: jest.fn().mockResolvedValue(opts?.bookings ?? []),
    fetchQuote: jest.fn().mockResolvedValue(null),
    createBooking: jest.fn().mockResolvedValue({ ok: true }),
    updateBooking: jest.fn().mockResolvedValue({ ok: true }),
    confirmBooking: jest.fn().mockResolvedValue({ ok: true }),
    cancelBooking: jest.fn().mockResolvedValue({ ok: true }),
    searchGuests: jest.fn().mockResolvedValue([]),
  } as unknown as SeminarService;
}

describe('SeminarCalendarComponent', () => {
  it('calcule la ligne de prix en direct depuis le catalogue et masque les montants sans voir_montants', () => {
    const svc = createMockSeminarService({ canViewAmounts: true });
    const comp = new SeminarCalendarComponent(svc);
    comp.openCreateForm('2026-12-12');
    comp.onEndDateChange('2026-12-13');
    comp.onParticipantsChange(20);
    comp.onCoffeeChange(true);
    comp.onLunchChange('MENU_1_PLAT');

    expect(comp.daysCount()).toBe(2);
    expect(comp.livePriceSummaryLine()).toBe(
      'Salle 100 000 + café 20 x 3 000 + déjeuner 20 x 7 000 = 300 000 FCFA par jour, 2 jours : 600 000 FCFA',
    );

    const svcNoAmt = createMockSeminarService({ canViewAmounts: false });
    const compNoAmt = new SeminarCalendarComponent(svcNoAmt);
    compNoAmt.openCreateForm('2026-12-12');
    expect(compNoAmt.livePriceSummaryLine()).toBeNull();
  });

  it('détecte immédiatement un chevauchement et désactive la validation', () => {
    const existing: SeminarBookingDto = {
      id: 'bk-1',
      guestId: null,
      clientName: 'SONATEL',
      clientPhone: null,
      billingNinea: null,
      subject: null,
      startDate: '2026-12-12',
      endDate: '2026-12-13',
      daysCount: 2,
      participantsCount: 20,
      coffeeBreak: true,
      lunchOption: 'MENU_1_PLAT',
      roomUnitPriceFcfa: 100000,
      coffeeUnitPriceFcfa: 3000,
      lunchUnitPriceFcfa: 7000,
      dailyTotalFcfa: 300000,
      totalFcfa: 600000,
      pricingLines: [],
      priceSummaryLine: null,
      priceOverriddenByDirector: false,
      priceOverrideReason: null,
      priceOverriddenByName: null,
      status: 'CONFIRMED',
      cancellationReason: null,
      cancelledAt: null,
      cancelledByName: null,
      confirmedAt: null,
      confirmedByName: null,
      invoiceId: null,
      invoiceNumber: null,
      createdByName: null,
      createdAt: '2026-11-28T10:00:00.000Z',
      updatedAt: '2026-11-28T10:00:00.000Z',
    };

    const svc = createMockSeminarService({ bookings: [existing] });
    const comp = new SeminarCalendarComponent(svc);
    comp.currentYear.set(2026);
    comp.currentMonth.set(12);

    // Vérifier la bande continue sur les jours 12 et 13 déc.
    const day12 = comp.currentMonthDays().find((d) => d.dateIso === '2026-12-12');
    const day13 = comp.currentMonthDays().find((d) => d.dateIso === '2026-12-13');
    expect(day12?.isBandStart).toBe(true);
    expect(day12?.isBandEnd).toBe(false);
    expect(day13?.isBandStart).toBe(false);
    expect(day13?.isBandEnd).toBe(true);

    // Ouvrir le formulaire sur une plage qui chevauche le 13 déc.
    comp.openCreateForm('2026-12-13');
    comp.clientName.set('Autre Client');
    expect(comp.conflictErrorMessage()).toBe(
      'La salle est déjà réservée du 12 au 13 déc. par SONATEL.',
    );
    expect(comp.canSubmitForm()).toBe(false);
  });
});

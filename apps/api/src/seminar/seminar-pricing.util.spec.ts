import {
  SEMINAR_SERVICE_CODES,
} from '@residence-blue/shared';
import {
  SeminarCatalogItemInput,
  addDaysDakarIso,
  calculateSeminarBookingPrice,
  computeSeminarDaysCount,
  formatSeminarConflictMessage,
  getDakarHour,
  getDakarTodayIso,
} from './seminar-pricing.util';

const CATALOG: SeminarCatalogItemInput[] = [
  {
    code: SEMINAR_SERVICE_CODES.ROOM,
    name: 'Salle de séminaire',
    unit: 'DAY',
    unitLabel: 'journée',
    priceFcfa: 100000,
    isActive: true,
  },
  {
    code: SEMINAR_SERVICE_CODES.COFFEE,
    name: 'Pause-café',
    unit: 'PERSON',
    unitLabel: 'personne',
    priceFcfa: 3000,
    isActive: true,
  },
  {
    code: SEMINAR_SERVICE_CODES.LUNCH_MENU,
    name: 'Pause déjeuner (1 plat au menu)',
    unit: 'PERSON',
    unitLabel: 'personne',
    priceFcfa: 7000,
    isActive: true,
  },
  {
    code: SEMINAR_SERVICE_CODES.LUNCH_BUFFET,
    name: 'Pause déjeuner (2 plats en buffet)',
    unit: 'PERSON',
    unitLabel: 'personne',
    priceFcfa: 10000,
    isActive: true,
  },
];

describe('seminar-pricing.util', () => {
  it('calcule exactement la ligne et le total (20 pers, café + menu 1 plat, 2 jours)', () => {
    const res = calculateSeminarBookingPrice({
      startDateIso: '2026-12-12',
      endDateIso: '2026-12-13',
      participantsCount: 20,
      coffeeBreak: true,
      lunchOption: 'MENU_1_PLAT',
      catalogItems: CATALOG,
    });

    expect(res.daysCount).toBe(2);
    expect(res.dailyTotalFcfa).toBe(300000);
    expect(res.totalFcfa).toBe(600000);
    expect(res.summaryLine).toBe(
      'Salle 100 000 + café 20 x 3 000 + déjeuner 20 x 7 000 = 300 000 FCFA par jour, 2 jours : 600 000 FCFA',
    );
    expect(res.lines).toHaveLength(3);
    expect(res.lines[0]).toMatchObject({ quantity: 2, unitPriceFcfa: 100000, totalFcfa: 200000 });
    expect(res.lines[1]).toMatchObject({ quantity: 40, unitPriceFcfa: 3000, totalFcfa: 120000 });
    expect(res.lines[2]).toMatchObject({ quantity: 40, unitPriceFcfa: 7000, totalFcfa: 280000 });
  });

  it('calcule 1 jour salle seule et 1 jour avec buffet 2 plats sans café', () => {
    const roomOnly = calculateSeminarBookingPrice({
      startDateIso: '2026-12-15',
      endDateIso: '2026-12-15',
      participantsCount: 15,
      coffeeBreak: false,
      lunchOption: 'NONE',
      catalogItems: CATALOG,
    });
    expect(roomOnly.daysCount).toBe(1);
    expect(roomOnly.totalFcfa).toBe(100000);
    expect(roomOnly.summaryLine).toBe('Salle 100 000 = 100 000 FCFA par jour, 1 jour : 100 000 FCFA');

    const buffet = calculateSeminarBookingPrice({
      startDateIso: '2026-12-16',
      endDateIso: '2026-12-16',
      participantsCount: 10,
      coffeeBreak: false,
      lunchOption: 'BUFFET_2_PLATS',
      catalogItems: CATALOG,
    });
    expect(buffet.dailyTotalFcfa).toBe(200000);
    expect(buffet.totalFcfa).toBe(200000);
    expect(buffet.summaryLine).toBe(
      'Salle 100 000 + déjeuner 10 x 10 000 = 200 000 FCFA par jour, 1 jour : 200 000 FCFA',
    );
  });

  it('suit les modifications du catalogue sans prix codé en dur', () => {
    const updatedCatalog = CATALOG.map((c) =>
      c.code === SEMINAR_SERVICE_CODES.ROOM ? { ...c, priceFcfa: 120000 } : c,
    );
    const res = calculateSeminarBookingPrice({
      startDateIso: '2026-12-20',
      endDateIso: '2026-12-20',
      participantsCount: 10,
      coffeeBreak: true,
      lunchOption: 'NONE',
      catalogItems: updatedCatalog,
    });
    expect(res.roomUnitPriceFcfa).toBe(120000);
    expect(res.totalFcfa).toBe(150000);
  });

  it('exige un motif valide pour la surcharge manuelle direction', () => {
    expect(() =>
      calculateSeminarBookingPrice({
        startDateIso: '2026-12-20',
        endDateIso: '2026-12-20',
        participantsCount: 10,
        coffeeBreak: false,
        lunchOption: 'NONE',
        catalogItems: CATALOG,
        overrideTotalFcfa: 80000,
        priceOverrideReason: 'ok',
      }),
    ).toThrow(/motif obligatoire/i);

    const overridden = calculateSeminarBookingPrice({
      startDateIso: '2026-12-20',
      endDateIso: '2026-12-21',
      participantsCount: 10,
      coffeeBreak: false,
      lunchOption: 'NONE',
      catalogItems: CATALOG,
      overrideTotalFcfa: 160000,
      priceOverrideReason: 'Partenaire ONG Thiès',
    });
    expect(overridden.totalFcfa).toBe(160000);
    expect(overridden.summaryLine).toContain('Prix fixé par la direction');
  });

  it('refuse une date de fin antérieure à la date de début', () => {
    expect(() => computeSeminarDaysCount('2026-12-14', '2026-12-12')).toThrow(/postérieure/i);
  });

  it('formate correctement les messages de conflit avec et sans nom', () => {
    expect(formatSeminarConflictMessage('2026-12-12', '2026-12-13', 'SONATEL', true)).toBe(
      'La salle est déjà réservée du 12 au 13 déc. par SONATEL.',
    );
    expect(formatSeminarConflictMessage('2026-12-12', '2026-12-12', 'ONG Dakar', true)).toBe(
      'La salle est déjà réservée le 12 déc. par ONG Dakar.',
    );
    expect(formatSeminarConflictMessage('2026-12-12', '2026-12-13', 'SONATEL', false)).toBe(
      'La salle est déjà réservée du 12 au 13 déc.',
    );
  });

  it('respecte le fuseau Africa/Dakar à minuit (23:59:59 vs 00:00:00 UTC)', () => {
    expect(getDakarTodayIso(new Date('2026-12-12T23:59:59.000Z'))).toBe('2026-12-12');
    expect(getDakarTodayIso(new Date('2026-12-13T00:00:00.000Z'))).toBe('2026-12-13');
    expect(getDakarHour(new Date('2026-12-12T17:00:00.000Z'))).toBe(17);
    expect(addDaysDakarIso('2026-12-31', 1)).toBe('2027-01-01');
  });
});

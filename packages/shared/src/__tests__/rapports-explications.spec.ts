import {
  buildAccommodationTilePhrase,
  buildEvolutionCasePhrase,
  buildOccupancyByDayCasePhrase,
  buildOccupancyTilePhrase,
  buildPaymentsCasePhrase,
  buildRestaurantTilePhrase,
  buildRoomCategoryCasePhrase,
  buildSourcesCasePhrase,
  buildTopDishesCasePhrase,
  buildWeekdayCasePhrase,
  buildWeeklySalesCasePhrase,
  formatRapportsOccupancyVariationPhrase,
  formatRapportsVariationPhrase,
  getAdditionalEvolutionInsights,
  getRapportsEvolutionTrendLabel,
  RAPPORTS_CAUSAL_WORDS_REGEX,
  RAPPORTS_CHART_COPY,
  RAPPORTS_COMPARE_HELP,
  RAPPORTS_DAILY_TABLE_INTRO,
  RAPPORTS_FORBIDDEN_WORDS_REGEX,
  RAPPORTS_GLOSSARY_SIMPLE,
  RAPPORTS_INTRO_GUIDE,
  RAPPORTS_TILE_COPY,
} from '../rapports-explications';
import { RapportsResponse } from '../rapports';
import { SEED_ROOM_TYPES } from '../rooms';

function countSentenceWords(sentence: string): number {
  const cleaned = sentence
    .replace(/[▲▼•]/g, ' ')
    .replace(/[:;,()«»"]/g, ' ')
    .trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

function assertSimplePlainText(text: string): void {
  expect(text).not.toMatch(RAPPORTS_FORBIDDEN_WORDS_REGEX);
  expect(text).not.toMatch(RAPPORTS_CAUSAL_WORDS_REGEX);
  // Aucun nom ou montant d'exemple écrit en dur
  expect(text).not.toMatch(/Thiéboudienne|764\s*000|320\s*000/i);

  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const sentence of sentences) {
    expect(countSentenceWords(sentence)).toBeLessThanOrEqual(18);
  }
}

function makeRichReport(): RapportsResponse {
  return {
    period: '30j',
    periodLabel: '30 derniers jours',
    startDateIso: '2026-10-16',
    endDateIso: '2026-11-14',
    timezone: 'Africa/Dakar',
    generatedAt: '2026-11-14T12:00:00.000Z',
    hotelName: 'Résidence Blue',
    activeRoomsCount: 12,
    hasData: true,
    previousPeriodHasData: true,
    tiles: {
      revenue: { amountFcfa: 1000000, deltaPercent: 12 },
      accommodation: { amountFcfa: 660000, sharePercent: 66 },
      restaurant: { amountFcfa: 280000, sharePercent: 28 },
      occupancy: {
        averagePercent: 58,
        occupiedRoomNights: 210,
        capacityRoomNights: 360,
        deltaPercent: 5,
      },
      collected: { amountFcfa: 1050000, deltaPercent: -8 },
      remaining: { amountFcfa: 90000 },
    },
    evolution: {
      granularity: 'day',
      trendLabel: 'Tendance sur 7 jours',
      totalFcfa: 1000000,
      averageFcfa: 50000,
      points: [
        {
          key: '2026-11-10',
          label: '10 nov.',
          fullDateLabel: 'mardi 10 nov.',
          amountFcfa: 120000,
          accommodationFcfa: 80000,
          restaurantFcfa: 40000,
          otherFcfa: 0,
          trendFcfa: 100000,
        },
        {
          key: '2026-11-14',
          label: '14 nov.',
          fullDateLabel: 'samedi 14 nov.',
          amountFcfa: 245000,
          accommodationFcfa: 190000,
          restaurantFcfa: 55000,
          otherFcfa: 0,
          trendFcfa: 150000,
        },
      ],
      topPoints: [{ key: '2026-11-14', label: '14 nov.', amountFcfa: 245000, rank: 1 }],
      lowestPoint: { key: '2026-11-10', label: '10 nov.', amountFcfa: 120000 },
      bestPoint: { key: '2026-11-14', label: '14 nov.', amountFcfa: 245000 },
      insights: [
        { type: 'total', direction: 'up', text: 'Sur les 30 derniers jours : 1 000 000 FCFA.' },
        {
          type: 'best_worst',
          text: 'Meilleur jour : samedi 14 nov., 245 000 FCFA. Jour le plus faible : mardi 10 nov., 120 000 FCFA.',
        },
        { type: 'trend', direction: 'up', text: 'La deuxième quinzaine est en hausse de 10 %.' },
      ],
    },
    salesByTypeByWeek: [
      {
        weekKey: '2026-11-09',
        label: '09 nov. - 15 nov.',
        accommodationFcfa: 450000,
        restaurantFcfa: 100000,
        otherFcfa: 50000,
        totalFcfa: 600000,
      },
    ],
    occupancyByDay: {
      averageRooms: 7.2,
      averagePercent: 60,
      activeRoomsCount: 12,
      points: [
        { dateIso: '2026-11-10', label: '10 nov.', occupiedRooms: 5, activeRooms: 12, percent: 42 },
        { dateIso: '2026-11-14', label: '14 nov.', occupiedRooms: 10, activeRooms: 12, percent: 83 },
      ],
    },
    paymentsByMethod: {
      totalFcfa: 1050000,
      items: [
        { method: 'ORANGE_MONEY', label: 'Orange Money', amountFcfa: 525000, percent: 50 },
        { method: 'WAVE', label: 'Wave', amountFcfa: 525000, percent: 50 },
      ],
    },
    reservationSources: {
      totalCount: 10,
      items: [
        { source: 'RECEPTION', label: 'Réception directe', count: 6, percent: 60 },
        { source: 'BOOKING', label: 'Booking.com', count: 4, percent: 40 },
      ],
    },
    salesByRoomCategory: {
      totalFcfa: 660000,
      items: [
        { category: 'Deluxe', amountFcfa: 396000, sharePercent: 60, nightsCount: 12 },
        { category: 'Standard', amountFcfa: 264000, sharePercent: 40, nightsCount: 10 },
      ],
    },
    weekdayAverages: [
      { weekdayIndex: 0, label: 'Lundi', averageFcfa: 50000, totalFcfa: 200000, daysCount: 4 },
      { weekdayIndex: 5, label: 'Samedi', averageFcfa: 180000, totalFcfa: 720000, daysCount: 4 },
    ],
    topDishes: [{ name: 'Yassa Poulet', quantity: 24, amountFcfa: 192000 }],
    dailyTable: {
      activeRoomsCount: 12,
      rows: Array.from({ length: 30 }, (_, idx) => ({
        dateIso: `2026-11-${String((idx % 28) + 1).padStart(2, '0')}`,
        label: `${(idx % 28) + 1} nov. 2026`,
        occupiedRooms: 7,
        activeRooms: 12,
        accommodationFcfa: 20000,
        restaurantFcfa: 10000,
        otherFcfa: 0,
        totalFcfa: 30000,
      })),
      totals: {
        occupiedRoomNights: 210,
        capacityRoomNights: 360,
        accommodationFcfa: 600000,
        restaurantFcfa: 300000,
        otherFcfa: 0,
        totalFcfa: 900000,
      },
    },
  };
}

describe('rapports-explications (textes simples et fonctions pures)', () => {
  it('respecte les règles d’écriture (<= 18 mots, zéro mot interdit, zéro causalité) sur tous les textes fixes et le glossaire', () => {
    assertSimplePlainText(RAPPORTS_INTRO_GUIDE.title);
    for (const line of RAPPORTS_INTRO_GUIDE.lines) {
      assertSimplePlainText(line);
    }
    assertSimplePlainText(RAPPORTS_COMPARE_HELP);
    assertSimplePlainText(RAPPORTS_DAILY_TABLE_INTRO);
    assertSimplePlainText(getRapportsEvolutionTrendLabel('day'));
    assertSimplePlainText(getRapportsEvolutionTrendLabel('week'));

    for (const copy of Object.values(RAPPORTS_TILE_COPY)) {
      if (copy.taxTag) assertSimplePlainText(copy.taxTag);
      assertSimplePlainText(copy.description);
    }

    for (const copy of Object.values(RAPPORTS_CHART_COPY)) {
      assertSimplePlainText(copy.voir);
      assertSimplePlainText(copy.lire);
      if (copy.aSavoir) assertSimplePlainText(copy.aSavoir);
    }

    for (const entry of RAPPORTS_GLOSSARY_SIMPLE) {
      assertSimplePlainText(entry.term);
      assertSimplePlainText(entry.explanation);
    }
  });

  it('cite les categories de chambre reelles du code dans le diagramme', () => {
    const categoriesCopy = RAPPORTS_CHART_COPY.salesByRoomCategory.voir;
    for (const roomType of SEED_ROOM_TYPES) {
      expect(categoriesCopy).toContain(roomType.name);
    }
    expect(categoriesCopy).not.toMatch(/Deluxe|Suite/i);
  });

  it('formate les variations financières et les points d’occupation avec symbole et hausse/baisse', () => {
    const up = formatRapportsVariationPhrase(12);
    const down = formatRapportsVariationPhrase(-8);
    const flat = formatRapportsVariationPhrase(0);
    expect(up).toContain('▲');
    expect(up.toLowerCase()).toContain('hausse');
    expect(up).toContain('12 % de plus');
    expect(down).toContain('▼');
    expect(down.toLowerCase()).toContain('baisse');
    expect(down).toContain('8 % de moins');
    expect(flat).toContain('Identique');

    const occUp = formatRapportsOccupancyVariationPhrase(5);
    const occDown = formatRapportsOccupancyVariationPhrase(-1);
    const occFlat = formatRapportsOccupancyVariationPhrase(0);
    expect(occUp).toContain('▲');
    expect(occUp.toLowerCase()).toContain('hausse');
    expect(occUp).toContain('5 points de plus');
    expect(occUp).not.toContain('%');
    expect(occDown).toContain('▼');
    expect(occDown).toContain('1 point de moins');
    expect(occFlat).toContain('Identique');

    for (const s of [up, down, flat, occUp, occDown, occFlat]) {
      assertSimplePlainText(s);
    }
  });

  it('calcule toutes les phrases « Dans votre cas » à partir des données réelles sans les doubler', () => {
    const rep = makeRichReport();
    const phrases = [
      buildAccommodationTilePhrase(rep),
      buildRestaurantTilePhrase(rep),
      buildOccupancyTilePhrase(rep),
      buildEvolutionCasePhrase(rep),
      buildWeeklySalesCasePhrase(rep),
      buildOccupancyByDayCasePhrase(rep),
      buildWeekdayCasePhrase(rep),
      buildPaymentsCasePhrase(rep),
      buildSourcesCasePhrase(rep),
      buildRoomCategoryCasePhrase(rep),
      buildTopDishesCasePhrase(rep),
    ];

    expect(phrases[0]).toBe('Sur 100 FCFA vendus, 66 viennent des chambres.');
    expect(phrases[1]).toBe('Sur 100 FCFA vendus, 28 viennent du restaurant et du bar.');
    expect(phrases[2]).toBe('Chaque nuit, environ 7 chambres sur 12 étaient occupées.');
    expect(phrases[3]).toBe('Meilleur jour : samedi 14 nov., 245 000 FCFA.');
    expect(phrases[4]).toBe('Semaine du 9 au 15 nov. : 600 000 FCFA, dont 75 % pour les chambres.');
    expect(phrases[5]).toBe('Jour le plus rempli : 14 nov., 10 chambres sur 12.');
    expect(phrases[6]).toBe('Votre meilleur jour est le samedi.');
    expect(phrases[7]).toBe("Le plus utilisé : Orange Money, 50 % de l'argent reçu.");
    expect(phrases[8]).toBe('Le plus fréquent : Réception directe, 60 % des réservations.');
    expect(phrases[9]).toBe('La catégorie qui rapporte le plus : Deluxe, 60 % des ventes de chambres.');
    expect(phrases[10]).toBe('Le plus commandé : Yassa Poulet, 24 fois.');

    for (const p of phrases) {
      expect(p).not.toBeNull();
      assertSimplePlainText(p!);
    }

    // Les insights additionnels ne répètent pas best_worst déjà affiché dans « Dans votre cas »
    const additional = getAdditionalEvolutionInsights(rep);
    expect(additional.find((i) => i.type === 'best_worst')).toBeUndefined();
    expect(additional.length).toBe(2);
  });

  it('renvoie null quand les données manquent (période vide, 1 seul jour, moins de 3 semaines)', () => {
    const empty: RapportsResponse = {
      period: '30j',
      periodLabel: '30 derniers jours',
      startDateIso: '2026-10-16',
      endDateIso: '2026-11-14',
      timezone: 'Africa/Dakar',
      generatedAt: '2026-11-14T12:00:00.000Z',
      hotelName: 'Résidence Blue',
      activeRoomsCount: 12,
      hasData: false,
      previousPeriodHasData: false,
    };

    expect(buildAccommodationTilePhrase(empty)).toBeNull();
    expect(buildRestaurantTilePhrase(empty)).toBeNull();
    expect(buildOccupancyTilePhrase(empty)).toBeNull();
    expect(buildEvolutionCasePhrase(empty)).toBeNull();
    expect(buildWeeklySalesCasePhrase(empty)).toBeNull();
    expect(buildOccupancyByDayCasePhrase(empty)).toBeNull();
    expect(buildWeekdayCasePhrase(empty)).toBeNull();
    expect(buildPaymentsCasePhrase(empty)).toBeNull();
    expect(buildSourcesCasePhrase(empty)).toBeNull();
    expect(buildRoomCategoryCasePhrase(empty)).toBeNull();
    expect(buildTopDishesCasePhrase(empty)).toBeNull();

    // 1 seul jour non nul dans evolution -> null
    const singleDay = makeRichReport();
    singleDay.evolution!.points = [singleDay.evolution!.points[0]];
    expect(buildEvolutionCasePhrase(singleDay)).toBeNull();

    // Moins de 3 semaines (14 jours) -> buildWeekdayCasePhrase renvoie null
    const twoWeeks = makeRichReport();
    twoWeeks.dailyTable!.rows = twoWeeks.dailyTable!.rows.slice(0, 14);
    expect(buildWeekdayCasePhrase(twoWeeks)).toBeNull();
  });
});

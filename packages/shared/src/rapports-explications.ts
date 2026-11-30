import { RapportsEvolutionInsight, RapportsResponse } from './rapports';

export interface RapportsChartCopy {
  voir: string;
  lire: string;
  aSavoir?: string;
}

export interface RapportsTileCopy {
  taxTag?: 'avant les taxes' | 'taxes comprises';
  description: string;
}

export interface RapportsGlossaryEntry {
  term: string;
  explanation: string;
}

/**
 * Liste des mots techniques interdits dans les textes visibles de l'écran Rapports,
 * du PDF et de l'Excel (vérifiés par les tests automatisés).
 */
export const RAPPORTS_FORBIDDEN_WORDS_REGEX =
  /\b(HT|TTC|RevPAR|ADR|ALOS|avoirs?|créances?|soldes?|moyenne\s+mobile|médianes?|taux|indicateurs?|granularités?|canal|canaux|ventilations?|no-?shows?|KPI|tendances?|hors\s+taxes)\b/i;

/**
 * Formules de causalité interdites : les chiffres décrivent les faits, jamais le « pourquoi ».
 */
export const RAPPORTS_CAUSAL_WORDS_REGEX =
  /(à cause de|en raison de|parce que|grâce à|expliqué par)/i;

export const RAPPORTS_INTRO_GUIDE = {
  title: 'Lire ce rapport en 1 minute',
  lines: [
    "Une vente est comptée le jour où la note est faite. C'est souvent le jour du départ du client.",
    'Les notes annulées ne comptent pas. Les corrections de note sont déjà retirées.',
    "Les ventes sont avant les taxes. L'argent encaissé est taxes comprises.",
    'Les jours et les heures sont ceux de Dakar.',
  ],
} as const;

export const RAPPORTS_COMPARE_HELP =
  'Comparer : on met à côté la période juste avant, de la même durée.';

export const RAPPORTS_EXPLANATIONS_TOGGLE_LABEL = 'Explications';

export const RAPPORTS_EVOLUTION_TREND_LABELS = {
  day: 'Direction générale sur 7 jours',
  other: 'Direction générale',
} as const;

export const RAPPORTS_TILE_COPY: Record<
  'revenue' | 'accommodation' | 'restaurant' | 'occupancy' | 'collected' | 'remaining',
  RapportsTileCopy
> = {
  revenue: {
    taxTag: 'avant les taxes',
    description:
      "Tout ce que l'hôtel a vendu pendant ces jours. Les notes corrigées sont déjà ajustées.",
  },
  accommodation: {
    taxTag: 'avant les taxes',
    description: 'La part des ventes qui vient des chambres.',
  },
  restaurant: {
    taxTag: 'avant les taxes',
    description: 'La part des ventes qui vient des repas et des boissons.',
  },
  occupancy: {
    description: 'En moyenne, combien de chambres avaient un client chaque nuit.',
  },
  collected: {
    taxTag: 'taxes comprises',
    description:
      "L'argent vraiment payé : espèces, Orange Money, Wave, carte ou virement. Il peut dépasser les ventes : il compte les taxes et d'anciennes notes.",
  },
  remaining: {
    taxTag: 'taxes comprises',
    description:
      "L'argent encore dû sur les notes de cette période. Il n'est pas perdu : il n'est pas encore payé.",
  },
};

export const RAPPORTS_CHART_COPY: Record<
  | 'evolution'
  | 'salesByWeek'
  | 'occupancyByDay'
  | 'weekdayAverages'
  | 'paymentsByMethod'
  | 'reservationSources'
  | 'salesByRoomCategory'
  | 'topDishes',
  RapportsChartCopy
> = {
  evolution: {
    voir: "Chaque barre montre les ventes d'un jour, d'une semaine ou d'un mois. La ligne verte montre la direction générale. Les pointillés montrent la période d'avant.",
    lire: 'Plus la barre est haute, plus on a vendu. Une étoile marque les meilleurs jours.',
    aSavoir:
      "Un jour sans barre veut dire aucune note faite ce jour-là. Un client pouvait quand même dormir à l'hôtel.",
  },
  salesByWeek: {
    voir: 'Chaque barre est une semaine, du lundi au dimanche. Les couleurs montrent chambres, restaurant et bar, et autres.',
    lire: 'Plus une couleur est grande, plus elle pèse dans la semaine.',
  },
  occupancyByDay: {
    voir: 'Chaque barre dit combien de chambres avaient un client cette nuit-là. La ligne en pointillés est la moyenne.',
    lire: "Une barre au maximum veut dire que l'hôtel est complet.",
  },
  weekdayAverages: {
    voir: 'Pour chaque jour de la semaine, la moyenne des ventes.',
    lire: 'La barre la plus haute est le jour qui vend le plus.',
    aSavoir: 'Une vente est comptée le jour où la note est faite.',
  },
  paymentsByMethod: {
    voir: 'Comment les clients ont payé.',
    lire: 'La plus grande part est la façon de payer la plus utilisée.',
  },
  reservationSources: {
    voir: 'Comment les clients sont arrivés : réception, téléphone, WhatsApp, en ligne ou sans réservation.',
    lire: 'La plus grande part montre comment arrivent le plus de clients.',
  },
  salesByRoomCategory: {
    voir: 'Ce que chaque sorte de chambre a rapporté : Standard, Confort, Appartement.',
    lire: 'La plus grande part est la catégorie qui rapporte le plus.',
  },
  topDishes: {
    voir: "Les plats commandés le plus souvent. La barre compte le nombre de plats, pas l'argent.",
    lire: 'Le premier plat en haut est le plus commandé.',
    aSavoir: 'Un plat très commandé ne rapporte pas toujours le plus.',
  },
};

export const RAPPORTS_DAILY_TABLE_INTRO =
  'Chaque ligne est un jour. On voit les chambres occupées et les ventes. Le total est en bas.';

export const RAPPORTS_GLOSSARY_SIMPLE: readonly RapportsGlossaryEntry[] = [
  {
    term: 'Avant les taxes',
    explanation: "Le prix des ventes sans la TVA et sans la taxe de séjour.",
  },
  {
    term: 'Taxes comprises',
    explanation: 'Le montant complet payé par le client, avec toutes les taxes.',
  },
  {
    term: "Chiffre d'affaires",
    explanation: "Tout ce que l'hôtel a vendu sur la période, avant les taxes.",
  },
  {
    term: 'Correction de note',
    explanation: 'Une note qui annule ou réduit une vente déjà faite.',
  },
  {
    term: 'Argent encaissé',
    explanation: "L'argent réellement reçu des clients, taxes comprises.",
  },
  {
    term: 'Reste à encaisser',
    explanation: "L'argent encore à recevoir sur les notes de la période.",
  },
  {
    term: 'Chambres occupées',
    explanation: 'Le nombre moyen de chambres avec un client chaque nuit.',
  },
  {
    term: 'Direction générale',
    explanation: 'La ligne verte qui suit le mouvement global des ventes.',
  },
  {
    term: 'Période précédente',
    explanation: 'Les jours juste avant la période choisie, sur la même durée.',
  },
  {
    term: 'Points',
    explanation: "L'écart direct entre deux pourcentages de chambres occupées.",
  },
  {
    term: 'Client de passage',
    explanation: "Un client venu directement à l'hôtel sans réserver avant.",
  },
  {
    term: 'Heure de Dakar',
    explanation: "Le calendrier utilisé pour ranger chaque vente et paiement au bon jour.",
  },
];

export function formatRapportsFcfaSimple(amount: number | undefined | null): string {
  const safe = Math.round(Number(amount) || 0);
  const formatted = new Intl.NumberFormat('fr-FR', {
    maximumFractionDigits: 0,
  })
    .format(safe)
    .replace(/\u202f/g, ' ')
    .replace(/\u00a0/g, ' ');
  return `${formatted} FCFA`;
}

function cleanShortDateLabel(raw: string): string {
  const trimmed = raw.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    const months = [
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
    ];
    const day = Number(isoMatch[3]);
    const month = months[Number(isoMatch[2]) - 1] || isoMatch[2];
    return `${day} ${month}`;
  }
  return trimmed.replace(/^0(\d\b)/, '$1');
}

function formatWeekTitle(rawLabel: string): string {
  const cleaned = rawLabel.trim();
  const rangeMatch = /^(\d{1,2})\s+([a-zéû.]+)\s*[-–]\s*(\d{1,2})\s+([a-zéû.]+)$/i.exec(cleaned);
  if (rangeMatch) {
    const d1 = Number(rangeMatch[1]);
    const m1 = rangeMatch[2];
    const d2 = Number(rangeMatch[3]);
    const m2 = rangeMatch[4];
    if (m1.toLowerCase() === m2.toLowerCase()) {
      return `Semaine du ${d1} au ${d2} ${m2}`;
    }
    return `Semaine du ${d1} ${m1} au ${d2} ${m2}`;
  }
  return `Semaine du ${cleaned.replace(/^Sem\.\s*/i, '')}`;
}

/**
 * Variation en pourcentage pour les tuiles financières (toujours avec symbole + mot hausse/baisse).
 */
export function formatRapportsVariationPhrase(deltaPercent: number): string {
  const abs = Math.abs(Math.round(deltaPercent));
  if (deltaPercent > 0) {
    return `▲ Hausse : ${abs} % de plus que la période précédente.`;
  }
  if (deltaPercent < 0) {
    return `▼ Baisse : ${abs} % de moins que la période précédente.`;
  }
  return 'Identique à la période précédente.';
}

/**
 * Variation en points pour les chambres occupées (jamais en pourcentage relatif).
 */
export function formatRapportsOccupancyVariationPhrase(deltaPoints: number): string {
  const abs = Math.abs(Math.round(deltaPoints));
  const unit = abs > 1 ? 'points' : 'point';
  if (deltaPoints > 0) {
    return `▲ Hausse : ${abs} ${unit} de plus que la période d'avant.`;
  }
  if (deltaPoints < 0) {
    return `▼ Baisse : ${abs} ${unit} de moins que la période d'avant.`;
  }
  return "Identique à la période d'avant.";
}

export function getRapportsEvolutionTrendLabel(granularity: 'day' | 'week' | 'month'): string {
  return granularity === 'day'
    ? RAPPORTS_EVOLUTION_TREND_LABELS.day
    : RAPPORTS_EVOLUTION_TREND_LABELS.other;
}

export function buildAccommodationTilePhrase(report: RapportsResponse | null | undefined): string | null {
  const tile = report?.tiles?.accommodation;
  if (!tile || tile.amountFcfa <= 0) return null;
  const pct = Math.max(0, Math.round(tile.sharePercent));
  return `Sur 100 FCFA vendus, ${pct} viennent des chambres.`;
}

export function buildRestaurantTilePhrase(report: RapportsResponse | null | undefined): string | null {
  const tile = report?.tiles?.restaurant;
  if (!tile || tile.amountFcfa <= 0) return null;
  const pct = Math.max(0, Math.round(tile.sharePercent));
  return `Sur 100 FCFA vendus, ${pct} viennent du restaurant et du bar.`;
}

export function buildOccupancyTilePhrase(report: RapportsResponse | null | undefined): string | null {
  const occTile = report?.tiles?.occupancy;
  if (!occTile || occTile.occupiedRoomNights <= 0 || occTile.capacityRoomNights <= 0) {
    return null;
  }
  const activeRooms = report?.occupancyByDay?.activeRoomsCount ?? report?.activeRoomsCount ?? 0;
  if (activeRooms <= 0) return null;

  const avgRooms =
    report?.occupancyByDay !== undefined
      ? Math.round(report.occupancyByDay.averageRooms)
      : Math.round((occTile.averagePercent * activeRooms) / 100);
  const clamped = Math.max(0, Math.min(activeRooms, avgRooms));
  const roomWord = clamped > 1 ? 'chambres' : 'chambre';
  const verb = clamped > 1 ? 'étaient occupées' : 'était occupée';
  return `Chaque nuit, environ ${clamped} ${roomWord} sur ${activeRooms} ${verb}.`;
}

/**
 * Phrase « Dans votre cas » pour le diagramme Évolution du chiffre d'affaires.
 * Retourne null s'il manque des données (< 2 points non nuls).
 */
export function buildEvolutionCasePhrase(report: RapportsResponse | null | undefined): string | null {
  const evo = report?.evolution;
  if (evo) {
    const nonZeroCount = evo.points.filter((p) => p.amountFcfa !== 0).length;
    if (nonZeroCount < 2 || evo.bestPoint.amountFcfa <= 0) return null;
    const bestFull =
      evo.points.find((p) => p.key === evo.bestPoint.key)?.fullDateLabel ??
      cleanShortDateLabel(evo.bestPoint.label);
    const labelPrefix = evo.granularity === 'day' ? 'Meilleur jour' : 'Meilleure période';
    return `${labelPrefix} : ${bestFull}, ${formatRapportsFcfaSimple(evo.bestPoint.amountFcfa)}.`;
  }

  const fallback = report?.revenueEvolution;
  if (!fallback) return null;
  const nonZeroCount = fallback.points.filter((p) => p.amountFcfa !== 0).length;
  if (nonZeroCount < 2 || fallback.bestPoint.amountFcfa <= 0) return null;
  const labelPrefix = fallback.granularity === 'day' ? 'Meilleur jour' : 'Meilleure période';
  return `${labelPrefix} : ${cleanShortDateLabel(fallback.bestPoint.label)}, ${formatRapportsFcfaSimple(fallback.bestPoint.amountFcfa)}.`;
}

/**
 * Retourne les phrases serveur d'évolution sans répéter le « Meilleur jour »
 * déjà mis en avant dans « Dans votre cas ».
 */
export function getAdditionalEvolutionInsights(
  report: RapportsResponse | null | undefined,
): RapportsEvolutionInsight[] {
  const insights = report?.evolution?.insights;
  if (!insights?.length) return [];
  const hasBestCase = buildEvolutionCasePhrase(report) !== null;
  return hasBestCase ? insights.filter((i) => i.type !== 'best_worst') : [...insights];
}

export function buildWeeklySalesCasePhrase(report: RapportsResponse | null | undefined): string | null {
  const weeks = report?.salesByTypeByWeek;
  if (!weeks?.length) return null;
  const best = weeks.reduce((acc, w) => (w.totalFcfa > acc.totalFcfa ? w : acc), weeks[0]);
  if (!best || best.totalFcfa <= 0) return null;

  const hebPct = Math.round((Math.max(0, best.accommodationFcfa) * 100) / best.totalFcfa);
  const restPct = Math.round((Math.max(0, best.restaurantFcfa) * 100) / best.totalFcfa);
  const title = formatWeekTitle(best.label);

  if (hebPct >= restPct && hebPct > 0) {
    return `${title} : ${formatRapportsFcfaSimple(best.totalFcfa)}, dont ${hebPct} % pour les chambres.`;
  }
  if (restPct > 0) {
    return `${title} : ${formatRapportsFcfaSimple(best.totalFcfa)}, dont ${restPct} % pour le restaurant et le bar.`;
  }
  return `${title} : ${formatRapportsFcfaSimple(best.totalFcfa)}.`;
}

export function buildOccupancyByDayCasePhrase(
  report: RapportsResponse | null | undefined,
): string | null {
  const occ = report?.occupancyByDay;
  if (!occ?.points?.length) return null;
  const peak = occ.points.reduce(
    (acc, p) => (p.occupiedRooms > acc.occupiedRooms ? p : acc),
    occ.points[0],
  );
  if (!peak || peak.occupiedRooms <= 0) return null;
  const unit = peak.occupiedRooms > 1 ? 'chambres' : 'chambre';
  return `Jour le plus rempli : ${cleanShortDateLabel(peak.label)}, ${peak.occupiedRooms} ${unit} sur ${peak.activeRooms}.`;
}

/**
 * Phrase « Dans votre cas » pour Jours de la semaine :
 * affichée uniquement s'il y a au moins 3 semaines (21 jours) de données et un jour gagnant unique.
 */
export function buildWeekdayCasePhrase(report: RapportsResponse | null | undefined): string | null {
  const items = report?.weekdayAverages;
  if (!items?.length) return null;

  const totalDays =
    report?.dailyTable?.rows?.length ??
    items.reduce((sum, item) => sum + (item.daysCount || 0), 0);
  if (totalDays < 21) return null;

  const maxAvg = Math.max(...items.map((d) => d.averageFcfa), 0);
  if (maxAvg <= 0) return null;
  const bestItems = items.filter((d) => d.averageFcfa === maxAvg);
  if (bestItems.length !== 1) return null;

  return `Votre meilleur jour est le ${bestItems[0].label.toLowerCase()}.`;
}

export function buildPaymentsCasePhrase(report: RapportsResponse | null | undefined): string | null {
  const pay = report?.paymentsByMethod;
  if (!pay?.items?.length || pay.totalFcfa <= 0) return null;
  const top = pay.items.reduce(
    (acc, it) => (it.amountFcfa > acc.amountFcfa ? it : acc),
    pay.items[0],
  );
  if (!top || top.amountFcfa <= 0) return null;
  return `Le plus utilisé : ${top.label}, ${Math.round(top.percent)} % de l'argent reçu.`;
}

export function buildSourcesCasePhrase(report: RapportsResponse | null | undefined): string | null {
  const src = report?.reservationSources;
  if (!src?.items?.length || src.totalCount <= 0) return null;
  const top = src.items.reduce((acc, it) => (it.count > acc.count ? it : acc), src.items[0]);
  if (!top || top.count <= 0) return null;
  return `Le plus fréquent : ${top.label}, ${Math.round(top.percent)} % des réservations.`;
}

export function buildRoomCategoryCasePhrase(
  report: RapportsResponse | null | undefined,
): string | null {
  const cats = report?.salesByRoomCategory;
  if (!cats?.items?.length || cats.totalFcfa <= 0) return null;
  const top = cats.items.reduce(
    (acc, it) => (it.amountFcfa > acc.amountFcfa ? it : acc),
    cats.items[0],
  );
  if (!top || top.amountFcfa <= 0) return null;
  return `La catégorie qui rapporte le plus : ${top.category}, ${Math.round(top.sharePercent)} % des ventes de chambres.`;
}

export function buildTopDishesCasePhrase(report: RapportsResponse | null | undefined): string | null {
  const dishes = report?.topDishes;
  if (!dishes?.length) return null;
  const top = dishes[0];
  if (!top || top.quantity <= 0) return null;
  return `Le plus commandé : ${top.name}, ${top.quantity} fois.`;
}

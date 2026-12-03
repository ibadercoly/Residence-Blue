import * as ExcelJS from 'exceljs';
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
  RAPPORTS_CHART_COPY,
  RAPPORTS_COMPARE_HELP,
  RAPPORTS_DAILY_TABLE_INTRO,
  RAPPORTS_GLOSSARY_SIMPLE,
  RAPPORTS_INTRO_GUIDE,
  RAPPORTS_TILE_COPY,
  RapportsResponse,
} from '@residence-blue/shared';
import { sanitizeSpreadsheetCell } from '../common/utils/spreadsheet.util';

const FCFA_NUM_FMT = '#,##0 "FCFA"';

function styleHeaderRow(row: ExcelJS.Row): void {
  row.font = { bold: true, color: { argb: 'FF161D20' } };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFEEF5F9' },
  };
}

/**
 * Génère le classeur Excel (.xlsx) avec la feuille « Lisez-moi » (explications simples et glossaire)
 * suivie des 4 feuilles de chiffres (formules SUM et en-têtes figés inchangés).
 */
export async function generateRapportsExcelBuffer(params: {
  report: RapportsResponse;
  generatedDateLabel: string;
}): Promise<Buffer> {
  const { report, generatedDateLabel } = params;
  const ExcelJSClass: any = (ExcelJS as any).default || ExcelJS;
  const workbook: ExcelJS.Workbook = new ExcelJSClass.Workbook();
  workbook.creator = report.hotelName;
  workbook.created = new Date();

  // 0. Feuille Lisez-moi : guide simple + explications + glossaire
  const wsGuide = workbook.addWorksheet('Lisez-moi', {
    views: [{ state: 'frozen', ySplit: 3 }],
  });
  wsGuide.columns = [
    { width: 32 },
    { width: 88 },
  ];

  wsGuide.addRow([
    sanitizeSpreadsheetCell(report.hotelName),
    sanitizeSpreadsheetCell(`${RAPPORTS_INTRO_GUIDE.title} — ${report.periodLabel}`),
  ]).font = { bold: true, size: 13 };
  wsGuide.addRow([
    `Période : du ${report.startDateIso} au ${report.endDateIso}`,
    `Généré le ${generatedDateLabel}`,
  ]);

  const guideIntroHeader = wsGuide.addRow(['Règle de lecture', 'Explication simple']);
  styleHeaderRow(guideIntroHeader);
  for (const line of RAPPORTS_INTRO_GUIDE.lines) {
    wsGuide.addRow(['À retenir', sanitizeSpreadsheetCell(line)]);
  }
  wsGuide.addRow(['Comparer', sanitizeSpreadsheetCell(RAPPORTS_COMPARE_HELP)]);

  wsGuide.addRow([]);
  const tilesExplainHeader = wsGuide.addRow(['Chiffre clé', 'Explication simple']);
  styleHeaderRow(tilesExplainHeader);
  const tileGuideRows: Array<[string, string]> = [
    [
      "Chiffre d'affaires (avant les taxes)",
      RAPPORTS_TILE_COPY.revenue.description,
    ],
    [
      'Hébergement (avant les taxes)',
      [RAPPORTS_TILE_COPY.accommodation.description, buildAccommodationTilePhrase(report)]
        .filter(Boolean)
        .join(' '),
    ],
    [
      'Restaurant et bar (avant les taxes)',
      [RAPPORTS_TILE_COPY.restaurant.description, buildRestaurantTilePhrase(report)]
        .filter(Boolean)
        .join(' '),
    ],
    [
      'Chambres occupées',
      [RAPPORTS_TILE_COPY.occupancy.description, buildOccupancyTilePhrase(report)]
        .filter(Boolean)
        .join(' '),
    ],
    [
      'Argent encaissé (taxes comprises)',
      RAPPORTS_TILE_COPY.collected.description,
    ],
    [
      'Reste à encaisser (taxes comprises)',
      RAPPORTS_TILE_COPY.remaining.description,
    ],
  ];
  for (const [label, desc] of tileGuideRows) {
    wsGuide.addRow([sanitizeSpreadsheetCell(label), sanitizeSpreadsheetCell(desc)]);
  }

  wsGuide.addRow([]);
  const chartsExplainHeader = wsGuide.addRow(['Graphique ou tableau', 'Comment le lire']);
  styleHeaderRow(chartsExplainHeader);
  const chartGuideRows: Array<[string, string]> = [
    [
      "Évolution du chiffre d'affaires",
      [
        RAPPORTS_CHART_COPY.evolution.voir,
        RAPPORTS_CHART_COPY.evolution.lire,
        RAPPORTS_CHART_COPY.evolution.aSavoir,
        buildEvolutionCasePhrase(report),
      ]
        .filter(Boolean)
        .join(' '),
    ],
    [
      'Ventes par type et par semaine',
      [
        RAPPORTS_CHART_COPY.salesByWeek.voir,
        RAPPORTS_CHART_COPY.salesByWeek.lire,
        buildWeeklySalesCasePhrase(report),
      ]
        .filter(Boolean)
        .join(' '),
    ],
    [
      'Chambres occupées par jour',
      [
        RAPPORTS_CHART_COPY.occupancyByDay.voir,
        RAPPORTS_CHART_COPY.occupancyByDay.lire,
        buildOccupancyByDayCasePhrase(report),
      ]
        .filter(Boolean)
        .join(' '),
    ],
    [
      'Jours de la semaine',
      [
        RAPPORTS_CHART_COPY.weekdayAverages.voir,
        RAPPORTS_CHART_COPY.weekdayAverages.lire,
        RAPPORTS_CHART_COPY.weekdayAverages.aSavoir,
        buildWeekdayCasePhrase(report),
      ]
        .filter(Boolean)
        .join(' '),
    ],
    [
      'Argent encaissé par mode de paiement',
      [
        RAPPORTS_CHART_COPY.paymentsByMethod.voir,
        RAPPORTS_CHART_COPY.paymentsByMethod.lire,
        buildPaymentsCasePhrase(report),
      ]
        .filter(Boolean)
        .join(' '),
    ],
    [
      "D'où viennent les réservations",
      [
        RAPPORTS_CHART_COPY.reservationSources.voir,
        RAPPORTS_CHART_COPY.reservationSources.lire,
        buildSourcesCasePhrase(report),
      ]
        .filter(Boolean)
        .join(' '),
    ],
    [
      'Ventes par catégorie de chambre',
      [
        RAPPORTS_CHART_COPY.salesByRoomCategory.voir,
        RAPPORTS_CHART_COPY.salesByRoomCategory.lire,
        buildRoomCategoryCasePhrase(report),
      ]
        .filter(Boolean)
        .join(' '),
    ],
    [
      'Les 10 plats les plus vendus',
      [
        RAPPORTS_CHART_COPY.topDishes.voir,
        RAPPORTS_CHART_COPY.topDishes.lire,
        RAPPORTS_CHART_COPY.topDishes.aSavoir,
        buildTopDishesCasePhrase(report),
      ]
        .filter(Boolean)
        .join(' '),
    ],
    ['Tableau Jour par jour', RAPPORTS_DAILY_TABLE_INTRO],
  ];
  for (const [label, desc] of chartGuideRows) {
    wsGuide.addRow([sanitizeSpreadsheetCell(label), sanitizeSpreadsheetCell(desc)]);
  }

  wsGuide.addRow([]);
  const glossaryHeader = wsGuide.addRow(['Mot', 'Sens simple']);
  styleHeaderRow(glossaryHeader);
  for (const entry of RAPPORTS_GLOSSARY_SIMPLE) {
    wsGuide.addRow([
      sanitizeSpreadsheetCell(entry.term),
      sanitizeSpreadsheetCell(entry.explanation),
    ]);
  }

  // 1. Feuille Résumé
  const wsSummary = workbook.addWorksheet('Résumé', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });
  wsSummary.columns = [
    { width: 34 },
    { width: 22 },
    { width: 36 },
    { width: 64 },
  ];

  wsSummary.addRow([sanitizeSpreadsheetCell(report.hotelName), `Rapport — ${report.periodLabel}`]).font = {
    bold: true,
    size: 13,
  };
  wsSummary.addRow([
    `Période : du ${report.startDateIso} au ${report.endDateIso}`,
    `Généré le ${generatedDateLabel}`,
  ]);
  wsSummary.addRow([
    "Les ventes sont avant les taxes. L'argent encaissé est taxes comprises. Les corrections de note sont déjà retirées.",
  ]);

  const summaryHeader = wsSummary.addRow(['Rubrique', 'Valeur', 'Variation / Part', 'Explication']);
  styleHeaderRow(summaryHeader);

  if (report.tiles?.revenue) {
    const r = wsSummary.addRow([
      "Chiffre d'affaires (avant les taxes)",
      report.tiles.revenue.amountFcfa,
      report.tiles.revenue.deltaPercent !== undefined
        ? formatRapportsVariationPhrase(report.tiles.revenue.deltaPercent)
        : '',
      RAPPORTS_TILE_COPY.revenue.description,
    ]);
    r.getCell(2).numFmt = FCFA_NUM_FMT;
  }
  if (report.tiles?.accommodation) {
    const r = wsSummary.addRow([
      'Hébergement (avant les taxes)',
      report.tiles.accommodation.amountFcfa,
      `${report.tiles.accommodation.sharePercent} %`,
      [RAPPORTS_TILE_COPY.accommodation.description, buildAccommodationTilePhrase(report)]
        .filter(Boolean)
        .join(' '),
    ]);
    r.getCell(2).numFmt = FCFA_NUM_FMT;
  }
  if (report.tiles?.restaurant) {
    const r = wsSummary.addRow([
      'Restaurant et bar (avant les taxes)',
      report.tiles.restaurant.amountFcfa,
      `${report.tiles.restaurant.sharePercent} %`,
      [RAPPORTS_TILE_COPY.restaurant.description, buildRestaurantTilePhrase(report)]
        .filter(Boolean)
        .join(' '),
    ]);
    r.getCell(2).numFmt = FCFA_NUM_FMT;
  }
  if (report.tiles?.occupancy) {
    wsSummary.addRow([
      'Chambres occupées',
      report.tiles.occupancy.occupiedRoomNights,
      report.tiles.occupancy.deltaPercent !== undefined
        ? `${report.tiles.occupancy.averagePercent} % — ${formatRapportsOccupancyVariationPhrase(report.tiles.occupancy.deltaPercent)}`
        : `${report.tiles.occupancy.averagePercent} %`,
      [RAPPORTS_TILE_COPY.occupancy.description, buildOccupancyTilePhrase(report)]
        .filter(Boolean)
        .join(' '),
    ]);
  }
  if (report.tiles?.collected) {
    const r = wsSummary.addRow([
      'Argent encaissé (taxes comprises)',
      report.tiles.collected.amountFcfa,
      report.tiles.collected.deltaPercent !== undefined
        ? formatRapportsVariationPhrase(report.tiles.collected.deltaPercent)
        : '',
      RAPPORTS_TILE_COPY.collected.description,
    ]);
    r.getCell(2).numFmt = FCFA_NUM_FMT;
  }
  if (report.tiles?.remaining) {
    const r = wsSummary.addRow([
      'Reste à encaisser (taxes comprises)',
      report.tiles.remaining.amountFcfa,
      '',
      RAPPORTS_TILE_COPY.remaining.description,
    ]);
    r.getCell(2).numFmt = FCFA_NUM_FMT;
  }

  // Phrases « Ce que dit ce graphique » (évolution du chiffre d'affaires)
  const evoCase = buildEvolutionCasePhrase(report);
  const extraInsights = getAdditionalEvolutionInsights(report);
  if (evoCase || extraInsights.length > 0) {
    wsSummary.addRow([]);
    const evoHead = wsSummary.addRow([
      'Ce que dit le graphique — Évolution du chiffre d’affaires',
      '',
      '',
      '',
    ]);
    styleHeaderRow(evoHead);
    if (evoCase) {
      wsSummary.addRow(['Dans votre cas', '', '', sanitizeSpreadsheetCell(evoCase)]);
    }
    for (const ins of extraInsights) {
      const label = ins.isAlert ? 'Alerte' : 'Constat';
      wsSummary.addRow([label, '', '', sanitizeSpreadsheetCell(ins.text)]);
    }
  }

  // 2. Feuille Jour par jour (inchangée : valeurs numériques et formules SUM conservées)
  const wsDaily = workbook.addWorksheet('Jour par jour', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  wsDaily.columns = [
    { header: 'Jour', key: 'dateIso', width: 16 },
    { header: 'Chambres occupées', key: 'occupied', width: 18 },
    { header: 'Chambres actives', key: 'active', width: 18 },
    { header: 'Hébergement (FCFA)', key: 'heb', width: 20 },
    { header: 'Restaurant et bar (FCFA)', key: 'rest', width: 24 },
    { header: 'Autres (FCFA)', key: 'other', width: 18 },
    { header: 'Total (FCFA)', key: 'total', width: 20 },
  ];
  styleHeaderRow(wsDaily.getRow(1));

  const dailyRows = report.dailyTable?.rows || [];
  dailyRows.forEach((row, idx) => {
    const rowNum = idx + 2;
    const xlRow = wsDaily.addRow([
      sanitizeSpreadsheetCell(row.dateIso),
      row.occupiedRooms,
      row.activeRooms,
      row.accommodationFcfa,
      row.restaurantFcfa,
      row.otherFcfa,
      { formula: `SUM(D${rowNum}:F${rowNum})`, result: row.totalFcfa },
    ]);
    for (const colIdx of [4, 5, 6, 7]) {
      xlRow.getCell(colIdx).numFmt = FCFA_NUM_FMT;
    }
  });

  if (dailyRows.length > 0) {
    const lastRow = dailyRows.length + 1;
    const totalRow = wsDaily.addRow([
      'Total',
      { formula: `SUM(B2:B${lastRow})`, result: report.dailyTable?.totals.occupiedRoomNights ?? 0 },
      { formula: `SUM(C2:C${lastRow})`, result: report.dailyTable?.totals.capacityRoomNights ?? 0 },
      { formula: `SUM(D2:D${lastRow})`, result: report.dailyTable?.totals.accommodationFcfa ?? 0 },
      { formula: `SUM(E2:E${lastRow})`, result: report.dailyTable?.totals.restaurantFcfa ?? 0 },
      { formula: `SUM(F2:F${lastRow})`, result: report.dailyTable?.totals.otherFcfa ?? 0 },
      { formula: `SUM(G2:G${lastRow})`, result: report.dailyTable?.totals.totalFcfa ?? 0 },
    ]);
    totalRow.font = { bold: true };
    for (const colIdx of [4, 5, 6, 7]) {
      totalRow.getCell(colIdx).numFmt = FCFA_NUM_FMT;
    }
  }

  // 3. Feuille Par type et paiement (inchangée : valeurs numériques et formules SUM conservées)
  const wsBreakdown = workbook.addWorksheet('Par type et paiement', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  wsBreakdown.columns = [
    { width: 28 },
    { width: 20 },
    { width: 22 },
    { width: 18 },
    { width: 20 },
  ];

  const weekHead = wsBreakdown.addRow([
    'Semaine',
    'Hébergement (FCFA)',
    'Restaurant et bar (FCFA)',
    'Autres (FCFA)',
    'Total (FCFA)',
  ]);
  styleHeaderRow(weekHead);

  const weeks = report.salesByTypeByWeek || [];
  const weekStartRow = 2;
  weeks.forEach((w, idx) => {
    const rNum = weekStartRow + idx;
    const xlRow = wsBreakdown.addRow([
      sanitizeSpreadsheetCell(w.label),
      w.accommodationFcfa,
      w.restaurantFcfa,
      w.otherFcfa,
      { formula: `SUM(B${rNum}:D${rNum})`, result: w.totalFcfa },
    ]);
    for (const colIdx of [2, 3, 4, 5]) {
      xlRow.getCell(colIdx).numFmt = FCFA_NUM_FMT;
    }
  });
  if (weeks.length > 0) {
    const wLast = weekStartRow + weeks.length - 1;
    const sumHeb = weeks.reduce((acc, w) => acc + (w.accommodationFcfa || 0), 0);
    const sumRest = weeks.reduce((acc, w) => acc + (w.restaurantFcfa || 0), 0);
    const sumOther = weeks.reduce((acc, w) => acc + (w.otherFcfa || 0), 0);
    const sumAll = weeks.reduce((acc, w) => acc + (w.totalFcfa || 0), 0);
    // BUG-040 : renseigner result précalculé sur chaque formule SUM pour affichage correct sur mobile
    const wTot = wsBreakdown.addRow([
      'Total semaines',
      { formula: `SUM(B${weekStartRow}:B${wLast})`, result: sumHeb },
      { formula: `SUM(C${weekStartRow}:C${wLast})`, result: sumRest },
      { formula: `SUM(D${weekStartRow}:D${wLast})`, result: sumOther },
      { formula: `SUM(E${weekStartRow}:E${wLast})`, result: sumAll },
    ]);
    wTot.font = { bold: true };
    for (const colIdx of [2, 3, 4, 5]) {
      wTot.getCell(colIdx).numFmt = FCFA_NUM_FMT;
    }
  }

  wsBreakdown.addRow([]);
  const payHead = wsBreakdown.addRow(['Mode de paiement', 'Montant encaissé (FCFA)', 'Part (%)']);
  styleHeaderRow(payHead);
  const payItems = report.paymentsByMethod?.items || [];
  const payStartRow = wsBreakdown.rowCount + 1;
  payItems.forEach((p) => {
    const xlRow = wsBreakdown.addRow([
      sanitizeSpreadsheetCell(p.label),
      p.amountFcfa,
      `${p.percent} %`,
    ]);
    xlRow.getCell(2).numFmt = FCFA_NUM_FMT;
  });
  if (payItems.length > 0) {
    const pLast = payStartRow + payItems.length - 1;
    const pTot = wsBreakdown.addRow([
      'Total encaissé',
      { formula: `SUM(B${payStartRow}:B${pLast})`, result: report.paymentsByMethod?.totalFcfa ?? 0 },
      '100 %',
    ]);
    pTot.font = { bold: true };
    pTot.getCell(2).numFmt = FCFA_NUM_FMT;
  }

  // 4. Feuille Restaurant (valeurs et formules SUM inchangées, libellé sans « HT »)
  const wsResto = workbook.addWorksheet('Restaurant', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  wsResto.columns = [
    { header: 'Rang', key: 'rank', width: 10 },
    { header: 'Plat ou boisson', key: 'name', width: 36 },
    { header: 'Quantité vendue', key: 'qty', width: 18 },
    { header: 'Montant avant les taxes (FCFA)', key: 'amount', width: 30 },
  ];
  styleHeaderRow(wsResto.getRow(1));

  const dishes = report.topDishes || [];
  if (dishes.length === 0) {
    wsResto.addRow(['', 'Aucune vente restaurant sur cette période', 0, 0]);
  } else {
    dishes.forEach((d, idx) => {
      const xlRow = wsResto.addRow([
        idx + 1,
        sanitizeSpreadsheetCell(d.name),
        d.quantity,
        d.amountFcfa,
      ]);
      xlRow.getCell(4).numFmt = FCFA_NUM_FMT;
    });
    const lastDishRow = dishes.length + 1;
    const sumDishQty = dishes.reduce((acc, d) => acc + (d.quantity || 0), 0);
    const sumDishAmt = dishes.reduce((acc, d) => acc + (d.amountFcfa || 0), 0);
    const dishTot = wsResto.addRow([
      '',
      'Total Top 10',
      { formula: `SUM(C2:C${lastDishRow})`, result: sumDishQty },
      { formula: `SUM(D2:D${lastDishRow})`, result: sumDishAmt },
    ]);
    dishTot.font = { bold: true };
    dishTot.getCell(4).numFmt = FCFA_NUM_FMT;
  }

  const out = await workbook.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}

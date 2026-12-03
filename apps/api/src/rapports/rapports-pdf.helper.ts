import PDFDocument from 'pdfkit';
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
  formatRapportsFcfaSimple,
  formatRapportsOccupancyVariationPhrase,
  formatRapportsVariationPhrase,
  getAdditionalEvolutionInsights,
  getRapportsEvolutionTrendLabel,
  RAPPORTS_CHART_COPY,
  RAPPORTS_COMPARE_HELP,
  RAPPORTS_DAILY_TABLE_INTRO,
  RAPPORTS_INTRO_GUIDE,
  RAPPORTS_TILE_COPY,
  RapportsChartCopy,
  RapportsResponse,
} from '@residence-blue/shared';
import { drawCircularOfficialLogo } from '../common/pdf-logo.helper';

function fmtFcfa(amount: number | undefined | null): string {
  return formatRapportsFcfaSimple(amount);
}

/**
 * Remplace les triangles Unicode non supportés par la police Helvetica intégrée PDFKit
 * tout en conservant le mot « Hausse » ou « Baisse » en clair.
 */
function pdfSafeText(text: string): string {
  return text
    .replace(/▲\s*/g, '+ ')
    .replace(/▼\s*/g, '- ')
    .replace(/\u2212/g, '-')
    .replace(/\u2019/g, "'")
    .replace(/\u2014/g, '-')
    .replace(/\u2013/g, '-')
    .replace(/\u2022/g, '-')
    .replace(/\u202f/g, ' ')
    .replace(/\u00a0/g, ' ');
}

function ensureSpace(doc: PDFKit.PDFDocument, neededHeight: number): number {
  const bottomLimit = doc.page.height - 56;
  if (doc.y + neededHeight > bottomLimit) {
    doc.addPage();
    return 44;
  }
  return doc.y;
}

function drawMonotoneCubicPdf(
  doc: PDFKit.PDFDocument,
  coords: Array<{ x: number; y: number }>,
): void {
  const n = coords.length;
  if (n === 0) return;
  doc.moveTo(coords[0].x, coords[0].y);
  if (n === 1) return;
  if (n === 2) {
    doc.lineTo(coords[1].x, coords[1].y);
    return;
  }

  const deltas: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = Math.max(0.0001, coords[i + 1].x - coords[i].x);
    deltas.push((coords[i + 1].y - coords[i].y) / dx);
  }
  const m = new Array<number>(n).fill(0);
  m[0] = deltas[0];
  m[n - 1] = deltas[n - 2];
  for (let i = 1; i < n - 1; i++) {
    m[i] = deltas[i - 1] * deltas[i] <= 0 ? 0 : (deltas[i - 1] + deltas[i]) / 2;
  }
  for (let i = 0; i < n - 1; i++) {
    if (deltas[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = m[i] / deltas[i];
      const b = m[i + 1] / deltas[i];
      if (a < 0) m[i] = 0;
      if (b < 0) m[i + 1] = 0;
      const hyp = Math.hypot(a, b);
      if (hyp > 3) {
        const tau = 3 / hyp;
        m[i] = tau * a * deltas[i];
        m[i + 1] = tau * b * deltas[i];
      }
    }
  }

  for (let i = 0; i < n - 1; i++) {
    const h = coords[i + 1].x - coords[i].x;
    const cx1 = coords[i].x + h / 3;
    const cy1 = coords[i].y + (m[i] * h) / 3;
    const cx2 = coords[i + 1].x - h / 3;
    const cy2 = coords[i + 1].y - (m[i + 1] * h) / 3;
    doc.bezierCurveTo(cx1, cy1, cx2, cy2, coords[i + 1].x, coords[i + 1].y);
  }
}

function drawSectionHeader(doc: PDFKit.PDFDocument, title: string, subtitle?: string): void {
  const y0 = ensureSpace(doc, 46);
  doc.fillColor('#004f56').font('Helvetica-Bold').fontSize(12).text(pdfSafeText(title), 40, y0);
  if (subtitle) {
    doc
      .fillColor('#2b3638')
      .font('Helvetica')
      .fontSize(10)
      .text(pdfSafeText(subtitle), 40, doc.y + 2, { width: doc.page.width - 80 });
  }
  doc.moveDown(0.4);
}

/**
 * Dessine le cadre « Comment lire ce graphique » + « Dans votre cas » à 10 pt minimum.
 */
function drawChartExplanationBox(
  doc: PDFKit.PDFDocument,
  pageWidth: number,
  copy: RapportsChartCopy,
  casePhrase: string | null,
): void {
  const lines: Array<{ prefix: string; body: string; highlight?: boolean }> = [
    { prefix: 'Ce que vous voyez : ', body: copy.voir },
    { prefix: 'Comment le lire : ', body: copy.lire },
  ];
  if (copy.aSavoir) {
    lines.push({ prefix: 'À savoir : ', body: copy.aSavoir });
  }
  if (casePhrase) {
    lines.push({ prefix: 'Dans votre cas : ', body: casePhrase, highlight: true });
  }

  const innerW = pageWidth - 20;
  doc.font('Helvetica').fontSize(10);
  let totalTextH = 18; // titre « Comment lire ce graphique »
  for (const line of lines) {
    const h = doc.heightOfString(pdfSafeText(`${line.prefix}${line.body}`), { width: innerW });
    totalTextH += h + 4;
  }
  const boxH = totalTextH + 14;
  const y0 = ensureSpace(doc, boxH + 10);

  doc.save();
  doc.roundedRect(40, y0, pageWidth, boxH, 5).fill('#f3fafe').stroke('#b8cfd3');
  doc.restore();

  doc
    .fillColor('#004f56')
    .font('Helvetica-Bold')
    .fontSize(10)
    .text('Comment lire ce graphique', 50, y0 + 8, { width: innerW });

  let cursorY = y0 + 24;
  for (const line of lines) {
    const fullText = pdfSafeText(`${line.prefix}${line.body}`);
    doc
      .fillColor(line.highlight ? '#004f56' : '#161d20')
      .font(line.highlight ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(10)
      .text(fullText, 50, cursorY, { width: innerW });
    cursorY = doc.y + 4;
  }

  doc.y = y0 + boxH + 10;
}

/**
 * Génère un document PDF A4 100% vectoriel côté serveur à partir des données réelles du rapport,
 * avec les explications en langage simple (>= 10 pt) issues de @residence-blue/shared.
 */
export async function generateRapportsPdfBuffer(params: {
  report: RapportsResponse;
  generatedDateLabel: string;
  comparePrevious: boolean;
}): Promise<Buffer> {
  const { report, generatedDateLabel, comparePrevious } = params;

  const doc = new PDFDocument({
    margin: 40,
    size: 'A4',
    bufferPages: true,
    compress: false,
  });

  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));

  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const pageWidth = doc.page.width - 80; // 515.28 pt

  // En-tête document avec logo circulaire officiel
  doc.save();
  doc.roundedRect(40, 38, pageWidth, 64, 6).fill('#eef5f9');
  doc.restore();
  const hasLogo = drawCircularOfficialLogo(doc, 50, 47, 46);
  const headerTextX = hasLogo ? 106 : 52;
  doc
    .fillColor('#004f56')
    .font('Helvetica-Bold')
    .fontSize(16)
    .text(pdfSafeText(report.hotelName), headerTextX, 48);
  doc
    .fillColor('#161d20')
    .font('Helvetica-Bold')
    .fontSize(11)
    .text(pdfSafeText(`Rapport d'activité - ${report.periodLabel}`), headerTextX, 68);
  doc
    .fillColor('#2b3638')
    .font('Helvetica')
    .fontSize(10)
    .text(
      pdfSafeText(
        `Période : du ${report.startDateIso} au ${report.endDateIso} - Généré le ${generatedDateLabel}`,
      ),
      headerTextX,
      84,
      { width: pageWidth - (headerTextX - 40) - 8 },
    );

  doc.y = 114;

  // Bloc « Lire ce rapport en 1 minute » en première page (>= 10 pt)
  const introInnerW = pageWidth - 20;
  doc.font('Helvetica').fontSize(10);
  const introBullets = [...RAPPORTS_INTRO_GUIDE.lines, RAPPORTS_COMPARE_HELP];
  let introH = 22;
  for (const line of introBullets) {
    introH += doc.heightOfString(pdfSafeText(`- ${line}`), { width: introInnerW }) + 3;
  }
  const introBoxH = introH + 14;
  const introY = ensureSpace(doc, introBoxH + 10);
  doc.save();
  doc.roundedRect(40, introY, pageWidth, introBoxH, 5).fill('#eef5f9').stroke('#9ec3c7');
  doc.restore();
  doc
    .fillColor('#004f56')
    .font('Helvetica-Bold')
    .fontSize(11)
    .text(pdfSafeText(RAPPORTS_INTRO_GUIDE.title), 50, introY + 8, { width: introInnerW });
  let introCursorY = introY + 26;
  for (const line of introBullets) {
    doc
      .fillColor('#161d20')
      .font('Helvetica')
      .fontSize(10)
      .text(pdfSafeText(`- ${line}`), 50, introCursorY, { width: introInnerW });
    introCursorY = doc.y + 3;
  }
  doc.y = introY + introBoxH + 12;

  // Tuiles résumées (seulement celles ayant des données), chacune avec étiquette, explication >= 10 pt et phrase calculée
  if (report.tiles) {
    const cards: Array<{
      label: string;
      taxTag?: string;
      value: string;
      variation?: string;
      explanation: string;
      computedPhrase?: string | null;
      accent: string;
    }> = [];

    if (report.tiles.revenue) {
      cards.push({
        label: "Chiffre d'affaires",
        taxTag: RAPPORTS_TILE_COPY.revenue.taxTag,
        value: fmtFcfa(report.tiles.revenue.amountFcfa),
        variation:
          comparePrevious && report.tiles.revenue.deltaPercent !== undefined
            ? formatRapportsVariationPhrase(report.tiles.revenue.deltaPercent)
            : undefined,
        explanation: RAPPORTS_TILE_COPY.revenue.description,
        accent: '#00666f',
      });
    }
    if (report.tiles.accommodation) {
      cards.push({
        label: 'Hébergement',
        taxTag: RAPPORTS_TILE_COPY.accommodation.taxTag,
        value: `${fmtFcfa(report.tiles.accommodation.amountFcfa)} (${report.tiles.accommodation.sharePercent} %)`,
        explanation: RAPPORTS_TILE_COPY.accommodation.description,
        computedPhrase: buildAccommodationTilePhrase(report),
        accent: '#314865',
      });
    }
    if (report.tiles.restaurant) {
      cards.push({
        label: 'Restaurant et bar',
        taxTag: RAPPORTS_TILE_COPY.restaurant.taxTag,
        value: `${fmtFcfa(report.tiles.restaurant.amountFcfa)} (${report.tiles.restaurant.sharePercent} %)`,
        explanation: RAPPORTS_TILE_COPY.restaurant.description,
        computedPhrase: buildRestaurantTilePhrase(report),
        accent: '#7e5700',
      });
    }
    if (report.tiles.occupancy) {
      cards.push({
        label: 'Chambres occupées',
        value: `${report.tiles.occupancy.averagePercent} % (${report.tiles.occupancy.occupiedRoomNights} nuitées sur ${report.tiles.occupancy.capacityRoomNights})`,
        variation:
          comparePrevious && report.tiles.occupancy.deltaPercent !== undefined
            ? formatRapportsOccupancyVariationPhrase(report.tiles.occupancy.deltaPercent)
            : undefined,
        explanation: RAPPORTS_TILE_COPY.occupancy.description,
        computedPhrase: buildOccupancyTilePhrase(report),
        accent: '#00666f',
      });
    }
    if (report.tiles.collected) {
      cards.push({
        label: 'Argent encaissé',
        taxTag: RAPPORTS_TILE_COPY.collected.taxTag,
        value: fmtFcfa(report.tiles.collected.amountFcfa),
        variation:
          comparePrevious && report.tiles.collected.deltaPercent !== undefined
            ? formatRapportsVariationPhrase(report.tiles.collected.deltaPercent)
            : undefined,
        explanation: RAPPORTS_TILE_COPY.collected.description,
        accent: '#004f56',
      });
    }
    if (report.tiles.remaining) {
      cards.push({
        label: 'Reste à encaisser',
        taxTag: RAPPORTS_TILE_COPY.remaining.taxTag,
        value: fmtFcfa(report.tiles.remaining.amountFcfa),
        explanation: RAPPORTS_TILE_COPY.remaining.description,
        accent: '#93000a',
      });
    }

    if (cards.length > 0) {
      drawSectionHeader(doc, 'Chiffres clés de la période');
      const innerCardW = pageWidth - 20;
      for (const item of cards) {
        doc.font('Helvetica').fontSize(10);
        let h = 22; // titre + valeur
        if (item.variation) {
          h += doc.heightOfString(pdfSafeText(item.variation), { width: innerCardW }) + 3;
        }
        h += doc.heightOfString(pdfSafeText(item.explanation), { width: innerCardW }) + 3;
        if (item.computedPhrase) {
          h += doc.heightOfString(pdfSafeText(item.computedPhrase), { width: innerCardW }) + 3;
        }
        const cardH = h + 14;
        const y0 = ensureSpace(doc, cardH + 8);

        doc.save();
        doc.roundedRect(40, y0, pageWidth, cardH, 5).strokeColor(item.accent).lineWidth(1).stroke();
        doc.restore();

        const titleWithTag = item.taxTag ? `${item.label} (${item.taxTag})` : item.label;
        doc
          .fillColor(item.accent)
          .font('Helvetica-Bold')
          .fontSize(10)
          .text(pdfSafeText(titleWithTag), 50, y0 + 8, { width: innerCardW * 0.55 });
        doc
          .fillColor('#161d20')
          .font('Helvetica-Bold')
          .fontSize(12)
          .text(pdfSafeText(item.value), 50 + innerCardW * 0.55, y0 + 7, {
            width: innerCardW * 0.45,
            align: 'right',
          });

        let curY = y0 + 25;
        if (item.variation) {
          doc
            .fillColor(item.accent)
            .font('Helvetica-Bold')
            .fontSize(10)
            .text(pdfSafeText(item.variation), 50, curY, { width: innerCardW });
          curY = doc.y + 3;
        }
        doc
          .fillColor('#2b3638')
          .font('Helvetica')
          .fontSize(10)
          .text(pdfSafeText(item.explanation), 50, curY, { width: innerCardW });
        curY = doc.y + 3;
        if (item.computedPhrase) {
          doc
            .fillColor('#161d20')
            .font('Helvetica-Bold')
            .fontSize(10)
            .text(pdfSafeText(item.computedPhrase), 50, curY, { width: innerCardW });
        }
        doc.y = y0 + cardH + 8;
      }
      doc.moveDown(0.3);
    }
  }

  // Diagramme vectoriel 1 : Évolution du chiffre d'affaires
  if (report.evolution || report.revenueEvolution) {
    const richEvo = report.evolution;
    const fallbackEvo = report.revenueEvolution!;
    const evoPoints = richEvo
      ? richEvo.points
      : fallbackEvo.points.map((p) => ({
          ...p,
          fullDateLabel: p.label,
          accommodationFcfa: 0,
          restaurantFcfa: 0,
          otherFcfa: 0,
          trendFcfa: Math.max(0, p.amountFcfa),
        }));
    const prevPts =
      comparePrevious && (richEvo?.previousPoints || fallbackEvo.previousPoints)
        ? (richEvo?.previousPoints || fallbackEvo.previousPoints)!
        : [];
    const bestPt = richEvo ? richEvo.bestPoint : fallbackEvo.bestPoint;
    const lowestPt = richEvo ? richEvo.lowestPoint : fallbackEvo.lowestPoint;
    const topPoints = richEvo ? richEvo.topPoints : fallbackEvo.topPoints;
    const avgFcfa = richEvo
      ? richEvo.averageFcfa
      : Math.round(
          evoPoints.reduce((s, p) => s + p.amountFcfa, 0) / Math.max(1, evoPoints.length),
        );
    const granularity = richEvo?.granularity ?? fallbackEvo.granularity;

    drawSectionHeader(
      doc,
      "Évolution du chiffre d'affaires",
      `Barres : ventes réelles - Ligne verte : ${getRapportsEvolutionTrendLabel(granularity)} - Meilleur : ${bestPt.label} (${fmtFcfa(bestPt.amountFcfa)})`,
    );
    const chartH = 148;
    const y0 = ensureSpace(doc, chartH + 26);
    const padL = 62;
    const padR = 54;
    const plotW = pageWidth - padL - padR;
    const plotH = chartH - 28;
    const baseY = y0 + plotH;

    const maxVal = Math.max(
      ...evoPoints.map((p) => Math.max(p.amountFcfa, p.trendFcfa)),
      ...prevPts.map((p) => p.amountFcfa),
      avgFcfa,
      1,
    );
    const toY = (v: number) => y0 + ((maxVal - Math.max(0, v)) / maxVal) * plotH;
    const count = Math.max(1, evoPoints.length);
    const slotW = plotW / count;
    const barW = Math.max(3, Math.min(slotW - 1.5, slotW * 0.68));
    const centerX = (idx: number, len: number) => {
      const sW = plotW / Math.max(1, len);
      return 40 + padL + idx * sW + sW / 2;
    };

    doc.save();
    for (const ratio of [0, 0.5, 1]) {
      const val = Math.round(ratio * maxVal);
      const gy = toY(val);
      doc
        .strokeColor('#dce4e7')
        .lineWidth(0.6)
        .moveTo(40 + padL, gy)
        .lineTo(40 + padL + plotW, gy)
        .stroke();
      doc.fillColor('#2b3638').font('Helvetica-Bold').fontSize(7.5).text(fmtFcfa(val), 40, gy - 4, {
        width: padL - 6,
        align: 'right',
      });
    }

    evoPoints.forEach((pt, idx) => {
      const val = Math.max(0, pt.amountFcfa);
      const h = (val / maxVal) * plotH;
      if (h > 0) {
        const bx = 40 + padL + idx * slotW + (slotW - barW) / 2;
        doc.rect(bx, baseY - h, barW, h).fillOpacity(0.75).fill('#d97706').fillOpacity(1);
      }
    });

    if (prevPts.length >= 2) {
      const prevCoords = prevPts.map((pt, idx) => ({
        x: centerX(idx, prevPts.length),
        y: toY(pt.amountFcfa),
      }));
      doc.strokeColor('#465d7b').lineWidth(1.2).dash(4, { space: 3 });
      drawMonotoneCubicPdf(doc, prevCoords);
      doc.stroke().undash();
    }

    const trendCoords = evoPoints.map((pt, idx) => ({
      x: centerX(idx, evoPoints.length),
      y: toY(pt.trendFcfa),
    }));
    doc.strokeColor('#00666f').lineWidth(2);
    drawMonotoneCubicPdf(doc, trendCoords);
    doc.stroke();

    const avgY = toY(avgFcfa);
    doc
      .strokeColor('#93000a')
      .lineWidth(1)
      .dash(3, { space: 2 })
      .moveTo(40 + padL, avgY)
      .lineTo(40 + padL + plotW, avgY)
      .stroke()
      .undash();
    doc
      .fillColor('#93000a')
      .font('Helvetica-Bold')
      .fontSize(7)
      .text(
        `Moy. ${new Intl.NumberFormat('fr-FR').format(avgFcfa).replace(/[\u202f\u00a0]/g, ' ')} F`,
        40 + padL + plotW + 4,
        avgY - 4,
        {
          width: padR - 4,
          align: 'left',
        },
      );

    const topSet = new Set(topPoints.map((t) => t.key));
    evoPoints.forEach((pt, idx) => {
      const px = centerX(idx, evoPoints.length);
      const py = toY(pt.amountFcfa);
      if (topSet.has(pt.key)) {
        doc.circle(px, py, 3.2).fill('#7e5700');
      } else if (pt.key === lowestPt.key) {
        doc.circle(px, py, 2.8).fill('#93000a');
      }
    });

    doc
      .strokeColor('#4a585a')
      .lineWidth(0.8)
      .moveTo(40 + padL, baseY)
      .lineTo(40 + padL + plotW, baseY)
      .stroke();
    const step = Math.max(1, Math.floor((evoPoints.length - 1) / 4));
    for (let i = 0; i < evoPoints.length; i += step) {
      const px = centerX(i, evoPoints.length);
      doc
        .fillColor('#2b3638')
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .text(pdfSafeText(evoPoints[i].label), px - 24, baseY + 5, {
          width: 48,
          align: 'center',
        });
    }
    doc.restore();
    doc.y = y0 + chartH + 4;

    drawChartExplanationBox(
      doc,
      pageWidth,
      RAPPORTS_CHART_COPY.evolution,
      buildEvolutionCasePhrase(report),
    );

    const extraInsights = getAdditionalEvolutionInsights(report);
    if (extraInsights.length > 0) {
      const boxY = ensureSpace(doc, 24 + extraInsights.length * 18);
      doc
        .fillColor('#004f56')
        .font('Helvetica-Bold')
        .fontSize(10)
        .text('Ce que dit ce graphique', 40, boxY);
      doc.y = boxY + 15;
      for (const ins of extraInsights) {
        const yLine = ensureSpace(doc, 22);
        if (ins.isAlert) {
          doc.save();
          doc.roundedRect(40, yLine - 2, pageWidth, 20, 3).fill('#fff7ed').stroke('#d97706');
          doc.restore();
          doc
            .fillColor('#7c2d12')
            .font('Helvetica-Bold')
            .fontSize(10)
            .text(pdfSafeText(ins.text), 46, yLine + 2, { width: pageWidth - 12 });
          doc.y = Math.max(doc.y + 4, yLine + 22);
        } else {
          const prefix = ins.direction === 'up' ? '+ ' : ins.direction === 'down' ? '- ' : '- ';
          const col =
            ins.direction === 'up' ? '#047857' : ins.direction === 'down' ? '#93000a' : '#161d20';
          doc
            .fillColor(col)
            .font('Helvetica-Bold')
            .fontSize(10)
            .text(prefix, 42, yLine, { continued: true });
          doc
            .fillColor('#161d20')
            .font('Helvetica')
            .fontSize(10)
            .text(pdfSafeText(ins.text), { width: pageWidth - 14 });
          doc.y += 3;
        }
      }
      doc.moveDown(0.5);
    }
  }

  // Diagramme vectoriel 2 : Ventes par type et par semaine
  if (report.salesByTypeByWeek?.length) {
    const weeks = report.salesByTypeByWeek;
    drawSectionHeader(
      doc,
      'Ventes par type et par semaine',
      'Vert : Hébergement - Doré : Restaurant et bar - Bleu ardoise : Autres',
    );
    const chartH = 110;
    const y0 = ensureSpace(doc, chartH + 20);
    const padL = 56;
    const plotW = pageWidth - padL - 12;
    const plotH = chartH - 22;
    const baseY = y0 + plotH;
    const maxTot = Math.max(...weeks.map((w) => w.totalFcfa), 1);
    const slotW = plotW / weeks.length;
    const barW = Math.min(28, Math.max(8, slotW * 0.6));

    doc.save();
    weeks.forEach((w, idx) => {
      const x = 40 + padL + idx * slotW + (slotW - barW) / 2;
      const hHeb = (Math.max(0, w.accommodationFcfa) / maxTot) * plotH;
      const hRest = (Math.max(0, w.restaurantFcfa) / maxTot) * plotH;
      const hOther = (Math.max(0, w.otherFcfa) / maxTot) * plotH;
      const yHeb = baseY - hHeb;
      const yRest = yHeb - hRest;
      const yOther = yRest - hOther;
      if (hHeb > 0) doc.rect(x, yHeb, barW, hHeb).fill('#00666f');
      if (hRest > 0) doc.rect(x, yRest, barW, hRest).fill('#d97706');
      if (hOther > 0) doc.rect(x, yOther, barW, hOther).fill('#465d7b');
    });
    doc
      .strokeColor('#6d797b')
      .lineWidth(0.7)
      .moveTo(40 + padL, baseY)
      .lineTo(40 + padL + plotW, baseY)
      .stroke();
    doc.restore();
    doc.y = y0 + chartH + 4;

    drawChartExplanationBox(
      doc,
      pageWidth,
      RAPPORTS_CHART_COPY.salesByWeek,
      buildWeeklySalesCasePhrase(report),
    );
  }

  // Diagramme vectoriel 3 : Chambres occupées par jour
  if (report.occupancyByDay) {
    const occ = report.occupancyByDay;
    drawSectionHeader(
      doc,
      'Chambres occupées par jour',
      `Moyenne : ${Math.round(occ.averageRooms)} sur ${occ.activeRoomsCount} chambres (${occ.averagePercent} %)`,
    );
    const chartH = 95;
    const y0 = ensureSpace(doc, chartH + 18);
    const padL = 40;
    const plotW = pageWidth - padL - 12;
    const plotH = chartH - 18;
    const baseY = y0 + plotH;
    const slotW = plotW / Math.max(1, occ.points.length);
    const barW = Math.min(18, Math.max(4, slotW * 0.65));
    const cap = Math.max(1, occ.activeRoomsCount);

    doc.save();
    occ.points.forEach((pt, idx) => {
      const x = 40 + padL + idx * slotW + (slotW - barW) / 2;
      const h = (pt.occupiedRooms / cap) * plotH;
      if (h > 0) doc.rect(x, baseY - h, barW, h).fill('#00666f');
    });
    const avgY = baseY - (Math.min(cap, occ.averageRooms) / cap) * plotH;
    doc
      .strokeColor('#93000a')
      .lineWidth(1)
      .dash(3, { space: 2 })
      .moveTo(40 + padL, avgY)
      .lineTo(40 + padL + plotW, avgY)
      .stroke()
      .undash();
    doc
      .strokeColor('#6d797b')
      .lineWidth(0.7)
      .moveTo(40 + padL, baseY)
      .lineTo(40 + padL + plotW, baseY)
      .stroke();
    doc.restore();
    doc.y = y0 + chartH + 4;

    drawChartExplanationBox(
      doc,
      pageWidth,
      RAPPORTS_CHART_COPY.occupancyByDay,
      buildOccupancyByDayCasePhrase(report),
    );
  }

  // Helper barres horizontales + explication
  const drawHorizontalBarsSection = (
    title: string,
    rows: Array<{ label: string; valueText: string; ratio: number; color: string }>,
    copy: RapportsChartCopy,
    casePhrase: string | null,
  ) => {
    if (rows.length === 0) return;
    drawSectionHeader(doc, title);
    const barMaxW = 195;
    for (const r of rows) {
      const y0 = ensureSpace(doc, 22);
      doc
        .fillColor('#161d20')
        .font('Helvetica-Bold')
        .fontSize(10)
        .text(pdfSafeText(r.label), 40, y0, { width: 170 });
      const bw = Math.max(4, Math.round(Math.max(0, Math.min(1, r.ratio)) * barMaxW));
      doc.save();
      doc.roundedRect(216, y0 + 3, barMaxW, 8, 3).fill('#e8eff3');
      doc.roundedRect(216, y0 + 3, bw, 8, 3).fill(r.color);
      doc.restore();
      doc
        .fillColor('#004f56')
        .font('Helvetica-Bold')
        .fontSize(10)
        .text(pdfSafeText(r.valueText), 418, y0, {
          width: 137,
          align: 'right',
        });
      doc.y = y0 + 20;
    }
    doc.moveDown(0.2);
    drawChartExplanationBox(doc, pageWidth, copy, casePhrase);
  };

  if (report.weekdayAverages?.length) {
    const maxWd = Math.max(...report.weekdayAverages.map((w) => w.averageFcfa), 1);
    drawHorizontalBarsSection(
      'Jours de la semaine (moyenne par jour)',
      report.weekdayAverages.map((w) => ({
        label: w.label,
        valueText: fmtFcfa(w.averageFcfa),
        ratio: w.averageFcfa / maxWd,
        color: w.averageFcfa === maxWd ? '#7e5700' : '#00666f',
      })),
      RAPPORTS_CHART_COPY.weekdayAverages,
      buildWeekdayCasePhrase(report),
    );
  }

  if (report.paymentsByMethod?.items.length) {
    const maxPay = Math.max(...report.paymentsByMethod.items.map((i) => i.amountFcfa), 1);
    drawHorizontalBarsSection(
      'Argent encaissé par mode de paiement',
      report.paymentsByMethod.items.map((i) => ({
        label: i.label,
        valueText: `${fmtFcfa(i.amountFcfa)} (${i.percent} %)`,
        ratio: i.amountFcfa / maxPay,
        color: '#00666f',
      })),
      RAPPORTS_CHART_COPY.paymentsByMethod,
      buildPaymentsCasePhrase(report),
    );
  }

  if (report.reservationSources?.items.length) {
    const maxSrc = Math.max(...report.reservationSources.items.map((i) => i.count), 1);
    drawHorizontalBarsSection(
      "D'où viennent les réservations",
      report.reservationSources.items.map((i) => ({
        label: i.label,
        valueText: `${i.count} (${i.percent} %)`,
        ratio: i.count / maxSrc,
        color: '#314865',
      })),
      RAPPORTS_CHART_COPY.reservationSources,
      buildSourcesCasePhrase(report),
    );
  }

  if (report.salesByRoomCategory?.items.length) {
    const maxCat = Math.max(...report.salesByRoomCategory.items.map((i) => i.amountFcfa), 1);
    drawHorizontalBarsSection(
      'Ventes par catégorie de chambre',
      report.salesByRoomCategory.items.map((i) => ({
        label: i.nightsCount > 0 ? `${i.category} (${i.nightsCount} nuitées)` : i.category,
        valueText: `${fmtFcfa(i.amountFcfa)} (${i.sharePercent} %)`,
        ratio: i.amountFcfa / maxCat,
        color: '#00666f',
      })),
      RAPPORTS_CHART_COPY.salesByRoomCategory,
      buildRoomCategoryCasePhrase(report),
    );
  }

  if (report.topDishes?.length) {
    const maxQty = Math.max(...report.topDishes.map((d) => d.quantity), 1);
    drawHorizontalBarsSection(
      'Les 10 plats les plus vendus',
      report.topDishes.map((d, idx) => ({
        label: `#${idx + 1} ${d.name}`,
        valueText: `${d.quantity} fois - ${fmtFcfa(d.amountFcfa)}`,
        ratio: d.quantity / maxQty,
        color: '#b45309',
      })),
      RAPPORTS_CHART_COPY.topDishes,
      buildTopDishesCasePhrase(report),
    );
  }

  // Tableau Jour par jour
  if (report.dailyTable) {
    const table = report.dailyTable;
    drawSectionHeader(doc, 'Tableau Jour par jour', RAPPORTS_DAILY_TABLE_INTRO);

    // BUG-040 : colonnes élargies et police 9 pt pour éviter tout débordement au-delà de 10 M FCFA
    const colWidths = [82, 62, 92, 92, 85, 102];
    const headers = ['Jour', 'Occupées', 'Hébergement', 'Resto & bar', 'Autres', 'Total'];

    const drawTableHeader = (yPos: number): number => {
      doc.save();
      doc.rect(40, yPos, pageWidth, 24).fill('#eef5f9');
      doc.restore();
      let cx = 44;
      headers.forEach((h, i) => {
        doc.fillColor('#161d20').font('Helvetica-Bold').fontSize(9).text(h, cx, yPos + 7, {
          width: colWidths[i] - 6,
          align: i >= 2 ? 'right' : 'left',
          lineBreak: false,
        });
        cx += colWidths[i];
      });
      return yPos + 24;
    };

    let yCursor = drawTableHeader(ensureSpace(doc, 50));
    for (const row of table.rows) {
      if (yCursor + 20 > doc.page.height - 62) {
        doc.addPage();
        yCursor = drawTableHeader(44);
      }
      const vals = [
        row.label,
        `${row.occupiedRooms} sur ${row.activeRooms}`,
        fmtFcfa(row.accommodationFcfa),
        fmtFcfa(row.restaurantFcfa),
        fmtFcfa(row.otherFcfa),
        fmtFcfa(row.totalFcfa),
      ];
      let cx = 44;
      vals.forEach((v, i) => {
        doc
          .fillColor(i === 5 ? '#004f56' : '#161d20')
          .font(i === 5 ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(9)
          .text(pdfSafeText(v), cx, yCursor + 5, {
            width: colWidths[i] - 6,
            align: i >= 2 ? 'right' : 'left',
            lineBreak: false,
          });
        cx += colWidths[i];
      });
      doc.save();
      doc
        .strokeColor('#e8eff3')
        .lineWidth(0.5)
        .moveTo(40, yCursor + 19)
        .lineTo(40 + pageWidth, yCursor + 19)
        .stroke();
      doc.restore();
      yCursor += 20;
    }

    if (yCursor + 24 > doc.page.height - 56) {
      doc.addPage();
      yCursor = drawTableHeader(44);
    }
    doc.save();
    doc.rect(40, yCursor, pageWidth, 24).fill('#e6f3f4');
    doc.restore();
    const totalVals = [
      'Total',
      `${table.totals.occupiedRoomNights}/${table.totals.capacityRoomNights}`,
      fmtFcfa(table.totals.accommodationFcfa),
      fmtFcfa(table.totals.restaurantFcfa),
      fmtFcfa(table.totals.otherFcfa),
      fmtFcfa(table.totals.totalFcfa),
    ];
    let tx = 44;
    totalVals.forEach((v, i) => {
      doc
        .fillColor('#004f56')
        .font('Helvetica-Bold')
        .fontSize(9)
        .text(pdfSafeText(v), tx, yCursor + 7, {
          width: colWidths[i] - 6,
          align: i >= 2 ? 'right' : 'left',
          lineBreak: false,
        });
      tx += colWidths[i];
    });
  }

  // Numéros de page sur toutes les pages
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const savedBottomMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const footerY = doc.page.height - 28;
    doc
      .fillColor('#3d494a')
      .font('Helvetica')
      .fontSize(10)
      .text(pdfSafeText(`${report.hotelName} - ${report.periodLabel}`), 40, footerY, {
        width: pageWidth / 2,
        align: 'left',
        lineBreak: false,
      });
    doc
      .fillColor('#3d494a')
      .font('Helvetica-Bold')
      .fontSize(10)
      .text(`Page ${i + 1} / ${range.count}`, 40 + pageWidth / 2, footerY, {
        width: pageWidth / 2,
        align: 'right',
        lineBreak: false,
      });
    doc.page.margins.bottom = savedBottomMargin;
  }

  doc.end();
  return finished;
}

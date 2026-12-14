import PDFDocument from 'pdfkit';
import {
  PLANNING_TRADE_LABELS,
  WORK_SHIFT_STATUS_LABELS,
  computeShiftDurationMinutes,
  formatDurationHoursMinutes,
  type WorkShiftStatus,
} from '@residence-blue/shared';
import { drawCircularOfficialLogo } from '../common/pdf-logo.helper';

/** Statuts réellement comptés dans les heures planifiées. */
const COUNTED_STATUSES: WorkShiftStatus[] = ['PLANIFIE', 'EN_COURS', 'TERMINE'];
/** Statuts correspondant à un service réellement commencé puis validé. */
const COMPLETED_STATUSES: WorkShiftStatus[] = ['EN_COURS', 'TERMINE'];

export interface StaffHoursShiftInput {
  id: string;
  date: string; // YYYY-MM-DD
  heureDebut: string;
  heureFin: string;
  statut: WorkShiftStatus;
}

export interface StaffHoursEmployeeInput {
  id: string;
  fullName: string;
  role: string;
  jobTitle?: string | null;
  shifts: StaffHoursShiftInput[];
}

export interface StaffHoursShiftDetail {
  date: string;
  heureDebut: string;
  heureFin: string;
  statut: WorkShiftStatus;
  statusLabel: string;
  durationMinutes: number;
  durationLabel: string;
}

export interface StaffHoursEmployeeRow {
  employeeId: string;
  fullName: string;
  role: string;
  roleLabel: string;
  jobTitle: string | null;
  shiftCount: number;
  plannedMinutes: number;
  completedMinutes: number;
  absentCount: number;
  replacedCount: number;
  details: StaffHoursShiftDetail[];
}

export interface StaffHoursReport {
  from: string;
  to: string;
  employees: StaffHoursEmployeeRow[];
  totals: {
    employeeCount: number;
    shiftCount: number;
    plannedMinutes: number;
    completedMinutes: number;
    absentCount: number;
    replacedCount: number;
  };
  hasData: boolean;
}

const ROLE_ORDER: string[] = [
  'DIRECTION',
  'RECEPTION',
  'CUISINIER',
  'CUISINE',
  'RESTAURANT',
  'SERVEUR',
  'HOUSEKEEPING',
  'MAINTENANCE',
  'COMPTABLE',
];

function normalizeRoleKey(role: string | null | undefined): string {
  const upper = String(role || '').trim().toUpperCase();
  return upper === 'CUISINE' ? 'CUISINIER' : upper;
}

export function getStaffRoleLabel(role: string | null | undefined): string {
  const key = normalizeRoleKey(role);
  return PLANNING_TRADE_LABELS[key] ?? (key || 'Poste non précisé');
}

function roleSortRank(role: string): number {
  const rank = ROLE_ORDER.indexOf(normalizeRoleKey(role));
  return rank === -1 ? ROLE_ORDER.length : rank;
}

/**
 * Agrège les services d'une période par employé.
 * - `plannedMinutes` additionne les services planifiés, en cours et terminés.
 * - `completedMinutes` additionne uniquement les services en cours ou terminés.
 * - Les absences et services remplacés sont comptés à part (aucune minute travaillée).
 */
export function buildStaffHoursReport(params: {
  from: string;
  to: string;
  employees: StaffHoursEmployeeInput[];
}): StaffHoursReport {
  const rows: StaffHoursEmployeeRow[] = params.employees.map((employee) => {
    const details: StaffHoursShiftDetail[] = [];
    let plannedMinutes = 0;
    let completedMinutes = 0;
    let absentCount = 0;
    let replacedCount = 0;

    for (const shift of employee.shifts) {
      if (shift.statut === 'ABSENT') {
        absentCount += 1;
        continue;
      }
      if (shift.statut === 'REMPLACE') {
        replacedCount += 1;
        continue;
      }
      if (!COUNTED_STATUSES.includes(shift.statut)) {
        continue;
      }

      const durationMinutes = computeShiftDurationMinutes(shift.heureDebut, shift.heureFin);
      plannedMinutes += durationMinutes;
      if (COMPLETED_STATUSES.includes(shift.statut)) {
        completedMinutes += durationMinutes;
      }

      details.push({
        date: shift.date,
        heureDebut: shift.heureDebut,
        heureFin: shift.heureFin,
        statut: shift.statut,
        statusLabel: WORK_SHIFT_STATUS_LABELS[shift.statut] ?? shift.statut,
        durationMinutes,
        durationLabel: formatDurationHoursMinutes(durationMinutes),
      });
    }

    details.sort((a, b) =>
      a.date === b.date
        ? a.heureDebut.localeCompare(b.heureDebut)
        : a.date.localeCompare(b.date),
    );

    return {
      employeeId: employee.id,
      fullName: employee.fullName?.trim() || 'Employé',
      role: normalizeRoleKey(employee.role),
      roleLabel: getStaffRoleLabel(employee.role),
      jobTitle: employee.jobTitle?.trim() || null,
      shiftCount: details.length,
      plannedMinutes,
      completedMinutes,
      absentCount,
      replacedCount,
      details,
    };
  });

  const withShifts = rows.filter(
    (row) => row.shiftCount > 0 || row.absentCount > 0,
  );

  withShifts.sort((a, b) => {
    const rankDiff = roleSortRank(a.role) - roleSortRank(b.role);
    if (rankDiff !== 0) return rankDiff;
    return a.fullName.localeCompare(b.fullName, 'fr');
  });

  // Les totaux incluent les services remplacés (comptés sur le remplaçant) même si
  // le titulaire n'apparaît pas dans le tableau faute d'heures travaillées.
  const totals = rows.reduce(
    (acc, row) => ({
      employeeCount: acc.employeeCount + (row.shiftCount > 0 ? 1 : 0),
      shiftCount: acc.shiftCount + row.shiftCount,
      plannedMinutes: acc.plannedMinutes + row.plannedMinutes,
      completedMinutes: acc.completedMinutes + row.completedMinutes,
      absentCount: acc.absentCount + row.absentCount,
      replacedCount: acc.replacedCount + row.replacedCount,
    }),
    {
      employeeCount: 0,
      shiftCount: 0,
      plannedMinutes: 0,
      completedMinutes: 0,
      absentCount: 0,
      replacedCount: 0,
    },
  );

  return {
    from: params.from,
    to: params.to,
    employees: withShifts,
    totals,
    hasData: totals.shiftCount > 0 || totals.absentCount > 0 || totals.replacedCount > 0,
  };
}

function pdfSafeText(text: string): string {
  return String(text)
    .replace(/\u2019/g, "'")
    .replace(/\u2014/g, '-')
    .replace(/\u2013/g, '-')
    .replace(/\u2022/g, '-')
    .replace(/\u202f/g, ' ')
    .replace(/\u00a0/g, ' ');
}

function formatDateFr(dateKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return dateKey;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function formatPeriodLabel(from: string, to: string): string {
  return from === to
    ? `le ${formatDateFr(from)}`
    : `du ${formatDateFr(from)} au ${formatDateFr(to)}`;
}

function ensureSpace(doc: PDFKit.PDFDocument, neededHeight: number): number {
  const bottomLimit = doc.page.height - 56;
  if (doc.y + neededHeight > bottomLimit) {
    doc.addPage();
    return 44;
  }
  return doc.y;
}

function drawSectionHeader(doc: PDFKit.PDFDocument, title: string, subtitle?: string): void {
  const y0 = ensureSpace(doc, 44);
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

function drawInfoBox(
  doc: PDFKit.PDFDocument,
  title: string,
  lines: string[],
  pageWidth: number,
): void {
  const innerW = pageWidth - 20;
  doc.font('Helvetica').fontSize(10);
  let innerH = 16;
  for (const line of lines) {
    innerH += doc.heightOfString(pdfSafeText(`- ${line}`), { width: innerW }) + 3;
  }
  const boxH = innerH + 10;
  const y0 = ensureSpace(doc, boxH + 10);

  doc.save();
  doc.roundedRect(40, y0, pageWidth, boxH, 5).fill('#eef5f9').stroke('#9ec3c7');
  doc.restore();

  doc
    .fillColor('#004f56')
    .font('Helvetica-Bold')
    .fontSize(10)
    .text(pdfSafeText(title), 50, y0 + 7, { width: innerW });

  let cursorY = y0 + 22;
  for (const line of lines) {
    doc
      .fillColor('#161d20')
      .font('Helvetica')
      .fontSize(10)
      .text(pdfSafeText(`- ${line}`), 50, cursorY, { width: innerW });
    cursorY = doc.y + 3;
  }

  doc.y = y0 + boxH + 10;
}

function drawSummaryTiles(
  doc: PDFKit.PDFDocument,
  tiles: Array<{ label: string; value: string; explanation: string }>,
  pageWidth: number,
): void {
  const gap = 8;
  const tileW = (pageWidth - gap) / 2;
  doc.font('Helvetica').fontSize(10);

  for (let i = 0; i < tiles.length; i += 2) {
    const pair = tiles.slice(i, i + 2);
    const tileHeights = pair.map((tile) => {
      doc.font('Helvetica').fontSize(10);
      const valueH = doc.heightOfString(pdfSafeText(tile.value), { width: tileW - 20 });
      const explH = doc.heightOfString(pdfSafeText(tile.explanation), {
        width: tileW - 20,
      });
      return 26 + valueH + 3 + explH + 12;
    });
    const rowH = Math.max(...tileHeights);
    const y0 = ensureSpace(doc, rowH + gap);

    pair.forEach((tile, idx) => {
      const x = 40 + idx * (tileW + gap);
      doc.save();
      doc.roundedRect(x, y0, tileW, rowH, 5).stroke('#b8cfd3');
      doc.restore();
      doc
        .fillColor('#2b3638')
        .font('Helvetica-Bold')
        .fontSize(10)
        .text(pdfSafeText(tile.label), x + 10, y0 + 8, { width: tileW - 20 });
      doc
        .fillColor('#004f56')
        .font('Helvetica-Bold')
        .fontSize(14)
        .text(pdfSafeText(tile.value), x + 10, y0 + 23, { width: tileW - 20 });
      doc
        .fillColor('#2b3638')
        .font('Helvetica')
        .fontSize(10)
        .text(pdfSafeText(tile.explanation), x + 10, doc.y + 2, { width: tileW - 20 });
    });

    doc.y = y0 + rowH + gap;
  }
  doc.moveDown(0.2);
}

function drawTableHeader(
  doc: PDFKit.PDFDocument,
  yPos: number,
  headers: string[],
  colWidths: number[],
  pageWidth: number,
): number {
  doc.save();
  doc.rect(40, yPos, pageWidth, 24).fill('#eef5f9');
  doc.restore();
  let cx = 44;
  headers.forEach((header, index) => {
    doc
      .fillColor('#161d20')
      .font('Helvetica-Bold')
      .fontSize(9)
      .text(pdfSafeText(header), cx, yPos + 7, {
        width: colWidths[index] - 6,
        align: index >= 2 ? 'right' : 'left',
        lineBreak: false,
      });
    cx += colWidths[index];
  });
  return yPos + 24;
}

/**
 * Génère le PDF A4 « Heures du personnel » côté serveur (100 % vectoriel).
 */
export async function generateStaffHoursPdfBuffer(params: {
  report: StaffHoursReport;
  hotelName: string;
  generatedDateLabel: string;
}): Promise<Buffer> {
  const { report, hotelName, generatedDateLabel } = params;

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

  const pageWidth = doc.page.width - 80;

  // En-tête avec logo officiel
  doc.save();
  doc.roundedRect(40, 38, pageWidth, 64, 6).fill('#eef5f9');
  doc.restore();
  const hasLogo = drawCircularOfficialLogo(doc, 50, 47, 46);
  const headerTextX = hasLogo ? 106 : 52;
  doc
    .fillColor('#004f56')
    .font('Helvetica-Bold')
    .fontSize(16)
    .text(pdfSafeText(hotelName), headerTextX, 48);
  doc
    .fillColor('#161d20')
    .font('Helvetica-Bold')
    .fontSize(11)
    .text('Heures du personnel', headerTextX, 68);
  doc
    .fillColor('#2b3638')
    .font('Helvetica')
    .fontSize(10)
    .text(
      pdfSafeText(
        `Période ${formatPeriodLabel(report.from, report.to)} - Généré le ${generatedDateLabel}`,
      ),
      headerTextX,
      84,
      { width: pageWidth - (headerTextX - 40) - 8 },
    );

  doc.y = 114;

  drawInfoBox(
    doc,
    'Comment lire ce document',
    [
      'Une ligne par employé ayant au moins un service sur la période.',
      'Heures planifiées : total des services planifiés, en cours et terminés.',
      'Heures effectuées : services en cours ou terminés (aucun pointage horaire n\'est saisi dans l\'application).',
      'Les absences et les services remplacés sont comptés séparément et ne produisent aucune heure.',
    ],
    pageWidth,
  );

  drawSummaryTiles(
    doc,
    [
      {
        label: 'Employés concernés',
        value: String(report.totals.employeeCount),
        explanation: 'Employés avec au moins un service compté sur la période.',
      },
      {
        label: 'Services comptés',
        value: String(report.totals.shiftCount),
        explanation: 'Services planifiés, en cours ou terminés (hors absences et remplacements).',
      },
      {
        label: 'Heures planifiées',
        value: formatDurationHoursMinutes(report.totals.plannedMinutes),
        explanation: 'Somme des durées de tous les services comptés.',
      },
      {
        label: 'Heures effectuées',
        value: formatDurationHoursMinutes(report.totals.completedMinutes),
        explanation: 'Somme des services en cours ou terminés.',
      },
      {
        label: 'Absences',
        value: String(report.totals.absentCount),
        explanation: 'Services marqués absents sur la période (0 heure comptée).',
      },
      {
        label: 'Remplacements',
        value: String(report.totals.replacedCount),
        explanation: 'Services remplacés, comptés sur le remplaçant et non sur le titulaire.',
      },
    ],
    pageWidth,
  );

  // Tableau récapitulatif par employé
  drawSectionHeader(
    doc,
    'Récapitulatif par employé',
    'Les heures sont calculées à partir des horaires de service enregistrés.',
  );

  const summaryCols = [150, 85, 50, 75, 75, 80];
  const summaryHeaders = ['Employé', 'Poste', 'Services', 'Planifiées', 'Effectuées', 'Absences'];

  let yCursor = drawTableHeader(doc, ensureSpace(doc, 50), summaryHeaders, summaryCols, pageWidth);

  for (const row of report.employees) {
    if (yCursor + 22 > doc.page.height - 62) {
      doc.addPage();
      yCursor = drawTableHeader(doc, 44, summaryHeaders, summaryCols, pageWidth);
    }

    const values = [
      row.fullName,
      row.roleLabel,
      String(row.shiftCount),
      formatDurationHoursMinutes(row.plannedMinutes),
      formatDurationHoursMinutes(row.completedMinutes),
      String(row.absentCount),
    ];

    let cx = 44;
    values.forEach((value, index) => {
      doc
        .fillColor(index === 0 ? '#161d20' : '#2b3638')
        .font(index === 0 ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(9)
        .text(pdfSafeText(value), cx, yCursor + 5, {
          width: summaryCols[index] - 6,
          align: index >= 2 ? 'right' : 'left',
          lineBreak: false,
        });
      cx += summaryCols[index];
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
    yCursor = drawTableHeader(doc, 44, summaryHeaders, summaryCols, pageWidth);
  }
  doc.save();
  doc.rect(40, yCursor, pageWidth, 24).fill('#e6f3f4');
  doc.restore();

  const totalValues = [
    'Total',
    '',
    String(report.totals.shiftCount),
    formatDurationHoursMinutes(report.totals.plannedMinutes),
    formatDurationHoursMinutes(report.totals.completedMinutes),
    String(report.totals.absentCount),
  ];
  let tx = 44;
  totalValues.forEach((value, index) => {
    doc
      .fillColor('#004f56')
      .font('Helvetica-Bold')
      .fontSize(9)
      .text(pdfSafeText(value), tx, yCursor + 7, {
        width: summaryCols[index] - 6,
        align: index >= 2 ? 'right' : 'left',
        lineBreak: false,
      });
    tx += summaryCols[index];
  });
  doc.y = yCursor + 34;

  // Détail des services par employé
  const detailedRows = report.employees.filter((row) => row.details.length > 0);
  if (detailedRows.length > 0) {
    drawSectionHeader(
      doc,
      'Détail des services',
      'Date, horaire et durée de chaque service compté, employé par employé.',
    );

    const detailCols = [90, 130, 150, 145];
    const detailHeaders = ['Date', 'Horaire', 'Statut', 'Durée'];

    for (const employee of detailedRows) {
      if (doc.y + 60 > doc.page.height - 62) {
        doc.addPage();
        doc.y = 44;
      }

      doc
        .fillColor('#004f56')
        .font('Helvetica-Bold')
        .fontSize(10)
        .text(pdfSafeText(`${employee.fullName} - ${employee.roleLabel}`), 40, doc.y, {
          width: pageWidth,
        });
      doc.y += 14;

      let detailY = drawTableHeader(doc, doc.y, detailHeaders, detailCols, pageWidth);

      for (const detail of employee.details) {
        if (detailY + 20 > doc.page.height - 62) {
          doc.addPage();
          detailY = drawTableHeader(doc, 44, detailHeaders, detailCols, pageWidth);
        }
        const detailValues = [
          formatDateFr(detail.date),
          `${detail.heureDebut} - ${detail.heureFin}`,
          detail.statusLabel,
          detail.durationLabel,
        ];
        let dx = 44;
        detailValues.forEach((value, index) => {
          doc
            .fillColor('#161d20')
            .font(index === 3 ? 'Helvetica-Bold' : 'Helvetica')
            .fontSize(9)
            .text(pdfSafeText(value), dx, detailY + 5, {
              width: detailCols[index] - 6,
              align: index === 3 ? 'right' : 'left',
              lineBreak: false,
            });
          dx += detailCols[index];
        });
        doc.save();
        doc
          .strokeColor('#e8eff3')
          .lineWidth(0.5)
          .moveTo(40, detailY + 19)
          .lineTo(40 + pageWidth, detailY + 19)
          .stroke();
        doc.restore();
        detailY += 20;
      }

      doc.y = detailY + 10;
    }
  }

  // Pieds de page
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
      .text(
        pdfSafeText(
          `${hotelName} - Heures du personnel - ${formatPeriodLabel(report.from, report.to)}`,
        ),
        40,
        footerY,
        { width: pageWidth / 2, align: 'left', lineBreak: false },
      );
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

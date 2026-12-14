import { BadRequestException, Injectable } from '@nestjs/common';
import { appendChainedAuditLog } from '../common/audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { toDakarIsoDate } from '../rapports/rapports-date.util';
import {
  buildStaffHoursReport,
  generateStaffHoursPdfBuffer,
  type StaffHoursEmployeeInput,
} from './staff-hours-pdf.helper';

/** Durée maximale d'une période exportée (une semaine + marge de consultation). */
const MAX_PERIOD_DAYS = 31;

export interface StaffHoursExportActor {
  userId?: string;
  actorRole?: string;
  ip?: string;
}

export interface StaffHoursBinaryExport {
  buffer: Buffer;
  fileName: string;
  contentType: string;
}

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function dateKeyToUtcMs(dateKey: string): number | null {
  const match = DATE_KEY_PATTERN.exec(String(dateKey || '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const dt = new Date(ms);
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

@Injectable()
export class StaffHoursExportService {
  constructor(private readonly prisma: PrismaService) {}

  private assertPeriod(from: string, to: string): { fromMs: number; toMs: number } {
    const fromMs = dateKeyToUtcMs(from);
    const toMs = dateKeyToUtcMs(to);
    if (fromMs === null) {
      throw new BadRequestException('La date de début est invalide (format YYYY-MM-DD).');
    }
    if (toMs === null) {
      throw new BadRequestException('La date de fin est invalide (format YYYY-MM-DD).');
    }
    if (fromMs > toMs) {
      throw new BadRequestException('La date de début doit précéder la date de fin.');
    }
    const dayCount = Math.floor((toMs - fromMs) / 86_400_000) + 1;
    if (dayCount > MAX_PERIOD_DAYS) {
      throw new BadRequestException(
        `La période d'export ne peut pas dépasser ${MAX_PERIOD_DAYS} jours.`,
      );
    }
    return { fromMs, toMs };
  }

  async generatePdf(
    query: { from: string; to: string },
    actor: StaffHoursExportActor,
    referenceDate: Date = new Date(),
  ): Promise<StaffHoursBinaryExport> {
    const { fromMs, toMs } = this.assertPeriod(query.from, query.to);
    const from = query.from;
    const to = query.to;

    const [shifts, settings] = await Promise.all([
      this.prisma.workShift.findMany({
        where: {
          date: {
            gte: new Date(fromMs),
            lte: new Date(toMs),
          },
          employee: {
            isActive: true,
            deletedAt: null,
          },
        },
        select: {
          id: true,
          date: true,
          heureDebut: true,
          heureFin: true,
          statut: true,
          employee: {
            select: {
              id: true,
              fullName: true,
              role: true,
              jobTitle: true,
            },
          },
        },
        orderBy: [{ date: 'asc' }, { heureDebut: 'asc' }],
      }),
      this.prisma.hotelSetting.findUnique({
        where: { id: 'default' },
        select: { hotelName: true },
      }),
    ]);

    const employeesById = new Map<string, StaffHoursEmployeeInput>();
    for (const shift of shifts) {
      const employee = shift.employee;
      if (!employee) continue;
      let entry = employeesById.get(employee.id);
      if (!entry) {
        entry = {
          id: employee.id,
          fullName: employee.fullName,
          role: employee.role,
          jobTitle: employee.jobTitle,
          shifts: [],
        };
        employeesById.set(employee.id, entry);
      }
      entry.shifts.push({
        id: shift.id,
        date: shift.date.toISOString().slice(0, 10),
        heureDebut: shift.heureDebut,
        heureFin: shift.heureFin,
        statut: shift.statut as StaffHoursEmployeeInput['shifts'][number]['statut'],
      });
    }

    const report = buildStaffHoursReport({
      from,
      to,
      employees: Array.from(employeesById.values()),
    });

    if (!report.hasData) {
      throw new BadRequestException(
        'Aucun service sur cette période : export PDF impossible.',
      );
    }

    const hotelName = settings?.hotelName?.trim() || 'Résidence Blue';
    const todayDakarIso = toDakarIsoDate(referenceDate);
    const fileName = `heures-personnel-${from}_${to}.pdf`;

    const buffer = await generateStaffHoursPdfBuffer({
      report,
      hotelName,
      generatedDateLabel: `${todayDakarIso} (Dakar)`,
    });

    await appendChainedAuditLog(this.prisma, {
      userId: actor.userId || null,
      action: 'STAFF_HOURS_EXPORT_PDF',
      entity: 'WorkShift',
      entityId: `${from}_${to}`,
      ip: actor.ip || null,
      after: {
        from,
        to,
        employeeCount: report.totals.employeeCount,
        shiftCount: report.totals.shiftCount,
        plannedMinutes: report.totals.plannedMinutes,
        completedMinutes: report.totals.completedMinutes,
        absentCount: report.totals.absentCount,
        replacedCount: report.totals.replacedCount,
        fileName,
        byteLength: buffer.length,
        actorRole: actor.actorRole || null,
      },
    });

    return {
      buffer,
      fileName,
      contentType: 'application/pdf',
    };
  }
}

import * as fs from 'fs';
import * as path from 'path';
import { PrismaClient } from '@prisma/client';

export interface ResetDonneesOptions {
  confirm: boolean;
  prisma?: PrismaClient;
  silent?: boolean;
}

export interface ResetPreservedCounts {
  primaryAdmins: number;
  rooms: number;
  roomTypes: number;
  hotelSettings: number;
  restaurantCategories: number;
  restaurantProducts: number;
}

export interface ResetOperationalCounts {
  payments: number;
  invoiceLines: number;
  seminarBookings: number;
  cashClosures: number;
  invoices: number;
  notificationReads: number;
  notificationMessages: number;
  restaurantOrderEvents: number;
  restaurantOrderLines: number;
  restaurantOrders: number;
  roomInterventionRequests: number;
  reservations: number;
  guests: number;
  shiftReplacementRequests: number;
  workShifts: number;
  refreshTokens: number;
  syncOperations: number;
  auditLogs: number;
  nonPrimaryUsers: number;
}

export interface ResetDonneesReport {
  mode: 'dry-run' | 'confirm';
  database: string;
  host: string;
  preservedBefore: ResetPreservedCounts;
  preservedAfter: ResetPreservedCounts;
  before: ResetOperationalCounts;
  deleted: ResetOperationalCounts;
  after: ResetOperationalCounts;
  auditLogTruncated: boolean;
}

const ZERO_OPERATIONAL_COUNTS: ResetOperationalCounts = {
  payments: 0,
  invoiceLines: 0,
  seminarBookings: 0,
  cashClosures: 0,
  invoices: 0,
  notificationReads: 0,
  notificationMessages: 0,
  restaurantOrderEvents: 0,
  restaurantOrderLines: 0,
  restaurantOrders: 0,
  roomInterventionRequests: 0,
  reservations: 0,
  guests: 0,
  shiftReplacementRequests: 0,
  workShifts: 0,
  refreshTokens: 0,
  syncOperations: 0,
  auditLogs: 0,
  nonPrimaryUsers: 0,
};

const OPERATIONAL_LABELS: Array<{ key: keyof ResetOperationalCounts; label: string }> = [
  { key: 'payments', label: 'Paiements (payments)' },
  { key: 'invoiceLines', label: 'Lignes facture (invoice_lines)' },
  { key: 'seminarBookings', label: 'Séminaires (seminar_bookings)' },
  { key: 'cashClosures', label: 'Clôtures caisse (cash_closures)' },
  { key: 'invoices', label: 'Factures & avoirs (invoices)' },
  { key: 'notificationReads', label: 'Lectures notifs (notification_reads)' },
  { key: 'notificationMessages', label: 'Notifications (notification_messages)' },
  { key: 'restaurantOrderEvents', label: 'Événements restau (order_events)' },
  { key: 'restaurantOrderLines', label: 'Lignes restau (order_lines)' },
  { key: 'restaurantOrders', label: 'Commandes restau (orders)' },
  { key: 'roomInterventionRequests', label: 'Interventions (room_intervention_requests)' },
  { key: 'reservations', label: 'Réservations (reservations)' },
  { key: 'guests', label: 'Clients (guests)' },
  { key: 'shiftReplacementRequests', label: 'Remplacements (shift_replacement_requests)' },
  { key: 'workShifts', label: 'Plannings travail (work_shifts)' },
  { key: 'refreshTokens', label: 'Sessions (refresh_tokens)' },
  { key: 'syncOperations', label: 'Sync hors ligne (sync_operations)' },
  { key: 'auditLogs', label: 'Journal d’audit (audit_log)' },
  { key: 'nonPrimaryUsers', label: 'Employés hors admin principal (users)' },
];

/**
 * Charge les variables manquantes depuis .env sans jamais afficher leur contenu.
 */
function getEnvCandidatePaths(): string[] {
  const cwd = process.cwd();
  const candidates = [
    path.resolve(cwd, '.env'),
    path.resolve(cwd, '../.env'),
    path.resolve(cwd, '../../.env'),
    path.resolve(cwd, 'apps/api/.env'),
  ];
  if (typeof __dirname === 'string') {
    candidates.push(
      path.resolve(__dirname, '../.env'),
      path.resolve(__dirname, '../apps/api/.env'),
    );
  }
  return Array.from(new Set(candidates));
}

function loadEnvIfMissing(): void {
  if (process.env.DATABASE_URL && process.env.APP_OWNER_PASSWORD) return;
  for (const envPath of getEnvCandidatePaths()) {
    if (!fs.existsSync(envPath)) continue;
    const content = fs.readFileSync(envPath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIndex = line.indexOf('=');
      if (eqIndex <= 0) continue;
      const key = line.slice(0, eqIndex).trim();
      let value = line.slice(eqIndex + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = value;
      }
    }
    if (process.env.DATABASE_URL && process.env.APP_OWNER_PASSWORD) return;
  }
}

/**
 * Résout l'URL PostgreSQL effective et bascule vers app_owner si nécessaire
 * pour disposer des privilèges TRUNCATE sur audit_log (protégé en DELETE/UPDATE).
 */
function resolveDatabaseConnection(): { url: string; host: string; database: string } {
  loadEnvIfMissing();
  const rawUrl = process.env.DATABASE_URL;
  if (!rawUrl) {
    throw new Error('DATABASE_URL est absent de l’environnement.');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('DATABASE_URL est invalide.');
  }

  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new Error(`Protocole non supporté (${parsed.protocol}). PostgreSQL requis.`);
  }

  const ownerPassword =
    process.env.APP_OWNER_PASSWORD ||
    (process.env.NODE_ENV === 'test' ? process.env.TEST_APP_OWNER_PASSWORD : undefined);
  if (ownerPassword && parsed.username === 'app_user') {
    parsed.username = 'app_owner';
    parsed.password = ownerPassword;
  }

  const database = parsed.pathname.replace(/^\//, '');
  if (!database) {
    throw new Error('Nom de base de données introuvable dans DATABASE_URL.');
  }

  return {
    url: parsed.toString(),
    host: `${parsed.hostname}:${parsed.port || '5432'}`,
    database,
  };
}

async function readPreservedCounts(prisma: PrismaClient): Promise<ResetPreservedCounts> {
  const [
    primaryAdmins,
    rooms,
    roomTypes,
    hotelSettings,
    restaurantCategories,
    restaurantProducts,
  ] = await Promise.all([
    prisma.user.count({ where: { isPrimaryAdmin: true } }),
    prisma.room.count(),
    prisma.roomType.count(),
    prisma.hotelSetting.count(),
    prisma.restaurantCategory.count(),
    prisma.restaurantProduct.count(),
  ]);
  return {
    primaryAdmins,
    rooms,
    roomTypes,
    hotelSettings,
    restaurantCategories,
    restaurantProducts,
  };
}

async function readOperationalCounts(prisma: PrismaClient): Promise<ResetOperationalCounts> {
  const [
    payments,
    invoiceLines,
    seminarBookings,
    cashClosures,
    invoices,
    notificationReads,
    notificationMessages,
    restaurantOrderEvents,
    restaurantOrderLines,
    restaurantOrders,
    roomInterventionRequests,
    reservations,
    guests,
    shiftReplacementRequests,
    workShifts,
    refreshTokens,
    syncOperations,
    auditLogs,
    nonPrimaryUsers,
  ] = await Promise.all([
    prisma.payment.count(),
    prisma.invoiceLine.count(),
    prisma.seminarBooking.count(),
    prisma.cashClosure.count(),
    prisma.invoice.count(),
    prisma.notificationRead.count(),
    prisma.notificationMessage.count(),
    prisma.restaurantOrderEvent.count(),
    prisma.restaurantOrderLine.count(),
    prisma.restaurantOrder.count(),
    prisma.roomInterventionRequest.count(),
    prisma.reservation.count(),
    prisma.guest.count(),
    prisma.shiftReplacementRequest.count(),
    prisma.workShift.count(),
    prisma.refreshToken.count(),
    prisma.syncOperation.count(),
    prisma.auditLog.count(),
    prisma.user.count({ where: { isPrimaryAdmin: false } }),
  ]);

  return {
    payments,
    invoiceLines,
    seminarBookings,
    cashClosures,
    invoices,
    notificationReads,
    notificationMessages,
    restaurantOrderEvents,
    restaurantOrderLines,
    restaurantOrders,
    roomInterventionRequests,
    reservations,
    guests,
    shiftReplacementRequests,
    workShifts,
    refreshTokens,
    syncOperations,
    auditLogs,
    nonPrimaryUsers,
  };
}

/**
 * Formate et affiche un compte-rendu clair avant/après dans la console.
 */
export function printResetReport(report: ResetDonneesReport): void {
  const modeLabel =
    report.mode === 'confirm'
      ? 'CONFIRMÉ — RÉINITIALISATION EXÉCUTÉE'
      : 'DRY-RUN (simulation sans modification)';

  console.log('========================================================================');
  console.log(`RÉINITIALISATION BASE DE DONNÉES — RÉSIDENCE BLUE`);
  console.log(`Mode   : ${modeLabel}`);
  console.log(`Cible  : ${report.host} / ${report.database}`);
  console.log('========================================================================');

  console.log('\n[DONNÉES CONSERVÉES (INTACTES)]');
  console.log(`  - Admin principal (isPrimaryAdmin=true) : ${report.preservedAfter.primaryAdmins}`);
  console.log(`  - Types de chambres (room_types)        : ${report.preservedAfter.roomTypes}`);
  console.log(`  - Chambres (rooms)                      : ${report.preservedAfter.rooms}`);
  console.log(`  - Paramètres hôtel (hotel_settings)     : ${report.preservedAfter.hotelSettings}`);
  console.log(`  - Catégories restau (restaurant_categories) : ${report.preservedAfter.restaurantCategories}`);
  console.log(`  - Produits restau (restaurant_products) : ${report.preservedAfter.restaurantProducts}`);

  if (report.mode === 'dry-run') {
    console.log('\n[APERÇU AVANT SUPPRESSION — AUCUNE DONNÉE MODIFIÉE]');
    console.log('  Table / Entité                             | À supprimer');
    console.log('  -------------------------------------------+------------');
    let totalToDelete = 0;
    for (const item of OPERATIONAL_LABELS) {
      const count = report.before[item.key];
      totalToDelete += count;
      console.log(`  ${item.label.padEnd(42)} | ${String(count).padStart(10)}`);
    }
    console.log('  -------------------------------------------+------------');
    console.log(`  ${'TOTAL'.padEnd(42)} | ${String(totalToDelete).padStart(10)}`);
    console.log('\nPour exécuter la suppression réelle, relancez avec : --confirm');
    return;
  }

  console.log('\n[COMPTE-RENDU AVANT / SUPPRIMÉ / APRÈS]');
  console.log('  Table / Entité                             |  Avant | Supprimé |  Après');
  console.log('  -------------------------------------------+--------+----------+-------');
  let totalDeleted = 0;
  for (const item of OPERATIONAL_LABELS) {
    const before = report.before[item.key];
    const deleted = report.deleted[item.key];
    const after = report.after[item.key];
    totalDeleted += deleted;
    console.log(
      `  ${item.label.padEnd(42)} | ${String(before).padStart(6)} | ${String(deleted).padStart(8)} | ${String(after).padStart(6)}`,
    );
  }
  console.log('  -------------------------------------------+--------+----------+-------');
  console.log(`  Total d'enregistrements supprimés : ${totalDeleted}`);
  if (!report.auditLogTruncated && report.after.auditLogs > 0) {
    console.log('  Note : audit_log n’a pas pu être vidé (droits TRUNCATE/app_owner requis).');
  }
  console.log('\nOK — Base réinitialisée et prête pour la production.');
}

/**
 * Exécute la réinitialisation (ou le dry-run) de la base de données.
 */
export async function runResetDonnees(options: ResetDonneesOptions): Promise<ResetDonneesReport> {
  const conn = options.prisma
    ? { url: process.env.DATABASE_URL || '', host: 'client-fourni', database: 'prisma' }
    : resolveDatabaseConnection();

  const prisma =
    options.prisma ??
    new PrismaClient({
      datasources: { db: { url: conn.url } },
    });
  const ownsPrisma = !options.prisma;

  try {
    const [preservedBefore, before] = await Promise.all([
      readPreservedCounts(prisma),
      readOperationalCounts(prisma),
    ]);

    if (!options.confirm) {
      const report: ResetDonneesReport = {
        mode: 'dry-run',
        database: conn.database,
        host: conn.host,
        preservedBefore,
        preservedAfter: preservedBefore,
        before,
        deleted: { ...ZERO_OPERATIONAL_COUNTS },
        after: before,
        auditLogTruncated: false,
      };
      if (!options.silent) printResetReport(report);
      return report;
    }

    if (preservedBefore.primaryAdmins < 1) {
      throw new Error(
        'Sécurité : aucun compte Administrateur Principal (isPrimaryAdmin=true) trouvé. Réinitialisation annulée.',
      );
    }

    const privRows = await prisma.$queryRawUnsafe<Array<{ can_truncate: boolean }>>(
      `SELECT has_table_privilege(current_user, 'audit_log', 'TRUNCATE') AS can_truncate`,
    );
    const canTruncateAuditLog = Boolean(privRows[0]?.can_truncate);

    if (!canTruncateAuditLog && before.auditLogs > 0 && before.nonPrimaryUsers > 0) {
      throw new Error(
        'Privilèges insuffisants pour vider audit_log (append-only) avant la suppression des utilisateurs. Définissez APP_OWNER_PASSWORD ou utilisez le rôle app_owner.',
      );
    }

    const deleted: ResetOperationalCounts = { ...ZERO_OPERATIONAL_COUNTS };
    let auditLogTruncated = false;

    await prisma.$transaction(
      async (tx) => {
        // 1. Opérations financières (feuilles vers racines)
        deleted.payments = (await tx.payment.deleteMany()).count;
        deleted.invoiceLines = (await tx.invoiceLine.deleteMany()).count;
        deleted.seminarBookings = (await tx.seminarBooking.deleteMany()).count;
        deleted.cashClosures = (await tx.cashClosure.deleteMany()).count;
        const deletedCreditNotes = (
          await tx.invoice.deleteMany({ where: { parentInvoiceId: { not: null } } })
        ).count;
        const deletedInvoices = (await tx.invoice.deleteMany()).count;
        deleted.invoices = deletedCreditNotes + deletedInvoices;

        // 2. Commandes restaurant & notifications associées
        deleted.notificationReads = (await tx.notificationRead.deleteMany()).count;
        deleted.notificationMessages = (await tx.notificationMessage.deleteMany()).count;
        deleted.restaurantOrderEvents = (await tx.restaurantOrderEvent.deleteMany()).count;
        deleted.restaurantOrderLines = (await tx.restaurantOrderLine.deleteMany()).count;
        deleted.restaurantOrders = (await tx.restaurantOrder.deleteMany()).count;

        // 3. Interventions techniques
        deleted.roomInterventionRequests = (await tx.roomInterventionRequest.deleteMany()).count;

        // 4. Réservations
        deleted.reservations = (await tx.reservation.deleteMany()).count;

        // 5. Clients
        deleted.guests = (await tx.guest.deleteMany()).count;

        // 6. Personnel, plannings, sessions et synchro hors ligne
        deleted.shiftReplacementRequests = (await tx.shiftReplacementRequest.deleteMany()).count;
        await tx.workShift.updateMany({
          where: { replacedShiftId: { not: null } },
          data: { replacedShiftId: null },
        });
        deleted.workShifts = (await tx.workShift.deleteMany()).count;
        deleted.refreshTokens = (await tx.refreshToken.deleteMany()).count;
        deleted.syncOperations = (await tx.syncOperation.deleteMany()).count;

        // 7. Journaux d'audit (table protégée en DELETE/UPDATE : TRUNCATE via app_owner)
        if (canTruncateAuditLog) {
          await tx.$executeRawUnsafe(`TRUNCATE TABLE "audit_log" RESTART IDENTITY;`);
          deleted.auditLogs = before.auditLogs;
          auditLogTruncated = true;
        }

        // 8. Comptes utilisateurs hors administrateur principal
        await tx.room.updateMany({
          where: { assignedHousekeeperId: { not: null } },
          data: { assignedHousekeeperId: null },
        });
        deleted.nonPrimaryUsers = (
          await tx.user.deleteMany({ where: { isPrimaryAdmin: false } })
        ).count;
      },
      { timeout: 30_000 },
    );

    const [preservedAfter, after] = await Promise.all([
      readPreservedCounts(prisma),
      readOperationalCounts(prisma),
    ]);

    const report: ResetDonneesReport = {
      mode: 'confirm',
      database: conn.database,
      host: conn.host,
      preservedBefore,
      preservedAfter,
      before,
      deleted,
      after,
      auditLogTruncated,
    };

    if (!options.silent) printResetReport(report);
    return report;
  } finally {
    if (ownsPrisma) {
      await prisma.$disconnect();
    }
  }
}

function parseCliArgs(argv: string[]): { confirm: boolean } {
  let confirm = false;
  for (const arg of argv) {
    if (arg === '--confirm') {
      confirm = true;
    } else if (arg === '--dry-run') {
      confirm = false;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage:\n' +
          '  Mode dry-run : node scripts/reset-donnees.ts\n' +
          '  Mode réel    : node scripts/reset-donnees.ts --confirm',
      );
      process.exit(0);
    } else {
      console.error(`Argument inconnu : ${arg}`);
      process.exit(1);
    }
  }
  return { confirm };
}

async function main(): Promise<void> {
  const { confirm } = parseCliArgs(process.argv.slice(2));
  await runResetDonnees({ confirm });
}

if (
  process.argv[1] &&
  (process.argv[1].endsWith('reset-donnees.ts') || process.argv[1].endsWith('reset-donnees'))
) {
  main().catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`\nErreur lors de la réinitialisation : ${msg}`);
    process.exit(1);
  });
}

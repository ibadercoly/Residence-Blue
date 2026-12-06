import { execFileSync, spawn } from 'child_process';
import fs from 'fs';
import net from 'net';
import path from 'path';

const repoRoot = path.resolve(import.meta.dirname, '..');
const envPath = path.join(repoRoot, '.env');
if (fs.existsSync(envPath)) {
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

function resolveE2eDatabaseUrl() {
  const devUrl = process.env.DATABASE_URL;
  if (!devUrl) {
    throw new Error('DATABASE_URL manquant pour dériver la base E2E.');
  }
  if (process.env.E2E_DATABASE_URL) {
    return process.env.E2E_DATABASE_URL;
  }
  const u = new URL(devUrl);
  const devDb = u.pathname.replace(/^\//, '');
  const e2eDb = process.env.E2E_DB_NAME || 'residence_blue_e2e';
  if (e2eDb === devDb) {
    throw new Error(`La base E2E (${e2eDb}) doit être distincte de la base de développement (${devDb}).`);
  }
  if (u.hostname === 'localhost') {
    u.hostname = '127.0.0.1';
  }
  u.pathname = `/${e2eDb}`;
  return u.toString();
}

const e2eDatabaseUrl = resolveE2eDatabaseUrl();
const e2ePort = String(process.env.E2E_API_PORT || 3001);
const e2eWebPort = String(process.env.E2E_WEB_PORT || 4201);

/** Vérifie qu'un port est libre AVANT toute modification de la base. */
function portInUse(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve(true));
    probe.once('listening', () => probe.close(() => resolve(false)));
    probe.listen(Number(port), host);
  });
}

// Sécurité + reproductibilité : refuser de démarrer si un autre run E2E tient
// déjà les ports, AVANT de vider/seeder la base (évite seeds concurrents P2002).
if (await portInUse(e2ePort)) {
  throw new Error(
    `[E2E] Port ${e2ePort} déjà utilisé : un autre serveur E2E est actif. ` +
      `L'arrêter avant de relancer (base non modifiée).`,
  );
}
if (await portInUse(e2eWebPort)) {
  throw new Error(
    `[E2E] Port ${e2eWebPort} déjà utilisé : un autre serveur E2E est actif. ` +
      `L'arrêter avant de relancer (base non modifiée).`,
  );
}

const childEnv = {
  ...process.env,
  // Le lot 1 refuse de demarrer sans cle hors "test" : le seed et l'API E2E
  // doivent utiliser le meme environnement que les suites Jest (setup-env.ts).
  NODE_ENV: 'test',
  AUTH_DISABLE_LOGIN_LOCKOUT: 'true',
  ENCRYPTION_MASTER_KEY:
    process.env.ENCRYPTION_MASTER_KEY ||
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  DATABASE_URL: e2eDatabaseUrl,
  PORT: e2ePort,
  CORS_ORIGIN: `http://localhost:${e2eWebPort},http://127.0.0.1:${e2eWebPort}`,
  SEED_INITIAL_PASSWORD: process.env.SEED_INITIAL_PASSWORD || 'ThiesTeranga2024!',
  SEED_MUST_CHANGE_PASSWORD: 'false',
};

// Repartir d'une base E2E vierge à chaque lancement : sans cela, les données
// des exécutions précédentes s'accumulent (réservations en conflit, centaines
// de comptes de test, audit_log géant) et rendent les tests intermittents.
// La base de développement ne doit JAMAIS être touchée : le nom doit finir par _e2e.
const e2eDbName = new URL(e2eDatabaseUrl).pathname.replace(/^\//, '');
if (!/_e2e$/i.test(e2eDbName)) {
  throw new Error(
    `Refus de réinitialiser la base "${e2eDbName}" : le nom doit se terminer par _e2e.`,
  );
}
// app_user ne possède pas les droits TRUNCATE : on reprend la connexion
// propriétaire utilisée par apps/api/scripts/vider-base-test.ts.
const ownerPassword = process.env.APP_OWNER_PASSWORD;
if (!ownerPassword) {
  console.warn(
    '[E2E] APP_OWNER_PASSWORD absent : la base E2E ne sera pas réinitialisée (risque de tests intermittents).',
  );
} else {
  const resetUrl = new URL(e2eDatabaseUrl);
  resetUrl.username = 'app_owner';
  resetUrl.password = ownerPassword;
  const { PrismaClient } = await import('@prisma/client');
  const resetPrisma = new PrismaClient({
    datasources: { db: { url: resetUrl.toString() } },
  });
  try {
    const tables = await resetPrisma.$queryRawUnsafe(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'users', 'hotel_settings')`,
    );
    if (Array.isArray(tables) && tables.length > 0) {
      const list = tables.map((t) => `"${t.tablename}"`).join(', ');
      await resetPrisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
    }
    // Ne conserver que la direction réelle : les comptes de test sont recréés à la demande.
    // Les comptes DIRECTION éphémères `e2e.*` sont aussi supprimés pour éviter l'accumulation
    // entre les exécutions (les comptes canoniques du seed ne commencent pas par `e2e.`).
    await resetPrisma.$executeRawUnsafe(
      `DELETE FROM "users" WHERE "role" <> 'DIRECTION' OR "email" LIKE 'e2e.%'`,
    );
    await resetPrisma.$executeRawUnsafe(
      `UPDATE "users" SET "failed_logins" = 0, "locked_until" = NULL`,
    );
    console.log(`[E2E] Base E2E réinitialisée (${tables.length} tables vidées) avant le seed.`);
  } finally {
    await resetPrisma.$disconnect();
  }
}

// Peupler la base E2E séparée avant de démarrer l'API de test
execFileSync(
  process.execPath,
  ['./node_modules/ts-node/dist/bin.js', '--project', 'apps/api/tsconfig.json', 'apps/api/prisma/seed.ts'],
  { cwd: repoRoot, env: childEnv, stdio: 'inherit' },
);

const apiChild = spawn(process.execPath, ['apps/api/dist/main.js'], {
  cwd: repoRoot,
  env: childEnv,
  stdio: ['inherit', 'pipe', 'pipe'],
});

apiChild.stdout.pipe(process.stdout);
apiChild.stderr.pipe(process.stderr);

const shutdown = (signal) => {
  if (!apiChild.killed) {
    apiChild.kill(signal);
  }
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
apiChild.on('exit', (code) => process.exit(code ?? 0));

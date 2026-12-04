import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const repoRoot = path.resolve(import.meta.dirname, '..');

function loadEnv() {
  const env = { ...process.env };
  const envPath = path.join(repoRoot, '.env');
  if (fs.existsSync(envPath)) {
    for (const raw of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const k = line.slice(0, eq).trim();
      let v = line.slice(eq + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (env[k] === undefined) env[k] = v;
    }
  }
  return env;
}

const env = loadEnv();
const containerName = env.TEST_PG_CONTAINER || 'residence_blue_db';
const pgSuperUser = env.POSTGRES_USER || 'postgres';
const cleanDbName = `residence_blue_mig_clean_${Date.now()}`;
const ownerPassword = env.APP_OWNER_PASSWORD || env.TEST_APP_OWNER_PASSWORD || 'owner_secure_pass_residence_blue_2026';

function psqlInContainer(db, sql) {
  const dockerArgs = ['exec', '-i'];
  if (env.POSTGRES_PASSWORD) {
    dockerArgs.push('-e', `PGPASSWORD=${env.POSTGRES_PASSWORD}`);
  }
  dockerArgs.push(
    containerName,
    'psql',
    '-U',
    pgSuperUser,
    '-d',
    db,
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    sql,
  );
  return execFileSync('docker', dockerArgs, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

try {
  console.log(`[MIGRATION-TEST] Création de la base vierge ${cleanDbName} dans ${containerName}...`);
  psqlInContainer('postgres', `CREATE DATABASE "${cleanDbName}";`);

  // Appliquer l'extension btree_gist comme docker/postgres/init.sql (en tant que superuser)
  psqlInContainer(cleanDbName, 'CREATE EXTENSION IF NOT EXISTS btree_gist;');

  // Donner la propriété du schéma public à app_owner si le rôle existe (comme docker/postgres/init.sql)
  psqlInContainer(
    cleanDbName,
    `DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_owner') THEN ALTER SCHEMA public OWNER TO app_owner; END IF; END $$;`,
  );

  // Construire l'URL Prisma vers la base vierge
  const baseUrl = env.DATABASE_URL || `postgresql://app_owner:${encodeURIComponent(ownerPassword)}@127.0.0.1:5432/${cleanDbName}?schema=public`;
  const parsed = new URL(baseUrl);
  parsed.username = 'app_owner';
  parsed.password = ownerPassword;
  parsed.hostname = parsed.hostname === 'localhost' ? '127.0.0.1' : parsed.hostname;
  parsed.pathname = `/${cleanDbName}`;
  const cleanDbUrl = parsed.toString();

  console.log('[MIGRATION-TEST] Exécution de prisma migrate deploy sur base vierge...');
  execFileSync(
    process.execPath,
    ['./node_modules/prisma/build/index.js', 'migrate', 'deploy', '--schema=apps/api/prisma/schema.prisma'],
    {
      cwd: repoRoot,
      env: { ...env, DATABASE_URL: cleanDbUrl },
      stdio: 'inherit',
    },
  );

  // Vérifier que les tables clés existent bien
  const tablesOut = psqlInContainer(
    cleanDbName,
    "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('users','rooms','reservations','invoices','audit_log','order_events','work_shifts');",
  );
  if (!tablesOut.includes('7')) {
    throw new Error(`Nombre de tables clés inattendu après migrations : ${tablesOut}`);
  }

  console.log('[MIGRATION-TEST] SUCCÈS : toutes les migrations Prisma se déploient sans erreur sur base vierge !');
} finally {
  try {
    psqlInContainer(
      'postgres',
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${cleanDbName}' AND pid <> pg_backend_pid();`,
    );
    psqlInContainer('postgres', `DROP DATABASE IF EXISTS "${cleanDbName}";`);
    console.log(`[MIGRATION-TEST] Base temporaire ${cleanDbName} supprimée.`);
  } catch (cleanupErr) {
    console.error('[MIGRATION-TEST] Nettoyage échoué :', cleanupErr.message);
  }
}

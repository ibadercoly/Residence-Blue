-- Migration sans perte : planning du personnel (horaires types, services planifiés et remplacements)

-- 1. Enums des statuts de service et de demande de remplacement
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'WorkShiftStatus') THEN
    CREATE TYPE "WorkShiftStatus" AS ENUM ('PLANIFIE', 'EN_COURS', 'TERMINE', 'ABSENT', 'REMPLACE');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ShiftReplacementStatus') THEN
    CREATE TYPE "ShiftReplacementStatus" AS ENUM ('EN_ATTENTE_COLLEGUE', 'EN_ATTENTE_DIRECTION', 'APPROUVE', 'REFUSE');
  END IF;
END $$;

-- 2. Table ShiftTemplate (horaires types par rôle)
CREATE TABLE IF NOT EXISTS "shift_templates" (
  "id" UUID NOT NULL,
  "role" "Role" NOT NULL,
  "nom" TEXT NOT NULL,
  "heure_debut" VARCHAR(5) NOT NULL,
  "heure_fin" VARCHAR(5) NOT NULL,
  "actif" BOOLEAN NOT NULL DEFAULT true,

  CONSTRAINT "shift_templates_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "shift_templates_role_nom_key"
  ON "shift_templates"("role", "nom");
CREATE INDEX IF NOT EXISTS "shift_templates_role_actif_idx"
  ON "shift_templates"("role", "actif");

-- 3. Table WorkShift (services planifiés)
CREATE TABLE IF NOT EXISTS "work_shifts" (
  "id" UUID NOT NULL,
  "employee_id" UUID NOT NULL,
  "date" DATE NOT NULL,
  "template_id" UUID,
  "heure_debut" VARCHAR(5) NOT NULL,
  "heure_fin" VARCHAR(5) NOT NULL,
  "statut" "WorkShiftStatus" NOT NULL DEFAULT 'PLANIFIE',
  "notes" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "work_shifts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "work_shifts_employee_id_date_idx"
  ON "work_shifts"("employee_id", "date");
CREATE INDEX IF NOT EXISTS "work_shifts_date_statut_idx"
  ON "work_shifts"("date", "statut");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'work_shifts_employee_id_fkey') THEN
    ALTER TABLE "work_shifts"
      ADD CONSTRAINT "work_shifts_employee_id_fkey"
      FOREIGN KEY ("employee_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'work_shifts_template_id_fkey') THEN
    ALTER TABLE "work_shifts"
      ADD CONSTRAINT "work_shifts_template_id_fkey"
      FOREIGN KEY ("template_id") REFERENCES "shift_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 4. Table ShiftReplacementRequest (demandes de remplacement en 3 étapes)
CREATE TABLE IF NOT EXISTS "shift_replacement_requests" (
  "id" UUID NOT NULL,
  "shift_id" UUID NOT NULL,
  "demandeur_id" UUID NOT NULL,
  "remplacant_id" UUID NOT NULL,
  "motif" TEXT NOT NULL,
  "statut" "ShiftReplacementStatus" NOT NULL DEFAULT 'EN_ATTENTE_COLLEGUE',
  "refus_motif" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decided_at" TIMESTAMP(3),

  CONSTRAINT "shift_replacement_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "shift_replacement_requests_shift_id_statut_idx"
  ON "shift_replacement_requests"("shift_id", "statut");
CREATE INDEX IF NOT EXISTS "shift_replacement_requests_remplacant_id_statut_idx"
  ON "shift_replacement_requests"("remplacant_id", "statut");
CREATE INDEX IF NOT EXISTS "shift_replacement_requests_demandeur_id_statut_idx"
  ON "shift_replacement_requests"("demandeur_id", "statut");
CREATE INDEX IF NOT EXISTS "shift_replacement_requests_statut_created_at_idx"
  ON "shift_replacement_requests"("statut", "created_at");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shift_replacement_requests_shift_id_fkey') THEN
    ALTER TABLE "shift_replacement_requests"
      ADD CONSTRAINT "shift_replacement_requests_shift_id_fkey"
      FOREIGN KEY ("shift_id") REFERENCES "work_shifts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shift_replacement_requests_demandeur_id_fkey') THEN
    ALTER TABLE "shift_replacement_requests"
      ADD CONSTRAINT "shift_replacement_requests_demandeur_id_fkey"
      FOREIGN KEY ("demandeur_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shift_replacement_requests_remplacant_id_fkey') THEN
    ALTER TABLE "shift_replacement_requests"
      ADD CONSTRAINT "shift_replacement_requests_remplacant_id_fkey"
      FOREIGN KEY ("remplacant_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 5. Horaires types initiaux (Résidence Blue, Thiès) : idempotent
INSERT INTO "shift_templates" ("id", "role", "nom", "heure_debut", "heure_fin", "actif")
VALUES
  ('a1000000-0000-4000-8000-000000000001', 'CUISINIER', 'Matin', '08:00', '16:00', true),
  ('a1000000-0000-4000-8000-000000000002', 'CUISINIER', 'Soir', '15:00', '23:00', true),
  ('a1000000-0000-4000-8000-000000000003', 'HOUSEKEEPING', 'Matin', '08:00', '16:00', true),
  ('a1000000-0000-4000-8000-000000000004', 'HOUSEKEEPING', 'Soir', '15:00', '20:00', true)
ON CONFLICT ("role", "nom") DO NOTHING;

-- 6. Privilèges PostgreSQL
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_owner') THEN
    GRANT ALL PRIVILEGES ON TABLE "shift_templates" TO app_owner;
    GRANT ALL PRIVILEGES ON TABLE "work_shifts" TO app_owner;
    GRANT ALL PRIVILEGES ON TABLE "shift_replacement_requests" TO app_owner;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "shift_templates" TO app_user;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "work_shifts" TO app_user;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "shift_replacement_requests" TO app_user;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_readonly') THEN
    GRANT SELECT ON TABLE "shift_templates" TO app_readonly;
    GRANT SELECT ON TABLE "work_shifts" TO app_readonly;
    GRANT SELECT ON TABLE "shift_replacement_requests" TO app_readonly;
  END IF;
END $$;

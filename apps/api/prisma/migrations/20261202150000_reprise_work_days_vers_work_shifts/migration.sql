-- Migration 1 sans perte : reprise des anciens jours de travail (users.work_days)
-- vers les services planifiés (work_shifts) sur les 4 prochaines semaines (28 jours).
-- Aucune colonne ni table existante n'est supprimée dans cette migration.

-- 1. Colonnes d'équipe et de remplacement sur work_shifts
ALTER TABLE "work_shifts"
  ADD COLUMN IF NOT EXISTS "team_name" TEXT,
  ADD COLUMN IF NOT EXISTS "is_replacement" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "replaced_shift_id" UUID;

CREATE INDEX IF NOT EXISTS "work_shifts_replaced_shift_id_idx"
  ON "work_shifts"("replaced_shift_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'work_shifts_replaced_shift_id_fkey'
  ) THEN
    ALTER TABLE "work_shifts"
      ADD CONSTRAINT "work_shifts_replaced_shift_id_fkey"
      FOREIGN KEY ("replaced_shift_id") REFERENCES "work_shifts"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 2. Horaire type Matin par défaut pour le métier Technique (MAINTENANCE) : idempotent
INSERT INTO "shift_templates" ("id", "role", "nom", "heure_debut", "heure_fin", "actif")
VALUES
  ('a1000000-0000-4000-8000-000000000005', 'MAINTENANCE', 'Matin', '08:00', '16:00', true)
ON CONFLICT ("role", "nom") DO NOTHING;

-- 3. Reprise idempotente des work_days existants -> work_shifts sur 4 semaines (28 jours Dakar)
DO $$
DECLARE
  dakar_today DATE := (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Dakar')::date;
  u RECORD;
  offset_day INT;
  shift_date DATE;
  iso_dow INT;
  tpl_id UUID;
  tpl_start VARCHAR(5);
  tpl_end VARCHAR(5);
  tpl_name TEXT;
  inserted_count INT := 0;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'users'
      AND column_name = 'work_days'
  ) THEN
    FOR u IN
      SELECT "id", "role"::text AS role_text, "work_days"
      FROM "users"
      WHERE "deleted_at" IS NULL
        AND "is_active" = true
        AND cardinality("work_days") > 0
    LOOP
      tpl_id := NULL;
      tpl_start := NULL;
      tpl_end := NULL;
      tpl_name := NULL;

      SELECT "id", "heure_debut", "heure_fin", "nom"
        INTO tpl_id, tpl_start, tpl_end, tpl_name
      FROM "shift_templates"
      WHERE "actif" = true
        AND "role"::text = CASE
          WHEN u.role_text IN ('CUISINIER', 'CUISINE') THEN 'CUISINIER'
          ELSE u.role_text
        END
      ORDER BY CASE WHEN "nom" = 'Matin' THEN 0 ELSE 1 END, "nom" ASC
      LIMIT 1;

      IF tpl_start IS NULL THEN
        tpl_id := NULL;
        tpl_start := '08:00';
        tpl_end := '16:00';
        tpl_name := 'Matin';
      END IF;

      FOR offset_day IN 0..27 LOOP
        shift_date := dakar_today + offset_day;
        iso_dow := EXTRACT(ISODOW FROM shift_date)::int;
        IF iso_dow = ANY(u."work_days") THEN
          IF NOT EXISTS (
            SELECT 1
            FROM "work_shifts" ws
            WHERE ws."employee_id" = u."id"
              AND ws."date" = shift_date
          ) THEN
            INSERT INTO "work_shifts" (
              "id", "employee_id", "date", "template_id",
              "heure_debut", "heure_fin", "statut", "team_name",
              "is_replacement", "notes"
            )
            VALUES (
              gen_random_uuid(), u."id", shift_date, tpl_id,
              tpl_start, tpl_end, 'PLANIFIE', tpl_name,
              false, 'repris des anciens jours de travail'
            );
            inserted_count := inserted_count + 1;
          END IF;
        END IF;
      END LOOP;
    END LOOP;
  END IF;

  RAISE NOTICE 'Reprise des anciens jours de travail : % service(s) planifie(s) crees.', inserted_count;
END $$;

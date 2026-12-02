-- Migration 2 : suppression des anciennes colonnes et tables liées aux jours de travail
-- Appliquée uniquement après vérification de la reprise dans work_shifts (migration 1).

DROP TABLE IF EXISTS "daily_staff_exceptions";
DROP TYPE IF EXISTS "DailyStaffExceptionType";

ALTER TABLE "users"
  DROP COLUMN IF EXISTS "work_days";

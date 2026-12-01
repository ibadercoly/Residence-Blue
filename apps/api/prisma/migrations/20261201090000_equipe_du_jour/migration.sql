-- Migration sans perte : équipe du jour et ciblage par personne de service
-- Jours de travail, exceptions du jour (04:00 -> 04:00, Dakar), personne ciblée
-- sur les commandes, les pannes et les chambres, et notifications par personne.

-- 1. Jours de travail : aucun jour coché par défaut.
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "work_days" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];

-- 2. Personne ciblée sur une commande envoyée en cuisine.
ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "target_user_id" UUID;
CREATE INDEX IF NOT EXISTS "orders_target_user_id_idx" ON "orders"("target_user_id");

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_target_user_id_fkey"
  FOREIGN KEY ("target_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 3. Chambre confiée à une personne du Ménage.
ALTER TABLE "rooms"
  ADD COLUMN IF NOT EXISTS "assigned_housekeeper_id" UUID;

ALTER TABLE "rooms"
  ADD CONSTRAINT "rooms_assigned_housekeeper_id_fkey"
  FOREIGN KEY ("assigned_housekeeper_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 4. Personne ciblée sur une panne de chambre (compte Technique).
ALTER TABLE "room_intervention_requests"
  ADD COLUMN IF NOT EXISTS "target_user_id" UUID;

ALTER TABLE "room_intervention_requests"
  ADD CONSTRAINT "room_intervention_requests_target_user_id_fkey"
  FOREIGN KEY ("target_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 5. Notifications de la cloche ciblées par personne.
ALTER TABLE "notification_messages"
  ADD COLUMN IF NOT EXISTS "target_user_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- 6. Exceptions du jour : absence, remplacement, fin de journée.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DailyStaffExceptionType') THEN
    CREATE TYPE "DailyStaffExceptionType" AS ENUM ('ABSENT', 'REMPLACEMENT', 'FIN_DE_JOURNEE');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "daily_staff_exceptions" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "service_date" VARCHAR(10) NOT NULL,
  "type" "DailyStaffExceptionType" NOT NULL,
  "created_by_id" UUID,
  "created_by_name" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "daily_staff_exceptions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "daily_staff_exceptions_user_id_service_date_type_key"
  ON "daily_staff_exceptions"("user_id", "service_date", "type");
CREATE INDEX IF NOT EXISTS "daily_staff_exceptions_service_date_type_idx"
  ON "daily_staff_exceptions"("service_date", "type");

ALTER TABLE "daily_staff_exceptions"
  ADD CONSTRAINT "daily_staff_exceptions_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 7. Privilèges : app_user gère les exceptions du jour, app_readonly les consulte.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_owner') THEN
    GRANT ALL PRIVILEGES ON TABLE "daily_staff_exceptions" TO app_owner;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "daily_staff_exceptions" TO app_user;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_readonly') THEN
    GRANT SELECT ON TABLE "daily_staff_exceptions" TO app_readonly;
  END IF;
END $$;

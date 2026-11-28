-- Migration sans perte : réservation de la salle de séminaire (une seule salle, anti-chevauchement en base via btree_gist).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist') THEN
    CREATE EXTENSION btree_gist;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SeminarBookingStatus') THEN
    CREATE TYPE "SeminarBookingStatus" AS ENUM ('PROVISIONAL', 'CONFIRMED', 'CANCELLED');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'SeminarLunchOption') THEN
    CREATE TYPE "SeminarLunchOption" AS ENUM ('NONE', 'MENU_1_PLAT', 'BUFFET_2_PLATS');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "seminar_bookings" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "guest_id" UUID,
  "client_name" TEXT NOT NULL,
  "client_phone" TEXT,
  "billing_ninea" TEXT,
  "subject" TEXT,
  "start_date" DATE NOT NULL,
  "end_date" DATE NOT NULL,
  "days_count" INTEGER NOT NULL,
  "participants_count" INTEGER NOT NULL,
  "coffee_break" BOOLEAN NOT NULL DEFAULT false,
  "lunch_option" "SeminarLunchOption" NOT NULL DEFAULT 'NONE',
  "room_unit_price_fcfa" INTEGER NOT NULL,
  "coffee_unit_price_fcfa" INTEGER NOT NULL DEFAULT 0,
  "lunch_unit_price_fcfa" INTEGER NOT NULL DEFAULT 0,
  "daily_total_fcfa" INTEGER NOT NULL,
  "total_fcfa" INTEGER NOT NULL,
  "pricing_lines_json" JSONB NOT NULL,
  "price_overridden_by_director" BOOLEAN NOT NULL DEFAULT false,
  "price_override_reason" TEXT,
  "price_overridden_by_id" UUID,
  "price_overridden_by_name" TEXT,
  "status" "SeminarBookingStatus" NOT NULL DEFAULT 'PROVISIONAL',
  "cancellation_reason" TEXT,
  "cancelled_at" TIMESTAMP(3),
  "cancelled_by_id" UUID,
  "cancelled_by_name" TEXT,
  "confirmed_at" TIMESTAMP(3),
  "confirmed_by_id" UUID,
  "confirmed_by_name" TEXT,
  "invoice_id" UUID,
  "reminder_notified_at" TIMESTAMP(3),
  "created_by_id" UUID,
  "created_by_name" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "seminar_bookings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "seminar_bookings_end_gte_start" CHECK ("end_date" >= "start_date"),
  CONSTRAINT "seminar_bookings_participants_pos" CHECK ("participants_count" >= 1),
  CONSTRAINT "seminar_bookings_days_pos" CHECK ("days_count" >= 1)
);

CREATE UNIQUE INDEX IF NOT EXISTS "seminar_bookings_invoice_id_key" ON "seminar_bookings"("invoice_id");
CREATE INDEX IF NOT EXISTS "seminar_bookings_start_date_end_date_idx" ON "seminar_bookings"("start_date", "end_date");
CREATE INDEX IF NOT EXISTS "seminar_bookings_status_idx" ON "seminar_bookings"("status");
CREATE INDEX IF NOT EXISTS "seminar_bookings_guest_id_idx" ON "seminar_bookings"("guest_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'seminar_bookings_guest_id_fkey'
  ) THEN
    ALTER TABLE "seminar_bookings"
      ADD CONSTRAINT "seminar_bookings_guest_id_fkey"
      FOREIGN KEY ("guest_id") REFERENCES "guests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'seminar_bookings_invoice_id_fkey'
  ) THEN
    ALTER TABLE "seminar_bookings"
      ADD CONSTRAINT "seminar_bookings_invoice_id_fkey"
      FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- Contrainte d'exclusion native PostgreSQL : une seule réservation active (PROVISIONAL ou CONFIRMED) par jour.
-- Les bornes '[]' sont inclusives (du start_date inclus au end_date inclus). Une réservation CANCELLED libère ses jours.
ALTER TABLE "seminar_bookings"
  DROP CONSTRAINT IF EXISTS "seminar_bookings_no_overlap_active";

ALTER TABLE "seminar_bookings"
  ADD CONSTRAINT "seminar_bookings_no_overlap_active"
  EXCLUDE USING gist (
    daterange("start_date", "end_date", '[]') WITH &&
  )
  WHERE ("status" IN ('PROVISIONAL', 'CONFIRMED'));

-- Privilèges minimaux pour le rôle applicatif app_user (sans DDL)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "seminar_bookings" TO app_user;
  END IF;
END $$;

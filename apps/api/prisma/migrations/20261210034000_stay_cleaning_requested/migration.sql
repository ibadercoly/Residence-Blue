-- Ajout des champs de demande de ménage en séjour ("client sorti" sur chambre occupée)
ALTER TABLE "rooms"
  ADD COLUMN IF NOT EXISTS "stay_cleaning_requested" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "stay_cleaning_requested_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "stay_cleaning_completed_at" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "rooms_stay_cleaning_requested_idx" ON "rooms"("stay_cleaning_requested");

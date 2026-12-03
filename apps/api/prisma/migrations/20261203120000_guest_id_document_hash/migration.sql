-- BUG-030 : empreinte HMAC-SHA256 du numéro de pièce d'identité (détection de doublon
-- sans déchiffrement ni recherche par sous-chaîne). Colonne optionnelle, aucune donnée touchée.
ALTER TABLE "guests" ADD COLUMN IF NOT EXISTS "id_document_hash" TEXT;
CREATE INDEX IF NOT EXISTS "guests_id_document_hash_idx" ON "guests"("id_document_hash");

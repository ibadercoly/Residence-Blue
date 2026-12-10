-- Création du type et de la table des messages internes Direction <-> Réception

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ChatMessageType') THEN
    CREATE TYPE "ChatMessageType" AS ENUM ('TEXT', 'AUDIO');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "chat_messages" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "sender_id" UUID NOT NULL,
  "receiver_id" UUID,
  "content" TEXT NOT NULL DEFAULT '',
  "type" "ChatMessageType" NOT NULL DEFAULT 'TEXT',
  "audio_url" TEXT,
  "is_read" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chat_messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "chat_messages_receiver_id_fkey" FOREIGN KEY ("receiver_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "chat_messages_created_at_idx"
  ON "chat_messages"("created_at");

CREATE INDEX IF NOT EXISTS "chat_messages_sender_id_created_at_idx"
  ON "chat_messages"("sender_id", "created_at");

CREATE INDEX IF NOT EXISTS "chat_messages_receiver_id_is_read_idx"
  ON "chat_messages"("receiver_id", "is_read");

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_owner') THEN
    GRANT ALL PRIVILEGES ON TABLE "chat_messages" TO app_owner;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "chat_messages" TO app_user;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_readonly') THEN
    GRANT SELECT ON TABLE "chat_messages" TO app_readonly;
  END IF;
END $$;

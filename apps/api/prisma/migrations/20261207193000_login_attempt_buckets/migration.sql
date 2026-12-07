-- Migration sans perte : persistance des compteurs de limitation de connexion et fenêtre 30 min sur users

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "failed_logins_window_at" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "login_attempt_buckets" (
  "key" VARCHAR(400) NOT NULL,
  "scope" VARCHAR(16) NOT NULL,
  "ip_address" VARCHAR(120) NOT NULL,
  "email" VARCHAR(255),
  "failures" INTEGER NOT NULL DEFAULT 0,
  "window_start" TIMESTAMP(3) NOT NULL,
  "locked_until" TIMESTAMP(3),
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "login_attempt_buckets_pkey" PRIMARY KEY ("key")
);

CREATE INDEX IF NOT EXISTS "login_attempt_buckets_email_idx"
  ON "login_attempt_buckets"("email");

CREATE INDEX IF NOT EXISTS "login_attempt_buckets_updated_at_idx"
  ON "login_attempt_buckets"("updated_at");

CREATE INDEX IF NOT EXISTS "login_attempt_buckets_locked_until_idx"
  ON "login_attempt_buckets"("locked_until");

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_owner') THEN
    GRANT ALL PRIVILEGES ON TABLE "login_attempt_buckets" TO app_owner;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "login_attempt_buckets" TO app_user;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_readonly') THEN
    GRANT SELECT ON TABLE "login_attempt_buckets" TO app_readonly;
  END IF;
END $$;

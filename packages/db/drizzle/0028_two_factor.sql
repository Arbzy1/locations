-- Two-factor sign-in (Better Auth two-factor plugin): a flag on the user and one row
-- per user with the authenticator secret and backup codes (both stored encrypted by
-- Better Auth). Deleting the user removes the row.

ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "two_factor_enabled" boolean DEFAULT false;

CREATE TABLE IF NOT EXISTS "two_factor" (
  "id" text PRIMARY KEY NOT NULL,
  "secret" text NOT NULL,
  "backup_codes" text NOT NULL,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "verified" boolean DEFAULT true,
  "failed_verification_count" integer DEFAULT 0,
  "locked_until" timestamp
);

CREATE INDEX IF NOT EXISTS "two_factor_user_id_idx" ON "two_factor" ("user_id");
CREATE INDEX IF NOT EXISTS "two_factor_secret_idx" ON "two_factor" ("secret");

-- The Worker connects as the locations_app role (see 0012_rls_grants.sql).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'locations_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE two_factor TO locations_app;
  END IF;
END $$;

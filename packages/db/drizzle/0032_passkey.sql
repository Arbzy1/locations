-- Passkey sign-in (Better Auth passkey plugin): one row per WebAuthn credential.
-- Public keys and counters are not secret; deleting the user removes the rows.
-- The Worker connects as locations_app, so grant the auth table like two_factor.

CREATE TABLE IF NOT EXISTS "passkey" (
  "id" text PRIMARY KEY NOT NULL,
  "name" text,
  "public_key" text NOT NULL,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "credential_id" text NOT NULL,
  "counter" integer DEFAULT 0 NOT NULL,
  "device_type" text NOT NULL,
  "backed_up" boolean DEFAULT false NOT NULL,
  "transports" text,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "aaguid" text
);

CREATE INDEX IF NOT EXISTS "passkey_user_id_idx" ON "passkey" ("user_id");
CREATE UNIQUE INDEX IF NOT EXISTS "passkey_credential_id_uidx" ON "passkey" ("credential_id");

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'locations_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE passkey TO locations_app;
  END IF;
END $$;

-- Saved filter presets, synced across devices for a signed-in account.
-- Tenant table: FORCE RLS + GRANTs. Local-only presets stay in the browser
-- when the user has not allowed optional storage.

CREATE TABLE IF NOT EXISTS "filter_presets" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant" text NOT NULL,
  "name" text NOT NULL,
  "path" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "filter_presets_tenant_name_uidx"
  ON "filter_presets" ("tenant", "name");
CREATE INDEX IF NOT EXISTS "filter_presets_tenant_updated_idx"
  ON "filter_presets" ("tenant", "updated_at");

DO $$
BEGIN
  ALTER TABLE filter_presets ENABLE ROW LEVEL SECURITY;
  ALTER TABLE filter_presets FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS filter_presets_tenant_isolation ON filter_presets;
  CREATE POLICY filter_presets_tenant_isolation ON filter_presets
    USING (tenant = current_setting('app.tenant', true))
    WITH CHECK (tenant = current_setting('app.tenant', true));
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'locations_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE filter_presets TO locations_app;
  END IF;
END $$;

-- Places the user has decided are the same house or shop. The member key counts as
-- into_key everywhere we read, and a re-import does not split them again because
-- the visits themselves are left as Google exported them. Tenant table: FORCE RLS + GRANTs.

CREATE TABLE IF NOT EXISTS "place_merges" (
  "tenant" text NOT NULL,
  "place_key" text NOT NULL,
  "into_key" text NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "place_merges_pk" PRIMARY KEY ("tenant", "place_key")
);

CREATE INDEX IF NOT EXISTS "place_merges_tenant_into_idx" ON "place_merges" ("tenant", "into_key");

DO $$
BEGIN
  ALTER TABLE place_merges ENABLE ROW LEVEL SECURITY;
  ALTER TABLE place_merges FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS place_merges_tenant_isolation ON place_merges;
  CREATE POLICY place_merges_tenant_isolation ON place_merges
    USING (tenant = current_setting('app.tenant', true))
    WITH CHECK (tenant = current_setting('app.tenant', true));
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'locations_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE place_merges TO locations_app;
  END IF;
END $$;

-- Visit editing that survives re-imports. Overrides gain a moved place and new times,
-- replayed onto matching rows after each import. Hidden stays and journeys are moved
-- out of visits/activities into hidden_items (the row as JSON), so every read path
-- skips them without a filter, Restore can put them back, and a re-import drops them
-- again. Tenant table: FORCE RLS + GRANTs.

ALTER TABLE "timeline_overrides" ADD COLUMN IF NOT EXISTS "lat" real;
ALTER TABLE "timeline_overrides" ADD COLUMN IF NOT EXISTS "lon" real;
ALTER TABLE "timeline_overrides" ADD COLUMN IF NOT EXISTS "place_key" text;
ALTER TABLE "timeline_overrides" ADD COLUMN IF NOT EXISTS "new_start" text;
ALTER TABLE "timeline_overrides" ADD COLUMN IF NOT EXISTS "new_end" text;

CREATE TABLE IF NOT EXISTS "hidden_items" (
  "tenant" text NOT NULL,
  "kind" text NOT NULL,
  "item_start" text NOT NULL,
  "date" text NOT NULL,
  "row" jsonb NOT NULL,
  "hidden_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "hidden_items_pk" PRIMARY KEY ("tenant", "kind", "item_start")
);

CREATE INDEX IF NOT EXISTS "hidden_items_tenant_date_idx" ON "hidden_items" ("tenant", "date");

DO $$
BEGIN
  ALTER TABLE hidden_items ENABLE ROW LEVEL SECURITY;
  ALTER TABLE hidden_items FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS hidden_items_tenant_isolation ON hidden_items;
  CREATE POLICY hidden_items_tenant_isolation ON hidden_items
    USING (tenant = current_setting('app.tenant', true))
    WITH CHECK (tenant = current_setting('app.tenant', true));
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'locations_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE hidden_items TO locations_app;
  END IF;
END $$;

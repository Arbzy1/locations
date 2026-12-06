-- Business mileage: a car journey marked as business, with its purpose. Kept on the
-- journey's override (tenant, kind, item_start) so it survives re-imports like notes.

ALTER TABLE "timeline_overrides" ADD COLUMN IF NOT EXISTS "business" boolean;
ALTER TABLE "timeline_overrides" ADD COLUMN IF NOT EXISTS "purpose" text;

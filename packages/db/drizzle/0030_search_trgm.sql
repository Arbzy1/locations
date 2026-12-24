-- Search substring indexes (PRJ-666). pg_trgm GIN indexes turn the ILIKE
-- substring scans in searchTenant into index lookups for large accounts.
-- The indexed expression is each column lowercased with a space after every
-- character: three-character trigrams then exist even for a two-character
-- query, while the LIKE pattern is built by paddedLikePattern in services.ts.
-- Keep these expressions identical to the definitions in packages/db/src/schema.ts.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "visits_cluster_trgm_idx" ON "visits"
  USING gin ((regexp_replace(lower("cluster"), '(.)', '\1 ', 'g')) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "visits_semantic_type_trgm_idx" ON "visits"
  USING gin ((regexp_replace(lower("semantic_type"), '(.)', '\1 ', 'g')) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "visits_google_name_trgm_idx" ON "visits"
  USING gin ((regexp_replace(lower("google_name"), '(.)', '\1 ', 'g')) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "place_labels_label_trgm_idx" ON "place_labels"
  USING gin ((regexp_replace(lower("label"), '(.)', '\1 ', 'g')) gin_trgm_ops);

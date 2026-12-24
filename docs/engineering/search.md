# Search

`GET /api/search?q=` (and the command palette that calls it) runs `searchTenant` in `apps/api/src/services.ts` inside `withTenant`.

## Limits

- Requires a session; responses stay `Cache-Control: no-store`.
- At least two characters after trimming; longer than 80 characters is cut to 80.
- Rate limited to 60 requests a minute per account and client IP (`rejectIfLimited` in `apps/api/src/index.ts`). The service also has the shared per-network auth limits, but search is not an auth route.
- Only `place_labels` rows that match come back (not every label for the tenant), and hidden places are dropped before returning.

## Indexes (migration `0030_search_trgm`)

Substring matching (`ILIKE '%term%'`) cannot use a btree index, so a large tenant scanned every visit on each keystroke batch. Migration `0030_search_trgm` enables Postgres `pg_trgm` and adds GIN trigram indexes on:

- `visits.cluster`
- `visits.semantic_type`
- `visits.google_name`
- `place_labels.label`

Each index is on `regexp_replace(lower(column), '(.)', '\1 ', 'g')`: the column lowercased with a space after each character. pg_trgm builds its index from three-character trigrams, so a plain two-character term like `ho` has no trigram and falls back to a table scan. Padding each character means even a two-character term supplies a trigram (`h o `), and `paddedLikePattern` in `services.ts` builds the matching LIKE pattern with `%`, `_` and `\` escaped literally. Keep the schema definition, the migration expression and `paddedSearchExpression` identical so the planner can use the index.

The day-date lookup (`day_stats.date`) is only run when the term looks like a date (`isDateLikeTerm`), so a word never scans day rows.

## Checking a plan on a large tenant

With a generated demo dataset loaded (`npm run demo:generate`, `npm run db:import-demo`) run `EXPLAIN (ANALYZE, BUFFERS)` on the search statements inside a tenant transaction:

```sql
BEGIN;
SELECT set_config('app.tenant', '<tenant-id>', true);
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, cluster, semantic_type, google_name
FROM visits
WHERE tenant = '<tenant-id>'
  AND (
    regexp_replace(lower(cluster), '(.)', '\1 ', 'g') LIKE '%h o %'
    OR regexp_replace(lower(semantic_type), '(.)', '\1 ', 'g') LIKE '%h o %'
    OR regexp_replace(lower(google_name), '(.)', '\1 ', 'g') LIKE '%h o %'
  )
ORDER BY date DESC
LIMIT 40;
COMMIT;
```

Expect a Bitmap Index Scan on the trigram indexes instead of `Seq Scan on visits` for both three-character and two-character terms. Compare `actual time` and shared `Buffers` before and after applying `0030_search_trgm` on the staging database; the migration is additive and does not change results.

Tests: `tests/unit/api/search/*` covers pattern escaping/padding and the compiled expression, and `tests/integration/api/search/routes.test.ts` covers auth and route wiring.

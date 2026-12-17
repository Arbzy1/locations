# rls

Live Postgres FORCE RLS. The tests write and delete rows, so they only run against the throwaway database from `scripts/ci-db`, given as `CI_DB_OWNER_URL`. They never read `DATABASE_URL` or `.env`, which can point at production. Skip if unset. CI sets `RLS_REQUIRED=1`, so there a skip is a failure.

Leak and WITH CHECK assertions run as `locations_app` (NOBYPASSRLS). If the URL is a BYPASSRLS owner, tests GRANT membership of that role and `SET LOCAL ROLE` for those cases. Skip only when the URL is missing or `locations_app` does not exist.

`npm run test:rls` runs `tests/rls/**/*.test.ts`.

| Leaf | What |
| --- | --- |
| `isolation/` | Leak tests: other-tenant rows hidden even without Drizzle `eq(tenant)` |
| `with-check/` | Insert whose `tenant` column differs from the GUC is rejected |
| `heatmap/` | Time-of-day filter arithmetic, which needs a real Postgres |
| `empty-guc/` | Unset / empty `app.tenant` matches nothing (fail closed) |

Do not put no-DB `withTenant` unit cases here; those live in `tests/unit/db/with-tenant/`.

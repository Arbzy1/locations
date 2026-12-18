# Journey cost architecture

Product summary: [product/journey-cost.md](../product/journey-cost.md). This feature was merged in from the standalone Brim app; it now follows the same tenancy, RLS, auth, and UI rules as the rest of Locations.

## Layout

| Path | Contents |
|------|----------|
| `packages/brim` (`@locations/brim`) | Pure TypeScript. `./engine` (cost calculator), `./routing` (Google, OSRM, fixture providers, route cache keys), `./shared` (types, VCA / Fuel Finder / carbon / DVLA normalisers, zone geometry, tariffs, fixtures). MIT, see `packages/brim/LICENSE`. |
| `packages/db/src/brim-schema.ts` | Drizzle tables, exported through `@locations/db`. |
| `packages/db/drizzle/0020_brim.sql`, `0021_brim_rls.sql` | Tables (with PostGIS) and the FORCE RLS / GRANT companion. |
| `apps/api/src/brim/` | Hono handlers, `routes.ts` (`registerBrimRoutes`), `db/repo.ts` (tenant-scoped data access), `sync.ts` (cron ingest). |
| `apps/web/src/components/brim/` | `JourneyCostView` (tab shell), `EstimateView`, `GarageView`, `HistoryView`, `RouteMap`, pickers. |
| `apps/web/src/lib/brim/` | API client, request composition, map geometry. |
| `scripts/brim/` | Data loaders run with `tsx` (`npm run brim:*`). |
| `data/brim/` | Zone and toll GeoJSON, EV network tariffs, VCA metadata. `*/raw/` is gitignored. |

## Engine purity

`@locations/brim/engine` is a calculator, not a service. It never reads the clock, env, network, or filesystem. The API gathers time, forecast temperature, prices, route, and charges, and passes them in. That keeps tests deterministic (golden fixtures under `tests/fixtures/brim/golden`) and lets charge windows be tested across DST without mocking the clock.

`engine/what-if` (`playFuelFromText`) is the same kind of calculator for the play panel: miles, pump price, mpg, and steady speed in, litres and cost out. The browser runs it so those controls do not spend a Worker request. Tolls and zone charges are passed through unchanged.

## Tenancy and RLS

Tenant tables carry `tenant` (from `tenantForUser`, never from the request) and FORCE RLS on `app.tenant`:

`brim_vehicles`, `brim_tariffs`, `brim_calibrations`, `brim_fill_ups`, `brim_journeys`, `brim_settings`, `brim_saved_places`.

Child tables (tariffs, fill-ups, calibrations) also carry `tenant`, so every policy is a plain column check and every query keeps `eq(table.tenant, tenant)`. Handlers return 404 for another tenant's ids, including before body validation.

Shared, non-PII reference tables use `USING (true)` like `route_cache`: `brim_stations`, `brim_station_prices`, `brim_zones`, `brim_tolls`, `brim_vca_vehicles`, `brim_grid_intensity`, `brim_route_cache`, `brim_ingestion_state`.

`wipeTenantData` deletes the tenant's journey cost rows with the rest of the account.

## API

All routes are under `/api/brim/*`, behind the normal session middleware. See [routes](../api/routes.md#journey-cost). Routes that call paid providers (estimate, places, registration lookup) have a per-tenant rate limit. Writes are blocked for the demo role.

## Fixture mode

`BRIM_FIXTURES = "1"` (wrangler var; on for local and staging) serves recorded routing, geocoding, Fuel Finder, carbon, and DVLA responses, and reads zones / stations / VCA from in-code fixtures instead of Neon. User data (cars, journeys) always persists to Neon. Production sets `"0"`.

## Providers and secrets

| Key | Kind | Purpose |
|-----|------|---------|
| `GOOGLE_MAPS_API_KEY` | secret | Google Routes and Places. Without it, routing falls back to `OSRM_BASE`. |
| `ROUTING_CEILING_USD`, `ROUTING_SPENT_USD` | wrangler var | Spend guard: past the monthly ceiling, routing fails over to OSRM. Each billable Google Routes request adds an estimated cost (`ROUTE_COST_USD`) to a per-month total in `ops_flags` (`routing_spend:YYYY-MM`); cache hits add nothing. `ROUTING_SPENT_USD` is a manual floor: set it at or above the ceiling to force OSRM. If the total cannot be read, the ceiling is treated as reached. Google Places (address search) calls are not counted. |
| `DVLA_VES_API_KEY` | secret | Registration lookup. Missing outside fixture mode: lookup returns 503. |
| `VRM_ENCRYPTION_KEY` | secret | 32 random bytes, base64. Encrypts stored plates. Missing: cars save without a plate. |
| `FUEL_FINDER_CLIENT_ID`, `FUEL_FINDER_CLIENT_SECRET` | secret | Forecourt price sync. Missing: the cron only syncs carbon intensity. |

## Scheduled sync

The Worker has one cron, `0 2,8,14,20 * * *` (the free plan allows 5 per account, shared with other Workers). It runs four times a day, not more often, because every tick wakes the Neon compute for about 5 minutes and a 20-minute cron used up the free plan's 100 CU-hours a month. Each tick runs `runBrimSync` and `runHousekeeping` (carbon intensity always, Fuel Finder when its secrets are set); the 08:00 UTC tick also runs retention, and on the 1st the monthly recap (`isMonthlyTick` in `apps/api/src/index.ts`). Logs carry counts only. The `brim_*` tables come from migrations `0020_brim` and `0021_brim_rls`, which deploys do not run (see [deploy](../engineering/deploy.md)).

## Registration plates

- Lookup is on demand (`POST /api/brim/vehicles/resolve`). No plate-keyed cache, no raw DVLA payload stored.
- A saved car stores derived fields plus HMAC-SHA256 `vrm_hash` and AES-256-GCM `vrm_encrypted`. List and detail responses never include either; the owning tenant gets the decrypted plate.
- The redacting logger strips `vrm`, `reg`, `registration`, `plate`, and address keys.

## Map

`RouteMap` uses MapLibre with `useThemedMapStyle` (same env tiles and user overrides as the explorer map) and repaints route colours from the theme tokens. `lib/map/maplibreWorker.ts` points MapLibre at a Vite-bundled worker; without it GeoJSON sources never load in production builds. The initial viewport is Great Britain because the feature is UK-only (prices, zones, DVLA).

## Data loading

```bash
npm run db:migrate:dev
npm run brim:load-zones
npm run brim:sync-vca
npm run brim:check
npm run brim:check-ref
```

Add `-- --env staging` or `-- --env production` to target another environment.

## Scheduled reference data check

The GitHub Action [`.github/workflows/brim-reference-check.yml`](../../.github/workflows/brim-reference-check.yml) runs on the 1st of each month (and on demand via `workflow_dispatch`) with no user secrets required. It runs `scripts/brim/verify-zones.mjs`, `npm run brim:sync-carbon -- --dry-run`, and `node scripts/brim/check-reference-data.mjs --fetch`, writing a per-file report to [`brim-reference-report.md`](brim-reference-report.md). If the report changes or findings are detected, it opens or updates a PR (or falls back to an issue) and never auto-merges.

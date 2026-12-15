# Testing

All tests live under [`tests/`](../../tests/README.md). Placement map and decision tree are in that README.

| Script | What |
|--------|------|
| `npm run test:placement` | Fail if a test file is outside `tests/` or in the wrong kind folder |
| `npm run check:file-size` | Fail if a tracked file is over 1 MB and not on the allow-list |
| `npm run test:unit` | `tests/unit/**/*.test.ts` (pure helpers, no DB/network; excludes security and admin projects) |
| `npm run test:dom` | Vitest `web-dom`: `tests/unit/web/**/*.test.tsx` in jsdom with Testing Library |
| `npm run test:integration` | `tests/integration/**/*.test.ts` (`app.request()` API boundaries; excludes security and admin) |
| `npm run test:admin` | Vitest `admin` project: operator `/api/admin` matrix and developer-check helpers |
| `npm run test:rls` | `tests/rls/**/*.test.ts` (real Postgres FORCE RLS; throwaway database in `CI_DB_OWNER_URL` only, never `.env`) |
| `npm run test:security` | Placement + policy scanners + API threat matrix + RLS + `deps:audit`. Not a live pentest. |
| `npm run test:e2e` | Playwright (`tests/e2e/00`–`70`) |
| `npm run test:coverage` | Every project except rls, with coverage; report in `reports/coverage/`, fails below the floor |
| `npm run test:all` | All Vitest projects (rls skipped if no DB) |
| `npm run test:report` | unit + integration + security; charted markdown at `reports/test-report.md` |
| `npm run loc` / `loc:report` | Lines of code; report writes `reports/loc.md` |

## Component tests (jsdom)

React components under `apps/web` use the Vitest project `web-dom` (`npm run test:dom`). CI runs it after `test:unit`.

- Place files as `tests/unit/web/{domain}/*.test.tsx` (same tree as helper tests; the `.tsx` suffix selects the jsdom project).
- Render with [`tests/helpers/render.tsx`](../../tests/helpers/render.tsx): `renderWithProviders` mounts QueryClient, MemoryRouter, ThemeProvider, and UnitsProvider.
- Setup lives in [`tests/helpers/web-dom-setup.ts`](../../tests/helpers/web-dom-setup.ts) (Testing Library matchers, `matchMedia`, unsigned-in session mock so UnitsProvider does not hit `/api/me`).
- Example coverage: PasswordInput show/hide, EmptyState copy, ErrorState retry click.

Helper-only web tests stay `*.test.ts` on the `unit` project. Do not colocate tests next to source.

Fixtures: `tests/fixtures/timeline/`. Never commit real Takeout. Do not name a fixture `Records.json`.

Every new route: 401, owner 200, other-tenant 404, demo 403 on writes, under `tests/integration/api/{domain}/`. Also add a row to `tests/helpers/api-route-catalog.ts` so `npm run test:security` stays complete.

Vendor HTTP (mocked Stripe, Resend, Better Auth glue, R2, queues, `/api/health` Neon ping) lives under `tests/integration/api/{billing,auth,email,import,health,places}/`. OSRM/Nominatim `fetch` helpers are unit tests in `tests/unit/api/geo/`. Live Neon isolation stays in `tests/rls/`.

## Accessibility scan

`tests/e2e/46-a11y.spec.ts` runs axe on the landing and sign-in pages and the main demo tabs, in light and dark, at 1280 and 390 px. Serious and critical findings fail the `e2e` job; moderate ones are printed in its log. If something can't be fixed yet, add it to `tests/helpers/a11y-known.ts` with a ticket number. Use `text-accent-strong` (also `visit`, `walk`, `bus`) for words on a tint of the same colour.

## Coverage floor

`npm run test:coverage` measures `apps/api/src`, `packages/db/src`, `packages/brim/src` and `apps/web/src/lib`, and prints a table per package. CI runs it and adds the table to the run summary.

The run fails if the total drops below `coverage.thresholds` in `vitest.config.ts`. Those numbers are what the tests really covered when the floor was added, not a target. Raise them when coverage goes up; don't lower them to make a PR pass. React components outside `lib` are not measured.

## Database tests in CI

The `rls` and `e2e` jobs run on every PR against a throwaway Postgres, with no secrets. `scripts/ci-db/up.sh` starts it with Docker, applies every migration and gives `locations_app` a local password:

- **`rls`** connects as the owner and switches to `locations_app`, which cannot bypass row-level security. `RLS_REQUIRED=1` turns a missing database or role into a failure instead of a skip. Table grants come only from the migrations, so a migration that forgets `GRANT ... TO locations_app` fails for the tables these tests touch.
- **`e2e`** runs the Worker with `wrangler dev` as `locations_app`, with the demo login and the sample journeys loaded.

The app code has no switch for this. The Neon driver always talks to `https://api.<host>/sql`; the test database answers on `db.localtest.me`, which is public DNS for 127.0.0.1, with a certificate made for that run.

With Docker installed you can do the same on your machine: run `bash scripts/ci-db/up.sh`, export the lines it prints, then follow the steps in `.github/workflows/ci.yml`.

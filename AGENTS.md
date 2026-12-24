# Locations - Agent Instructions

## Project overview

Hosted Google Timeline / location-history explorer: heatmaps, day views, trips, insights, and self-serve accounts. Also hosts **Journey cost** (formerly Brim): UK trip cost for fuel or charging, tolls, and clean-air charges (`/journey-cost`).

| Layer | Tech |
|-------|------|
| Edge | Cloudflare Workers + static assets (Wrangler) |
| API | Hono (`apps/api`) |
| Auth | Better Auth (email/password, verified signup; `DISABLE_SIGNUP` kill switch) |
| Billing | Stripe Checkout, Customer Portal, webhooks |
| DB | Neon Postgres + Drizzle (`packages/db`) with FORCE RLS |
| UI | React 19, Vite, Tailwind 4, shadcn/ui, Motion, MapLibre GL, Recharts (`apps/web`) |

Monorepo (npm workspaces) under this directory:

```
apps/web/      React frontend
apps/api/      Worker entry (Hono)
packages/db/   Schema, migrate, import, user tooling
packages/brim/ Journey cost engine, routing providers, UK reference data (pure TS, no I/O in ./engine)
scripts/       Setup wizard, rule sync, helpers
docs/          Product, security, legal, engineering docs
```

Tenants are isolated by `tenant` column **and** Postgres FORCE RLS. Demo users map to tenant `"demo"`; everyone else uses their user id (`tenantForUser`). Worker DB connections use `locations_app` (NOBYPASSRLS) inside `withTenant()`.

## Code style

- TypeScript throughout; workspace packages are `@locations/web`, `@locations/api`, `@locations/db`.
- Prefer existing patterns: Hono routes in `apps/api/src/index.ts`, data access in `services.ts`, schema in `packages/db`.
- Generate Drizzle migrations with `npm run db:generate`. Custom SQL is allowed only for `FORCE ROW LEVEL SECURITY` and role GRANTs (see `packages/db/drizzle/0004_rls.sql`, `0012_rls_grants.sql`, `0021_brim_rls.sql`, and `0024_sequence_grants.sql`).
- Use **npm** only (`npm install`, `npm run …`, `npm run … -w @locations/<pkg>`).
- Keep Takeout JSON and secrets out of git (`.env`, `.env.staging`, `.env.production`, `.dev.vars`, `.dev.vars.staging`, `.dev.vars.production`, real data files).
- App chrome uses shadcn primitives + Motion. Do not add a second theme or CSS-in-JS system.

### No em dashes

<!-- sync:cursor-rule name="no-em-dash" order="10" alwaysApply="true" -->
Never use the Unicode em dash (`—`, U+2014) in prose, comments, commits, docs, UI copy, or chat replies. It reads as generic AI-generated writing.

Also avoid the en dash (`–`, U+2013) unless you are citing a numeric range that already uses it in existing code.

Prefer:

- A comma, colon, parentheses, or a new sentence
- A normal hyphen-minus (`-`) for compound words and flags (`dev:all`, `type-check`)

```text
BAD:  Private explorer — heatmaps, day views, and trips.
GOOD: Private explorer: heatmaps, day views, and trips.
GOOD: Private explorer - heatmaps, day views, and trips.
```
<!-- /sync:cursor-rule -->

### Password fields

<!-- sync:cursor-rule name="password-input" order="20" globs="apps/web/**/*.{tsx,jsx}" -->
Never use a bare `<input type="password">` in the web app.

Use [`PasswordInput`](apps/web/src/components/auth/PasswordInput.tsx), which wraps the shadcn Input and includes a show/hide toggle with **react-icons** (`FaEye` / `FaEyeSlash`).

```tsx
// BAD
<input type="password" value={password} onChange={...} />

// GOOD
import PasswordInput from '../auth/PasswordInput';

<PasswordInput
  required
  autoComplete="current-password"
  value={password}
  onChange={(e) => setPassword(e.target.value)}
/>
```

- Import eye icons from `react-icons` (not lucide-react) for password visibility UI.
- Keep `type="password"` / `type="text"` toggling inside `PasswordInput`; callers omit `type`.
- Toggle button needs an `aria-label` for show/hide.
<!-- /sync:cursor-rule -->

### shadcn/ui

<!-- sync:cursor-rule name="shadcn-ui" order="25" globs="apps/web/**/*.{tsx,jsx,css}" -->
All product chrome uses shadcn primitives in [`apps/web/src/components/ui/`](apps/web/src/components/ui/).

- Use `Button`, `Input`, `Card`, `Sheet`, `Dialog`, `AlertDialog`, `DropdownMenu`, `Tabs`, `Switch`, `Badge`, `Tooltip`, `Toaster` (Sonner), `Label`, `Separator`, `Skeleton`.
- Compose with `cn()` from [`apps/web/src/lib/utils.ts`](apps/web/src/lib/utils.ts) and CVA variants.
- Add new primitives with the shadcn CLI (or match existing files in `components/ui/`). Do not invent a parallel button/input system.
- `window.confirm` / `alert` are not allowed for product flows. Use `AlertDialog` or toasts.
- Password fields still go through `PasswordInput` (rule 20).
<!-- /sync:cursor-rule -->

### UI tooltips

<!-- sync:cursor-rule name="ui-tooltips" order="30" globs="apps/web/**/*.{tsx,jsx}" -->
Every interactive control in the web app must have a non-empty `title` tooltip:

- `<button>`, `<input>`, `<select>`, `<textarea>`, `PasswordInput`, shadcn `Button` / `Switch` / `Input`
- Custom toggles (`role="switch"` and similar)

Prefer a short action/purpose phrase (e.g. "Toggle heatmap layer", "Minimum trip range in miles").

Icon-only buttons also need `aria-label` (may match `title`).

Do not leave controls with only visible text and no `title`.

Forward `title` through wrappers like `PasswordInput` onto the underlying input. Show/hide toggles inside wrappers need their own `title` too.

`npm run lint:web` enforces this (`locations/control-title`, in `apps/web/eslint-rules/`). A new control component needs adding to its list.
<!-- /sync:cursor-rule -->

### Motion and transitions

<!-- sync:cursor-rule name="ui-motion" order="40" globs="apps/web/**/*.{tsx,jsx,css}" -->
Interactive chrome uses **Motion** (`motion/react`). Do not ship dead controls with only a colour swap.

**Hover, active, release (required on every interactive control)**

- Hover: colour, shadow, and a spring scale (~1.02-1.04) or lift (`y: -1` / `-2`). Spring stiffness ~400, damping ~22.
- Active/pressed: scale ~0.96-0.98 with a snappy spring.
- Release/rest: spring back to 1 with a short overshoot. Never cut from pressed to rest.
- Use shared helpers in [`apps/web/src/lib/motion.ts`](apps/web/src/lib/motion.ts) (`hoverSpring`, `pressSpring`, `MotionButton` patterns).

**Enter and exit**

- Fade + slight `y` or `scale` (0.98 to 1), ~400-500ms, via `AnimatePresence`. No unmount snaps.
- Lists: stagger 30-50ms; `layout` on reorder/filter.
- Tab/nav indicator: `layoutId` shared layout pill.

**Do**

- Animate shell chrome: nav, sheets, cards, dialogs, timeline rows, legends, toasts.
- Keep MapLibre pan/zoom and Recharts ticks native (no spring on the map canvas).

**Do not**

- Ship a new control with no hover/active/release spring.
- Layout-animate `width`/`height` when `transform`/`opacity` will do.
- Ignore `prefers-reduced-motion: reduce`: then opacity-only, ~80ms, no scale bounce.
<!-- /sync:cursor-rule -->

### Dark / light theme

<!-- sync:cursor-rule name="ui-theme" order="50" globs="apps/web/**/*.{tsx,jsx,css,html}" -->
The web app supports dark and light mode via `html[data-theme="dark"|"light"]` and CSS variables in [`apps/web/src/index.css`](apps/web/src/index.css). shadcn tokens (`--background`, `--foreground`, `--primary`, …) are **aliases** of those variables. All UI edits must work in **both** themes.

**Use semantic tokens only**

- Tailwind: `bg-bg`, `bg-surface`, `text-text`, `text-text-muted`, `border-border`, `text-accent`, `bg-accent`, `text-on-accent`, mode colours (`text-walk`, `text-visit`, …), or shadcn `bg-background` / `text-foreground` / `bg-primary`.
- Raw CSS / inline styles: `var(--bg)`, `var(--surface)`, `var(--border)`, `var(--text)`, `var(--text-muted)`, `var(--accent)`, `var(--on-accent)`, `var(--visit)`, etc.
- Primary button label colour is `text-on-accent` / `var(--on-accent)`, not a hardcoded dark hex.

**Do not**

- Hardcode theme colours (`#0d1117`, `#161b22`, `#30363d`, `#f0f6fc`, `#8b949e`, `#58a6ff`, or light equivalents) in components, map marker HTML, or chart styles.
- Assume dark-only UI (e.g. white text on a fixed dark panel).
- Add a second theming system; extend the existing CSS variables and `useTheme()` from [`apps/web/src/lib/theme.tsx`](apps/web/src/lib/theme.tsx).

**When colours must be set in JS** (Recharts ticks, MapLibre marker HTML, canvas):

- Read live values with `getComputedStyle(document.documentElement).getPropertyValue('--…')`, or use `var(--…)` in style strings.
- Recompute when `useTheme().theme` changes.

**Map tiles**

- Default basemap should follow theme. Prefer env-configured commercial tiles; Carto `dark_all` / `light_all` is the fallback as in [`Map.tsx`](apps/web/src/components/explorer/Map.tsx).

**Toggle**

- Theme switching goes through `ThemeToggle` / `useTheme().toggleTheme()`; persist via `locations-theme` localStorage (already handled by the provider + boot script in `index.html`).
<!-- /sync:cursor-rule -->

### Mobile layout

<!-- sync:cursor-rule name="ui-mobile" order="60" globs="apps/web/**/*.{tsx,jsx,css,html}" -->
The web app uses a hybrid shell: desktop left rail at `lg` (1024px)+, bottom nav below `lg`. Keep both themes correct on every breakpoint.

**Breakpoints**

- Phone: below `md` (768px) - map-first with bottom sheet panels (`Sheet` / `MobilePanel`)
- Tablet: `md` to `lg` - map-first with dismissible left overlay drawer
- Desktop: `lg+` - persistent side panel + left icon rail

**Shell**

- Left icon rail: `hidden lg:flex` only.
- Bottom tab bar: `lg:hidden`, with `safe-area-inset` padding (`safe-pb` / env).
- Main content below `lg` must reserve space for the bottom nav (`mobile-nav-pad` or equivalent).
- Prefer `100dvh` / `h-dvh` over `100vh` / `h-screen` for app shells.
- Viewport meta must include `viewport-fit=cover`.

**Map + list views** (Hotspots, Day View)

- Do not use fixed side-by-side panels (`w-80` / `w-96` + map) below `lg` without a mobile path.
- Below `lg`, use a sheet/drawer over a full-bleed map.
- Use [`useBreakpoint`](apps/web/src/hooks/useBreakpoint.ts) when CSS alone cannot choose sheet vs drawer.

**Do not**

- Ship a desktop-only split layout that crushes or hides the map on phones/tablets.
- Ignore safe-area / dynamic viewport on new shell chrome.
<!-- /sync:cursor-rule -->

### Touch targets

<!-- sync:cursor-rule name="ui-touch" order="70" globs="apps/web/**/*.{tsx,jsx}" -->
Interactive controls must be usable with a finger.

**Hit targets**

- Aim for at least **44×44px** (`h-11 w-11` or equivalent padding) for icon buttons, toggles, and primary taps.
- Sort chips, filter toggles, and nav items on mobile need comfortable tap area, not `p-1` / `py-0.5` alone.
- Motion scale must not shrink the hit target below 44px.
- Links inside a sentence are exempt. A link on its own line is a tap target: give it `min-h-11` and `inline-flex items-center`.

**Text size**

- `text-xs` (12px) is the minimum. `npm run lint:web` rejects `text-[11px]` and smaller. Labels drawn on the map itself are exempt.

**No hover-only essential UI**

- Do not gate details, actions, or primary content behind `group-hover` / hover-only tooltips.
- Selected/expanded/tap states must expose the same information on touch devices.
- Prefer click/tap expand (or a visible selected panel) over hover cards for primary details.

Hover styles for polish are fine; hover as the only way to reach content is not.
<!-- /sync:cursor-rule -->

### Map responsiveness

<!-- sync:cursor-rule name="ui-map-responsive" order="80" globs="apps/web/src/components/explorer/Map.tsx,apps/web/src/components/**/*View.tsx" -->
MapLibre maps must stay usable when the container is small or resizes.

**Controls and legend**

- Avoid overlapping control clusters on narrow viewports (e.g. heatmap card vs `LayersControl`).
- Keep legends and overlays compact below `lg` (smaller max-height / max-width).
- Do not assume a persistent desktop sidebar in map copy or layout hints.
- Map chrome (legends, layer toggles, sheets) uses Motion + shadcn. Do not spring-animate tile pan/zoom.

**Size invalidation**

- Call `invalidateSize` (or bump `sizeSignal` on [`Map.tsx`](apps/web/src/components/explorer/Map.tsx)) when panels open/close, sheets resize, or breakpoints change.
- Listen for window resize as a baseline.

**Viewport**

- Initial center and heatmap fit come from the tenant’s data, not a hardcoded London/UK bbox.

**Do not**

- Leave the map at a stale size after a mobile panel animation.
- Cover most of a phone map with an oversized legend or stacked top-right controls.
<!-- /sync:cursor-rule -->

### Security catalog

<!-- sync:cursor-rule name="security-catalog" order="90" globs="apps/api/**/*,packages/db/**/*" -->
When changing API or DB code, review:

- Missing `tenant` (or equivalent) on reads/writes; tenant only from the session (`tenantForUser`)
- Job/source/billing updates scoped by tenant (never `jobId` alone)
- `sql.raw` or interpolated SQL
- Mass assignment / spreading request bodies into updates (especially `role`)
- Upload routes: size limits, type sniff, zip-bomb caps, server-generated keys, demo block, R2 delete after parse
- New routes: session middleware, CORS allowlist, entitlements, edge-friendly rate limits
- Cross-tenant access returns **404**, not 403
- No secrets in the frontend or `VITE_*` vars
- No coordinates, place names, or Takeout payloads in logs, emails, or error trackers
- CSP stays enforcing in production; do not add CDNs that break it

See [docs/security/README.md](docs/security/README.md).
<!-- /sync:cursor-rule -->

### Row Level Security

<!-- sync:cursor-rule name="rls" order="100" globs="packages/db/**/*,apps/api/**/*" -->
Postgres FORCE RLS is mandatory on tenant tables (`visits`, `activities`, `day_stats`, `analytics_cache`, `data_sources`, `import_jobs`, `export_jobs`, `subscriptions`, `user_settings`, `place_labels`, `filter_presets`, `named_trips`, `life_chapters`, `timeline_overrides`, and the journey cost `brim_vehicles`, `brim_tariffs`, `brim_calibrations`, `brim_fill_ups`, `brim_journeys`, `brim_settings`, `brim_saved_places`).

- Worker queries go through `withTenant(db, tenant, fn)` which `BEGIN`s, `set_config('app.tenant', tenant, true)`, runs work, then `COMMIT`.
- `locations_app` has **NOBYPASSRLS**. Never point Wrangler `DATABASE_URL` at a BYPASSRLS role.
- Empty GUC matches nothing (fail closed). WITH CHECK rejects inserts whose `tenant` column differs from the GUC.
- Keep Drizzle `eq(table.tenant, tenant)` **and** RLS. Filters are not optional because RLS exists.
- `route_cache` / `place_cache` are shared non-PII (OSM only). User-edited labels live on `place_labels` (tenant-scoped).
- Journey cost reference tables (`brim_stations`, `brim_station_prices`, `brim_zones`, `brim_tolls`, `brim_vca_vehicles`, `brim_grid_intensity`, `brim_route_cache`, `brim_ingestion_state`) are shared non-PII with `USING (true)` policies. Registration plates are stored only encrypted on `brim_vehicles` and never logged.
- Schema policies via Drizzle `enableRLS()` / `pgPolicy()`. FORCE RLS + GRANTs live in the documented custom migration.
- New tenant tables need policies, GRANTs, and an RLS leak test.
<!-- /sync:cursor-rule -->

### Auth lifecycle

<!-- sync:cursor-rule name="auth-lifecycle" order="110" globs="apps/api/**/*,apps/web/**/*.{tsx,ts}" -->
- Public signup is allowed unless `DISABLE_SIGNUP` is `"true"`.
- Email must be verified before Timeline import.
- Provide forgot/reset password, change password, change email (re-verify), change display name.
- Rotate the session on password or email change.
- Demo login must not embed a password in the client bundle. Use `POST /api/auth/demo`.
- `user.role` is server-only (`input: false`). Demo cannot mutate sources or billing.
- Staff roles (`admin`, `developer`) skip the Stripe import gate and count as entitled on `/api/me`. They still use their own tenant for location reads. Operator APIs (`/api/admin/*`) manage accounts and flags; they do not open another user’s map. Promote with `auth:promote-admin` / `auth:promote-developer`.
- Delete account wipes Neon tenant rows, R2 prefix, sessions, and the Stripe customer.
- Password fields use `PasswordInput`.
<!-- /sync:cursor-rule -->

### Billing

<!-- sync:cursor-rule name="billing" order="120" globs="apps/api/**/*" -->
- Stripe Checkout Sessions and Customer Portal sessions are created on the server. Never trust a client `priceId` or `customerId`.
- Webhooks: verify signature on the raw body, reject skew, store `stripe_events.id` for idempotency, re-fetch the subscription from Stripe before granting access.
- Entitlements (`active` / `trialing`) gate import when `STRIPE_SECRET_KEY` is set. Demo and staff (`admin`, `developer`) skip that gate.
- Failed payment: read-only grace, then disable import. Do not silently delete Timeline on the first failed charge.
- Price ids come from env (`STRIPE_PRICE_MONTHLY`, `STRIPE_PRICE_YEARLY`).
<!-- /sync:cursor-rule -->

### Email and privacy

<!-- sync:cursor-rule name="email-privacy" order="130" alwaysApply="true" -->
- Transactional email only. Never put coordinates, place names, day routes, or Takeout payloads in email.
- Catalog: `verify_email_link`, `verify_email_otp`, `password_reset_link`, `magic_link`, `signin_otp`, `change_email_verify`, `password_changed`, `email_changed`, `import_ready`, `import_failed`, `subscription_active`, `subscription_past_due`, `subscription_canceled`, `account_deleted`, `monthly_recap`.
- No marketing, newsletters, activity digests, or "you visited X" mail.
- Skip send when `RESEND_API_KEY` is unset; do not throw. Demo tenant / `role === "demo"` never send.
- Log `{ kind, ok }` only, never `to`.
- Use the provider HTTP API (Resend). No raw SMTP header concatenation.
- Do not log PII. Error trackers must scrub bodies and query strings.
- `place_cache` / `route_cache` stay non-PII. User labels are tenant-scoped.
<!-- /sync:cursor-rule -->

### Import and uploads

<!-- sync:cursor-rule name="import-uploads" order="140" globs="apps/api/**/*,packages/db/**/*" -->
- Prefer Cloudflare Queue / Workflow consumption over unbounded `waitUntil` for large Takeout files.
- Size and quota per plan. Sniff JSON. Zip is allowed only with entry count, uncompressed size, and no nested zip.
- R2 keys are server-generated `uploads/{userId}/{jobId}.json`. Delete the object after success or failure.
- One active import job per tenant. Demo cannot import.
- Import progress must include counts (records parsed, visits written), not only `pending` / `processing`.
<!-- /sync:cursor-rule -->

### Maps and vendors

<!-- sync:cursor-rule name="maps-vendors" order="150" globs="apps/api/**/*,apps/web/src/components/explorer/Map.tsx" -->
- Tile, routing, and geocode hosts come from env (commercial providers). Public OSRM/Nominatim/OSM tiles are fallbacks for local dev only.
- API keys stay in Worker secrets, never `VITE_*`.
- Initial map viewport and clusters are derived from the tenant’s data, not hardcoded UK points.
- Escape untrusted place names in MapLibre marker / popup HTML.
<!-- /sync:cursor-rule -->

### Performance

<!-- sync:cursor-rule name="performance" order="155" alwaysApply="true" -->
Keep local start, first authed paint, and later tab switches fast. Do not trade Motion, map fidelity, or empty-state UX for a smaller spinner.

**Mindset**

- Think about cost while writing, not after. For each change ask: how many round trips, how much data, how much re-rendering, and what it costs on the largest tenant (tens of thousands of visits).
- Measure before optimising: `Server-Timing` headers (`total`, `auth`, `db`, `build`, `geo`), `EXPLAIN (ANALYZE, BUFFERS)`, a fresh `build:web` for chunk sizes. Do not judge speed in dev mode (StrictMode mounts the map twice).
- Prefer the simple fast version (fewer queries, a `Map` lookup, a memo) over clever caching. Do not add caches that need invalidation unless measurement shows the need.
- Speed never overrides privacy or correctness: API responses stay `no-store`, and query rewrites must return identical results (check against real data before swapping).

**Local `dev:all`**

- Vite HMR on :5173 plus Wrangler on :8787. No `tsc` / `vite build` on that path. Wrangler may serve a stub `apps/web/dist` from `ensure-web-dist.mjs`.
- Production SPA on :8787 is `dev:e2e` (Playwright, OAuth, Stripe returns).
- Vite `strictPort: true` on 5173. Leftover listeners: `dev:kill`.
- Warm `AuthedApp`, `HotspotsView`, and `Map` in `vite.config.ts` `server.warmup.clientFiles`. Keep `optimizeDeps.exclude: ['maplibre-gl']`.

**First authed paint**

- Overlap work. Prefetch the lazy view that is about to render (Hotspots on `/hotspots`) while `/api/overview` runs. Do not start the MapLibre import only after overview returns.
- Keep [`AuthedApp.tsx`](apps/web/src/AuthedApp.tsx) thin: no static `browser-import` / `@locations/db/pure` / GetStarted on the authed shell. Dynamic-import those in the effects or empty-state that need them. `MODE_DETECTOR_VERSION` comes from `@locations/db/rail`.
- Do not un-lazy AuthedApp (that puts the explorer on the landing bundle). Do not lazy-split `Map.tsx` out of `HotspotsView` (that adds another full-pane spinner).
- Closed UI must not contend with heatmap: Command Palette `useDays` / `usePlaceLabels` stay `enabled: open`. Share React Query keys for the same endpoint (`['public-config']` for `/api/config`, not a second `['map-config']`).
- Nested `lazy()` for Admin, Globe, and Year Review so `/places` does not download them.

**API and Worker**

- Count statements, not lines. Queries inside one `withTenant` share a connection and run one after another, so `Promise.all` there does not overlap them. Fold related reads into one statement (scalar subqueries, `GROUPING SETS`) instead of issuing several. `Promise.all` only helps across separate connections or outside the transaction.
- Overview date range is `min` / `max` / `count`, not every `day_stats` row. Source counts are `GROUP BY`, not 1+2N.
- One Neon pool per request (`requestDb`); reuse it for cache reads after the tenant transaction commits instead of opening another. Better Auth is built once per isolate (`createAuth` caches it); do not construct per call.
- Select only the columns you need. `activities.path` (GPS) is most of the table's bytes; leave it out of wide or range reads unless the route draws it.
- `withTenant` is for tenant rows only. Geocode, Nominatim, and OSRM run after commit (heatmap settlements, Day View routing). Batch `place_cache` reads.
- Do not open a Neon WebSocket pool for ops-flag / `/api/config` reads. HTTP drizzle (`createHttpDb`) for those tiny lookups; close any probe pool. `requestDb` still ends its pool after the response.
- Do not cap heatmap cells or change clustering to “go faster”. Payload shape and map density stay as they are.

**External calls (OSRM, Nominatim)**

- Independent per-item work (journeys, connectors, place names) runs with bounded concurrency via `mapLimit` (Day View uses 4), not a sequential loop and not an unbounded `Promise.all`.
- Live-call budgets and the Nominatim 1 req/s spacing must hold under concurrency: reserve the budget and the slot synchronously before awaiting (`awaitNominatimSlot`), never check-then-await-then-decrement.
- Cache first, live second, and keep live calls capped per request so a cold day degrades to straight lines or "Unknown" instead of timing out.

**React and the map**

- Keep props and derived arrays referentially stable (`useMemo` / `useCallback`, module-level empty defaults). A fresh array per render re-runs every effect downstream of it.
- Index once, look up many: build a `Map` / `Set` before loops; no `.find` / `.includes` inside `filter`, `sort` comparators, or per-item loops. No spread into `Math.max(...big)`; use a loop or `reduce`.
- Map overlays sync per group (`useOverlayGroup` in `Map.tsx`): a change re-runs only the group it feeds. Sliders and toggles update paint/layout properties; they do not rebuild sources. HTML markers are for a few pins; gate the rest by zoom and rebuild only when a zoom threshold is crossed.
- Do work at the rate the screen can show it: coalesce streamed progress to one `setState` per animation frame.
- Latest-value refs update in a layout effect (`useLatest`), not during render.

**Bundle**

- Route-level `lazy()` for anything that is not the first screen (marketing, legal, admin, heavy views). Landing and the auth pages stay eager for signed-out visitors.
- Do not force a library into a named `manualChunks` group unless it is only used by lazy code: Rolldown pulls the group's dependencies in with it (that is how `recharts` ended up preloaded on every page). Check `dist/index.html` modulepreloads after bundle changes.
- Bundle size and modulepreload checks are enforced by `npm run check:bundle` (`scripts/check-bundle.mjs`) against `scripts/bundle-budget.mjs`. To raise a budget on purpose after verifying a legitimate change with `npm run build:web && npm run check:bundle`, update `scripts/bundle-budget.mjs` (both the limit and the baseline comment) and explain the reason in your PR.

**Do not**

- Production-build the SPA inside `dev:all`.
- Fetch a full history table for a closed search box.
- Hold an RLS transaction across live Nominatim.
- Add heavy static imports to `apps/api/src/index.ts` when a request-time `import()` will do (Stripe is already lazy).
- Strip Motion springs or restyle spinners as a performance shortcut.
- Add a query, fetch, or full-list scan inside a per-item loop when one batched call or a lookup map will do.
- Relax `Cache-Control: no-store` on API responses for speed (location data must not land in the browser disk cache).
<!-- /sync:cursor-rule -->

### Testing

<!-- sync:cursor-rule name="testing" order="160" alwaysApply="true" -->
All tests live under [`tests/`](tests/README.md). Do not colocate `*.test.ts` / `*.test.tsx` / `*.spec.ts` next to source.

Placement (directory is the classifier):

1. Playwright against a running app -> `tests/e2e/*.spec.ts`
2. Live Postgres FORCE RLS -> `tests/rls/{isolation,with-check,empty-guc}/`
3. `app.request()` or webhook HTTP (mocked Stripe/R2/auth) -> `tests/integration/{layer}/{domain}/`
4. Pure helpers / mocked Drizzle, no HTTP app -> `tests/unit/{api,db,web,scripts}/{domain}/` (`*.test.ts`)
5. React components (jsdom + Testing Library) -> `tests/unit/web/{domain}/*.test.tsx` (`npm run test:dom`)

Invent a new leaf under the matching kind/layer. Never next to source. Shared harness: `tests/helpers/` (no test files). Synthetic Timeline JSON: `tests/fixtures/timeline/` (never real Takeout; never name a file `Records.json`).

- `npm run test:placement` fails if a test file is outside this tree or in the wrong kind folder. Run it before adding tests.
- `npm run test:unit` is the default for helpers (no network, no DB).
- `npm run test:dom` runs the Vitest `web-dom` project (`tests/unit/web/**/*.test.tsx` with `renderWithProviders`).
- `test:integration` covers `app.request()` routes (401, owner 200, cross-tenant 404, demo 403).
- `test:admin` is the dense `/api/admin` matrix (401, user/demo 404, developer GET vs mutate, last-admin, wipe email, PII scanner).
- `test:rls` writes rows, so it runs only on the throwaway database in `CI_DB_OWNER_URL` (`scripts/ci-db`), never `DATABASE_URL` or `.env`. Skip locally if unset; CI must run it.
- `test:security` runs placement, policy scanners, the API threat matrix, RLS, and `deps:audit`. Not a live pentest. New `/api/*` routes need a catalog row.
- Every new API route needs positive + unauthenticated + cross-tenant + demo-denied tests under `tests/integration/api/{domain}/`.
- Schema changes that add tenant tables need an RLS leak test under `tests/rls/isolation/`.
- Stripe webhook tests cover invalid signature, replay, and entitlement grant/revoke (`tests/integration/api/billing/`).
- `vi.mock` must use Vitest aliases (`@locations/api/auth`), not `./auth` relative to the test file.
<!-- /sync:cursor-rule -->

### Documentation

<!-- sync:cursor-rule name="docs" order="170" alwaysApply="true" -->
User-facing and engineering docs live under [`docs/`](docs/README.md). AGENTS.md is agent-only.

- Product copy: `docs/product/`
- Architecture: `docs/architecture/`
- Security: `docs/security/`
- Legal source: `docs/legal/` (Privacy, Terms, Cookies). Public routes must not drift from these files.
- Do not leave setup docs pointing at UI that no longer exists.
<!-- /sync:cursor-rule -->

### Legal copy

<!-- sync:cursor-rule name="legal-copy" order="180" globs="apps/web/**/*" -->
Signup, login, and the marketing footer must link to Privacy, Terms, and Cookies. Do not ship a signup form without those routes.
<!-- /sync:cursor-rule -->

### UI interaction

<!-- sync:cursor-rule name="ui-interaction" order="190" globs="apps/web/**/*.{tsx,jsx,css}" -->
Every interactive element must have hover, active (press), and release/rest Motion springs. See the Motion rule (order 40) and [`apps/web/src/lib/motion.ts`](apps/web/src/lib/motion.ts).

Disabled controls do not bounce. Focus rings stay visible in addition to hover. Keyboard users get the same spring, not hover-only.
<!-- /sync:cursor-rule -->

## npm scripts (`<domain>:<action>`)

Public scripts live on the **root** `package.json`. Name every new script `domain:action` (e.g. `db:migrate:dev`, `test:unit`, `rules:sync`).

| Script | Purpose |
|--------|---------|
| `dev:local` | The whole app on a throwaway Docker database with demo data; never reads `.env` or `.dev.vars`. `-- --stop` deletes it |
| `dev:all` | Vite :5173 + Wrangler :8787 concurrently (no production SPA build) |
| `dev:web` / `dev:api` | Single workspace dev server |
| `dev:e2e` | Production SPA build, then Wrangler on :8787 (Playwright, OAuth, Stripe) |
| `dev:kill` / `kill:servers` | Free Vite :5173-5179, Wrangler :8787, and inspector :9229 (process trees) |
| `build:all` / `build:web` | Production builds (`tsc -b` then Vite) |
| `deploy:staging` / `deploy:prod` / `deploy:both` / `deploy:preview` | Build + Wrangler `--env staging` / `--env production` / both / staging version upload (secrets from local env files) |
| `release` / `release:patch` / `release:minor` / `release:major` / `release:set` | Tag a semver release, bump workspace package versions, promote `docs/changelog.md` |
| `db:*` | generate, migrate:dev/staging/prod/all, import, import-demo, warm-routes |
| `brim:*` | Journey cost data: `check`, `load-zones`, `verify-zones`, `write-zones`, `sync-vca`, `sync-fuel`, `sync-carbon` (`-- --env staging|production`) |
| `env:merge` / `env:sync` | Fill missing keys from per-env examples / copy secrets `.env*` → `.dev.vars*` |
| `db:restore-tenant` | Copy one account back from a Neon branch; counts only until `--apply` ([runbook](docs/engineering/runbooks/restore-tenant.md)) |
| `secrets:generate` / `secrets:rotate` | Fill or rotate `BETTER_AUTH_SECRET` in every `.env*` + `.dev.vars*` pair (or `--env`), then `cf:sync` for staging/prod |
| `cf:sync` / `cf:sync:staging` / `cf:sync:prod` / `cf:sync:dry` | `wrangler secret bulk` from `.env*.example` keys (minus wrangler.toml vars); prunes unmanaged remote secrets |
| `auth:create-user` / `auth:create-demo` | Invite / seed users |
| `auth:promote-admin` / `auth:promote-developer` | Set `user.role` to staff |
| `setup:project` | Interactive first-time setup |
| `typecheck:all` / `lint:web` | Quality gates |
| `rules:sync` / `rules:check` | Regenerate or verify tool-specific rule files from `AGENTS.md` |
| `test:placement` / `test:unit` / `test:dom` / `test:integration` / `test:admin` / `test:rls` / `test:security` / `test:watch` / `test:e2e` / `test:all` / `test:coverage` / `test:report` | Placement lint, Vitest (including jsdom component tests and operator admin matrix), security catalog, Playwright, coverage floor, markdown report |
| `check:file-size` | Fail if a tracked file is over 1 MB and not on the allow-list in `scripts/check-file-size.mjs` |
| `check:bundle` | Print web chunk gzip sizes and fail if entry, `maplibre`, or modulepreloads exceed `scripts/bundle-budget.mjs` |
| `loc` / `loc:report` | Lines-of-code summary / write `reports/loc.md` |
| `deps:audit` | `npm audit` (high/critical) |

Edit **this file**, then run `npm run rules:sync`. Do not hand-edit generated tool rule files.

## Security

Full catalog: [docs/security/README.md](docs/security/README.md).

Non-negotiables:

- Scope every data query by session `tenant` (`tenantForUser`) **and** RLS GUC.
- No `sql.raw()` / string-built SQL with user input.
- Never reflect arbitrary CORS origins; use the allowlist helper.
- No secrets in the frontend or `VITE_*` vars.
- Cross-tenant access → **404**; demo role cannot import/mutate sources.
- Verified email before import. `DISABLE_SIGNUP` is the waitlist kill switch.

## Testing

- **Home:** [`tests/`](tests/README.md) is the only legal location. `npm run test:placement` enforces it.
- **Unit:** `npm run test:unit` (`tests/unit/**/*.test.ts`; no external services).
- **DOM / components:** `npm run test:dom` (`tests/unit/web/**/*.test.tsx`; jsdom + Testing Library via `renderWithProviders`).
- **Integration:** `npm run test:integration` (`tests/integration/**/*.test.ts`; `app.request()`, mocked Stripe/R2).
- **Admin:** `npm run test:admin` (Vitest project `admin`; operator route matrix).
- **RLS:** `npm run test:rls` (`tests/rls/**/*.test.ts`; real Postgres). Isolation is app-level **and** FORCE RLS.
- **Security catalog:** `npm run test:security` (scanners, route matrix, RLS, `deps:audit`). Not a live pentest.
- **E2E:** Playwright (`npm run test:e2e`) against `PLAYWRIGHT_BASE_URL` (default `http://127.0.0.1:8787`); files in `tests/e2e/`.
- Prioritize auth/tenant boundaries, billing webhooks, imports, and data-mutating routes.
- CI runs placement, unit, dom, integration, `test:admin`, `test:security`, RLS, e2e, and `deps:audit`.

## Things not to do

- Do not use the em dash (`—`) anywhere - see **No em dashes** above.
- Do not use pnpm, yarn, or bun - npm is the standard; do not delete or replace `package-lock.json` with another lockfile.
- Do not hand-write Drizzle/SQL migrations except the documented FORCE RLS / GRANT file.
- Do not hand-edit `CLAUDE.md`, `.windsurfrules`, `CONVENTIONS.md`, `.github/copilot-instructions.md`, or generated `.cursor/rules/*.mdc` - change `AGENTS.md` and run `rules:sync`.
- Do not drop or weaken `tenant` filters or RLS policies.
- Do not commit Takeout JSON, `.env*`, `.dev.vars*`, or database credentials.
- Do not skip email verification before import; do not embed demo passwords in the client.
- Do not restructure the monorepo or rename business domains unless explicitly asked.
- Do not reflect request `Origin` into CORS allow headers; do not skip session checks on new `/api/*` routes.
- Do not reintroduce desktop-only side-by-side map layouts without a `<lg` mobile path (sheet/drawer).
- Do not gate essential UI on hover only; touch must reach the same content.
- Do not ship interactive chrome without hover/active/release Motion springs.
- Do not colocate `*.test.ts` / `*.spec.ts` next to source; do not put Playwright under `tests/unit/` or Vitest under `tests/e2e/`. See [`tests/README.md`](tests/README.md).
- Do not put user-edited place names in global `place_cache`.
- Do not production-build the SPA in `dev:all`; do not serialize a lazy map chunk behind `/api/overview`; do not hold `withTenant` across Nominatim or OSRM; do not fetch closed-UI data (command palette) on authed mount. See **Performance** above.

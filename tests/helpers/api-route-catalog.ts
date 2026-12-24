import { ADMIN_ROUTE_CATALOG } from "./admin-route-catalog";
import { BRIM_ROUTE_CATALOG } from "./brim-route-catalog";

/** "device": a phone tracking app with a sync token (no session). */
export type RouteAuth = "public" | "session" | "webhook" | "authHandler" | "device";
export type DemoPolicy = "allow" | "denyWrite";
export type IdScope = "none" | "tenantRow" | "job";

export type ApiRoute = {
  method: "GET" | "POST" | "PATCH" | "DELETE" | "ALL";
  path: string;
  samplePath: string;
  auth: RouteAuth;
  demo: DemoPolicy;
  idScope: IdScope;
  rateLimited: boolean;
  staffOnly?: boolean;
};

const ANALYTICS_LOOP_KEYS = [
  "away-nights",
  "commute",
  "firsts",
  "data-health",
  "moving",
  "anomaly",
  "streaks",
  "place-deltas",
  "lapsed-places",
  "hour-of-week",
  "personality",
  "activity-guesses",
  "badges",
] as const;

function analytics(path: string): ApiRoute {
  return {
    method: "GET",
    path,
    samplePath: path,
    auth: "session",
    demo: "allow",
    idScope: "none",
    rateLimited: false,
  };
}

/** Canonical /api/* routes. Drift vs apps/api/src/index.ts fails test:security. */
export const API_ROUTE_CATALOG: ApiRoute[] = [
  { method: "POST", path: "/api/auth/demo", samplePath: "/api/auth/demo", auth: "authHandler", demo: "allow", idScope: "none", rateLimited: true },
  { method: "ALL", path: "/api/auth/*", samplePath: "/api/auth/sign-in/email", auth: "authHandler", demo: "allow", idScope: "none", rateLimited: true },
  { method: "GET", path: "/api/config", samplePath: "/api/config", auth: "public", demo: "allow", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/client-errors", samplePath: "/api/client-errors", auth: "public", demo: "allow", idScope: "none", rateLimited: true },
  { method: "POST", path: "/api/csp-report", samplePath: "/api/csp-report", auth: "public", demo: "allow", idScope: "none", rateLimited: true },
  { method: "GET", path: "/api/me", samplePath: "/api/me", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/overview", samplePath: "/api/overview", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/days", samplePath: "/api/days", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/day/:date", samplePath: "/api/day/2024-01-01", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "DELETE", path: "/api/days", samplePath: "/api/days?from=2024-01-01&to=2024-01-02", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/heatmap", samplePath: "/api/heatmap", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  analytics("/api/analytics/monthly"),
  analytics("/api/analytics/yearly"),
  analytics("/api/analytics/day-trips"),
  analytics("/api/analytics/corridors"),
  analytics("/api/analytics/facts"),
  analytics("/api/analytics/multi-day"),
  analytics("/api/analytics/home-work"),
  analytics("/api/analytics/areas"),
  analytics("/api/analytics/year-in-review"),
  analytics("/api/analytics/flights"),
  analytics("/api/analytics/train-hops"),
  analytics("/api/analytics/low-movement"),
  { method: "GET", path: "/api/route-progress", samplePath: "/api/route-progress", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/routes/rewarm", samplePath: "/api/routes/rewarm", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: true },
  { method: "GET", path: "/api/place/:placeId", samplePath: "/api/place/probe?lat=51.5&lon=-0.1", auth: "session", demo: "allow", idScope: "none", rateLimited: true },
  { method: "GET", path: "/api/sources", samplePath: "/api/sources", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "PATCH", path: "/api/sources/:id", samplePath: "/api/sources/other-tenant-id", auth: "session", demo: "denyWrite", idScope: "tenantRow", rateLimited: false },
  { method: "DELETE", path: "/api/sources/:id", samplePath: "/api/sources/other-tenant-id", auth: "session", demo: "denyWrite", idScope: "tenantRow", rateLimited: false },
  { method: "GET", path: "/api/import/status", samplePath: "/api/import/status", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/search", samplePath: "/api/search?q=park", auth: "session", demo: "allow", idScope: "none", rateLimited: true },
  { method: "GET", path: "/api/clusters", samplePath: "/api/clusters", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/clusters/:key/visits", samplePath: "/api/clusters/other-tenant-id/visits", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/clusters/:key", samplePath: "/api/clusters/other-tenant-id", auth: "session", demo: "allow", idScope: "tenantRow", rateLimited: false },
  { method: "GET", path: "/api/corridors/:a/:b", samplePath: "/api/corridors/a/b", auth: "session", demo: "allow", idScope: "tenantRow", rateLimited: false },
  { method: "GET", path: "/api/routes", samplePath: "/api/routes?from=2024-01-01&to=2024-01-31", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/hotspots/days", samplePath: "/api/hotspots/days?lat=51.5&lon=-0.1", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/export/:format", samplePath: "/api/export/csv", auth: "session", demo: "allow", idScope: "none", rateLimited: true },
  { method: "GET", path: "/api/areas/points", samplePath: "/api/areas/points", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/areas/days", samplePath: "/api/areas/days", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/trips/summary", samplePath: "/api/trips/summary?from=2024-01-01&to=2024-12-31", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/insights/range", samplePath: "/api/insights/range?from=2024-01-01&to=2024-12-31", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/import/existing", samplePath: "/api/import/existing?sourceId=other-tenant-id", auth: "session", demo: "denyWrite", idScope: "tenantRow", rateLimited: false },
  { method: "POST", path: "/api/import/start", samplePath: "/api/import/start", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: true },
  { method: "POST", path: "/api/import/:jobId/rows", samplePath: "/api/import/other-tenant-id/rows", auth: "session", demo: "denyWrite", idScope: "job", rateLimited: false },
  { method: "POST", path: "/api/import/:jobId/finish", samplePath: "/api/import/other-tenant-id/finish", auth: "session", demo: "denyWrite", idScope: "job", rateLimited: false },
  { method: "POST", path: "/api/import/:jobId/cancel", samplePath: "/api/import/other-tenant-id/cancel", auth: "session", demo: "denyWrite", idScope: "job", rateLimited: false },
  { method: "GET", path: "/api/aggregates/status", samplePath: "/api/aggregates/status", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/aggregates/input", samplePath: "/api/aggregates/input?table=visits", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/aggregates", samplePath: "/api/aggregates", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/journeys/detect-input", samplePath: "/api/journeys/detect-input", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/journeys/modes", samplePath: "/api/journeys/modes", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/on-this-day", samplePath: "/api/on-this-day?date=2024-06-01", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "PATCH", path: "/api/overrides", samplePath: "/api/overrides", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/timeline/hide", samplePath: "/api/timeline/hide", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/timeline/restore", samplePath: "/api/timeline/restore", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/timeline/hidden", samplePath: "/api/timeline/hidden?date=2024-06-01", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/live/ingest", samplePath: "/api/live/ingest", auth: "device", demo: "allow", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/live/token", samplePath: "/api/live/token", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: true },
  { method: "DELETE", path: "/api/live/token", samplePath: "/api/live/token", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/live/status", samplePath: "/api/live/status", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/live/sync-state", samplePath: "/api/live/sync-state", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/live/points", samplePath: "/api/live/points?from=0&to=1", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/live/commit", samplePath: "/api/live/commit", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: true },
  { method: "GET", path: "/api/mileage", samplePath: "/api/mileage?taxYear=2024", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/mileage/mark", samplePath: "/api/mileage/mark", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/visits/edit", samplePath: "/api/visits/edit", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/visits/manual", samplePath: "/api/visits/manual", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/visits/split", samplePath: "/api/visits/split", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/visits/merge", samplePath: "/api/visits/merge", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "DELETE", path: "/api/places/:key/data", samplePath: "/api/places/g%3Aother/data", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/trip-range/:start/:end", samplePath: "/api/trip-range/2024-01-01/2024-01-02", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/trips", samplePath: "/api/trips", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/trips", samplePath: "/api/trips", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "PATCH", path: "/api/trips/:id", samplePath: "/api/trips/other-tenant-id", auth: "session", demo: "denyWrite", idScope: "tenantRow", rateLimited: false },
  { method: "DELETE", path: "/api/trips/:id", samplePath: "/api/trips/other-tenant-id", auth: "session", demo: "denyWrite", idScope: "tenantRow", rateLimited: false },
  { method: "GET", path: "/api/chapters", samplePath: "/api/chapters", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/chapters", samplePath: "/api/chapters", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "PATCH", path: "/api/chapters/:id", samplePath: "/api/chapters/other-tenant-id", auth: "session", demo: "denyWrite", idScope: "tenantRow", rateLimited: false },
  { method: "DELETE", path: "/api/chapters/:id", samplePath: "/api/chapters/other-tenant-id", auth: "session", demo: "denyWrite", idScope: "tenantRow", rateLimited: false },
  { method: "GET", path: "/api/import/jobs", samplePath: "/api/import/jobs", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  ...ADMIN_ROUTE_CATALOG,
  ...BRIM_ROUTE_CATALOG,
  ...ANALYTICS_LOOP_KEYS.map((key) => analytics(`/api/analytics/${key}`)),
  { method: "PATCH", path: "/api/account/settings", samplePath: "/api/account/settings", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/account/export", samplePath: "/api/account/export", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/account/export-pack", samplePath: "/api/account/export-pack", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: true },
  { method: "GET", path: "/api/account/export-pack/:jobId/file", samplePath: "/api/account/export-pack/other-tenant-id/file", auth: "session", demo: "allow", idScope: "job", rateLimited: false },
  { method: "GET", path: "/api/account/export-pack/:jobId", samplePath: "/api/account/export-pack/other-tenant-id", auth: "session", demo: "allow", idScope: "job", rateLimited: false },
  { method: "GET", path: "/api/places/labels", samplePath: "/api/places/labels", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/filter-presets", samplePath: "/api/filter-presets", auth: "session", demo: "allow", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/filter-presets", samplePath: "/api/filter-presets", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "DELETE", path: "/api/filter-presets/:id", samplePath: "/api/filter-presets/other-tenant-id", auth: "session", demo: "denyWrite", idScope: "tenantRow", rateLimited: false },
  { method: "POST", path: "/api/account/delete", samplePath: "/api/account/delete", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: true },
  { method: "PATCH", path: "/api/places/labels", samplePath: "/api/places/labels", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/places/merge", samplePath: "/api/places/merge", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/places/split", samplePath: "/api/places/split", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: false },
  { method: "POST", path: "/api/billing/checkout", samplePath: "/api/billing/checkout", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: true },
  { method: "POST", path: "/api/billing/portal", samplePath: "/api/billing/portal", auth: "session", demo: "denyWrite", idScope: "none", rateLimited: true },
  { method: "POST", path: "/api/billing/webhook", samplePath: "/api/billing/webhook", auth: "webhook", demo: "allow", idScope: "none", rateLimited: false },
  { method: "GET", path: "/api/health", samplePath: "/api/health", auth: "public", demo: "allow", idScope: "none", rateLimited: false },
];

export const PUBLIC_API_PREFIXES = ["/api/health", "/api/config", "/api/auth/", "/api/billing/webhook", "/api/live/ingest", "/api/client-errors", "/api/csp-report"] as const;

export function parseHonoApiRoutes(source: string): { method: string; path: string }[] {
  const found: { method: string; path: string }[] = [];
  const literal = /app\.(get|post|patch|delete|all)\(\s*(['"`])(\/api\/[^'"`]+)\2/g;
  for (const match of source.matchAll(literal)) {
    if (match[3].includes("${")) continue;
    found.push({ method: match[1].toUpperCase(), path: match[3] });
  }
  const loopKeys: string[] = [];
  const loop = source.match(/for \(const key of \[([\s\S]*?)\] as const\)/);
  if (loop) {
    for (const key of loop[1].matchAll(/"([^"]+)"/g)) {
      loopKeys.push(key[1]);
    }
  }
  for (const key of loopKeys) {
    found.push({ method: "GET", path: `/api/analytics/${key}` });
  }
  return found;
}

export function catalogRouteKeys(routes: ApiRoute[] = API_ROUTE_CATALOG): Set<string> {
  return new Set(routes.map((r) => `${r.method} ${r.path}`));
}

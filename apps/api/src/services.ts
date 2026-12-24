import type { SQLWrapper } from "drizzle-orm";
import { cleanGoogleName } from "./place-name";
import { overrideKey } from "./timeline-edits";
import {
  createDb,
  createHttpDb,
  activities,
  analyticsCache,
  dataSources,
  dayStats,
  importJobs,
  exportJobs,
  visits,
  routeCache,
  placeCache,
  placeLabels,
  placeMerges,
  filterPresets,
  timelineOverrides,
  hiddenItems,
  TRANSPORT_MODE_MAP,
  type TimelineOverrideRow,
  namedTrips,
  lifeChapters,
  userSettings,
  subscriptions,
  brimSettings,
  brimVehicles,
  brimTariffs,
  brimCalibrations,
  brimFillUps,
  brimJourneys,
  brimSavedPlaces,
  user,
  session,
  account,
  verification,
  makeRouteCacheKey,
  makeCoordPlaceKey,
  cleanTrace,
  makeRailArc,
  makeTraceCacheKey,
  snapGeometry,
  journeyTrace,
  thinTrace,
  polylineLengthM,
  sampleAlongTrace,
  traceDeviation,
  journeyAccuracy,
  haversineM,
  canonicalPlaceKey,
  METERS_TO_MILES,
  titleFromGeocode,
  titleFromPlaceCache,
  titleWithType,
  type PlaceTitleKind,
  and,
  eq,
  sql,
  desc,
  or,
  ilike,
  inArray,
  gte,
  gt,
  lte,
  lt,
  type RouteStep,
  type PathPoint,
  type ActivityRow,
  type VisitRow,
  type TenantId,
  type PlaceColorToken,
  type ImportJobStatus,
  type ExportJobStatus,
  type DistanceUnit,
  type MapBookmark,
  landmarkForPlaceId,
  withTenant,
} from "@locations/db";
import {
  datesFromParsed,
  deleteDateRange,
  deleteSourceData,
  detectTimelineFormat,
  ensureDataSource,
  importDayDiff,
  importSourceData,
  markAggregatesStale,
  parseTimelineJson,
  timezoneSkewWarning,
} from "@locations/db/timeline-import";
import { osrmRoot } from "./osrm-base";
import {
  classifyFetchError,
  geocodeBreaker,
  recordHttpOutcome,
  resetProviderBreakers,
  routingBreaker,
} from "./circuit-breaker";
import { IMPORT_IDLE_MS, discardImportJobRows } from "./import-session";
import type { Env } from "./env";
import {
  attachPlaceLabels,
  placeMergeMap,
  listChapters as listChaptersCatalog,
  listImportJobs as listImportJobsCatalog,
  listNamedTrips as listNamedTripsCatalog,
} from "./catalog";
import { sanitizeJobError } from "./admin-guards";
import { decodeVrmKey, decryptVrm } from "./brim/vrm-crypto";

const OSRM_BASE_DEFAULT = "https://router.project-osrm.org/route/v1";
/**
 * Workers send no User-Agent by default, and the public OSRM server answers 403 without
 * one (Nominatim's policy asks for one too, see NOMINATIM_UA).
 */
const OSRM_HEADERS = { "User-Agent": "LocationExplorer/1.0 (portfolio; contact via aden.website)" };
/** OSRM and Nominatim calls give up after this, so one slow upstream cannot hang a request. */
const EXTERNAL_FETCH_TIMEOUT_MS = 6000;
const NOMINATIM_DEFAULT = "https://nominatim.openstreetmap.org/reverse";

let OSRM_BASE = OSRM_BASE_DEFAULT;
let NOMINATIM = NOMINATIM_DEFAULT;

export function configureGeoEndpoints(env: { OSRM_BASE?: string; GEOCODE_BASE?: string }) {
  const root = osrmRoot(env.OSRM_BASE);
  const osrm = root ? `${root}/route/v1` : OSRM_BASE_DEFAULT;
  const nominatim = env.GEOCODE_BASE || NOMINATIM_DEFAULT;
  // This runs on every signed-in request, so only a changed endpoint may clear the
  // breakers: clearing them each time would stop them ever opening.
  if (osrm !== OSRM_BASE || nominatim !== NOMINATIM) resetProviderBreakers();
  OSRM_BASE = osrm;
  NOMINATIM = nominatim;
}

const MODE_TO_PROFILE: Record<string, string> = {
  walking: "foot",
  cycling: "bike",
  car: "driving",
  bus: "driving",
  train: "driving",
  subway: "driving",
  unknown: "driving",
};
const SKIP = new Set(["flying", "train", "subway"]);

const MANEUVER_MAP = new Map<string, string>([
  ["turn|left", "Turn left"],
  ["turn|right", "Turn right"],
  ["turn|sharp left", "Sharp left"],
  ["turn|sharp right", "Sharp right"],
  ["turn|slight left", "Slight left"],
  ["turn|slight right", "Slight right"],
  ["turn|straight", "Continue straight"],
  ["new name|straight", "Continue"],
  ["depart|", "Depart"],
  ["arrive|", "Arrive"],
  ["continue|straight", "Continue straight"],
  ["roundabout|", "Roundabout"],
  ["exit roundabout|", "Exit roundabout"],
]);

function getDirection(maneuver: { type?: string; modifier?: string }): string {
  const type = maneuver.type ?? "";
  const modifier = maneuver.modifier;
  const exact = MANEUVER_MAP.get(`${type}|${modifier ?? ""}`);
  if (exact) return exact;
  const bare = MANEUVER_MAP.get(`${type}|`);
  if (bare) return modifier ? `${bare} (${modifier})` : bare;
  if (modifier) return modifier.replace("slight ", "bear ").replace(/\b\w/g, (c) => c.toUpperCase());
  return type.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function parseSteps(legs: Array<{ steps?: unknown[] }>): RouteStep[] {
  const steps: RouteStep[] = [];
  for (const leg of legs) {
    for (const step of (leg.steps ?? []) as Array<Record<string, unknown>>) {
      let name = (step.name as string) || "";
      const ref = (step.ref as string) || "";
      if (!name && ref) name = ref;
      if (!name) name = ((step.maneuver as { type?: string })?.type) || "road";
      if (ref && ref !== name) name = `${name} (${ref})`;
      const distance_m = Number(step.distance ?? 0);
      const duration_s = Number(step.duration ?? 0);
      const coords = ((step.geometry as { coordinates?: number[][] })?.coordinates) ?? [];
      const geometry = coords.map((c) => [c[1], c[0]] as [number, number]);
      const direction = getDirection((step.maneuver as { type?: string; modifier?: string }) ?? {});
      if (distance_m < 1 && !geometry.length) continue;
      steps.push({
        name,
        distance_meters: Math.round(distance_m * 10) / 10,
        duration_seconds: Math.round(duration_s * 10) / 10,
        direction,
        geometry,
      });
    }
  }
  return steps;
}

export function getDb(env: Env) {
  return createDb(env.DATABASE_URL);
}

/**
 * Connection for the shared route/place caches, used outside any tenant transaction
 * (they have no RLS). A pooled WebSocket, not the HTTP driver: on Workers every HTTP
 * query is a subrequest, and a busy day makes far more lookups than the cap allows.
 * Callers close it with `closeDb`.
 */
export function getCacheDb(env: Env) {
  return createDb(env.DATABASE_URL);
}

/** End a pool-backed connection; safe on test doubles without one. */
export async function closeDb(db: unknown) {
  await (db as { $client?: { end?: () => Promise<void> } }).$client?.end?.().catch(() => undefined);
}

/** Worker liveness helper. Never logs the connection string or query errors. */
export async function pingDatabase(env: Env): Promise<boolean> {
  if (!env.DATABASE_URL) return false;
  try {
    const db = createHttpDb(env.DATABASE_URL);
    await db.execute(sql`select 1`);
    return true;
  } catch {
    return false;
  }
}

export async function fetchRoute(
  db: ReturnType<typeof createDb>,
  startLat: number,
  startLon: number,
  endLat: number,
  endLon: number,
  mode: string,
  budget?: LiveLookupBudget,
): Promise<{ geometry: [number, number][]; steps: RouteStep[] }> {
  const fallback = {
    geometry: [[startLat, startLon], [endLat, endLon]] as [number, number][],
    steps: [] as RouteStep[],
  };
  if (SKIP.has(mode)) return fallback;

  const profile = MODE_TO_PROFILE[mode] ?? "driving";
  const key = makeRouteCacheKey(startLat, startLon, endLat, endLon, profile);
  const cached = await db.select().from(routeCache).where(eq(routeCache.key, key)).limit(1);
  if (cached[0]) return { geometry: cached[0].geometry, steps: cached[0].steps };
  // Out of live calls for this request: draw it straight now, route it on a later view.
  if (budget && budget.live < 1) return fallback;
  // Provider down recently: skip the timeout too, same straight line.
  // Acquire and budget reservation happen in the same tick (no await between).
  if (!routingBreaker.tryAcquire()) return fallback;
  if (budget) budget.live -= 1;

  const url =
    `${OSRM_BASE}/${profile}/${startLon},${startLat};${endLon},${endLat}` +
    `?overview=full&geometries=geojson&steps=true&annotations=duration,distance`;

  try {
    const resp = await fetch(url, { signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS), headers: OSRM_HEADERS });
    recordHttpOutcome(routingBreaker, resp.status);
    if (!resp.ok) return fallback;
    const data = (await resp.json()) as {
      code?: string;
      routes?: Array<{ geometry: { coordinates: number[][] }; legs: Array<{ steps?: unknown[] }> }>;
    };
    if (data.code !== "Ok" || !data.routes?.length) return fallback;
    const route = data.routes[0];
    const geometry = route.geometry.coordinates.map((c) => [c[1], c[0]] as [number, number]);
    const steps = parseSteps(route.legs ?? []);
    await db
      .insert(routeCache)
      .values({ key, geometry, steps })
      .onConflictDoUpdate({ target: routeCache.key, set: { geometry, steps } });
    return { geometry, steps };
  } catch (error) {
    routingBreaker.recordFailure(classifyFetchError(error));
    return fallback;
  }
}

/** Via points on a predicted road line, including the two anchors. */
const PREDICT_VIA_POINTS = 6;

/**
 * One road route through several points. Unlike Best, a line that strays from the
 * GPS is kept: Predicted is the guess, and the gap text says how far off it is.
 * Spends one live call. A failure, or an empty budget, is a straight line.
 */
async function fetchRouteThrough(
  db: ReturnType<typeof createDb>,
  points: [number, number][],
  mode: string,
  budget?: LiveLookupBudget,
): Promise<[number, number][]> {
  const start = points[0];
  const end = points[points.length - 1] ?? start;
  const fallback: [number, number][] = start && end ? [start, end] : [];
  if (!start || !end || points.length < 2 || SKIP.has(mode)) return fallback.length ? fallback : [start ?? [0, 0], end ?? [0, 0]];
  const profile = MODE_TO_PROFILE[mode] ?? "driving";
  const key = `predict:${profile}:${points.map((p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`).join(";")}`;
  const cached = await db.select().from(routeCache).where(eq(routeCache.key, key)).limit(1);
  if (cached[0]) return cached[0].geometry.length >= 2 ? cached[0].geometry : fallback;
  if (budget && budget.live < 1) return fallback;
  if (!routingBreaker.tryAcquire()) return fallback;
  if (budget) budget.live -= 1;
  const coords = points.map((p) => `${p[1]},${p[0]}`).join(";");
  const url = `${OSRM_BASE}/${profile}/${coords}?overview=full&geometries=geojson`;
  try {
    const resp = await fetch(url, { signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS), headers: OSRM_HEADERS });
    recordHttpOutcome(routingBreaker, resp.status);
    if (!resp.ok) return fallback;
    const data = (await resp.json()) as {
      code?: string;
      routes?: Array<{ geometry: { coordinates: number[][] } }>;
    };
    if (data.code !== "Ok" || !data.routes?.length) return fallback;
    const geometry = data.routes[0].geometry.coordinates.map((c) => [c[1], c[0]] as [number, number]);
    if (geometry.length < 2) return fallback;
    await db
      .insert(routeCache)
      .values({ key, geometry, steps: [] })
      .onConflictDoUpdate({ target: routeCache.key, set: { geometry, steps: [] } });
    return geometry;
  } catch (error) {
    routingBreaker.recordFailure(classifyFetchError(error));
    return fallback;
  }
}

/** Anchors, with up to four GPS fixes from the trace between them. */
function predictViaPoints(trace: PathPoint[] | null, start: LatLon, end: LatLon): [number, number][] {
  if (!trace || trace.length < 2) return [start, end];
  const cleaned = cleanTrace(trace);
  if (cleaned.length < 2) return [start, end];
  const thinned = thinTrace(cleaned, { minSpacingM: TRACE_MIN_SPACING_M, maxPoints: PREDICT_VIA_POINTS });
  const middle = thinned.slice(1, -1).map((p) => [p[0], p[1]] as [number, number]);
  return [start, ...middle, end];
}

/** Public OSRM rejects map-matching radii above ~30m. */
const OSRM_MATCH_RADIUS_M = 30;
/** Public OSRM rejects map matching with more than 10 coordinates, so long traces go in chunks. */
const OSRM_MATCH_CHUNK = 10;
const TRACE_MIN_SPACING_M = 40;
/** At most four chunked match requests per journey. */
const TRACE_MAX_MATCH_POINTS = 37;
const TRACE_MAX_VIA_POINTS = 25;
/** Modes OSRM has no network for: draw the recorded fixes as-is. */
const RAW_TRACE_MODES = new Set(["flying", "train", "subway"]);
/** Journeys join an adjacent stop with a straight hop only when it is this close. */
const SNAP_MAX_M = 500;

/**
 * How a journey line was drawn, from most to least trustworthy:
 * - `gps-rail`: recorded GPS fixes followed along the railway (computed in the browser)
 * - `gps-road`: recorded GPS fixes snapped onto roads (OSRM map matching / via points)
 * - `gps`: straight lines between recorded GPS fixes
 * - `road-estimate`: no fixes; fastest road route between start and end
 * - `rail-arc`: no fixes; drawn curve between stations
 * - `straight`: no fixes and no road route
 */
export type RouteSource = "gps-rail" | "gps-road" | "gps" | "road-estimate" | "rail-arc" | "straight";

type RoutedLine = { geometry: [number, number][]; steps: RouteStep[] };
type RouteAttempt = RoutedLine | "rejected" | "error";
type OsrmLeg = { steps?: unknown[] };

function osrmMatchBase(): string {
  return OSRM_BASE.replace(/\/route\/v1\/?$/, "/match/v1");
}

async function osrmJson<T>(url: string): Promise<T | "error"> {
  if (!routingBreaker.tryAcquire()) return "error";
  try {
    const resp = await fetch(url, { signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS), headers: OSRM_HEADERS });
    recordHttpOutcome(routingBreaker, resp.status);
    // OSRM answers 400 with a JSON code (NoMatch, NoRoute...) for definite failures.
    if (resp.status === 429 || resp.status >= 500) return "error";
    return (await resp.json()) as T;
  } catch (error) {
    routingBreaker.recordFailure(classifyFetchError(error));
    return "error";
  }
}

/** OSRM maneuver types; parseSteps uses one as the name of an unnamed road. */
const MANEUVER_TYPES = new Set([
  "depart", "arrive", "turn", "new name", "continue", "merge", "on ramp", "off ramp",
  "fork", "end of road", "use lane", "roundabout", "rotary", "roundabout turn",
  "exit roundabout", "exit rotary", "notification", "road",
]);

/**
 * Matched and via-point routes have one leg per GPS fix, so every fix adds an
 * Arrive + Depart pair. Keep the first Depart and last Arrive only, and blank
 * names that are really maneuver types so "via" lists show roads.
 */
export function joinLegSteps(steps: RouteStep[]): RouteStep[] {
  const out: RouteStep[] = [];
  steps.forEach((s, i) => {
    const isArrive = s.direction.startsWith("Arrive");
    const isDepart = s.direction.startsWith("Depart");
    if (isArrive && i < steps.length - 1) return;
    out.push({
      ...s,
      direction: isDepart && i > 0 ? "Continue" : s.direction,
      name: MANEUVER_TYPES.has(s.name) ? "" : s.name,
    });
  });
  return out;
}

/** A road line is believable when its length is close to what was recorded. */
export function plausibleRouteLength(routeM: number, referenceM: number): boolean {
  if (!(routeM > 0) || !(referenceM > 0)) return false;
  return routeM <= Math.max(referenceM * 1.5, referenceM + 1000) && routeM >= referenceM * 0.6;
}

function tracePointsForMatch(trace: PathPoint[]): PathPoint[] {
  return thinTrace(trace, { minSpacingM: TRACE_MIN_SPACING_M, maxPoints: TRACE_MAX_MATCH_POINTS });
}

/** route_cache key used for a journey trace (same thinning as fetchTraceRoute). */
export function traceRouteCacheKey(trace: PathPoint[], mode: string): string {
  return makeTraceCacheKey(tracePointsForMatch(trace), MODE_TO_PROFILE[mode] ?? "driving");
}

async function matchChunk(
  pts: PathPoint[],
  times: number[],
  profile: string,
): Promise<(RoutedLine & { distance: number }) | "rejected" | "error"> {
  const coords = pts.map((p) => `${p[1]},${p[0]}`).join(";");
  const radiuses = pts.map(() => OSRM_MATCH_RADIUS_M).join(";");
  const url =
    `${osrmMatchBase()}/${profile}/${coords}` +
    `?geometries=geojson&overview=full&steps=true&gaps=ignore` +
    `&timestamps=${times.join(";")}&radiuses=${radiuses}`;
  const data = await osrmJson<{
    code?: string;
    matchings?: Array<{ geometry: { coordinates: number[][] }; legs: OsrmLeg[]; distance: number }>;
    tracepoints?: Array<unknown | null>;
  }>(url);
  if (data === "error") return "error";
  if (data.code !== "Ok" || !data.matchings?.length) return "rejected";
  const matchedPoints = (data.tracepoints ?? []).filter(Boolean).length;
  if (matchedPoints < Math.max(2, Math.ceil(pts.length * 0.6))) return "rejected";
  return {
    distance: data.matchings.reduce((s, m) => s + m.distance, 0),
    geometry: data.matchings.flatMap((m) =>
      m.geometry.coordinates.map((c) => [c[1], c[0]] as [number, number]),
    ),
    steps: data.matchings.flatMap((m) => parseSteps(m.legs ?? [])),
  };
}

async function matchTrace(pts: PathPoint[], profile: string, referenceM: number): Promise<RouteAttempt> {
  // OSRM needs strictly increasing timestamps; minute-offset fixes can tie.
  const times: number[] = [];
  for (const p of pts) times.push(times.length ? Math.max(p[2], times[times.length - 1] + 1) : p[2]);
  const geometry: [number, number][] = [];
  const steps: RouteStep[] = [];
  let distance = 0;
  // Consecutive chunks share their boundary fix so the matched pieces join up.
  for (let from = 0; from < pts.length - 1; from += OSRM_MATCH_CHUNK - 1) {
    const to = from + OSRM_MATCH_CHUNK;
    const piece = await matchChunk(pts.slice(from, to), times.slice(from, to), profile);
    if (piece === "rejected" || piece === "error") return piece;
    geometry.push(...piece.geometry);
    steps.push(...piece.steps);
    distance += piece.distance;
  }
  if (!plausibleRouteLength(distance, referenceM)) return "rejected";
  return { geometry, steps };
}

async function routeViaTrace(pts: PathPoint[], profile: string, referenceM: number): Promise<RouteAttempt> {
  const via = thinTrace(pts, { minSpacingM: TRACE_MIN_SPACING_M, maxPoints: TRACE_MAX_VIA_POINTS });
  const coords = via.map((p) => `${p[1]},${p[0]}`).join(";");
  const url =
    `${OSRM_BASE}/${profile}/${coords}` +
    `?overview=full&geometries=geojson&steps=true&continue_straight=false`;
  const data = await osrmJson<{
    code?: string;
    routes?: Array<{ geometry: { coordinates: number[][] }; legs: OsrmLeg[]; distance: number }>;
  }>(url);
  if (data === "error") return "error";
  const route = data.routes?.[0];
  if (data.code !== "Ok" || !route) return "rejected";
  if (!plausibleRouteLength(route.distance, referenceM)) return "rejected";
  return {
    geometry: route.geometry.coordinates.map((c) => [c[1], c[0]] as [number, number]),
    steps: parseSteps(route.legs ?? []),
  };
}

/**
 * Road route that follows a journey's recorded GPS fixes: OSRM map matching first,
 * then a route through the fixes as via points. Either is dropped when it strays
 * far from the recorded distance (the public OSRM server routes walks as a car).
 * Definite answers, including "no believable road route", are cached by trace hash.
 */
/** Upper bound of OSRM calls one GPS journey costs (map-matching chunks plus a fallback route). */
const TRACE_ROUTE_CALLS = 5;
/**
 * Live OSRM calls per Day View request. Workers cap outbound requests per request
 * (50 on the free plan), shared with place-name lookups; cached routes cost nothing.
 */
export const MAX_LIVE_ROUTE_CALLS = 25;

export async function fetchTraceRoute(
  db: ReturnType<typeof createDb>,
  trace: PathPoint[],
  mode: string,
  recordedDistanceM = 0,
  budget?: LiveLookupBudget,
): Promise<RoutedLine | null> {
  const profile = MODE_TO_PROFILE[mode] ?? "driving";
  const pts = tracePointsForMatch(trace);
  if (pts.length < 2) return null;
  const key = makeTraceCacheKey(pts, profile);
  const cached = await db.select().from(routeCache).where(eq(routeCache.key, key)).limit(1);
  if (cached[0]) {
    return cached[0].geometry.length ? { geometry: cached[0].geometry, steps: cached[0].steps } : null;
  }
  if (budget) {
    if (budget.live < TRACE_ROUTE_CALLS) return null;
    budget.live -= TRACE_ROUTE_CALLS;
  }

  const referenceM = Math.max(polylineLengthM(pts), recordedDistanceM || 0);
  let attempt = await matchTrace(pts, profile, referenceM);
  if (attempt === "rejected") attempt = await routeViaTrace(pts, profile, referenceM);
  if (attempt === "error") return null;

  const line =
    attempt === "rejected"
      ? { geometry: [], steps: [] }
      : { geometry: attempt.geometry, steps: joinLegSteps(attempt.steps) };
  await db
    .insert(routeCache)
    .values({ key, geometry: line.geometry, steps: line.steps })
    .onConflictDoUpdate({ target: routeCache.key, set: { geometry: line.geometry, steps: line.steps } });
  return line.geometry.length ? line : null;
}

type LatLon = [number, number];

/**
 * Where a journey really started (or ended). Timeline's recorded endpoint is
 * sometimes kilometres off; when the adjacent stop sits closer to the first (or
 * last) GPS fix, trust the stop instead.
 */
export function journeyAnchor(recorded: LatLon, stop: LatLon | null, fix: PathPoint | undefined): LatLon {
  if (!stop || !fix) return recorded;
  if (haversineM(recorded[0], recorded[1], stop[0], stop[1]) <= SNAP_MAX_M) return recorded;
  return haversineM(stop[0], stop[1], fix[0], fix[1]) < haversineM(recorded[0], recorded[1], fix[0], fix[1])
    ? stop
    : recorded;
}

/** Best available line for one journey, before snapping to neighbouring stops. */
export async function routeActivity(
  db: ReturnType<typeof createDb>,
  a: ActivityRow,
  anchors?: { start: LatLon; end: LatLon },
  budget?: LiveLookupBudget,
): Promise<RoutedLine & { source: RouteSource; gpsPoints: number }> {
  const gpsPoints = a.path?.length ?? 0;
  const rail = a.mode === "train" || a.mode === "subway";
  if (rail && a.railGeometry && a.railGeometry.length >= 2) {
    return { geometry: a.railGeometry, steps: [], source: "gps-rail", gpsPoints };
  }
  const raw = journeyTrace(
    anchors
      ? { ...a, startLat: anchors.start[0], startLon: anchors.start[1], endLat: anchors.end[0], endLon: anchors.end[1] }
      : a,
  );
  // GPS spikes would drag a matched road line (and a raw trace) kilometres off course.
  const trace = raw ? cleanTrace(raw) : null;
  if (trace && trace.length >= 3) {
    if (!RAW_TRACE_MODES.has(a.mode)) {
      const road = await fetchTraceRoute(db, trace, a.mode, a.distanceMeters, budget);
      if (road && roadFollowsFixes(trace.slice(1, -1), road.geometry)) return { ...road, source: "gps-road", gpsPoints };
    }
    return {
      geometry: trace.map((p) => [p[0], p[1]] as [number, number]),
      steps: [],
      source: "gps",
      gpsPoints,
    };
  }
  if (a.mode === "train" || a.mode === "subway") {
    return { geometry: [], steps: [], source: "rail-arc", gpsPoints };
  }
  const estimate = await fetchRoute(db, a.startLat, a.startLon, a.endLat, a.endLon, a.mode, budget);
  return {
    ...estimate,
    source: estimate.steps.length ? "road-estimate" : "straight",
    gpsPoints,
  };
}

/**
 * A matched road line is only drawn when it stays with the GPS fixes. A train labelled
 * as driving, or a match onto the wrong road, strays far from them; then the fixes
 * themselves are the better line.
 */
export function roadFollowsFixes(fixes: ReadonlyArray<readonly [number, number, ...number[]]>, line: [number, number][]): boolean {
  const dev = traceDeviation(fixes, line);
  return !dev || (dev.medianM <= 80 && dev.within100Pct >= 70);
}

/** Routing mode for a gap with no recorded journey, guessed from implied speed. */
export function connectorMode(gapM: number, fromIso: string, toIso: string): string {
  const hours = (Date.parse(toIso) - Date.parse(fromIso)) / 3_600_000;
  if (gapM <= 5000 && hours > 0 && gapM / 1000 / hours <= 7) return "walking";
  return "car";
}

const NOMINATIM_UA = "LocationExplorer/1.0 (portfolio; contact via aden.website)";

/** Settlement / locality fields from Nominatim addressdetails, preferred first. */
const SETTLEMENT_KEYS = [
  "city",
  "town",
  "village",
  "hamlet",
  "municipality",
  "city_district",
  "suburb",
  "neighbourhood",
  "quarter",
  "county",
] as const;

function settlementFromAddress(address: Record<string, string> | undefined): string | null {
  if (!address) return null;
  for (const key of SETTLEMENT_KEYS) {
    const value = (address[key] || "").trim();
    if (value) return value;
  }
  return null;
}

function makeSettlementPlaceKey(lat: number, lon: number): string {
  return `settlement:${lat.toFixed(5)},${lon.toFixed(5)}`;
}

/**
 * Live Nominatim lookups allowed per request, spaced to its 1 request/second policy.
 * Misses past the cap stay unnamed this time and resolve on a later view.
 */
export type LiveLookupBudget = { live: number; lastAt?: number };
const NOMINATIM_SPACING_MS = 1100;

/**
 * Wait for this request's next Nominatim slot. The slot is reserved before sleeping,
 * so lookups running in parallel (Day View routes journeys concurrently) still go
 * out one per NOMINATIM_SPACING_MS instead of all reading the same `lastAt`.
 */
async function awaitNominatimSlot(budget: LiveLookupBudget): Promise<void> {
  const now = Date.now();
  const slot = budget.lastAt === undefined ? now : Math.max(now, budget.lastAt + NOMINATIM_SPACING_MS);
  budget.lastAt = slot;
  if (slot > now) await new Promise((r) => setTimeout(r, slot - now));
}

/**
 * Run `fn` over `items` with at most `limit` in flight, keeping input order in the
 * result. Bounded so a busy day stays within the Worker's connection limits.
 */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export async function resolveCoords(
  db: ReturnType<typeof createDb>,
  lat: number,
  lon: number,
  budget?: LiveLookupBudget,
): Promise<{ name: string; address: string; data: Record<string, unknown> }> {
  const key = makeCoordPlaceKey(lat, lon);
  const cached = await db.select().from(placeCache).where(eq(placeCache.placeId, key)).limit(1);
  if (cached[0]) {
    const title = titleFromPlaceCache(lat, lon, cached[0].data);
    return { name: title.name || "Unknown", address: cached[0].address, data: cached[0].data };
  }

  if (budget && budget.live <= 0) return { name: "Unknown", address: "", data: {} };
  if (!geocodeBreaker.tryAcquire()) return { name: "Unknown", address: "", data: {} };
  if (budget) {
    budget.live -= 1;
    await awaitNominatimSlot(budget);
  }

  try {
    const url = `${NOMINATIM}?lat=${lat}&lon=${lon}&format=json&addressdetails=1&zoom=18`;
    const resp = await fetch(url, {
      headers: { "User-Agent": NOMINATIM_UA },
      signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
    });
    recordHttpOutcome(geocodeBreaker, resp.status);
    if (!resp.ok) return { name: "Unknown", address: "", data: {} };
    const data = (await resp.json()) as {
      name?: string;
      display_name?: string;
      address?: Record<string, string>;
    };
    const name = titleFromGeocode(lat, lon, data).name || "Unknown";
    const address = data.display_name ?? "";
    const payload = { address: data.address ?? {}, raw: data };
    await db
      .insert(placeCache)
      .values({ placeId: key, name, address, data: payload })
      .onConflictDoUpdate({
        target: placeCache.placeId,
        set: { name, address, data: payload },
      });
    return { name, address, data: payload };
  } catch (error) {
    geocodeBreaker.recordFailure(classifyFetchError(error));
    return { name: "Unknown", address: "", data: {} };
  }
}

/** place_cache name for a settlement lookup that found no town (negative cache). */
const SETTLEMENT_MISS = "(none)";

/**
 * Guess town / city / village for coordinates via Nominatim (cached).
 * Reuses street-level place_cache address details when present to avoid extra fetches.
 */
type PlaceCacheHit = {
  placeId: string;
  name: string;
  address: string;
  data: unknown;
};

async function loadPlaceCache(
  db: ReturnType<typeof createDb>,
  placeId: string,
  prefetch?: Map<string, PlaceCacheHit>,
): Promise<PlaceCacheHit | undefined> {
  if (prefetch) return prefetch.get(placeId);
  const rows = await db.select().from(placeCache).where(eq(placeCache.placeId, placeId)).limit(1);
  return rows[0];
}

export async function resolveSettlement(
  db: ReturnType<typeof createDb>,
  lat: number,
  lon: number,
  opts?: { allowLive?: boolean; prefetch?: Map<string, PlaceCacheHit>; budget?: LiveLookupBudget },
): Promise<{ settlement: string | null; fetched: boolean }> {
  const allowLive = opts?.allowLive ?? true;
  const prefetch = opts?.prefetch;
  const settlementKey = makeSettlementPlaceKey(lat, lon);

  const cachedSettlement = await loadPlaceCache(db, settlementKey, prefetch);
  const cachedSettlementRows = cachedSettlement ? [cachedSettlement] : [];
  if (cachedSettlementRows[0]?.name === SETTLEMENT_MISS) {
    // Nominatim already said there is no town here; do not ask again on every load.
    return { settlement: null, fetched: false };
  }
  if (cachedSettlementRows[0]?.name && cachedSettlementRows[0].name !== "Unknown") {
    return { settlement: cachedSettlementRows[0].name, fetched: false };
  }

  const streetKey = makeCoordPlaceKey(lat, lon);
  const streetCached = await loadPlaceCache(db, streetKey, prefetch);
  if (streetCached) {
    const addr = (streetCached.data as { address?: Record<string, string> } | null)?.address;
    const fromStreet = settlementFromAddress(addr);
    if (fromStreet) {
      await db
        .insert(placeCache)
        .values({
          placeId: settlementKey,
          name: fromStreet,
          address: streetCached.address,
          data: { address: addr ?? {}, source: "street_cache" },
        })
        .onConflictDoUpdate({
          target: placeCache.placeId,
          set: { name: fromStreet, address: streetCached.address },
        });
      prefetch?.set(settlementKey, {
        placeId: settlementKey,
        name: fromStreet,
        address: streetCached.address,
        data: { address: addr ?? {}, source: "street_cache" },
      });
      return { settlement: fromStreet, fetched: false };
    }
  }

  if (!allowLive) return { settlement: null, fetched: false };
  // Reserve before the fetch so parallel callers cannot overspend the budget.
  if (opts?.budget && opts.budget.live <= 0) return { settlement: null, fetched: false };
  if (!geocodeBreaker.tryAcquire()) return { settlement: null, fetched: false };
  if (opts?.budget) {
    opts.budget.live -= 1;
    await awaitNominatimSlot(opts.budget);
  }

  try {
    // zoom ~14 prefers locality over a single building / POI
    const url = `${NOMINATIM}?lat=${lat}&lon=${lon}&format=json&addressdetails=1&zoom=14`;
    const resp = await fetch(url, {
      headers: { "User-Agent": NOMINATIM_UA },
      signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
    });
    recordHttpOutcome(geocodeBreaker, resp.status);
    if (!resp.ok) return { settlement: null, fetched: true };
    const data = (await resp.json()) as {
      display_name?: string;
      address?: Record<string, string>;
    };
    const settlement = settlementFromAddress(data.address);
    if (!settlement) {
      await db
        .insert(placeCache)
        .values({ placeId: settlementKey, name: SETTLEMENT_MISS, address: "", data: { source: "nominatim_settlement" } })
        .onConflictDoNothing();
      prefetch?.set(settlementKey, {
        placeId: settlementKey,
        name: SETTLEMENT_MISS,
        address: "",
        data: { source: "nominatim_settlement" },
      });
      return { settlement: null, fetched: true };
    }
    const address = data.display_name ?? "";
    await db
      .insert(placeCache)
      .values({
        placeId: settlementKey,
        name: settlement,
        address,
        data: { address: data.address ?? {}, source: "nominatim_settlement" },
      })
      .onConflictDoUpdate({
        target: placeCache.placeId,
        set: { name: settlement, address, data: { address: data.address ?? {} } },
      });
    prefetch?.set(settlementKey, {
      placeId: settlementKey,
      name: settlement,
      address,
      data: { address: data.address ?? {}, source: "nominatim_settlement" },
    });
    return { settlement, fetched: true };
  } catch (error) {
    geocodeBreaker.recordFailure(classifyFetchError(error));
    return { settlement: null, fetched: true };
  }
}

/** Where a stay is drawn: the GPS-fix median when recorded, else Google's place. */
/**
 * Index of the nearest visit before (dir -1) or after (dir 1) the event at idx, or null.
 * Journeys are named from these visits, never by matching a shared cluster.
 */
export function neighbourVisitIndex(events: ReadonlyArray<{ type: string }>, idx: number, dir: -1 | 1): number | null {
  for (let j = idx + dir; j >= 0 && j < events.length; j += dir) {
    if (events[j].type === "visit") return j;
  }
  return null;
}

export function stayPosition(v: Pick<VisitRow, "lat" | "lon" | "fixLat" | "fixLon" | "fixCount">): LatLon {
  return v.fixCount && v.fixCount >= 2 && v.fixLat != null && v.fixLon != null
    ? [v.fixLat, v.fixLon]
    : [v.lat, v.lon];
}

function visitToApi(v: VisitRow) {
  const [lat, lon] = stayPosition(v);
  return {
    start: v.start,
    end: v.end,
    lat,
    lon,
    place_lat: v.lat,
    place_lon: v.lon,
    fix_count: v.fixCount ?? 0,
    moved_m: Math.round(haversineM(v.lat, v.lon, lat, lon)),
    cluster: v.cluster,
    place_key: v.placeKey,
    semantic_type: v.semanticType,
    place_id: v.placeId,
    duration_minutes: v.durationMinutes,
    source_id: v.sourceId,
  };
}

function activityToApi(a: ActivityRow) {
  return {
    start: a.start,
    end: a.end,
    start_lat: a.startLat,
    start_lon: a.startLon,
    end_lat: a.endLat,
    end_lon: a.endLon,
    mode: a.mode,
    distance_meters: a.distanceMeters,
    duration_minutes: a.durationMinutes,
    source_id: a.sourceId,
  };
}

export async function getOverview(db: ReturnType<typeof createDb>, tenant: TenantId) {
  // One statement: queries inside a tenant transaction share one connection and run
  // one after another, so five selects cost five round trips even under Promise.all.
  const [row] = await db
    .select({
      total: sql<number>`coalesce(sum(${dayStats.totalDistanceMiles}), 0)`,
      first: sql<string | null>`min(${dayStats.date})`,
      last: sql<string | null>`max(${dayStats.date})`,
      days: sql<number>`count(*)::int`,
      visits: sql<number>`(select count(*)::int from ${visits} where ${visits.tenant} = ${tenant})`,
      activities: sql<number>`(select count(*)::int from ${activities} where ${activities.tenant} = ${tenant})`,
      places: sql<number>`(select count(distinct ${visits.placeId})::int from ${visits} where ${visits.tenant} = ${tenant} and ${visits.placeId} is not null)`,
    })
    .from(dayStats)
    .where(eq(dayStats.tenant, tenant));
  const visitCount = Number(row?.visits ?? 0);
  const activityCount = Number(row?.activities ?? 0);
  const first = row?.first;
  const last = row?.last;
  return {
    total_records: visitCount + activityCount,
    total_visits: visitCount,
    total_activities: activityCount,
    total_distance_miles: Math.round((Number(row?.total) || 0) * 10) / 10,
    date_range: first && last ? ([first, last] as [string, string]) : (["", ""] as [string, string]),
    days_with_data: row?.days ?? 0,
    unique_places: Number(row?.places ?? 0),
  };
}

export async function getDays(db: ReturnType<typeof createDb>, tenant: TenantId) {
  const rows = await db
    .select({
      date: dayStats.date,
      totalDistanceMiles: dayStats.totalDistanceMiles,
      modes: dayStats.modes,
      visitCount: dayStats.visitCount,
      activityCount: dayStats.activityCount,
    })
    .from(dayStats)
    .where(eq(dayStats.tenant, tenant))
    .orderBy(dayStats.date);
  return rows.map((r) => ({
    date: r.date,
    total_distance_miles: r.totalDistanceMiles,
    modes: r.modes,
    visit_count: r.visitCount,
    activity_count: r.activityCount,
  }));
}

export type HeatmapBand = "morning" | "daytime" | "evening" | "night";
export type HeatmapSeason = "spring" | "summer" | "autumn" | "winter";

/** Local hours in each band, as [from, to). Night runs to 05:00 the next day, so 29. */
export const BAND_HOURS: Record<HeatmapBand, [number, number]> = {
  morning: [5, 12],
  daytime: [12, 17],
  evening: [17, 22],
  night: [22, 29],
};

/**
 * True when any part of a stay falls in the band, not only its start: a night at home
 * usually begins in the evening. Finds the first day whose band ends after the stay
 * starts, then checks that day's band begins before the stay ends.
 */
export function stayInBand(start: SQLWrapper, end: SQLWrapper, timezone: string, band: HeatmapBand) {
  const [from, to] = BAND_HOURS[band];
  const local = (at: SQLWrapper) => sql`(${at}::timestamptz at time zone ${timezone}::text)`;
  const bandStart = sql`(date_trunc('day', ${local(start)} - make_interval(hours => ${to}::int)) + make_interval(days => 1, hours => ${from}::int))`;
  return sql`(${bandStart} < ${local(end)} or ${bandStart} <= ${local(start)})`;
}

export function seasonMonths(season: HeatmapSeason): number[] {
  return { spring: [3, 4, 5], summer: [6, 7, 8], autumn: [9, 10, 11], winter: [12, 1, 2] }[season];
}

export async function getHeatmap(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  opts?: {
    sourceIds?: string[];
    from?: string;
    to?: string;
    band?: HeatmapBand;
    season?: HeatmapSeason;
    /** Hotspots area stats: attach each cell's visited dates (browser point-in-polygon). */
    includeDates?: boolean;
  },
) {
  const hidden = await hiddenPlaceKeySet(db, tenant);
  const filters = [eq(visits.tenant, tenant)];
  if (opts?.sourceIds?.length) filters.push(inArray(visits.sourceId, opts.sourceIds));
  if (opts?.from) filters.push(gte(visits.date, opts.from));
  if (opts?.to) filters.push(lte(visits.date, opts.to));
  if (opts?.band || opts?.season) {
    // One statement still: the band and season filters ride along in SQL,
    // in the user's timezone so DST is Postgres' problem, not ours.
    const { timezone } = await getUserSettings(db, tenant);
    const zone = timezone || "UTC";
    if (opts.band) filters.push(stayInBand(visits.start, visits.end, zone, opts.band));
    if (opts.season) {
      const localStart = sql`(${visits.start}::timestamptz at time zone ${zone}::text)`;
      const months = seasonMonths(opts.season).map((m) => sql`${m}`);
      filters.push(sql`extract(month from ${localStart}) in (${sql.join(months, sql`, `)})`);
    }
  }
  // A place hidden in the directory drops out of the heatmap entirely.
  if (hidden.size) {
    filters.push(or(sql`${visits.placeKey} is null`, sql`not ${inArray(visits.placeKey, [...hidden])}`)!);
  }

  // Cells are grouped in Postgres: sending every stay to the Worker and grouping in
  // JavaScript costs more than the free plan's 10 ms CPU on a full timeline. The cell
  // key matches the old Math.round(x * 1e5) / 1e5 exactly: real columns go through
  // ::text first, which is the same shortest decimal the driver hands JavaScript.
  const cellLat = sql<number>`floor(${visits.lat}::text::float8 * 100000 + 0.5) / 100000`;
  const cellLon = sql<number>`floor(${visits.lon}::text::float8 * 100000 + 0.5) / 100000`;
  const cluster = sql<string>`coalesce(trim(${visits.cluster}), '')`;
  const semanticType = sql<string>`coalesce(trim(${visits.semanticType}), '')`;
  // One scan: grouping sets give the (cell, cluster, type) breakdown, per-cell rollup
  // rows (perCell = 1) with each cell's distinct-day count, and per-place rows
  // (perPlace = 1) with true totals for each real place, which can span several cells.
  const groupBy = sql`grouping sets ((${cellLat}, ${cellLon}, ${cluster}, ${semanticType}), (${cellLat}, ${cellLon}), (${visits.placeKey}))`;
  const fields = {
    lat: cellLat,
    lon: cellLon,
    cluster,
    semanticType,
    perCell: sql<number>`grouping(${cluster}, ${semanticType})`,
    perPlace: sql<number>`grouping(${cellLat})`,
    place: visits.placeKey,
    n: sql<number>`count(*)::int`,
    minutes: sql<number>`coalesce(sum(${visits.durationMinutes}::text::float8), 0)`,
    days: sql<number>`count(distinct ${visits.date})::int`,
    // The cell's most common real place (labels, hiding) and Google's own name for it.
    placeKey: sql<string | null>`mode() within group (order by ${visits.placeKey})`,
    googleName: sql<string | null>`mode() within group (order by ${visits.googleName})`,
  };
  const rows = opts?.includeDates
    ? await db
        .select({
          ...fields,
          dates: sql<string[]>`array_agg(distinct ${visits.date} order by ${visits.date})`,
        })
        .from(visits)
        .where(and(...filters))
        .groupBy(groupBy)
    : await db.select(fields).from(visits).where(and(...filters)).groupBy(groupBy);

  type Cell = {
    lat: number;
    lon: number;
    count: number;
    totalDurationMinutes: number;
    days: number;
    dates?: string[];
    clusters: Map<string, number>;
    types: Map<string, number>;
    placeKey: string | null;
    googleName: string | null;
  };
  const cells = new Map<string, Cell>();
  const keyOf = (lat: number, lon: number) => `${lat},${lon}`;
  const cellFor = (lat: number, lon: number) => {
    const key = keyOf(lat, lon);
    let cell = cells.get(key);
    if (!cell) {
      cell = {
        lat,
        lon,
        count: 0,
        totalDurationMinutes: 0,
        days: 0,
        clusters: new Map(),
        types: new Map(),
        placeKey: null,
        googleName: null,
      };
      cells.set(key, cell);
    }
    return cell;
  };
  const placeTotals = new Map<string, { count: number; minutes: number; days: number }>();
  for (const p of rows) {
    if (Number(p.perPlace) === 1) {
      if (p.place) placeTotals.set(p.place, { count: p.n, minutes: Number(p.minutes), days: p.days });
      continue;
    }
    const cell = cellFor(Number(p.lat), Number(p.lon));
    if (Number(p.perCell) !== 0) {
      cell.days = p.days;
      if ("dates" in p && Array.isArray(p.dates)) cell.dates = p.dates;
      cell.placeKey = p.placeKey;
      cell.googleName = cleanGoogleName(p.googleName);
      continue;
    }
    cell.count += p.n;
    cell.totalDurationMinutes += Number(p.minutes);
    if (p.cluster) cell.clusters.set(p.cluster, (cell.clusters.get(p.cluster) ?? 0) + p.n);
    if (p.semanticType) cell.types.set(p.semanticType, (cell.types.get(p.semanticType) ?? 0) + p.n);
  }

  // A merged place shares one key, so the ranked list adds its cells together.
  // Days are the busiest member's days: summing would count the same day twice.
  const merges = await placeMergeMap(db, tenant);
  if (merges.size) {
    const folded = new Map<string, { count: number; minutes: number; days: number }>();
    for (const [key, total] of placeTotals) {
      const canon = canonicalPlaceKey(key, merges);
      const prev = folded.get(canon);
      if (!prev) folded.set(canon, { count: total.count, minutes: total.minutes, days: total.days });
      else {
        prev.count += total.count;
        prev.minutes += total.minutes;
        prev.days = Math.max(prev.days, total.days);
      }
    }
    placeTotals.clear();
    for (const [key, total] of folded) placeTotals.set(key, total);
    for (const cell of cells.values()) {
      if (cell.placeKey) cell.placeKey = canonicalPlaceKey(cell.placeKey, merges);
    }
  }

  // Most frequent first; ties by name so the result does not depend on row order.
  const topKey = (m: Map<string, number>) =>
    [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);

  // Your own names for places (Hotspots renames, Places page) win over everything.
  const userLabels = new Map(
    (
      await db
        .select({ placeKey: placeLabels.placeKey, label: placeLabels.label })
        .from(placeLabels)
        .where(eq(placeLabels.tenant, tenant))
    )
      .filter((l) => l.label?.trim())
      .map((l) => [l.placeKey, l.label!.trim()]),
  );

  const placeTotal = (key: string | null) => {
    const t = key ? placeTotals.get(key) : undefined;
    return t ? { count: t.count, totalDurationMinutes: Math.round(t.minutes), uniqueDays: t.days } : null;
  };

  const points = [...cells.values()]
    .map((cell) => {
      const clusterRank = topKey(cell.clusters);
      const typeRank = topKey(cell.types).filter((t) => t !== "Unknown");
      const types =
        typeRank.length > 0 ? typeRank.slice(0, 3) : topKey(cell.types).slice(0, 3);
      const cluster = clusterRank[0] || "";
      const name = (cell.placeKey && userLabels.get(cell.placeKey)) || cell.googleName || null;
      const point = {
        lat: cell.lat,
        lon: cell.lon,
        count: cell.count,
        label: "",
        cluster,
        placeKey: cell.placeKey,
        /** Your name or Google's for the place; null when neither exists. */
        name,
        /** Home or work, from Google's place types. */
        kind: placeKind(types),
        /** Street or building from the shared place cache (filled in by enrichment). */
        street: null as string | null,
        totalDurationMinutes: Math.round(cell.totalDurationMinutes),
        uniqueDays: cell.days,
        ...(cell.dates ? { dates: cell.dates } : {}),
        /** Totals for the whole place (all its cells), so a list can show it once. */
        place: placeTotal(cell.placeKey),
        topTypes: types,
        settlement: null as string | null,
      };
      point.label = hotspotTitle(point);
      return point;
    })
    .sort((a, b) => b.count - a.count || a.lat - b.lat || a.lon - b.lon);

  return points
    .filter((p) => {
      const coordKey = `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;
      // Grid labels are still honoured for places hidden before hotspots had place keys.
      return !hidden.has(p.cluster) && !hidden.has(coordKey) && !hidden.has(p.label) && !hidden.has(p.placeKey ?? "");
    })
    .map(({ cluster, ...rest }) => ({ ...rest, cluster: cluster || undefined }));
}

export type HeatmapPoint = Awaited<ReturnType<typeof getHeatmap>>[number];

/** Home or work from Google's place types ("Home", "Inferred Home", "Inferred Work", ...). */
export function placeKind(types: string[]): "home" | "work" | null {
  const top = (types[0] ?? "").toLowerCase();
  if (top.endsWith("home")) return "home";
  if (top.endsWith("work")) return "work";
  return null;
}

/**
 * The most specific useful title for a hotspot: your name for it, Google's, Home / Work,
 * the street or building, "Near" its town, else "Near" a nearby named hotspot (set by
 * enrichment), and coordinates only as a last resort. The 0.5 degree grid label is not
 * shown: it is the same for every place in a town.
 */
export function hotspotTitle(p: {
  lat: number;
  lon: number;
  name: string | null;
  kind: "home" | "work" | null;
  street: string | null;
  settlement: string | null;
  near?: string | null;
  /** Set when `street` came from a reverse geocode, so a road can take Google's type. */
  streetKind?: PlaceTitleKind | null;
  semanticType?: string | null;
}): string {
  if (p.name) return p.name;
  if (p.kind) return p.kind === "home" ? "Home" : "Work";
  if (p.street) {
    return titleWithType(
      { name: p.street, kind: p.streetKind === "road" ? "road" : "building" },
      p.semanticType,
    );
  }
  if (p.settlement) return `Near ${p.settlement}`;
  if (p.near) return `Near ${p.near}`;
  return `Near ${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`;
}

/** Hotspots that get a town and, when needed, a live street-level lookup. */
const TOP_SETTLEMENT = 30;
/** Live Nominatim calls per heatmap request (1 per second): names fill in over visits. */
const MAX_LIVE_SETTLEMENT = 4;
/** An unnamed hotspot is called "Near" a named one up to this far away. */
const NEAR_NAMED_M = 1500;

const usefulName = (name: string | undefined | null) =>
  name && name !== "Unknown" && name !== SETTLEMENT_MISS ? name : null;

/**
 * Names for hotspots, outside the tenant transaction (shared caches only):
 * - every hotspot: its street or building from place_cache (Day View fills it), one read
 *   of names only
 * - the top hotspots: their town (cached, else live) and, when they still have no name, a
 *   street-level lookup that gives the street and the town in one call
 * - the rest: "Near" the closest named hotspot within 1.5 km
 * Then each title is recomputed (`hotspotTitle`).
 */
export async function enrichHeatmapSettlements(
  db: ReturnType<typeof createDb>,
  points: HeatmapPoint[],
): Promise<HeatmapPoint[]> {
  if (!points.length) return points;

  const streetKeys = points.map((p) => makeCoordPlaceKey(p.lat, p.lon));
  const streetRows = await db
    .select({ placeId: placeCache.placeId, data: placeCache.data })
    .from(placeCache)
    .where(inArray(placeCache.placeId, [...new Set(streetKeys)]));
  const streetByKey = new Map(streetRows.map((r) => [r.placeId, r.data]));
  const streetKind = new Map<HeatmapPoint, PlaceTitleKind>();
  points.forEach((p, i) => {
    const title = titleFromPlaceCache(p.lat, p.lon, streetByKey.get(streetKeys[i]));
    p.street = title.name || null;
    streetKind.set(p, title.kind);
  });

  const top = points.slice(0, TOP_SETTLEMENT);
  const rows = await db
    .select()
    .from(placeCache)
    .where(inArray(placeCache.placeId, [...new Set(top.map((p) => makeSettlementPlaceKey(p.lat, p.lon)))]));
  const prefetch = new Map<string, PlaceCacheHit>(
    rows.map((r) => [
      r.placeId,
      { placeId: r.placeId, name: r.name, address: r.address, data: r.data },
    ]),
  );
  const budget: LiveLookupBudget = { live: MAX_LIVE_SETTLEMENT };
  for (const point of top) {
    const unnamed = !point.name && !point.kind && !point.street;
    if (unnamed && budget.live > 0) {
      // One street-level call gives both the street or building and the town.
      const found = await resolveCoords(db, point.lat, point.lon, budget);
      const title = titleFromPlaceCache(point.lat, point.lon, found.data);
      point.street = title.name || null;
      streetKind.set(point, title.kind);
      const town = settlementFromAddress((found.data as { address?: Record<string, string> }).address);
      if (town) point.settlement = town;
    }
    if (!point.settlement) {
      // The shared budget also spaces the calls to Nominatim's 1 request per second.
      const { settlement } = await resolveSettlement(db, point.lat, point.lon, {
        allowLive: budget.live > 0,
        prefetch,
        budget,
      });
      if (settlement) point.settlement = settlement;
    }
  }

  // Unnamed hotspots borrow the closest named one: "Near Mill Lane".
  const named = points.filter((p) => p.name || p.street || p.settlement);
  const cellOf = (lat: number, lon: number) => `${Math.floor(lat * 50)},${Math.floor(lon * 30)}`;
  const grid = new Map<string, HeatmapPoint[]>();
  for (const p of named) {
    const k = cellOf(p.lat, p.lon);
    const list = grid.get(k);
    if (list) list.push(p);
    else grid.set(k, [p]);
  }
  for (const p of points) {
    let near: string | null = null;
    if (!p.name && !p.kind && !p.street && !p.settlement) {
      const bi = Math.floor(p.lat * 50);
      const bj = Math.floor(p.lon * 30);
      let bestM = NEAR_NAMED_M;
      for (let i = bi - 1; i <= bi + 1; i++) {
        for (let j = bj - 1; j <= bj + 1; j++) {
          for (const q of grid.get(`${i},${j}`) ?? []) {
            const m = haversineM(p.lat, p.lon, q.lat, q.lon);
            if (m < bestM) {
              bestM = m;
              near = q.name ?? q.street ?? q.settlement;
            }
          }
        }
      }
    }
    p.label = hotspotTitle({
      ...p,
      near,
      streetKind: streetKind.get(p) ?? null,
      semanticType: p.topTypes[0] ?? null,
    });
  }
  return points;
}

export async function getAnalytics(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  key: string,
) {
  const rows = await db
    .select()
    .from(analyticsCache)
    .where(and(eq(analyticsCache.tenant, tenant), eq(analyticsCache.key, key)))
    .limit(1);
  const data = rows[0]?.data ?? [];
  const hidden = await hiddenPlaceKeySet(db, tenant);
  return attachPlaceLabels(db, tenant, key, filterHiddenAnalytics(key, data, hidden));
}

function isHiddenCluster(name: string, hidden: Set<string>): boolean {
  return hidden.has(name);
}

function filterYearChapter(chapter: unknown, hidden: Set<string>): unknown {
  if (!chapter || typeof chapter !== "object" || Array.isArray(chapter)) return chapter;
  const row = chapter as {
    top_places?: [string, number][];
    firsts?: { cluster: string; date: string }[];
    trips?: { clusters?: string[] }[];
  };
  return {
    ...row,
    top_places: (row.top_places ?? []).filter(([name]) => !isHiddenCluster(name, hidden)),
    firsts: (row.firsts ?? []).filter((f) => !isHiddenCluster(f.cluster, hidden)),
    trips: (row.trips ?? []).map((t) => ({
      ...t,
      clusters: (t.clusters ?? []).filter((c) => !isHiddenCluster(c, hidden)),
    })),
  };
}

export function filterHiddenAnalytics(key: string, data: unknown, hidden: Set<string>): unknown {
  if (!hidden.size) return data;
  if (key === "lapsed-places" && Array.isArray(data)) {
    return data.filter(
      (row) =>
        row &&
        typeof row === "object" &&
        "cluster" in row &&
        !isHiddenCluster(String((row as { cluster: string }).cluster), hidden),
    );
  }
  if (key === "place-deltas" && Array.isArray(data)) {
    return data.map((row) => {
      if (!row || typeof row !== "object") return row;
      const m = row as { newClusters?: string[]; returnedClusters?: string[] };
      return {
        ...m,
        newClusters: (m.newClusters ?? []).filter((c) => !isHiddenCluster(c, hidden)),
        returnedClusters: (m.returnedClusters ?? []).filter((c) => !isHiddenCluster(c, hidden)),
      };
    });
  }
  if (key === "firsts" && data && typeof data === "object" && !Array.isArray(data) && "clusters" in data) {
    const row = data as { clusters: { name: string }[]; types?: unknown };
    return {
      ...row,
      clusters: (row.clusters ?? []).filter((c) => !isHiddenCluster(c.name, hidden)),
    };
  }
  if (key === "year-in-review") {
    if (!data || typeof data !== "object") return data;
    if (Array.isArray(data)) return data;
    if ("year" in data) return filterYearChapter(data, hidden);
    const out: Record<string, unknown> = {};
    for (const [year, chapter] of Object.entries(data as Record<string, unknown>)) {
      out[year] = filterYearChapter(chapter, hidden);
    }
    return out;
  }
  if (key.startsWith("year-in-review:")) return filterYearChapter(data, hidden);
  return data;
}

export async function getRouteProgress(db: ReturnType<typeof createDb>, tenant: TenantId) {
  const { candidates, cachedKeys } = await loadRouteCandidates(db, tenant);
  const total = new Set(candidates.map((c) => c.key)).size;
  const cached = cachedKeys.size;
  return {
    running: false,
    total,
    cached,
    errors: 0,
    percent: Math.round((cached / Math.max(total, 1)) * 1000) / 10,
  };
}

export type DayProgressEvent = {
  stage: string;
  detail?: string;
  percent: number;
  done?: number;
  total?: number;
};

/** Live Nominatim lookups allowed per Day View for "via" places (cache hits are free). */
const MAX_LIVE_VIA_LOOKUPS = 8;
const VIA_SAMPLE_EVERY_M = 2500;
const VIA_SAMPLES_MAX = 5;

/**
 * Towns or areas a recorded journey passed through, in order, without the
 * places it started and ended in.
 */
export async function placesAlongTrace(
  db: ReturnType<typeof createDb>,
  trace: PathPoint[],
  budget: LiveLookupBudget,
): Promise<string[]> {
  const samples = sampleAlongTrace(trace, VIA_SAMPLE_EVERY_M, VIA_SAMPLES_MAX);
  if (!samples.length) return [];
  const points: [number, number][] = [
    [trace[0][0], trace[0][1]],
    ...samples,
    [trace[trace.length - 1][0], trace[trace.length - 1][1]],
  ];
  const names: (string | null)[] = [];
  for (const [lat, lon] of points) {
    const { settlement } = await resolveSettlement(db, lat, lon, { budget });
    names.push(settlement);
  }
  const ends = new Set([names[0], names[names.length - 1]].filter(Boolean));
  const via: string[] = [];
  for (const name of names.slice(1, -1)) {
    if (name && !ends.has(name) && via[via.length - 1] !== name) via.push(name);
  }
  return via;
}

/** Journeys (and gap connectors) one Day View request routes at the same time. */
const DAY_ROUTE_CONCURRENCY = 4;

/** Live place-name lookups per Day View request (see LiveLookupBudget). */
const MAX_LIVE_PLACE_LOOKUPS = 10;

/**
 * Tenant rows for one day. Run this inside `withTenant`; it is quick, so the
 * transaction closes before any routing or geocoding starts.
 */
export async function loadDayRows(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  date: string,
  sourceIds?: string[],
) {
  const dayRows = await db
    .select()
    .from(dayStats)
    .where(and(eq(dayStats.tenant, tenant), eq(dayStats.date, date)))
    .limit(1);
  const day = dayRows[0];
  if (!day) return null;

  const dayVisitsRaw = await db
    .select()
    .from(visits)
    .where(
      and(
        eq(visits.tenant, tenant),
        or(eq(visits.date, date), and(lt(visits.date, date), gte(visits.end, date))),
      ),
    )
    .orderBy(visits.start);
  const dayActivitiesRaw = await db
    .select()
    .from(activities)
    .where(
      and(
        eq(activities.tenant, tenant),
        or(eq(activities.date, date), and(lt(activities.date, date), gte(activities.end, date))),
      ),
    )
    .orderBy(activities.start);

  const dayVisits = sourceIds?.length
    ? dayVisitsRaw.filter((v) => v.sourceId && sourceIds.includes(v.sourceId))
    : dayVisitsRaw;
  const dayActivities = sourceIds?.length
    ? dayActivitiesRaw.filter((a) => a.sourceId && sourceIds.includes(a.sourceId))
    : dayActivitiesRaw;
  // The user's names for these places (tenant table, so read here, not in buildDay).
  const placeKeys = [...new Set(dayVisits.map((v) => v.placeKey).filter((k): k is string => !!k))];
  const labelRows = placeKeys.length
    ? await db
        .select({ placeKey: placeLabels.placeKey, label: placeLabels.label })
        .from(placeLabels)
        .where(and(eq(placeLabels.tenant, tenant), inArray(placeLabels.placeKey, placeKeys)))
    : [];
  const placeLabelsByKey = new Map(labelRows.map((r) => [r.placeKey, r.label]));

  const starts = [...dayVisits.map((v) => v.start), ...dayActivities.map((a) => a.start)];
  const overrideRows = starts.length
    ? await db
        .select()
        .from(timelineOverrides)
        .where(
          and(
            eq(timelineOverrides.tenant, tenant),
            or(inArray(timelineOverrides.itemStart, starts), inArray(timelineOverrides.newStart, starts)),
          ),
        )
    : [];
  // Keyed by the row's start: a stay whose times were changed is found by its new start.
  const overrides = new Map(
    overrideRows.flatMap((o) => {
      const keys = [`${o.kind}|${o.itemStart}`];
      if (o.newStart) keys.push(`${o.kind}|${o.newStart}`);
      return keys.map((k) => [k, o] as const);
    }),
  );
  // A corrected mode replaces Google's guess before routing, so the line follows it too.
  const correctedActivities = dayActivities.map((a) => {
    const mode = overrides.get(`activity|${a.start}`)?.mode;
    return mode && mode !== a.mode ? { ...a, mode } : a;
  });
  return {
    day,
    visits: dayVisits,
    activities: correctedActivities,
    placeLabels: placeLabelsByKey,
    overrides,
    originalModes: new Map(dayActivities.map((a) => [a.start, a.mode])),
  };
}

export type DayRows = NonNullable<Awaited<ReturnType<typeof loadDayRows>>>;

/** Day View for already-loaded rows. Only touches the shared route and place caches. */
export async function buildDay(
  cacheDb: ReturnType<typeof createDb>,
  tenant: TenantId,
  date: string,
  rows: DayRows,
  onProgress?: (event: DayProgressEvent) => void | Promise<void>,
  opts?: { compare?: boolean; signal?: AbortSignal },
) {
  const db = cacheDb;
  const report = async (event: DayProgressEvent) => {
    // Stop routing and geocoding once the client has gone away.
    opts?.signal?.throwIfAborted();
    await onProgress?.(event);
  };
  const { day, visits: dayVisits, activities: dayActivities } = rows;
  const userPlaceLabels = rows.placeLabels ?? new Map<string, string>();
  const overrides = rows.overrides ?? new Map<string, TimelineOverrideRow>();
  const originalModes = rows.originalModes ?? new Map<string, string>();

  await report({
    stage: "Building timeline",
    detail: `${dayVisits.length} visits · ${dayActivities.length} journeys`,
    percent: 8,
  });

  type Event =
    | {
        time: string;
        end_time: string;
        type: "visit";
        lat: number;
        lon: number;
        data: VisitRow;
      }
    | {
        time: string;
        end_time: string;
        type: "activity";
        start_lat: number;
        start_lon: number;
        end_lat: number;
        end_lon: number;
        data: ActivityRow;
      };

  const events: Event[] = [];
  for (const v of dayVisits) {
    const [lat, lon] = stayPosition(v);
    events.push({
      time: v.start,
      end_time: v.end,
      type: "visit",
      lat,
      lon,
      data: v,
    });
  }
  for (const a of dayActivities) {
    events.push({
      time: a.start,
      end_time: a.end,
      type: "activity",
      start_lat: a.startLat,
      start_lon: a.startLon,
      end_lat: a.endLat,
      end_lon: a.endLon,
      data: a,
    });
  }
  events.sort((a, b) => a.time.localeCompare(b.time));

  const activityTotal = dayActivities.length;
  let activityDone = 0;

  const adjacentStop = (neighbour: Event | undefined): LatLon | null =>
    neighbour?.type === "visit" ? [neighbour.lat, neighbour.lon] : null;
  // A journey line hops to a stop only when that stop is the very next/previous
  // event and close by. Otherwise the jump stays visible as unknown movement.
  const snapTo = (stop: LatLon | null, at: LatLon): LatLon | null =>
    stop && haversineM(stop[0], stop[1], at[0], at[1]) <= SNAP_MAX_M ? stop : null;
  const snappedStart = new Set<ActivityRow>();
  const snappedEnd = new Set<ActivityRow>();
  /** Where each journey line is actually drawn from and to, for gap lines. */
  const drawnEnds = new Map<ActivityRow, { start: LatLon; end: LatLon }>();

  const viaBudget: LiveLookupBudget = { live: MAX_LIVE_VIA_LOOKUPS };
  const routeBudget: LiveLookupBudget = { live: MAX_LIVE_ROUTE_CALLS };
  // Journeys route concurrently (bounded): each is cache reads plus maybe OSRM and
  // Nominatim, and done one by one a busy day paid every round trip in sequence.
  // Budgets reserve synchronously, so the live-call caps still hold.
  const activityIdxs = events.flatMap((ev, idx) => (ev.type === "activity" ? [idx] : []));
  const journeyEnds = new Map<Record<string, unknown>, { from: number | null; to: number | null }>();
  const enrichedActivities = await mapLimit(activityIdxs, DAY_ROUTE_CONCURRENCY, async (idx) => {
    const ev = events[idx] as Extract<Event, { type: "activity" }>;
    const a = ev.data;
    activityDone += 1;
    const pct =
      activityTotal === 0
        ? 50
        : 8 + Math.round((activityDone / activityTotal) * 42);
    await report({
      stage: "Routing journeys",
      detail: `${a.mode}${a.path?.length ? " via GPS" : ""} (${activityDone}/${activityTotal})`,
      percent: pct,
      done: activityDone,
      total: activityTotal,
    });

    const prevStop = adjacentStop(events[idx - 1]);
    const nextStop = adjacentStop(events[idx + 1]);
    const anchors = {
      start: journeyAnchor([a.startLat, a.startLon], prevStop, a.path?.[0]),
      end: journeyAnchor([a.endLat, a.endLon], nextStop, a.path?.at(-1)),
    };
    const route = await routeActivity(db, a, anchors, routeBudget);
    const d = activityToApi(a) as Record<string, unknown>;
    d.note = overrides.get(`activity|${a.start}`)?.note ?? null;
    // Google's label: kept on the row once detection or a correction changed its mode.
    const googleMode = a.googleMode ?? originalModes.get(a.start);
    const userMode = overrides.get(`activity|${a.start}`)?.mode;
    d.mode_corrected = Boolean(userMode && googleMode && googleMode !== a.mode);
    if (d.mode_corrected) d.google_mode = googleMode;
    // Changed from Google's label by GPS detection (not by the user): badge plus undo.
    else if (!userMode && a.googleMode && a.googleMode !== a.mode) {
      d.mode_detected = true;
      d.google_mode = a.googleMode;
    }
    if (a.modeDetail) d.mode_by = a.modeDetail.by;
    // "Might be a train": a medium-confidence detection the user can accept.
    if (a.modeDetail?.confidence === "medium" && a.modeDetail.mode !== a.mode && !d.mode_corrected) {
      d.mode_hint = a.modeDetail.mode;
    }

    const snapStart = snapTo(prevStop, anchors.start);
    const snapEnd = snapTo(nextStop, anchors.end);
    if (snapStart) snappedStart.add(a);
    if (snapEnd) snappedEnd.add(a);
    const [snapStartLat, snapStartLon] = snapStart ?? anchors.start;
    const [snapEndLat, snapEndLon] = snapEnd ?? anchors.end;
    drawnEnds.set(a, { start: [snapStartLat, snapStartLon], end: [snapEndLat, snapEndLon] });

    d.route_geometry =
      route.source === "rail-arc"
        ? makeRailArc(snapStartLat, snapStartLon, snapEndLat, snapEndLon)
        : snapGeometry(route.geometry, snapStartLat, snapStartLon, snapEndLat, snapEndLon);
    d.steps = route.steps;
    d.has_osrm_route = route.steps.length > 0;
    d.is_rail = a.mode === "train" || a.mode === "subway";
    d.route_source = route.source;
    d.gps_points = route.gpsPoints;
    // Raw fixes as recorded ([lat, lon, unixSeconds]) for the Points view: no joining,
    // snapping or endpoints, so sparse journeys look sparse.
    d.gps_fixes = (a.path ?? []).map(([lat, lon, s]) => [lat, lon, s]);

    // What the phone recorded, joined to the same stops as the drawn line.
    const recorded = journeyTrace({
      ...a,
      startLat: anchors.start[0],
      startLon: anchors.start[1],
      endLat: anchors.end[0],
      endLon: anchors.end[1],
    });
    d.recorded_geometry = recorded
      ? snapGeometry(
          recorded.map((p) => [p[0], p[1]] as [number, number]),
          snapStartLat,
          snapStartLon,
          snapEndLat,
          snapEndLon,
        )
      : null;
    d.accuracy = journeyAccuracy({
      path: a.path,
      startS: Date.parse(a.start) / 1000,
      endS: Date.parse(a.end) / 1000,
      drawnLine: d.route_geometry as [number, number][],
    });

    if (opts?.compare) {
      const rail = a.mode === "train" || a.mode === "subway";
      const snapStart: LatLon = [snapStartLat, snapStartLon];
      const snapEnd: LatLon = [snapEndLat, snapEndLon];
      let predicted: [number, number][];
      if (rail && a.railGeometry && a.railGeometry.length >= 2) {
        predicted = snapGeometry(a.railGeometry, snapStartLat, snapStartLon, snapEndLat, snapEndLon);
      } else if (rail) {
        predicted = [];
      } else {
        const via = predictViaPoints(recorded, snapStart, snapEnd);
        predicted = snapGeometry(
          await fetchRouteThrough(db, via, a.mode, routeBudget),
          snapStartLat,
          snapStartLon,
          snapEndLat,
          snapEndLon,
        );
      }
      d.predicted_geometry = predicted;
      d.prediction_gap = predicted.length >= 2 && a.path?.length ? traceDeviation(a.path, predicted) : null;
    }

    d.via_places = recorded ? await placesAlongTrace(db, recorded, viaBudget) : [];

    const fromIdx = neighbourVisitIndex(events, idx, -1);
    const toIdx = neighbourVisitIndex(events, idx, 1);
    journeyEnds.set(d, { from: fromIdx, to: toIdx });
    // Placeholders until the visits are named below.
    d.from_place = fromIdx === null ? null : (events[fromIdx].data as VisitRow).cluster;
    d.to_place = toIdx === null ? null : (events[toIdx].data as VisitRow).cluster;
    return d;
  });

  const connectorCandidates: Array<{
    fromLat: number;
    fromLon: number;
    toLat: number;
    toLon: number;
    gapM: number;
    from_time: string;
    to_time: string;
    from_label: string;
    to_label: string;
  }> = [];
  for (let i = 0; i < events.length - 1; i++) {
    const prevEv = events[i];
    const nextEv = events[i + 1];
    // Already joined by the journey line itself.
    if (prevEv.type === "activity" && nextEv.type === "visit" && snappedEnd.has(prevEv.data)) continue;
    if (prevEv.type === "visit" && nextEv.type === "activity" && snappedStart.has(nextEv.data)) continue;
    // Overlapping events (Timeline nests stays inside longer ones): nothing moved in between.
    if (Date.parse(nextEv.time) < Date.parse(prevEv.end_time) - 60_000) continue;
    const [fromLat, fromLon] =
      prevEv.type === "visit"
        ? [prevEv.lat, prevEv.lon]
        : (drawnEnds.get(prevEv.data)?.end ?? [prevEv.end_lat, prevEv.end_lon]);
    const [toLat, toLon] =
      nextEv.type === "visit"
        ? [nextEv.lat, nextEv.lon]
        : (drawnEnds.get(nextEv.data)?.start ?? [nextEv.start_lat, nextEv.start_lon]);
    const gapM = haversineM(fromLat, fromLon, toLat, toLon);
    if (gapM < 15) continue;
    connectorCandidates.push({
      fromLat,
      fromLon,
      toLat,
      toLon,
      gapM,
      from_time: prevEv.end_time,
      to_time: nextEv.time,
      from_label:
        prevEv.type === "visit" ? prevEv.data.cluster : `${prevEv.data.mode} journey`,
      to_label:
        nextEv.type === "visit" ? nextEv.data.cluster : `${nextEv.data.mode} journey`,
    });
  }

  const connectorTotal = connectorCandidates.length;
  let connectorDone = 0;
  const connectors = await mapLimit(connectorCandidates, DAY_ROUTE_CONCURRENCY, async (c) => {
    connectorDone += 1;
    const pct =
      connectorTotal === 0
        ? 75
        : 50 + Math.round((connectorDone / connectorTotal) * 25);
    await report({
      stage: "Connecting places",
      detail: `${Math.round(c.gapM)}m gap (${connectorDone}/${connectorTotal})`,
      percent: pct,
      done: connectorDone,
      total: connectorTotal,
    });

    if (c.gapM < 300) {
      return {
        from_time: c.from_time,
        to_time: c.to_time,
        from_lat: c.fromLat,
        from_lon: c.fromLon,
        to_lat: c.toLat,
        to_lon: c.toLon,
        route_geometry: [
          [c.fromLat, c.fromLon],
          [c.toLat, c.toLon],
        ],
        steps: [],
        distance_meters: Math.round(c.gapM * 10) / 10,
        is_routed: false,
        from_label: c.from_label,
        to_label: c.to_label,
      };
    }
    const connectorData = await fetchRoute(
      db,
      c.fromLat,
      c.fromLon,
      c.toLat,
      c.toLon,
      connectorMode(c.gapM, c.from_time, c.to_time),
      routeBudget,
    );
    return {
      from_time: c.from_time,
      to_time: c.to_time,
      from_lat: c.fromLat,
      from_lon: c.fromLon,
      to_lat: c.toLat,
      to_lon: c.toLon,
      route_geometry: connectorData.geometry,
      steps: connectorData.steps,
      distance_meters: connectorData.steps.length
        ? connectorData.steps.reduce((s, st) => s + st.distance_meters, 0)
        : Math.round(c.gapM * 10) / 10,
      is_routed: true,
      from_label: c.from_label,
      to_label: c.to_label,
    };
  });

  const visitEvents = events.filter((e) => e.type === "visit");
  // First visit at each rounded coordinate (its place id picks the demo landmark).
  const uniqueCoords = new Map<string, VisitRow>();
  for (const ev of visitEvents) {
    const key = `${Math.round(ev.data.lat * 1e5) / 1e5},${Math.round(ev.data.lon * 1e5) / 1e5}`;
    if (!uniqueCoords.has(key)) uniqueCoords.set(key, ev.data);
  }

  await report({
    stage: "Resolving place names",
    detail: `${uniqueCoords.size} locations`,
    percent: 76,
    done: 0,
    total: uniqueCoords.size,
  });

  const placeNames = new Map<
    string,
    { name: string; address: string; data: Record<string, unknown>; short?: string }
  >();
  let placeDone = 0;
  const placeTotal = uniqueCoords.size;
  const placeBudget: LiveLookupBudget = { live: MAX_LIVE_PLACE_LOOKUPS };
  // Concurrent like the journeys: cache hits overlap, and live lookups stay one per
  // NOMINATIM_SPACING_MS through the budget's reserved slots.
  await mapLimit([...uniqueCoords], DAY_ROUTE_CONCURRENCY, async ([key, visit]) => {
    placeDone += 1;
    await report({
      stage: "Resolving place names",
      detail: `Lookup ${placeDone}/${placeTotal}`,
      percent: placeTotal === 0 ? 95 : 76 + Math.round((placeDone / placeTotal) * 19),
      done: placeDone,
      total: placeTotal,
    });

    const landmark = tenant === "demo" ? landmarkForPlaceId(visit.placeId) : null;
    if (landmark) {
      placeNames.set(key, {
        name: landmark.name,
        address: landmark.address,
        short: landmark.short_address,
        data: {
          address: {
            road: landmark.short_address,
            city: landmark.address.split(",").at(-1)?.trim() || "",
          },
        },
      });
    } else {
      placeNames.set(key, await resolveCoords(db, visit.lat, visit.lon, placeBudget));
    }
  });

  await report({ stage: "Assembling day view", percent: 97 });

  const enrichedVisits = [];
  const visitNameByEvent = new Map<number, string>();
  let stopNumber = 0;
  for (let idx = 0; idx < events.length; idx++) {
    const ev = events[idx];
    if (ev.type !== "visit") continue;
    const v = ev.data;
    const vd = visitToApi(v) as Record<string, unknown>;
    vd.note = overrides.get(`visit|${v.start}`)?.note ?? null;

    let prevMode: string | null = null;
    for (let j = idx - 1; j >= 0; j--) {
      const prev = events[j];
      if (prev.type === "activity") {
        prevMode = prev.data.mode;
        break;
      }
    }
    vd.arrived_by = prevMode;

    let nextMode: string | null = null;
    for (let j = idx + 1; j < events.length; j++) {
      const next = events[j];
      if (next.type === "activity") {
        nextMode = next.data.mode;
        break;
      }
    }
    vd.departed_by = nextMode;

    stopNumber += 1;
    vd.stop_number = stopNumber;
    vd.total_stops = visitEvents.length;

    const coordKey = `${Math.round(v.lat * 1e5) / 1e5},${Math.round(v.lon * 1e5) / 1e5}`;
    const placeInfo = placeNames.get(coordKey) ?? { name: "", address: "", data: {} };
    const userLabel = v.placeKey ? userPlaceLabels.get(v.placeKey) : undefined;
    // The user's name first, then Google's own name from the export, then geocoding.
    vd.place_name = userLabel || cleanGoogleName(v.googleName) || placeInfo.name;
    vd.place_address = placeInfo.address;
    if ("short" in placeInfo && placeInfo.short) {
      vd.place_short_address = placeInfo.short;
    } else {
      const addr = (placeInfo.data.address as Record<string, string>) ?? {};
      const parts: string[] = [];
      if (addr.road && addr.road !== placeInfo.name) parts.push(addr.road);
      const suburb = addr.suburb || addr.neighbourhood || addr.quarter || "";
      if (suburb) parts.push(suburb);
      const city = addr.city || addr.town || addr.village || "";
      if (city) parts.push(city);
      vd.place_short_address = parts.join(", ");
    }
    if (typeof vd.place_name === "string" && vd.place_name) visitNameByEvent.set(idx, vd.place_name);
    enrichedVisits.push(vd);
  }

  const resolveName = (cluster: string | null | undefined, lat: number, lon: number) => {
    const key = `${Math.round(lat * 1e5) / 1e5},${Math.round(lon * 1e5) / 1e5}`;
    const info = placeNames.get(key);
    if (info?.name && info.name !== "Unknown") return info.name;
    return cluster ?? "";
  };

  // Name each journey after the stays either side of it, exactly as the visit cards
  // show them. Matching on cluster picked the first visit of the day in the same
  // area, so walks around town all read "first place -> first place".
  const endName = (eventIdx: number | null) => {
    if (eventIdx === null) return null;
    const visit = events[eventIdx].data as VisitRow;
    return visitNameByEvent.get(eventIdx) || resolveName(visit.cluster, visit.lat, visit.lon) || visit.cluster;
  };
  for (const a of enrichedActivities) {
    const ends = journeyEnds.get(a);
    if (!ends) continue;
    a.from_place = endName(ends.from);
    a.to_place = endName(ends.to);
  }

  for (const c of connectors) {
    c.from_label = resolveName(c.from_label, c.from_lat, c.from_lon) || c.from_label;
    c.to_label = resolveName(c.to_label, c.to_lat, c.to_lon) || c.to_label;
  }

  await report({ stage: "Ready", percent: 100 });

  return {
    date,
    visits: enrichedVisits,
    activities: enrichedActivities,
    connectors,
    total_distance_miles: day.totalDistanceMiles,
    modes: day.modes,
    clusters: day.clusters,
  };
}

/** Load and build a day on one connection (scripts and tests). */
export async function getDay(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  date: string,
  onProgress?: (event: DayProgressEvent) => void | Promise<void>,
  sourceIds?: string[],
  opts?: { compare?: boolean; signal?: AbortSignal },
) {
  await onProgress?.({ stage: "Loading day records", detail: date, percent: 2 });
  const rows = await loadDayRows(db, tenant, date, sourceIds);
  if (!rows) return { error: "No data for this date" };
  return buildDay(db, tenant, date, rows, onProgress, opts);
}

export async function getSourceById(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  sourceId: string,
) {
  const existing = await db
    .select()
    .from(dataSources)
    .where(and(eq(dataSources.tenant, tenant), eq(dataSources.id, sourceId)))
    .limit(1);
  return existing[0] ?? null;
}

export async function listSources(db: ReturnType<typeof createDb>, tenant: TenantId) {
  const [sources, visitRows, activityRows] = await Promise.all([
    db.select().from(dataSources).where(eq(dataSources.tenant, tenant)),
    db
      .select({ sourceId: visits.sourceId, n: sql<number>`count(*)::int` })
      .from(visits)
      .where(eq(visits.tenant, tenant))
      .groupBy(visits.sourceId),
    db
      .select({ sourceId: activities.sourceId, n: sql<number>`count(*)::int` })
      .from(activities)
      .where(eq(activities.tenant, tenant))
      .groupBy(activities.sourceId),
  ]);
  sources.sort(
    (a: { createdAt: Date }, b: { createdAt: Date }) =>
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );

  const visitCountBySource = new Map(visitRows.map((r) => [r.sourceId, r.n]));
  const activityCountBySource = new Map(activityRows.map((r) => [r.sourceId, r.n]));
  return sources.map((s) => ({
    id: s.id,
    label: s.label,
    color: s.color ?? null,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    visitCount: visitCountBySource.get(s.id) ?? 0,
    activityCount: activityCountBySource.get(s.id) ?? 0,
  }));
}

export async function renameSource(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  sourceId: string,
  label: string,
) {
  const trimmed = label.trim();
  if (!trimmed) return { error: "Label is required" as const };

  const existing = await db
    .select()
    .from(dataSources)
    .where(and(eq(dataSources.tenant, tenant), eq(dataSources.id, sourceId)))
    .limit(1);
  if (!existing[0]) return { error: "Source not found" as const };

  try {
    await db
      .update(dataSources)
      .set({ label: trimmed, updatedAt: new Date() })
      .where(and(eq(dataSources.tenant, tenant), eq(dataSources.id, sourceId)));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("unique") || message.includes("duplicate")) {
      return { error: "A source with that label already exists" as const };
    }
    throw err;
  }

  return { id: sourceId, label: trimmed };
}

export async function patchSource(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  sourceId: string,
  patch: { label?: string; color?: PlaceColorToken | null },
) {
  const existing = await db
    .select()
    .from(dataSources)
    .where(and(eq(dataSources.tenant, tenant), eq(dataSources.id, sourceId)))
    .limit(1);
  if (!existing[0]) return { error: "Source not found" as const };

  const nextLabel = patch.label !== undefined ? patch.label.trim() : existing[0].label;
  if (!nextLabel) return { error: "Label is required" as const };

  try {
    await db
      .update(dataSources)
      .set({
        label: nextLabel,
        ...(patch.color !== undefined ? { color: patch.color } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(dataSources.tenant, tenant), eq(dataSources.id, sourceId)));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("unique") || message.includes("duplicate")) {
      return { error: "A source with that label already exists" as const };
    }
    throw err;
  }

  return {
    id: sourceId,
    label: nextLabel,
    color: patch.color !== undefined ? patch.color : existing[0].color ?? null,
  };
}

export async function removeSource(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  sourceId: string,
) {
  const existing = await db
    .select()
    .from(dataSources)
    .where(and(eq(dataSources.tenant, tenant), eq(dataSources.id, sourceId)))
    .limit(1);
  if (!existing[0]) return { error: "Source not found" as const };
  await deleteSourceData(db, { tenant, sourceId, aggregates: "mark-stale" });
  return { ok: true as const };
}

export async function getImportStatus(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
) {
  const [visitCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(visits)
    .where(eq(visits.tenant, tenant));

  await failStaleImportJobs(db, tenant);
  const jobs = await db
    .select()
    .from(importJobs)
    .where(eq(importJobs.tenant, tenant))
    .orderBy(desc(importJobs.createdAt))
    .limit(5);

  const sources = await listSources(db, tenant);

  const sample = await db
    .select({ start: visits.start, date: visits.date })
    .from(visits)
    .where(eq(visits.tenant, tenant))
    .limit(250);
  const settings = await getUserSettings(db, tenant);
  const timezoneWarning = timezoneSkewWarning(sample, settings.timezone);

  return {
    hasData: (visitCount?.count ?? 0) > 0,
    visitCount: visitCount?.count ?? 0,
    sourceCount: sources.length,
    sources,
    latestJob: jobs[0]
      ? {
          id: jobs[0].id,
          sourceId: jobs[0].sourceId,
          status: jobs[0].status,
          error: jobs[0].error,
          visitCount: jobs[0].visitCount,
          activityCount: jobs[0].activityCount,
          parsedCount: jobs[0].parsedCount,
          merge: jobs[0].merge,
          chosenFile: jobs[0].chosenFile,
          createdAt: jobs[0].createdAt,
          updatedAt: jobs[0].updatedAt,
        }
      : null,
    recentJobs: jobs.map((j) => ({
      id: j.id,
      sourceId: j.sourceId,
      status: j.status,
      error: j.error,
      visitCount: j.visitCount,
      activityCount: j.activityCount,
      parsedCount: j.parsedCount,
      merge: j.merge,
      chosenFile: j.chosenFile,
      createdAt: j.createdAt,
      updatedAt: j.updatedAt,
    })),
    timezoneWarning,
  };
}

export async function createImportJob(
  db: ReturnType<typeof createDb>,
  opts: {
    id: string;
    tenant: TenantId;
    sourceId: string;
    userId: string;
    /** Null for browser imports, which never upload the file. */
    r2Key: string | null;
    status?: ImportJobStatus;
    merge?: boolean;
    chosenFile?: string | null;
  },
) {
  const now = new Date();
  await db.insert(importJobs).values({
    id: opts.id,
    tenant: opts.tenant,
    sourceId: opts.sourceId,
    userId: opts.userId,
    status: opts.status ?? "pending",
    merge: opts.merge ?? false,
    chosenFile: opts.chosenFile ?? null,
    r2Key: opts.r2Key,
    createdAt: now,
    updatedAt: now,
  });
}

export async function getImportJob(
  db: ReturnType<typeof createDb>,
  jobId: string,
  tenant: TenantId,
) {
  const rows = await db
    .select()
    .from(importJobs)
    .where(and(eq(importJobs.id, jobId), eq(importJobs.tenant, tenant)))
    .limit(1);
  return rows[0] ?? null;
}

/** An open import with no activity for this long died without reporting. */
export const STALE_IMPORT_MS = IMPORT_IDLE_MS;

/**
 * Fail this tenant's pending/processing jobs that have not moved for STALE_IMPORT_MS,
 * and remove the rows those jobs had uploaded so far.
 */
export async function failStaleImportJobs(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  now = Date.now(),
) {
  const stale = await db
    .update(importJobs)
    .set({
      status: "error",
      error: "Import stopped without finishing. Upload the file again.",
      updatedAt: new Date(now),
    })
    .where(
      and(
        eq(importJobs.tenant, tenant),
        or(eq(importJobs.status, "pending"), eq(importJobs.status, "processing")),
        lt(importJobs.updatedAt, new Date(now - STALE_IMPORT_MS)),
      ),
    )
    .returning({ id: importJobs.id, sourceId: importJobs.sourceId });
  for (const job of stale) await discardImportJobRows(db, tenant, job);
}

export async function getActiveImportJob(db: ReturnType<typeof createDb>, tenant: TenantId) {
  await failStaleImportJobs(db, tenant);
  const rows = await db
    .select()
    .from(importJobs)
    .where(
      and(
        eq(importJobs.tenant, tenant),
        or(eq(importJobs.status, "pending"), eq(importJobs.status, "processing")),
      ),
    )
    .orderBy(desc(importJobs.createdAt))
    .limit(1);
  return rows[0] ?? null;
}

export async function updateImportJob(
  db: ReturnType<typeof createDb>,
  jobId: string,
  patch: {
    status?: ImportJobStatus;
    error?: string | null;
    visitCount?: number;
    activityCount?: number;
    parsedCount?: number;
    notifiedAt?: Date;
  },
  tenant: TenantId,
) {
  await db
    .update(importJobs)
    .set({
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.status === "ready" || patch.status === "processing"
        ? { error: patch.error ?? null }
        : patch.error !== undefined
          ? { error: patch.error }
          : {}),
      ...(patch.visitCount !== undefined ? { visitCount: patch.visitCount } : {}),
      ...(patch.activityCount !== undefined ? { activityCount: patch.activityCount } : {}),
      ...(patch.parsedCount !== undefined ? { parsedCount: patch.parsedCount } : {}),
      ...(patch.notifiedAt !== undefined ? { notifiedAt: patch.notifiedAt } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(importJobs.id, jobId), eq(importJobs.tenant, tenant)));
}

export async function getAccountExportPayload(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  opts?: { vrmEncryptionKey?: string },
) {
  const overview = await getOverview(db, tenant);
  const sources = await listSources(db, tenant);
  const settings = await getUserSettings(db, tenant);
  const labels = await listPlaceLabels(db, tenant);
  const presets = await listFilterPresets(db, tenant);
  const merges = await db
    .select({ placeKey: placeMerges.placeKey, intoKey: placeMerges.intoKey, updatedAt: placeMerges.updatedAt })
    .from(placeMerges)
    .where(eq(placeMerges.tenant, tenant))
    .orderBy(placeMerges.intoKey, placeMerges.placeKey);
  const trips = await listNamedTripsCatalog(db, tenant);
  const chapters = await listChaptersCatalog(db, tenant);
  const overrides = await db
    .select({
      kind: timelineOverrides.kind,
      itemStart: timelineOverrides.itemStart,
      note: timelineOverrides.note,
      mode: timelineOverrides.mode,
      lat: timelineOverrides.lat,
      lon: timelineOverrides.lon,
      placeKey: timelineOverrides.placeKey,
      newStart: timelineOverrides.newStart,
      newEnd: timelineOverrides.newEnd,
      business: timelineOverrides.business,
      purpose: timelineOverrides.purpose,
      updatedAt: timelineOverrides.updatedAt,
    })
    .from(timelineOverrides)
    .where(eq(timelineOverrides.tenant, tenant))
    .orderBy(timelineOverrides.itemStart);
  const hidden = await db
    .select({
      kind: hiddenItems.kind,
      itemStart: hiddenItems.itemStart,
      date: hiddenItems.date,
      row: hiddenItems.row,
      hiddenAt: hiddenItems.hiddenAt,
    })
    .from(hiddenItems)
    .where(eq(hiddenItems.tenant, tenant))
    .orderBy(hiddenItems.itemStart);
  const sub = await getSubscription(db, tenant);
  const subscription = sub
    ? {
        status: sub.status,
        currentPeriodEnd: sub.currentPeriodEnd ? sub.currentPeriodEnd.toISOString() : null,
        graceUntil: sub.graceUntil ? sub.graceUntil.toISOString() : null,
        updatedAt: sub.updatedAt ? sub.updatedAt.toISOString() : null,
      }
    : null;
  const days = await db
    .select()
    .from(dayStats)
    .where(eq(dayStats.tenant, tenant))
    .orderBy(dayStats.date);
  const analytics = await db
    .select({
      key: analyticsCache.key,
      data: analyticsCache.data,
      updatedAt: analyticsCache.updatedAt,
    })
    .from(analyticsCache)
    .where(and(eq(analyticsCache.tenant, tenant), sql`left(${analyticsCache.key}, 1) <> '_'`));
  const imports = await listImportJobsCatalog(db, tenant);
  const rawExports = await db
    .select()
    .from(exportJobs)
    .where(eq(exportJobs.tenant, tenant))
    .orderBy(desc(exportJobs.createdAt));
  const exportsList = rawExports.map((row) => ({
    id: row.id,
    status: row.status,
    error: sanitizeJobError(row.error),
    visitCount: row.visitCount ?? null,
    activityCount: row.activityCount ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));

  const rawVehicles = await db
    .select()
    .from(brimVehicles)
    .where(eq(brimVehicles.tenant, tenant));
  const vrmKeyBytes = opts?.vrmEncryptionKey ? decodeVrmKey(opts.vrmEncryptionKey) : undefined;
  const vehicles = await Promise.all(
    rawVehicles.map(async (row) => {
      let vrm: string | null = null;
      if (row.vrmEncrypted && vrmKeyBytes) {
        vrm = (await decryptVrm(vrmKeyBytes, row.vrmEncrypted)) ?? null;
      }
      return {
        id: row.id,
        nickname: row.nickname,
        kind: row.kind,
        propulsion: row.propulsion,
        make: row.make,
        model: row.model,
        derivative: row.derivative,
        transmission: row.transmission,
        year: row.year,
        engineCc: row.engineCc,
        co2Gkm: row.co2Gkm,
        euroStatus: row.euroStatus,
        euroStatusSource: row.euroStatusSource,
        officialConsumption: row.officialConsumption,
        officialUnit: row.officialUnit,
        officialCycle: row.officialCycle,
        tankLitres: row.tankLitres,
        batteryKwhUsable: row.batteryKwhUsable,
        hasHeatPump: row.hasHeatPump,
        vcaMatchId: row.vcaMatchId,
        vrm,
        createdAt: row.createdAt,
      };
    }),
  );
  const tariffs = await db.select().from(brimTariffs).where(eq(brimTariffs.tenant, tenant));
  const calibrations = await db
    .select()
    .from(brimCalibrations)
    .where(eq(brimCalibrations.tenant, tenant));
  const fillUps = await db
    .select()
    .from(brimFillUps)
    .where(eq(brimFillUps.tenant, tenant))
    .orderBy(desc(brimFillUps.occurredAt));
  const journeys = await db
    .select()
    .from(brimJourneys)
    .where(eq(brimJourneys.tenant, tenant))
    .orderBy(desc(brimJourneys.createdAt));
  const savedPlaces = await db
    .select()
    .from(brimSavedPlaces)
    .where(eq(brimSavedPlaces.tenant, tenant));
  const brimSettingsRows = await db
    .select()
    .from(brimSettings)
    .where(eq(brimSettings.tenant, tenant))
    .limit(1);

  return {
    overview,
    sources,
    settings,
    labels,
    placeMerges: merges,
    filterPresets: presets,
    namedTrips: trips,
    lifeChapters: chapters,
    timelineOverrides: overrides,
    hiddenItems: hidden,
    subscription,
    dayStats: days,
    analytics,
    importJobs: imports,
    exportJobs: exportsList,
    journeyCost: {
      vehicles,
      tariffs,
      calibrations,
      fillUps,
      journeys,
      savedPlaces,
      settings: brimSettingsRows[0] ?? null,
    },
  };
}

const EXPORT_PAGE = 1000;

export async function listVisitExportPage(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  afterId: number,
) {
  return db
    .select()
    .from(visits)
    .where(and(eq(visits.tenant, tenant), gt(visits.id, afterId)))
    .orderBy(visits.id)
    .limit(EXPORT_PAGE);
}

export async function listActivityExportPage(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  afterId: number,
) {
  return db
    .select()
    .from(activities)
    .where(and(eq(activities.tenant, tenant), gt(activities.id, afterId)))
    .orderBy(activities.id)
    .limit(EXPORT_PAGE);
}

export async function createExportJob(
  db: ReturnType<typeof createDb>,
  opts: {
    id: string;
    tenant: TenantId;
    userId: string;
    r2Key: string;
    status?: ExportJobStatus;
  },
) {
  const now = new Date();
  await db.insert(exportJobs).values({
    id: opts.id,
    tenant: opts.tenant,
    userId: opts.userId,
    status: opts.status ?? "pending",
    r2Key: opts.r2Key,
    createdAt: now,
    updatedAt: now,
  });
}

export async function getExportJob(
  db: ReturnType<typeof createDb>,
  jobId: string,
  tenant: TenantId,
) {
  const rows = await db
    .select()
    .from(exportJobs)
    .where(and(eq(exportJobs.id, jobId), eq(exportJobs.tenant, tenant)))
    .limit(1);
  return rows[0] ?? null;
}

export async function getActiveExportJob(db: ReturnType<typeof createDb>, tenant: TenantId) {
  const rows = await db
    .select()
    .from(exportJobs)
    .where(eq(exportJobs.tenant, tenant))
    .orderBy(desc(exportJobs.createdAt))
    .limit(8);
  return rows.find((row) => row.status === "pending" || row.status === "processing") ?? null;
}

export async function updateExportJob(
  db: ReturnType<typeof createDb>,
  jobId: string,
  tenant: TenantId,
  patch: {
    status?: ExportJobStatus;
    error?: string | null;
    visitCount?: number;
    activityCount?: number;
    r2Key?: string | null;
  },
) {
  await db
    .update(exportJobs)
    .set({
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.error !== undefined ? { error: patch.error } : {}),
      ...(patch.visitCount !== undefined ? { visitCount: patch.visitCount } : {}),
      ...(patch.activityCount !== undefined ? { activityCount: patch.activityCount } : {}),
      ...(patch.r2Key !== undefined ? { r2Key: patch.r2Key } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(exportJobs.id, jobId), eq(exportJobs.tenant, tenant)));
}

export async function emailForTenant(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
): Promise<{ email: string; role: string } | null> {
  if (tenant === "demo") return null;
  const rows = await db
    .select({ email: user.email, role: user.role })
    .from(user)
    .where(eq(user.id, tenant))
    .limit(1);
  const row = rows[0];
  if (!row?.email) return null;
  return { email: row.email, role: row.role ?? "user" };
}

export { ensureDataSource, importSourceData };

export async function getSubscription(db: ReturnType<typeof createDb>, tenant: TenantId) {
  const rows = await db.select().from(subscriptions).where(eq(subscriptions.tenant, tenant)).limit(1);
  return rows[0] ?? null;
}

export async function getUserSettings(db: ReturnType<typeof createDb>, tenant: TenantId) {
  const rows = await db.select().from(userSettings).where(eq(userSettings.tenant, tenant)).limit(1);
  return (
    rows[0] ?? {
      tenant,
      distanceUnit: "mi" as DistanceUnit,
      timezone: null,
      monthlyRecapEnabled: false,
      monthlyRecapLastYm: null,
      mapBookmarks: [] as MapBookmark[],
      mapTileDarkUrl: null as string | null,
      mapTileLightUrl: null as string | null,
      retentionYears: null as number | null,
      updatedAt: new Date(),
    }
  );
}

/** Choices offered for auto-delete; anything else is rejected. */
export const RETENTION_YEAR_OPTIONS = [1, 2, 3, 5, 10] as const;

/** First date kept when only the last `years` years are retained. */
export function retentionCutoff(years: number, now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()));
  return d.toISOString().slice(0, 10);
}

/** Delete this tenant's history from before its retention cutoff. */
export async function applyRetention(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  years: number,
  now = new Date(),
) {
  const cutoff = retentionCutoff(years, now);
  const dayBefore = new Date(Date.parse(cutoff) - 86_400_000).toISOString().slice(0, 10);
  const res = await deleteDateRange(db, { tenant, from: "0001-01-01", to: dayBefore, aggregates: "mark-stale" });
  await db.delete(dayStats).where(and(eq(dayStats.tenant, tenant), lt(dayStats.date, cutoff)));
  await db
    .delete(timelineOverrides)
    .where(
      and(
        eq(timelineOverrides.tenant, tenant),
        lt(sql`left(${timelineOverrides.itemStart}, 10)`, cutoff),
      ),
    );
  await db.delete(hiddenItems).where(and(eq(hiddenItems.tenant, tenant), lt(hiddenItems.date, cutoff)));
  return res;
}

export async function upsertUserSettings(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  patch: {
    distanceUnit?: DistanceUnit;
    timezone?: string | null;
    monthlyRecapEnabled?: boolean;
    monthlyRecapLastYm?: string | null;
    mapBookmarks?: MapBookmark[];
    mapTileDarkUrl?: string | null;
    mapTileLightUrl?: string | null;
    retentionYears?: number | null;
  },
) {
  const current = await getUserSettings(db, tenant);
  const retentionYears =
    patch.retentionYears === undefined ? (current.retentionYears ?? null) : patch.retentionYears;
  const distanceUnit = patch.distanceUnit ?? current.distanceUnit ?? "mi";
  const timezone = patch.timezone === undefined ? current.timezone : patch.timezone;
  const monthlyRecapEnabled =
    patch.monthlyRecapEnabled === undefined
      ? (current.monthlyRecapEnabled ?? false)
      : patch.monthlyRecapEnabled;
  const monthlyRecapLastYm =
    patch.monthlyRecapLastYm === undefined
      ? (current.monthlyRecapLastYm ?? null)
      : patch.monthlyRecapLastYm;
  const mapBookmarks = patch.mapBookmarks ?? current.mapBookmarks ?? [];
  const mapTileDarkUrl =
    patch.mapTileDarkUrl === undefined
      ? (current.mapTileDarkUrl ?? null)
      : patch.mapTileDarkUrl?.trim() || null;
  const mapTileLightUrl =
    patch.mapTileLightUrl === undefined
      ? (current.mapTileLightUrl ?? null)
      : patch.mapTileLightUrl?.trim() || null;
  const timezoneChanged = patch.timezone !== undefined && patch.timezone !== current.timezone;
  await db
    .insert(userSettings)
    .values({
      tenant,
      distanceUnit,
      timezone,
      monthlyRecapEnabled,
      monthlyRecapLastYm,
      mapBookmarks,
      mapTileDarkUrl,
      mapTileLightUrl,
      retentionYears,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: userSettings.tenant,
      set: {
        distanceUnit,
        timezone,
        monthlyRecapEnabled,
        monthlyRecapLastYm,
        mapBookmarks,
        mapTileDarkUrl,
        mapTileLightUrl,
        retentionYears,
        updatedAt: new Date(),
      },
    });
  if (timezoneChanged) {
    // Local-time analytics are recomputed by the browser (Worker CPU limit).
    await markAggregatesStale(db, tenant);
  }
  return {
    tenant,
    distanceUnit,
    timezone,
    monthlyRecapEnabled,
    monthlyRecapLastYm,
    mapBookmarks,
    mapTileDarkUrl,
    mapTileLightUrl,
    retentionYears,
  };
}

/** Modes a journey can be corrected to (the app's own mode names). */
export const OVERRIDE_MODES = [...new Set(Object.values(TRANSPORT_MODE_MAP))].filter((m) => m !== "unknown");
const OVERRIDE_NOTE_MAX = 500;
/** An override row with no move, new times or business mileage: clearing its note and mode empties it. */
const OVERRIDE_HOLDS_NOTHING_ELSE = sql`${timelineOverrides.lat} is null and ${timelineOverrides.newStart} is null and ${timelineOverrides.business} is not true and ${timelineOverrides.purpose} is null`;

/**
 * Save or clear the user's note and mode fix for one stay or journey. Clearing both
 * deletes the row. Validates against the tenant's own item so ids cannot be probed.
 */
/**
 * Write a journey's corrected mode into its row as well, so mileage by mode, Routes and
 * statistics follow it (not only Day View). No correction means Google's label again;
 * `google_mode` keeps that label whenever the row's mode differs from it.
 */
async function syncJourneyMode(db: ReturnType<typeof createDb>, tenant: TenantId, start: string, mode: string | null) {
  const where = and(eq(activities.tenant, tenant), eq(activities.start, start));
  const rows = await db.select({ mode: activities.mode, googleMode: activities.googleMode }).from(activities).where(where);
  const changes = rows.some((r) => r.mode !== (mode ?? r.googleMode ?? r.mode));
  if (!changes) return;
  await db
    .update(activities)
    .set(
      mode
        ? { mode, googleMode: sql`coalesce(${activities.googleMode}, ${activities.mode})` }
        : { mode: sql`coalesce(${activities.googleMode}, ${activities.mode})`, googleMode: null, modeDetail: null },
    )
    .where(where);
  await markAggregatesStale(db, tenant);
}

export async function saveTimelineOverride(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  input: { kind: unknown; start: unknown; note?: unknown; mode?: unknown },
) {
  if (input.kind !== "visit" && input.kind !== "activity") return { error: "kind must be visit or activity" as const, status: 400 as const };
  if (typeof input.start !== "string" || !input.start || input.start.length > 40) {
    return { error: "start is required" as const, status: 400 as const };
  }
  if (input.note !== undefined && input.note !== null && typeof input.note !== "string") {
    return { error: "note must be text" as const, status: 400 as const };
  }
  const note = typeof input.note === "string" ? input.note.trim().slice(0, OVERRIDE_NOTE_MAX) || null : null;
  let mode: string | null = null;
  if (input.mode !== undefined && input.mode !== null && input.mode !== "") {
    if (input.kind !== "activity") return { error: "Only journeys have a mode" as const, status: 400 as const };
    if (typeof input.mode !== "string" || !OVERRIDE_MODES.includes(input.mode)) {
      return { error: "Unknown mode" as const, status: 400 as const };
    }
    mode = input.mode;
  }
  const kind = input.kind;
  const start = input.start;
  const table = kind === "visit" ? visits : activities;
  const exists = await db
    .select({ start: table.start })
    .from(table)
    .where(and(eq(table.tenant, tenant), eq(table.start, start)))
    .limit(1);
  if (!exists.length) return { error: "Not found" as const, status: 404 as const };
  if (kind === "activity") await syncJourneyMode(db, tenant, start, mode);

  // A stay whose times were changed keeps its note under its original start.
  const key = await overrideKey(db, tenant, kind, start);
  const where = and(
    eq(timelineOverrides.tenant, tenant),
    eq(timelineOverrides.kind, kind),
    eq(timelineOverrides.itemStart, key),
  );
  if (!note && !mode) {
    // Keep the row when it also holds a move, new times or business mileage; only clear the note and mode.
    await db
      .delete(timelineOverrides)
      .where(and(where, OVERRIDE_HOLDS_NOTHING_ELSE));
    await db.update(timelineOverrides).set({ note: null, mode: null, updatedAt: new Date() }).where(where);
    return { kind, start, note: null, mode: null };
  }
  await db
    .insert(timelineOverrides)
    .values({ tenant, kind, itemStart: key, note, mode, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: [timelineOverrides.tenant, timelineOverrides.kind, timelineOverrides.itemStart],
      set: { note, mode, updatedAt: new Date() },
    });
  return { kind, start, note, mode };
}

export function filterHiddenSearchPlaces<T extends { cluster?: string | null }>(
  places: T[],
  hidden: Set<string>,
): T[] {
  if (!hidden.size) return places;
  return places.filter((p) => !p.cluster || !hidden.has(p.cluster));
}

/** A name for a place with no label or Google name: its stay type, never a raw place id. */
export function searchFallbackLabel(cluster: string, semanticType: string | null | undefined): string {
  if (!/^[gc]:/.test(cluster)) return cluster;
  const type = semanticType?.replace(/^TYPE_/, "").replace(/_/g, " ").trim();
  if (!type || /^unknown$/i.test(type)) return "Unnamed place";
  return type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
}

/** Escape LIKE wildcards so a search for "100%" or "a_b" stays literal. */
export function escapeLikeTerm(term: string): string {
  return term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * The indexed copy of a searchable text column: each character followed by a
 * space. pg_trgm indexes three-character trigrams, so a two-character search
 * ("ho") would otherwise have no trigram to use and fall back to a full scan.
 * This expression must stay identical to the one in schema.ts and the
 * generated migration for the GIN index to match.
 */
export function paddedSearchExpression(column: SQLWrapper) {
  return sql`regexp_replace(lower(${column}), '(.)', '\\1 ', 'g')`;
}

/** LIKE pattern (with literal % and _ escaped) matching a padded search column. */
export function paddedLikePattern(term: string): string {
  const chars: string[] = [];
  for (const ch of term.toLowerCase()) {
    chars.push(ch === "\\" || ch === "%" || ch === "_" ? `\\${ch}` : ch);
  }
  return `%${chars.join(" ")} %`;
}

/** Day rows are keyed by ISO date, so only a date-shaped term can match one. */
export function isDateLikeTerm(term: string): boolean {
  return /^[0-9][0-9-]*$/.test(term);
}

export async function searchTenant(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  q: string,
) {
  const term = q.trim().slice(0, 80);
  if (term.length < 2) return { places: [], days: [] };
  const like = `%${escapeLikeTerm(term)}%`;
  const paddedLike = paddedLikePattern(term);
  const needle = term.toLowerCase();
  const hidden = await hiddenPlaceKeySet(db, tenant);
  const labelText = paddedSearchExpression(placeLabels.label);
  // Only labels that match come back, not every label the tenant has ever set.
  const matchedLabels = await db
    .select({ placeKey: placeLabels.placeKey, label: placeLabels.label })
    .from(placeLabels)
    .where(
      and(
        eq(placeLabels.tenant, tenant),
        eq(placeLabels.hidden, false),
        or(sql`${labelText} like ${paddedLike}`, sql`${placeLabels.tags}::text ilike ${like}`),
      ),
    )
    .limit(30);
  const labelKeys = matchedLabels.map((row) => row.placeKey);
  // Google's own place names too: "Main Building" or "The Gym" were not findable by name.
  const clusterMatch = [
    sql`${paddedSearchExpression(visits.cluster)} like ${paddedLike}`,
    sql`${paddedSearchExpression(visits.semanticType)} like ${paddedLike}`,
    sql`${paddedSearchExpression(visits.googleName)} like ${paddedLike}`,
  ];
  if (labelKeys.length) {
    clusterMatch.push(inArray(visits.cluster, labelKeys), inArray(visits.placeKey, labelKeys));
  }
  const rows = await db
    .select({
      cluster: visits.cluster,
      placeKey: visits.placeKey,
      googleName: visits.googleName,
      semanticType: visits.semanticType,
      lat: visits.lat,
      lon: visits.lon,
      date: visits.date,
    })
    .from(visits)
    .where(and(eq(visits.tenant, tenant), or(...clusterMatch)))
    .orderBy(desc(visits.date))
    .limit(40);
  // A region-name match links to the region; anything else (a label, Home, Work) to the real place.
  const places = rows.map(({ placeKey, googleName, ...row }) => ({
    ...row,
    googleName: cleanGoogleName(googleName),
    cluster: row.cluster.toLowerCase().includes(needle) || !placeKey ? row.cluster : placeKey,
  }));
  const unique: typeof places = [];
  const seen = new Set<string>();
  for (const row of places) {
    if (seen.has(row.cluster)) continue;
    seen.add(row.cluster);
    unique.push(row);
  }
  const visiblePlaces = filterHiddenSearchPlaces(unique, hidden).slice(0, 30);
  // Labels for the places actually shown, fetched by key.
  const shownKeys = [...new Set(visiblePlaces.map((p) => p.cluster).filter(Boolean))];
  const shownLabels = shownKeys.length
    ? await db
        .select({ placeKey: placeLabels.placeKey, label: placeLabels.label })
        .from(placeLabels)
        .where(
          and(
            eq(placeLabels.tenant, tenant),
            eq(placeLabels.hidden, false),
            inArray(placeLabels.placeKey, shownKeys),
          ),
        )
    : [];
  const labelByKey = new Map(
    [...matchedLabels, ...shownLabels].map((row) => [row.placeKey, row.label] as const),
  );
  const isoDay = /^\d{4}-\d{2}-\d{2}$/.test(term);
  // A word can never match an ISO date, so skip the day scan for one.
  const days = !isDateLikeTerm(term)
    ? []
    : isoDay
      ? await db
          .select()
          .from(dayStats)
          .where(and(eq(dayStats.tenant, tenant), eq(dayStats.date, term)))
          .limit(5)
      : await db
          .select()
          .from(dayStats)
          .where(and(eq(dayStats.tenant, tenant), sql`${dayStats.date} like ${like}`))
          .limit(20);
  return {
    places: visiblePlaces.map(({ googleName, semanticType, ...p }) => ({
      ...p,
      label: (p.cluster && labelByKey.get(p.cluster)) || googleName || searchFallbackLabel(p.cluster, semanticType),
    })),
    days,
  };
}

export async function upsertPlaceLabel(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  patch: {
    placeKey: string;
    label?: string;
    hidden?: boolean;
    favourite?: boolean;
    color?: PlaceColorToken | null;
    tags?: string[];
  },
) {
  const placeKey = patch.placeKey.slice(0, 200);
  const rows = await db
    .select()
    .from(placeLabels)
    .where(and(eq(placeLabels.tenant, tenant), eq(placeLabels.placeKey, placeKey)))
    .limit(1);
  const current = rows[0];
  const label =
    (patch.label !== undefined ? patch.label.trim() : current?.label)?.slice(0, 200) || placeKey;
  const hidden = patch.hidden ?? current?.hidden ?? false;
  const favourite = patch.favourite ?? current?.favourite ?? false;
  const color = patch.color !== undefined ? patch.color : (current?.color ?? null);
  const tags = patch.tags ?? current?.tags ?? [];
  const now = new Date();
  await db
    .insert(placeLabels)
    .values({ tenant, placeKey, label, hidden, favourite, color, tags, updatedAt: now })
    .onConflictDoUpdate({
      target: [placeLabels.tenant, placeLabels.placeKey],
      set: { label, hidden, favourite, color, tags, updatedAt: now },
    });
  return { placeKey, label, hidden, favourite, color, tags };
}

export async function listPlaceLabels(db: ReturnType<typeof createDb>, tenant: TenantId) {
  return db.select().from(placeLabels).where(eq(placeLabels.tenant, tenant));
}

export const FILTER_PRESETS_MAX = 8;

export type FilterPresetInput = { name: string; path: string };

/** Validate and normalise a saved view before touching the tenant table. */
export function parseFilterPresetInput(
  input: unknown,
): { ok: true; value: FilterPresetInput } | { ok: false; error: string } {
  if (!input || typeof input !== "object") return { ok: false, error: "JSON body required" };
  const body = input as { name?: unknown; path?: unknown };
  if (typeof body.name !== "string" || typeof body.path !== "string") {
    return { ok: false, error: "name and path are required" };
  }
  const name = body.name.replace(/\s+/g, " ").trim().slice(0, 40);
  if (!name) return { ok: false, error: "name is required" };
  const path = body.path.trim();
  if (!path || path.length > 2000 || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) {
    return { ok: false, error: "path must be an app path" };
  }
  return { ok: true, value: { name, path } };
}

export async function listFilterPresets(db: ReturnType<typeof createDb>, tenant: TenantId) {
  return db
    .select({
      id: filterPresets.id,
      name: filterPresets.name,
      path: filterPresets.path,
      createdAt: filterPresets.createdAt,
      updatedAt: filterPresets.updatedAt,
    })
    .from(filterPresets)
    .where(eq(filterPresets.tenant, tenant))
    .orderBy(desc(filterPresets.updatedAt));
}

export async function saveFilterPreset(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  input: unknown,
): Promise<
  | { preset: { id: string; name: string; path: string; createdAt: Date; updatedAt: Date } }
  | { error: string }
> {
  const parsed = parseFilterPresetInput(input);
  if (!parsed.ok) return { error: parsed.error };
  const { name, path } = parsed.value;
  const existing = await db
    .select({ id: filterPresets.id })
    .from(filterPresets)
    .where(and(eq(filterPresets.tenant, tenant), eq(filterPresets.name, name)))
    .limit(1);
  const now = new Date();
  if (existing[0]) {
    const [preset] = await db
      .update(filterPresets)
      .set({ path, updatedAt: now })
      .where(and(eq(filterPresets.tenant, tenant), eq(filterPresets.id, existing[0].id)))
      .returning({
        id: filterPresets.id,
        name: filterPresets.name,
        path: filterPresets.path,
        createdAt: filterPresets.createdAt,
        updatedAt: filterPresets.updatedAt,
      });
    if (preset) return { preset };
  }
  const current = await db
    .select({ id: filterPresets.id })
    .from(filterPresets)
    .where(eq(filterPresets.tenant, tenant));
  if (current.length >= FILTER_PRESETS_MAX) {
    return { error: `At most ${FILTER_PRESETS_MAX} saved views` };
  }
  const [preset] = await db
    .insert(filterPresets)
    .values({ id: crypto.randomUUID(), tenant, name, path, createdAt: now, updatedAt: now })
    .returning({
      id: filterPresets.id,
      name: filterPresets.name,
      path: filterPresets.path,
      createdAt: filterPresets.createdAt,
      updatedAt: filterPresets.updatedAt,
    });
  return { preset };
}

export async function deleteFilterPreset(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  id: string,
) {
  const deleted = await db
    .delete(filterPresets)
    .where(and(eq(filterPresets.tenant, tenant), eq(filterPresets.id, id.slice(0, 100))))
    .returning({ id: filterPresets.id });
  return deleted.length > 0;
}

export async function previewImport(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  opts: {
    records: unknown;
    sourceId?: string;
    timezone?: string | null;
    chosenPath?: string | null;
    candidates?: string[];
  },
) {
  const format = detectTimelineFormat(opts.records);
  const parsed = parseTimelineJson(opts.records);
  const incoming = datesFromParsed(parsed);
  const visitFilters = [eq(visits.tenant, tenant)];
  const activityFilters = [eq(activities.tenant, tenant)];
  if (opts.sourceId) {
    visitFilters.push(eq(visits.sourceId, opts.sourceId));
    activityFilters.push(eq(activities.sourceId, opts.sourceId));
  }
  const existingVisitDates = await db.select({ date: visits.date }).from(visits).where(and(...visitFilters));
  const existingActivityDates = await db
    .select({ date: activities.date })
    .from(activities)
    .where(and(...activityFilters));
  const existing = [...new Set([...existingVisitDates, ...existingActivityDates].map((r) => r.date))];
  const diff = importDayDiff(incoming, existing);
  const existSet = new Set(existing);
  const tz = timezoneSkewWarning(parsed.visits, opts.timezone);
  const existingVisitCount = existingVisitDates.length;
  return {
    chosenPath: opts.chosenPath ?? null,
    candidates: (opts.candidates ?? []).map((p) => p.replace(/\\/g, "/").split("/").pop() || p).slice(0, 20),
    format,
    visitCount: parsed.visits.length,
    activityCount: parsed.activities.length,
    dateMin: incoming[0] ?? null,
    dateMax: incoming[incoming.length - 1] ?? null,
    overlappingDays: diff.overlappingDays,
    newDays: diff.newDays,
    existingDays: diff.existingDays,
    overlappingSample: diff.overlappingSample,
    replaceWouldRemoveVisits: existingVisitCount,
    mergeWouldAppendVisits: parsed.visits.length,
    skipOverlapWouldAppendVisits: parsed.visits.filter((v) => !existSet.has(v.date)).length,
    timezoneWarning: tz,
  };
}

export async function deleteTenantDateRange(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  opts: { from: string; to: string; sourceId?: string },
) {
  if (opts.sourceId) {
    const existing = await getSourceById(db, tenant, opts.sourceId);
    if (!existing) return { error: "Source not found" as const };
  }
  return deleteDateRange(db, { tenant, ...opts, aggregates: "mark-stale" });
}

/** Journeys per rewarm request; a GPS journey can take up to five OSRM calls. */
const REWARM_CAP = 8;

/**
 * Every journey's route_cache key, built the same way Day View routes it: GPS
 * journeys use trace keys, the rest endpoint keys. Shared by progress and rewarm
 * so the two always agree.
 */
async function loadRouteCandidates(db: ReturnType<typeof createDb>, tenant: TenantId) {
  const rows = await db
    .select({
      start: activities.start,
      end: activities.end,
      startLat: activities.startLat,
      startLon: activities.startLon,
      endLat: activities.endLat,
      endLon: activities.endLon,
      mode: activities.mode,
      distanceMeters: activities.distanceMeters,
      path: activities.path,
    })
    .from(activities)
    .where(eq(activities.tenant, tenant));

  // Without neighbouring stops this cannot apply journeyAnchor, so the few journeys
  // whose recorded endpoint gets replaced in Day View are routed on first view instead.
  const candidates: Array<(typeof rows)[number] & { key: string; trace: PathPoint[] | null }> = [];
  for (const a of rows) {
    const trace = journeyTrace(a);
    if (trace && trace.length >= 3) {
      if (RAW_TRACE_MODES.has(a.mode)) continue;
      candidates.push({ ...a, trace, key: traceRouteCacheKey(trace, a.mode) });
      continue;
    }
    if (SKIP.has(a.mode)) continue;
    const profile = MODE_TO_PROFILE[a.mode] ?? "driving";
    candidates.push({
      ...a,
      trace: null,
      key: makeRouteCacheKey(a.startLat, a.startLon, a.endLat, a.endLon, profile),
    });
  }

  const cachedKeys = new Set<string>();
  const keys = [...new Set(candidates.map((c) => c.key))];
  for (let i = 0; i < keys.length; i += 400) {
    const batch = keys.slice(i, i + 400);
    const found = await db
      .select({ key: routeCache.key })
      .from(routeCache)
      .where(inArray(routeCache.key, batch));
    for (const row of found) cachedKeys.add(row.key);
  }
  return { candidates, cachedKeys };
}

export async function rewarmRoutes(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
) {
  const { candidates, cachedKeys } = await withTenant(db, tenant, (tx) =>
    loadRouteCandidates(tx, tenant),
  );
  const seen = new Set<string>();
  const uncached = candidates.filter((c) => {
    if (cachedKeys.has(c.key) || seen.has(c.key)) return false;
    seen.add(c.key);
    return true;
  });
  const batch = uncached.slice(0, REWARM_CAP);
  await mapLimit(batch, 4, async (a) => {
    if (a.trace) await fetchTraceRoute(db, a.trace, a.mode, a.distanceMeters);
    else await fetchRoute(db, a.startLat, a.startLon, a.endLat, a.endLon, a.mode);
  });
  return {
    warmed: batch.length,
    remaining: uncached.length - batch.length,
    cap: REWARM_CAP,
  };
}

async function hiddenPlaceKeySet(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
): Promise<Set<string>> {
  const rows = await db
    .select({ placeKey: placeLabels.placeKey })
    .from(placeLabels)
    .where(and(eq(placeLabels.tenant, tenant), eq(placeLabels.hidden, true)));
  return new Set(rows.map((r) => r.placeKey));
}

export async function wipeTenantData(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  userId: string,
  email?: string,
) {
  await db.delete(visits).where(eq(visits.tenant, tenant));
  await db.delete(activities).where(eq(activities.tenant, tenant));
  await db.delete(dayStats).where(eq(dayStats.tenant, tenant));
  await db.delete(analyticsCache).where(eq(analyticsCache.tenant, tenant));
  await db.delete(importJobs).where(eq(importJobs.tenant, tenant));
  await db.delete(exportJobs).where(eq(exportJobs.tenant, tenant));
  await db.delete(dataSources).where(eq(dataSources.tenant, tenant));
  await db.delete(placeLabels).where(eq(placeLabels.tenant, tenant));
  await db.delete(placeMerges).where(eq(placeMerges.tenant, tenant));
  await db.delete(filterPresets).where(eq(filterPresets.tenant, tenant));
  await db.delete(namedTrips).where(eq(namedTrips.tenant, tenant));
  await db.delete(lifeChapters).where(eq(lifeChapters.tenant, tenant));
  // Notes and transport-mode fixes the user made on their timeline.
  await db.delete(timelineOverrides).where(eq(timelineOverrides.tenant, tenant));
  await db.delete(hiddenItems).where(eq(hiddenItems.tenant, tenant));
  await db.delete(userSettings).where(eq(userSettings.tenant, tenant));
  await db.delete(subscriptions).where(eq(subscriptions.tenant, tenant));
  await db.delete(brimSettings).where(eq(brimSettings.tenant, tenant));
  await db.delete(brimJourneys).where(eq(brimJourneys.tenant, tenant));
  await db.delete(brimSavedPlaces).where(eq(brimSavedPlaces.tenant, tenant));
  // These also cascade from brim_vehicles; deleting by tenant removes any row
  // whose vehicle is already gone and keeps every tenant table listed here
  // (tests/unit/api/account/wipe-tenant.test.ts checks the list is complete).
  await db.delete(brimTariffs).where(eq(brimTariffs.tenant, tenant));
  await db.delete(brimCalibrations).where(eq(brimCalibrations.tenant, tenant));
  await db.delete(brimFillUps).where(eq(brimFillUps.tenant, tenant));
  await db.delete(brimVehicles).where(eq(brimVehicles.tenant, tenant));
  if (email) {
    const escapedEmail = email.replace(/[\\%_]/g, "\\$&");
    await db
      .delete(verification)
      .where(
        or(
          eq(verification.identifier, email),
          sql`${verification.identifier} like ${`%:${escapedEmail}`} escape '\\'`,
          sql`${verification.identifier} like ${`%-${escapedEmail}`} escape '\\'`,
          eq(verification.value, userId),
        ),
      );
  } else {
    await db.delete(verification).where(eq(verification.value, userId));
  }
  await db.delete(session).where(eq(session.userId, userId));
  await db.delete(account).where(eq(account.userId, userId));
  await db.delete(user).where(eq(user.id, userId));
}

void METERS_TO_MILES;

export {
  hideItem,
  restoreItem,
  listHidden,
  editVisit,
  addManualVisit,
  splitVisit,
  mergeVisits,
} from "./timeline-edits";

export { listMileage, markBusinessJourneys } from "./mileage";

export {
  listClusters,
  getCluster,
  listClusterVisits,
  getCorridorDetail,
  getTripRange,
  getRouteLines,
  getHotspotDays,
  getExportRows,
  deletePlaceData,
  getRangeInsights,
  getAreaPoints,
  getAreaDays,
  getTripDaySummaries,
  mergePlaceKeys,
  splitPlaceMerge,
  getOnThisDay,
  listNamedTrips,
  upsertNamedTrip,
  deleteNamedTrip,
  listChapters,
  upsertChapter,
  deleteChapter,
  listImportJobs,
  staffTenantStats,
} from "./catalog";

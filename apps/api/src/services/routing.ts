import type { SQLWrapper } from "drizzle-orm";
import { cleanGoogleName } from "../place-name";
import { overrideKey } from "../timeline-edits";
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
import { osrmRoot } from "../osrm-base";
import {
  classifyFetchError,
  geocodeBreaker,
  recordHttpOutcome,
  resetProviderBreakers,
  routingBreaker,
} from "../circuit-breaker";
import { IMPORT_IDLE_MS, discardImportJobRows } from "../import-session";
import type { Env } from "../env";
import {
  attachPlaceLabels,
  placeMergeMap,
  listChapters as listChaptersCatalog,
  listImportJobs as listImportJobsCatalog,
  listNamedTrips as listNamedTripsCatalog,
} from "../catalog";
import { sanitizeJobError } from "../admin-guards";
import { decodeVrmKey, decryptVrm } from "../brim/vrm-crypto";
import { EXTERNAL_FETCH_TIMEOUT_MS, OSRM_BASE, OSRM_HEADERS } from "./endpoints";
import type { LatLon, LiveLookupBudget } from "./core";
import { mapLimit } from "./geo";

export const MODE_TO_PROFILE: Record<string, string> = {
  walking: "foot",
  cycling: "bike",
  car: "driving",
  bus: "driving",
  train: "driving",
  subway: "driving",
  unknown: "driving",
};
export const SKIP = new Set(["flying", "train", "subway"]);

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
export async function fetchRouteThrough(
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
export function predictViaPoints(trace: PathPoint[] | null, start: LatLon, end: LatLon): [number, number][] {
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
export const RAW_TRACE_MODES = new Set(["flying", "train", "subway"]);
/** Journeys join an adjacent stop with a straight hop only when it is this close. */
export const SNAP_MAX_M = 500;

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


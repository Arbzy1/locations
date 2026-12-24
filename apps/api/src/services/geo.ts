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
import { EXTERNAL_FETCH_TIMEOUT_MS, NOMINATIM } from "./endpoints";
import type { LatLon, LiveLookupBudget } from "./core";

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

export function settlementFromAddress(address: Record<string, string> | undefined): string | null {
  if (!address) return null;
  for (const key of SETTLEMENT_KEYS) {
    const value = (address[key] || "").trim();
    if (value) return value;
  }
  return null;
}

export function makeSettlementPlaceKey(lat: number, lon: number): string {
  return `settlement:${lat.toFixed(5)},${lon.toFixed(5)}`;
}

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
export const SETTLEMENT_MISS = "(none)";

/**
 * Guess town / city / village for coordinates via Nominatim (cached).
 * Reuses street-level place_cache address details when present to avoid extra fetches.
 */
export type PlaceCacheHit = {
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

export function visitToApi(v: VisitRow) {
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

export function activityToApi(a: ActivityRow) {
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


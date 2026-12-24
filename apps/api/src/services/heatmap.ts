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
import { mapLimit, resolveCoords, resolveSettlement, settlementFromAddress, makeSettlementPlaceKey, SETTLEMENT_MISS, type PlaceCacheHit } from "./geo";
import type { LiveLookupBudget } from "./core";
import { getUserSettings } from "./settings";
import { hiddenPlaceKeySet } from "./places";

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


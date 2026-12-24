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
import { hiddenPlaceKeySet } from "./places";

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


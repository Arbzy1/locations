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
import { resolveSettlement } from "./geo";
import type { LiveLookupBudget } from "./core";
import { buildDay } from "./day-build";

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

export type DayProgressEvent = {
  stage: string;
  detail?: string;
  percent: number;
  done?: number;
  total?: number;
};

/** Live Nominatim lookups allowed per Day View for "via" places (cache hits are free). */
export const MAX_LIVE_VIA_LOOKUPS = 8;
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
export const DAY_ROUTE_CONCURRENCY = 4;

/** Live place-name lookups per Day View request (see LiveLookupBudget). */
export const MAX_LIVE_PLACE_LOOKUPS = 10;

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


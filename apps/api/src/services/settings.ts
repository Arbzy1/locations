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

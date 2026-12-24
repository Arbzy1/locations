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
import { getUserSettings } from "./settings";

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


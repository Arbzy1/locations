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
import { getSourceById, listSources } from "./sources";
import { getUserSettings } from "./settings";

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

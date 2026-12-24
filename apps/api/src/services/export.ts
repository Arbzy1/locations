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
import { getOverview } from "./day";
import { listSources } from "./sources";
import { getUserSettings, getSubscription } from "./settings";
import { listFilterPresets, listPlaceLabels } from "./places";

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

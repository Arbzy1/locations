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

export async function hiddenPlaceKeySet(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
): Promise<Set<string>> {
  const rows = await db
    .select({ placeKey: placeLabels.placeKey })
    .from(placeLabels)
    .where(and(eq(placeLabels.tenant, tenant), eq(placeLabels.hidden, true)));
  return new Set(rows.map((r) => r.placeKey));
}


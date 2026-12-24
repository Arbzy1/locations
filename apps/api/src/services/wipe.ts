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
  filterPresets,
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

export async function wipeTenantData(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  userId: string,
  email?: string,
) {
  await db.delete(visits).where(eq(visits.tenant, tenant));
  await db.delete(activities).where(eq(activities.tenant, tenant));
  await db.delete(dayStats).where(eq(dayStats.tenant, tenant));
  await db.delete(analyticsCache).where(eq(analyticsCache.tenant, tenant));
  await db.delete(importJobs).where(eq(importJobs.tenant, tenant));
  await db.delete(exportJobs).where(eq(exportJobs.tenant, tenant));
  await db.delete(dataSources).where(eq(dataSources.tenant, tenant));
  await db.delete(placeLabels).where(eq(placeLabels.tenant, tenant));
  await db.delete(placeMerges).where(eq(placeMerges.tenant, tenant));
  await db.delete(filterPresets).where(eq(filterPresets.tenant, tenant));
  await db.delete(namedTrips).where(eq(namedTrips.tenant, tenant));
  await db.delete(lifeChapters).where(eq(lifeChapters.tenant, tenant));
  // Notes and transport-mode fixes the user made on their timeline.
  await db.delete(timelineOverrides).where(eq(timelineOverrides.tenant, tenant));
  await db.delete(hiddenItems).where(eq(hiddenItems.tenant, tenant));
  await db.delete(userSettings).where(eq(userSettings.tenant, tenant));
  await db.delete(subscriptions).where(eq(subscriptions.tenant, tenant));
  await db.delete(brimSettings).where(eq(brimSettings.tenant, tenant));
  await db.delete(brimJourneys).where(eq(brimJourneys.tenant, tenant));
  await db.delete(brimSavedPlaces).where(eq(brimSavedPlaces.tenant, tenant));
  // These also cascade from brim_vehicles; deleting by tenant removes any row
  // whose vehicle is already gone and keeps every tenant table listed here
  // (tests/unit/api/account/wipe-tenant.test.ts checks the list is complete).
  await db.delete(brimTariffs).where(eq(brimTariffs.tenant, tenant));
  await db.delete(brimCalibrations).where(eq(brimCalibrations.tenant, tenant));
  await db.delete(brimFillUps).where(eq(brimFillUps.tenant, tenant));
  await db.delete(brimVehicles).where(eq(brimVehicles.tenant, tenant));
  if (email) {
    const escapedEmail = email.replace(/[\\%_]/g, "\\$&");
    await db
      .delete(verification)
      .where(
        or(
          eq(verification.identifier, email),
          sql`${verification.identifier} like ${`%:${escapedEmail}`} escape '\\'`,
          sql`${verification.identifier} like ${`%-${escapedEmail}`} escape '\\'`,
          eq(verification.value, userId),
        ),
      );
  } else {
    await db.delete(verification).where(eq(verification.value, userId));
  }
  await db.delete(session).where(eq(session.userId, userId));
  await db.delete(account).where(eq(account.userId, userId));
  await db.delete(user).where(eq(user.id, userId));
}

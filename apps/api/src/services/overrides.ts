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

/** Modes a journey can be corrected to (the app's own mode names). */
export const OVERRIDE_MODES = [...new Set(Object.values(TRANSPORT_MODE_MAP))].filter((m) => m !== "unknown");
const OVERRIDE_NOTE_MAX = 500;
/** An override row with no move, new times or business mileage: clearing its note and mode empties it. */
const OVERRIDE_HOLDS_NOTHING_ELSE = sql`${timelineOverrides.lat} is null and ${timelineOverrides.newStart} is null and ${timelineOverrides.business} is not true and ${timelineOverrides.purpose} is null`;

/**
 * Save or clear the user's note and mode fix for one stay or journey. Clearing both
 * deletes the row. Validates against the tenant's own item so ids cannot be probed.
 */
/**
 * Write a journey's corrected mode into its row as well, so mileage by mode, Routes and
 * statistics follow it (not only Day View). No correction means Google's label again;
 * `google_mode` keeps that label whenever the row's mode differs from it.
 */
async function syncJourneyMode(db: ReturnType<typeof createDb>, tenant: TenantId, start: string, mode: string | null) {
  const where = and(eq(activities.tenant, tenant), eq(activities.start, start));
  const rows = await db.select({ mode: activities.mode, googleMode: activities.googleMode }).from(activities).where(where);
  const changes = rows.some((r) => r.mode !== (mode ?? r.googleMode ?? r.mode));
  if (!changes) return;
  await db
    .update(activities)
    .set(
      mode
        ? { mode, googleMode: sql`coalesce(${activities.googleMode}, ${activities.mode})` }
        : { mode: sql`coalesce(${activities.googleMode}, ${activities.mode})`, googleMode: null, modeDetail: null },
    )
    .where(where);
  await markAggregatesStale(db, tenant);
}

export async function saveTimelineOverride(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  input: { kind: unknown; start: unknown; note?: unknown; mode?: unknown },
) {
  if (input.kind !== "visit" && input.kind !== "activity") return { error: "kind must be visit or activity" as const, status: 400 as const };
  if (typeof input.start !== "string" || !input.start || input.start.length > 40) {
    return { error: "start is required" as const, status: 400 as const };
  }
  if (input.note !== undefined && input.note !== null && typeof input.note !== "string") {
    return { error: "note must be text" as const, status: 400 as const };
  }
  const note = typeof input.note === "string" ? input.note.trim().slice(0, OVERRIDE_NOTE_MAX) || null : null;
  let mode: string | null = null;
  if (input.mode !== undefined && input.mode !== null && input.mode !== "") {
    if (input.kind !== "activity") return { error: "Only journeys have a mode" as const, status: 400 as const };
    if (typeof input.mode !== "string" || !OVERRIDE_MODES.includes(input.mode)) {
      return { error: "Unknown mode" as const, status: 400 as const };
    }
    mode = input.mode;
  }
  const kind = input.kind;
  const start = input.start;
  const table = kind === "visit" ? visits : activities;
  const exists = await db
    .select({ start: table.start })
    .from(table)
    .where(and(eq(table.tenant, tenant), eq(table.start, start)))
    .limit(1);
  if (!exists.length) return { error: "Not found" as const, status: 404 as const };
  if (kind === "activity") await syncJourneyMode(db, tenant, start, mode);

  // A stay whose times were changed keeps its note under its original start.
  const key = await overrideKey(db, tenant, kind, start);
  const where = and(
    eq(timelineOverrides.tenant, tenant),
    eq(timelineOverrides.kind, kind),
    eq(timelineOverrides.itemStart, key),
  );
  if (!note && !mode) {
    // Keep the row when it also holds a move, new times or business mileage; only clear the note and mode.
    await db
      .delete(timelineOverrides)
      .where(and(where, OVERRIDE_HOLDS_NOTHING_ELSE));
    await db.update(timelineOverrides).set({ note: null, mode: null, updatedAt: new Date() }).where(where);
    return { kind, start, note: null, mode: null };
  }
  await db
    .insert(timelineOverrides)
    .values({ tenant, kind, itemStart: key, note, mode, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: [timelineOverrides.tenant, timelineOverrides.kind, timelineOverrides.itemStart],
      set: { note, mode, updatedAt: new Date() },
    });
  return { kind, start, note, mode };
}


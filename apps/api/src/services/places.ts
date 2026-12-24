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

export const FILTER_PRESETS_MAX = 8;

export type FilterPresetInput = { name: string; path: string };

/** Validate and normalise a saved view before touching the tenant table. */
export function parseFilterPresetInput(
  input: unknown,
): { ok: true; value: FilterPresetInput } | { ok: false; error: string } {
  if (!input || typeof input !== "object") return { ok: false, error: "JSON body required" };
  const body = input as { name?: unknown; path?: unknown };
  if (typeof body.name !== "string" || typeof body.path !== "string") {
    return { ok: false, error: "name and path are required" };
  }
  const name = body.name.replace(/\s+/g, " ").trim().slice(0, 40);
  if (!name) return { ok: false, error: "name is required" };
  const path = body.path.trim();
  if (!path || path.length > 2000 || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) {
    return { ok: false, error: "path must be an app path" };
  }
  return { ok: true, value: { name, path } };
}

export async function listFilterPresets(db: ReturnType<typeof createDb>, tenant: TenantId) {
  return db
    .select({
      id: filterPresets.id,
      name: filterPresets.name,
      path: filterPresets.path,
      createdAt: filterPresets.createdAt,
      updatedAt: filterPresets.updatedAt,
    })
    .from(filterPresets)
    .where(eq(filterPresets.tenant, tenant))
    .orderBy(desc(filterPresets.updatedAt));
}

export async function saveFilterPreset(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  input: unknown,
): Promise<
  | { preset: { id: string; name: string; path: string; createdAt: Date; updatedAt: Date } }
  | { error: string }
> {
  const parsed = parseFilterPresetInput(input);
  if (!parsed.ok) return { error: parsed.error };
  const { name, path } = parsed.value;
  const existing = await db
    .select({ id: filterPresets.id })
    .from(filterPresets)
    .where(and(eq(filterPresets.tenant, tenant), eq(filterPresets.name, name)))
    .limit(1);
  const now = new Date();
  if (existing[0]) {
    const [preset] = await db
      .update(filterPresets)
      .set({ path, updatedAt: now })
      .where(and(eq(filterPresets.tenant, tenant), eq(filterPresets.id, existing[0].id)))
      .returning({
        id: filterPresets.id,
        name: filterPresets.name,
        path: filterPresets.path,
        createdAt: filterPresets.createdAt,
        updatedAt: filterPresets.updatedAt,
      });
    if (preset) return { preset };
  }
  const current = await db
    .select({ id: filterPresets.id })
    .from(filterPresets)
    .where(eq(filterPresets.tenant, tenant));
  if (current.length >= FILTER_PRESETS_MAX) {
    return { error: `At most ${FILTER_PRESETS_MAX} saved views` };
  }
  const [preset] = await db
    .insert(filterPresets)
    .values({ id: crypto.randomUUID(), tenant, name, path, createdAt: now, updatedAt: now })
    .returning({
      id: filterPresets.id,
      name: filterPresets.name,
      path: filterPresets.path,
      createdAt: filterPresets.createdAt,
      updatedAt: filterPresets.updatedAt,
    });
  return { preset };
}

export async function deleteFilterPreset(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  id: string,
) {
  const deleted = await db
    .delete(filterPresets)
    .where(and(eq(filterPresets.tenant, tenant), eq(filterPresets.id, id.slice(0, 100))))
    .returning({ id: filterPresets.id });
  return deleted.length > 0;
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


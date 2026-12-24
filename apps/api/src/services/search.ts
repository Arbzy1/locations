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

export function filterHiddenSearchPlaces<T extends { cluster?: string | null }>(
  places: T[],
  hidden: Set<string>,
): T[] {
  if (!hidden.size) return places;
  return places.filter((p) => !p.cluster || !hidden.has(p.cluster));
}

/** A name for a place with no label or Google name: its stay type, never a raw place id. */
export function searchFallbackLabel(cluster: string, semanticType: string | null | undefined): string {
  if (!/^[gc]:/.test(cluster)) return cluster;
  const type = semanticType?.replace(/^TYPE_/, "").replace(/_/g, " ").trim();
  if (!type || /^unknown$/i.test(type)) return "Unnamed place";
  return type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
}

/** Escape LIKE wildcards so a search for "100%" or "a_b" stays literal. */
export function escapeLikeTerm(term: string): string {
  return term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * The indexed copy of a searchable text column: each character followed by a
 * space. pg_trgm indexes three-character trigrams, so a two-character search
 * ("ho") would otherwise have no trigram to use and fall back to a full scan.
 * This expression must stay identical to the one in schema.ts and the
 * generated migration for the GIN index to match.
 */
export function paddedSearchExpression(column: SQLWrapper) {
  return sql`regexp_replace(lower(${column}), '(.)', '\\1 ', 'g')`;
}

/** LIKE pattern (with literal % and _ escaped) matching a padded search column. */
export function paddedLikePattern(term: string): string {
  const chars: string[] = [];
  for (const ch of term.toLowerCase()) {
    chars.push(ch === "\\" || ch === "%" || ch === "_" ? `\\${ch}` : ch);
  }
  return `%${chars.join(" ")} %`;
}

/** Day rows are keyed by ISO date, so only a date-shaped term can match one. */
export function isDateLikeTerm(term: string): boolean {
  return /^[0-9][0-9-]*$/.test(term);
}

export async function searchTenant(
  db: ReturnType<typeof createDb>,
  tenant: TenantId,
  q: string,
) {
  const term = q.trim().slice(0, 80);
  if (term.length < 2) return { places: [], days: [] };
  const like = `%${escapeLikeTerm(term)}%`;
  const paddedLike = paddedLikePattern(term);
  const needle = term.toLowerCase();
  const hidden = await hiddenPlaceKeySet(db, tenant);
  const labelText = paddedSearchExpression(placeLabels.label);
  // Only labels that match come back, not every label the tenant has ever set.
  const matchedLabels = await db
    .select({ placeKey: placeLabels.placeKey, label: placeLabels.label })
    .from(placeLabels)
    .where(
      and(
        eq(placeLabels.tenant, tenant),
        eq(placeLabels.hidden, false),
        or(sql`${labelText} like ${paddedLike}`, sql`${placeLabels.tags}::text ilike ${like}`),
      ),
    )
    .limit(30);
  const labelKeys = matchedLabels.map((row) => row.placeKey);
  // Google's own place names too: "Main Building" or "The Gym" were not findable by name.
  const clusterMatch = [
    sql`${paddedSearchExpression(visits.cluster)} like ${paddedLike}`,
    sql`${paddedSearchExpression(visits.semanticType)} like ${paddedLike}`,
    sql`${paddedSearchExpression(visits.googleName)} like ${paddedLike}`,
  ];
  if (labelKeys.length) {
    clusterMatch.push(inArray(visits.cluster, labelKeys), inArray(visits.placeKey, labelKeys));
  }
  const rows = await db
    .select({
      cluster: visits.cluster,
      placeKey: visits.placeKey,
      googleName: visits.googleName,
      semanticType: visits.semanticType,
      lat: visits.lat,
      lon: visits.lon,
      date: visits.date,
    })
    .from(visits)
    .where(and(eq(visits.tenant, tenant), or(...clusterMatch)))
    .orderBy(desc(visits.date))
    .limit(40);
  // A region-name match links to the region; anything else (a label, Home, Work) to the real place.
  const places = rows.map(({ placeKey, googleName, ...row }) => ({
    ...row,
    googleName: cleanGoogleName(googleName),
    cluster: row.cluster.toLowerCase().includes(needle) || !placeKey ? row.cluster : placeKey,
  }));
  const unique: typeof places = [];
  const seen = new Set<string>();
  for (const row of places) {
    if (seen.has(row.cluster)) continue;
    seen.add(row.cluster);
    unique.push(row);
  }
  const visiblePlaces = filterHiddenSearchPlaces(unique, hidden).slice(0, 30);
  // Labels for the places actually shown, fetched by key.
  const shownKeys = [...new Set(visiblePlaces.map((p) => p.cluster).filter(Boolean))];
  const shownLabels = shownKeys.length
    ? await db
        .select({ placeKey: placeLabels.placeKey, label: placeLabels.label })
        .from(placeLabels)
        .where(
          and(
            eq(placeLabels.tenant, tenant),
            eq(placeLabels.hidden, false),
            inArray(placeLabels.placeKey, shownKeys),
          ),
        )
    : [];
  const labelByKey = new Map(
    [...matchedLabels, ...shownLabels].map((row) => [row.placeKey, row.label] as const),
  );
  const isoDay = /^\d{4}-\d{2}-\d{2}$/.test(term);
  // A word can never match an ISO date, so skip the day scan for one.
  const days = !isDateLikeTerm(term)
    ? []
    : isoDay
      ? await db
          .select()
          .from(dayStats)
          .where(and(eq(dayStats.tenant, tenant), eq(dayStats.date, term)))
          .limit(5)
      : await db
          .select()
          .from(dayStats)
          .where(and(eq(dayStats.tenant, tenant), sql`${dayStats.date} like ${like}`))
          .limit(20);
  return {
    places: visiblePlaces.map(({ googleName, semanticType, ...p }) => ({
      ...p,
      label: (p.cluster && labelByKey.get(p.cluster)) || googleName || searchFallbackLabel(p.cluster, semanticType),
    })),
    days,
  };
}


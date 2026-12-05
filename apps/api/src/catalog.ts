import type { AreaDayCells } from "./area-days";
import { cleanGoogleName } from "./place-name";
import {
  activities,
  analyticsCache,
  createDb,
  dayStats,
  importJobs,
  lifeChapters,
  namedTrips,
  placeLabels,
  placeMerges,
  placeCache,
  userSettings,
  visits,
  dataSources,
  and,
  eq,
  sql,
  desc,
  or,
  inArray,
  lt,
  gte,
  lte,
  journeyTrace,
  thinTrace,
  haversineM,
  canonicalPlaceKey,
  suggestPlaceMerges,
  PLACE_MERGE_NEAR_M,
  makeCoordPlaceKey,
  markAggregatesStale,
  titleFromPlaceCache,
  titleWithType,
  METERS_TO_MILES,
  type PathPoint,
  type TenantId,
} from "@locations/db";

type Db = ReturnType<typeof createDb>;

async function hiddenPlaceKeySet(db: Db, tenant: TenantId): Promise<Set<string>> {
  const rows = await db
    .select({ placeKey: placeLabels.placeKey, hidden: placeLabels.hidden })
    .from(placeLabels)
    .where(eq(placeLabels.tenant, tenant));
  return new Set(rows.filter((r) => r.hidden).map((r) => r.placeKey));
}

/** Real-place keys start with `g:` (Google placeId) or `c:` (snapped position); anything else is a region. */
export function isRealPlaceKey(key: string): boolean {
  return key.startsWith("g:") || key.startsWith("c:");
}

/** member place key -> the place the user kept. One row per member, flattened on write. */
export async function placeMergeMap(db: Db, tenant: TenantId): Promise<Map<string, string>> {
  const rows = await db
    .select({ placeKey: placeMerges.placeKey, intoKey: placeMerges.intoKey })
    .from(placeMerges)
    .where(eq(placeMerges.tenant, tenant));
  return new Map(rows.map((row) => [row.placeKey, row.intoKey]));
}

/** The kept place plus every member that counts as it. A region key is just itself. */
export function keysForCanonical(key: string, intoByMember: ReadonlyMap<string, string>): string[] {
  const canon = canonicalPlaceKey(key, intoByMember);
  const keys = new Set<string>([key, canon]);
  for (const member of intoByMember.keys()) {
    if (canonicalPlaceKey(member, intoByMember) === canon) keys.add(member);
  }
  return [...keys];
}

/** Add up places the user merged. Position and name stay with the kept place when we have it. */
function foldPlaceGroups(groups: PlaceGroup[], intoByMember: ReadonlyMap<string, string>): PlaceGroup[] {
  if (!intoByMember.size) return groups;
  const byKey = new Map<string, { group: PlaceGroup; sourceMinutes: number; sawCanonical: boolean }>();
  for (const g of groups) {
    const key = canonicalPlaceKey(g.key, intoByMember);
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, { group: { ...g, key }, sourceMinutes: g.duration, sawCanonical: g.key === key });
      continue;
    }
    prev.group.count += g.count;
    prev.group.duration += g.duration;
    if (g.first < prev.group.first) prev.group.first = g.first;
    if (g.last > prev.group.last) prev.group.last = g.last;
    const thisIsCanonical = g.key === key;
    if (thisIsCanonical || (!prev.sawCanonical && g.duration > prev.sourceMinutes)) {
      prev.group.lat = g.lat;
      prev.group.lon = g.lon;
      prev.group.repLat = g.repLat;
      prev.group.repLon = g.repLon;
      prev.group.googleName = g.googleName;
      prev.group.semanticType = g.semanticType;
      prev.group.region = g.region;
      prev.sourceMinutes = g.duration;
      if (thisIsCanonical) prev.sawCanonical = true;
    }
  }
  return [...byKey.values()].map((row) => row.group);
}

const MERGE_MAX_PLACES = 12;

/** Fold the given places into `into`. The name, when set, is saved on the place you keep. */
export async function mergePlaceKeys(
  db: Db,
  tenant: TenantId,
  input: { keys: string[]; into: string; label?: string },
): Promise<{ into: string; members: string[] } | { error: string; status: 400 }> {
  const keys = [...new Set(input.keys.map((key) => key.trim().slice(0, 200)))].filter(isRealPlaceKey);
  const into = input.into.trim().slice(0, 200);
  if (!isRealPlaceKey(into) || !keys.includes(into)) return { error: "Choose a place to keep", status: 400 };
  if (keys.length < 2) return { error: "Choose at least two places", status: 400 };
  if (keys.length > MERGE_MAX_PLACES) return { error: "Merge up to 12 places at a time", status: 400 };

  const existing = await placeMergeMap(db, tenant);
  const selected = new Set(keys);
  const members = new Set<string>(keys.filter((key) => key !== into));
  let grew = true;
  while (grew) {
    grew = false;
    for (const [member, dest] of existing) {
      if (member === into || members.has(member)) continue;
      if (selected.has(member) || selected.has(dest) || members.has(dest)) {
        members.add(member);
        grew = true;
      }
    }
  }
  members.delete(into);

  const now = new Date();
  await db.delete(placeMerges).where(and(eq(placeMerges.tenant, tenant), eq(placeMerges.placeKey, into)));
  for (const member of members) {
    await db
      .insert(placeMerges)
      .values({ tenant, placeKey: member, intoKey: into, updatedAt: now })
      .onConflictDoUpdate({
        target: [placeMerges.tenant, placeMerges.placeKey],
        set: { intoKey: into, updatedAt: now },
      });
  }

  const label = input.label?.trim().slice(0, 200);
  if (label) await setKeptPlaceLabel(db, tenant, into, label);
  return { into, members: [...members] };
}

/** Count a merged place as separate places again. */
export async function splitPlaceMerge(
  db: Db,
  tenant: TenantId,
  key: string,
): Promise<{ key: string } | { error: string; status: 400 }> {
  const placeKey = key.trim().slice(0, 200);
  if (!isRealPlaceKey(placeKey)) return { error: "Choose a place to split", status: 400 };
  const map = await placeMergeMap(db, tenant);
  const canon = canonicalPlaceKey(placeKey, map);
  await db
    .delete(placeMerges)
    .where(and(eq(placeMerges.tenant, tenant), or(eq(placeMerges.placeKey, canon), eq(placeMerges.intoKey, canon))));
  return { key: canon };
}

/** Save the name on the kept place without clearing hide, favourite, colour or tags. */
async function setKeptPlaceLabel(db: Db, tenant: TenantId, placeKey: string, label: string) {
  const rows = await db
    .select()
    .from(placeLabels)
    .where(and(eq(placeLabels.tenant, tenant), eq(placeLabels.placeKey, placeKey)))
    .limit(1);
  const current = rows[0];
  const now = new Date();
  const hidden = current?.hidden ?? false;
  const favourite = current?.favourite ?? false;
  const color = current?.color ?? null;
  const tags = current?.tags ?? [];
  await db
    .insert(placeLabels)
    .values({ tenant, placeKey, label, hidden, favourite, color, tags, updatedAt: now })
    .onConflictDoUpdate({
      target: [placeLabels.tenant, placeLabels.placeKey],
      set: { label, hidden, favourite, color, tags, updatedAt: now },
    });
}

type PlaceGroup = {
  key: string;
  region: string;
  count: number;
  duration: number;
  lat: number;
  lon: number;
  first: string;
  last: string;
  /** Most recent stay's exact position: Day View caches its street name under it. */
  repLat: number;
  repLon: number;
  semanticType: string;
  googleName: string | null;
};

/** Visits grouped by real place (or by region for older `cluster` keys). */
/**
 * Per-place summaries. Pass `keys` when only a few places are needed: grouping every
 * place a long history has visited costs more than the free plan's 10 ms of CPU.
 */
async function placeGroups(db: Db, tenant: TenantId, key?: string, keys?: string[]): Promise<PlaceGroup[]> {
  if (keys && !keys.length) return [];
  const byRegion = key !== undefined && !isRealPlaceKey(key);
  const keyCol = byRegion ? visits.cluster : visits.placeKey;
  const filters = [eq(visits.tenant, tenant), sql`${visits.placeKey} is not null`];
  if (key !== undefined) filters.push(eq(keyCol, key));
  if (keys) filters.push(inArray(visits.placeKey, keys));
  const rows = await db
    .select({
      key: sql<string>`${keyCol}`,
      region: sql<string>`(array_agg(${visits.cluster} order by ${visits.start} desc))[1]`,
      count: sql<number>`count(*)::int`,
      duration: sql<number>`coalesce(sum(${visits.durationMinutes}), 0)`,
      lat: sql<number>`avg(${visits.lat})`,
      lon: sql<number>`avg(${visits.lon})`,
      first: sql<string>`min(${visits.date})`,
      last: sql<string>`max(${visits.date})`,
      repLat: sql<number>`(array_agg(${visits.lat} order by ${visits.start} desc))[1]`,
      repLon: sql<number>`(array_agg(${visits.lon} order by ${visits.start} desc))[1]`,
      semanticType: sql<string>`mode() within group (order by ${visits.semanticType})`,
      googleName: sql<string | null>`(array_agg(${visits.googleName} order by ${visits.start} desc) filter (where ${visits.googleName} is not null))[1]`,
    })
    .from(visits)
    .where(and(...filters))
    .groupBy(keyCol);
  return rows.map((r) => ({
    ...r,
    duration: Number(r.duration) || 0,
    lat: Number(r.lat),
    lon: Number(r.lon),
    repLat: Number(r.repLat),
    repLon: Number(r.repLon),
  }));
}

/**
 * Display names: the user's label, else Google's own name from the export, else the
 * street-level name Day View cached, else Google's semantic type, else coordinates.
 */
async function placeDisplayNames(db: Db, tenant: TenantId, groups: PlaceGroup[]) {
  if (!groups.length) return new Map<string, string>();
  const labels = await db
    .select({ placeKey: placeLabels.placeKey, label: placeLabels.label })
    .from(placeLabels)
    .where(
      and(
        eq(placeLabels.tenant, tenant),
        inArray(
          placeLabels.placeKey,
          groups.map((g) => g.key),
        ),
      ),
    );
  const labelByKey = new Map(labels.map((l) => [l.placeKey, l.label]));

  const coordKey = (g: PlaceGroup) => makeCoordPlaceKey(g.repLat, g.repLon);
  const keys = [...new Set(groups.map(coordKey))];
  const cached = new Map<string, { name: string; data: unknown }>();
  for (let i = 0; i < keys.length; i += 500) {
    const rows = await db
      .select({ placeId: placeCache.placeId, data: placeCache.data })
      .from(placeCache)
      .where(inArray(placeCache.placeId, keys.slice(i, i + 500)));
    for (const r of rows) cached.set(r.placeId, { name: "", data: r.data });
  }

  const names = new Map<string, string>();
  for (const g of groups) {
    const semantic = g.semanticType && g.semanticType !== "Unknown" ? g.semanticType : "";
    const hit = cached.get(coordKey(g));
    const titled = hit ? titleFromPlaceCache(g.repLat, g.repLon, hit.data) : { name: "", kind: "none" as const };
    const geocoded = titleWithType(titled, g.semanticType);
    names.set(
      g.key,
      labelByKey.get(g.key) ||
        cleanGoogleName(g.googleName) ||
        geocoded ||
        semantic ||
        `Near ${g.lat.toFixed(3)}, ${g.lon.toFixed(3)}`,
    );
  }
  return names;
}

/** Display names for place keys (`g:` / `c:`). Other strings are left unchanged. */
export async function labelsForPlaceKeys(
  db: Db,
  tenant: TenantId,
  keys: string[],
): Promise<Map<string, string>> {
  const real = [...new Set(keys.filter((key) => isRealPlaceKey(key)))];
  if (!real.length) return new Map();
  const groups = await placeGroups(db, tenant, undefined, real);
  return placeDisplayNames(db, tenant, groups);
}

function rememberKey(keys: string[], value: unknown) {
  if (typeof value === "string" && isRealPlaceKey(value)) keys.push(value);
}

function chapterPlaceKeys(chapter: unknown, keys: string[]) {
  if (!chapter || typeof chapter !== "object") return;
  const row = chapter as { top_places?: [string, number][]; firsts?: { cluster?: string }[] };
  for (const [name] of row.top_places ?? []) rememberKey(keys, name);
  for (const first of row.firsts ?? []) rememberKey(keys, first.cluster);
}

function labelChapter(chapter: unknown, names: Map<string, string>): unknown {
  if (!chapter || typeof chapter !== "object") return chapter;
  const row = chapter as {
    top_places?: [string, number][];
    firsts?: { cluster: string; date: string; label?: string }[];
  };
  return {
    ...row,
    top_places: (row.top_places ?? []).map(([name, count]) => {
      const label = names.get(name);
      return label ? [name, count, label] : [name, count];
    }),
    firsts: (row.firsts ?? []).map((first) => ({
      ...first,
      label: names.get(first.cluster) ?? first.label ?? first.cluster,
    })),
  };
}

function settlementFromCacheData(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const rec = data as Record<string, unknown>;
  const raw = (rec.raw && typeof rec.raw === "object" ? rec.raw : rec) as Record<string, unknown>;
  const addr = (raw.address ?? rec.address) as Record<string, unknown> | undefined;
  if (!addr || typeof addr !== "object") return "";
  for (const field of ["city", "town", "village", "suburb", "borough", "municipality", "county", "state"]) {
    const val = addr[field];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

/**
 * Resolve human place/settlement names for both real place keys (`g:`/`c:`) and
 * region cluster strings (such as `51.5°N 0.0°W`) used in moving/delta/lapsed caches.
 */
async function labelsForClusterRefs(
  db: Db,
  tenant: TenantId,
  refs: string[],
): Promise<{ names: Map<string, string>; placeKeys: Map<string, string> }> {
  const unique = [...new Set(refs.filter((r) => typeof r === "string" && r.trim().length > 0))];
  const names = new Map<string, string>();
  const placeKeys = new Map<string, string>();
  if (!unique.length) return { names, placeKeys };

  const realKeys = unique.filter((k) => isRealPlaceKey(k));
  const regionRefs = unique.filter((k) => !isRealPlaceKey(k));

  if (realKeys.length) {
    const realNames = await labelsForPlaceKeys(db, tenant, realKeys);
    for (const [k, v] of realNames) names.set(k, v);
  }

  if (regionRefs.length) {
    const directLabels = await db
      .select({ placeKey: placeLabels.placeKey, label: placeLabels.label })
      .from(placeLabels)
      .where(and(eq(placeLabels.tenant, tenant), inArray(placeLabels.placeKey, regionRefs)));
    for (const l of directLabels) {
      if (l.label.trim()) names.set(l.placeKey, l.label.trim());
    }

    const regionRows = await db
      .select({
        cluster: visits.cluster,
        topPlaceKey: sql<string | null>`mode() within group (order by ${visits.placeKey}) filter (where ${visits.placeKey} is not null)`,
        repLat: sql<number>`(array_agg(${visits.lat} order by ${visits.start} desc))[1]`,
        repLon: sql<number>`(array_agg(${visits.lon} order by ${visits.start} desc))[1]`,
        googleName: sql<string | null>`(array_agg(${visits.googleName} order by ${visits.start} desc) filter (where ${visits.googleName} is not null))[1]`,
      })
      .from(visits)
      .where(and(eq(visits.tenant, tenant), inArray(visits.cluster, regionRefs)))
      .groupBy(visits.cluster);

    const topKeys = regionRows
      .map((r) => r.topPlaceKey)
      .filter((k): k is string => Boolean(k && isRealPlaceKey(k)));
    const topNames = topKeys.length ? await labelsForPlaceKeys(db, tenant, topKeys) : new Map<string, string>();

    const coordIds = [
      ...new Set(regionRows.map((r) => makeCoordPlaceKey(Number(r.repLat), Number(r.repLon)))),
    ];
    const cached = new Map<string, unknown>();
    for (let i = 0; i < coordIds.length; i += 500) {
      const rows = await db
        .select({ placeId: placeCache.placeId, data: placeCache.data })
        .from(placeCache)
        .where(inArray(placeCache.placeId, coordIds.slice(i, i + 500)));
      for (const row of rows) cached.set(row.placeId, row.data);
    }

    for (const r of regionRows) {
      if (r.topPlaceKey && isRealPlaceKey(r.topPlaceKey)) {
        placeKeys.set(r.cluster, r.topPlaceKey);
      }
      if (names.has(r.cluster)) continue;
      const lat = Number(r.repLat);
      const lon = Number(r.repLon);
      const cacheHit = cached.get(makeCoordPlaceKey(lat, lon));
      const settlement = cacheHit ? settlementFromCacheData(cacheHit) : "";
      const titled = cacheHit ? titleFromPlaceCache(lat, lon, cacheHit).name : "";
      const topLabel = r.topPlaceKey ? topNames.get(r.topPlaceKey) : undefined;
      const cleanTop = topLabel && !topLabel.startsWith("Near ") ? topLabel : "";
      const resolved = settlement || cleanTop || cleanGoogleName(r.googleName) || titled;
      if (resolved) names.set(r.cluster, resolved);
    }
  }

  return { names, placeKeys };
}

/**
 * Add a display name beside each place key in the Insights payloads that name a
 * place. The key stays, so hiding and links still use it.
 */
export async function attachPlaceLabels(
  db: Db,
  tenant: TenantId,
  key: string,
  data: unknown,
): Promise<unknown> {
  if (key === "moving" && Array.isArray(data)) {
    const refs = data
      .map((row) => (row && typeof row === "object" ? (row as { cluster?: string }).cluster : undefined))
      .filter((c): c is string => typeof c === "string" && c.length > 0);
    const { names, placeKeys } = await labelsForClusterRefs(db, tenant, refs);
    return data.map((row) => {
      if (!row || typeof row !== "object") return row;
      const item = row as { cluster?: string };
      const cluster = item.cluster ?? "";
      const pk = placeKeys.get(cluster);
      return {
        ...item,
        label: names.get(cluster) ?? cluster,
        ...(pk ? { placeKey: pk } : {}),
      };
    });
  }
  if (key === "place-deltas" && Array.isArray(data)) {
    const refs: string[] = [];
    for (const row of data) {
      if (!row || typeof row !== "object") continue;
      const item = row as { newClusters?: string[]; returnedClusters?: string[] };
      for (const c of item.newClusters ?? []) if (typeof c === "string") refs.push(c);
      for (const c of item.returnedClusters ?? []) if (typeof c === "string") refs.push(c);
    }
    const { names } = await labelsForClusterRefs(db, tenant, refs);
    return data.map((row) => {
      if (!row || typeof row !== "object") return row;
      const item = row as { newClusters?: string[]; returnedClusters?: string[] };
      const labels: Record<string, string> = {};
      for (const c of [...(item.newClusters ?? []), ...(item.returnedClusters ?? [])]) {
        const resolved = names.get(c);
        if (resolved) labels[c] = resolved;
      }
      return { ...item, labels };
    });
  }
  if (key === "lapsed-places" && Array.isArray(data)) {
    const refs = data
      .map((row) => (row && typeof row === "object" ? (row as { cluster?: string }).cluster : undefined))
      .filter((c): c is string => typeof c === "string" && c.length > 0);
    const { names } = await labelsForClusterRefs(db, tenant, refs);
    return data.map((row) => {
      if (!row || typeof row !== "object") return row;
      const item = row as { cluster?: string };
      const cluster = item.cluster ?? "";
      return { ...item, label: names.get(cluster) ?? cluster };
    });
  }

  const keys: string[] = [];
  if (key === "areas" && Array.isArray(data)) {
    for (const row of data) {
      if (row && typeof row === "object") rememberKey(keys, (row as { cluster?: string }).cluster);
    }
  } else if (key === "home-work" && data && typeof data === "object") {
    const hw = data as { home?: { cluster?: string } | null; work?: { cluster?: string } | null };
    rememberKey(keys, hw.home?.cluster);
    rememberKey(keys, hw.work?.cluster);
  } else if (key === "facts" && Array.isArray(data)) {
    for (const fact of data) {
      if (!fact || typeof fact !== "object") continue;
      const row = fact as { placeKey?: string; value?: string };
      rememberKey(keys, row.placeKey);
      rememberKey(keys, row.value);
    }
  } else if (key === "monthly" && Array.isArray(data)) {
    for (const month of data) {
      if (!month || typeof month !== "object") continue;
      for (const [name] of (month as { top_places?: [string, number][] }).top_places ?? []) rememberKey(keys, name);
    }
  } else if (key === "firsts" && data && typeof data === "object" && !Array.isArray(data)) {
    for (const row of (data as { clusters?: { name?: string }[] }).clusters ?? []) rememberKey(keys, row.name);
  } else if (key === "year-in-review" && data && typeof data === "object" && !Array.isArray(data)) {
    if ("year" in data) chapterPlaceKeys(data, keys);
    else for (const chapter of Object.values(data as Record<string, unknown>)) chapterPlaceKeys(chapter, keys);
  } else if (key.startsWith("year-in-review:")) {
    chapterPlaceKeys(data, keys);
  } else if (key === "away-nights" && Array.isArray(data)) {
    for (const row of data) {
      if (row && typeof row === "object") rememberKey(keys, (row as { cluster?: string }).cluster);
    }
  } else if (key === "commute" && data && typeof data === "object" && !Array.isArray(data)) {
    const row = data as { home?: string; work?: string };
    rememberKey(keys, row.home);
    rememberKey(keys, row.work);
  } else {
    return data;
  }

  const names = await labelsForPlaceKeys(db, tenant, keys);
  if (!names.size && key !== "areas" && key !== "home-work") return data;

  if (key === "areas" && Array.isArray(data)) {
    return data.map((row) => {
      if (!row || typeof row !== "object") return row;
      const area = row as { cluster?: string };
      const cluster = area.cluster ?? "";
      return { ...area, label: names.get(cluster) ?? cluster };
    });
  }
  if (key === "home-work" && data && typeof data === "object") {
    const hw = data as {
      home: { cluster: string; visits: number } | null;
      work: { cluster: string; visits: number } | null;
    };
    const named = (place: { cluster: string; visits: number } | null) =>
      place ? { ...place, label: names.get(place.cluster) ?? place.cluster } : null;
    return { ...hw, home: named(hw.home), work: named(hw.work) };
  }
  if (key === "facts" && Array.isArray(data)) {
    return data.map((fact) => {
      if (!fact || typeof fact !== "object") return fact;
      const row = fact as { label?: string; value?: string; placeKey?: string };
      const placeKey = isRealPlaceKey(row.placeKey ?? "") ? row.placeKey! : isRealPlaceKey(row.value ?? "") ? row.value! : "";
      const label = placeKey ? names.get(placeKey) : undefined;
      if (!label) return fact;
      return {
        ...row,
        label: typeof row.label === "string" && row.label.startsWith("Visits to ") ? `Visits to ${label}` : row.label,
        value: row.value === placeKey ? label : row.value,
      };
    });
  }
  if (key === "monthly" && Array.isArray(data)) {
    return data.map((month) => {
      if (!month || typeof month !== "object") return month;
      const row = month as { top_places?: [string, number][] };
      return {
        ...row,
        top_places: (row.top_places ?? []).map(([name, count]) => {
          const label = names.get(name);
          return label ? [name, count, label] : [name, count];
        }),
      };
    });
  }
  if (key === "firsts" && data && typeof data === "object" && !Array.isArray(data)) {
    const row = data as { clusters?: { name: string; date: string }[] };
    return {
      ...row,
      clusters: (row.clusters ?? []).map((item) => ({
        ...item,
        label: names.get(item.name) ?? item.name,
      })),
    };
  }
  if (key === "year-in-review" && data && typeof data === "object" && !Array.isArray(data)) {
    if ("year" in data) return labelChapter(data, names);
    const out: Record<string, unknown> = {};
    for (const [year, chapter] of Object.entries(data as Record<string, unknown>)) {
      out[year] = labelChapter(chapter, names);
    }
    return out;
  }
  if (key.startsWith("year-in-review:")) return labelChapter(data, names);
  if (key === "away-nights" && Array.isArray(data)) {
    return data.map((row) => {
      if (!row || typeof row !== "object") return row;
      const night = row as { cluster?: string };
      const cluster = night.cluster ?? "";
      return { ...night, label: names.get(cluster) ?? cluster };
    });
  }
  if (key === "commute" && data && typeof data === "object" && !Array.isArray(data)) {
    const row = data as { home?: string; work?: string };
    return {
      ...row,
      homeLabel: row.home ? (names.get(row.home) ?? row.home) : undefined,
      workLabel: row.work ? (names.get(row.work) ?? row.work) : undefined,
    };
  }
  return data;
}

export async function listClusters(
  db: Db,
  tenant: TenantId,
  opts: { q?: string; sort?: string; limit?: number; cursor?: string },
) {
  const hidden = await hiddenPlaceKeySet(db, tenant);
  const merges = await placeMergeMap(db, tenant);
  const groups = foldPlaceGroups(
    (await placeGroups(db, tenant)).filter((g) => !hidden.has(g.key)),
    merges,
  ).filter((g) => !hidden.has(g.key));
  const names = await placeDisplayNames(db, tenant, groups);

  let list = groups.map((g) => ({
    cluster: g.key,
    region: g.region,
    label: names.get(g.key) ?? g.key,
    visits: g.count,
    duration_minutes: g.duration,
    lat: g.lat,
    lon: g.lon,
    first: g.first,
    last: g.last,
  }));

  const q = opts.q?.trim().slice(0, 80).toLowerCase();
  if (q && q.length >= 2) {
    list = list.filter((p) => p.label.toLowerCase().includes(q) || p.region.toLowerCase().includes(q));
  }

  const sort = opts.sort || "visits";
  list.sort((a, b) => {
    if (sort === "name") return a.label.localeCompare(b.label);
    if (sort === "duration") return b.duration_minutes - a.duration_minutes;
    return b.visits - a.visits;
  });

  if (opts.cursor) {
    const idx = list.findIndex((c) => c.cluster === opts.cursor);
    if (idx >= 0) list = list.slice(idx + 1);
  }
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const page = list.slice(0, limit);
  const next = list.length > limit ? page[page.length - 1]?.cluster : null;
  return { clusters: page, cursor: next };
}

/** Visits for a place: every key the user merged into it, or the region for an older link. */
function visitFilter(key: string, keys: string[]) {
  if (!isRealPlaceKey(key)) return eq(visits.cluster, key);
  return keys.length === 1 ? eq(visits.placeKey, keys[0]) : inArray(visits.placeKey, keys);
}

function validTimeZoneOrNull(tz?: string | null): string | null {
  const trimmed = tz?.trim();
  if (!trimmed) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    return trimmed;
  } catch {
    return null;
  }
}

function localHourInZone(iso: string, timeZone: string | null): number {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return NaN;
  if (!timeZone) return d.getUTCHours();
  try {
    const raw = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .find((p) => p.type === "hour")?.value;
    const h = Number(raw);
    if (Number.isFinite(h)) return h === 24 ? 0 : h;
  } catch {
    // Fall back to UTC if formatting fails.
  }
  return d.getUTCHours();
}

export async function getCluster(db: Db, tenant: TenantId, key: string, tz?: string | null) {
  const placeKey = key.slice(0, 200);
  const hidden = await hiddenPlaceKeySet(db, tenant);
  const merges = await placeMergeMap(db, tenant);
  const keys = isRealPlaceKey(placeKey) ? keysForCanonical(placeKey, merges) : [placeKey];
  const found = isRealPlaceKey(placeKey)
    ? await placeGroups(db, tenant, undefined, keys)
    : await placeGroups(db, tenant, placeKey);
  const canon = isRealPlaceKey(placeKey) ? canonicalPlaceKey(placeKey, merges) : placeKey;
  const folded = foldPlaceGroups(found, merges);
  const group = folded.find((g) => g.key === canon) ?? folded[0];
  if (!group) return null;
  const names = await placeDisplayNames(db, tenant, [group]);

  let resolvedTz = validTimeZoneOrNull(tz);
  if (!resolvedTz && tz === undefined) {
    const [settings] = await db
      .select({ timezone: userSettings.timezone })
      .from(userSettings)
      .where(eq(userSettings.tenant, tenant))
      .limit(1);
    resolvedTz = validTimeZoneOrNull(settings?.timezone);
  }

  const sample = await db
    .select({ start: visits.start, date: visits.date })
    .from(visits)
    .where(and(eq(visits.tenant, tenant), visitFilter(placeKey, keys)))
    .limit(400);
  const hours = Array.from({ length: 24 }, () => 0);
  for (const v of sample) {
    const h = localHourInZone(v.start, resolvedTz);
    if (!Number.isNaN(h) && h >= 0 && h < 24) hours[h] += 1;
  }

  // Corridors run region to region, so a place shows its region's routes.
  const region = isRealPlaceKey(placeKey) ? group.region : placeKey;
  const cacheRows = await db
    .select({ data: analyticsCache.data })
    .from(analyticsCache)
    .where(and(eq(analyticsCache.tenant, tenant), eq(analyticsCache.key, "corridors")))
    .limit(1);
  const cached = (cacheRows[0]?.data ?? []) as { from: string; to: string; count: number }[];
  const related = Array.isArray(cached)
    ? cached.filter((c) => c.from === region || c.to === region).slice(0, 12)
    : [];

  return {
    cluster: placeKey,
    region,
    label: names.get(group.key) ?? placeKey,
    hidden: hidden.has(placeKey),
    visits: group.count,
    duration_minutes: group.duration,
    lat: group.lat,
    lon: group.lon,
    first: group.first,
    last: group.last,
    timezone: resolvedTz ?? "UTC",
    hour_histogram: hours,
    corridors: related,
    merged_from: keys.length,
  };
}

export async function listClusterVisits(
  db: Db,
  tenant: TenantId,
  key: string,
  opts: { from?: string; to?: string; limit?: number; cursor?: string },
) {
  const placeKey = key.slice(0, 200);
  const merges = isRealPlaceKey(placeKey) ? await placeMergeMap(db, tenant) : new Map<string, string>();
  const keys = isRealPlaceKey(placeKey) ? keysForCanonical(placeKey, merges) : [placeKey];
  const filters = [eq(visits.tenant, tenant), visitFilter(placeKey, keys)];
  if (opts.from) filters.push(gte(visits.date, opts.from));
  if (opts.to) filters.push(lte(visits.date, opts.to));
  if (opts.cursor) filters.push(sql`${visits.start} < ${opts.cursor}`);
  const limit = Math.min(Math.max(opts.limit ?? 40, 1), 100);
  const rows = await db
    .select({
      date: visits.date,
      start: visits.start,
      end: visits.end,
      duration_minutes: visits.durationMinutes,
      semantic_type: visits.semanticType,
      lat: visits.lat,
      lon: visits.lon,
    })
    .from(visits)
    .where(and(...filters))
    .orderBy(desc(visits.start))
    .limit(limit);
  return {
    visits: rows,
    cursor: rows.length === limit ? rows[rows.length - 1]?.start : null,
  };
}

/** Journeys and GPS fixes this close to a deleted place go with it. */
export const PLACE_DELETE_RADIUS_M = 200;

/**
 * Privacy: remove a place from history. Deletes its stays, journeys that start or end
 * there, GPS fixes near it on other journeys, and its label; then rebuilds aggregates.
 */
export async function deletePlaceData(db: Db, tenant: TenantId, key: string) {
  const placeKey = key.slice(0, 200);
  if (!isRealPlaceKey(placeKey)) return { error: "Choose a single place to delete" as const, status: 400 as const };
  const merges = await placeMergeMap(db, tenant);
  const keys = keysForCanonical(placeKey, merges);
  const groups = await placeGroups(db, tenant, undefined, keys);
  if (!groups.length) return { error: "Place not found" as const, status: 404 as const };
  const near = (lat: number, lon: number) =>
    groups.some((group) => haversineM(group.lat, group.lon, lat, lon) <= PLACE_DELETE_RADIUS_M);

  const removedVisits = await db
    .delete(visits)
    .where(and(eq(visits.tenant, tenant), inArray(visits.placeKey, keys)))
    .returning({ id: visits.id });

  const journeys = await db
    .select({
      id: activities.id,
      startLat: activities.startLat,
      startLon: activities.startLon,
      endLat: activities.endLat,
      endLon: activities.endLon,
      path: activities.path,
    })
    .from(activities)
    .where(eq(activities.tenant, tenant));
  const dropIds: number[] = [];
  let trimmedPaths = 0;
  for (const j of journeys) {
    if (near(j.startLat, j.startLon) || near(j.endLat, j.endLon)) {
      dropIds.push(j.id);
      continue;
    }
    if (!j.path?.some(([lat, lon]) => near(lat, lon))) continue;
    const kept = j.path.filter(([lat, lon]) => !near(lat, lon));
    await db
      .update(activities)
      .set({ path: kept.length ? kept : null })
      .where(and(eq(activities.tenant, tenant), eq(activities.id, j.id)));
    trimmedPaths += 1;
  }
  for (let i = 0; i < dropIds.length; i += 500) {
    await db
      .delete(activities)
      .where(and(eq(activities.tenant, tenant), inArray(activities.id, dropIds.slice(i, i + 500))));
  }
  await db.delete(placeLabels).where(and(eq(placeLabels.tenant, tenant), inArray(placeLabels.placeKey, keys)));
  await db
    .delete(placeMerges)
    .where(
      and(eq(placeMerges.tenant, tenant), or(inArray(placeMerges.placeKey, keys), inArray(placeMerges.intoKey, keys))),
    );
  await markAggregatesStale(db, tenant);
  return { visitCount: removedVisits.length, activityCount: dropIds.length, trimmedPaths };
}

/**
 * Longest period the range insights summarise. Every query is a database aggregate
 * returning a handful of rows, so "all time" is fine; this only rejects nonsense dates.
 */
export const INSIGHTS_RANGE_MAX_DAYS = 36_600;

/** The same dates one year earlier, clamped for 29 February. */
export function sameRangeLastYear(from: string, to: string): { from: string; to: string } {
  const shift = (d: string) => {
    const [y, m, day] = d.split("-").map(Number);
    const target = new Date(Date.UTC(y - 1, m - 1, day));
    // 29 Feb has no twin: Date rolls to 1 Mar, so step back to 28 Feb.
    if (target.getUTCMonth() !== m - 1) target.setUTCDate(0);
    return target.toISOString().slice(0, 10);
  };
  return { from: shift(from), to: shift(to) };
}

export async function periodSummary(db: Db, tenant: TenantId, from: string, to: string) {
  const [days] = await db
    .select({
      days: sql<number>`count(*)::int`,
      miles: sql<number>`coalesce(sum(${dayStats.totalDistanceMiles}), 0)`,
    })
    .from(dayStats)
    .where(and(eq(dayStats.tenant, tenant), gte(dayStats.date, from), lte(dayStats.date, to)));
  const modes = await db
    .select({
      mode: activities.mode,
      journeys: sql<number>`count(*)::int`,
      meters: sql<number>`coalesce(sum(${activities.distanceMeters}), 0)`,
    })
    .from(activities)
    .where(and(eq(activities.tenant, tenant), gte(activities.date, from), lte(activities.date, to)))
    .groupBy(activities.mode);
  const [stays] = await db
    .select({
      visits: sql<number>`count(*)::int`,
      // A join, not a correlated subquery: in a one-table select Drizzle leaves column
      // names unqualified, so visits.place_key inside a subquery would bind to
      // place_merges.place_key and every visit would count as one place.
      places: sql<number>`count(distinct coalesce(${placeMerges.intoKey}, ${visits.placeKey}))::int`,
    })
    .from(visits)
    .leftJoin(placeMerges, and(eq(placeMerges.tenant, visits.tenant), eq(placeMerges.placeKey, visits.placeKey)))
    .where(and(eq(visits.tenant, tenant), gte(visits.date, from), lte(visits.date, to)));
  const byMode: Record<string, { journeys: number; miles: number }> = {};
  let journeys = 0;
  for (const m of modes) {
    journeys += m.journeys;
    byMode[m.mode] = {
      journeys: m.journeys,
      miles: Math.round((Number(m.meters) * METERS_TO_MILES) * 10) / 10,
    };
  }
  return {
    from,
    to,
    days_with_data: days?.days ?? 0,
    miles: Math.round(Number(days?.miles ?? 0) * 10) / 10,
    journeys,
    visits: stays?.visits ?? 0,
    places: stays?.places ?? 0,
    modes: byMode,
  };
}

/**
 * Insights for any period: totals, transport mix, top places by time, places visited
 * for the first time, and the same summary for those dates a year earlier.
 */
export async function getRangeInsights(db: Db, tenant: TenantId, opts: { from: string; to: string }) {
  const { from, to } = opts;
  if (!ISO_DAY.test(from) || !ISO_DAY.test(to) || from > to) {
    return { error: "from and to must be YYYY-MM-DD with from <= to" as const };
  }
  if (to > addDays(from, INSIGHTS_RANGE_MAX_DAYS - 1)) {
    return { error: "Choose a period of up to 100 years" as const };
  }
  const hidden = await hiddenPlaceKeySet(db, tenant);
  const merges = await placeMergeMap(db, tenant);
  // Hidden places are left out in SQL, so only the rows shown come back.
  const visible = [eq(visits.tenant, tenant), sql`${visits.placeKey} is not null`];
  if (hidden.size) visible.push(sql`not ${inArray(visits.placeKey, [...hidden])}`);
  const current = await periodSummary(db, tenant, from, to);
  const last = sameRangeLastYear(from, to);
  const previous = await periodSummary(db, tenant, last.from, last.to);

  // Group by the place the user kept, so a house split across Google place ids
  // and 100 m cells comes back as one row with the time added together.
  const keptKey = sql<string>`coalesce(${placeMerges.intoKey}, ${visits.placeKey})`;
  const placeFilters = [...visible, gte(visits.date, from), lte(visits.date, to)];
  if (hidden.size) {
    placeFilters.push(sql`${keptKey} not in (${sql.join([...hidden].map((key) => sql`${key}`), sql`, `)})`);
  }
  const placeRows = await db
    .select({
      key: keptKey,
      minutes: sql<number>`coalesce(sum(${visits.durationMinutes}), 0)`,
      visits: sql<number>`count(*)::int`,
      members: sql<number>`count(distinct ${visits.placeKey})::int`,
    })
    .from(visits)
    .leftJoin(placeMerges, and(eq(placeMerges.tenant, visits.tenant), eq(placeMerges.placeKey, visits.placeKey)))
    .where(and(...placeFilters))
    .groupBy(keptKey)
    .orderBy(desc(sql`coalesce(sum(${visits.durationMinutes}), 0)`))
    .limit(8);
  const topKeys = placeRows.map((r) => r.key);

  // First visits: places whose earliest stay ever falls inside the period. Counted in
  // the database; only the newest eight come back to name. Merged-away keys are not
  // their own place, so they are left out of the sample.
  const firsts = db
    .select({ key: sql<string>`${visits.placeKey}`.as("key"), first: sql<string>`min(${visits.date})`.as("first") })
    .from(visits)
    .where(and(...visible))
    .groupBy(visits.placeKey)
    .having(and(gte(sql`min(${visits.date})`, from), lte(sql`min(${visits.date})`, to)))
    .as("firsts");
  const [newCount] = await db.select({ n: sql<number>`count(*)::int` }).from(firsts);
  const newSample = await db.select({ key: firsts.key }).from(firsts).orderBy(desc(firsts.first), firsts.key).limit(8);
  const shownNew = newSample.map((f) => f.key).filter((key) => !merges.has(key));

  const lookupKeys = [
    ...new Set([...topKeys.flatMap((key) => keysForCanonical(key, merges)), ...shownNew]),
  ];
  const groups = await placeGroups(db, tenant, undefined, lookupKeys);
  const foldedGroups = foldPlaceGroups(groups, merges);
  const names = await placeDisplayNames(db, tenant, foldedGroups);
  const byKey = new Map(placeRows.map((r) => [r.key, r]));
  const byPos = new Map(foldedGroups.map((g) => [g.key, g]));
  const suggestions = suggestPlaceMerges(
    topKeys.flatMap((key) => {
      const g = byPos.get(key);
      return g ? [{ key, lat: g.lat, lon: g.lon }] : [];
    }),
  );

  return {
    current,
    last_year: previous,
    top_places: topKeys.map((key) => ({
      key,
      label: names.get(key) ?? key,
      minutes: Math.round(Number(byKey.get(key)?.minutes ?? 0)),
      visits: byKey.get(key)?.visits ?? 0,
      members: Math.max(byKey.get(key)?.members ?? 1, mappedMemberCount(key, merges)),
    })),
    new_places: {
      count: newCount?.n ?? 0,
      sample: shownNew.map((key) => ({ key, label: names.get(key) ?? key })),
    },
    merge_suggestions: suggestions.map((keys) => ({
      keys,
      labels: keys.map((key) => names.get(key) ?? key),
    })),
    merge_near_m: PLACE_MERGE_NEAR_M,
  };
}

function mappedMemberCount(canon: string, merges: ReadonlyMap<string, string>): number {
  let n = 1;
  for (const member of merges.keys()) {
    if (member !== canon && canonicalPlaceKey(member, merges) === canon) n += 1;
  }
  return n;
}

/**
 * "On this day": the same calendar day in earlier years, newest first, with distance,
 * counts and the places where most time was spent. In-app only (never emailed).
 */
export async function getOnThisDay(db: Db, tenant: TenantId, opts: { date: string }) {
  if (!ISO_DAY.test(opts.date)) return { error: "date must be YYYY-MM-DD" as const };
  const monthDay = opts.date.slice(5);
  const days = await db
    .select({
      date: dayStats.date,
      miles: dayStats.totalDistanceMiles,
      visits: dayStats.visitCount,
      journeys: dayStats.activityCount,
      modes: dayStats.modes,
    })
    .from(dayStats)
    .where(
      and(eq(dayStats.tenant, tenant), sql`substr(${dayStats.date}, 6, 5) = ${monthDay}`, lt(dayStats.date, opts.date)),
    )
    .orderBy(desc(dayStats.date))
    .limit(25);
  if (!days.length) return { date: opts.date, years: [] };

  const hidden = await hiddenPlaceKeySet(db, tenant);
  const stays = await db
    .select({
      date: visits.date,
      key: sql<string>`${visits.placeKey}`,
      minutes: sql<number>`coalesce(sum(${visits.durationMinutes}), 0)`,
    })
    .from(visits)
    .where(
      and(
        eq(visits.tenant, tenant),
        inArray(visits.date, days.map((d) => d.date)),
        sql`${visits.placeKey} is not null`,
      ),
    )
    .groupBy(visits.date, visits.placeKey);
  const keys = [...new Set(stays.map((r) => r.key))].filter((k) => !hidden.has(k));
  const groups = await placeGroups(db, tenant, undefined, keys);
  const names = await placeDisplayNames(db, tenant, groups);

  return {
    date: opts.date,
    years: days.map((d) => ({
      date: d.date,
      years_ago: Number(opts.date.slice(0, 4)) - Number(d.date.slice(0, 4)),
      miles: Math.round(d.miles * 10) / 10,
      visits: d.visits,
      journeys: d.journeys,
      modes: d.modes,
      places: stays
        .filter((r) => r.date === d.date && !hidden.has(r.key))
        .sort((a, b) => Number(b.minutes) - Number(a.minutes))
        .slice(0, 3)
        .map((r) => ({ key: r.key, label: names.get(r.key) ?? r.key })),
    })),
  };
}

export async function getCorridorDetail(db: Db, tenant: TenantId, a: string, b: string) {
  const from = a.slice(0, 200);
  const to = b.slice(0, 200);
  const [left, right] = [from, to].sort();
  const days = await db
    .select({
      date: visits.date,
      start: visits.start,
      end: visits.end,
      cluster: visits.cluster,
      lat: visits.lat,
      lon: visits.lon,
    })
    .from(visits)
    .where(
      and(
        eq(visits.tenant, tenant),
        or(eq(visits.cluster, left), eq(visits.cluster, right)),
      ),
    )
    .orderBy(visits.start)
    .limit(2000);

  const acts = await db
    .select({
      date: activities.date,
      start: activities.start,
      end: activities.end,
      mode: activities.mode,
      duration_minutes: activities.durationMinutes,
      start_lat: activities.startLat,
      start_lon: activities.startLon,
      end_lat: activities.endLat,
      end_lon: activities.endLon,
    })
    .from(activities)
    .where(eq(activities.tenant, tenant))
    .limit(4000);

  const byDate = new Map<string, typeof days>();
  for (const v of days) {
    const list = byDate.get(v.date) ?? [];
    list.push(v);
    byDate.set(v.date, list);
  }
  const transitions: {
    date: string;
    from: string;
    to: string;
    mode: string;
    duration_minutes: number;
  }[] = [];
  let fromLat = 0;
  let fromLon = 0;
  let toLat = 0;
  let toLon = 0;
  let fromN = 0;
  let toN = 0;
  for (const v of days) {
    if (v.cluster === left) {
      fromLat += v.lat;
      fromLon += v.lon;
      fromN += 1;
    } else {
      toLat += v.lat;
      toLon += v.lon;
      toN += 1;
    }
  }
  for (const [date, list] of byDate) {
    const sorted = [...list].sort((x, y) => x.start.localeCompare(y.start));
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const next = sorted[i];
      if (prev.cluster === next.cluster) continue;
      const pair = [prev.cluster, next.cluster].sort();
      if (pair[0] !== left || pair[1] !== right) continue;
      const act = acts.find((a) => a.date === date && a.start >= prev.start && a.start <= next.start);
      transitions.push({
        date,
        from: prev.cluster,
        to: next.cluster,
        mode: act?.mode || "unknown",
        duration_minutes: act?.duration_minutes ?? 0,
      });
    }
  }
  if (transitions.length === 0) return null;
  return {
    from: left,
    to: right,
    count: transitions.length,
    from_lat: fromN ? fromLat / fromN : null,
    from_lon: fromN ? fromLon / fromN : null,
    to_lat: toN ? toLat / toN : null,
    to_lon: toN ? toLon / toN : null,
    transitions: transitions.slice(0, 80),
  };
}

export async function getTripRange(db: Db, tenant: TenantId, start: string, end: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) {
    return { error: "Invalid range" as const };
  }
  const dates: string[] = [];
  const cursor = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  while (cursor <= last && dates.length < 366) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  const visitRows = await db
    .select()
    .from(visits)
    .where(and(eq(visits.tenant, tenant), gte(visits.date, start), lte(visits.date, dates[dates.length - 1]!)))
    .orderBy(visits.start);
  const activityRows = await db
    .select()
    .from(activities)
    .where(
      and(eq(activities.tenant, tenant), gte(activities.date, start), lte(activities.date, dates[dates.length - 1]!)),
    )
    .orderBy(activities.start);
  const stats = await db
    .select()
    .from(dayStats)
    .where(and(eq(dayStats.tenant, tenant), gte(dayStats.date, start), lte(dayStats.date, dates[dates.length - 1]!)));
  const miles = stats.reduce((s, d) => s + (d.totalDistanceMiles || 0), 0);
  return {
    start,
    end: dates[dates.length - 1],
    dates,
    truncated: end > dates[dates.length - 1]!,
    total_miles: miles,
    visits: visitRows.map((v) => ({
      start: v.start,
      end: v.end,
      lat: v.lat,
      lon: v.lon,
      cluster: v.cluster,
      semantic_type: v.semanticType,
      duration_minutes: v.durationMinutes,
    })),
    activities: activityRows.map((a) => ({
      start: a.start,
      end: a.end,
      start_lat: a.startLat,
      start_lon: a.startLon,
      end_lat: a.endLat,
      end_lon: a.endLon,
      mode: a.mode,
      distance_meters: a.distanceMeters,
      duration_minutes: a.durationMinutes,
    })),
  };
}

const ROUTE_RANGE_MAX_DAYS = 366;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Every journey line in a date range, as recorded (GPS trace when the journey has
 * fixes, else a straight start-to-end line). No routing calls, so a whole year
 * loads quickly; lines are thinned more the longer the range.
 */
export async function getRouteLines(
  db: Db,
  tenant: TenantId,
  opts: { from: string; to: string; sourceIds?: string[] },
) {
  const { from } = opts;
  if (!ISO_DAY.test(from) || !ISO_DAY.test(opts.to) || from > opts.to) {
    return { error: "from and to must be YYYY-MM-DD with from <= to" as const };
  }
  const lastAllowed = addDays(from, ROUTE_RANGE_MAX_DAYS - 1);
  const to = opts.to > lastAllowed ? lastAllowed : opts.to;
  const spanDays = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  const minSpacingM = spanDays <= 2 ? 25 : spanDays <= 45 ? 120 : 350;

  const rows = await db
    .select({
      date: activities.date,
      start: activities.start,
      end: activities.end,
      startLat: activities.startLat,
      startLon: activities.startLon,
      endLat: activities.endLat,
      endLon: activities.endLon,
      mode: activities.mode,
      distanceMeters: activities.distanceMeters,
      sourceId: activities.sourceId,
      path: activities.path,
      railGeometry: activities.railGeometry,
    })
    .from(activities)
    .where(and(eq(activities.tenant, tenant), gte(activities.date, from), lte(activities.date, to)))
    .orderBy(activities.start);
  const picked = opts.sourceIds?.length
    ? rows.filter((r) => r.sourceId && opts.sourceIds!.includes(r.sourceId))
    : rows;

  const modes: Record<string, { count: number; miles: number }> = {};
  const dates = new Set<string>();
  let totalMiles = 0;
  const lines = picked.map((a) => {
    const miles = a.distanceMeters * METERS_TO_MILES;
    totalMiles += miles;
    dates.add(a.date);
    const m = (modes[a.mode] ??= { count: 0, miles: 0 });
    m.count += 1;
    m.miles += miles;
    // Trains follow the tracks when the browser has worked out the rail line.
    const railLine =
      (a.mode === "train" || a.mode === "subway") && a.railGeometry && a.railGeometry.length >= 2
        ? a.railGeometry.map(([lat, lon]) => [lat, lon, 0] as PathPoint)
        : null;
    const trace = railLine ?? journeyTrace(a);
    const pts = trace
      ? thinTrace(trace, { minSpacingM, maxPoints: 200 })
      : [
          [a.startLat, a.startLon],
          [a.endLat, a.endLon],
        ];
    return {
      date: a.date,
      start: a.start,
      mode: a.mode,
      source_id: a.sourceId,
      recorded: Boolean(trace),
      miles: Math.round(miles * 10) / 10,
      coords: pts.map((p) => [round5(p[0]), round5(p[1])] as [number, number]),
    };
  });
  for (const m of Object.values(modes)) m.miles = Math.round(m.miles * 10) / 10;

  return {
    from,
    to,
    truncated: to !== opts.to,
    days: dates.size,
    total_miles: Math.round(totalMiles * 10) / 10,
    modes,
    lines,
  };
}

const HOTSPOT_RADIUS_DEFAULT_M = 150;
const HOTSPOT_RADIUS_MAX_M = 2000;
const HOTSPOT_DAYS_MAX = 400;

/** Days with a stay near a point (a hotspot), newest first, with time spent. */
/** Longest range a GPX or GeoJSON export covers (GPS paths make them large). */
export const EXPORT_PATH_RANGE_MAX_DAYS = 366;

/**
 * Stays and journeys for an export. CSV (stays only) may span everything; formats with
 * journey geometry need a range of at most a year.
 */
export async function getExportRows(
  db: Db,
  tenant: TenantId,
  opts: { from?: string; to?: string; journeys: boolean },
) {
  const from = opts.from?.trim() || "";
  const to = opts.to?.trim() || "";
  if ((from && !ISO_DAY.test(from)) || (to && !ISO_DAY.test(to)) || (from && to && from > to)) {
    return { error: "from and to must be YYYY-MM-DD with from <= to" as const };
  }
  if (opts.journeys) {
    if (!from || !to) return { error: "Choose a date range for GPX or GeoJSON" as const };
    if (to > addDays(from, EXPORT_PATH_RANGE_MAX_DAYS - 1)) {
      return { error: "GPX and GeoJSON exports cover up to a year at a time" as const };
    }
  }
  const visitFilters = [eq(visits.tenant, tenant)];
  if (from) visitFilters.push(gte(visits.date, from));
  if (to) visitFilters.push(lte(visits.date, to));
  const visitRows = await db
    .select({
      start: visits.start,
      end: visits.end,
      date: visits.date,
      lat: visits.lat,
      lon: visits.lon,
      durationMinutes: visits.durationMinutes,
      semanticType: visits.semanticType,
      placeKey: visits.placeKey,
      cluster: visits.cluster,
    })
    .from(visits)
    .where(and(...visitFilters))
    .orderBy(visits.start);
  if (!opts.journeys) return { visits: visitRows, journeys: [] };

  const journeyRows = await db
    .select({
      start: activities.start,
      end: activities.end,
      date: activities.date,
      startLat: activities.startLat,
      startLon: activities.startLon,
      endLat: activities.endLat,
      endLon: activities.endLon,
      mode: activities.mode,
      distanceMeters: activities.distanceMeters,
      path: activities.path,
    })
    .from(activities)
    .where(and(eq(activities.tenant, tenant), gte(activities.date, from), lte(activities.date, to)))
    .orderBy(activities.start);
  return { visits: visitRows, journeys: journeyRows };
}

export async function getHotspotDays(
  db: Db,
  tenant: TenantId,
  opts: { lat: number; lon: number; radiusM?: number },
) {
  const { lat, lon } = opts;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return { error: "lat and lon are required" as const };
  }
  const radiusM = Math.min(
    HOTSPOT_RADIUS_MAX_M,
    Math.max(10, Number.isFinite(opts.radiusM) ? opts.radiusM! : HOTSPOT_RADIUS_DEFAULT_M),
  );
  const dLat = radiusM / 110_540;
  const dLon = radiusM / (111_320 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  const rows = await db
    .select({
      date: visits.date,
      start: visits.start,
      end: visits.end,
      lat: visits.lat,
      lon: visits.lon,
      cluster: visits.cluster,
      semanticType: visits.semanticType,
      durationMinutes: visits.durationMinutes,
    })
    .from(visits)
    .where(
      and(
        eq(visits.tenant, tenant),
        gte(visits.lat, lat - dLat),
        lte(visits.lat, lat + dLat),
        gte(visits.lon, lon - dLon),
        lte(visits.lon, lon + dLon),
      ),
    );

  const byDate = new Map<string, { minutes: number; visits: number; first: string; last: string }>();
  let totalMinutes = 0;
  for (const v of rows) {
    if (haversineM(lat, lon, v.lat, v.lon) > radiusM) continue;
    totalMinutes += v.durationMinutes;
    const day = byDate.get(v.date);
    if (!day) {
      byDate.set(v.date, { minutes: v.durationMinutes, visits: 1, first: v.start, last: v.end });
    } else {
      day.minutes += v.durationMinutes;
      day.visits += 1;
      if (v.start < day.first) day.first = v.start;
      if (v.end > day.last) day.last = v.end;
    }
  }
  const days = [...byDate.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, d]) => ({
      date,
      minutes: Math.round(d.minutes),
      visits: d.visits,
      first: d.first,
      last: d.last,
    }));
  return {
    lat,
    lon,
    radius_m: radiusM,
    total_days: days.length,
    total_minutes: Math.round(totalMinutes),
    truncated: days.length > HOTSPOT_DAYS_MAX,
    days: days.slice(0, HOTSPOT_DAYS_MAX),
  };
}

export async function listNamedTrips(db: Db, tenant: TenantId) {
  return db.select().from(namedTrips).where(eq(namedTrips.tenant, tenant)).orderBy(desc(namedTrips.updatedAt));
}

export async function upsertNamedTrip(
  db: Db,
  tenant: TenantId,
  body: { id?: string; name: string; start: string; end: string; dates?: string[] },
) {
  const name = body.name.trim().slice(0, 80);
  if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(body.start) || !/^\d{4}-\d{2}-\d{2}$/.test(body.end)) {
    return { error: "Invalid trip" as const };
  }
  const id = body.id || crypto.randomUUID();
  const now = new Date();
  const dates = body.dates?.length ? body.dates : [body.start, body.end];
  const existing = body.id
    ? await db
        .select({ id: namedTrips.id })
        .from(namedTrips)
        .where(and(eq(namedTrips.tenant, tenant), eq(namedTrips.id, id)))
        .limit(1)
    : [];
  if (body.id && !existing[0]) return { error: "Not found" as const };
  if (existing[0]) {
    await db
      .update(namedTrips)
      .set({ name, start: body.start, end: body.end, dates, updatedAt: now })
      .where(and(eq(namedTrips.tenant, tenant), eq(namedTrips.id, id)));
  } else {
    await db.insert(namedTrips).values({
      id,
      tenant,
      name,
      start: body.start,
      end: body.end,
      dates,
      createdAt: now,
      updatedAt: now,
    });
  }
  return { id, name, start: body.start, end: body.end, dates };
}

export async function deleteNamedTrip(db: Db, tenant: TenantId, id: string) {
  const rows = await db
    .delete(namedTrips)
    .where(and(eq(namedTrips.tenant, tenant), eq(namedTrips.id, id)))
    .returning({ id: namedTrips.id });
  if (!rows[0]) return { error: "Not found" as const };
  return { ok: true as const };
}

export async function listChapters(db: Db, tenant: TenantId) {
  return db.select().from(lifeChapters).where(eq(lifeChapters.tenant, tenant)).orderBy(lifeChapters.start);
}

export async function upsertChapter(
  db: Db,
  tenant: TenantId,
  body: { id?: string; name: string; start: string; end: string },
) {
  const name = body.name.trim().slice(0, 80);
  if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(body.start) || !/^\d{4}-\d{2}-\d{2}$/.test(body.end)) {
    return { error: "Invalid chapter" as const };
  }
  const id = body.id || crypto.randomUUID();
  const now = new Date();
  const existing = body.id
    ? await db
        .select({ id: lifeChapters.id })
        .from(lifeChapters)
        .where(and(eq(lifeChapters.tenant, tenant), eq(lifeChapters.id, id)))
        .limit(1)
    : [];
  if (body.id && !existing[0]) return { error: "Not found" as const };
  if (existing[0]) {
    await db
      .update(lifeChapters)
      .set({ name, start: body.start, end: body.end, updatedAt: now })
      .where(and(eq(lifeChapters.tenant, tenant), eq(lifeChapters.id, id)));
  } else {
    await db.insert(lifeChapters).values({
      id,
      tenant,
      name,
      start: body.start,
      end: body.end,
      createdAt: now,
      updatedAt: now,
    });
  }
  return { id, name, start: body.start, end: body.end };
}

export async function deleteChapter(db: Db, tenant: TenantId, id: string) {
  const rows = await db
    .delete(lifeChapters)
    .where(and(eq(lifeChapters.tenant, tenant), eq(lifeChapters.id, id)))
    .returning({ id: lifeChapters.id });
  if (!rows[0]) return { error: "Not found" as const };
  return { ok: true as const };
}

export async function listImportJobs(db: Db, tenant: TenantId) {
  const rows = await db
    .select({
      id: importJobs.id,
      sourceId: importJobs.sourceId,
      status: importJobs.status,
      error: importJobs.error,
      visitCount: importJobs.visitCount,
      activityCount: importJobs.activityCount,
      parsedCount: importJobs.parsedCount,
      merge: importJobs.merge,
      chosenFile: importJobs.chosenFile,
      createdAt: importJobs.createdAt,
      updatedAt: importJobs.updatedAt,
    })
    .from(importJobs)
    .where(eq(importJobs.tenant, tenant))
    .orderBy(desc(importJobs.createdAt))
    .limit(100);
  return rows;
}

export async function staffTenantStats(db: Db, tenant: TenantId) {
  const [visitRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(visits)
    .where(eq(visits.tenant, tenant));
  const [sourceRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(dataSources)
    .where(eq(dataSources.tenant, tenant));
  const jobs = await db
    .select({
      id: importJobs.id,
      status: importJobs.status,
      updatedAt: importJobs.updatedAt,
      parsedCount: importJobs.parsedCount,
      visitCount: importJobs.visitCount,
      error: importJobs.error,
    })
    .from(importJobs)
    .where(eq(importJobs.tenant, tenant))
    .orderBy(desc(importJobs.updatedAt))
    .limit(20);
  const now = Date.now();
  const recentJobs = jobs.map((j) => {
    const updated = j.updatedAt ? new Date(j.updatedAt).getTime() : now;
    const ageMinutes = Number.isFinite(updated)
      ? Math.max(0, Math.round((now - updated) / 60_000))
      : 0;
    return {
      id: j.id,
      status: j.status,
      ageMinutes,
      parsedCount: j.parsedCount ?? 0,
      visitCount: j.visitCount ?? 0,
      error: j.error,
    };
  });
  const stuckJobs = recentJobs.filter(
    (j) => (j.status === "pending" || j.status === "processing") && j.ageMinutes >= 15,
  );
  return {
    visitCount: visitRow?.count ?? 0,
    sourceCount: sourceRow?.count ?? 0,
    latestJobStatus: recentJobs[0]?.status ?? null,
    recentJobCount: recentJobs.length,
    stuckJobCount: stuckJobs.length,
    stuckJobs,
    recentJobs,
  };
}

/**
 * Every visit folded onto a ~100 m grid: [lat, lon, visits, days, minutes, first date].
 * The browser matches these against boundary files to count countries, counties and
 * boroughs, so the server only runs one grouped query. Hidden places are left out.
 */
export async function getAreaPoints(db: Db, tenant: TenantId) {
  const hidden = await hiddenPlaceKeySet(db, tenant);
  const where = [eq(visits.tenant, tenant)];
  if (hidden.size) where.push(sql`(${visits.placeKey} is null or not ${inArray(visits.placeKey, [...hidden])})`);
  const lat = sql<number>`round(${visits.lat}::numeric, 3)::float8`;
  const lon = sql<number>`round(${visits.lon}::numeric, 3)::float8`;
  const rows = await db
    .select({
      lat,
      lon,
      visits: sql<number>`count(*)::int`,
      days: sql<number>`count(distinct ${visits.date})::int`,
      minutes: sql<number>`coalesce(sum(${visits.durationMinutes}), 0)::float8`,
      first: sql<string>`min(${visits.date})`,
    })
    .from(visits)
    .where(and(...where))
    .groupBy(lat, lon);
  // Where journeys started or ended: you were there, even without a recorded stay.
  const ends = rowsOfArea<{ lat: number; lon: number; n: number; first: string }>(
    await db.execute(sql`
      select round(e.lat::numeric, 3)::float8 as lat, round(e.lon::numeric, 3)::float8 as lon,
             count(*)::int as n, min(e.date) as first
      from (
        select ${activities.startLat} as lat, ${activities.startLon} as lon, ${activities.date} as date
        from ${activities} where ${activities.tenant} = ${tenant}
        union all
        select ${activities.endLat}, ${activities.endLon}, ${activities.date}
        from ${activities} where ${activities.tenant} = ${tenant}
      ) e
      group by 1, 2
    `),
  );
  // Journey GPS tracks, to about 1 km: places passed through on the way.
  const passes = rowsOfArea<{ lat: number; lon: number; n: number; first: string }>(
    await db.execute(sql`
      select tc.lat, tc.lon, count(*)::int as n, min(tc.date) as first
      from ${trackCells(tenant)} tc
      group by 1, 2
    `),
  );
  const brief = (r: { lat: number; lon: number; n: number; first: string }) =>
    [Number(r.lat), Number(r.lon), Number(r.n), String(r.first)] as const;
  return {
    points: rows.map((r) => [Number(r.lat), Number(r.lon), r.visits, r.days, Math.round(Number(r.minutes)), r.first] as const),
    ends: ends.map(brief),
    passes: passes.filter((r) => r.lat != null && r.lon != null).map(brief),
  };
}

export type AreaDay = { date: string; stays: number; journeys: number; passed: boolean };

/**
 * The days you were in one area: stays and journey starts or ends in its cells
 * (rounded to 3 places, as in getAreaPoints), and journeys whose GPS track crossed
 * its 1 km cells. Newest first.
 */
export async function getAreaDays(db: Db, tenant: TenantId, cells: AreaDayCells): Promise<{ days: AreaDay[] }> {
  const byDate = new Map<string, AreaDay>();
  const day = (date: string) => {
    let d = byDate.get(date);
    if (!d) byDate.set(date, (d = { date, stays: 0, journeys: 0, passed: false }));
    return d;
  };
  const asJson = (list: [number, number][]) => JSON.stringify(list.map(([lat, lon]) => ({ lat, lon })));
  if (cells.stays.length) {
    const hidden = JSON.stringify([...(await hiddenPlaceKeySet(db, tenant))]);
    const stayCells = asJson(cells.stays);
    const stays = rowsOfArea<{ date: string; n: number }>(
      await db.execute(sql`
        select ${visits.date} as date, count(*)::int as n
        from ${visits}
        join jsonb_to_recordset(${stayCells}::jsonb) as c(lat float8, lon float8)
          on round(${visits.lat}::numeric, 3)::float8 = c.lat and round(${visits.lon}::numeric, 3)::float8 = c.lon
        where ${visits.tenant} = ${tenant}
          and (${visits.placeKey} is null or ${visits.placeKey} not in (select jsonb_array_elements_text(${hidden}::jsonb)))
        group by 1
      `),
    );
    for (const r of stays) day(String(r.date)).stays += Number(r.n);
    const ends = rowsOfArea<{ date: string; n: number }>(
      await db.execute(sql`
        select ${activities.date} as date, count(*)::int as n
        from ${activities}
        where ${activities.tenant} = ${tenant} and exists (
          select 1 from jsonb_to_recordset(${stayCells}::jsonb) as c(lat float8, lon float8)
          where (round(${activities.startLat}::numeric, 3)::float8 = c.lat and round(${activities.startLon}::numeric, 3)::float8 = c.lon)
             or (round(${activities.endLat}::numeric, 3)::float8 = c.lat and round(${activities.endLon}::numeric, 3)::float8 = c.lon)
        )
        group by 1
      `),
    );
    for (const r of ends) day(String(r.date)).journeys += Number(r.n);
  }
  if (cells.passes.length) {
    const passCells = asJson(cells.passes);
    const passes = rowsOfArea<{ date: string }>(
      await db.execute(sql`
        select distinct tc.date
        from ${trackCells(tenant)} tc
        join jsonb_to_recordset(${passCells}::jsonb) as c(lat float8, lon float8)
          on tc.lat = c.lat and tc.lon = c.lon
      `),
    );
    for (const r of passes) day(String(r.date)).passed = true;
  }
  return { days: [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date)) };
}

/**
 * Every journey's GPS fixes (not flights) as (date, lat, lon) rounded to 2 places,
 * plus points every 0.5 km along the straight line between consecutive fixes up to
 * 20 km apart (0.5 km spacing, under the ~1 km cell, so no cell is skipped).
 * Trains snapped to the railway (rail_geometry) follow the tracks instead of the
 * raw fixes. On a fast train a phone may record a fix only every few km, so a
 * borough the line runs through can have no fix inside it. Longer gaps are left
 * empty: the straight line could be far from the real route.
 */
function trackCells(tenant: TenantId) {
  return sql`(
    with fixes as (
      select a.id, a.date, p.ord, (p.v->>0)::float8 as lat, (p.v->>1)::float8 as lon
      from ${activities} a
      cross join lateral (
        select case
          when jsonb_typeof(a.rail_geometry) = 'array' and jsonb_array_length(a.rail_geometry) >= 2 then a.rail_geometry
          else a.path
        end as line
      ) l
      cross join lateral jsonb_array_elements(l.line) with ordinality as p(v, ord)
      where a.tenant = ${tenant} and a.mode <> 'flying' and jsonb_typeof(l.line) = 'array'
    ), legs as (
      select date, lat, lon, lag(lat) over w as plat, lag(lon) over w as plon
      from fixes window w as (partition by id order by ord)
    ), sized as (
      select *, sqrt(power((lat - plat) * 111.32, 2) + power((lon - plon) * 111.32 * cos(radians(lat)), 2)) as km
      from legs
    ), points as (
      select date, lat, lon from sized
      union all
      select date, plat + (lat - plat) * s.i / n.steps, plon + (lon - plon) * s.i / n.steps
      from sized
      cross join lateral (select ceil(km / 0.5)::int as steps) n
      cross join lateral generate_series(1, n.steps - 1) as s(i)
      where plat is not null and km > 0.5 and km <= 20
    )
    select date, round(lat::numeric, 2)::float8 as lat, round(lon::numeric, 2)::float8 as lon from points
  )`;
}

function rowsOfArea<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  if (result && typeof result === "object" && "rows" in result) return (result as { rows: T[] }).rows;
  return [];
}

/** Longest span the trip summaries cover in one call (a page of trips, not all history). */
export const TRIP_SUMMARY_MAX_DAYS = 800;

/**
 * Per-day facts for labelling trips when places have no names: miles by mode, the
 * longest journey, how many places were visited, and whether any stay was at home.
 * A few grouped queries over the range, so it stays cheap on the free plan.
 */
export async function getTripDaySummaries(db: Db, tenant: TenantId, opts: { from: string; to: string }) {
  const { from, to } = opts;
  if (!ISO_DAY.test(from) || !ISO_DAY.test(to) || from > to) {
    return { error: "from and to must be YYYY-MM-DD with from <= to" as const };
  }
  if (to > addDays(from, TRIP_SUMMARY_MAX_DAYS - 1)) {
    return { error: "Choose a period of up to 800 days" as const };
  }
  const isHome = sql`${visits.semanticType} ilike '%home%'`;
  // Older exports tag only some stays at home as Home, so any stay at a place that
  // was ever tagged Home counts too.
  const homeKeys = (
    await db
      .selectDistinct({ key: visits.placeKey })
      .from(visits)
      .where(and(eq(visits.tenant, tenant), isHome, sql`${visits.placeKey} is not null`))
      .limit(50)
  ).map((r) => r.key as string);
  const atHome = homeKeys.length
    ? sql`(${isHome} or ${inArray(visits.placeKey, homeKeys)})`
    : isHome;
  const modeRows = await db
    .select({
      date: activities.date,
      mode: activities.mode,
      meters: sql<number>`coalesce(sum(${activities.distanceMeters}), 0)`,
      longest: sql<number>`coalesce(max(${activities.distanceMeters}), 0)`,
    })
    .from(activities)
    .where(and(eq(activities.tenant, tenant), gte(activities.date, from), lte(activities.date, to)))
    .groupBy(activities.date, activities.mode);
  const visitRows = await db
    .select({
      date: visits.date,
      places: sql<number>`count(distinct ${visits.placeKey})::int`,
      home: sql<boolean>`bool_or(${atHome})`,
    })
    .from(visits)
    .where(and(eq(visits.tenant, tenant), gte(visits.date, from), lte(visits.date, to)))
    .groupBy(visits.date);
  // Without any home stay on record, "away from home" would be wrong on every day.
  const knowsHome = homeKeys.length > 0;

  const byDate = new Map<
    string,
    { date: string; home: boolean; places: number; mode_miles: Record<string, number>; longest: { mode: string; miles: number } | null }
  >();
  const day = (date: string) => {
    let row = byDate.get(date);
    if (!row) {
      row = { date, home: false, places: 0, mode_miles: {}, longest: null };
      byDate.set(date, row);
    }
    return row;
  };
  for (const v of visitRows) {
    const row = day(v.date);
    row.home = Boolean(v.home);
    row.places = v.places;
  }
  for (const m of modeRows) {
    const row = day(m.date);
    row.mode_miles[m.mode] = Math.round(Number(m.meters) * METERS_TO_MILES * 10) / 10;
    const longest = Math.round(Number(m.longest) * METERS_TO_MILES * 10) / 10;
    if (!row.longest || longest > row.longest.miles) row.longest = { mode: m.mode, miles: longest };
  }
  return {
    knows_home: knowsHome,
    days: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}

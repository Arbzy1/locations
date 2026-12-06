/**
 * Visit editing that survives re-imports: hide/restore, move a stay, change its times,
 * add a missed stay, split and merge. Each edit changes the row and records what it did
 * (timeline_overrides, hidden_items), and replayTimelineEdits() puts it back after every
 * import. Requests stay a few statements each (Workers free plan).
 */
import {
  activities,
  and,
  classifyLocation,
  ensureDataSource,
  eq,
  gte,
  hiddenItems,
  lte,
  markAggregatesStale,
  placeLabels,
  sql,
  timelineOverrides,
  visitPlaceKey,
  visits,
  type TenantId,
  type VisitRow,
} from "@locations/db";
import type { createDb } from "@locations/db";
import type { ItemKind, ItemRef, ManualVisit, PlaceChoice, VisitEdit } from "./timeline-edit-checks";

type Db = ReturnType<typeof createDb>;
type Fail = { error: string; status: 400 | 404 | 409 };

/** Data source that holds stays the user added, so re-imports never replace them. */
export const ADDED_SOURCE_LABEL = "Added by you";
/** Most journeys a merge hides between the two stays. */
const MERGE_JOURNEYS_MAX = 50;

const fail = (status: Fail["status"], error: string): Fail => ({ error, status });
const minutesBetween = (start: string, end: string) => Math.round((Date.parse(end) - Date.parse(start)) / 6000) / 10;

/**
 * The key an item's note, mode and edits are stored under: its original start, which
 * differs from the row's start once its times were changed.
 */
export async function overrideKey(db: Db, tenant: TenantId, kind: ItemKind, start: string): Promise<string> {
  const [row] = await db
    .select({ itemStart: timelineOverrides.itemStart })
    .from(timelineOverrides)
    .where(and(eq(timelineOverrides.tenant, tenant), eq(timelineOverrides.kind, kind), eq(timelineOverrides.newStart, start)))
    .limit(1);
  return row?.itemStart ?? start;
}

async function visitAt(db: Db, tenant: TenantId, start: string): Promise<VisitRow | null> {
  const [row] = await db
    .select()
    .from(visits)
    .where(and(eq(visits.tenant, tenant), eq(visits.start, start)))
    .limit(1);
  return row ?? null;
}

type ResolvedPlace = { lat: number; lon: number; cluster: string; placeKey: string };

/** A place the user picked: one of their places (by key), or a point on the map. */
async function resolvePlace(db: Db, tenant: TenantId, place: PlaceChoice): Promise<ResolvedPlace | Fail> {
  if ("placeKey" in place) {
    const [row] = await db
      .select({ lat: visits.lat, lon: visits.lon, cluster: visits.cluster })
      .from(visits)
      .where(and(eq(visits.tenant, tenant), eq(visits.placeKey, place.placeKey)))
      .limit(1);
    if (!row) return fail(404, "Unknown place");
    return { ...row, placeKey: place.placeKey };
  }
  const placeKey = visitPlaceKey(null, place.lat, place.lon);
  if (place.label) {
    await db
      .insert(placeLabels)
      .values({ tenant, placeKey, label: place.label, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: [placeLabels.tenant, placeLabels.placeKey],
        set: { label: place.label, updatedAt: new Date() },
      });
  }
  return { lat: place.lat, lon: place.lon, cluster: classifyLocation(place.lat, place.lon), placeKey };
}

/** The row columns a moved stay gets. Google's place details no longer apply. */
function movedColumns(p: ResolvedPlace) {
  return {
    lat: p.lat,
    lon: p.lon,
    cluster: p.cluster,
    placeKey: p.placeKey,
    placeId: null,
    googleName: null,
    fixLat: null,
    fixLon: null,
    fixCount: null,
  };
}

/* ─── Hide / restore ─── */

export async function hideItem(db: Db, tenant: TenantId, ref: ItemRef): Promise<{ ok: true } | Fail> {
  const table = ref.kind === "visit" ? visits : activities;
  const [row] = await db
    .select()
    .from(table)
    .where(and(eq(table.tenant, tenant), eq(table.start, ref.start)))
    .limit(1);
  if (!row) return fail(404, "Not found");
  const { id: _id, importJobId: _job, ...kept } = row;
  await db
    .insert(hiddenItems)
    .values({ tenant, kind: ref.kind, itemStart: ref.start, date: row.date, row: kept, hiddenAt: new Date() })
    .onConflictDoUpdate({
      target: [hiddenItems.tenant, hiddenItems.kind, hiddenItems.itemStart],
      set: { date: row.date, row: kept, hiddenAt: new Date() },
    });
  await db.delete(table).where(and(eq(table.tenant, tenant), eq(table.start, ref.start)));
  await markAggregatesStale(db, tenant);
  return { ok: true };
}

export async function restoreItem(db: Db, tenant: TenantId, ref: ItemRef): Promise<{ ok: true } | Fail> {
  const where = and(eq(hiddenItems.tenant, tenant), eq(hiddenItems.kind, ref.kind), eq(hiddenItems.itemStart, ref.start));
  const [hidden] = await db.select().from(hiddenItems).where(where).limit(1);
  if (!hidden) return fail(404, "Not found");
  // The row was written by hideItem from our own select; tenant is forced to this one.
  const row = { ...hidden.row, tenant };
  if (ref.kind === "visit") await db.insert(visits).values(row as typeof visits.$inferInsert);
  else await db.insert(activities).values(row as typeof activities.$inferInsert);
  await db.delete(hiddenItems).where(where);
  await markAggregatesStale(db, tenant);
  return { ok: true };
}

/** The place name for a hidden stay: Google's name, else its type ("Home"), else none. */
function hiddenName(r: Record<string, unknown>): string | null {
  if (typeof r.googleName === "string" && r.googleName.trim()) return r.googleName.trim().slice(0, 80);
  const type = typeof r.semanticType === "string" ? r.semanticType.replace(/^TYPE_/, "").replace(/_/g, " ").trim() : "";
  if (!type || /^unknown$/i.test(type)) return null;
  return type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
}

export async function listHidden(db: Db, tenant: TenantId, date: string) {
  const rows = await db
    .select()
    .from(hiddenItems)
    .where(and(eq(hiddenItems.tenant, tenant), eq(hiddenItems.date, date)))
    .orderBy(hiddenItems.itemStart);
  return rows.map((h) => {
    const r = h.row as Record<string, unknown>;
    return {
      kind: h.kind,
      start: h.itemStart,
      end: typeof r.end === "string" ? r.end : null,
      name: hiddenName(r),
      place_key: typeof r.placeKey === "string" ? r.placeKey : null,
      lat: typeof r.lat === "number" ? r.lat : null,
      lon: typeof r.lon === "number" ? r.lon : null,
      mode: typeof r.mode === "string" ? r.mode : null,
      distance_meters: typeof r.distanceMeters === "number" ? r.distanceMeters : null,
    };
  });
}

/* ─── Move / change times ─── */

export async function editVisit(db: Db, tenant: TenantId, edit: VisitEdit) {
  const row = await visitAt(db, tenant, edit.start);
  if (!row) return fail(404, "Not found");
  let place: ResolvedPlace | null = null;
  if (edit.place) {
    const resolved = await resolvePlace(db, tenant, edit.place);
    if ("error" in resolved) return resolved;
    place = resolved;
  }
  if (edit.times && edit.times.start !== row.start) {
    if (await visitAt(db, tenant, edit.times.start)) return fail(409, "Another stay starts at that time");
  }
  const key = await overrideKey(db, tenant, "visit", row.start);
  const set: Partial<typeof visits.$inferInsert> = {};
  if (place) Object.assign(set, movedColumns(place));
  if (edit.times) {
    set.start = edit.times.start;
    set.end = edit.times.end;
    set.date = edit.times.start.slice(0, 10);
    set.durationMinutes = minutesBetween(edit.times.start, edit.times.end);
  }
  await db.update(visits).set(set).where(and(eq(visits.tenant, tenant), eq(visits.start, row.start)));

  const changes = {
    ...(place ? { lat: place.lat, lon: place.lon, placeKey: place.placeKey } : {}),
    ...(edit.times ? { newStart: edit.times.start, newEnd: edit.times.end } : {}),
    updatedAt: new Date(),
  };
  await db
    .insert(timelineOverrides)
    .values({ tenant, kind: "visit", itemStart: key, ...changes })
    .onConflictDoUpdate({
      target: [timelineOverrides.tenant, timelineOverrides.kind, timelineOverrides.itemStart],
      set: changes,
    });
  await markAggregatesStale(db, tenant);
  return { ok: true as const, start: set.start ?? row.start };
}

/* ─── Add / split / merge ─── */

async function insertAddedVisit(
  db: Db,
  tenant: TenantId,
  times: { start: string; end: string },
  place: Pick<VisitRow, "lat" | "lon" | "cluster" | "placeKey" | "placeId" | "googleName">,
) {
  const source = await ensureDataSource(db, { tenant, label: ADDED_SOURCE_LABEL });
  await db.insert(visits).values({
    tenant,
    sourceId: source.id,
    start: times.start,
    end: times.end,
    date: times.start.slice(0, 10),
    semanticType: "Unknown",
    durationMinutes: minutesBetween(times.start, times.end),
    lat: place.lat,
    lon: place.lon,
    cluster: place.cluster,
    placeKey: place.placeKey,
    placeId: place.placeId,
    googleName: place.googleName,
  });
}

export async function addManualVisit(db: Db, tenant: TenantId, input: ManualVisit) {
  if (await visitAt(db, tenant, input.start)) return fail(409, "Another stay starts at that time");
  const resolved = await resolvePlace(db, tenant, input.place);
  if ("error" in resolved) return resolved;
  await insertAddedVisit(db, tenant, input, { ...resolved, placeId: null, googleName: null });
  await markAggregatesStale(db, tenant);
  return { ok: true as const, start: input.start };
}

export async function splitVisit(db: Db, tenant: TenantId, input: { start: string; at: string }) {
  const row = await visitAt(db, tenant, input.start);
  if (!row) return fail(404, "Not found");
  const at = Date.parse(input.at);
  if (!(at - Date.parse(row.start) >= 60_000 && Date.parse(row.end) - at >= 60_000)) {
    return fail(400, "Split time must fall inside the stay");
  }
  if (await visitAt(db, tenant, input.at)) return fail(409, "Another stay starts at that time");
  const shortened = await editVisit(db, tenant, { start: row.start, place: null, times: { start: row.start, end: input.at } });
  if ("error" in shortened) return shortened;
  await insertAddedVisit(db, tenant, { start: input.at, end: row.end }, row);
  return { ok: true as const, starts: [row.start, input.at] };
}

export async function mergeVisits(db: Db, tenant: TenantId, input: { start: string; nextStart: string }) {
  const first = await visitAt(db, tenant, input.start);
  const next = await visitAt(db, tenant, input.nextStart);
  if (!first || !next) return fail(404, "Not found");
  if (Date.parse(next.start) <= Date.parse(first.start)) return fail(400, "The second stay must come later");
  if (Date.parse(next.start) - Date.parse(first.end) > 86_400_000) return fail(400, "Stays are too far apart to merge");
  // Journeys wholly between the two stays go with the gap.
  const between = await db
    .select({ start: activities.start, end: activities.end })
    .from(activities)
    .where(and(eq(activities.tenant, tenant), gte(activities.date, first.date), lte(activities.date, next.date)))
    .limit(500);
  const inGap = between.filter(
    (a) => Date.parse(a.start) >= Date.parse(first.start) && Date.parse(a.end) <= Date.parse(next.start),
  );
  if (inGap.length > MERGE_JOURNEYS_MAX) return fail(400, "Too many journeys between these stays");
  const end = Date.parse(next.end) > Date.parse(first.end) ? next.end : first.end;
  const extended = await editVisit(db, tenant, { start: first.start, place: null, times: { start: first.start, end } });
  if ("error" in extended) return extended;
  await hideItem(db, tenant, { kind: "visit", start: next.start });
  for (const a of inGap) await hideItem(db, tenant, { kind: "activity", start: a.start });
  return { ok: true as const, start: first.start, hiddenJourneys: inGap.length };
}

/* ─── Replay after import ─── */

/**
 * Re-apply moves, time changes and hides to rows an import (re)wrote. One select and
 * three statements, whatever the number of edits.
 */
export async function replayTimelineEdits(db: Db, tenant: TenantId): Promise<void> {
  const edits = await db
    .select({
      itemStart: timelineOverrides.itemStart,
      lat: timelineOverrides.lat,
      lon: timelineOverrides.lon,
      placeKey: timelineOverrides.placeKey,
      newStart: timelineOverrides.newStart,
      newEnd: timelineOverrides.newEnd,
    })
    .from(timelineOverrides)
    .where(
      and(
        eq(timelineOverrides.tenant, tenant),
        eq(timelineOverrides.kind, "visit"),
        sql`(${timelineOverrides.lat} is not null or ${timelineOverrides.newStart} is not null)`,
      ),
    );
  if (edits.length) {
    const list = edits.map((e) => {
      const moved = e.lat != null && e.lon != null;
      const timed = !!e.newStart && !!e.newEnd;
      return {
        item_start: e.itemStart,
        moved,
        lat: moved ? e.lat : null,
        lon: moved ? e.lon : null,
        cluster: moved ? classifyLocation(e.lat!, e.lon!) : null,
        place_key: moved ? e.placeKey : null,
        new_start: timed ? e.newStart : null,
        new_end: timed ? e.newEnd : null,
        date: timed ? e.newStart!.slice(0, 10) : null,
        duration: timed ? minutesBetween(e.newStart!, e.newEnd!) : null,
      };
    });
    // A row already at its new start (edited before, kept by a merge import) is left
    // alone, so a re-import cannot make two stays with the same start.
    await db.execute(sql`
      update visits as v set
        start = coalesce(o.new_start, v.start),
        "end" = coalesce(o.new_end, v."end"),
        date = coalesce(o.date, v.date),
        duration_minutes = coalesce(o.duration, v.duration_minutes),
        lat = coalesce(o.lat, v.lat),
        lon = coalesce(o.lon, v.lon),
        cluster = coalesce(o.cluster, v.cluster),
        place_key = case when o.moved then o.place_key else v.place_key end,
        place_id = case when o.moved then null else v.place_id end,
        google_name = case when o.moved then null else v.google_name end,
        fix_lat = case when o.moved then null else v.fix_lat end,
        fix_lon = case when o.moved then null else v.fix_lon end,
        fix_count = case when o.moved then null else v.fix_count end
      from jsonb_to_recordset(${JSON.stringify(list)}::jsonb) as o(
        item_start text, moved boolean, lat real, lon real, cluster text, place_key text,
        new_start text, new_end text, date text, duration real
      )
      where v.tenant = ${tenant} and v.start = o.item_start
        and not exists (
          select 1 from visits w where w.tenant = ${tenant} and w.start = o.new_start and w.start <> v.start
        )
    `);
  }
  await db.execute(sql`
    delete from visits as v using hidden_items as h
    where v.tenant = ${tenant} and h.tenant = ${tenant} and h.kind = 'visit' and h.item_start = v.start
  `);
  await db.execute(sql`
    delete from activities as a using hidden_items as h
    where a.tenant = ${tenant} and h.tenant = ${tenant} and h.kind = 'activity' and h.item_start = a.start
  `);
}

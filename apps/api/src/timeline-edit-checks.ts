/**
 * Request checks for visit editing (pure, so the API imports them directly). Every
 * field is picked and checked one by one; nothing from a body is spread into a write.
 */

export type ItemKind = "visit" | "activity";
export type ItemRef = { kind: ItemKind; start: string };
export type PlaceChoice = { placeKey: string } | { lat: number; lon: number; label: string | null };
export type VisitEdit = { start: string; place: PlaceChoice | null; times: { start: string; end: string } | null };
export type ManualVisit = { start: string; end: string; place: PlaceChoice };

type Check<T> = { ok: true; value: T } | { ok: false; error: string };

/** "2025-05-04T09:30:00.000+01:00" style: what Timeline exports and the editor sends. */
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
/** Longest stay the editor accepts (a week). */
export const MAX_STAY_MS = 7 * 86_400_000;
export const LABEL_MAX = 80;

const obj = (body: unknown): Record<string, unknown> | null =>
  body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;

function startOf(raw: unknown): string | null {
  return typeof raw === "string" && raw.length > 0 && raw.length <= 40 ? raw : null;
}

function timestamp(raw: unknown): string | null {
  return typeof raw === "string" && TIMESTAMP.test(raw) && Number.isFinite(Date.parse(raw)) ? raw : null;
}

function times(startRaw: unknown, endRaw: unknown): Check<{ start: string; end: string }> {
  const start = timestamp(startRaw);
  const end = timestamp(endRaw);
  if (!start || !end) return { ok: false, error: "Times must be full timestamps" };
  const ms = Date.parse(end) - Date.parse(start);
  if (ms < 60_000) return { ok: false, error: "A stay must end at least a minute after it starts" };
  if (ms > MAX_STAY_MS) return { ok: false, error: "A stay can be at most a week long" };
  return { ok: true, value: { start, end } };
}

function place(raw: unknown): Check<PlaceChoice> {
  const p = obj(raw);
  if (!p) return { ok: false, error: "place must be an object" };
  if (typeof p.placeKey === "string") {
    const placeKey = p.placeKey.trim();
    if (!placeKey || placeKey.length > 200) return { ok: false, error: "placeKey is not valid" };
    return { ok: true, value: { placeKey } };
  }
  const lat = Number(p.lat);
  const lon = Number(p.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return { ok: false, error: "place needs a placeKey, or lat and lon" };
  }
  if (p.label !== undefined && p.label !== null && typeof p.label !== "string") return { ok: false, error: "label must be text" };
  const label = typeof p.label === "string" ? p.label.trim().slice(0, LABEL_MAX) || null : null;
  return { ok: true, value: { lat, lon, label } };
}

export function checkItemRef(body: unknown): Check<ItemRef> {
  const b = obj(body);
  if (!b) return { ok: false, error: "JSON body required" };
  if (b.kind !== "visit" && b.kind !== "activity") return { ok: false, error: "kind must be visit or activity" };
  const start = startOf(b.start);
  if (!start) return { ok: false, error: "start is required" };
  return { ok: true, value: { kind: b.kind, start } };
}

export function checkVisitEdit(body: unknown): Check<VisitEdit> {
  const b = obj(body);
  if (!b) return { ok: false, error: "JSON body required" };
  const start = startOf(b.start);
  if (!start) return { ok: false, error: "start is required" };
  let chosen: PlaceChoice | null = null;
  if (b.place !== undefined && b.place !== null) {
    const p = place(b.place);
    if (!p.ok) return p;
    chosen = p.value;
  }
  let t: { start: string; end: string } | null = null;
  if (b.times !== undefined && b.times !== null) {
    const tb = obj(b.times);
    if (!tb) return { ok: false, error: "times must be an object" };
    const checked = times(tb.start, tb.end);
    if (!checked.ok) return checked;
    t = checked.value;
  }
  if (!chosen && !t) return { ok: false, error: "Nothing to change" };
  return { ok: true, value: { start, place: chosen, times: t } };
}

export function checkManualVisit(body: unknown): Check<ManualVisit> {
  const b = obj(body);
  if (!b) return { ok: false, error: "JSON body required" };
  const t = times(b.start, b.end);
  if (!t.ok) return t;
  const p = place(b.place);
  if (!p.ok) return p;
  return { ok: true, value: { ...t.value, place: p.value } };
}

export function checkSplit(body: unknown): Check<{ start: string; at: string }> {
  const b = obj(body);
  const start = startOf(b?.start);
  const at = timestamp(b?.at);
  if (!start || !at) return { ok: false, error: "start and at are required" };
  return { ok: true, value: { start, at } };
}

export function checkMerge(body: unknown): Check<{ start: string; nextStart: string }> {
  const b = obj(body);
  const start = startOf(b?.start);
  const nextStart = startOf(b?.nextStart);
  if (!start || !nextStart || start === nextStart) return { ok: false, error: "start and nextStart are required" };
  return { ok: true, value: { start, nextStart } };
}

export function checkHiddenDate(raw: string | undefined): string | null {
  return raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
}

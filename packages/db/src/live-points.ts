/**
 * Points sent live by phone tracking apps (OwnTracks in HTTP mode, Overland), turned
 * into one compact shape. Only what stay and journey building needs is kept: Wi-Fi
 * names, regions and the like are dropped on arrival. Low-accuracy points are kept
 * (processing filters them) so the rules can be tuned later without losing data.
 */

/** One GPS fix: time in unix seconds, accuracy and altitude in metres, speed in m/s. */
export type LivePoint = {
  t: number;
  lat: number;
  lon: number;
  acc: number | null;
  alt: number | null;
  vel: number | null;
  batt: number | null;
  motion: string | null;
  /** Which app sent it (null for points stored before this was kept). */
  app: LiveFormat | null;
};

export type LiveFormat = "owntracks" | "overland";

export type LiveParse = {
  format: LiveFormat;
  points: LivePoint[];
  /** Messages that carried no location (cards, transitions, waypoints...). */
  ignored: number;
  /** Points with impossible coordinates or times out of range. */
  rejected: number;
  /** OwnTracks payloads encrypted on the phone, which cannot be read. */
  unsupported: number;
};

/** Points older than this are refused: a phone queue should never hold more. */
export const LIVE_MAX_AGE_S = 60 * 86_400;
/** Allowance for a phone clock that runs fast. */
export const LIVE_MAX_FUTURE_S = 3_600;
const MOTION_MAX = 24;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

function nonNegative(v: unknown, places: number): number | null {
  const n = num(v);
  return n === null || n < 0 ? null : round(n, places);
}

/** A point within range: real coordinates, and a time no older than 60 days or more than 1 h ahead. */
export function validatePoint(p: LivePoint, nowSec: number): boolean {
  if (!Number.isFinite(p.t) || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return false;
  if (Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) return false;
  if (p.lat === 0 && p.lon === 0) return false;
  return p.t >= nowSec - LIVE_MAX_AGE_S && p.t <= nowSec + LIVE_MAX_FUTURE_S;
}

function point(
  t: number | null,
  lat: unknown,
  lon: unknown,
  extra: { acc: unknown; alt: unknown; vel: number | null; batt: number | null; motion: string | null; app: LiveFormat },
): LivePoint | null {
  const la = num(lat);
  const lo = num(lon);
  if (t === null || la === null || lo === null) return null;
  return {
    t: Math.floor(t),
    lat: round(la, 6),
    lon: round(lo, 6),
    acc: nonNegative(extra.acc, 1),
    alt: num(extra.alt) === null ? null : round(num(extra.alt)!, 1),
    vel: extra.vel,
    batt: extra.batt,
    motion: extra.motion,
    app: extra.app,
  };
}

function battery(v: unknown, fraction: boolean): number | null {
  const n = num(v);
  if (n === null || n < 0) return null;
  const pct = fraction ? n * 100 : n;
  return pct > 100 ? null : Math.round(pct);
}

/** One OwnTracks message, or an array of them (some servers relay a queue at once). */
export function parseOwnTracks(body: unknown, nowSec: number): LiveParse {
  const out: LiveParse = { format: "owntracks", points: [], ignored: 0, rejected: 0, unsupported: 0 };
  const messages = Array.isArray(body) ? body : body === null || body === undefined ? [] : [body];
  for (const m of messages) {
    if (!m || typeof m !== "object" || Array.isArray(m)) {
      out.ignored += 1;
      continue;
    }
    const msg = m as Record<string, unknown>;
    if (msg._type === "encrypted") {
      out.unsupported += 1;
      continue;
    }
    if (msg._type !== "location") {
      out.ignored += 1;
      continue;
    }
    const velKmh = num(msg.vel);
    const p = point(num(msg.tst), msg.lat, msg.lon, {
      acc: msg.acc,
      alt: msg.alt,
      vel: velKmh === null || velKmh < 0 ? null : round(velKmh / 3.6, 2),
      batt: battery(msg.batt, false),
      motion: Array.isArray(msg.motionactivities) && typeof msg.motionactivities[0] === "string"
        ? msg.motionactivities[0].slice(0, MOTION_MAX)
        : null,
      app: "owntracks",
    });
    if (p && validatePoint(p, nowSec)) out.points.push(p);
    else out.rejected += 1;
  }
  return out;
}

/** An Overland batch: {"locations": [GeoJSON Point features]}, coordinates as [lon, lat]. */
export function parseOverland(body: unknown, nowSec: number): LiveParse {
  const out: LiveParse = { format: "overland", points: [], ignored: 0, rejected: 0, unsupported: 0 };
  const locations = body && typeof body === "object" ? (body as { locations?: unknown }).locations : null;
  if (!Array.isArray(locations)) return out;
  for (const f of locations) {
    const feature = f && typeof f === "object" ? (f as Record<string, unknown>) : null;
    const geometry = feature?.geometry as { type?: unknown; coordinates?: unknown } | undefined;
    const props = (feature?.properties ?? {}) as Record<string, unknown>;
    if (!geometry || geometry.type !== "Point" || !Array.isArray(geometry.coordinates)) {
      out.ignored += 1;
      continue;
    }
    // Trip summaries and tracking-stats actions ride in the same array but are not
    // fixes (a visit is still a real fix, so it stays).
    if (props.type === "trip" || (typeof props.action === "string" && props.action !== "visit")) {
      out.ignored += 1;
      continue;
    }
    const ms = typeof props.timestamp === "string" ? Date.parse(props.timestamp) : NaN;
    const [lon, lat] = geometry.coordinates as unknown[];
    const p = point(Number.isFinite(ms) ? ms / 1000 : null, lat, lon, {
      acc: props.horizontal_accuracy,
      alt: props.altitude,
      vel: nonNegative(props.speed, 2),
      batt: battery(props.battery_level, true),
      motion: Array.isArray(props.motion) && typeof props.motion[0] === "string" ? props.motion[0].slice(0, MOTION_MAX) : null,
      app: "overland",
    });
    if (p && validatePoint(p, nowSec)) out.points.push(p);
    else out.rejected += 1;
  }
  return out;
}

/** Either app's body, told apart by shape: Overland always sends a "locations" array. */
export function parseLiveBody(body: unknown, nowSec: number): LiveParse {
  if (body && typeof body === "object" && !Array.isArray(body) && Array.isArray((body as { locations?: unknown }).locations)) {
    return parseOverland(body, nowSec);
  }
  return parseOwnTracks(body, nowSec);
}

/** Compact storage form: one array per point, in a fixed field order. */
type PackedPoint = [number, number, number, number | null, number | null, number | null, number | null, string | null, (0 | 1)?];

/** App codes in the packed form; older batches have no ninth field. */
const APP_CODE: Record<LiveFormat, 0 | 1> = { owntracks: 0, overland: 1 };

export function encodeBatch(points: LivePoint[]): string {
  return JSON.stringify(
    points.map((p): PackedPoint => {
      const row: PackedPoint = [p.t, p.lat, p.lon, p.acc, p.alt, p.vel, p.batt, p.motion];
      if (p.app) row.push(APP_CODE[p.app]);
      return row;
    }),
  );
}

export function decodeBatch(text: string): LivePoint[] {
  let rows: unknown;
  try {
    rows = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) return [];
  const out: LivePoint[] = [];
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 3) continue;
    const [t, lat, lon, acc, alt, vel, batt, motion, app] = r as PackedPoint;
    if (num(t) === null || num(lat) === null || num(lon) === null) continue;
    out.push({
      t,
      lat,
      lon,
      acc: num(acc),
      alt: num(alt),
      vel: num(vel),
      batt: num(batt),
      motion: typeof motion === "string" ? motion : null,
      app: app === 1 ? "overland" : app === 0 ? "owntracks" : null,
    });
  }
  return out;
}

/**
 * Batches merged into one time-ordered list. A phone resends a batch it thinks failed,
 * so points at the same second are one point: the most accurate copy is kept.
 */
export function mergeDedupe(batches: LivePoint[][]): LivePoint[] {
  const bySecond = new Map<number, LivePoint>();
  for (const batch of batches) {
    for (const p of batch) {
      const seen = bySecond.get(p.t);
      if (!seen || (p.acc ?? Infinity) < (seen.acc ?? Infinity)) bySecond.set(p.t, p);
    }
  }
  return [...bySecond.values()].sort((a, b) => a.t - b.t);
}

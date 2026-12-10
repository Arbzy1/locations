/**
 * Live phone points turned into stays and journeys, one local day at a time. Pure:
 * it runs in the browser's import worker, so the server only stores the result.
 *
 * - Times are written with the local UTC offset ("2026-11-23T08:30:00.000+00:00"),
 *   like Google's exports, so the app's day grouping (the first 10 characters) works.
 * - A day owns the records that start on it. A stay that runs over midnight belongs
 *   to the day it started; the next day reports it in `carriedFrom` so the caller can
 *   rewrite that earlier day once the stay has finished.
 * - Apps that fall silent when you stop (Overland pauses itself) leave long gaps.
 *   A gap after a still fix means you stayed put: the last position is held until
 *   just before the next fix. Apps that keep pinging (OwnTracks) don't need this,
 *   and get false stays from it, so it is applied by app.
 */
import { haversineM } from "./geo.js";
import type { LiveFormat, LivePoint } from "./live-points.js";
import { MAX_FIX_ACCURACY_M, detectStaysAndMoves } from "./raw-signals.js";
import type { PathPoint } from "./schema.js";
import { MAX_PATH_POINTS, type RawTimelineRecord } from "./timeline-parse.js";

/** Silence longer than this, after a still fix, is a stay. */
export const LIVE_GAP_S = 20 * 60;
/** Speed (m/s) under which a fix counts as still. */
const STILL_MPS = 1;
/** Pace assumed for the trip after a long silence, to leave time to get there. */
const RESUME_MPS = 20 / 3.6;
/** Points kept per journey path: the import keeps no more than this anyway. */
export const LIVE_MAX_PATH_POINTS = MAX_PATH_POINTS;
/** A finished day is processed this long after local midnight... */
export const SETTLE_AFTER_S = 3 * 3600;
/** ...once its last stay has ended, or at the latest this long after midnight. */
export const SETTLE_LATEST_S = 36 * 3600;

/** Apps that stop sending while you stand still. */
const SILENT_WHEN_STILL: ReadonlySet<LiveFormat | null> = new Set<LiveFormat | null>(["overland", null]);

// ------------------------------------------------------------------ zones ---------

const formats = new Map<string, Intl.DateTimeFormat>();

/** The zone if the runtime knows it, else UTC. */
export function safeTimeZone(timeZone: string | null | undefined): string {
  const tz = timeZone?.trim();
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

function formatFor(timeZone: string): Intl.DateTimeFormat {
  let f = formats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formats.set(timeZone, f);
  }
  return f;
}

/** Minutes ahead of UTC in a zone at an instant (60 for London in summer). */
export function zoneOffsetMinutes(sec: number, timeZone: string): number {
  const p: Record<string, number> = {};
  for (const part of formatFor(timeZone).formatToParts(new Date(sec * 1000))) {
    if (part.type !== "literal") p[part.type] = Number(part.value);
  }
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) / 1000;
  return Math.round((asUtc - Math.floor(sec)) / 60);
}

/** An instant as local time with its offset: "2026-11-23T08:30:00.000+00:00". */
export function isoInZone(sec: number, timeZone: string): string {
  const off = zoneOffsetMinutes(sec, timeZone);
  const local = new Date((Math.floor(sec) + off * 60) * 1000).toISOString().slice(0, 19);
  const sign = off < 0 ? "-" : "+";
  const abs = Math.abs(off);
  return `${local}.000${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

/** The local calendar day of an instant. */
export function localDay(sec: number, timeZone: string): string {
  return isoInZone(sec, timeZone).slice(0, 10);
}

/** The instant a local day starts (handles 23- and 25-hour days). */
export function dayStartSec(day: string, timeZone: string): number {
  const midnightUtc = Date.parse(`${day}T00:00:00Z`) / 1000;
  let t = midnightUtc - zoneOffsetMinutes(midnightUtc, timeZone) * 60;
  const again = zoneOffsetMinutes(t, timeZone);
  if (midnightUtc - again * 60 !== t) t = midnightUtc - again * 60;
  return t;
}

export function nextDay(day: string): string {
  return new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/** Where a day starts and ends, in unix seconds. */
export function dayBounds(day: string, timeZone: string): { start: number; end: number } {
  return { start: dayStartSec(day, timeZone), end: dayStartSec(nextDay(day), timeZone) };
}

// ----------------------------------------------------------------- points ---------

/** Usable fixes: accurate enough, one per second (the most accurate), in time order. */
export function usablePoints(points: LivePoint[]): LivePoint[] {
  const bySecond = new Map<number, LivePoint>();
  for (const p of points) {
    if (p.acc !== null && p.acc > MAX_FIX_ACCURACY_M) continue;
    const seen = bySecond.get(p.t);
    if (!seen || (p.acc ?? Infinity) < (seen.acc ?? Infinity)) bySecond.set(p.t, p);
  }
  return [...bySecond.values()].sort((a, b) => a.t - b.t);
}

/**
 * The path for stay detection, with a held position added across each long silence
 * from an app that goes quiet when you stop: you stayed until shortly before the
 * next fix, leaving time to travel to it.
 */
export function fillSilentGaps(points: LivePoint[]): PathPoint[] {
  const out: PathPoint[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    out.push([p.lat, p.lon, p.t]);
    const next = points[i + 1];
    if (!next || next.t - p.t <= LIVE_GAP_S) continue;
    if (!SILENT_WHEN_STILL.has(p.app) || (p.vel ?? 0) >= STILL_MPS) continue;
    const travel = Math.min(Math.max(60, haversineM(p.lat, p.lon, next.lat, next.lon) / RESUME_MPS), (next.t - p.t) / 2);
    const holdUntil = Math.round(next.t - travel);
    if (holdUntil - p.t >= 60) out.push([p.lat, p.lon, holdUntil]);
  }
  return out;
}

/** At most `max` points, evenly spread, always keeping the first and last. */
export function thinPath<T>(items: T[], max = LIVE_MAX_PATH_POINTS): T[] {
  if (items.length <= max) return items;
  const out: T[] = [];
  const step = (items.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(items[Math.round(i * step)]);
  return out;
}

// ----------------------------------------------------------------- motion ---------

/** Phone motion labels (Overland reports iOS's) to Timeline activity types. */
const MOTION_TYPES: Record<string, string> = {
  walking: "walking",
  running: "walking",
  cycling: "cycling",
  driving: "in passenger vehicle",
  automotive: "in passenger vehicle",
};

/**
 * What the phone said you were doing during a journey: the label on most of its
 * moving fixes, or null when too few fixes carry one (OwnTracks sends none) or they
 * disagree. Speed alone cannot tell a bike from a slow car.
 */
export function motionActivity(points: LivePoint[], fromSec: number, toSec: number): string | null {
  const counts = new Map<string, number>();
  let labelled = 0;
  for (const p of points) {
    if (p.t < fromSec || p.t > toSec || !p.motion) continue;
    const type = MOTION_TYPES[p.motion.toLowerCase()];
    if (!type) continue;
    counts.set(type, (counts.get(type) ?? 0) + 1);
    labelled += 1;
  }
  if (labelled < 3) return null;
  const [type, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return n >= labelled * 0.6 ? type : null;
}

// ------------------------------------------------------------------- days ---------

export type LiveDay = {
  day: string;
  /** Stays, journeys and their paths that start on this day, in local-offset time. */
  records: RawTimelineRecord[];
  /** The day's last stay is the newest one found: it, or the trip after it, may still grow. */
  open: boolean;
  /** An earlier day whose stay runs into this one (rewrite it when that stay ends). */
  carriedFrom: string | null;
};

const startSec = (r: RawTimelineRecord) => Date.parse(r.startTime ?? "") / 1000;
const endSec = (r: RawTimelineRecord) => Date.parse(r.endTime ?? "") / 1000;

/**
 * Records for one local day. Pass every point from at least a day before it to as
 * late as is known: stays need the fixes on both sides to find their true ends.
 */
export function livePointsToRecords(points: LivePoint[], opts: { day: string; timeZone: string }): LiveDay {
  const timeZone = safeTimeZone(opts.timeZone);
  const { start, end } = dayBounds(opts.day, timeZone);
  const usable = usablePoints(points);
  const path = fillSilentGaps(usable);
  const all = detectStaysAndMoves(path, (s) => isoInZone(s, timeZone));
  const mine = all.map((r, i) => ({ r, i })).filter(({ r }) => {
    const s = startSec(r);
    return s >= start && s < end;
  });
  const records = mine.map(({ r }) => {
    if (r.timelinePath) return { ...r, timelinePath: thinPath(r.timelinePath) };
    const said = r.activity ? motionActivity(usable, startSec(r), endSec(r)) : null;
    // Rail and speed checks after this still catch a train or an impossible "walk".
    return said && r.activity ? { ...r, activity: { ...r.activity, topCandidate: { type: said } } } : r;
  });
  const carried = all.find((r) => r.visit && startSec(r) < start && endSec(r) > start);
  return {
    day: opts.day,
    records,
    // Detection always ends on a stay; while that stay is this day's last record it
    // may still be going on, or you may be on the way to the next one.
    open: mine.length > 0 && mine[mine.length - 1].i === all.length - 1,
    carriedFrom: carried ? localDay(startSec(carried), timeZone) : null,
  };
}

/**
 * Days with points that are ready to write: 3 h past their end, and either their
 * last stay has ended or 36 h have passed. Oldest first.
 */
export function settledDays(points: LivePoint[], opts: { timeZone: string; nowSec: number }): string[] {
  const timeZone = safeTimeZone(opts.timeZone);
  const usable = usablePoints(points);
  const days = [...new Set(usable.map((p) => localDay(p.t, timeZone)))].sort();
  return days.filter((day) => {
    const { end } = dayBounds(day, timeZone);
    if (opts.nowSec < end + SETTLE_AFTER_S) return false;
    if (opts.nowSec >= end + SETTLE_LATEST_S) return true;
    return !livePointsToRecords(usable, { day, timeZone }).open;
  });
}

/**
 * Planning a phone sync in the browser: which local days have new points since they
 * were last written to the Timeline, and the stays and journeys for each of them.
 * Pure, so the web app, its worker and the tests share one version.
 */
import type { LivePoint } from "./live-points.js";
import {
  SETTLE_AFTER_S,
  SETTLE_LATEST_S,
  dayBounds,
  livePointsToRecords,
  localDay,
  nextDay,
  safeTimeZone,
  usablePoints,
  type LiveDay,
} from "./live-days.js";

/** The data source phone points are written under. Imports may not use this name. */
export const LIVE_SOURCE_LABEL = "Phone (live)";

/** How far before a day its points are read: enough to see a stay that began earlier. */
export const LIVE_LOOKBACK_S = 24 * 3600;

/** One stored upload, without its points. */
export type LiveBatchMeta = { id: number; received: number; tMin: number; tMax: number; n: number };
/** A day already written, with the newest upload it included. */
export type LiveCommitted = { day: string; through: number };
export type LiveSyncState = { batches: LiveBatchMeta[]; committed: LiveCommitted[] };

/** True when this name is kept for phone sync (any case, extra spaces ignored). */
export function isLiveSourceLabel(label: string): boolean {
  return label.trim().replace(/\s+/g, " ").toLowerCase() === LIVE_SOURCE_LABEL.toLowerCase();
}

/**
 * Local days that hold points from an upload newer than the day's last write (or that
 * were never written). Oldest first.
 */
export function dirtyLiveDays(state: LiveSyncState, timeZone: string): string[] {
  const zone = safeTimeZone(timeZone);
  const through = new Map(state.committed.map((c) => [c.day, c.through]));
  const out = new Set<string>();
  for (const b of state.batches) {
    const last = localDay(b.tMax, zone);
    // A batch spans at most the 60 days a point may be old, so this loop is short.
    for (let day = localDay(b.tMin, zone), i = 0; i < 70; day = nextDay(day), i++) {
      const done = through.get(day);
      if (done === undefined || b.id > done) out.add(day);
      if (day >= last) break;
    }
  }
  return [...out].sort();
}

/** The newest upload in the state: what a write made now includes. */
export function liveThrough(state: LiveSyncState): number {
  return state.batches.reduce((max, b) => Math.max(max, b.id), 0);
}

export type LiveDayResult = LiveDay & {
  /** Ready to write: 3 h past its end, and its last stay has ended or 36 h have passed. */
  settled: boolean;
};

/**
 * Stays and journeys for each day, from points that start at least LIVE_LOOKBACK_S
 * before the earliest day and run to the newest known. Each day sees every point from
 * a day before it onwards, so a stay that runs on for days still gets its real end.
 */
export function liveDayResults(
  points: LivePoint[],
  opts: { days: string[]; timeZone: string; nowSec: number },
): LiveDayResult[] {
  const timeZone = safeTimeZone(opts.timeZone);
  const usable = usablePoints(points);
  return [...new Set(opts.days)].sort().map((day) => {
    const { start, end } = dayBounds(day, timeZone);
    const from = start - LIVE_LOOKBACK_S;
    const result = livePointsToRecords(
      usable.filter((p) => p.t >= from),
      { day, timeZone },
    );
    const settled = opts.nowSec >= end + SETTLE_AFTER_S && (opts.nowSec >= end + SETTLE_LATEST_S || !result.open);
    return { ...result, settled };
  });
}

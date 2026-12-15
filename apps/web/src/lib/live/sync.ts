/**
 * Phone sync, browser side: read the points waiting in your phone buffer, work out
 * each finished day's stays and journeys in the import worker, and write those days
 * to your Timeline one request each. The Worker and Neon only check and store, so a
 * sync stays inside the free plans.
 */
import {
  LIVE_LOOKBACK_S,
  dayBounds,
  decodeBatch,
  dirtyLiveDays,
  liveThrough,
  mergeDedupe,
  safeTimeZone,
  type LivePoint,
  type LiveSyncState,
} from '@locations/db/pure';
import type { LiveDayRows, WorkerResponse } from '../import/import-types';
import { browserTimeZone } from '../../utils/format';

/** Days written per run: a long backlog catches up over a few runs (the server allows 60 an hour). */
export const LIVE_DAYS_PER_RUN = 20;
/** Event fired on window after a sync wrote at least one day. */
export const LIVE_SYNCED_EVENT = 'locations:live-synced';

export type LiveSyncResult = {
  /** False when phone sync is off for this site or this account has never used it. */
  active: boolean;
  written: number;
  /** Days left as they are because an import already covers them. */
  skipped: number;
  /** Days with new points that are not finished yet, or wait for the next run. */
  waiting: number;
};

type Api = <T>(path: string, init?: RequestInit, attempts?: number) => Promise<T>;
type RunWorker = (req: { type: 'live-days'; points: LivePoint[]; days: string[]; timezone: string; nowSec: number }) => Promise<WorkerResponse>;

async function deps(): Promise<{ api: Api; runInWorker: RunWorker }> {
  const m = await import('../import/browser-import');
  return { api: m.api, runInWorker: m.runInWorker as RunWorker };
}

async function readPoints(api: Api, from: number, to: number): Promise<LivePoint[][]> {
  const out: LivePoint[][] = [];
  let after = 0;
  for (let page = 0; page < 500; page++) {
    const res = await api<{ batches: string[]; next: number | null }>(
      `/api/live/points?from=${from}&to=${to}&after=${after}`,
    );
    for (const text of res.batches) out.push(decodeBatch(text));
    if (res.next === null) break;
    after = res.next;
  }
  return out;
}

/**
 * One sync. Days are rewritten only when newer uploads touch them; a stay that runs
 * into a later day rewrites the day it started on, so its end is right.
 */
export async function syncLiveDays(opts: {
  timezone: string | null;
  nowSec?: number;
  maxDays?: number;
}): Promise<LiveSyncResult> {
  const { api, runInWorker } = await deps();
  const res = await api<{ enabled: boolean; state: LiveSyncState | null }>('/api/live/sync-state');
  const state = res.state;
  const empty = { written: 0, skipped: 0, waiting: 0 };
  if (!res.enabled || !state) return { active: false, ...empty };
  if (!state.batches.length) return { active: state.committed.length > 0, ...empty };

  const zone = safeTimeZone(opts.timezone ?? browserTimeZone());
  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const through = liveThrough(state);
  const newest = Math.max(...state.batches.map((b) => b.tMax));
  let queue = dirtyLiveDays(state, zone);
  if (!queue.length) return { active: true, ...empty };

  let from = dayBounds(queue[0], zone).start - LIVE_LOOKBACK_S;
  let batches = await readPoints(api, from, newest);
  const done = new Map<string, LiveDayRows>();
  for (let round = 0; queue.length && round < 10; round++) {
    const out = (await runInWorker({
      type: 'live-days',
      points: mergeDedupe(batches),
      days: queue,
      timezone: zone,
      nowSec,
    })) as Extract<WorkerResponse, { type: 'live-days' }>;
    for (const day of out.days) done.set(day.day, day);
    // A stay that began on an earlier day: rewrite that day too, reading back far enough.
    queue = [...new Set(out.days.map((d) => d.carriedFrom).filter((d): d is string => !!d && !done.has(d)))].sort();
    if (queue.length) {
      const earlier = dayBounds(queue[0], zone).start - LIVE_LOOKBACK_S;
      if (earlier < from) {
        batches = [...(await readPoints(api, earlier, from)), ...batches];
        from = earlier;
      }
    }
  }

  const ready = [...done.values()].filter((d) => d.settled).sort((a, b) => a.day.localeCompare(b.day));
  const limit = opts.maxDays ?? LIVE_DAYS_PER_RUN;
  const result = { active: true, written: 0, skipped: 0, waiting: done.size - Math.min(ready.length, limit) };
  for (const day of ready.slice(0, limit)) {
    const r = await api<{ status: 'written' | 'skipped' }>(
      '/api/live/commit',
      { method: 'POST', body: JSON.stringify({ day: day.day, through, visits: day.visits, activities: day.activities }) },
      2,
    );
    if (r.status === 'written') result.written += 1;
    else result.skipped += 1;
  }
  return result;
}

/** What a sync did, in one sentence. */
export function syncText(r: LiveSyncResult): string {
  if (!r.active) return 'Nothing has arrived from your phone yet.';
  const parts: string[] = [];
  if (r.written) parts.push(`Added ${r.written} ${r.written === 1 ? 'day' : 'days'} to your Timeline.`);
  if (r.skipped) parts.push(`Left ${r.skipped} ${r.skipped === 1 ? 'day' : 'days'} as imported.`);
  if (r.waiting) parts.push(`${r.waiting} ${r.waiting === 1 ? 'day is' : 'days are'} not finished yet.`);
  return parts.join(' ') || 'Your Timeline already has every finished day from your phone.';
}

let running: Promise<LiveSyncResult> | null = null;

/** Run a sync unless one is already running in this tab; tells the app when days were written. */
export function runLiveSync(opts: { timezone: string | null; maxDays?: number }): Promise<LiveSyncResult> {
  running ??= syncLiveDays(opts)
    .then((result) => {
      if (result.written > 0 && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(LIVE_SYNCED_EVENT, { detail: result }));
      }
      return result;
    })
    .finally(() => {
      running = null;
    });
  return running;
}

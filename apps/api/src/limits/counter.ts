/**
 * Durable Object that holds rate limit counters, so a limit holds across every Worker
 * instance and location. A plain class with a fetch() handler, like LiveBuffer, so tests
 * can load it in Node. Keys arrive already hashed: no IP address or user id is stored.
 */
import type { SqlExec, SqlValue } from "../live/store";
import type { RateLimitResult } from "../rate-limit";

type SqlCursor = { toArray(): Record<string, SqlValue>[] };
type StateLike = {
  storage: {
    sql: { exec(query: string, ...bindings: SqlValue[]): SqlCursor };
    getAlarm(): Promise<number | null>;
    setAlarm(at: number): Promise<void>;
  };
};

const SWEEP_MS = 60 * 60_000;

export class CounterStore {
  constructor(private readonly sql: SqlExec) {
    this.sql("CREATE TABLE IF NOT EXISTS counters (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL) WITHOUT ROWID");
  }

  /** Counts one request. Blocked requests are not written, so a flood costs no storage. */
  hit(key: string, limit: number, windowMs: number, now: number): RateLimitResult {
    const row = this.sql("SELECT count, reset_at FROM counters WHERE key = ?", key)[0];
    if (!row || Number(row.reset_at) <= now) {
      this.sql("INSERT OR REPLACE INTO counters (key, count, reset_at) VALUES (?, 1, ?)", key, now + windowMs);
      return { ok: true };
    }
    if (Number(row.count) >= limit) {
      return { ok: false, retryAfterSec: Math.max(1, Math.ceil((Number(row.reset_at) - now) / 1000)) };
    }
    this.sql("UPDATE counters SET count = count + 1 WHERE key = ?", key);
    return { ok: true };
  }

  /** Deletes finished windows. Returns true while any counter is left. */
  sweep(now: number): boolean {
    this.sql("DELETE FROM counters WHERE reset_at <= ?", now);
    return this.sql("SELECT 1 AS found FROM counters LIMIT 1").length > 0;
  }
}

export class RateCounter {
  private readonly store: CounterStore;

  constructor(private readonly state: StateLike) {
    const sql = state.storage.sql;
    this.store = new CounterStore((query, ...params) => sql.exec(query, ...params).toArray());
  }

  async fetch(request: Request): Promise<Response> {
    const response = await handleCounter(this.store, request);
    if ((await this.state.storage.getAlarm()) === null) await this.state.storage.setAlarm(Date.now() + SWEEP_MS);
    return response;
  }

  async alarm(): Promise<void> {
    if (this.store.sweep(Date.now())) await this.state.storage.setAlarm(Date.now() + SWEEP_MS);
  }
}

export async function handleCounter(store: CounterStore, request: Request): Promise<Response> {
  const body = (await request.json()) as { key: string; limit: number; windowMs: number };
  return Response.json(store.hit(body.key, body.limit, body.windowMs, Date.now()));
}

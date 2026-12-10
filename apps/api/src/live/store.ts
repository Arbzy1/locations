/**
 * One user's phone-sync buffer, kept in that user's Durable Object (SQLite). Phones
 * write here and never to Postgres, so uploads cost no Neon time. Each upload is one
 * row (a compact batch) plus one daily counter row, to stay inside the free plan's
 * Durable Object row-write allowance. Logic lives here, behind a tiny SQL interface,
 * so it is tested in Node against node:sqlite.
 */
import {
  decodeBatch,
  encodeBatch,
  mergeDedupe,
  parseLiveBody,
  type LiveFormat,
  type LivePoint,
  type LiveSyncState,
} from "@locations/db/pure";
import { hashSecret, safeEqual } from "./token";

export type SqlValue = string | number | null;
export type SqlRow = Record<string, SqlValue>;
/** Runs one statement and returns its rows (Durable Object `sql.exec(...).toArray()`). */
export type SqlExec = (query: string, ...params: SqlValue[]) => SqlRow[];

/**
 * Uploads accepted per UTC day; more are acknowledged but dropped, so phones stop
 * resending. OwnTracks posts one point per request, so a phone that was offline for a
 * day sends a day's backlog on top of today's: 5,000 leaves room for that (the
 * live-sim rehearsal dropped points at 2,000 with a 60-second Move interval).
 */
export const DAILY_REQUEST_CAP = 5_000;
export const DAILY_POINT_CAP = 20_000;
/** Points kept while waiting to be processed: older or beyond this, the oldest go. */
export const PENDING_MAX_AGE_S = 60 * 86_400;
export const PENDING_MAX_POINTS = 300_000;
/** Largest upload body (Overland at 1,000 points is about 600 KB). */
export const MAX_BODY_BYTES = 1_500_000;
/** Points per read page (about 250 KB packed), and uploads per page at most. */
export const POINTS_PAGE = 5_000;
export const POINTS_PAGE_BATCHES = 200;

export type IngestResult =
  | { ok: false; status: 401 }
  | { ok: true; format: LiveFormat; stored: number; dropped: number; rejected: number; unsupported: number };

export type LiveStatus = {
  token: { createdAt: number; device: string | null } | null;
  lastReceivedAt: number | null;
  today: { day: string; requests: number; points: number; dropped: number; rejected: number; unsupported: number };
  pending: { points: number; batches: number; oldest: number | null; newest: number | null };
  caps: { requests: number; points: number };
};

const utcDay = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 10);
const n = (v: SqlValue | undefined): number => (typeof v === "number" ? v : Number(v ?? 0) || 0);

export class LiveStore {
  constructor(private readonly sql: SqlExec) {
    sql(`create table if not exists meta (key text primary key, value text)`);
    sql(`create table if not exists batches (
      id integer primary key autoincrement,
      received integer not null,
      t_min integer not null,
      t_max integer not null,
      n integer not null,
      points text not null
    )`);
    sql(`create table if not exists daily (
      day text primary key,
      requests integer not null default 0,
      points integer not null default 0,
      dropped integer not null default 0,
      rejected integer not null default 0,
      unsupported integer not null default 0,
      last_at integer
    )`);
    sql(`create table if not exists committed (day text primary key, through integer not null, at integer not null)`);
  }

  private meta(key: string): string | null {
    const row = this.sql(`select value from meta where key = ?`, key)[0];
    return typeof row?.value === "string" ? row.value : null;
  }

  private setMeta(key: string, value: string | null) {
    if (value === null) this.sql(`delete from meta where key = ?`, key);
    else this.sql(`insert into meta (key, value) values (?, ?) on conflict(key) do update set value = excluded.value`, key, value);
  }

  /** Store a new token's hash, replacing any old one (rotation takes effect at once). */
  setToken(secretHash: string, nowSec: number) {
    this.setMeta("token_hash", secretHash);
    this.setMeta("token_created", String(nowSec));
    this.setMeta("device", null);
  }

  revokeToken() {
    this.setMeta("token_hash", null);
    this.setMeta("token_created", null);
    this.setMeta("device", null);
  }

  /** Everything gone: token, points and counters (account deletion, "revoke and wipe"). */
  wipe() {
    this.sql(`delete from batches`);
    this.sql(`delete from daily`);
    this.sql(`delete from committed`);
    this.sql(`delete from meta`);
  }

  private async tokenMatches(secret: string): Promise<boolean> {
    const stored = this.meta("token_hash");
    if (!stored) return false;
    return safeEqual(await hashSecret(secret), stored);
  }

  /**
   * One upload from a phone. The secret is checked first; then the body is parsed
   * and stored as a single row. Over the daily caps the upload is acknowledged but
   * its points are dropped and counted, because a refusal makes phones retry forever.
   */
  async ingest(input: { secret: string; device: string | null; body: string; nowSec: number }): Promise<IngestResult> {
    if (!(await this.tokenMatches(input.secret))) return { ok: false, status: 401 };
    let json: unknown = null;
    let unreadable = false;
    if (input.body.trim()) {
      try {
        json = JSON.parse(input.body);
      } catch {
        // Acknowledged and counted: refusing it would make the phone resend it forever.
        unreadable = true;
      }
    }
    const parsed = parseLiveBody(json, input.nowSec);
    if (unreadable) parsed.rejected += 1;
    const day = utcDay(input.nowSec);
    const today = this.sql(`select requests, points from daily where day = ?`, day)[0];
    if (!today) this.prune(input.nowSec);
    const overCap =
      n(today?.requests) >= DAILY_REQUEST_CAP || n(today?.points) + parsed.points.length > DAILY_POINT_CAP;
    const stored = overCap ? 0 : parsed.points.length;
    const dropped = overCap ? parsed.points.length : 0;
    if (stored > 0) {
      const ts = parsed.points.map((p) => p.t);
      this.sql(
        `insert into batches (received, t_min, t_max, n, points) values (?, ?, ?, ?, ?)`,
        input.nowSec,
        Math.min(...ts),
        Math.max(...ts),
        stored,
        encodeBatch(parsed.points),
      );
    }
    this.sql(
      `insert into daily (day, requests, points, dropped, rejected, unsupported, last_at)
       values (?, 1, ?, ?, ?, ?, ?)
       on conflict(day) do update set
         requests = requests + 1,
         points = points + excluded.points,
         dropped = dropped + excluded.dropped,
         rejected = rejected + excluded.rejected,
         unsupported = unsupported + excluded.unsupported,
         last_at = excluded.last_at`,
      day,
      stored,
      dropped,
      parsed.rejected,
      parsed.unsupported,
      input.nowSec,
    );
    if (input.device && input.device !== this.meta("device")) this.setMeta("device", input.device);
    return { ok: true, format: parsed.format, stored, dropped, rejected: parsed.rejected, unsupported: parsed.unsupported };
  }

  /** Points between two times (inclusive), merged and without resent duplicates. */
  points(fromSec: number, toSec: number): LivePoint[] {
    const rows = this.sql(
      `select points from batches where t_max >= ? and t_min <= ? order by t_min`,
      fromSec,
      toSec,
    );
    const merged = mergeDedupe(rows.map((r) => decodeBatch(String(r.points ?? "[]"))));
    return merged.filter((p) => p.t >= fromSec && p.t <= toSec);
  }

  /** What the browser needs to plan a sync: every upload without its points, and the days written. */
  syncState(): LiveSyncState {
    const batches = this.sql(`select id, received, t_min, t_max, n from batches order by id`).map((r) => ({
      id: n(r.id),
      received: n(r.received),
      tMin: n(r.t_min),
      tMax: n(r.t_max),
      n: n(r.n),
    }));
    const committed = this.sql(`select day, through from committed order by day`).map((r) => ({
      day: String(r.day),
      through: n(r.through),
    }));
    return { batches, committed };
  }

  /**
   * Uploads touching a time range, in id order, a page at a time: whole uploads up to
   * about POINTS_PAGE points, still packed, so each request stays small for both sides.
   */
  pointsPage(fromSec: number, toSec: number, afterId: number): { batches: string[]; next: number | null } {
    const rows = this.sql(
      `select id, n, points from batches where t_max >= ? and t_min <= ? and id > ? order by id limit ?`,
      fromSec,
      toSec,
      afterId,
      POINTS_PAGE_BATCHES,
    );
    const out: string[] = [];
    let total = 0;
    let last = afterId;
    for (const r of rows) {
      if (out.length > 0 && total + n(r.n) > POINTS_PAGE) return { batches: out, next: last };
      out.push(String(r.points ?? "[]"));
      total += n(r.n);
      last = n(r.id);
    }
    return { batches: out, next: rows.length === POINTS_PAGE_BATCHES ? last : null };
  }

  /** Days written to the Timeline, each with the newest upload it included. */
  markCommitted(days: string[], through: number, nowSec: number) {
    for (const day of days) {
      this.sql(
        `insert into committed (day, through, at) values (?, ?, ?)
         on conflict(day) do update set through = max(through, excluded.through), at = excluded.at`,
        day,
        through,
        nowSec,
      );
    }
  }

  /** Drop what is too old, then the oldest uploads beyond the point cap. Runs once a day. */
  prune(nowSec: number) {
    this.sql(`delete from batches where t_max < ?`, nowSec - PENDING_MAX_AGE_S);
    this.sql(`delete from daily where day < ?`, utcDay(nowSec - 30 * 86_400));
    this.sql(`delete from committed where day < ?`, utcDay(nowSec - PENDING_MAX_AGE_S - 7 * 86_400));
    let total = n(this.sql(`select coalesce(sum(n), 0) as total from batches`)[0]?.total);
    while (total > PENDING_MAX_POINTS) {
      const oldest = this.sql(`select id, n from batches order by t_min limit 1`)[0];
      if (!oldest) break;
      this.sql(`delete from batches where id = ?`, n(oldest.id));
      total -= n(oldest.n);
    }
  }

  status(nowSec: number): LiveStatus {
    const created = this.meta("token_created");
    const day = utcDay(nowSec);
    const today = this.sql(`select * from daily where day = ?`, day)[0];
    const last = this.sql(`select max(last_at) as last from daily`)[0];
    const pending = this.sql(
      `select coalesce(sum(n), 0) as points, count(*) as batches, min(t_min) as oldest, max(t_max) as newest from batches`,
    )[0];
    return {
      token: this.meta("token_hash") && created ? { createdAt: Number(created), device: this.meta("device") } : null,
      lastReceivedAt: last?.last == null ? null : n(last.last),
      today: {
        day,
        requests: n(today?.requests),
        points: n(today?.points),
        dropped: n(today?.dropped),
        rejected: n(today?.rejected),
        unsupported: n(today?.unsupported),
      },
      pending: {
        points: n(pending?.points),
        batches: n(pending?.batches),
        oldest: pending?.oldest == null ? null : n(pending.oldest),
        newest: pending?.newest == null ? null : n(pending.newest),
      },
      caps: { requests: DAILY_REQUEST_CAP, points: DAILY_POINT_CAP },
    };
  }
}

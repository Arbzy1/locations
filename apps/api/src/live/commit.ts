/**
 * Writing one finished day of phone points to the Timeline. The browser turns the
 * buffered points into stays and journeys (the same code as GPS-file imports); this
 * only checks them and swaps the day's phone rows in one transaction, so a request
 * stays a few milliseconds of Worker CPU and one short Neon transaction.
 */
import {
  activities,
  and,
  ensureDataSource,
  eq,
  gt,
  importJobs,
  markAggregatesStale,
  ne,
  sql,
  visits,
  type TenantId,
} from "@locations/db";
import type { createDb } from "@locations/db";
import { LIVE_SOURCE_LABEL } from "@locations/db/pure";
import {
  IMPORT_IDLE_MS,
  checkActivity,
  checkVisit,
  insertTimelineRows,
  type ActivityInput,
  type VisitInput,
} from "../import-session";
import { replayTimelineEdits } from "../timeline-edits";

type Db = ReturnType<typeof createDb>;
type Check<T> = { ok: true; value: T } | { ok: false; error: string };

/** Rows one day may hold (a busy day is about 60). */
export const LIVE_COMMIT_MAX_ROWS = 400;
/** Largest commit body: a day's journeys with paths of up to 300 points each. */
export const LIVE_COMMIT_MAX_BYTES = 512 * 1024;
/** Commits per user per hour; a first sync after a long gap catches up over a few runs. */
export const LIVE_COMMITS_PER_HOUR = 60;

export type LiveCommitInput = {
  day: string;
  /** The newest upload these rows include (from the buffer's sync state). */
  through: number;
  visits: VisitInput[];
  activities: ActivityInput[];
  skipped: number;
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Validate a commit body. Bad rows are left out and counted; rows from another day are refused. */
export function checkLiveCommit(body: unknown): Check<LiveCommitInput> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return { ok: false, error: "JSON body required" };
  const b = body as Record<string, unknown>;
  if (typeof b.day !== "string" || !ISO_DAY.test(b.day) || !Number.isFinite(Date.parse(b.day))) {
    return { ok: false, error: "day must be YYYY-MM-DD" };
  }
  if (!Number.isSafeInteger(b.through) || (b.through as number) < 0) return { ok: false, error: "through must be a whole number" };
  const v = b.visits ?? [];
  const a = b.activities ?? [];
  if (!Array.isArray(v) || !Array.isArray(a)) return { ok: false, error: "visits and activities must be arrays" };
  if (v.length + a.length > LIVE_COMMIT_MAX_ROWS) return { ok: false, error: `At most ${LIVE_COMMIT_MAX_ROWS} rows per day` };
  const out: LiveCommitInput = { day: b.day, through: b.through as number, visits: [], activities: [], skipped: 0 };
  for (const row of v) {
    const c = checkVisit(row);
    if (!c.ok) out.skipped += 1;
    else if (c.value.date !== out.day) return { ok: false, error: "every row must be on the day being written" };
    else out.visits.push(c.value);
  }
  for (const row of a) {
    const c = checkActivity(row);
    if (!c.ok) out.skipped += 1;
    else if (c.value.date !== out.day) return { ok: false, error: "every row must be on the day being written" };
    else out.activities.push(c.value);
  }
  return { ok: true, value: out };
}

export type LiveCommitResult =
  | { status: "written"; visits: number; activities: number }
  /** The day already has stays or journeys from an import: those are kept as they are. */
  | { status: "skipped" }
  /** An import is running; try again after it finishes. */
  | { status: "busy" };

/**
 * Replace the phone's rows for one day. Runs inside the caller's tenant transaction;
 * a per-account lock makes two tabs syncing at once write one after the other.
 */
export async function commitLiveDay(db: Db, tenant: TenantId, input: LiveCommitInput): Promise<LiveCommitResult> {
  await db.execute(sql`select pg_advisory_xact_lock(hashtext(${`live-commit:${tenant}`}))`);
  const [running] = await db
    .select({ id: importJobs.id })
    .from(importJobs)
    .where(
      and(
        eq(importJobs.tenant, tenant),
        sql`${importJobs.status} in ('pending', 'processing')`,
        gt(importJobs.updatedAt, new Date(Date.now() - IMPORT_IDLE_MS)),
      ),
    )
    .limit(1);
  if (running) return { status: "busy" };

  const source = await ensureDataSource(db, { tenant, label: LIVE_SOURCE_LABEL });
  const [otherVisit] = await db
    .select({ id: visits.id })
    .from(visits)
    .where(and(eq(visits.tenant, tenant), eq(visits.date, input.day), ne(visits.sourceId, source.id)))
    .limit(1);
  const [otherJourney] = otherVisit
    ? [otherVisit]
    : await db
        .select({ id: activities.id })
        .from(activities)
        .where(and(eq(activities.tenant, tenant), eq(activities.date, input.day), ne(activities.sourceId, source.id)))
        .limit(1);
  if (otherVisit || otherJourney) return { status: "skipped" };

  await db
    .delete(visits)
    .where(and(eq(visits.tenant, tenant), eq(visits.sourceId, source.id), eq(visits.date, input.day)));
  await db
    .delete(activities)
    .where(and(eq(activities.tenant, tenant), eq(activities.sourceId, source.id), eq(activities.date, input.day)));
  await insertTimelineRows(db, tenant, source.id, null, input);
  // Put back the user's moves, new times and hides on the rows just rewritten.
  await replayTimelineEdits(db, tenant);
  await markAggregatesStale(db, tenant);
  return { status: "written", visits: input.visits.length, activities: input.activities.length };
}

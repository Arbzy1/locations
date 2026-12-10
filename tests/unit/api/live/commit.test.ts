import { describe, expect, it } from "vitest";
import { getTableName } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { commitLiveDay, type LiveCommitInput } from "@locations/api/live/commit";
import { startImportJob } from "@locations/api/import-session";

/** Chainable stand-in for Drizzle: awaiting a select yields the next queued rows. */
function fakeDb(selects: unknown[][] = []) {
  const calls: { op: string; table: string }[] = [];
  const executed: string[] = [];
  const queue = [...selects];
  const chain = (op: string): unknown =>
    new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === "then") {
            const value = op === "select" && queue.length ? queue.shift() : [];
            return (resolve: (v: unknown) => void) => resolve(value);
          }
          return () => chain(op);
        },
      },
    );
  const start = (op: string) => (table?: PgTable) => {
    calls.push({ op, table: table ? getTableName(table) : "" });
    return chain(op);
  };
  const db = {
    select: start("select"),
    selectDistinct: start("select"),
    insert: start("insert"),
    update: start("update"),
    delete: start("delete"),
    execute: async (q: { queryChunks?: unknown[] }) => {
      executed.push(JSON.stringify(q.queryChunks ?? q).slice(0, 200));
      return { rows: [], rowCount: 0 };
    },
  };
  return { db: db as never, calls, executed, deleted: () => calls.filter((c) => c.op === "delete").map((c) => c.table) };
}

const tenant = "user-a" as never;
const input: LiveCommitInput = { day: "2026-12-01", through: 4, visits: [], activities: [], skipped: 0 };

describe("commitLiveDay", () => {
  it("waits for a running import without touching rows", async () => {
    const f = fakeDb([[{ id: "job-1" }]]);
    expect(await commitLiveDay(f.db, tenant, input)).toEqual({ status: "busy" });
    expect(f.executed[0]).toContain("pg_advisory_xact_lock");
    expect(f.deleted()).toEqual([]);
  });

  it("leaves a day that an import already covers", async () => {
    // No import running, the phone source exists, a stay from another source.
    const f = fakeDb([[], [{ id: "src-live", label: "Phone (live)" }], [{ id: 9 }]]);
    expect(await commitLiveDay(f.db, tenant, input)).toEqual({ status: "skipped" });
    expect(f.deleted()).toEqual([]);
  });

  it("swaps the phone's rows for the day, then replays edits and flags statistics", async () => {
    const f = fakeDb([[], [{ id: "src-live", label: "Phone (live)" }], [], []]);
    const res = await commitLiveDay(f.db, tenant, input);
    expect(res).toEqual({ status: "written", visits: 0, activities: 0 });
    expect(f.deleted()).toEqual(["visits", "activities"]);
    // Running import, phone source, two other-source checks, then the saved edits.
    expect(f.calls.filter((c) => c.op === "select").length).toBeGreaterThanOrEqual(5);
  });
});

describe("startImportJob and the phone source", () => {
  const opts = { userId: "user-a", label: "", merge: true, chosenFile: null, parsedCount: 1, maxSources: 5 };

  it("refuses the phone source by id and by name", async () => {
    const byId = fakeDb([[], [{ id: "src-live", label: "Phone (live)" }]]);
    expect(await startImportJob(byId.db, tenant, { ...opts, sourceId: "src-live" })).toEqual({ status: 422 });
    const byName = fakeDb([[]]);
    expect(await startImportJob(byName.db, tenant, { ...opts, label: "phone (live)" })).toEqual({ status: 422 });
  });
});

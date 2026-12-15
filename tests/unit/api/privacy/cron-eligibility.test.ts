import { describe, expect, it, vi } from "vitest";
import { testEnv } from "@tests/helpers/env";

/**
 * Issue #106: with 1,000 fake users where only a handful are eligible, the
 * cron job must open tenant transactions only for the eligible ones. The
 * eligibility SELECT does the narrowing in SQL; this mock stands in for the
 * database returning just the eligible rows, and applyRetention stands in
 * for the per-tenant transaction body.
 */
const state = vi.hoisted(() => ({
  eligible: [] as Array<{ id: string; role: string; retentionYears: number }>,
  tenantTransactions: [] as string[],
  failTenants: new Set<string>(),
  inFlight: 0,
  maxInFlight: 0,
}));

vi.mock("@locations/api/services", () => ({
  getDb: () => ({
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: async () => state.eligible,
        }),
      }),
    }),
  }),
  applyRetention: async (_tx: unknown, tenant: string) => {
    state.tenantTransactions.push(tenant);
    state.inFlight += 1;
    state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
    await new Promise((r) => setTimeout(r, 5));
    state.inFlight -= 1;
    if (state.failTenants.has(tenant)) throw new Error("tenant boom");
    return { visitCount: 1, activityCount: 0 };
  },
  mapLimit: async (
    items: unknown[],
    limit: number,
    fn: (item: never, index: number) => Promise<unknown>,
  ) => {
    const out: unknown[] = new Array(items.length);
    let next = 0;
    const worker = async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i] as never, i);
      }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return out;
  },
}));

import { runRetention } from "@locations/api/retention";

describe("cron eligibility (issue #106)", () => {
  it("opens tenant transactions only for eligible users out of 1,000", async () => {
    const fakeUsers = Array.from({ length: 1000 }, (_, i) => ({
      id: `user-${i}`,
      role: "user",
      retentionYears: i % 100 === 0 ? 2 : null,
    }));
    // What the SQL eligibility query returns: retention set, not demo.
    state.eligible = fakeUsers.filter(
      (u): u is { id: string; role: string; retentionYears: number } => u.retentionYears !== null,
    );
    state.tenantTransactions = [];
    state.failTenants = new Set(["user-300"]);
    state.maxInFlight = 0;

    const summary = await runRetention(testEnv(), new Date("2026-12-15T08:00:00Z"));

    expect(state.eligible).toHaveLength(10);
    expect(state.tenantTransactions).toHaveLength(10);
    expect(new Set(state.tenantTransactions).size).toBe(10);
    // One failing tenant does not stop the others, and is counted.
    expect(summary).toEqual({ trimmed: 9, failures: 1 });
    // Bounded concurrency, not one at a time and not unbounded.
    expect(state.maxInFlight).toBeGreaterThan(1);
    expect(state.maxInFlight).toBeLessThanOrEqual(4);
  });
});

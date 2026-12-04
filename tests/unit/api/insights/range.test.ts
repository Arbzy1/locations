import { describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/pg-proxy";
import { getRangeInsights, periodSummary, sameRangeLastYear } from "@locations/api/catalog";

describe("sameRangeLastYear", () => {
  it("shifts both ends back a year", () => {
    expect(sameRangeLastYear("2025-03-01", "2025-03-31")).toEqual({ from: "2024-03-01", to: "2024-03-31" });
  });

  it("maps 29 February to 28 February", () => {
    expect(sameRangeLastYear("2024-02-01", "2024-02-29")).toEqual({ from: "2023-02-01", to: "2023-02-28" });
  });
});

describe("getRangeInsights validation", () => {
  it("rejects bad or overlong ranges before touching the database", async () => {
    const db = {} as never;
    expect(await getRangeInsights(db, "t1", { from: "2024-02-01", to: "2024-01-01" })).toHaveProperty("error");
    // "All time" is allowed (every query is an aggregate); only absurd spans are refused.
    expect(await getRangeInsights(db, "t1", { from: "1900-01-01", to: "2024-01-01" })).toHaveProperty("error");
  });
});

describe("periodSummary place count", () => {
  it("joins place_merges instead of a subquery whose place_key would bind to place_merges", async () => {
    const sent: string[] = [];
    const db = drizzle(async (query) => {
      sent.push(query);
      return { rows: [] };
    });
    await periodSummary(db as never, "t1", "2026-01-01", "2026-12-31");
    const placesQuery = sent.find((q) => q.includes("count(distinct"));
    expect(placesQuery).toBeDefined();
    expect(placesQuery).toMatch(/left join "place_merges" on/i);
    expect(placesQuery).toContain('coalesce("place_merges"."into_key", "visits"."place_key")');
    expect(placesQuery).not.toMatch(/\(select/i);
  });
});

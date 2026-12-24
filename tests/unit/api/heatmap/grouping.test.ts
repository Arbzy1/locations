import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { visits } from "@locations/db";
import { getHeatmap } from "@locations/api/services";

// Postgres groups stays per cell in one GROUPING SETS query; getHeatmap merges the rows.
// The fake returns what that query would: rows per (cell, cluster, type) with perCell 0,
// plus one per-cell rollup row (perCell 1) carrying the distinct-day count.
type Part = { lat: string; lon: string; cluster: string; semanticType: string; n: number; minutes: number };
type Days = { lat: string; lon: string; days: number; dates?: string[] };

function fakeDb(parts: Part[], dayCounts: Days[]) {
  const rows = [
    ...parts.map((p) => ({ ...p, perCell: 0, days: 0 })),
    ...dayCounts.map((d) => ({ ...d, cluster: "", semanticType: "", perCell: 1, n: 0, minutes: 0 })),
  ];
  const chain = (rows: unknown[]) => {
    const q: Record<string, unknown> = {};
    for (const m of ["where", "groupBy", "orderBy", "innerJoin", "leftJoin"]) q[m] = () => q;
    q.limit = async () => rows;
    q.then = (resolve: (v: unknown) => void, reject: (e: unknown) => void) =>
      Promise.resolve(rows).then(resolve, reject);
    return q;
  };
  return {
    select: () => ({
      from: (table: unknown) =>
        chain(table === visits ? rows : []),
    }),
    insert: () => ({
      values: () => ({ onConflictDoNothing: async () => {}, onConflictDoUpdate: async () => {} }),
    }),
  } as never;
}

describe("getHeatmap", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("merges grouped rows into one point per cell", async () => {
    const parts: Part[] = [
      { lat: "51.5", lon: "-0.1", cluster: "Home", semanticType: "Home", n: 5, minutes: 600.4 },
      { lat: "51.5", lon: "-0.1", cluster: "Home", semanticType: "Unknown", n: 2, minutes: 30 },
      { lat: "51.5", lon: "-0.1", cluster: "", semanticType: "", n: 1, minutes: 10 },
      { lat: "52.1", lon: "-1.2", cluster: "Gym", semanticType: "Unknown", n: 3, minutes: 90 },
    ];
    const days: Days[] = [
      { lat: "51.5", lon: "-0.1", days: 6 },
      { lat: "52.1", lon: "-1.2", days: 3 },
    ];
    const points = await getHeatmap(fakeDb(parts, days), "t1" as never, {});
    expect(points).toHaveLength(2);
    const [home, gym] = points;
    expect(home).toMatchObject({
      lat: 51.5,
      lon: -0.1,
      count: 8,
      totalDurationMinutes: 640,
      uniqueDays: 6,
      label: "Home",
      cluster: "Home",
      topTypes: ["Home"],
    });
    // Only "Unknown" known: it is kept rather than showing no type at all.
    expect(gym).toMatchObject({ count: 3, uniqueDays: 3, topTypes: ["Unknown"] });
    expect(home).not.toHaveProperty("dates");
  });

  it("attaches each cell's visited dates only when area stats request them", async () => {
    const parts: Part[] = [
      { lat: "51.5", lon: "-0.1", cluster: "Home", semanticType: "Home", n: 2, minutes: 60 },
    ];
    const days = [
      { lat: "51.5", lon: "-0.1", days: 2, dates: ["2024-01-02", "2024-02-03"] },
    ];
    const points = await getHeatmap(fakeDb(parts, days), "t1" as never, { includeDates: true });
    expect(points[0]).toMatchObject({
      lat: 51.5,
      lon: -0.1,
      dates: ["2024-01-02", "2024-02-03"],
    });
  });

  it("does not depend on the order Postgres returns groups", async () => {
    const parts: Part[] = [
      { lat: "51.5", lon: "-0.1", cluster: "B", semanticType: "Cafe", n: 2, minutes: 20 },
      { lat: "51.5", lon: "-0.1", cluster: "A", semanticType: "Shop", n: 2, minutes: 20 },
      { lat: "53", lon: "-2", cluster: "C", semanticType: "Park", n: 2, minutes: 5 },
    ];
    const days: Days[] = [
      { lat: "51.5", lon: "-0.1", days: 2 },
      { lat: "53", lon: "-2", days: 1 },
    ];
    const a = await getHeatmap(fakeDb(parts, days), "t1" as never, {});
    const b = await getHeatmap(fakeDb([...parts].reverse(), [...days].reverse()), "t1" as never, {});
    expect(b).toEqual(a);
    // A cluster or type tie breaks by name, so "A" labels the busier cell either way.
    expect(a.map((p) => p.cluster)).toEqual(["A", "C"]);
    expect(a[0].topTypes).toEqual(["Cafe", "Shop"]);
  });
});

describe("getHeatmap place totals", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("attaches each place's own totals and skips the per-place rows as cells", async () => {
    const rows = [
      { lat: "52.0", lon: "-1.0", cluster: "Home", semanticType: "Home", n: 4, minutes: 100, perCell: 0, perPlace: 0, days: 0, placeKey: "p:home" },
      { lat: "52.0", lon: "-1.0", cluster: "", semanticType: "", n: 0, minutes: 0, perCell: 1, perPlace: 0, days: 3, placeKey: "p:home" },
      { lat: null, lon: null, cluster: "", semanticType: "", n: 9, minutes: 250, perCell: 1, perPlace: 1, days: 5, place: "p:home" },
    ];
    const q: Record<string, unknown> = {};
    for (const m of ["where", "groupBy", "orderBy", "innerJoin", "leftJoin"]) q[m] = () => q;
    q.limit = async () => [];
    q.then = (resolve: (v: unknown) => void) => Promise.resolve(rows).then(resolve);
    const empty: Record<string, unknown> = { ...q, limit: async () => [], then: (r: (v: unknown) => void) => Promise.resolve([]).then(r) };
    for (const m of ["where", "groupBy", "orderBy", "innerJoin", "leftJoin"]) empty[m] = () => empty;
    const db = {
      select: () => ({ from: (t: unknown) => (t === visits ? q : empty) }),
      insert: () => ({ values: () => ({ onConflictDoNothing: async () => {}, onConflictDoUpdate: async () => {} }) }),
    } as never;
    const points = await getHeatmap(db, "t1" as never, {});
    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({
      count: 4,
      placeKey: "p:home",
      place: { count: 9, totalDurationMinutes: 250, uniqueDays: 5 },
    });
  });
});

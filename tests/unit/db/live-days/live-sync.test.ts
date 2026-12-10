import { describe, expect, it } from "vitest";
import {
  applyModeDetection,
  dirtyLiveDays,
  parseTimelineRecords,
  isLiveSourceLabel,
  liveDayResults,
  liveThrough,
  type LivePoint,
  type LiveSyncState,
} from "@locations/db/pure";

// Made-up coordinates: 0.001 degrees of latitude is about 111 m.
const HOME = { lat: 10, lon: 20 };
const WORK = { lat: 10.02, lon: 20 };
const at = (iso: string) => Date.parse(iso) / 1000;

const pt = (t: number, where: { lat: number; lon: number }, vel = 0): LivePoint => ({
  t, lat: where.lat, lon: where.lon, acc: 10, alt: null, vel, batt: null, motion: null, app: "owntracks",
});
const still = (from: number, to: number, where: { lat: number; lon: number }, every = 300) => {
  const out: LivePoint[] = [];
  for (let t = from; t <= to; t += every) out.push(pt(t, where));
  return out;
};
const walk = (from: number, to: number, a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const out: LivePoint[] = [];
  for (let t = from; t <= to; t += 30) {
    const f = (t - from) / (to - from);
    out.push(pt(t, { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f }, 1.4));
  }
  return out;
};
const batch = (id: number, from: string, to: string) => ({ id, received: at(to), tMin: at(from), tMax: at(to), n: 10 });

describe("dirtyLiveDays", () => {
  it("lists days never written, oldest first, across a batch that spans midnight", () => {
    const state: LiveSyncState = {
      batches: [batch(2, "2026-12-02T09:00:00Z", "2026-12-02T10:00:00Z"), batch(1, "2026-11-30T23:00:00Z", "2026-12-01T01:00:00Z")],
      committed: [],
    };
    expect(dirtyLiveDays(state, "Europe/London")).toEqual(["2026-11-30", "2026-12-01", "2026-12-02"]);
    expect(liveThrough(state)).toBe(2);
  });

  it("skips days written with every upload, and reopens one when a newer upload touches it", () => {
    const batches = [batch(1, "2026-12-01T08:00:00Z", "2026-12-01T09:00:00Z"), batch(2, "2026-12-02T08:00:00Z", "2026-12-02T09:00:00Z")];
    const committed = [
      { day: "2026-12-01", through: 2 },
      { day: "2026-12-02", through: 2 },
    ];
    expect(dirtyLiveDays({ batches, committed }, "Europe/London")).toEqual([]);
    // A phone that was offline sends Monday's points late.
    const late = [...batches, batch(3, "2026-12-01T12:00:00Z", "2026-12-01T13:00:00Z")];
    expect(dirtyLiveDays({ batches: late, committed }, "Europe/London")).toEqual(["2026-12-01"]);
  });

  it("files points by the local day", () => {
    const state = { batches: [batch(1, "2026-12-01T03:00:00Z", "2026-12-01T04:00:00Z")], committed: [] };
    expect(dirtyLiveDays(state, "America/New_York")).toEqual(["2026-11-30"]);
    expect(dirtyLiveDays(state, "Europe/London")).toEqual(["2026-12-01"]);
  });
});

describe("liveDayResults", () => {
  // Tue to Sun at home, a long weekend with no trips, then Mon to work.
  const points = [
    ...walk(at("2026-12-01T17:00:00Z"), at("2026-12-01T17:30:00Z"), WORK, HOME),
    ...still(at("2026-12-01T17:31:00Z"), at("2026-12-07T08:00:00Z"), HOME, 1800),
    ...walk(at("2026-12-07T08:00:30Z"), at("2026-12-07T08:30:00Z"), HOME, WORK),
    ...still(at("2026-12-07T08:31:00Z"), at("2026-12-07T12:00:00Z"), WORK),
  ];
  const nowSec = at("2026-12-07T13:00:00Z");

  it("gives a stay that lasts for days its real end on the day it started", () => {
    const [tue] = liveDayResults(points, { days: ["2026-12-01"], timeZone: "Europe/London", nowSec });
    const home = tue.records.filter((r) => r.visit).at(-1)!;
    // Leaving is seen a few minutes into the walk, once outside the stay radius.
    expect(home.endTime!.slice(0, 13)).toBe("2026-12-07T08");
    expect(tue.settled).toBe(true);
  });

  it("reports which earlier day a stay came from, reading only a day back", () => {
    const [sat] = liveDayResults(points, { days: ["2026-12-05"], timeZone: "Europe/London", nowSec });
    expect(sat.records).toEqual([]);
    // A day back is Friday: the sync then reads further back until it finds Tuesday.
    expect(sat.carriedFrom).toBe("2026-12-04");
  });

  it("holds back today and a day whose last stay may still be going on", () => {
    const days = liveDayResults(points, { days: ["2026-12-07"], timeZone: "Europe/London", nowSec });
    expect(days[0].settled).toBe(false);
  });
});

describe("isLiveSourceLabel", () => {
  it("matches the phone source name however it is typed", () => {
    expect(isLiveSourceLabel("Phone (live)")).toBe(true);
    expect(isLiveSourceLabel("  phone   (LIVE) ")).toBe(true);
    expect(isLiveSourceLabel("Phone")).toBe(false);
  });
});

describe("journey modes from the phone's motion label", () => {
  const withMotion = (pts: LivePoint[], motion: string | null) => pts.map((p) => ({ ...p, app: "overland" as const, motion }));
  const day = (motion: string | null, speedFrom = WORK) => [
    ...withMotion(still(at("2026-12-07T07:00:00Z"), at("2026-12-07T09:00:00Z"), HOME), "stationary"),
    ...withMotion(walk(at("2026-12-07T09:00:30Z"), at("2026-12-07T09:30:00Z"), HOME, speedFrom), motion),
    ...withMotion(still(at("2026-12-07T09:30:30Z"), at("2026-12-07T12:00:00Z"), speedFrom), "stationary"),
  ];
  const modeOf = (pts: LivePoint[]) =>
    liveDayResults(pts, { days: ["2026-12-07"], timeZone: "Europe/London", nowSec: at("2026-12-09T12:00:00Z") })[0]
      .records.find((r) => r.activity)?.activity?.topCandidate?.type;
  // 5.5 km in 30 minutes: 11 km/h, a bike or a slow car by speed alone.
  const FAR = { lat: 10.05, lon: 20 };

  it("keeps a bike ride as cycling", () => {
    expect(modeOf(day("cycling", FAR))).toBe("cycling");
  });

  it("uses driving for a car, and falls back to speed without labels", () => {
    expect(modeOf(day("driving", FAR))).toBe("in passenger vehicle");
    expect(modeOf(day(null, FAR))).toBe("in passenger vehicle");
  });

  it("stays cycling through the worker's rows and speed checks", () => {
    const [result] = liveDayResults(day("cycling", FAR), {
      days: ["2026-12-07"],
      timeZone: "Europe/London",
      nowSec: at("2026-12-09T12:00:00Z"),
    });
    const rows = parseTimelineRecords(result.records);
    expect(applyModeDetection(rows.activities, null).map((a) => a.mode)).toEqual(["cycling"]);
  });

  it("ignores a label most fixes do not share", () => {
    const pts = day("cycling", FAR).map((p, i) => (p.motion === "cycling" && i % 2 ? { ...p, motion: "driving" } : p));
    expect(modeOf(pts)).toBe("in passenger vehicle");
  });
});

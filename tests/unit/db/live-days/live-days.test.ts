import { describe, expect, it } from "vitest";
import {
  LIVE_GAP_S,
  dayBounds,
  decodeBatch,
  encodeBatch,
  fillSilentGaps,
  isoInZone,
  livePointsToRecords,
  localDay,
  safeTimeZone,
  settledDays,
  thinPath,
  type LiveFormat,
  type LivePoint,
} from "@locations/db/pure";

// Made-up coordinates: 0.001 degrees of latitude is about 111 m.
const HOME = { lat: 10, lon: 20 };
const WORK = { lat: 10.02, lon: 20 };
const at = (iso: string) => Date.parse(iso) / 1000;

function pt(t: number, where: { lat: number; lon: number }, extra: Partial<LivePoint> = {}): LivePoint {
  return { t, lat: where.lat, lon: where.lon, acc: 10, alt: null, vel: 0, batt: null, motion: null, app: "overland", ...extra };
}

/** Fixes every `every` seconds from `from` to `to`, sliding between two places. */
function walk(from: number, to: number, a: { lat: number; lon: number }, b: { lat: number; lon: number }, app: LiveFormat = "overland", every = 30) {
  const out: LivePoint[] = [];
  for (let t = from; t <= to; t += every) {
    const f = (t - from) / Math.max(1, to - from);
    out.push(pt(t, { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f }, { vel: 1.4, app }));
  }
  return out;
}

/** Still fixes at one place every `every` seconds. */
function still(from: number, to: number, where: { lat: number; lon: number }, app: LiveFormat = "overland", every = 120) {
  const out: LivePoint[] = [];
  for (let t = from; t <= to; t += every) out.push(pt(t, where, { app }));
  return out;
}

const visits = (r: ReturnType<typeof livePointsToRecords>) => r.records.filter((x) => x.visit);

describe("zones", () => {
  it("writes local time with its offset", () => {
    expect(isoInZone(at("2026-07-01T12:00:00Z"), "Europe/London")).toBe("2026-07-01T13:00:00.000+01:00");
    expect(isoInZone(at("2026-12-01T12:00:00Z"), "Europe/London")).toBe("2026-12-01T12:00:00.000+00:00");
    expect(isoInZone(at("2026-12-01T03:00:00Z"), "America/New_York")).toBe("2026-11-30T22:00:00.000-05:00");
    expect(isoInZone(at("2026-12-01T00:00:00Z"), "Asia/Kolkata")).toBe("2026-12-01T05:30:00.000+05:30");
  });

  it("knows 23- and 25-hour days", () => {
    const spring = dayBounds("2026-03-29", "Europe/London");
    const autumn = dayBounds("2026-10-25", "Europe/London");
    expect((spring.end - spring.start) / 3600).toBe(23);
    expect((autumn.end - autumn.start) / 3600).toBe(25);
    expect(autumn.start).toBe(at("2026-10-24T23:00:00Z"));
    expect(localDay(autumn.end - 1, "Europe/London")).toBe("2026-10-25");
  });

  it("falls back to UTC for a missing or unknown zone", () => {
    expect(safeTimeZone("Not/AZone")).toBe("UTC");
    expect(safeTimeZone("")).toBe("UTC");
    expect(safeTimeZone(" Europe/Paris ")).toBe("Europe/Paris");
  });
});

describe("gap rule", () => {
  it("holds a still Overland fix across a long silence", () => {
    const t0 = at("2026-12-01T09:00:00Z");
    const path = fillSilentGaps([pt(t0, HOME), pt(t0 + 3 * 3600, WORK, { vel: 1.4 })]);
    expect(path).toHaveLength(3);
    expect(path[1][0]).toBe(HOME.lat);
    expect(path[1][2]).toBeGreaterThan(t0 + 2.5 * 3600);
    expect(path[1][2]).toBeLessThan(t0 + 3 * 3600);
  });

  it("does not hold across a gap while moving, or for OwnTracks", () => {
    const t0 = at("2026-12-01T09:00:00Z");
    expect(fillSilentGaps([pt(t0, HOME, { vel: 20 }), pt(t0 + 3600, WORK)])).toHaveLength(2);
    expect(fillSilentGaps([pt(t0, HOME, { app: "owntracks" }), pt(t0 + 3600, WORK)])).toHaveLength(2);
    expect(fillSilentGaps([pt(t0, HOME), pt(t0 + LIVE_GAP_S, WORK)])).toHaveLength(2);
  });

  it("finds a stay from sparse iPhone points that only today's detector would miss", () => {
    // Arrive at work, a few fixes, then Overland pauses until you leave at 17:00.
    const d = "2026-12-01";
    const pts = [
      ...walk(at(`${d}T08:30:00Z`), at(`${d}T08:50:00Z`), HOME, WORK),
      ...still(at(`${d}T08:52:00Z`), at(`${d}T09:00:00Z`), WORK),
      ...walk(at(`${d}T17:05:00Z`), at(`${d}T17:25:00Z`), { lat: 10.017, lon: 20 }, HOME),
      ...still(at(`${d}T17:27:00Z`), at(`${d}T17:40:00Z`), HOME),
    ];
    const r = livePointsToRecords(pts, { day: d, timeZone: "UTC" });
    const work = visits(r).find((v) => v.visit!.topCandidate!.placeLocation!.startsWith("geo:10.02"));
    expect(work).toBeDefined();
    expect(Date.parse(work!.endTime!) - Date.parse(work!.startTime!)).toBeGreaterThan(7 * 3600 * 1000);
  });
});

describe("livePointsToRecords", () => {
  const tz = "Europe/London";
  // Mon evening home, overnight, Tue to work and back. Made-up places.
  const pts = [
    ...still(at("2026-12-01T18:00:00Z"), at("2026-12-01T18:20:00Z"), HOME),
    ...still(at("2026-12-02T08:00:00Z"), at("2026-12-02T08:10:00Z"), HOME),
    ...walk(at("2026-12-02T08:11:00Z"), at("2026-12-02T08:40:00Z"), HOME, WORK),
    ...still(at("2026-12-02T08:41:00Z"), at("2026-12-02T12:00:00Z"), WORK),
    ...walk(at("2026-12-02T12:01:00Z"), at("2026-12-02T12:30:00Z"), WORK, HOME),
    ...still(at("2026-12-02T12:31:00Z"), at("2026-12-02T13:00:00Z"), HOME),
  ];

  it("gives an overnight stay to the day it started, once", () => {
    const mon = livePointsToRecords(pts, { day: "2026-12-01", timeZone: tz });
    const tue = livePointsToRecords(pts, { day: "2026-12-02", timeZone: tz });
    expect(visits(mon)).toHaveLength(1);
    expect(visits(mon)[0].startTime).toBe("2026-12-01T18:00:00.000+00:00");
    expect(visits(mon)[0].endTime!.startsWith("2026-12-02T08:")).toBe(true);
    expect(mon.open).toBe(false);
    expect(tue.carriedFrom).toBe("2026-12-01");
    expect(visits(tue).every((v) => v.startTime!.startsWith("2026-12-02"))).toBe(true);
    expect(tue.records.filter((x) => x.activity)).toHaveLength(2);
    expect(tue.open).toBe(true);
  });

  it("gives the same answer for resent, shuffled and noisy points", () => {
    const noisy = [...pts].reverse().concat(pts.slice(0, 40), [pt(at("2026-12-02T10:00:00Z"), { lat: 11, lon: 21 }, { acc: 900 })]);
    expect(livePointsToRecords(noisy, { day: "2026-12-02", timeZone: tz })).toEqual(livePointsToRecords(pts, { day: "2026-12-02", timeZone: tz }));
  });

  it("files records by local day, not UTC", () => {
    // 22:30 in New York is 03:30 UTC the next day.
    const ny = still(at("2026-12-02T03:30:00Z"), at("2026-12-02T04:30:00Z"), HOME);
    const r = livePointsToRecords(ny, { day: "2026-12-01", timeZone: "America/New_York" });
    expect(visits(r)[0].startTime).toBe("2026-12-01T22:30:00.000-05:00");
    expect(livePointsToRecords(ny, { day: "2026-12-02", timeZone: "America/New_York" }).records).toHaveLength(0);
  });

  it("keeps long journey paths short enough to send", () => {
    const long = [
      ...still(at("2026-12-02T06:00:00Z"), at("2026-12-02T06:20:00Z"), HOME),
      ...walk(at("2026-12-02T06:21:00Z"), at("2026-12-02T08:21:00Z"), HOME, { lat: 10.5, lon: 20 }, "overland", 1),
      ...still(at("2026-12-02T08:22:00Z"), at("2026-12-02T08:40:00Z"), { lat: 10.5, lon: 20 }),
    ];
    const path = livePointsToRecords(long, { day: "2026-12-02", timeZone: "UTC" }).records.find((r) => r.timelinePath)!;
    expect(path.timelinePath!.length).toBeLessThanOrEqual(300);
    expect(path.timelinePath![0].time).toBe(path.startTime);
    expect(path.timelinePath!.at(-1)!.time).toBe(path.endTime);
  });
});

describe("settledDays", () => {
  const tz = "UTC";
  const mon = [...still(at("2026-12-01T09:00:00Z"), at("2026-12-01T10:00:00Z"), WORK), ...walk(at("2026-12-01T10:01:00Z"), at("2026-12-01T10:30:00Z"), WORK, HOME), ...still(at("2026-12-01T10:31:00Z"), at("2026-12-01T11:00:00Z"), HOME)];

  it("waits until 3 h after the day, and for its last stay to end", () => {
    const tueMorning = [...walk(at("2026-12-02T08:00:00Z"), at("2026-12-02T08:30:00Z"), HOME, WORK), ...still(at("2026-12-02T08:31:00Z"), at("2026-12-02T09:00:00Z"), WORK)];
    expect(settledDays(mon, { timeZone: tz, nowSec: at("2026-12-02T02:00:00Z") })).toEqual([]);
    expect(settledDays(mon, { timeZone: tz, nowSec: at("2026-12-02T04:00:00Z") })).toEqual([]);
    expect(settledDays([...mon, ...tueMorning], { timeZone: tz, nowSec: at("2026-12-02T09:30:00Z") })).toEqual(["2026-12-01"]);
  });

  it("settles anyway 36 h after the day ends", () => {
    expect(settledDays(mon, { timeZone: tz, nowSec: at("2026-12-03T12:00:00Z") })).toEqual(["2026-12-01"]);
  });
});

describe("helpers", () => {
  it("thins a path evenly, keeping both ends", () => {
    const xs = Array.from({ length: 1000 }, (_, i) => i);
    const thin = thinPath(xs, 10);
    expect(thin).toHaveLength(10);
    expect(thin[0]).toBe(0);
    expect(thin.at(-1)).toBe(999);
    expect(thinPath([1, 2, 3], 10)).toEqual([1, 2, 3]);
  });

  it("keeps which app sent a point through storage, and reads older batches", () => {
    const p = pt(100, HOME, { app: "owntracks" });
    expect(decodeBatch(encodeBatch([p]))[0].app).toBe("owntracks");
    expect(decodeBatch(encodeBatch([{ ...p, app: "overland" }]))[0].app).toBe("overland");
    expect(decodeBatch("[[100,10,20,5,null,null,null,null]]")[0].app).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import {
  decodeBatch,
  encodeBatch,
  LIVE_MAX_AGE_S,
  mergeDedupe,
  parseLiveBody,
  parseOverland,
  parseOwnTracks,
  validatePoint,
  type LivePoint,
} from "@locations/db/pure";

const NOW = 1_780_000_000;

const ownTracks = (extra: Record<string, unknown> = {}) => ({
  _type: "location",
  lat: 10.123456789,
  lon: 20.5,
  tst: NOW - 60,
  acc: 12,
  alt: 31.26,
  vel: 36,
  batt: 80,
  tid: "ab",
  SSID: "HomeNetwork",
  BSSID: "aa:bb:cc:dd:ee:ff",
  inregions: ["Somewhere"],
  ...extra,
});

const overlandFeature = (seconds: number, extra: Record<string, unknown> = {}) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [20.5, 10.25] },
  properties: {
    timestamp: new Date(seconds * 1000).toISOString(),
    horizontal_accuracy: 8,
    altitude: 40,
    speed: 1.5,
    battery_level: 0.55,
    motion: ["walking"],
    wifi: "HomeNetwork",
    ...extra,
  },
});

describe("parseOwnTracks", () => {
  it("keeps only the fields needed, in SI units", () => {
    const r = parseOwnTracks(ownTracks(), NOW);
    expect(r.points).toEqual([
      { t: NOW - 60, lat: 10.123457, lon: 20.5, acc: 12, alt: 31.3, vel: 10, batt: 80, motion: null, app: "owntracks" },
    ]);
    expect(JSON.stringify(r.points)).not.toContain("HomeNetwork");
    expect(r).toMatchObject({ format: "owntracks", ignored: 0, rejected: 0, unsupported: 0 });
  });

  it("ignores other message types and counts encrypted ones", () => {
    const r = parseOwnTracks([ownTracks(), { _type: "card", name: "x" }, { _type: "transition" }, { _type: "encrypted", data: "abc" }], NOW);
    expect(r.points).toHaveLength(1);
    expect(r.ignored).toBe(2);
    expect(r.unsupported).toBe(1);
  });

  it("treats an empty body as nothing to store", () => {
    expect(parseOwnTracks(null, NOW).points).toEqual([]);
    expect(parseOwnTracks([], NOW).points).toEqual([]);
  });

  it("rejects bad coordinates and times out of range", () => {
    const r = parseOwnTracks(
      [
        ownTracks({ lat: 91 }),
        ownTracks({ lat: 0, lon: 0 }),
        ownTracks({ lat: "10" }),
        ownTracks({ tst: NOW + 7200 }),
        ownTracks({ tst: NOW - LIVE_MAX_AGE_S - 1 }),
      ],
      NOW,
    );
    expect(r.points).toEqual([]);
    expect(r.rejected).toBe(5);
  });

  it("keeps low-accuracy points for later filtering", () => {
    expect(parseOwnTracks(ownTracks({ acc: 2500 }), NOW).points[0]?.acc).toBe(2500);
  });
});

describe("parseOverland", () => {
  it("reads GeoJSON [lon, lat] points", () => {
    const r = parseOverland({ locations: [overlandFeature(NOW - 10)] }, NOW);
    expect(r.points).toEqual([
      { t: NOW - 10, lat: 10.25, lon: 20.5, acc: 8, alt: 40, vel: 1.5, batt: 55, motion: "walking", app: "overland" },
    ]);
  });

  it("handles a large batch and drops broken features", () => {
    const locations = Array.from({ length: 1000 }, (_, i) => overlandFeature(NOW - 1000 + i));
    locations.push({ type: "Feature", geometry: { type: "LineString", coordinates: [] } } as never);
    locations.push(overlandFeature(NOW, { timestamp: "soon" }));
    const r = parseOverland({ locations }, NOW);
    expect(r.points).toHaveLength(1000);
    expect(r.ignored).toBe(1);
    expect(r.rejected).toBe(1);
  });

  it("skips trip summaries and tracking-stats actions but keeps visits", () => {
    const trip = overlandFeature(NOW - 60, { type: "trip", mode: "walk", distance: 1200 });
    delete (trip.properties as Record<string, unknown>).timestamp;
    const r = parseOverland(
      {
        locations: [
          trip,
          overlandFeature(NOW - 50, { action: "pause" }),
          overlandFeature(NOW - 40, { action: "visit", arrival_date: "x" }),
          overlandFeature(NOW - 30),
        ],
      },
      NOW,
    );
    expect(r.points.map((p) => p.t)).toEqual([NOW - 40, NOW - 30]);
    expect(r).toMatchObject({ ignored: 2, rejected: 0 });
  });

  it("reads timestamps with a numeric offset", () => {
    const local = new Date((NOW - 60 - 7 * 3600) * 1000).toISOString().slice(0, 19);
    const r = parseOverland({ locations: [overlandFeature(0, { timestamp: `${local}-0700` })] }, NOW);
    expect(r.points[0]?.t).toBe(NOW - 60);
  });

  it("treats negative speed as unknown", () => {
    expect(parseOverland({ locations: [overlandFeature(NOW, { speed: -1 })] }, NOW).points[0]?.vel).toBeNull();
  });
});

describe("parseLiveBody", () => {
  it("tells the two apps apart by shape", () => {
    expect(parseLiveBody({ locations: [] }, NOW).format).toBe("overland");
    expect(parseLiveBody(ownTracks(), NOW).format).toBe("owntracks");
  });
});

describe("batches", () => {
  const p = (t: number, acc: number | null): LivePoint => ({ t, lat: 1.5, lon: 2.5, acc, alt: null, vel: null, batt: null, motion: null });

  it("round-trips the compact form", () => {
    const points = parseOverland({ locations: [overlandFeature(NOW - 5), overlandFeature(NOW - 4)] }, NOW).points;
    expect(decodeBatch(encodeBatch(points))).toEqual(points);
    expect(decodeBatch("not json")).toEqual([]);
    expect(decodeBatch('[[1],["x",1,2]]')).toEqual([]);
  });

  it("merges resent batches into one ordered list, keeping the most accurate copy", () => {
    const merged = mergeDedupe([[p(30, 20), p(10, 50)], [p(10, 5), p(20, null)]]);
    expect(merged.map((x) => [x.t, x.acc])).toEqual([
      [10, 5],
      [20, null],
      [30, 20],
    ]);
  });

  it("validates a point against now", () => {
    expect(validatePoint(p(NOW, 5), NOW)).toBe(true);
    expect(validatePoint(p(NOW + 3601, 5), NOW)).toBe(false);
  });
});

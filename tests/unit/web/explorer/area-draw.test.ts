import { describe, expect, it } from "vitest";
import {
  areaBounds,
  areaContains,
  areaPolygonRing,
  circlePolygon,
  clampAreaRadius,
  computeDrawnAreaStats,
  destinationPoint,
  distanceMeters,
  isValidLatLon,
  pointInCircle,
  pointInPolygon,
  type DrawnArea,
} from "../../../../apps/web/src/lib/explorer/area-draw";

const center = { lat: 10, lon: 20 };
const square = [
  { lat: 9.995, lon: 19.995 },
  { lat: 9.995, lon: 20.005 },
  { lat: 10.005, lon: 20.005 },
  { lat: 10.005, lon: 19.995 },
];

describe("area draw geometry", () => {
  it("checks valid coordinates and clamps radius", () => {
    expect(isValidLatLon(10, 20)).toBe(true);
    expect(isValidLatLon(91, 0)).toBe(false);
    expect(isValidLatLon(0, 181)).toBe(false);
    expect(isValidLatLon(Number.NaN, 0)).toBe(false);
    expect(clampAreaRadius(1)).toBe(10);
    expect(clampAreaRadius(1_000_000)).toBe(100_000);
    expect(clampAreaRadius("nope")).toBe(500);
  });

  it("tests circles with great-circle distance", () => {
    const radius = 500;
    expect(pointInCircle(center, center, radius)).toBe(true);
    expect(pointInCircle(destinationPoint(center, 400, 90), center, radius)).toBe(true);
    expect(pointInCircle(destinationPoint(center, 600, 90), center, radius)).toBe(false);
    expect(distanceMeters(center, destinationPoint(center, 1000, 45))).toBeCloseTo(1000, 0);
  });

  it("tests polygons including edges and concave notches", () => {
    expect(pointInPolygon(center, square)).toBe(true);
    expect(pointInPolygon({ lat: 10.01, lon: 20 }, square)).toBe(false);
    expect(pointInPolygon({ lat: 9.995, lon: 20 }, square)).toBe(true);
    const notch = [
      { lat: 0, lon: 0 },
      { lat: 0, lon: 2 },
      { lat: 2, lon: 2 },
      { lat: 2, lon: 1 },
      { lat: 0.5, lon: 1 },
      { lat: 0.5, lon: 0 },
    ];
    expect(pointInPolygon({ lat: 0.25, lon: 0.5 }, notch)).toBe(true);
    expect(pointInPolygon({ lat: 1, lon: 1.5 }, notch)).toBe(true);
    expect(pointInPolygon({ lat: 1, lon: 0.5 }, notch)).toBe(false);
    expect(pointInPolygon(center, square.slice(0, 2))).toBe(false);
  });

  it("contains points with a circle or polygon selection", () => {
    const circle: DrawnArea = { kind: "circle", center, radiusMeters: 500 };
    const polygon: DrawnArea = { kind: "polygon", points: square };
    const inside = { lat: 10.001, lon: 20.001 };
    const outside = { lat: 10.2, lon: 20.2 };
    expect(areaContains(circle, inside)).toBe(true);
    expect(areaContains(circle, outside)).toBe(false);
    expect(areaContains(polygon, inside)).toBe(true);
    expect(areaContains(polygon, outside)).toBe(false);
    expect(areaContains({ kind: "polygon", points: [] }, inside)).toBe(false);
  });

  it("builds an outline ring for drawing and returns bounds", () => {
    const outline = circlePolygon(center, 500, 16);
    expect(outline).toHaveLength(16);
    for (const point of outline) {
      expect(distanceMeters(center, point)).toBeCloseTo(500, 0);
    }
    const bounds = areaBounds({ kind: "circle", center, radiusMeters: 500 });
    expect(bounds?.minLat).toBeLessThan(center.lat);
    expect(bounds?.maxLat).toBeGreaterThan(center.lat);
    const ring = areaPolygonRing({ kind: "polygon", points: square });
    expect(ring).toHaveLength(5);
    expect(ring[0]).toEqual(ring[4]);
    expect(areaPolygonRing({ kind: "polygon", points: square.slice(0, 2) })).toEqual([]);
  });
});

describe("computeDrawnAreaStats", () => {
  const area: DrawnArea = { kind: "circle", center, radiusMeters: 1000 };
  const points = [
    { lat: 10.001, lon: 20.001, count: 2, totalDurationMinutes: 40, dates: ["2024-01-02", "2024-03-04"] },
    { lat: 10.002, lon: 20.002, count: 3, totalDurationMinutes: 90, dates: ["2024-01-02", "2024-02-01"] },
    { lat: 12, lon: 22, count: 99, totalDurationMinutes: 999, dates: ["2020-01-01"] },
  ];

  it("sums visits and minutes and unions distinct days inside the area", () => {
    const stats = computeDrawnAreaStats(points, area);
    expect(stats).toMatchObject({
      visits: 5,
      days: 3,
      minutes: 130,
      firstDate: "2024-01-02",
      lastDate: "2024-03-04",
    });
    expect(stats.dates).toEqual(["2024-01-02", "2024-02-01", "2024-03-04"]);
  });

  it("works for polygons and returns an empty zero state outside every point", () => {
    const polygon: DrawnArea = { kind: "polygon", points: square };
    expect(computeDrawnAreaStats(points, polygon)).toMatchObject({
      visits: 5,
      days: 3,
      firstDate: "2024-01-02",
      lastDate: "2024-03-04",
    });
    const empty = computeDrawnAreaStats(points, { kind: "circle", center: { lat: -40, lon: 100 }, radiusMeters: 100 });
    expect(empty).toEqual({
      visits: 0,
      days: 0,
      minutes: 0,
      firstDate: null,
      lastDate: null,
      dates: [],
    });
  });

  it("falls back to uniqueDays when dates are missing", () => {
    const stats = computeDrawnAreaStats(
      [{ lat: 10.001, lon: 20.001, count: 1, uniqueDays: 4 }],
      area,
    );
    expect(stats.days).toBe(4);
    expect(stats.firstDate).toBeNull();
  });
});

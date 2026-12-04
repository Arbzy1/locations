import { describe, expect, it } from "vitest";
import { busiestBounds } from "@locations/web/lib/map/mapGeometry";

describe("busiestBounds", () => {
  it("returns null for no points", () => {
    expect(busiestBounds([])).toBeNull();
  });

  it("fits every point when they already sit close together", () => {
    const b = busiestBounds([[10, 20], [10.2, 20.3]]);
    expect(b).toEqual({ west: 20, south: 10, east: 20.3, north: 10.2 });
  });

  it("frames the densest area and leaves far-away outliers out", () => {
    const home: [number, number][] = Array.from({ length: 20 }, (_, i) => [40 + i * 0.01, 5 + i * 0.01]);
    const far: [number, number][] = [[-30, 120], [60, -70]];
    const b = busiestBounds([...home, ...far]);
    expect(b).not.toBeNull();
    expect(b!.west).toBeGreaterThanOrEqual(4.9);
    expect(b!.east).toBeLessThanOrEqual(5.3);
    expect(b!.south).toBeGreaterThanOrEqual(39.9);
    expect(b!.north).toBeLessThanOrEqual(40.3);
  });
});

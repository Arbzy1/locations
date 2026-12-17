import { describe, expect, it } from "vitest";
import { BAND_HOURS, seasonMonths } from "@locations/api/services";

describe("BAND_HOURS", () => {
  it("covers every local hour exactly once, night wrapping midnight", () => {
    const hours = Object.values(BAND_HOURS)
      .flatMap(([from, to]) => Array.from({ length: to - from }, (_, i) => (from + i) % 24))
      .sort((a, b) => a - b);
    expect(hours).toEqual(Array.from({ length: 24 }, (_, h) => h));
  });
});

describe("seasonMonths", () => {
  it("winter wraps the year", () => {
    expect(seasonMonths("winter")).toEqual([12, 1, 2]);
    expect(seasonMonths("summer")).toEqual([6, 7, 8]);
  });
});

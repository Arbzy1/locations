import { describe, expect, it } from "vitest";
import { bandForHour, seasonMonths } from "@locations/api/services";

describe("bandForHour", () => {
  it("covers every local hour exactly once, night wrapping midnight", () => {
    const bands = Array.from({ length: 24 }, (_, h) => bandForHour(h));
    expect(bands.filter((b) => b === "morning")).toHaveLength(7);
    expect(bands.filter((b) => b === "daytime")).toHaveLength(5);
    expect(bands.filter((b) => b === "evening")).toHaveLength(5);
    expect(bands.filter((b) => b === "night")).toHaveLength(7);
    expect(bandForHour(23)).toBe("night");
    expect(bandForHour(0)).toBe("night");
  });
});

describe("seasonMonths", () => {
  it("winter wraps the year", () => {
    expect(seasonMonths("winter")).toEqual([12, 1, 2]);
    expect(seasonMonths("summer")).toEqual([6, 7, 8]);
  });
});

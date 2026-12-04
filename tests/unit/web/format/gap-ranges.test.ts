import { describe, expect, it } from "vitest";
import { formatDayRange, gapRanges } from "@locations/web/lib/time/gap-ranges";

describe("gapRanges", () => {
  it("never ends a gap before it starts across a clock change", () => {
    // The last Sunday of March is a clock change in many zones.
    const gaps = gapRanges(["2030-03-30", "2030-04-01"]);
    expect(gaps).toEqual([{ start: "2030-03-31", end: "2030-03-31", days: 1 }]);
  });

  it("lists the newest gap first", () => {
    const gaps = gapRanges(["2030-01-01", "2030-01-04", "2030-01-05", "2030-01-08"]);
    expect(gaps.map((g) => g.start)).toEqual(["2030-01-06", "2030-01-02"]);
    expect(gaps[1].days).toBe(2);
  });

  it("shows one date for a single missing day", () => {
    expect(formatDayRange("2030-01-02", "2030-01-02")).not.toContain(" to ");
    expect(formatDayRange("2030-01-02", "2030-01-03")).toContain(" to ");
  });
});

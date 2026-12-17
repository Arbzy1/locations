import { describe, expect, it } from "vitest";
import { swipeDirection } from "@locations/web/lib/explorer/day-swipe";

describe("swipeDirection", () => {
  it("moves to the next day on a left swipe and back on a right swipe", () => {
    expect(swipeDirection(-90, 8)).toBe("next");
    expect(swipeDirection(90, -8)).toBe("prev");
  });
  it("ignores short drags and mostly vertical drags (sheet, scroll)", () => {
    expect(swipeDirection(-40, 0)).toBeNull();
    expect(swipeDirection(-90, 80)).toBeNull();
    expect(swipeDirection(0, -200)).toBeNull();
  });
});

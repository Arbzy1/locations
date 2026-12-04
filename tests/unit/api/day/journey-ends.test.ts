import { describe, expect, it } from "vitest";
import { neighbourVisitIndex } from "@locations/api/services";

describe("neighbourVisitIndex", () => {
  // Four stays in one town share a cluster; each journey must point at its own neighbours.
  const events = [
    { type: "visit" }, // 0 home
    { type: "activity" }, // 1
    { type: "visit" }, // 2 shop
    { type: "visit" }, // 3 cafe
    { type: "activity" }, // 4
    { type: "visit" }, // 5 home
  ];

  it("finds the stay just before and just after a journey", () => {
    expect(neighbourVisitIndex(events, 1, -1)).toBe(0);
    expect(neighbourVisitIndex(events, 1, 1)).toBe(2);
    expect(neighbourVisitIndex(events, 4, -1)).toBe(3);
    expect(neighbourVisitIndex(events, 4, 1)).toBe(5);
  });

  it("returns null at the edges of the day", () => {
    const edge = [{ type: "activity" }, { type: "visit" }, { type: "activity" }];
    expect(neighbourVisitIndex(edge, 0, -1)).toBeNull();
    expect(neighbourVisitIndex(edge, 2, 1)).toBeNull();
  });
});

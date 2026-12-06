import { describe, expect, it } from "vitest";
import {
  checkItemRef,
  checkManualVisit,
  checkMerge,
  checkSplit,
  checkVisitEdit,
} from "@locations/api/timeline-edit-checks";

const START = "2024-06-01T09:00:00.000+01:00";

describe("visit edit checks", () => {
  it("accepts a stay or journey reference only", () => {
    expect(checkItemRef({ kind: "visit", start: START })).toEqual({ ok: true, value: { kind: "visit", start: START } });
    expect(checkItemRef({ kind: "day", start: START }).ok).toBe(false);
    expect(checkItemRef({ kind: "visit", start: "" }).ok).toBe(false);
    expect(checkItemRef(null).ok).toBe(false);
  });

  it("needs a place or new times, and checks both", () => {
    expect(checkVisitEdit({ start: START }).ok).toBe(false);
    expect(checkVisitEdit({ start: START, place: { lat: 91, lon: 0 } }).ok).toBe(false);
    expect(checkVisitEdit({ start: START, times: { start: START, end: START } }).ok).toBe(false);
    expect(checkVisitEdit({ start: START, times: { start: START, end: "2024-06-20T09:00:00Z" } }).ok).toBe(false);
    const moved = checkVisitEdit({ start: START, place: { lat: 1, lon: 2, label: `  ${"x".repeat(200)}` } });
    expect(moved.ok && moved.value.place).toEqual({ lat: 1, lon: 2, label: "x".repeat(80) });
  });

  it("rejects times that are not full timestamps", () => {
    expect(checkManualVisit({ start: "2024-06-01", end: "2024-06-02", place: { lat: 1, lon: 2 } }).ok).toBe(false);
    expect(checkManualVisit({ start: START, end: "2024-06-01T10:00:00Z", place: { lat: 1, lon: 2 } }).ok).toBe(true);
  });

  it("checks split and merge inputs", () => {
    expect(checkSplit({ start: START, at: "2024-06-01T10:00:00Z" }).ok).toBe(true);
    expect(checkSplit({ start: START, at: "noon" }).ok).toBe(false);
    expect(checkMerge({ start: START, nextStart: START }).ok).toBe(false);
    expect(checkMerge({ start: START, nextStart: "2024-06-01T12:00:00Z" }).ok).toBe(true);
  });
});

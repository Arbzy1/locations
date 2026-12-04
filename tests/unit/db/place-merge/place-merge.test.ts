import { describe, expect, it } from "vitest";
import { canonicalPlaceKey, PLACE_MERGE_NEAR_M, suggestPlaceMerges } from "@locations/db";

const home = (key: string, northM: number) => ({
  key,
  lat: 51.4 + northM / 111_320,
  lon: 0.1,
});

describe("suggestPlaceMerges", () => {
  it("groups a house split across neighbouring cells and leaves a distant place out", () => {
    const groups = suggestPlaceMerges([
      home("g:ruxley", 0),
      home("g:silver", 80),
      home("c:cell", 150),
      home("g:other-street", 800),
    ]);
    expect(groups).toEqual([["g:ruxley", "g:silver", "c:cell"]]);
  });

  it("does not suggest places that are merely on the same road", () => {
    expect(suggestPlaceMerges([home("a", 0), home("b", PLACE_MERGE_NEAR_M + 40)])).toEqual([]);
  });

  it("keeps the first place first so the busiest name is the one to keep", () => {
    const [group] = suggestPlaceMerges([home("busy", 40), home("quiet", 0)]);
    expect(group[0]).toBe("busy");
  });
});

describe("canonicalPlaceKey", () => {
  it("follows a chain of merges", () => {
    const into = new Map([
      ["a", "b"],
      ["b", "c"],
    ]);
    expect(canonicalPlaceKey("a", into)).toBe("c");
    expect(canonicalPlaceKey("c", into)).toBe("c");
  });

  it("stops on a cycle and returns the key it started with", () => {
    const into = new Map([
      ["a", "b"],
      ["b", "a"],
    ]);
    expect(canonicalPlaceKey("a", into)).toBe("a");
    expect(canonicalPlaceKey("b", into)).toBe("b");
  });
});

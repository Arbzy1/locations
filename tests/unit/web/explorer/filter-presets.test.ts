import { describe, expect, it } from "vitest";
import {
  mergePresets,
  missingLocalPresets,
  shouldSyncFilterPresets,
} from "../../../../apps/web/src/lib/explorer/filter-presets-sync";

describe("filter preset sync helpers", () => {
  it("only syncs signed-in non-demo accounts with storage allowed", () => {
    expect(shouldSyncFilterPresets({ userId: "user-a", role: "user", storage: "allow" })).toBe(true);
    expect(shouldSyncFilterPresets({ userId: "user-a", role: "user", storage: "deny" })).toBe(false);
    expect(shouldSyncFilterPresets({ userId: "user-a", role: "user", storage: null })).toBe(false);
    expect(shouldSyncFilterPresets({ userId: null, role: "user", storage: "allow" })).toBe(false);
    expect(shouldSyncFilterPresets({ userId: "demo-1", role: "demo", storage: "allow" })).toBe(false);
  });

  it("merges local presets not already on the server once, respecting the cap", () => {
    const server = [
      { id: "s1", name: "Commute", path: "/hotspots?band=morning" },
      { id: "s2", name: "Trips", path: "/trips" },
    ];
    const local = [
      { name: "Commute", path: "/hotspots?band=evening" },
      { name: "Work trips", path: "/hotspots?tags=work" },
      { name: "Weekends", path: "/hotspots?season=summer" },
    ];
    expect(missingLocalPresets(server, local, 3)).toEqual([
      { name: "Work trips", path: "/hotspots?tags=work" },
    ]);
    expect(mergePresets(server, local, 8).map((p) => p.name)).toEqual([
      "Commute",
      "Trips",
      "Work trips",
      "Weekends",
    ]);
  });

  it("returns nothing to upload when the server already has the maximum", () => {
    const server = Array.from({ length: 8 }, (_, i) => ({
      id: `s${i}`,
      name: `View ${i}`,
      path: `/hotspots?fav=${i % 2}`,
    }));
    expect(missingLocalPresets(server, [{ name: "Local", path: "/trips" }])).toEqual([]);
    expect(mergePresets(server, [{ name: "Local", path: "/trips" }])).toHaveLength(8);
  });
});

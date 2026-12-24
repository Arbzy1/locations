import { describe, expect, it } from "vitest";
import {
  formatObservedAt,
  formatRouteLabel,
  priceSourceLabel,
  toLocalDatetimeInput,
} from "@locations/web/components/brim/estimate/estimate-types";

describe("estimate formatting helpers", () => {
  it("labels known route types and passes through others", () => {
    expect(formatRouteLabel("DEFAULT_ROUTE")).toBe("Fastest route");
    expect(formatRouteLabel("DEFAULT_ROUTE_ALTERNATE")).toBe("Alternative route");
    expect(formatRouteLabel("FUEL_EFFICIENT")).toBe("Fuel-efficient route");
    expect(formatRouteLabel("CUSTOM")).toBe("CUSTOM");
    expect(formatRouteLabel(undefined)).toBeNull();
  });

  it("labels price sources", () => {
    expect(priceSourceLabel("national-median")).toBe("National median");
    expect(priceSourceLabel("user-tariff")).toBe("Your tariff");
    expect(priceSourceLabel("other")).toBe("other");
  });

  it("formats relative observed times from a fixed clock", () => {
    const now = Date.parse("2026-01-01T12:00:00Z");
    const observed = (msAgo: number) => formatObservedAt(new Date(now - msAgo).toISOString());
    // Date.now is patched locally so the test stays deterministic.
    const spy = (globalThis as { Date: DateConstructor }).Date;
    const fixed = class extends spy {
      static now() {
        return now;
      }
    };
    (globalThis as { Date: DateConstructor }).Date = fixed as unknown as DateConstructor;
    try {
      expect(observed(-5000)).toBe("updated just now");
      expect(observed(10_000)).toBe("updated just now");
      expect(observed(5 * 60_000)).toBe("updated 5 min ago");
      expect(observed(2 * 3_600_000)).toBe("updated 2 h ago");
      expect(observed(3 * 86_400_000)).toBe("updated 3 d ago");
    } finally {
      (globalThis as { Date: DateConstructor }).Date = spy;
    }
  });

  it("formats a local datetime input without seconds", () => {
    const value = toLocalDatetimeInput(new Date("2026-01-02T03:04:05Z"));
    expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });
});

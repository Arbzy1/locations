import { describe, expect, it } from "vitest";
import { hmrcAmapPence, hmrcFirstBandPence, ukTaxYearStartUtc } from "\@locations/brim/shared/hmrc.js";

describe("HMRC AMAP", () => {
  it("uses 45p until 10,000 miles then 25p, including a crossing journey", () => {
    const split = hmrcAmapPence(200, 9_900, { taxYear: 2025 });
    expect(split.bandMilesFirst).toBe(100);
    expect(split.bandMilesAfter).toBe(100);
    expect(split.approvedPence).toBe(100 * 45 + 100 * 25);
    expect(split.crossedThreshold).toBe(true);
  });

  it("stays on 45p below the threshold", () => {
    const flat = hmrcAmapPence(50, 100, { taxYear: 2025 });
    expect(flat.bandMilesAfter).toBe(0);
    expect(flat.approvedPence).toBe(50 * 45);
  });

  it("uses 45p for the whole journey when YTD is 0", () => {
    const r = hmrcAmapPence(80, 0, { taxYear: 2025 });
    expect(r.bandMilesFirst).toBe(80);
    expect(r.bandMilesAfter).toBe(0);
    expect(r.approvedPence).toBe(80 * 45);
    expect(r.crossedThreshold).toBe(false);
  });

  it("uses 25p once YTD is exactly 10,000", () => {
    const r = hmrcAmapPence(20, 10_000, { taxYear: 2025 });
    expect(r.bandMilesFirst).toBe(0);
    expect(r.bandMilesAfter).toBe(20);
    expect(r.approvedPence).toBe(20 * 25);
    expect(r.crossedThreshold).toBe(false);
  });

  it("uses a flat 24p per mile for motorcycles regardless of YTD miles", () => {
    const r = hmrcAmapPence(100, 12_000, { taxYear: 2025, kind: "motorcycle" });
    expect(r.motorcycleMiles).toBe(100);
    expect(r.bandMilesFirst).toBe(0);
    expect(r.bandMilesAfter).toBe(0);
    expect(r.approvedPence).toBe(100 * 24);
    expect(r.crossedThreshold).toBe(false);
  });

  it("adds 5p per mile per fellow business passenger", () => {
    const r = hmrcAmapPence(50, 0, { taxYear: 2025, kind: "car", passengers: 2 });
    expect(r.passengerPence).toBe(50 * 5 * 2);
    expect(r.approvedPence).toBe(50 * 45 + 50 * 10);
  });
});

describe("the 2026/27 rate rise", () => {
  it("pays 55p from 2026/27 and keeps 45p for earlier years", () => {
    expect([2017, 2025, 2026, 2027].map(hmrcFirstBandPence)).toEqual([45, 45, 55, 55]);
  });

  it("raises only the first band for cars, and nothing for motorcycles", () => {
    // GOV.UK's own example: 11,000 miles in 2026/27 is £5,750.
    expect(hmrcAmapPence(11_000, 0, { taxYear: 2026 }).approvedPence).toBe(575_000);
    expect(hmrcAmapPence(11_000, 0, { taxYear: 2025 }).approvedPence).toBe(475_000);
    expect(hmrcAmapPence(100, 0, { taxYear: 2026, kind: "motorcycle" }).approvedPence).toBe(2_400);
  });
});

describe("ukTaxYearStartUtc", () => {
  it("starts on 6 April", () => {
    expect(ukTaxYearStartUtc("2026-04-06T00:00:00Z")).toBe("2026-04-06T00:00:00.000Z");
    expect(ukTaxYearStartUtc("2026-04-05T23:00:00Z")).toBe("2025-04-06T00:00:00.000Z");
    expect(ukTaxYearStartUtc("2026-01-15T12:00:00Z")).toBe("2025-04-06T00:00:00.000Z");
  });
});

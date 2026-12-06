import { describe, expect, it } from "vitest";
import { checkBusinessMark, checkTaxYear, MARK_MAX } from "../../../../apps/api/src/mileage-checks";

describe("checkTaxYear", () => {
  it("defaults to the tax year that today falls in", () => {
    expect(checkTaxYear(undefined, new Date("2025-04-05T12:00:00Z"))).toEqual({ ok: true, value: 2024 });
    expect(checkTaxYear("", new Date("2025-04-06T00:00:00Z"))).toEqual({ ok: true, value: 2025 });
  });

  it("accepts a four-digit year in range", () => {
    expect(checkTaxYear("2023")).toEqual({ ok: true, value: 2023 });
    expect(checkTaxYear("23").ok).toBe(false);
    expect(checkTaxYear("1999").ok).toBe(false);
    expect(checkTaxYear("2024-25").ok).toBe(false);
  });
});

describe("checkBusinessMark", () => {
  const START = "2024-06-03T08:00:00.000+01:00";

  it("keeps purpose out when it is not sent", () => {
    expect(checkBusinessMark({ starts: [START], business: false })).toEqual({ ok: true, value: { starts: [START], business: false } });
  });

  it("clears an empty purpose and trims a long one", () => {
    expect(checkBusinessMark({ starts: [START], business: true, purpose: "  " })).toMatchObject({ value: { purpose: null } });
    const long = checkBusinessMark({ starts: [START], business: true, purpose: "x".repeat(500) });
    expect(long.ok && long.value.purpose?.length).toBe(120);
  });

  it("limits how many journeys one request marks", () => {
    const starts = Array.from({ length: MARK_MAX + 1 }, (_, i) => `2024-06-03T08:00:${String(i % 60).padStart(2, "0")}Z${i}`);
    expect(checkBusinessMark({ starts, business: true }).ok).toBe(false);
    expect(checkBusinessMark({ starts: [42], business: true }).ok).toBe(false);
    expect(checkBusinessMark(null).ok).toBe(false);
  });
});

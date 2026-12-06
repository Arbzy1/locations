import { describe, expect, it } from "vitest";
import {
  claimMiles,
  METRES_PER_MILE,
  mileageCsv,
  mileageReport,
  ukTaxYearDates,
  ukTaxYearLabel,
  ukTaxYearOf,
  type MileageJourneyInput,
} from "@locations/brim/shared/mileage.js";

const journey = (start: string, miles: number, business = true, extra: Partial<MileageJourneyInput> = {}): MileageJourneyInput => ({
  start,
  date: start.slice(0, 10),
  distanceMeters: miles * METRES_PER_MILE,
  business,
  ...extra,
});

describe("UK tax year", () => {
  it("starts on 6 April", () => {
    expect(ukTaxYearOf("2025-04-05")).toBe(2024);
    expect(ukTaxYearOf("2025-04-06")).toBe(2025);
    expect(ukTaxYearOf("2026-01-15")).toBe(2025);
    expect(ukTaxYearDates(2025)).toEqual({ from: "2025-04-06", to: "2026-04-05" });
    expect(ukTaxYearLabel(2025)).toBe("2025/26");
    expect(ukTaxYearLabel(2099)).toBe("2099/00");
  });
});

describe("mileageReport", () => {
  it("counts only business journeys, at 45p", () => {
    const r = mileageReport(
      [journey("2025-05-01T08:00:00Z", 10), journey("2025-05-01T18:00:00Z", 10, false), journey("2025-05-02T08:00:00Z", 12.34)],
      "car",
    );
    expect(r.journeys).toBe(2);
    expect(r.businessMiles).toBe(22.3);
    expect(r.lines.map((l) => [l.miles, l.rate, l.pence])).toEqual([
      [10, "45p", 450],
      [12.3, "45p", 554],
    ]);
    expect(r.pence).toBe(1004);
    expect(r.milesLeftAtHigherRate).toBe(9977.7);
  });

  it("drops to 25p after 10,000 miles, in time order", () => {
    const r = mileageReport(
      [journey("2025-09-01T08:00:00Z", 100), journey("2025-08-01T08:00:00Z", 9950)],
      "car",
    );
    expect(r.lines.map((l) => l.rate)).toEqual(["45p", "45p/25p"]);
    // 9,950 at 45p, then 50 at 45p and 50 at 25p.
    expect(r.milesAt45).toBe(10000);
    expect(r.milesAt25).toBe(50);
    expect(r.pence).toBe(10000 * 45 + 50 * 25);
    expect(r.milesLeftAtHigherRate).toBe(0);
  });

  it("pays motorcycles 24p a mile with no threshold", () => {
    const r = mileageReport([journey("2025-05-01T08:00:00Z", 12000)], "motorcycle");
    expect(r.lines[0]?.rate).toBe("24p");
    expect(r.pence).toBe(12000 * 24);
  });

  it("rounds claimed miles to one decimal place", () => {
    expect(claimMiles(METRES_PER_MILE * 3.26)).toBe(3.3);
    expect(claimMiles(-5)).toBe(0);
  });
});

describe("mileageCsv", () => {
  it("writes the claim columns and a total", () => {
    const r = mileageReport(
      [journey("2025-05-01T08:00:00Z", 10, true, { fromName: "Home", toName: "Office, Unit 2", purpose: 'Client "A" visit' })],
      "car",
    );
    expect(mileageCsv(r).split("\r\n")).toEqual([
      "Date,From,To,Miles,Purpose,Rate,Amount (£)",
      '2025-05-01,Home,"Office, Unit 2",10.0,"Client ""A"" visit",45p,4.50',
      "Total,,,10.0,,,4.50",
      "",
    ]);
  });

  it("stops spreadsheets running a cell as a formula", () => {
    const r = mileageReport([journey("2025-05-01T08:00:00Z", 1, true, { purpose: "=HYPERLINK(1)" })], "car");
    expect(mileageCsv(r)).toContain("'=HYPERLINK(1)");
  });
});

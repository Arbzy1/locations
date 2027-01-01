import { describe, expect, it } from "vitest";
import {
  claimMiles,
  METRES_PER_MILE,
  mileageClaimHtml,
  mileageCsv,
  mileageDestinations,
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
      2025,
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
      2025,
    );
    expect(r.lines.map((l) => l.rate)).toEqual(["45p", "45p/25p"]);
    // 9,950 at 45p, then 50 at 45p and 50 at 25p.
    expect(r.milesAtFirst).toBe(10000);
    expect(r.milesAt25).toBe(50);
    expect(r.pence).toBe(10000 * 45 + 50 * 25);
    expect(r.milesLeftAtHigherRate).toBe(0);
  });

  it("pays 55p from 2026/27, then 25p", () => {
    const r = mileageReport([journey("2026-04-06T08:00:00Z", 9950), journey("2026-05-01T08:00:00Z", 100), journey("2026-05-02T08:00:00Z", 1)], "car", 2026);
    expect(r.lines.map((l) => l.rate)).toEqual(["55p", "55p/25p", "25p"]);
    expect(r.pence).toBe(10000 * 55 + 51 * 25);
    const doc = mileageClaimHtml(r, { taxYearLabel: "2026/27", vehicle: "car", generatedOn: "1 Jan 2027" });
    expect(doc).toContain("Car or van (55p a mile, 25p after 10,000)");
    expect(doc).toContain("Miles at 55p");
    expect(doc).not.toContain("45p");
  });

  it("pays motorcycles 24p a mile with no threshold", () => {
    const r = mileageReport([journey("2025-05-01T08:00:00Z", 12000)], "motorcycle", 2025);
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
      2025,
    );
    expect(mileageCsv(r).split("\r\n")).toEqual([
      "Date,From,To,Miles,Purpose,Rate,Amount (£)",
      '2025-05-01,Home,"Office, Unit 2",10.0,"Client ""A"" visit",45p,4.50',
      "Total,,,10.0,,,4.50",
      "",
    ]);
  });

  it("stops spreadsheets running a cell as a formula", () => {
    const r = mileageReport([journey("2025-05-01T08:00:00Z", 1, true, { purpose: "=HYPERLINK(1)" })], "car", 2025);
    expect(mileageCsv(r)).toContain("'=HYPERLINK(1)");
  });
});

describe("mileageDestinations", () => {
  const trip = (start: string, from: string, to: string, miles = 10, business = false) => ({
    start,
    distanceMeters: miles * METRES_PER_MILE,
    business,
    fromKey: from,
    fromName: from === "home" ? "Home" : `Place ${from}`,
    toKey: to,
    toName: to === "home" ? "Home" : `Place ${to}`,
  });

  it("groups journeys by the place that is not home, most visited first", () => {
    const out = mileageDestinations(
      [
        trip("2025-05-01T08:00:00Z", "home", "a"),
        trip("2025-05-01T17:00:00Z", "a", "home"),
        trip("2025-05-02T08:00:00Z", "home", "b", 5, true),
        trip("2025-05-03T08:00:00Z", "home", "a"),
      ],
      { homeKey: "home" },
    );
    expect(out.map((d) => [d.key, d.starts.length, d.miles, d.business])).toEqual([
      ["a", 3, 30, 0],
      ["b", 1, 5, 1],
    ]);
    expect(out[0].name).toBe("Place a");
  });

  it("skips journeys without a known place and respects the limit", () => {
    const out = mileageDestinations(
      [trip("2025-05-01T08:00:00Z", "home", ""), trip("2025-05-02T08:00:00Z", "x", "y"), trip("2025-05-03T08:00:00Z", "x", "z")],
      { homeKey: "home", limit: 1 },
    );
    expect(out).toHaveLength(1);
  });
});

describe("mileageClaimHtml", () => {
  const report = mileageReport(
    [
      journey("2025-05-01T08:00:00Z", 12.3, true, { fromName: "Home", toName: "<Client> & Co", purpose: "Site visit" }),
      journey("2025-05-02T08:00:00Z", 4, true, { fromName: "Home", toName: "Supplier" }),
    ],
    "car",
    2025,
  );
  const doc = mileageClaimHtml(report, {
    taxYearLabel: "2025/26",
    vehicle: "car",
    name: "A Person",
    registration: "ab12 cde",
    generatedOn: "10 Dec 2026",
    timeOf: (s) => s.slice(11, 16),
  });

  it("lists every business journey with totals and the HMRC bands", () => {
    expect(doc).toContain("Business mileage log");
    expect(doc).toContain("2025/26");
    expect(doc).toContain("AB12 CDE");
    expect(doc).toContain("Site visit");
    expect(doc).toContain("08:00");
    expect(doc).toContain("Miles at 45p");
    expect(doc).toContain("16.3");
    expect(doc).toContain("£7.34");
  });

  it("escapes place names and flags journeys without a purpose", () => {
    expect(doc).toContain("&#60;Client&#62; &#38; Co");
    expect(doc).not.toContain("<Client>");
    expect(doc).toContain("1 journey has no purpose yet");
  });
});

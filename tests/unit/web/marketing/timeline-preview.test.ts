import { describe, expect, it } from "vitest";
import type { ActivityDraft, VisitDraft } from "@locations/db/pure";
import { timelinePreview } from "../../../../apps/web/src/lib/marketing/timeline-preview";

const visit = (date: string, lat: number, lon: number, over: Partial<VisitDraft> = {}): VisitDraft => ({
  start: `${date}T09:00:00Z`,
  end: `${date}T10:00:00Z`,
  date,
  lat,
  lon,
  cluster: `${lat},${lon}`,
  semanticType: "Unknown",
  placeId: null,
  durationMinutes: 60,
  fixLat: null,
  fixLon: null,
  fixCount: null,
  placeKey: `c:${lat},${lon}`,
  googleName: null,
  ...over,
});
const trip = (date: string, mode: string, miles: number): ActivityDraft => ({
  start: `${date}T08:00:00Z`,
  end: `${date}T08:30:00Z`,
  date,
  startLat: 10,
  startLon: 20,
  endLat: 10.1,
  endLon: 20.1,
  mode,
  distanceMeters: miles * 1609.344,
  durationMinutes: 30,
  path: null,
});

describe("timelinePreview", () => {
  const p = timelinePreview(
    [
      visit("2024-12-31", 10, 20, { semanticType: "INFERRED_HOME" }),
      visit("2025-01-01", 10, 20, { semanticType: "INFERRED_HOME" }),
      visit("2025-01-02", 10.5, 20.5, { googleName: "Searched Address, Example Cafe" }),
      visit("2025-01-02", 11, 21, { semanticType: "Aliased Location" }),
    ],
    [trip("2025-01-01", "car", 10), trip("2025-01-02", "walking", 1), trip("2025-01-02", "car", 5)],
  );

  it("counts the range, days, visits, journeys and miles", () => {
    expect([p.first, p.last, p.days, p.visits, p.journeys, p.miles]).toEqual(["2024-12-31", "2025-01-02", 3, 4, 3, 16]);
    expect(p.years).toEqual([
      { year: "2024", days: 1 },
      { year: "2025", days: 2 },
    ]);
    expect(p.modes[0]).toEqual({ mode: "car", journeys: 2, miles: 15 });
  });

  it("names places without Google's how-it-knows labels, most visited first", () => {
    expect(p.places.map((pl) => [pl.name, pl.visits])).toEqual([
      ["Home", 2],
      ["Example Cafe", 1],
      ["", 1],
    ]);
  });

  it("merges map spots to about 100 m with a visit count", () => {
    expect(p.spots[0]).toEqual([20, 10, 2]);
    expect(p.spots).toHaveLength(3);
  });
});

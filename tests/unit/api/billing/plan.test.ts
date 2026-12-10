import { describe, expect, it } from "vitest";
import { proFeatureFor } from "@locations/api/plan";

describe("proFeatureFor", () => {
  it("names the Pro feature a request uses", () => {
    expect(proFeatureFor("get", "/api/mileage")).toBe("mileage");
    expect(proFeatureFor("POST", "/api/brim/fill-ups")).toBe("garage");
    expect(proFeatureFor("GET", "/api/export/geojson")).toBe("gps-export");
  });

  it("leaves reading, deleting and the free exports alone", () => {
    expect(proFeatureFor("GET", "/api/export/csv")).toBeNull();
    expect(proFeatureFor("GET", "/api/brim/vehicles")).toBeNull();
    expect(proFeatureFor("DELETE", "/api/brim/vehicles/1")).toBeNull();
    expect(proFeatureFor("POST", "/api/account/export-pack")).toBeNull();
    expect(proFeatureFor("POST", "/api/import/start")).toBeNull();
  });
});

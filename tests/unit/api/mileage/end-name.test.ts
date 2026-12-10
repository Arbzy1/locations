import { describe, expect, it } from "vitest";
import { makeCoordPlaceKey } from "@locations/db";
import { endName } from "../../../../apps/api/src/mileage";

const at = { lat: 10.5, lon: 20.25 };
const geocode = { address: { road: "Example Road" }, raw: { address: { road: "Example Road" }, lat: "10.5", lon: "20.25" } };
const cache = new Map<string, unknown>([[makeCoordPlaceKey(at.lat, at.lon), geocode]]);
const end = (over: Partial<Parameters<typeof endName>[0]>) => ({ label: null, google: null, type: null, lat: null, lon: null, ...over });

describe("mileage journey end names", () => {
  it("prefers your label, then Google's name without its prefix", () => {
    expect(endName(end({ label: "Client office", google: "Somewhere" }), cache)).toBe("Client office");
    expect(endName(end({ google: "Aliased Location, Depot" }), cache)).toBe("Depot");
  });

  it("names Home and Work before a street", () => {
    expect(endName(end({ type: "INFERRED_HOME", ...at }), cache)).toBe("Home");
    expect(endName(end({ type: "Work", ...at }), cache)).toBe("Work");
  });

  it("uses the cached street, never Google's how-it-knows type", () => {
    expect(endName(end({ type: "Aliased Location", ...at }), cache)).toBe("Example Road");
    expect(endName(end({ type: "Searched Address", lat: 1, lon: 1 }), cache)).toBeNull();
  });
});

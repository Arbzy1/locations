import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { TOLL_CATALOGUE, ZONE_CATALOGUE } from "@locations/brim/shared/zones/catalogue.js";
import { schemeToGeoJsonFeature } from "@locations/brim/shared/zones/geojson.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function loadGeoJsonMap(relDir: string) {
  const dir = join(root, relDir);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".geojson"))
    .sort();
  return files.map((file) => JSON.parse(readFileSync(join(dir, file), "utf8")));
}

describe("zone and toll GeoJSON sync", () => {
  it("keeps data/brim/zones/*.geojson in exact sync with ZONE_CATALOGUE and valid dates", () => {
    const features = loadGeoJsonMap("data/brim/zones");
    expect(features.length).toBe(ZONE_CATALOGUE.length);
    for (const scheme of ZONE_CATALOGUE) {
      const expected = schemeToGeoJsonFeature(scheme);
      const actual = features.find((f) => f.properties?.id === scheme.id);
      expect(actual, scheme.id).toEqual(expected);
      expect(ISO_DATE_RE.test(scheme.verifiedOn), `${scheme.id}.verifiedOn`).toBe(true);
      expect(scheme.sourceUrl, `${scheme.id}.sourceUrl`).toMatch(/^https:\/\//);
    }
  });

  it("keeps data/brim/tolls/*.geojson in exact sync with TOLL_CATALOGUE and valid dates", () => {
    const features = loadGeoJsonMap("data/brim/tolls");
    expect(features.length).toBe(TOLL_CATALOGUE.length);
    for (const scheme of TOLL_CATALOGUE) {
      const expected = schemeToGeoJsonFeature(scheme);
      const actual = features.find((f) => f.properties?.id === scheme.id);
      expect(actual, scheme.id).toEqual(expected);
      expect(ISO_DATE_RE.test(scheme.verifiedOn), `${scheme.id}.verifiedOn`).toBe(true);
      expect(scheme.sourceUrl, `${scheme.id}.sourceUrl`).toMatch(/^https:\/\//);
    }
  });
});

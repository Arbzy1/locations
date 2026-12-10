/**
 * Which requests need Locations Pro once billing is switched on. Free accounts import
 * one Timeline source and use every view; Pro adds the features listed here. Reading
 * and deleting what you already saved always stays free, and so does the full data
 * export (it is your right to your data).
 */
export type ProFeature = "garage" | "mileage" | "gps-export";

export const PRO_FEATURE_NAMES: Record<ProFeature, string> = {
  garage: "Saving cars, fill-ups and journey costs",
  mileage: "The business mileage log",
  "gps-export": "GPX and GeoJSON exports",
};

const RULES: Array<{ method: string; path: RegExp; feature: ProFeature }> = [
  { method: "POST", path: /^\/api\/brim\/vehicles$/, feature: "garage" },
  { method: "POST", path: /^\/api\/brim\/fill-ups$/, feature: "garage" },
  { method: "POST", path: /^\/api\/brim\/journeys$/, feature: "garage" },
  { method: "GET", path: /^\/api\/mileage$/, feature: "mileage" },
  { method: "POST", path: /^\/api\/mileage\/mark$/, feature: "mileage" },
  { method: "GET", path: /^\/api\/export\/(gpx|geojson)$/, feature: "gps-export" },
];

/** The Pro feature a request uses, or null when it is free. */
export function proFeatureFor(method: string, path: string): ProFeature | null {
  const m = method.toUpperCase();
  return RULES.find((r) => r.method === m && r.path.test(path))?.feature ?? null;
}

export function proRequiredMessage(feature: ProFeature): string {
  return `${PRO_FEATURE_NAMES[feature]} is part of Locations Pro. Upgrade in Settings → Billing.`;
}

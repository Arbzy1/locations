#!/usr/bin/env node
/**
 * Quantise the shipped boundary files in apps/web/public/geo (issue #107).
 *
 * UK files go from 4 decimal places to 3 (about 100 m, inside the 3 km
 * coast snap in area-stats.ts). Countries and cities stay at 3: rounding
 * countries to 2 was measured to flip border/coast points on a synthetic
 * grid sample, and identical area results matter more than the extra
 * bytes. The unused `iso2` country property is dropped. Consecutive duplicate
 * ring points created by rounding are dropped, and output is minified.
 * Idempotent: running it again changes nothing. Prints raw and gzip sizes
 * before and after. Licences and attribution live in geo/README.md and are
 * untouched.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const geoDir = join(dirname(fileURLToPath(import.meta.url)), "../../apps/web/public/geo");

const FILES = [
  { name: "countries.json", dp: 3, kind: "boundary" },
  { name: "cities.json", dp: 3, kind: "cities" },
  { name: "uk-nations.json", dp: 3, kind: "boundary" },
  { name: "uk-counties.json", dp: 3, kind: "boundary" },
  { name: "uk-councils.json", dp: 3, kind: "boundary" },
];

const round = (value, dp) => {
  const factor = 10 ** dp;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded; // avoid -0
};

function quantiseRing(ring, dp) {
  const out = [];
  for (const [x, y] of ring) {
    const point = [round(x, dp), round(y, dp)];
    const last = out[out.length - 1];
    if (!last || last[0] !== point[0] || last[1] !== point[1]) out.push(point);
  }
  // Keep rings closed after de-duplication.
  if (out.length > 1) {
    const [first, last] = [out[0], out[out.length - 1]];
    if (first[0] !== last[0] || first[1] !== last[1]) out.push([...first]);
  }
  return out;
}

function quantiseBoundary(data, dp) {
  for (const feature of data.features ?? []) {
    if (feature.properties) delete feature.properties.iso2;
    const geometry = feature.geometry;
    if (!geometry) continue;
    if (geometry.type === "Polygon") {
      geometry.coordinates = geometry.coordinates.map((ring) => quantiseRing(ring, dp));
    } else if (geometry.type === "MultiPolygon") {
      geometry.coordinates = geometry.coordinates.map((poly) =>
        poly.map((ring) => quantiseRing(ring, dp)),
      );
    }
  }
  return data;
}

function quantiseCities(rows, dp) {
  // [name, country, lat, lon, population]
  return rows.map(([name, country, lat, lon, population]) => [
    name,
    country,
    round(lat, dp),
    round(lon, dp),
    population,
  ]);
}

let totalBefore = 0;
let totalAfter = 0;
let gzipBefore = 0;
let gzipAfter = 0;
for (const { name, dp, kind } of FILES) {
  const path = join(geoDir, name);
  const before = readFileSync(path);
  const data = JSON.parse(before.toString("utf8"));
  const quantised = kind === "cities" ? quantiseCities(data, dp) : quantiseBoundary(data, dp);
  const after = Buffer.from(JSON.stringify(quantised));
  writeFileSync(path, after);
  const gzBefore = gzipSync(before, { level: 9 }).length;
  const gzAfter = gzipSync(after, { level: 9 }).length;
  totalBefore += before.length;
  totalAfter += after.length;
  gzipBefore += gzBefore;
  gzipAfter += gzAfter;
  console.log(
    `${name}: raw ${before.length} -> ${after.length}, gzip ${gzBefore} -> ${gzAfter} (${dp}dp)`,
  );
}
console.log(`total: raw ${totalBefore} -> ${totalAfter}, gzip ${gzipBefore} -> ${gzipAfter}`);

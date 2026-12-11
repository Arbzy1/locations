/**
 * "Explored" squares, as in fog-of-war maps: the world split into squares of about
 * 1.1 km a side, and every square you stayed in, started or ended a journey in, or
 * passed through on a GPS track counts once. Pure, so it can be tested.
 */
import type { AreaPoint, BriefPoint, Region } from './area-stats';

/** Square height in degrees of latitude (about 1.1 km). */
export const CELL_DEG = 0.01;
const KM_PER_DEG = 111.32;

/** One explored square: [south, west, north, east] in degrees. */
export type Square = [number, number, number, number];

export type Explored = {
  squares: Square[];
  /** Area covered, in km² (each square is about 1.24 km² wherever it is). */
  km2: number;
};

/** Squares keep the same ground width away from the equator, so they stay square. */
function squareFor(lat: number, lon: number): { key: string; square: Square } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 89.9) return null;
  const row = Math.floor(lat / CELL_DEG);
  const south = row * CELL_DEG;
  const mid = south + CELL_DEG / 2;
  const width = CELL_DEG / Math.max(0.02, Math.cos((mid * Math.PI) / 180));
  const col = Math.floor(lon / width);
  const west = col * width;
  return { key: `${row}:${col}`, square: [south, west, south + CELL_DEG, west + width] };
}

export function exploredSquares(
  points: readonly AreaPoint[],
  ends: readonly BriefPoint[] = [],
  passes: readonly BriefPoint[] = [],
): Explored {
  const seen = new Map<string, Square>();
  const add = (lat: number, lon: number) => {
    const hit = squareFor(lat, lon);
    if (hit && !seen.has(hit.key)) seen.set(hit.key, hit.square);
  };
  for (const p of points) add(p[0], p[1]);
  for (const p of ends) add(p[0], p[1]);
  for (const p of passes) add(p[0], p[1]);
  const side = CELL_DEG * KM_PER_DEG;
  return { squares: [...seen.values()], km2: Math.round(seen.size * side * side) };
}

export type ContinentProgress = { continent: string; total: number; been: number; passed: number };

/** Countries and territories per continent, and how many you have been to or passed through. */
export function continentProgress(
  countries: readonly Region[],
  been: ReadonlySet<string>,
  passed: ReadonlySet<string>,
): ContinentProgress[] {
  const rows = new Map<string, ContinentProgress>();
  for (const c of countries) {
    const continent = c.extra || '';
    if (!continent || continent.startsWith('Seven seas')) continue;
    let row = rows.get(continent);
    if (!row) rows.set(continent, (row = { continent, total: 0, been: 0, passed: 0 }));
    row.total += 1;
    if (been.has(c.code)) row.been += 1;
    else if (passed.has(c.code)) row.passed += 1;
  }
  return [...rows.values()].sort((a, b) => b.been - a.been || b.passed - a.passed || a.continent.localeCompare(b.continent));
}

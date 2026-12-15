/**
 * Counts the countries, UK nations, counties, councils, London boroughs and cities a
 * history touches, by matching visit points against boundary files shipped with the
 * app (Natural Earth and ONS, see public/geo/README.md). Pure, so it runs the same
 * for everyone and can be tested.
 */

/** [lat, lon, visits, days, minutes, first date] from /api/areas/points. */
export type AreaPoint = readonly [number, number, number, number, number, string];
/** [lat, lon, count, first date]: a journey start/end, or a GPS fix cell along a journey. */
export type BriefPoint = readonly [number, number, number, string];

type Ring = number[][];
type Geometry = { type: 'Polygon'; coordinates: Ring[] } | { type: 'MultiPolygon'; coordinates: Ring[][] };
export type BoundaryFile = {
  features: Array<{ properties: Record<string, string | null>; geometry: Geometry | null }>;
};
/** [name, country, lat, lon, population] */
export type CityRow = [string, string, number, number, number];

export type Region = { code: string; name: string; extra?: string; bbox: [number, number, number, number]; polygons: Ring[][] };

/** Rough UK bounding box: UK shapes are only tried (and only downloaded) inside it. */
export function inUkBox(lat: number, lon: number): boolean {
  return lat > 49.8 && lat < 61 && lon > -8.7 && lon < 2;
}

/**
 * Whether a history touches the UK box at all. When it does not, the UK
 * boundary files (nations, counties, councils) are never fetched.
 */
export function hasUkPoints(
  points: readonly AreaPoint[],
  extra: { ends?: readonly BriefPoint[]; passes?: readonly BriefPoint[] } = {},
): boolean {
  return (
    points.some((p) => inUkBox(p[0], p[1])) ||
    (extra.ends ?? []).some((p) => inUkBox(p[0], p[1])) ||
    (extra.passes ?? []).some((p) => inUkBox(p[0], p[1]))
  );
}

export function indexBoundaries(file: BoundaryFile, extraKey?: string): Region[] {
  const out: Region[] = [];
  for (const f of file.features) {
    if (!f.geometry) continue;
    const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const poly of polygons) {
      for (const [x, y] of poly[0] ?? []) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    const p = f.properties;
    out.push({
      code: String(p.code ?? p.name ?? ''),
      name: String(p.name ?? p.code ?? ''),
      extra: extraKey ? String(p[extraKey] ?? '') : undefined,
      bbox: [minX, minY, maxX, maxY],
      polygons,
    });
  }
  return out;
}

function inRing(ring: Ring, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inRegion(r: Region, x: number, y: number): boolean {
  for (const poly of r.polygons) {
    if (!inRing(poly[0], x, y)) continue;
    if (poly.slice(1).some((hole) => inRing(hole, x, y))) continue;
    return true;
  }
  return false;
}

const KM_PER_DEG = 111.32;
function km(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dx = (lon2 - lon1) * Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
  return Math.hypot(dx, lat2 - lat1) * KM_PER_DEG;
}

/** Distance from a point to an outline edge, in km (flat-earth, fine at these scales). */
function segmentKm(lat: number, lon: number, a: number[], b: number[], padLat: number, padLon: number): number {
  if (
    (a[1] < lat - padLat && b[1] < lat - padLat) ||
    (a[1] > lat + padLat && b[1] > lat + padLat) ||
    (a[0] < lon - padLon && b[0] < lon - padLon) ||
    (a[0] > lon + padLon && b[0] > lon + padLon)
  ) {
    return Infinity;
  }
  const k = Math.cos((lat * Math.PI) / 180);
  const ax = (a[0] - lon) * k;
  const ay = a[1] - lat;
  const bx = (b[0] - lon) * k;
  const by = b[1] - lat;
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy) * KM_PER_DEG;
}

/**
 * The region containing a point. Simplified coastlines can leave a seaside stay just
 * outside every shape, so within `coastKm` the nearest boundary vertex wins.
 */
export function locate(regions: Region[], lat: number, lon: number, coastKm = 0): Region | null {
  for (const r of regions) {
    const [x0, y0, x1, y1] = r.bbox;
    if (lon >= x0 && lon <= x1 && lat >= y0 && lat <= y1 && inRegion(r, lon, lat)) return r;
  }
  if (!coastKm) return null;
  // Nothing contains it: try the nearest outline vertex close by.
  const padLat = coastKm / KM_PER_DEG;
  const padLon = padLat / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  let best: Region | null = null;
  let bestKm = coastKm;
  for (const r of regions) {
    const [x0, y0, x1, y1] = r.bbox;
    if (lon < x0 - padLon || lon > x1 + padLon || lat < y0 - padLat || lat > y1 + padLat) continue;
    for (const poly of r.polygons) {
      const ring = poly[0];
      for (let i = 1; i < ring.length; i++) {
        const d = segmentKm(lat, lon, ring[i - 1], ring[i], padLat, padLon);
        if (d < bestKm) {
          bestKm = d;
          best = r;
        }
      }
    }
  }
  return best;
}

/** A city counts within a radius that grows with its size: 3 km for a town, ~20 km for a megacity. */
export function cityRadiusKm(population: number): number {
  return Math.min(20, Math.max(3, 2 + 6 * Math.sqrt(population / 1_000_000)));
}

export function nearestCity(cities: CityRow[], lat: number, lon: number): CityRow | null {
  let best: CityRow | null = null;
  let bestScore = Infinity;
  for (const c of cities) {
    if (Math.abs(c[2] - lat) > 0.25 || Math.abs(c[3] - lon) > 0.4) continue;
    const d = km(lat, lon, c[2], c[3]);
    const r = cityRadiusKm(c[4]);
    if (d > r) continue;
    // Prefer the city whose centre is relatively closest, so a suburb goes to its city.
    const score = d / r;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

export type AreaTally = {
  code: string;
  name: string;
  extra?: string;
  visits: number;
  minutes: number;
  /** Journeys that started or ended here. */
  journeys: number;
  first: string;
};

/** Map cells inside one area, so its days can be looked up (POST /api/areas/days). */
export type AreaCells = { stays: [number, number][]; passes: [number, number][] };

type Hit = { visits: number; minutes: number; journeys: number; first: string };

function tally(map: Map<string, AreaTally>, key: string, name: string, extra: string | undefined, h: Hit) {
  const t = map.get(key);
  if (t) {
    t.visits += h.visits;
    t.minutes += h.minutes;
    t.journeys += h.journeys;
    if (h.first < t.first) t.first = h.first;
  } else {
    map.set(key, { code: key, name, extra, ...h });
  }
}

export type AreaLayers = {
  countries: Region[];
  nations: Region[];
  counties: Region[];
  councils: Region[];
  cities: CityRow[];
};

export type Extreme = { lat: number; lon: number; first: string; area: string };

export type AreaStats = {
  countries: AreaTally[];
  continents: string[];
  cities: AreaTally[];
  nations: AreaTally[];
  counties: AreaTally[];
  councils: AreaTally[];
  boroughs: AreaTally[];
  /** Every London borough (codes E09…), visited or not, for the checklist. */
  allBoroughs: { code: string; name: string }[];
  /** Every UK city in the cities file (100k+ people), largest first, for the checklist. */
  allUkCities: { code: string; name: string }[];
  extremes: { north: Extreme; south: Extreme; east: Extreme; west: Extreme } | null;
  /** Areas only passed through on a journey's GPS track (not flights), not stayed in. */
  passed: { countries: AreaTally[]; cities: AreaTally[]; councils: AreaTally[]; boroughs: AreaTally[] };
  /** Map cells per area code (countries, cities, councils), for the days list. */
  cells: Map<string, AreaCells>;
  /** New areas first visited each year. */
  byYear: { year: string; countries: number; cities: number; councils: number }[];
};

const byVisits = (m: Map<string, AreaTally>) => [...m.values()].sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name));

export function computeAreaStats(
  points: readonly AreaPoint[],
  layers: AreaLayers,
  extra: { ends?: readonly BriefPoint[]; passes?: readonly BriefPoint[] } = {},
): AreaStats {
  const countries = new Map<string, AreaTally>();
  const cities = new Map<string, AreaTally>();
  const nations = new Map<string, AreaTally>();
  const counties = new Map<string, AreaTally>();
  const councils = new Map<string, AreaTally>();
  const continents = new Set<string>();
  const label = new Map<AreaPoint, string>();

  const cells = new Map<string, AreaCells>();
  const cell = (code: string, kind: keyof AreaCells, lat: number, lon: number) => {
    let c = cells.get(code);
    if (!c) cells.set(code, (c = { stays: [], passes: [] }));
    c[kind].push([lat, lon]);
  };

  /** Stays and journey ends: you were here. */
  const visit = (lat: number, lon: number, h: Hit): string => {
    const country = locate(layers.countries, lat, lon, 15);
    if (country) {
      tally(countries, country.code, country.name, country.extra, h);
      cell(country.code, 'stays', lat, lon);
      if (country.extra) continents.add(country.extra);
    }
    const city = nearestCity(layers.cities, lat, lon);
    if (city) {
      const code = `${city[0]}|${city[1]}`;
      tally(cities, code, city[0], city[1], h);
      cell(code, 'stays', lat, lon);
    }
    let area = city?.[0] ?? country?.name ?? '';
    if (inUkBox(lat, lon)) {
      const nation = locate(layers.nations, lat, lon, 3);
      if (nation) tally(nations, nation.code, nation.name, undefined, h);
      const county = locate(layers.counties, lat, lon, 3);
      // London boroughs are counted on their own; as a county they are Greater London.
      if (county) {
        if (county.code.startsWith('E09')) tally(counties, 'greater-london', 'Greater London', undefined, h);
        else tally(counties, county.code, county.name, undefined, h);
      }
      const council = locate(layers.councils, lat, lon, 3);
      if (council) {
        tally(councils, council.code, council.name, undefined, h);
        cell(council.code, 'stays', lat, lon);
        area = council.name;
      }
    }
    return area;
  };

  for (const p of points) {
    label.set(p, visit(p[0], p[1], { visits: p[2], minutes: p[4], journeys: 0, first: p[5] }));
  }
  for (const e of extra.ends ?? []) visit(e[0], e[1], { visits: 0, minutes: 0, journeys: e[2], first: e[3] });

  // GPS tracks: only inside shapes (no coast allowance), and never counted as visits.
  const passedCountries = new Map<string, AreaTally>();
  const passedCities = new Map<string, AreaTally>();
  const passedCouncils = new Map<string, AreaTally>();
  for (const [lat, lon, , first] of extra.passes ?? []) {
    const h: Hit = { visits: 0, minutes: 0, journeys: 0, first };
    const country = locate(layers.countries, lat, lon);
    if (country) {
      cell(country.code, 'passes', lat, lon);
      if (!countries.has(country.code)) tally(passedCountries, country.code, country.name, country.extra, h);
    }
    const city = nearestCity(layers.cities, lat, lon);
    if (city) {
      const code = `${city[0]}|${city[1]}`;
      cell(code, 'passes', lat, lon);
      if (!cities.has(code)) tally(passedCities, code, city[0], city[1], h);
    }
    if (inUkBox(lat, lon)) {
      const council = locate(layers.councils, lat, lon);
      if (council) {
        cell(council.code, 'passes', lat, lon);
        if (!councils.has(council.code)) tally(passedCouncils, council.code, council.name, undefined, h);
      }
    }
  }
  const byName = (m: Map<string, AreaTally>) => [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  const passedCouncilList = byName(passedCouncils);

  let extremes: AreaStats['extremes'] = null;
  if (points.length) {
    const pickBy = (f: (p: AreaPoint) => number) => points.reduce((best, p) => (f(p) > f(best) ? p : best));
    const ext = (p: AreaPoint): Extreme => ({ lat: p[0], lon: p[1], first: p[5], area: label.get(p) ?? '' });
    extremes = {
      north: ext(pickBy((p) => p[0])),
      south: ext(pickBy((p) => -p[0])),
      east: ext(pickBy((p) => p[1])),
      west: ext(pickBy((p) => -p[1])),
    };
  }

  const years = new Map<string, { countries: number; cities: number; councils: number }>();
  const bump = (list: AreaTally[], key: 'countries' | 'cities' | 'councils') => {
    for (const t of list) {
      const y = t.first.slice(0, 4);
      const row = years.get(y) ?? { countries: 0, cities: 0, councils: 0 };
      row[key] += 1;
      years.set(y, row);
    }
  };
  const countryList = byVisits(countries);
  const cityList = byVisits(cities);
  const councilList = byVisits(councils);
  bump(countryList, 'countries');
  bump(cityList, 'cities');
  bump(councilList, 'councils');

  return {
    countries: countryList,
    continents: [...continents].sort(),
    cities: cityList,
    nations: byVisits(nations),
    counties: byVisits(counties),
    councils: councilList,
    boroughs: councilList.filter((c) => c.code.startsWith('E09')),
    allBoroughs: layers.councils
      .filter((c) => c.code.startsWith('E09'))
      .map((c) => ({ code: c.code, name: c.name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    allUkCities: layers.cities
      .filter((c) => c[1] === 'United Kingdom')
      .sort((a, b) => b[4] - a[4])
      .map((c) => ({ code: `${c[0]}|${c[1]}`, name: c[0] })),
    extremes,
    passed: {
      countries: byName(passedCountries),
      cities: byName(passedCities),
      councils: passedCouncilList,
      boroughs: passedCouncilList.filter((c) => c.code.startsWith('E09')),
    },
    cells,
    byYear: [...years.entries()].map(([year, v]) => ({ year, ...v })).sort((a, b) => b.year.localeCompare(a.year)),
  };
}

/** "3 days there", "passed through on 2 days", or "3 days there, passed through on 1 more". */
export function areaDaysSummary(stayed: number, passedOnly: number): string {
  const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
  if (!stayed) return `passed through on ${days(passedOnly)}`;
  return passedOnly ? `${days(stayed)} there, passed through on ${passedOnly} more` : `${days(stayed)} there`;
}

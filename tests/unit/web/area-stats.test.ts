import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cityRadiusKm,
  computeAreaStats,
  hasUkPoints,
  indexBoundaries,
  locate,
  nearestCity,
  type AreaPoint,
  type BoundaryFile,
  type CityRow,
} from '@locations/web/lib/explorer/area-stats';

const square = (code: string, name: string, x0: number, y0: number, x1: number, y1: number, extra: Record<string, string> = {}) => ({
  properties: { code, name, ...extra },
  geometry: { type: 'Polygon' as const, coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] },
});
const file = (...features: ReturnType<typeof square>[]): BoundaryFile => ({ features });

describe('locate', () => {
  const regions = indexBoundaries(file(square('A', 'Alpha', 0, 0, 1, 1), square('B', 'Beta', 2, 0, 3, 1)));

  it('finds the shape containing a point', () => {
    expect(locate(regions, 0.5, 0.5)?.name).toBe('Alpha');
    expect(locate(regions, 0.5, 2.5)?.name).toBe('Beta');
  });

  it('only snaps to a nearby coast when asked', () => {
    expect(locate(regions, 0.5, 1.05)).toBeNull();
    expect(locate(regions, 0.5, 1.05, 10)?.name).toBe('Alpha');
    expect(locate(regions, 0.5, 1.5, 10)).toBeNull();
  });

  it('respects holes', () => {
    const donut = indexBoundaries({
      features: [
        {
          properties: { code: 'D', name: 'Donut' },
          geometry: { type: 'Polygon', coordinates: [[[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]], [[1, 1], [3, 1], [3, 3], [1, 3], [1, 1]]] },
        },
      ],
    });
    expect(locate(donut, 0.5, 0.5)?.name).toBe('Donut');
    expect(locate(donut, 2, 2)).toBeNull();
  });
});

describe('nearestCity', () => {
  const cities: CityRow[] = [
    ['Big', 'Land', 10, 10, 9_000_000],
    ['Small', 'Land', 10, 10.1, 120_000],
  ];
  it('grows the radius with population', () => {
    expect(cityRadiusKm(120_000)).toBeCloseTo(4.08, 2);
    expect(cityRadiusKm(50_000_000)).toBe(20);
  });
  it('picks the relatively closest city', () => {
    expect(nearestCity(cities, 10, 10.09)?.[0]).toBe('Small');
    expect(nearestCity(cities, 10, 9.95)?.[0]).toBe('Big');
    expect(nearestCity(cities, 12, 12)).toBeNull();
  });
});

describe('computeAreaStats', () => {
  const layers = {
    countries: indexBoundaries(file(square('UK', 'United Kingdom', -5, 50, 1, 56, { continent: 'Europe' }), square('FR', 'France', 1.5, 43, 7, 50, { continent: 'Europe' })), 'continent'),
    nations: indexBoundaries(file(square('E92', 'England', -5, 50, 1, 56))),
    counties: indexBoundaries(file(square('E09000001', 'City of London', -0.2, 51.4, 0, 51.6), square('E10', 'Kent', 0, 51, 1, 51.4))),
    councils: indexBoundaries(file(square('E09000001', 'City of London', -0.2, 51.4, 0, 51.6), square('E09000002', 'Barking', 0, 51.4, 0.2, 51.6), square('E07', 'Dover', 0, 51, 1, 51.4))),
    cities: [['Paris', 'France', 48.86, 2.35, 11_000_000]] as CityRow[],
  };
  const points: AreaPoint[] = [
    [51.5, -0.1, 10, 5, 600, '2024-03-01'],
    [51.5, -0.1001, 2, 1, 60, '2023-01-01'],
    [51.2, 0.5, 1, 1, 30, '2025-07-01'],
    [48.86, 2.36, 4, 3, 900, '2025-05-01'],
  ];
  const stats = computeAreaStats(points, layers);

  it('counts countries, continents and cities', () => {
    expect(stats.countries.map((c) => c.name)).toEqual(['United Kingdom', 'France']);
    expect(stats.countries[0]).toMatchObject({ visits: 13, minutes: 690, first: '2023-01-01' });
    expect(stats.continents).toEqual(['Europe']);
    expect(stats.cities.map((c) => c.name)).toEqual(['Paris']);
  });

  it('folds London boroughs into Greater London as a county but lists them as boroughs', () => {
    expect(stats.counties.map((c) => c.name)).toEqual(['Greater London', 'Kent']);
    expect(stats.boroughs.map((b) => b.name)).toEqual(['City of London']);
    expect(stats.allBoroughs.map((b) => b.name)).toEqual(['Barking', 'City of London']);
  });

  it('finds the edges and new areas per year', () => {
    expect(stats.extremes?.south.area).toBe('Paris');
    expect(stats.extremes?.north.area).toBe('City of London');
    expect(stats.byYear).toEqual([
      { year: '2025', countries: 1, cities: 1, councils: 1 },
      { year: '2023', countries: 1, cities: 0, councils: 1 },
    ]);
  });
});

describe('computeAreaStats with journeys', () => {
  const layers = {
    countries: indexBoundaries(file(square('UK', 'United Kingdom', -5, 50, 1, 56, { continent: 'Europe' })), 'continent'),
    nations: indexBoundaries(file(square('E92', 'England', -5, 50, 1, 56))),
    counties: indexBoundaries(file(square('E09000001', 'Centre', -0.2, 51.4, 0, 51.6))),
    councils: indexBoundaries(
      file(
        square('E09000001', 'Centre', -0.2, 51.4, 0, 51.6),
        square('E09000002', 'East', 0, 51.4, 0.2, 51.6),
        square('E09000003', 'West', -0.4, 51.4, -0.2, 51.6),
      ),
    ),
    cities: [] as CityRow[],
  };
  const points: AreaPoint[] = [[51.5, -0.1, 3, 2, 120, '2024-03-01']];
  const stats = computeAreaStats(points, layers, {
    ends: [[51.5, 0.1, 2, '2022-06-01']],
    passes: [
      [51.5, 0.15, 5, '2021-01-01'],
      [51.5, -0.3, 7, '2023-02-02'],
    ],
  });

  it('counts a journey start or end as having been there, without inventing visits', () => {
    expect(stats.boroughs.map((b) => b.name).sort()).toEqual(['Centre', 'East']);
    expect(stats.councils.find((c) => c.name === 'East')).toMatchObject({ visits: 0, minutes: 0, journeys: 2, first: '2022-06-01' });
  });

  it('lists areas only seen on a GPS track as passed through', () => {
    expect(stats.passed.boroughs.map((b) => b.name)).toEqual(['West']);
    expect(stats.passed.countries).toEqual([]);
  });

  it('keeps the map cells of each area for the days list', () => {
    expect(stats.cells.get('E09000002')).toEqual({ stays: [[51.5, 0.1]], passes: [[51.5, 0.15]] });
    expect(stats.cells.get('E09000003')).toEqual({ stays: [], passes: [[51.5, -0.3]] });
  });
});

describe('hasUkPoints (UK boundary files load only when needed)', () => {
  const point = (lat: number, lon: number): AreaPoint => [lat, lon, 1, 1, 10, '2024-01-01'];

  it('is false for a history with no UK-box points', () => {
    expect(hasUkPoints([point(40.7, -74), point(-33.9, 151.2)])).toBe(false);
    expect(hasUkPoints([])).toBe(false);
  });

  it('is true when a stay, journey end or GPS pass touches the UK box', () => {
    expect(hasUkPoints([point(51.5, -0.1)])).toBe(true);
    expect(hasUkPoints([point(40.7, -74)], { ends: [[53.5, -2.2, 1, '2024-01-01']] })).toBe(true);
    expect(hasUkPoints([point(40.7, -74)], { passes: [[55.9, -3.2, 1, '2024-01-01']] })).toBe(true);
  });

  it('stats still compute with empty UK layers (files never fetched)', () => {
    const layers = {
      countries: indexBoundaries(file(square('AAA', 'Alpha', -75, 40, -73, 41))),
      nations: [],
      counties: [],
      councils: [],
      cities: [] as CityRow[],
    };
    const stats = computeAreaStats([point(40.7, -74)], layers);
    expect(stats.countries.map((c) => c.name)).toEqual(['Alpha']);
    expect(stats.councils).toEqual([]);
    expect(stats.allBoroughs).toEqual([]);
  });
});

describe('shipped boundary files stay quantised', () => {
  it('coordinates carry at most 3 decimal places and total size stays in budget', () => {
    const names = ['countries.json', 'cities.json', 'uk-nations.json', 'uk-counties.json', 'uk-councils.json'];
    let total = 0;
    for (const name of names) {
      const raw = readFileSync(resolve(process.cwd(), 'apps/web/public/geo', name), 'utf8');
      total += raw.length;
      // No coordinate-like number with 4+ decimal places anywhere in the file.
      expect(raw.match(/-?\d+\.\d{4,}/g) ?? [], name).toEqual([]);
    }
    // 917,573 bytes after quantising (was 944,964); budget leaves headroom for data updates.
    expect(total).toBeLessThan(930_000);
  });
});

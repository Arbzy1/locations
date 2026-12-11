import { describe, expect, it } from 'vitest';
import { continentProgress, exploredSquares } from '../../../../apps/web/src/lib/explorer/explored';
import type { AreaPoint, BriefPoint, Region } from '../../../../apps/web/src/lib/explorer/area-stats';

const stay = (lat: number, lon: number): AreaPoint => [lat, lon, 1, 1, 60, '2020-01-01'];
const brief = (lat: number, lon: number): BriefPoint => [lat, lon, 1, '2020-01-01'];

describe('explored squares', () => {
  it('counts each square of about 1 km once, from stays, journey ends and tracks', () => {
    const out = exploredSquares(
      [stay(10.001, 20.001), stay(10.002, 20.002)],
      [brief(10.003, 20.003), brief(10.5, 20.5)],
      [brief(-30.25, 140.25)],
    );
    expect(out.squares).toHaveLength(3);
    expect(out.km2).toBe(Math.round(3 * 1.1132 * 1.1132));
  });

  it('keeps squares about 1 km wide away from the equator', () => {
    const [[s, w, n, e]] = exploredSquares([stay(60.004, 5.004)]).squares;
    expect(n - s).toBeCloseTo(0.01, 6);
    expect((e - w) * Math.cos((((s + n) / 2) * Math.PI) / 180)).toBeCloseTo(0.01, 4);
    expect(s).toBeLessThanOrEqual(60.004);
    expect(w).toBeLessThanOrEqual(5.004);
    expect(e).toBeGreaterThan(5.004);
  });

  it('ignores impossible points', () => {
    expect(exploredSquares([stay(Number.NaN, 1), stay(95, 1)]).squares).toHaveLength(0);
  });
});

describe('continent progress', () => {
  const region = (code: string, extra: string): Region => ({ code, name: code, extra, bbox: [0, 0, 1, 1], polygons: [] });
  it('counts been and passed per continent, skipping open sea', () => {
    const rows = continentProgress(
      [region('AAA', 'Europe'), region('BBB', 'Europe'), region('CCC', 'Asia'), region('DDD', 'Seven seas (open ocean)')],
      new Set(['AAA']),
      new Set(['CCC', 'AAA']),
    );
    expect(rows).toEqual([
      { continent: 'Europe', total: 2, been: 1, passed: 0 },
      { continent: 'Asia', total: 1, been: 0, passed: 1 },
    ]);
  });
});

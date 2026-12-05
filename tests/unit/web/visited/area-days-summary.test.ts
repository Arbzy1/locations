import { describe, expect, it } from 'vitest';
import { areaDaysSummary } from '../../../../apps/web/src/lib/explorer/area-stats';

describe('areaDaysSummary', () => {
  it('never says "0 days there"', () => {
    expect(areaDaysSummary(0, 2)).toBe('passed through on 2 days');
    expect(areaDaysSummary(0, 1)).toBe('passed through on 1 day');
    expect(areaDaysSummary(1, 0)).toBe('1 day there');
    expect(areaDaysSummary(3, 1)).toBe('3 days there, passed through on 1 more');
  });
});

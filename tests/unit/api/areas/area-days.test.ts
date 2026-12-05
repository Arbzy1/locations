import { describe, expect, it } from 'vitest';
import { AREA_DAY_CELLS_MAX, checkAreaDayCells } from '../../../../apps/api/src/area-days';

describe('checkAreaDayCells', () => {
  it('accepts lists of [lat, lon]', () => {
    expect(checkAreaDayCells({ stays: [[51.5, -0.1]], passes: [] })).toEqual({ ok: true, value: { stays: [[51.5, -0.1]], passes: [] } });
    expect(checkAreaDayCells({ passes: [['51.5', '0.2']] })).toEqual({ ok: true, value: { stays: [], passes: [[51.5, 0.2]] } });
  });

  it('rejects bad cells and oversized requests', () => {
    expect(checkAreaDayCells(null).ok).toBe(false);
    expect(checkAreaDayCells({ stays: 'x' }).ok).toBe(false);
    expect(checkAreaDayCells({ stays: [[91, 0]] }).ok).toBe(false);
    expect(checkAreaDayCells({ stays: [[1, 2, 3]] }).ok).toBe(false);
    const many = Array.from({ length: AREA_DAY_CELLS_MAX + 1 }, () => [1, 1]);
    expect(checkAreaDayCells({ stays: many }).ok).toBe(false);
  });
});

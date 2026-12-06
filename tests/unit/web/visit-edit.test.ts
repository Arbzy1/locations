import { describe, expect, it } from 'vitest';
import { clockOf, offsetOf, placeChoice, stamp, stayTimes, withClock } from '../../../apps/web/src/lib/explorer/visit-edit';

const START = '2024-06-01T09:30:00.000+01:00';

describe('visit edit helpers', () => {
  it('reads and rewrites the clock time, keeping date and offset', () => {
    expect(clockOf(START)).toBe('09:30');
    expect(offsetOf(START)).toBe('+01:00');
    expect(offsetOf('2024-06-01T09:30:00Z')).toBe('Z');
    expect(withClock(START, '11:15')).toBe('2024-06-01T11:15:00.000+01:00');
    expect(stamp('2024-06-02', '08:00', '-05:00')).toBe('2024-06-02T08:00:00.000-05:00');
  });

  it('puts an end clock before the start clock on the next day', () => {
    const t = stayTimes(START, '2024-06-01T12:00:00.000+01:00', '22:00', '07:00');
    expect(t).toEqual({ start: '2024-06-01T22:00:00.000+01:00', end: '2024-06-02T07:00:00.000+01:00' });
    const same = stayTimes(START, '2024-06-01T12:00:00.000+01:00', '09:00', '10:00');
    expect(same.end).toBe('2024-06-01T10:00:00.000+01:00');
  });

  it('keeps the seconds of a clock that was not changed', () => {
    const start = '2024-06-01T09:30:41.000+01:00';
    const end = '2024-06-01T11:05:12.000+01:00';
    expect(stayTimes(start, end, '09:30', '11:05')).toEqual({ start, end });
    expect(stayTimes(start, end, '09:30', '11:10')).toEqual({ start, end: '2024-06-01T11:10:00.000+01:00' });
    expect(stayTimes(start, end, '10:00', '11:05')).toEqual({ start: '2024-06-01T10:00:00.000+01:00', end });
  });

  it('sends a place key for your places and a point otherwise', () => {
    expect(placeChoice({ cluster: 'g:abc', lat: 1, lon: 2 })).toEqual({ placeKey: 'g:abc' });
    expect(placeChoice({ cluster: 'c:1.000,2.000', lat: 1, lon: 2 })).toEqual({ placeKey: 'c:1.000,2.000' });
    expect(placeChoice({ cluster: '1.0°N 2.0°E', lat: 1, lon: 2 })).toEqual({ lat: 1, lon: 2 });
  });
});

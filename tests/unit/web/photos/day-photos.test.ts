import { describe, expect, it } from 'vitest';
import { photoDays, photosForDay, type LoadedPhoto } from '../../../../apps/web/src/lib/photos/day-photos';

const photo = (id: string, takenLocal: string | null, gps: [number, number] | null = null, offset: string | null = null): LoadedPhoto => ({
  id,
  name: `${id}.jpg`,
  meta: { takenLocal, offset, lat: gps?.[0] ?? null, lon: gps?.[1] ?? null },
  thumb: null,
});

describe('photos for a day', () => {
  const all = [
    photo('b', '2021-06-05T15:00:00'),
    photo('a', '2021-06-05T09:30:00', [10.5, 20.5]),
    photo('c', '2021-06-06T10:00:00', [11, 21]),
    photo('d', '2021-06-05T23:50:00'),
    photo('e', null),
  ];
  const locate = (ms: number) => (ms <= Date.parse('2021-06-05T20:00:00+01:00') ? { lat: 1, lon: 2 } : null);

  it('uses the photo GPS, else the timeline at that moment, in time order', () => {
    const out = photosForDay(all, '2021-06-05', '2021-06-05T08:00:00+01:00', locate);
    expect(out.placed.map((p) => [p.id, p.time, p.placed, p.lat])).toEqual([
      ['a', '09:30', 'gps', 10.5],
      ['b', '15:00', 'timeline', 1],
    ]);
    expect(out.placed[1].timeMs).toBe(Date.parse('2021-06-05T14:00:00Z'));
    expect(out.unplaced).toBe(1);
  });

  it('lists the days that have photos, newest first', () => {
    expect(photoDays(all)).toEqual([
      { date: '2021-06-06', count: 1 },
      { date: '2021-06-05', count: 3 },
    ]);
  });
});

import { describe, expect, it } from 'vitest';
import { isoOffset, photoTimeMs, readPhotoMeta } from '../../../../apps/web/src/lib/photos/exif';
import { heic, jpeg, tiff } from './exif-fixtures';

describe('photo EXIF', () => {
  it('reads date, offset and GPS from a JPEG', () => {
    const m = readPhotoMeta(jpeg(tiff('2021:06:05 14:30:00', '+02:00', { lat: 10.5, lon: -20.25 })));
    expect(m.takenLocal).toBe('2021-06-05T14:30:00');
    expect(m.offset).toBe('+02:00');
    expect(m.lat).toBeCloseTo(10.5, 4);
    expect(m.lon).toBeCloseTo(-20.25, 4);
  });

  it('reads the same from an iPhone-style HEIC', () => {
    const m = readPhotoMeta(heic(tiff('2021:06:05 08:00:01', null, { lat: -33.1, lon: 151.2 })));
    expect(m.takenLocal).toBe('2021-06-05T08:00:01');
    expect(m.offset).toBeNull();
    expect(m.lat).toBeCloseTo(-33.1, 3);
    expect(m.lon).toBeCloseTo(151.2, 3);
  });

  it('copes with no GPS, a 0,0 fix, and files that are not photos', () => {
    expect(readPhotoMeta(jpeg(tiff('2021:06:05 08:00:00', null, null)))).toMatchObject({ lat: null, lon: null });
    expect(readPhotoMeta(jpeg(tiff('2021:06:05 08:00:00', null, { lat: 0, lon: 0 })))).toMatchObject({ lat: null, lon: null });
    expect(readPhotoMeta(new TextEncoder().encode('not a photo at all').buffer)).toEqual({ takenLocal: null, offset: null, lat: null, lon: null });
    expect(readPhotoMeta(new Uint8Array([0xff, 0xd8, 0xff]).buffer).takenLocal).toBeNull();
  });

  it('turns local time into an instant with the photo or day offset', () => {
    const meta = { takenLocal: '2021-06-05T14:30:00', offset: null, lat: null, lon: null };
    expect(photoTimeMs(meta, '+01:00')).toBe(Date.parse('2021-06-05T13:30:00Z'));
    expect(photoTimeMs({ ...meta, offset: '-04:00' }, '+01:00')).toBe(Date.parse('2021-06-05T18:30:00Z'));
    expect(isoOffset('2021-06-05T09:00:00+01:00')).toBe('+01:00');
    expect(isoOffset('2021-06-05T09:00:00Z')).toBe('+00:00');
  });
});

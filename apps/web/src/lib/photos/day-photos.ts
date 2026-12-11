/**
 * Photos picked from the device, matched to the day they were taken and placed on the
 * map: by their own GPS, else where the timeline says you were at that moment. Nothing
 * here is uploaded or saved; it lives in the page until you leave it.
 */
import { isoOffset, photoTimeMs, readPhotoMeta, type PhotoMeta } from './exif';

export type LoadedPhoto = { id: string; name: string; meta: PhotoMeta; thumb: string | null };

export type DayPhoto = {
  id: string;
  name: string;
  /** "HH:MM" local time it was taken. */
  time: string;
  timeMs: number | null;
  lat: number;
  lon: number;
  thumb: string | null;
  placed: 'gps' | 'timeline';
};

export const MAX_PHOTOS = 1000;

/** Photos taken on `date`, placed on the map, in time order. Unplaceable ones are counted. */
export function photosForDay(
  photos: readonly LoadedPhoto[],
  date: string,
  dayStartIso: string | null,
  locate: (ms: number) => { lat: number; lon: number } | null,
): { placed: DayPhoto[]; unplaced: number } {
  const offset = isoOffset(dayStartIso);
  const placed: DayPhoto[] = [];
  let unplaced = 0;
  for (const p of photos) {
    if (!p.meta.takenLocal?.startsWith(date)) continue;
    const timeMs = photoTimeMs(p.meta, offset);
    let where: { lat: number; lon: number } | null = null;
    let how: DayPhoto['placed'] = 'gps';
    if (p.meta.lat !== null && p.meta.lon !== null) where = { lat: p.meta.lat, lon: p.meta.lon };
    else if (timeMs !== null) {
      where = locate(timeMs);
      how = 'timeline';
    }
    if (!where) {
      unplaced += 1;
      continue;
    }
    placed.push({
      id: p.id,
      name: p.name,
      time: p.meta.takenLocal.slice(11, 16),
      timeMs,
      lat: where.lat,
      lon: where.lon,
      thumb: p.thumb,
      placed: how,
    });
  }
  placed.sort((a, b) => a.time.localeCompare(b.time) || a.name.localeCompare(b.name));
  return { placed, unplaced };
}

/** Days (YYYY-MM-DD) that have photos, with counts, newest first. */
export function photoDays(photos: readonly LoadedPhoto[]): { date: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const p of photos) {
    const d = p.meta.takenLocal?.slice(0, 10);
    if (d) counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  return [...counts].map(([date, count]) => ({ date, count })).sort((a, b) => b.date.localeCompare(a.date));
}

/** A small JPEG preview, or null when the browser cannot decode the file (HEIC outside Safari). */
async function thumbnail(file: File): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(file, { resizeWidth: 160, resizeQuality: 'medium' });
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
    bitmap.close();
    return canvas.toDataURL('image/jpeg', 0.75);
  } catch {
    return null;
  }
}

/** Read each file's EXIF and make a preview, one at a time to keep memory low. */
export async function loadPhotos(files: readonly File[], onProgress?: (done: number) => void): Promise<LoadedPhoto[]> {
  const out: LoadedPhoto[] = [];
  let done = 0;
  for (const file of files.slice(0, MAX_PHOTOS)) {
    const meta = readPhotoMeta(await file.arrayBuffer());
    out.push({
      id: `${file.name}:${file.size}:${file.lastModified}`,
      name: file.name,
      meta,
      thumb: meta.takenLocal ? await thumbnail(file) : null,
    });
    onProgress?.(++done);
  }
  return out;
}

/**
 * Reads when and where a photo was taken from its EXIF block, in the browser, so photos
 * never leave the device. Handles JPEG and HEIC/HEIF (iPhone). Only the tags needed are
 * read: DateTimeOriginal, OffsetTimeOriginal and GPS latitude/longitude.
 */

export type PhotoMeta = {
  /** Local wall-clock time the photo was taken, "YYYY-MM-DDTHH:MM:SS", or null. */
  takenLocal: string | null;
  /** UTC offset the camera recorded, "+01:00", or null when the camera did not say. */
  offset: string | null;
  lat: number | null;
  lon: number | null;
};

const EMPTY: PhotoMeta = { takenLocal: null, offset: null, lat: null, lon: null };

const TAG_EXIF_IFD = 0x8769;
const TAG_GPS_IFD = 0x8825;
const TAG_DATETIME = 0x0132;
const TAG_DATETIME_ORIGINAL = 0x9003;
const TAG_OFFSET_ORIGINAL = 0x9011;

/** Parse a TIFF structure (the body of an EXIF block) starting at `start` in `view`. */
export function parseTiff(view: DataView, start: number): PhotoMeta {
  if (start + 8 > view.byteLength) return EMPTY;
  const order = view.getUint16(start);
  const little = order === 0x4949;
  if (!little && order !== 0x4d4d) return EMPTY;
  const u16 = (o: number) => view.getUint16(o, little);
  const u32 = (o: number) => view.getUint32(o, little);
  const inRange = (o: number, n: number) => o >= 0 && o + n <= view.byteLength;

  type Entry = { tag: number; type: number; count: number; valueAt: number };
  const readIfd = (ifdOffset: number): Entry[] => {
    const at = start + ifdOffset;
    if (!inRange(at, 2)) return [];
    const n = u16(at);
    const out: Entry[] = [];
    for (let i = 0; i < n && i < 512; i++) {
      const e = at + 2 + i * 12;
      if (!inRange(e, 12)) break;
      const type = u16(e + 2);
      const count = u32(e + 4);
      const size = ({ 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 } as Record<number, number>)[type] ?? 1;
      const valueAt = size * count > 4 ? start + u32(e + 8) : e + 8;
      out.push({ tag: u16(e), type, count, valueAt });
    }
    return out;
  };
  const ascii = (e: Entry | undefined): string | null => {
    if (!e || e.type !== 2 || !inRange(e.valueAt, e.count)) return null;
    let s = '';
    for (let i = 0; i < e.count; i++) {
      const c = view.getUint8(e.valueAt + i);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s.trim() || null;
  };
  const rationals = (e: Entry | undefined): number[] | null => {
    if (!e || e.type !== 5 || !inRange(e.valueAt, e.count * 8)) return null;
    const out: number[] = [];
    for (let i = 0; i < e.count; i++) {
      const den = u32(e.valueAt + i * 8 + 4);
      out.push(den ? u32(e.valueAt + i * 8) / den : NaN);
    }
    return out;
  };
  const find = (list: Entry[], tag: number) => list.find((x) => x.tag === tag);

  const ifd0 = readIfd(u32(start + 4));
  const exifPtr = find(ifd0, TAG_EXIF_IFD);
  const gpsPtr = find(ifd0, TAG_GPS_IFD);
  const exif = exifPtr ? readIfd(u32(exifPtr.valueAt)) : [];
  const gps = gpsPtr ? readIfd(u32(gpsPtr.valueAt)) : [];

  const raw = ascii(find(exif, TAG_DATETIME_ORIGINAL)) ?? ascii(find(ifd0, TAG_DATETIME));
  const m = raw?.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  const takenLocal = m && m[1] !== '0000' ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` : null;
  const off = ascii(find(exif, TAG_OFFSET_ORIGINAL));
  const offset = off && /^[+-]\d{2}:\d{2}$/.test(off) ? off : null;

  const coord = (valueTag: number, refTag: number, max: number): number | null => {
    const v = rationals(find(gps, valueTag));
    const ref = ascii(find(gps, refTag));
    if (!v || v.length < 3 || v.some((x) => !Number.isFinite(x))) return null;
    const deg = v[0] + v[1] / 60 + v[2] / 3600;
    const signed = ref === 'S' || ref === 'W' ? -deg : deg;
    return Math.abs(signed) <= max ? signed : null;
  };
  let lat = coord(2, 1, 90);
  let lon = coord(4, 3, 180);
  // Cameras with no fix often write 0,0.
  if (lat === 0 && lon === 0) lat = lon = null;
  if (lat === null || lon === null) lat = lon = null;
  return { takenLocal, offset, lat, lon };
}

function fromJpeg(view: DataView): PhotoMeta {
  let o = 2;
  while (o + 4 <= view.byteLength) {
    if (view.getUint8(o) !== 0xff) return EMPTY;
    const marker = view.getUint8(o + 1);
    if (marker === 0xda || marker === 0xd9) return EMPTY; // image data: no EXIF before it
    const len = view.getUint16(o + 2);
    if (marker === 0xe1 && o + 10 <= view.byteLength && view.getUint32(o + 4) === 0x45786966 /* "Exif" */) {
      return parseTiff(view, o + 10);
    }
    o += 2 + len;
  }
  return EMPTY;
}

/** HEIC/HEIF: find the "Exif" item through the meta box's iinf and iloc entries. */
function fromHeif(view: DataView): PhotoMeta {
  const type = (o: number) =>
    String.fromCharCode(view.getUint8(o), view.getUint8(o + 1), view.getUint8(o + 2), view.getUint8(o + 3));
  const boxes = (from: number, to: number) => {
    const out: { type: string; body: number; end: number }[] = [];
    let o = from;
    while (o + 8 <= to) {
      let size = view.getUint32(o);
      let header = 8;
      if (size === 1 && o + 16 <= to) {
        size = Number(view.getBigUint64(o + 8));
        header = 16;
      } else if (size === 0) size = to - o;
      if (size < header || o + size > to) break;
      out.push({ type: type(o + 4), body: o + header, end: o + size });
      o += size;
    }
    return out;
  };
  const meta = boxes(0, view.byteLength).find((b) => b.type === 'meta');
  if (!meta) return EMPTY;
  const inner = boxes(meta.body + 4, meta.end); // meta is a full box
  const iinf = inner.find((b) => b.type === 'iinf');
  const iloc = inner.find((b) => b.type === 'iloc');
  if (!iinf || !iloc) return EMPTY;

  let exifId = -1;
  const iinfVersion = view.getUint8(iinf.body);
  const entriesStart = iinf.body + 4 + (iinfVersion === 0 ? 2 : 4);
  for (const e of boxes(entriesStart, iinf.end)) {
    if (e.type !== 'infe') continue;
    const v = view.getUint8(e.body);
    if (v < 2) continue;
    const id = v === 2 ? view.getUint16(e.body + 4) : view.getUint32(e.body + 4);
    const itemType = type(e.body + 4 + (v === 2 ? 2 : 4) + 2);
    if (itemType === 'Exif') exifId = id;
  }
  if (exifId < 0) return EMPTY;

  const b = iloc.body;
  const version = view.getUint8(b);
  const sizes1 = view.getUint8(b + 4);
  const sizes2 = view.getUint8(b + 5);
  const offSize = sizes1 >> 4;
  const lenSize = sizes1 & 15;
  const baseSize = sizes2 >> 4;
  const idxSize = version === 1 || version === 2 ? sizes2 & 15 : 0;
  const readN = (o: number, n: number) => (n === 0 ? 0 : n === 4 ? view.getUint32(o) : n === 8 ? Number(view.getBigUint64(o)) : view.getUint16(o));
  let o = b + 6;
  const count = version < 2 ? view.getUint16(o) : view.getUint32(o);
  o += version < 2 ? 2 : 4;
  for (let i = 0; i < count && o < iloc.end; i++) {
    const id = version < 2 ? view.getUint16(o) : view.getUint32(o);
    o += version < 2 ? 2 : 4;
    if (version === 1 || version === 2) o += 2; // construction method
    o += 2; // data reference index
    const base = readN(o, baseSize);
    o += baseSize;
    const extents = view.getUint16(o);
    o += 2;
    let first = -1;
    for (let x = 0; x < extents; x++) {
      o += idxSize;
      const off = readN(o, offSize);
      o += offSize + lenSize;
      if (x === 0) first = base + off;
    }
    if (id === exifId && first >= 0 && first + 4 <= view.byteLength) {
      // The item starts with a 4-byte offset to the TIFF header.
      return parseTiff(view, first + 4 + view.getUint32(first));
    }
  }
  return EMPTY;
}

/** EXIF date and place of a photo file's bytes; empty fields when it has none. */
export function readPhotoMeta(buf: ArrayBuffer): PhotoMeta {
  try {
    const view = new DataView(buf);
    if (view.byteLength < 12) return EMPTY;
    if (view.getUint16(0) === 0xffd8) return fromJpeg(view);
    if (view.getUint32(4) === 0x66747970 /* "ftyp" */) return fromHeif(view);
    return EMPTY;
  } catch {
    return EMPTY;
  }
}

/** Epoch ms of a photo, using its own offset, else the day's offset from the timeline. */
export function photoTimeMs(meta: PhotoMeta, fallbackOffset: string | null): number | null {
  if (!meta.takenLocal) return null;
  const offset = meta.offset ?? fallbackOffset ?? 'Z';
  const t = Date.parse(`${meta.takenLocal}${offset}`);
  return Number.isFinite(t) ? t : null;
}

/** The "+01:00" at the end of an ISO time from the timeline, or null. */
export function isoOffset(iso: string | undefined | null): string | null {
  const m = iso?.match(/([+-]\d{2}:\d{2}|Z)$/);
  return m ? (m[1] === 'Z' ? '+00:00' : m[1]) : null;
}

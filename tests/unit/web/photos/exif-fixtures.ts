/** Builds tiny made-up JPEG and HEIC files with an EXIF block, for tests. */
type Gps = { lat: number; lon: number } | null;

function rationalTriple(v: number): number[] {
  const a = Math.abs(v);
  const d = Math.floor(a);
  const m = Math.floor((a - d) * 60);
  const s = Math.round(((a - d) * 60 - m) * 60 * 100);
  return [d, 1, m, 1, s, 100];
}

/** Big-endian TIFF: IFD0 -> Exif IFD (date, offset) and GPS IFD. */
export function tiff(date: string | null, offset: string | null, gps: Gps): Uint8Array {
  const bytes: number[] = [];
  const u16 = (v: number) => bytes.push((v >> 8) & 255, v & 255);
  const u32 = (v: number) => bytes.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  const patch32 = (at: number, v: number) => {
    bytes[at] = (v >>> 24) & 255; bytes[at + 1] = (v >>> 16) & 255; bytes[at + 2] = (v >>> 8) & 255; bytes[at + 3] = v & 255;
  };
  type E = { tag: number; type: number; count: number; data?: number[]; inline?: number[] };
  const writeIfd = (entries: E[]) => {
    const start = bytes.length;
    u16(entries.length);
    const fix: { at: number; data: number[] }[] = [];
    for (const e of entries) {
      u16(e.tag); u16(e.type); u32(e.count);
      if (e.inline) { const v = [...e.inline]; while (v.length < 4) v.push(0); bytes.push(...v); }
      else { fix.push({ at: bytes.length, data: e.data! }); u32(0); }
    }
    u32(0);
    for (const f of fix) { patch32(f.at, bytes.length); bytes.push(...f.data); }
    return start;
  };
  const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0)).concat(0);
  const rats = (vals: number[]) => { const out: number[] = []; for (const v of vals) out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); return out; };

  bytes.push(0x4d, 0x4d); u16(42); u32(8);
  const ifd0At = bytes.length;
  u16(2);
  u16(0x8769); u16(4); u32(1); const exifPtr = bytes.length; u32(0);
  u16(0x8825); u16(4); u32(1); const gpsPtr = bytes.length; u32(0);
  u32(0);
  void ifd0At;
  const exifEntries: E[] = [];
  if (date) exifEntries.push({ tag: 0x9003, type: 2, count: 20, data: ascii(date) });
  if (offset) exifEntries.push({ tag: 0x9011, type: 2, count: 7, data: ascii(offset) });
  patch32(exifPtr, writeIfd(exifEntries));
  const gpsEntries: E[] = gps
    ? [
        { tag: 1, type: 2, count: 2, inline: ascii(gps.lat < 0 ? 'S' : 'N') },
        { tag: 2, type: 5, count: 3, data: rats(rationalTriple(gps.lat)) },
        { tag: 3, type: 2, count: 2, inline: ascii(gps.lon < 0 ? 'W' : 'E') },
        { tag: 4, type: 5, count: 3, data: rats(rationalTriple(gps.lon)) },
      ]
    : [];
  patch32(gpsPtr, writeIfd(gpsEntries));
  return new Uint8Array(bytes);
}

export function jpeg(t: Uint8Array): ArrayBuffer {
  const len = t.length + 8;
  const head = [0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xe1, (len >> 8) & 255, len & 255, 0x45, 0x78, 0x69, 0x66, 0, 0];
  const out = new Uint8Array(head.length + t.length + 2);
  out.set(head); out.set(t, head.length); out.set([0xff, 0xd9], head.length + t.length);
  return out.buffer;
}

export function heic(t: Uint8Array): ArrayBuffer {
  const parts: number[] = [];
  const u8 = (v: number) => parts.push(v & 255);
  const u16 = (v: number) => parts.push((v >> 8) & 255, v & 255);
  const u32 = (v: number) => parts.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  const str = (s: string) => [...s].forEach((c) => u8(c.charCodeAt(0)));
  const box = (type: string, body: () => void) => {
    const at = parts.length; u32(0); str(type); body();
    const size = parts.length - at;
    parts[at] = (size >>> 24) & 255; parts[at + 1] = (size >>> 16) & 255; parts[at + 2] = (size >>> 8) & 255; parts[at + 3] = size & 255;
  };
  box('ftyp', () => { str('heic'); u32(0); str('mif1'); str('heic'); });
  let offsetAt = -1;
  box('meta', () => {
    u32(0);
    box('iinf', () => {
      u32(0); u16(2);
      box('infe', () => { u8(2); u8(0); u16(0); u16(1); u16(0); str('hvc1'); u8(0); });
      box('infe', () => { u8(2); u8(0); u16(0); u16(2); u16(0); str('Exif'); u8(0); });
    });
    box('iloc', () => {
      u8(0); u8(0); u8(0); u8(0);
      u8(0x44); u8(0x00); // offset 4 bytes, length 4 bytes, base 0
      u16(1);
      u16(2); u16(0); u16(1); offsetAt = parts.length; u32(0); u32(t.length + 4);
    });
  });
  const exifStart = parts.length;
  box('mdat', () => { u32(0); t.forEach((b) => u8(b)); });
  const itemStart = exifStart + 8;
  parts[offsetAt] = (itemStart >>> 24) & 255; parts[offsetAt + 1] = (itemStart >>> 16) & 255; parts[offsetAt + 2] = (itemStart >>> 8) & 255; parts[offsetAt + 3] = itemStart & 255;
  return new Uint8Array(parts).buffer;
}

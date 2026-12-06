/**
 * GPS files from other apps (GPX from Strava, Garmin, Komoot, OsmAnd; KML/KMZ from
 * Google Earth and older Takeout) turned into Timeline records, so they import like
 * a Google export. Text is scanned with regular expressions: DOMParser does not exist
 * in web workers, where imports are parsed.
 */
import { haversineM } from "./geo.js";
import { detectStaysAndMoves, modeForSpeed, pathRecord } from "./raw-signals.js";
import type { PathPoint } from "./schema.js";
import { parseTimelineRecords, type ParsedTimeline, type RawTimelineRecord } from "./timeline-parse.js";

/** One recorded track (a Strava activity, a GPX <trk>, a KML <gx:Track>). */
export type GpsTrack = { fixes: PathPoint[]; activity: string | null };

export type GpsFormat = "gpx" | "kml";

export const GPS_FILE_EXTENSIONS = [".gpx", ".kml", ".kmz"] as const;

export function isGpsFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return GPS_FILE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

function fix(lat: number, lon: number, time: string | undefined): PathPoint | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  if (lat === 0 && lon === 0) return null;
  const ms = time ? Date.parse(time.trim()) : NaN;
  if (!Number.isFinite(ms)) return null;
  return [round6(lat), round6(lon), Math.round(ms / 1000)];
}

function attr(tag: string, name: string): number {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`));
  return m ? Number(m[1]) : NaN;
}

function textOf(block: string, tag: string): string | undefined {
  const m = block.match(new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${tag}>`));
  return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, "").trim() : undefined;
}

/** "cycling", "Ride", "running"… to a Timeline activity type. Null when unknown. */
export function activityFromGpsType(raw: string | undefined | null): string | null {
  const t = (raw ?? "").toLowerCase();
  if (!t) return null;
  if (/cycl|bik|ride/.test(t)) return "cycling";
  if (/run|walk|hik|foot|trek/.test(t)) return "walking";
  if (/train|rail/.test(t)) return "in train";
  if (/bus/.test(t)) return "in bus";
  if (/fly|flight|plane/.test(t)) return "flying";
  if (/driv|car|motor/.test(t)) return "in passenger vehicle";
  return null;
}

/** Tracks in a GPX file: each <trk> and <rte>, and timed <wpt>s as one more track. */
export function parseGpx(text: string): GpsTrack[] {
  const tracks: GpsTrack[] = [];
  const pointsIn = (block: string, tag: string) => {
    const out: PathPoint[] = [];
    const re = new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, "g");
    for (const m of block.matchAll(re)) {
      const p = fix(attr(m[1], "lat"), attr(m[1], "lon"), m[2] ? textOf(m[2], "time") : undefined);
      if (p) out.push(p);
    }
    return out;
  };
  for (const m of text.matchAll(/<(trk|rte)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    const body = m[2];
    const head = body.split(/<(?:trkseg|rtept)\b/)[0];
    const fixes = pointsIn(body, m[1] === "trk" ? "trkpt" : "rtept");
    if (fixes.length) tracks.push({ fixes, activity: activityFromGpsType(textOf(head, "type")) });
  }
  const waypoints = pointsIn(text, "wpt");
  if (waypoints.length) tracks.push({ fixes: waypoints, activity: null });
  return tracks;
}

/** Tracks in a KML file: each <gx:Track>, and timed <Placemark> points as one more track. */
export function parseKml(text: string): GpsTrack[] {
  const tracks: GpsTrack[] = [];
  for (const m of text.matchAll(/<gx:Track\b[^>]*>([\s\S]*?)<\/gx:Track>/g)) {
    const whens = [...m[1].matchAll(/<when>([^<]+)<\/when>/g)].map((w) => w[1]);
    const coords = [...m[1].matchAll(/<gx:coord>([^<]+)<\/gx:coord>/g)].map((c) => c[1].trim().split(/\s+/).map(Number));
    const fixes: PathPoint[] = [];
    for (let i = 0; i < Math.min(whens.length, coords.length); i++) {
      const p = fix(coords[i][1], coords[i][0], whens[i]);
      if (p) fixes.push(p);
    }
    if (fixes.length) tracks.push({ fixes, activity: null });
  }
  const placed: PathPoint[] = [];
  for (const m of text.matchAll(/<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/g)) {
    if (/<gx:Track\b/.test(m[1])) continue;
    const when = textOf(textOf(m[1], "TimeStamp") ?? "", "when") ?? textOf(textOf(m[1], "TimeSpan") ?? "", "begin");
    const point = textOf(textOf(m[1], "Point") ?? "", "coordinates");
    if (!when || !point) continue;
    const [lon, lat] = point.split(",").map(Number);
    const p = fix(lat, lon, when);
    if (p) placed.push(p);
  }
  if (placed.length) tracks.push({ fixes: placed, activity: null });
  if (!tracks.length && /<coordinates>/.test(text)) {
    throw new Error("This KML has a route but no times, so the days and stays cannot be worked out. Export the track with times (GPX works best).");
  }
  return tracks;
}

/**
 * Stays and journeys from tracks. A track with stops (10+ minutes in one place) is
 * split like Records.json; a track with none (a ride or run recorded on the move) is
 * one journey from its first fix to its last. A track's own activity type wins over
 * a guess from speed.
 */
export function gpsTracksToRecords(tracks: GpsTrack[]): RawTimelineRecord[] {
  const records: RawTimelineRecord[] = [];
  for (const track of tracks) {
    const fixes = [...track.fixes].sort((a, b) => a[2] - b[2]).filter((p, i, all) => i === 0 || p[2] > all[i - 1][2]);
    if (fixes.length < 2) continue;
    const found = detectStaysAndMoves(fixes);
    const moves = found.filter((r) => r.activity);
    if (moves.length) {
      if (track.activity) for (const r of moves) r.activity!.topCandidate = { type: track.activity };
      records.push(...found);
      continue;
    }
    let meters = 0;
    for (let i = 1; i < fixes.length; i++) meters += haversineM(fixes[i - 1][0], fixes[i - 1][1], fixes[i][0], fixes[i][1]);
    const first = fixes[0];
    const last = fixes[fixes.length - 1];
    const hours = Math.max((last[2] - first[2]) / 3600, 1 / 60);
    if (meters < 100) {
      records.push(...found);
      continue;
    }
    const path = pathRecord(fixes)!;
    records.push(
      {
        startTime: path.startTime,
        endTime: path.endTime,
        activity: {
          start: `geo:${first[0]},${first[1]}`,
          end: `geo:${last[0]},${last[1]}`,
          distanceMeters: Math.round(meters),
          topCandidate: { type: track.activity ?? modeForSpeed(meters / 1000 / hours) },
        },
      },
      path,
    );
  }
  return records;
}

function decode(bytes: Uint8Array): string {
  const text = new TextDecoder().decode(bytes);
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Read one .gpx, .kml or .kmz file into tracks. */
export async function readGpsFile(name: string, bytes: ArrayBuffer | Uint8Array): Promise<{ format: GpsFormat; tracks: GpsTrack[] }> {
  const raw = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const lower = name.toLowerCase();
  if (lower.endsWith(".kmz")) {
    const { unzipSync } = await import("fflate");
    let files: Record<string, Uint8Array>;
    try {
      files = unzipSync(raw, { filter: (f) => f.name.toLowerCase().endsWith(".kml") });
    } catch {
      throw new Error(`${name} could not be opened as a KMZ (zip) file.`);
    }
    const tracks = Object.values(files).flatMap((f) => parseKml(decode(f)));
    return { format: "kml", tracks };
  }
  if (lower.endsWith(".kml")) return { format: "kml", tracks: parseKml(decode(raw)) };
  return { format: "gpx", tracks: parseGpx(decode(raw)) };
}

/** Parse several GPS files into one Timeline import. */
export async function parseGpsFiles(
  files: Array<{ name: string; bytes: ArrayBuffer | Uint8Array }>,
): Promise<{ format: GpsFormat | "gps"; fixCount: number; parsed: ParsedTimeline }> {
  const formats = new Set<GpsFormat>();
  const tracks: GpsTrack[] = [];
  for (const f of files) {
    const read = await readGpsFile(f.name, f.bytes);
    formats.add(read.format);
    tracks.push(...read.tracks);
  }
  const fixCount = tracks.reduce((n, t) => n + t.fixes.length, 0);
  if (!fixCount) {
    throw new Error("No timed GPS points were found. The file needs a track with a time on each point.");
  }
  const records = gpsTracksToRecords(tracks);
  if (!records.length) throw new Error("These tracks are too short to make a stay or a journey.");
  const format = formats.size === 1 ? [...formats][0] : "gps";
  return { format, fixCount, parsed: parseTimelineRecords(records) };
}

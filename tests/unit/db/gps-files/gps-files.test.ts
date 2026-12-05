import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import {
  activityFromGpsType,
  gpsTracksToRecords,
  isGpsFileName,
  parseGpsFiles,
  parseGpx,
  parseKml,
  readGpsFile,
  type GpsTrack,
} from "@locations/db/pure";
import type { PathPoint } from "@locations/db/pure";

// Made-up places on an empty grid: nothing here is a real location.
const T0 = Date.parse("2025-05-04T08:00:00Z") / 1000;
const iso = (s: number) => new Date(s * 1000).toISOString();

/** A ride heading east: one fix a minute, ~300 m apart (~18 km/h). */
function ride(minutes: number, startS = T0): PathPoint[] {
  return Array.from({ length: minutes + 1 }, (_, i) => [10, 20 + i * 0.0027, startS + i * 60] as PathPoint);
}

function gpx(points: PathPoint[], type = "cycling"): string {
  const pts = points.map(([lat, lon, s]) => `<trkpt lat="${lat}" lon="${lon}"><ele>5</ele><time>${iso(s)}</time></trkpt>`).join("");
  return `<?xml version="1.0"?><gpx version="1.1"><trk><name>Morning</name><type>${type}</type><trkseg>${pts}</trkseg></trk></gpx>`;
}

describe("GPS file names and types", () => {
  it("recognises GPX, KML and KMZ", () => {
    expect(isGpsFileName("Ride.GPX")).toBe(true);
    expect(isGpsFileName("doc.kmz")).toBe(true);
    expect(isGpsFileName("Timeline.json")).toBe(false);
  });
  it("maps activity types from common apps", () => {
    expect(activityFromGpsType("cycling")).toBe("cycling");
    expect(activityFromGpsType("Ride")).toBe("cycling");
    expect(activityFromGpsType("running")).toBe("walking");
    expect(activityFromGpsType("hiking")).toBe("walking");
    expect(activityFromGpsType("9")).toBeNull();
  });
});

describe("parseGpx", () => {
  it("reads timed track points and the track type", () => {
    const tracks = parseGpx(gpx(ride(3)));
    expect(tracks).toHaveLength(1);
    expect(tracks[0].activity).toBe("cycling");
    expect(tracks[0].fixes).toHaveLength(4);
    expect(tracks[0].fixes[0]).toEqual([10, 20, T0]);
  });
  it("skips points without a time or with bad numbers", () => {
    const text = `<gpx><trk><trkseg><trkpt lat="10" lon="20"></trkpt><trkpt lat="x" lon="20"><time>${iso(T0)}</time></trkpt><trkpt lat="10" lon="20.01"><time>${iso(T0)}</time></trkpt></trkseg></trk></gpx>`;
    expect(parseGpx(text)[0].fixes).toEqual([[10, 20.01, T0]]);
  });
});

describe("parseKml", () => {
  it("reads gx:Track when/coord pairs", () => {
    const text = `<kml><Placemark><gx:Track><when>${iso(T0)}</when><when>${iso(T0 + 60)}</when><gx:coord>20 10 0</gx:coord><gx:coord>20.01 10 0</gx:coord></gx:Track></Placemark></kml>`;
    expect(parseKml(text)[0].fixes).toEqual([
      [10, 20, T0],
      [10, 20.01, T0 + 60],
    ]);
  });
  it("reads timed placemarks as one track", () => {
    const text = `<kml><Placemark><TimeStamp><when>${iso(T0)}</when></TimeStamp><Point><coordinates>20,10,0</coordinates></Point></Placemark></kml>`;
    expect(parseKml(text)[0].fixes).toEqual([[10, 20, T0]]);
  });
  it("rejects a route with no times", () => {
    expect(() => parseKml("<kml><Placemark><LineString><coordinates>20,10 21,10</coordinates></LineString></Placemark></kml>")).toThrow(/no times/);
  });
});

describe("gpsTracksToRecords", () => {
  it("makes a ride with no stops one journey of the track's type", () => {
    const records = gpsTracksToRecords([{ fixes: ride(30), activity: "cycling" }]);
    const moves = records.filter((r) => r.activity);
    expect(moves).toHaveLength(1);
    expect(moves[0].activity?.topCandidate?.type).toBe("cycling");
    expect(Number(moves[0].activity?.distanceMeters)).toBeGreaterThan(8000);
    expect(records.some((r) => r.timelinePath)).toBe(true);
  });

  it("splits a track with stops into stays and a journey", () => {
    const stay = (lon: number, from: number) => Array.from({ length: 16 }, (_, i) => [10, lon, from + i * 60] as PathPoint);
    const first = stay(20, T0);
    const move = ride(20, T0 + 16 * 60).slice(1);
    const lastS = move[move.length - 1][2];
    const second = stay(move[move.length - 1][1], lastS + 60);
    const track: GpsTrack = { fixes: [...first, ...move, ...second], activity: "cycling" };
    const records = gpsTracksToRecords([track]);
    expect(records.filter((r) => r.visit)).toHaveLength(2);
    const moves = records.filter((r) => r.activity);
    expect(moves).toHaveLength(1);
    expect(moves[0].activity?.topCandidate?.type).toBe("cycling");
  });
});

describe("parseGpsFiles", () => {
  it("imports several files as one Timeline", async () => {
    const a = strToU8(gpx(ride(30)));
    const b = strToU8(gpx(ride(20, T0 + 86_400), "running"));
    const { format, fixCount, parsed } = await parseGpsFiles([
      { name: "a.gpx", bytes: a },
      { name: "b.gpx", bytes: b },
    ]);
    expect(format).toBe("gpx");
    expect(fixCount).toBe(31 + 21);
    expect(parsed.activities.map((x) => [x.date, x.mode])).toEqual([
      ["2025-05-04", "cycling"],
      ["2025-05-05", "walking"],
    ]);
    expect(parsed.activities[0].path?.length).toBeGreaterThan(1);
  });

  it("opens KMZ archives", async () => {
    const kml = `<kml><gx:Track><when>${iso(T0)}</when><when>${iso(T0 + 600)}</when><gx:coord>20 10 0</gx:coord><gx:coord>20.05 10 0</gx:coord></gx:Track></kml>`;
    const kmz = zipSync({ "doc.kml": strToU8(kml) });
    const read = await readGpsFile("trip.kmz", kmz);
    expect(read.format).toBe("kml");
    expect(read.tracks[0].fixes).toHaveLength(2);
  });

  it("explains files with no timed points", async () => {
    await expect(parseGpsFiles([{ name: "empty.gpx", bytes: strToU8("<gpx></gpx>") }])).rejects.toThrow(/No timed GPS points/);
  });
});

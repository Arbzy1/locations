/**
 * A made-up week for one fictional person, built on the demo's public London
 * landmarks (scripts/demo/places.mjs). This is the "ground truth" the mock phones
 * record: where the person really was, second by second.
 *
 * Times are UTC. The week is in December, when London time is UTC, so local days and
 * UTC days line up (the clock-change cases belong in PR5's unit tests).
 */
// @ts-expect-error plain .mjs data module without types
import { AWAY, HOME, LONDON, WORK } from "../demo/places.mjs";

export type LatLon = { lat: number; lon: number };
export type Place = LatLon & { id: string; name: string };
export type Mode = "walk" | "cycle" | "bus" | "subway" | "train";

export type Stay = { kind: "stay"; place: Place; start: number; end: number };
export type Move = {
  kind: "move";
  mode: Mode;
  from: Place;
  to: Place;
  start: number;
  end: number;
  path: LatLon[];
  cum: number[];
  meters: number;
};
export type Segment = Stay | Move;

export type World = {
  days: string[];
  start: number;
  end: number;
  segments: Segment[];
  /** Periods with no mobile data: the phone records but cannot upload. */
  offline: Array<[number, number]>;
  at(t: number): Truth;
};

export type Truth = LatLon & { moving: boolean; mode: Mode | null; underground: boolean; stayStart: number | null; speed: number };

export const SPEED_KMH: Record<Mode, number> = { walk: 4.8, cycle: 15, bus: 13, subway: 30, train: 95 };

const R = 6_371_000;
export function metres(a: LatLon, b: LatLon): number {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Move a point by metres north and east. */
export function offset(p: LatLon, north: number, east: number): LatLon {
  return {
    lat: p.lat + (north / R) * (180 / Math.PI),
    lon: p.lon + (east / (R * Math.cos((p.lat * Math.PI) / 180))) * (180 / Math.PI),
  };
}

/** Deterministic random numbers, so every run gives the same week. */
export function rng(seed: number) {
  let s = seed | 0;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    between: (a: number, b: number) => a + next() * (b - a),
    int: (a: number, b: number) => Math.floor(a + next() * (b - a + 1)),
    chance: (p: number) => next() < p,
    gauss: () => {
      const u = Math.max(next(), 1e-12);
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
    },
  };
}
export type Rng = ReturnType<typeof rng>;

/** A road-ish path: one bend off the straight line (rail and tube run straighter). */
function makePath(from: LatLon, to: LatLon, mode: Mode, r: Rng): LatLon[] {
  const d = metres(from, to);
  const mid = { lat: (from.lat + to.lat) / 2, lon: (from.lon + to.lon) / 2 };
  const bend = (mode === "train" || mode === "subway" ? 0.04 : 0.14) * d * (r.chance(0.5) ? 1 : -1);
  const dn = to.lat - from.lat;
  const de = (to.lon - from.lon) * Math.cos((from.lat * Math.PI) / 180);
  const len = Math.hypot(dn, de) || 1;
  const via = offset(mid, (-de / len) * bend, (dn / len) * bend);
  return [from, via, to];
}

const place = (p: { id: string; name: string; lat: number; lon: number }): Place => ({ id: p.id, name: p.name, lat: p.lat, lon: p.lon });

type Step = ["stay", Place, string] | ["move", Mode, Place];

/** The week, day by day: stay somewhere until a time, or move somewhere. */
function itinerary(): Step[][] {
  const home = place(HOME);
  const work = place(WORK);
  const L = LONDON;
  const angel = place(L.supermarket);
  const kx = place(L.stations.kingsCross);
  const lb = place(L.stations.londonBridge);
  const brighton = place(AWAY.brighton.arrive);
  return [
    // Mon: walk to work, lunch out, cycle to the gym, walk home.
    [["stay", home, "08:30"], ["move", "walk", work], ["stay", work, "12:30"], ["move", "walk", place(L.lunch[0])], ["stay", place(L.lunch[0]), "13:15"],
      ["move", "walk", work], ["stay", work, "17:45"], ["move", "cycle", place(L.gym)], ["stay", place(L.gym), "19:10"], ["move", "walk", home]],
    // Tue: tube to work (no GPS underground), bus to the Barbican in the evening.
    [["stay", home, "08:20"], ["move", "walk", angel], ["move", "subway", kx], ["move", "walk", work], ["stay", work, "18:30"],
      ["move", "bus", place(L.evening[1])], ["stay", place(L.evening[1]), "21:30"], ["move", "bus", home]],
    // Wed: working from home, a 15-minute coffee and a quick shop.
    [["stay", home, "11:00"], ["move", "walk", place(L.evening[6])], ["stay", place(L.evening[6]), "11:30"], ["move", "walk", home],
      ["stay", home, "17:00"], ["move", "walk", angel], ["stay", angel, "17:25"], ["move", "walk", home]],
    // Thu: work, tube to Borough Market, walk to Tate Modern, tube home.
    [["stay", home, "08:30"], ["move", "walk", work], ["stay", work, "17:30"], ["move", "walk", kx], ["move", "subway", lb],
      ["move", "walk", place(L.evening[8])], ["stay", place(L.evening[8]), "19:15"], ["move", "walk", place(L.weekend[1])], ["stay", place(L.weekend[1]), "20:30"],
      ["move", "walk", lb], ["move", "subway", angel], ["move", "walk", home]],
    // Fri: work, then the pub until late.
    [["stay", home, "08:30"], ["move", "walk", work], ["stay", work, "17:30"], ["move", "walk", place(L.evening[0])], ["stay", place(L.evening[0]), "23:30"], ["move", "walk", home]],
    // Sat: day trip to Brighton by train, with mobile data off (see offline below).
    [["stay", home, "09:30"], ["move", "walk", angel], ["move", "subway", lb], ["move", "train", brighton], ["move", "walk", place(AWAY.brighton.sights[1])],
      ["stay", place(AWAY.brighton.sights[1]), "12:30"], ["move", "walk", place(AWAY.brighton.sights[0])], ["stay", place(AWAY.brighton.sights[0]), "13:30"],
      ["move", "walk", place(AWAY.brighton.sights[2])], ["stay", place(AWAY.brighton.sights[2]), "15:30"], ["move", "walk", brighton], ["move", "train", lb],
      ["move", "subway", angel], ["move", "walk", home]],
    // Sun: walk to Camden Market, bus to Primrose Hill, walk home.
    [["stay", home, "11:00"], ["move", "walk", place(L.weekend[11])], ["stay", place(L.weekend[11]), "13:00"], ["move", "bus", place(L.weekend[6])],
      ["stay", place(L.weekend[6]), "14:00"], ["move", "walk", home]],
  ];
}

const dayStart = (day: string) => Date.parse(`${day}T00:00:00Z`) / 1000;
const clock = (day: string, hhmm: string) => dayStart(day) + Number(hhmm.slice(0, 2)) * 3600 + Number(hhmm.slice(3)) * 60;

/** The last whole Monday-to-Sunday week before `today` (YYYY-MM-DD). */
export function buildWorld(today: string, seed = 7): World {
  const r = rng(seed);
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  const first = dayStart(today) - ((dow === 0 ? 7 : dow) + 6) * 86_400;
  const days = Array.from({ length: 7 }, (_, i) => new Date((first + i * 86_400) * 1000).toISOString().slice(0, 10));
  const segments: Segment[] = [];
  const home = place(HOME);
  let here: Place = home;
  let t = first;
  let stayFrom = first;
  const plan = itinerary();
  const closeStay = (until: number) => {
    if (until > stayFrom) segments.push({ kind: "stay", place: here, start: stayFrom, end: until });
  };
  days.forEach((day, i) => {
    for (const step of plan[i]) {
      if (step[0] === "stay") {
        here = step[1];
        t = Math.max(t, clock(day, step[2]));
        continue;
      }
      const [, mode, to] = step;
      // Leaving a stay (or passing through a station): close what came before.
      if (segments.at(-1)?.kind !== "move" || segments.at(-1)!.end !== t) closeStay(t);
      const path = makePath(here, to, mode, r);
      const cum = [0];
      for (let k = 1; k < path.length; k++) cum.push(cum[k - 1] + metres(path[k - 1], path[k]));
      const meters = cum.at(-1)!;
      const wait = mode === "bus" || mode === "subway" ? 4 * 60 : mode === "train" ? 6 * 60 : 0;
      const dur = Math.round(wait + meters / (SPEED_KMH[mode] / 3.6));
      segments.push({ kind: "move", mode, from: here, to, start: t, end: t + dur, path, cum, meters });
      t += dur;
      here = to;
      stayFrom = t;
    }
  });
  const end = first + 7 * 86_400;
  closeStay(end);
  // Pass-through stations: a move straight into another move leaves no stay behind.
  const saturday = first + 5 * 86_400;
  const offline: Array<[number, number]> = [[saturday + 9 * 3600, saturday + 86_400 + 10.5 * 3600]];

  const at = (time: number): Truth => {
    let lo = 0;
    let hi = segments.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (segments[mid].start <= time) lo = mid;
      else hi = mid - 1;
    }
    const s = segments[lo];
    if (s.kind === "stay") return { lat: s.place.lat, lon: s.place.lon, moving: false, mode: null, underground: false, stayStart: s.start, speed: 0 };
    const wait = s.mode === "bus" || s.mode === "subway" ? 240 : s.mode === "train" ? 360 : 0;
    const ride = Math.max(1, s.end - s.start - wait);
    const f = Math.min(1, Math.max(0, (time - s.start - wait) / ride));
    const along = f * s.meters;
    let k = 1;
    while (k < s.cum.length - 1 && s.cum[k] < along) k++;
    const segLen = s.cum[k] - s.cum[k - 1] || 1;
    const g = (along - s.cum[k - 1]) / segLen;
    const a = s.path[k - 1];
    const b = s.path[k];
    const waiting = time - s.start < wait;
    return {
      lat: a.lat + (b.lat - a.lat) * g,
      lon: a.lon + (b.lon - a.lon) * g,
      moving: !waiting,
      mode: s.mode,
      underground: s.mode === "subway",
      stayStart: null,
      speed: waiting ? 0 : s.meters / ride,
    };
  };
  return { days, start: first, end, segments, offline, at };
}

export function isOffline(w: World, t: number): boolean {
  return w.offline.some(([a, b]) => t >= a && t < b) || w.at(t).underground;
}

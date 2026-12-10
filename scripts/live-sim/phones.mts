/**
 * Mock phones: each profile records GPS fixes from the ground-truth week the way that
 * app records them, then uploads them the way that app uploads them. The behaviour
 * comes from each app's documentation; where the docs give no number, the assumption
 * is named in ASSUMED so the report can say what was guessed.
 */
import { type Rng, type World, isOffline, metres, offset, rng } from "./world.mjs";

export type Fix = {
  t: number;
  lat: number;
  lon: number;
  acc: number;
  alt: number;
  vel: number;
  batt: number;
  motion: string;
  ping?: boolean;
};

export type Upload = { at: number; body: string; fixes: number; auth: "bearer" | "basic" };

export type Profile = {
  id: string;
  app: "Overland (iPhone)" | "OwnTracks (Android)";
  label: string;
  setup: string;
  run(w: World): { fixes: Fix[]; uploads: Upload[] };
};

export const ASSUMED = [
  "Overland sends every 5 minutes, or as soon as 200 points are waiting (the docs list the send-interval choices but no default).",
  "Overland's automatic pause starts 8 to 15 minutes after you stop, and tracking resumes once you are 100 to 400 m away (docs: about 10 minutes; resuming is not always immediate).",
  "OwnTracks on Android pings every 30 minutes, including while you are standing still (the docs do not give the default or say whether stationary pings are sent).",
  "OwnTracks queues messages while offline and posts them one by one when it reconnects (the docs say they are queued, not how fast they are sent).",
  "No GPS on the Underground; 1.5% of fixes are wild (300 to 1500 m off, with an honest bad accuracy) and 0.3% are wrong but claim good accuracy.",
];

const battery = (t: number) => {
  const h = (t % 86_400) / 3600;
  return h < 7 ? 100 : Math.max(8, Math.round(100 - (h - 7) * 5.5));
};

const motionFor = (mode: string | null) =>
  mode === "walk" ? "walking" : mode === "cycle" ? "cycling" : mode ? "driving" : "stationary";

/** One fix near the true position, with noise that matches its reported accuracy. */
function fix(w: World, t: number, r: Rng, kind: "moving" | "still" | "coarse"): Fix {
  const truth = w.at(t);
  let acc =
    kind === "coarse" ? r.between(50, 160) : kind === "moving" ? r.between(4, 16) * (truth.mode === "train" ? 2.5 : 1) : r.between(10, 65);
  let err = Math.abs(r.gauss()) * acc * 0.6;
  if (r.chance(0.015)) {
    acc = r.between(300, 1500);
    err = acc * r.between(0.3, 1);
  } else if (r.chance(0.003)) {
    err = r.between(300, 600);
  }
  const dir = r.next() * 2 * Math.PI;
  const p = offset(truth, Math.cos(dir) * err, Math.sin(dir) * err);
  return {
    t,
    lat: Math.round(p.lat * 1e6) / 1e6,
    lon: Math.round(p.lon * 1e6) / 1e6,
    acc: Math.round(acc),
    alt: Math.round(r.between(20, 45)),
    vel: Math.round(truth.speed * 10) / 10,
    batt: battery(t),
    motion: motionFor(truth.moving ? truth.mode : null),
  };
}

// ---------------------------------------------------------------- Overland ---------

function overlandFeature(f: Fix) {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: [f.lon, f.lat] },
    properties: {
      timestamp: new Date(f.t * 1000).toISOString().replace(".000Z", "Z"),
      altitude: f.alt,
      speed: f.vel,
      course: 90,
      horizontal_accuracy: f.acc,
      vertical_accuracy: 8,
      speed_accuracy: f.vel > 0 ? 1.2 : -1,
      course_accuracy: 20,
      motion: [f.motion],
      battery_state: f.batt === 100 ? "full" : "unplugged",
      battery_level: f.batt / 100,
      wifi: "",
      device_id: "",
    },
  };
}

/** Overland's uploader: a batch every send interval, or at once when a batch fills. */
function overlandUploads(w: World, fixes: Fix[], batch = 200, interval = 300): Upload[] {
  const uploads: Upload[] = [];
  const queue: Fix[] = [];
  let i = 0;
  let lastSend = w.start;
  for (let t = w.start; t < w.end + 86_400; t++) {
    while (i < fixes.length && fixes[i].t <= t) queue.push(fixes[i++]);
    if (!queue.length || (t < w.end && isOffline(w, t))) continue;
    if (queue.length < batch && t - lastSend < interval) continue;
    let k = 0;
    while (queue.length) {
      const current = queue.length > batch ? queue[queue.length - 1] : null;
      const part = queue.splice(0, batch);
      const body: Record<string, unknown> = { locations: part.map(overlandFeature) };
      if (current) body.current = overlandFeature(current);
      uploads.push({ at: t + k++, body: JSON.stringify(body), fixes: part.length, auth: "bearer" });
    }
    lastSend = t;
    if (i >= fixes.length && t >= w.end) break;
  }
  return uploads;
}

/** Overland, Standard tracking with automatic pause: our recommended setup. */
function overlandStandard(w: World, seed: number, interval = 300) {
  const r = rng(seed);
  const fixes: Fix[] = [];
  let next = w.start;
  let paused = false;
  let pausedAt = { lat: 0, lon: 0 };
  let resumeAfter = 0;
  let pauseAfter = 600;
  let lastStayStart: number | null = null;
  for (let t = w.start; t < w.end; t++) {
    const truth = w.at(t);
    if (paused) {
      if (!truth.underground && metres(truth, pausedAt) >= resumeAfter) {
        paused = false;
        next = t + r.int(0, 60);
      }
      continue;
    }
    if (truth.underground || t < next) continue;
    if (truth.moving) {
      fixes.push(fix(w, t, r, "moving"));
      next = t + r.int(1, 3);
      continue;
    }
    if (truth.stayStart !== lastStayStart) {
      lastStayStart = truth.stayStart;
      pauseAfter = r.int(8 * 60, 15 * 60);
    }
    fixes.push(fix(w, t, r, "still"));
    next = t + r.int(30, 180);
    if (t - (truth.stayStart ?? t) >= pauseAfter) {
      paused = true;
      pausedAt = truth;
      resumeAfter = r.between(100, 400);
    }
  }
  return { fixes, uploads: overlandUploads(w, fixes, 200, interval) };
}

/** Overland, Significant Location only (its battery-saving mode). */
function overlandSignificant(w: World, seed: number) {
  const r = rng(seed);
  const fixes: Fix[] = [];
  let last: Fix | null = null;
  for (let t = w.start; t < w.end; t += 5) {
    const truth = w.at(t);
    if (truth.underground) continue;
    if (last && (t - last.t < 300 || metres(truth, last) < 500)) continue;
    last = fix(w, t, r, "coarse");
    fixes.push(last);
  }
  return { fixes, uploads: overlandUploads(w, fixes) };
}

// ---------------------------------------------------------------- OwnTracks --------

function ownTracksMessage(f: Fix, monitoring: 1 | 2, conn: string) {
  const msg: Record<string, unknown> = {
    _type: "location",
    tid: "ph",
    tst: f.t,
    lat: f.lat,
    lon: f.lon,
    acc: f.acc,
    alt: f.alt,
    vac: 8,
    batt: f.batt,
    bs: f.batt === 100 ? 3 : 1,
    conn,
    m: monitoring,
    created_at: f.t,
    topic: "owntracks/sim/phone",
  };
  const kmh = Math.round(f.vel * 3.6);
  if (kmh > 0) msg.vel = kmh;
  if (f.ping) msg.t = "p";
  return msg;
}

/** OwnTracks over HTTP: one POST per message, queued while offline. */
function ownTracksUploads(w: World, fixes: Fix[], monitoring: 1 | 2): Upload[] {
  const uploads: Upload[] = [];
  const queue: Fix[] = [];
  let lastAt = 0;
  const flush = (t: number) => {
    for (const f of queue.splice(0)) {
      lastAt = Math.max(lastAt + 1, t);
      uploads.push({ at: lastAt, body: JSON.stringify(ownTracksMessage(f, monitoring, "m")), fixes: 1, auth: "basic" });
    }
  };
  for (const f of fixes) {
    if (isOffline(w, f.t)) {
      queue.push(f);
      continue;
    }
    if (queue.length) flush(f.t);
    queue.push(f);
    flush(f.t);
  }
  // Anything still queued goes once the phone is back online after the week.
  if (queue.length) {
    let t = queue[queue.length - 1].t;
    while (isOffline(w, t)) t += 60;
    flush(t);
  }
  return uploads;
}

/** OwnTracks Significant mode: a fix after 15 min AND 500 m, plus regular pings. */
function ownTracksSignificant(w: World, seed: number, pingEvery = 1800) {
  const r = rng(seed);
  const fixes: Fix[] = [];
  let last: Fix | null = null;
  let lastPing = w.start;
  for (let t = w.start; t < w.end; t += 5) {
    const truth = w.at(t);
    if (truth.underground) continue;
    if (t - lastPing >= pingEvery) {
      lastPing = t;
      last = { ...fix(w, t, r, truth.moving ? "moving" : "still"), ping: true };
      fixes.push(last);
      continue;
    }
    if (last && (t - last.t < 900 || metres(truth, last) < 500)) continue;
    last = fix(w, t, r, truth.moving ? "moving" : "still");
    fixes.push(last);
  }
  return { fixes, uploads: ownTracksUploads(w, fixes, 1) };
}

/** OwnTracks Move mode: a fix every `every` seconds, moving or not. */
function ownTracksMove(w: World, seed: number, every: number) {
  const r = rng(seed);
  const fixes: Fix[] = [];
  for (let t = w.start; t < w.end; t += every) {
    const truth = w.at(t);
    if (truth.underground) continue;
    fixes.push(fix(w, t, r, truth.moving ? "moving" : "still"));
  }
  return { fixes, uploads: ownTracksUploads(w, fixes, 2) };
}

export const PROFILES: Profile[] = [
  {
    id: "overland-standard",
    app: "Overland (iPhone)",
    label: "Overland: Standard + auto-pause",
    setup: "What Settings recommends: Standard tracking, pause automatically, 200 points per batch.",
    run: (w) => overlandStandard(w, 11),
  },
  {
    id: "overland-send-10s",
    app: "Overland (iPhone)",
    label: "Overland: Standard, sending every 10 s",
    setup: "As recommended, but with Send Interval set to 10 seconds.",
    run: (w) => overlandStandard(w, 11, 10),
  },
  {
    id: "overland-significant",
    app: "Overland (iPhone)",
    label: "Overland: Significant Location",
    setup: "Battery saver: a coarse fix roughly every 500 m.",
    run: (w) => overlandSignificant(w, 12),
  },
  {
    id: "owntracks-significant",
    app: "OwnTracks (Android)",
    label: "OwnTracks: Significant",
    setup: "What Settings recommends: Significant mode, HTTP, pings every 30 min.",
    run: (w) => ownTracksSignificant(w, 13),
  },
  {
    id: "owntracks-move-60s",
    app: "OwnTracks (Android)",
    label: "OwnTracks: Move, every 60 s",
    setup: "Move mode with the interval raised to 60 seconds.",
    run: (w) => ownTracksMove(w, 14, 60),
  },
  {
    id: "owntracks-move-10s",
    app: "OwnTracks (Android)",
    label: "OwnTracks: Move, default 10 s",
    setup: "Move mode left on its default: a fix every 10 seconds, all day.",
    run: (w) => ownTracksMove(w, 15, 10),
  },
];

/**
 * Live-ingest dress rehearsal: a made-up week recorded by mock phones (Overland and
 * OwnTracks in several setups), pushed through the real parser and the real
 * Durable Object store (on node:sqlite), then read back and turned into stays and
 * journeys. Prints a summary and writes scripts/live-sim/out/report.html.
 *
 *   npx tsx scripts/live-sim/simulate.ts [--today YYYY-MM-DD]
 *
 * No network, no database, no real places: the person and their week are fictional
 * and every place is a public landmark from the demo data.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { LiveStore, DAILY_POINT_CAP, DAILY_REQUEST_CAP, type SqlExec, type SqlValue } from "../../apps/api/src/live/store";
import { hashSecret } from "../../apps/api/src/live/token";
import { parseLiveBody, type LivePoint } from "../../packages/db/src/live-points";
import { MAX_FIX_ACCURACY_M, detectStaysAndMoves } from "../../packages/db/src/raw-signals";
import { ASSUMED, PROFILES, type Fix, type Profile, type Upload } from "./phones.mjs";
import { buildWorld, metres, type Stay, type World } from "./world.mjs";

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), "out");
const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const TODAY = arg("today") ?? new Date().toISOString().slice(0, 10);

/** Free-plan daily allowances, shared by every user and by staging and production. */
const FREE = { workerRequests: 100_000, doRequests: 100_000, doRowsWritten: 100_000 };

type Day = { requests: number; stored: number; dropped: number; rejected: number; rowsWritten: number; bytes: number };

/** node:sqlite behind the store's SQL interface, counting rows written like Cloudflare bills them. */
function countingSql() {
  const db = new DatabaseSync(":memory:");
  const counter = { rowsWritten: 0 };
  const exec: SqlExec = (query: string, ...params: SqlValue[]) => {
    const stmt = db.prepare(query);
    if (/^\s*(insert|update|delete)/i.test(query)) {
      counter.rowsWritten += Number(stmt.run(...params).changes);
      return [];
    }
    return stmt.all(...params) as Record<string, SqlValue>[];
  };
  return { exec, counter, db };
}

const utcDay = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);

async function ingestAll(uploads: Upload[]) {
  const { exec, counter, db } = countingSql();
  const store = new LiveStore(exec);
  const secret = "sim-secret-not-real";
  store.setToken(await hashSecret(secret), uploads[0]?.at ?? 0);
  counter.rowsWritten = 0;
  const days = new Map<string, Day>();
  let slowestMs = 0;
  let biggestBytes = 0;
  for (const u of uploads) {
    const before = counter.rowsWritten;
    const t0 = performance.now();
    const res = await store.ingest({ secret, device: "sim-phone", body: u.body, nowSec: u.at });
    slowestMs = Math.max(slowestMs, performance.now() - t0);
    biggestBytes = Math.max(biggestBytes, u.body.length);
    if (!res.ok) throw new Error(`upload refused: ${res.status}`);
    const d = days.get(utcDay(u.at)) ?? { requests: 0, stored: 0, dropped: 0, rejected: 0, rowsWritten: 0, bytes: 0 };
    d.requests += 1;
    d.stored += res.stored;
    d.dropped += res.dropped;
    d.rejected += res.rejected;
    d.rowsWritten += counter.rowsWritten - before;
    d.bytes += u.body.length;
    days.set(utcDay(u.at), d);
  }
  const storedBytes = Number((db.prepare(`select coalesce(sum(length(points)), 0) as b from batches`).get() as { b: number }).b);
  const batches = Number((db.prepare(`select count(*) as c from batches`).get() as { c: number }).c);
  // The two slow paths, at the end of the week: the daily prune, and reading one
  // day back (what the browser sync will ask for). Rows read = rows scanned.
  const lastAt = uploads.at(-1)?.at ?? 0;
  const beforeRead = Date.now();
  let t0 = performance.now();
  store.prune(lastAt);
  const pruneMs = performance.now() - t0;
  t0 = performance.now();
  const dayStartSec = Math.floor(lastAt / 86_400) * 86_400 - 86_400;
  const dayPoints = store.points(dayStartSec, dayStartSec + 86_400).length;
  const readMs = performance.now() - t0;
  void beforeRead;
  return { store, days, slowestMs, biggestBytes, storedBytes, batches, pruneMs, readMs, dayPoints };
}

// ------------------------------------------------------------- interpretation -----

type Found = { start: number; end: number; lat: number; lon: number };
type Trip = { start: number; end: number; meters: number; type: string };

function readRecords(records: ReturnType<typeof detectStaysAndMoves>) {
  const stays: Found[] = [];
  const trips: Trip[] = [];
  for (const r of records) {
    const start = Date.parse(r.startTime!) / 1000;
    const end = Date.parse(r.endTime!) / 1000;
    if (r.visit) {
      const [lat, lon] = r.visit.topCandidate!.placeLocation!.slice(4).split(",").map(Number);
      stays.push({ start, end, lat, lon });
    } else if (r.activity) {
      trips.push({ start, end, meters: Number(r.activity.distanceMeters ?? 0), type: r.activity.topCandidate?.type ?? "?" });
    }
  }
  return { stays, trips };
}

/**
 * PR5's planned dwell rule, prototyped: phones go quiet when you stop, so a long gap
 * means you stayed put. Hold the last position until shortly before the next fix,
 * leaving time to travel there at a brisk 20 km/h.
 */
function fillGaps(points: Array<[number, number, number]>, speeds: Array<number | null>, gapS = 20 * 60) {
  const out: Array<[number, number, number]> = [];
  for (let i = 0; i < points.length; i++) {
    out.push(points[i]);
    const next = points[i + 1];
    if (!next || next[2] - points[i][2] <= gapS) continue;
    // Only a phone that was standing still when it went quiet: a gap in the middle of
    // a train ride (sparse fixes while moving) is not a stay.
    if ((speeds[i] ?? 0) >= 1) continue;
    const d = metres({ lat: points[i][0], lon: points[i][1] }, { lat: next[0], lon: next[1] });
    const travel = Math.min(Math.max(60, d / (20 / 3.6)), (next[2] - points[i][2]) / 2);
    const holdUntil = Math.round(next[2] - travel);
    if (holdUntil - points[i][2] >= 60) out.push([points[i][0], points[i][1], holdUntil]);
  }
  return out;
}

type Score = {
  truthStays: number;
  found: number;
  partly: number;
  missed: Array<{ name: string; start: number; minutes: number }>;
  extra: number;
  coverage: number;
  startErrMin: number;
  endErrMin: number;
  truthTrips: number;
  trips: number;
  truthKm: number;
  km: number;
};

const median = (v: number[]) => {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[s.length >> 1];
};

function score(w: World, stays: Found[], trips: Trip[]): Score {
  const truth = w.segments.filter((s): s is Stay => s.kind === "stay" && s.end - s.start >= 600);
  const near = (f: Found, s: Stay) => metres(f, s.place) <= 250;
  const overlap = (f: Found, s: Stay) => Math.max(0, Math.min(f.end, s.end) - Math.max(f.start, s.start));
  let found = 0;
  let partly = 0;
  let covered = 0;
  let total = 0;
  const missed: Score["missed"] = [];
  const startErr: number[] = [];
  const endErr: number[] = [];
  for (const s of truth) {
    const dur = s.end - s.start;
    total += dur;
    const hits = stays.filter((f) => near(f, s) && overlap(f, s) > 0);
    const got = hits.reduce((sum, f) => sum + overlap(f, s), 0);
    covered += Math.min(got, dur);
    if (got >= dur * 0.5) {
      found++;
      const first = hits.reduce((a, b) => (a.start < b.start ? a : b));
      const last = hits.reduce((a, b) => (a.end > b.end ? a : b));
      if (s.start > w.start) startErr.push(Math.abs(first.start - s.start) / 60);
      if (s.end < w.end) endErr.push(Math.abs(last.end - s.end) / 60);
    } else if (got > 0) partly++;
    else missed.push({ name: s.place.name, start: s.start, minutes: Math.round(dur / 60) });
  }
  const extra = stays.filter((f) => !truth.some((s) => near(f, s) && overlap(f, s) > 0)).length;
  let truthTrips = 0;
  for (let i = 1; i < truth.length; i++) if (metres(truth[i - 1].place, truth[i].place) > 300) truthTrips++;
  const truthKm = w.segments.reduce((sum, s) => sum + (s.kind === "move" ? s.meters : 0), 0) / 1000;
  return {
    truthStays: truth.length,
    found,
    partly,
    missed,
    extra,
    coverage: covered / total,
    startErrMin: median(startErr),
    endErrMin: median(endErr),
    truthTrips,
    trips: trips.length,
    truthKm,
    km: trips.reduce((s, t) => s + t.meters, 0) / 1000,
  };
}

// --------------------------------------------------------------- edge cases -------

function edgeCases(nowSec: number) {
  const iso = (t: number) => new Date(t * 1000).toISOString();
  const t = nowSec - 600;
  const point = (props: Record<string, unknown>) => ({ type: "Feature", geometry: { type: "Point", coordinates: [-0.1, 51.5] }, properties: props });
  const cases: Array<{ name: string; body: unknown; want: string }> = [
    { name: "Overland: timestamp with a -0700 offset", body: { locations: [point({ timestamp: `${iso(t - 7 * 3600).slice(0, 19)}-0700`, horizontal_accuracy: 10 })] }, want: "1 point" },
    { name: "Overland: trip record (sent when a trip ends)", body: { locations: [point({ type: "trip", mode: "walk", start: iso(t - 900), end: iso(t), distance: 1200, duration: 900 })] }, want: "ignored" },
    { name: "Overland: tracking-stats action feature", body: { locations: [point({ timestamp: iso(t), action: "pause" })] }, want: "ignored" },
    { name: "Overland: only a `current` point, empty batch", body: { locations: [], current: point({ timestamp: iso(t) }) }, want: "nothing" },
    { name: "Overland: visit feature (arrival/departure dates)", body: { locations: [point({ timestamp: iso(t), arrival_date: iso(t - 3600), departure_date: iso(t), horizontal_accuracy: 30 })] }, want: "1 point" },
    { name: "OwnTracks: ping (t = p)", body: { _type: "location", tst: t, lat: 51.5, lon: -0.1, acc: 12, t: "p" }, want: "1 point" },
    { name: "OwnTracks: no acc / vel / batt", body: { _type: "location", tst: t, lat: 51.5, lon: -0.1 }, want: "1 point" },
    { name: "OwnTracks: lwt, status, transition, steps, card", body: [{ _type: "lwt", tst: t }, { _type: "status" }, { _type: "transition", tst: t, lat: 51.5, lon: -0.1, event: "enter" }, { _type: "steps", steps: 10 }, { _type: "card", name: "x" }], want: "ignored" },
    { name: "OwnTracks: encrypted payload", body: { _type: "encrypted", data: "abc" }, want: "unsupported" },
    { name: "OwnTracks: tst in milliseconds (a buggy client)", body: { _type: "location", tst: t * 1000, lat: 51.5, lon: -0.1 }, want: "rejected" },
    { name: "Empty body (OwnTracks friend deletion)", body: null, want: "nothing" },
  ];
  return cases.map((c) => {
    const r = parseLiveBody(c.body, nowSec);
    const got = r.points.length ? `${r.points.length} point` : r.unsupported ? "unsupported" : r.rejected ? "rejected" : r.ignored ? "ignored" : "nothing";
    return { name: c.name, want: c.want, got, ok: got === c.want };
  });
}

// ------------------------------------------------------------------- run -----------

type Result = {
  profile: Profile;
  fixes: Fix[];
  uploads: Upload[];
  days: Map<string, Day>;
  slowestMs: number;
  biggestBytes: number;
  storedBytes: number;
  batches: number;
  pruneMs: number;
  readMs: number;
  dayPoints: number;
  points: LivePoint[];
  usable: number;
  base: ReturnType<typeof readRecords> & { score: Score };
  filled: ReturnType<typeof readRecords> & { score: Score };
};

async function runProfile(w: World, profile: Profile): Promise<Result> {
  const { fixes, uploads } = profile.run(w);
  const ingest = await ingestAll(uploads);
  const points = ingest.store.points(w.start - 86_400, w.end + 86_400);
  const usable = points.filter((p) => p.acc === null || p.acc <= MAX_FIX_ACCURACY_M);
  const path = usable.map((p) => [p.lat, p.lon, p.t] as [number, number, number]);
  const base = readRecords(detectStaysAndMoves(path));
  const filled = readRecords(detectStaysAndMoves(fillGaps(path, usable.map((p) => p.vel))));
  return {
    profile,
    fixes,
    uploads,
    ...ingest,
    points,
    usable: usable.length,
    base: { ...base, score: score(w, base.stays, base.trips) },
    filled: { ...filled, score: score(w, filled.stays, filled.trips) },
  };
}

const pct = (n: number) => `${Math.round(n * 100)}%`;
const fmt = (n: number) => n.toLocaleString("en-GB");
const hhmm = (t: number) => new Date(t * 1000).toISOString().slice(11, 16);
const dayName = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });

function summary(r: Result) {
  const days = [...r.days.values()];
  const max = (k: keyof Day) => Math.max(0, ...days.map((d) => d[k]));
  const sum = (k: keyof Day) => days.reduce((s, d) => s + d[k], 0);
  const peakDay = [...r.days.entries()].sort((a, b) => b[1].requests - a[1].requests)[0];
  return {
    uploads: r.uploads.length,
    perDay: Math.round(r.uploads.length / 7),
    peakRequests: max("requests"),
    peakDay: peakDay ? `${dayName(peakDay[0])} ${peakDay[0].slice(5)}` : "",
    rowsPerDay: Math.round(sum("rowsWritten") / 7),
    peakRows: max("rowsWritten"),
    fixes: r.fixes.length,
    stored: sum("stored"),
    dropped: sum("dropped"),
    rejected: sum("rejected"),
    avgKb: sum("bytes") / Math.max(1, r.uploads.length) / 1024,
    maxKb: r.biggestBytes / 1024,
    storedKb: r.storedBytes / 1024,
    slowestMs: r.slowestMs,
    batches: r.batches,
    pruneMs: r.pruneMs,
    readMs: r.readMs,
    dayPoints: r.dayPoints,
  };
}

// ----------------------------------------------------------------- report ----------

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

/** One day on a small map: true route (grey), fixes received (dots), stays found. */
function dayMap(w: World, r: Result, day: string) {
  const from = Date.parse(`${day}T00:00:00Z`) / 1000;
  const to = from + 86_400;
  const moves = w.segments.filter((s) => s.kind === "move" && s.end > from && s.start < to);
  const truthStays = w.segments.filter((s): s is Stay => s.kind === "stay" && s.end > from && s.start < to && s.end - s.start >= 600);
  const dayPts = r.points.filter((p) => p.t >= from && p.t < to);
  const step = Math.max(1, Math.ceil(dayPts.length / 1500));
  const pts = dayPts.filter((_, i) => i % step === 0);
  const all = [...moves.flatMap((m) => (m.kind === "move" ? m.path : [])), ...truthStays.map((s) => s.place)];
  if (!all.length) return "";
  let minLat = Math.min(...all.map((p) => p.lat));
  let maxLat = Math.max(...all.map((p) => p.lat));
  let minLon = Math.min(...all.map((p) => p.lon));
  let maxLon = Math.max(...all.map((p) => p.lon));
  const padLat = Math.max(0.004, (maxLat - minLat) * 0.12);
  const padLon = Math.max(0.006, (maxLon - minLon) * 0.12);
  minLat -= padLat; maxLat += padLat; minLon -= padLon; maxLon += padLon;
  const W = 300;
  const k = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const H = Math.min(300, Math.max(160, (W * (maxLat - minLat)) / ((maxLon - minLon) * k)));
  const x = (lon: number) => ((lon - minLon) / (maxLon - minLon)) * W;
  const y = (lat: number) => H - ((lat - minLat) / (maxLat - minLat)) * H;
  const inside = (p: { lat: number; lon: number }) => p.lat >= minLat && p.lat <= maxLat && p.lon >= minLon && p.lon <= maxLon;
  const lines = moves
    .map((m) => (m.kind === "move" ? `<polyline points="${m.path.map((p) => `${x(p.lon).toFixed(1)},${y(p.lat).toFixed(1)}`).join(" ")}" class="${m.mode === "subway" ? "tube" : "route"}"/>` : ""))
    .join("");
  const dots = pts
    .filter(inside)
    .map((p) => `<circle cx="${x(p.lon).toFixed(1)}" cy="${y(p.lat).toFixed(1)}" r="1.3" class="${(p.acc ?? 0) > MAX_FIX_ACCURACY_M ? "bad" : "fix"}"/>`)
    .join("");
  const truthRings = truthStays.map((s) => `<circle cx="${x(s.place.lon).toFixed(1)}" cy="${y(s.place.lat).toFixed(1)}" r="9" class="truth"><title>${esc(s.place.name)} ${hhmm(Math.max(s.start, from))}–${hhmm(Math.min(s.end, to - 1))}</title></circle>`).join("");
  const foundDots = (list: Found[], cls: string) =>
    list
      .filter((f) => f.end > from && f.start < to && inside(f))
      .map((f) => `<circle cx="${x(f.lon).toFixed(1)}" cy="${y(f.lat).toFixed(1)}" r="${cls === "base" ? 4.5 : 6.5}" class="${cls}"><title>found ${hhmm(Math.max(f.start, from))}–${hhmm(Math.min(f.end, to - 1))}</title></circle>`)
      .join("");
  return `<svg viewBox="0 0 ${W} ${H.toFixed(0)}" width="${W}" height="${H.toFixed(0)}">${lines}${dots}${truthRings}${foundDots(r.filled.stays, "filled")}${foundDots(r.base.stays, "base")}</svg>`;
}

function timeline(w: World, r: Result, day: string) {
  const from = Date.parse(`${day}T00:00:00Z`) / 1000;
  const bar = (list: Array<{ start: number; end: number }>, cls: string) =>
    list
      .filter((s) => s.end > from && s.start < from + 86_400)
      .map((s) => {
        const a = (Math.max(s.start, from) - from) / 864;
        const b = (Math.min(s.end, from + 86_400) - from) / 864;
        return `<span class="${cls}" style="left:${a.toFixed(2)}%;width:${Math.max(0.3, b - a).toFixed(2)}%"></span>`;
      })
      .join("");
  const truth = w.segments.filter((s) => s.kind === "stay" && s.end - s.start >= 600);
  const ticks = r.points.filter((p, i) => p.t >= from && p.t < from + 86_400 && i % 4 === 0).map((p) => `<i style="left:${((p.t - from) / 864).toFixed(2)}%"></i>`).join("");
  return `<div class="tl"><div class="row"><b>truth</b><div class="lane">${bar(truth, "t")}</div></div>
<div class="row"><b>fixes</b><div class="lane ticks">${ticks}</div></div>
<div class="row"><b>today</b><div class="lane">${bar(r.base.stays, "b")}</div></div>
<div class="row"><b>+gap rule</b><div class="lane">${bar(r.filled.stays, "f")}</div></div></div>`;
}

function report(w: World, results: Result[], edges: ReturnType<typeof edgeCases>, findings: string[]) {
  const rows = results
    .map((r) => {
      const s = summary(r);
      const share = (n: number, of: number) => `${((n / of) * 100).toFixed(1)}%`;
      return `<tr><td><b>${esc(r.profile.label)}</b><br><small>${esc(r.profile.setup)}</small></td>
<td>${fmt(s.uploads)}<br><small>~${fmt(s.perDay)}/day</small></td>
<td class="${s.peakRequests > DAILY_REQUEST_CAP ? "warn" : ""}">${fmt(s.peakRequests)}<br><small>${s.peakDay}</small></td>
<td>${share(s.peakRequests, FREE.workerRequests)}</td>
<td>${fmt(s.rowsPerDay)}<br><small>peak ${fmt(s.peakRows)} (${share(s.peakRows, FREE.doRowsWritten)})</small></td>
<td>${fmt(s.stored)}<br><small>of ${fmt(s.fixes)} recorded</small></td>
<td class="${s.dropped ? "warn" : ""}">${fmt(s.dropped)}</td>
<td>${s.avgKb.toFixed(1)} KB<br><small>max ${s.maxKb.toFixed(0)} KB</small></td>
<td>${s.storedKb.toFixed(0)} KB</td>
<td>${s.slowestMs.toFixed(1)} ms<br><small>prune ${s.pruneMs.toFixed(1)} ms, read a day ${s.readMs.toFixed(1)} ms</small></td><td>0</td></tr>`;
    })
    .join("");
  const quality = results
    .map((r) => {
      const q = (sc: Score) =>
        `<td>${sc.found}/${sc.truthStays}${sc.partly ? ` <small>+${sc.partly} partly</small>` : ""}</td><td>${pct(sc.coverage)}</td><td>${sc.extra}</td><td>${sc.startErrMin.toFixed(0)} / ${sc.endErrMin.toFixed(0)} min</td><td>${sc.trips} <small>of ${sc.truthTrips}</small></td><td>${sc.km.toFixed(1)} <small>of ${sc.truthKm.toFixed(1)}</small></td>`;
      return `<tr><td rowspan="2"><b>${esc(r.profile.label)}</b><br><small>${fmt(r.usable)} usable fixes</small></td><td>today's detector</td>${q(r.base.score)}</tr><tr><td>+ PR5 gap rule</td>${q(r.filled.score)}</tr>`;
    })
    .join("");
  const missed = results
    .map((r) => {
      const m = r.filled.score.missed;
      return `<li><b>${esc(r.profile.label)}</b> (with the gap rule): ${m.length ? m.map((x) => `${esc(x.name)} ${dayName(utcDay(x.start))} ${hhmm(x.start)} (${x.minutes} min)`).join("; ") : "none missed"}</li>`;
    })
    .join("");
  const shownDays = [w.days[0], w.days[1], w.days[2], w.days[5]];
  const maps = shownDays
    .map(
      (day) => `<h3>${dayName(day)} ${day}</h3><div class="maps">${results
        .map((r) => `<figure>${dayMap(w, r, day)}<figcaption>${esc(r.profile.label)}</figcaption>${timeline(w, r, day)}</figure>`)
        .join("")}</div>`,
    )
    .join("");
  const week = w.days
    .map((d) => {
      const from = Date.parse(`${d}T00:00:00Z`) / 1000;
      const items = w.segments
        .filter((s) => s.start >= from && s.start < from + 86_400)
        .map((s) => (s.kind === "stay" ? `<b>${esc(s.place.name)}</b> ${hhmm(s.start)}–${hhmm(s.end)}` : `<span class="mv">${s.mode} ${(s.meters / 1000).toFixed(1)} km</span>`))
        .join(" → ");
      return `<li><b>${dayName(d)}</b>: ${items}</li>`;
    })
    .join("");
  const edgeRows = edges.map((e) => `<tr class="${e.ok ? "" : "warn"}"><td>${esc(e.name)}</td><td>${e.want}</td><td>${e.got}</td></tr>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Live ingest dress rehearsal</title>
<style>
body{font:14px/1.5 system-ui,sans-serif;margin:0;padding:24px 32px;background:#101418;color:#e6e9ec}
h1{margin:0 0 4px}h2{margin:32px 0 8px;border-bottom:1px solid #2a3138;padding-bottom:4px}h3{margin:20px 0 6px}
small{color:#9aa4ad}table{border-collapse:collapse;width:100%;font-size:13px}th,td{border:1px solid #2a3138;padding:6px 8px;text-align:left;vertical-align:top}
th{background:#182027}.warn{background:#4a2a1a}.ok{color:#7fd49b}
.maps{display:flex;flex-wrap:wrap;gap:12px}figure{margin:0;background:#151b20;border:1px solid #2a3138;border-radius:8px;padding:8px;width:300px}
figcaption{font-size:12px;color:#9aa4ad;margin:4px 0}svg{background:#0c1013;border-radius:4px}
.route{fill:none;stroke:#566;stroke-width:2}.tube{fill:none;stroke:#566;stroke-width:2;stroke-dasharray:4 4}
.fix{fill:#4ea3ff}.bad{fill:#ff5d5d}.truth{fill:none;stroke:#eee;stroke-width:1.2;stroke-dasharray:2 2}.base{fill:#39c46b}.filled{fill:none;stroke:#f5a524;stroke-width:2}
.tl{font-size:11px}.row{display:flex;align-items:center;gap:6px;margin:2px 0}.row b{width:52px;font-weight:500;color:#9aa4ad}
.lane{position:relative;flex:1;height:10px;background:#0c1013;border-radius:2px}.lane span{position:absolute;top:1px;height:8px;border-radius:2px}
.lane .t{background:#ddd}.lane .b{background:#39c46b}.lane .f{background:#f5a524}.ticks i{position:absolute;top:0;width:1px;height:10px;background:#4ea3ff;opacity:.5}
.legend span{display:inline-block;margin-right:14px}.mv{color:#9aa4ad}li{margin:3px 0}
</style></head><body>
<h1>Live ingest dress rehearsal</h1>
<p><small>A made-up week (${w.days[0]} to ${w.days[6]}) for a fictional person at public London landmarks, recorded by mock phones and pushed through the real parser, the real Durable Object store and today's stay detection. Generated ${new Date().toISOString().slice(0, 16)}Z by <code>scripts/live-sim/simulate.ts</code>.</small></p>
<h2>Findings</h2><ol>${findings.map((f) => `<li>${f}</li>`).join("")}</ol>
<h2>1. What it costs</h2>
<p><small>Each upload is one Worker request and one Durable Object request. The free plan allows 100,000 of each a day across the whole account (staging and production together), and 100,000 Durable Object rows written. Per-user caps: ${fmt(DAILY_REQUEST_CAP)} uploads and ${fmt(DAILY_POINT_CAP)} points a day, counted by the day an upload arrives. Neon is never touched by an upload.</small></p>
<table><tr><th>Phone setup</th><th>Uploads (week)</th><th>Busiest day</th><th>Of daily Worker budget</th><th>DO rows written/day</th><th>Points stored</th><th>Points dropped</th><th>Upload size</th><th>DO storage</th><th>Slowest store work (Node)</th><th>Neon queries</th></tr>${rows}</table>
<h2>2. What the system makes of it</h2>
<p><small>Stays of 10+ minutes in the true week, compared with what the detector finds in the points that arrived. "Found" means at least half the stay was covered. Times are the median gap between the true and the found arrival / departure. Fixes with accuracy worse than ${MAX_FIX_ACCURACY_M} m are ignored.</small></p>
<table><tr><th>Phone setup</th><th>Detector</th><th>Stays found</th><th>Time covered</th><th>Extra stays</th><th>Arrive / leave error</th><th>Journeys</th><th>Journey km</th></tr>${quality}</table>
<h3>Stays still missed</h3><ul>${missed}</ul>
<h2>3. Days on the map</h2>
<p class="legend"><small><span>grey line: true route (dashed = underground)</span><span style="color:#4ea3ff">● fix received</span><span style="color:#ff5d5d">● fix too inaccurate to use</span><span>◌ true stay</span><span style="color:#39c46b">● stay found today</span><span style="color:#f5a524">○ stay found with the gap rule</span></small></p>
${maps}
<h2>4. Odd payloads</h2><table><tr><th>Payload</th><th>Should be</th><th>Is</th></tr>${edgeRows}</table>
<h2>5. The true week</h2><ul>${week}</ul>
<h2>6. Assumptions</h2><ul>${ASSUMED.map((a) => `<li>${esc(a)}</li>`).join("")}<li>Saturday: mobile data is off from 09:00 until Sunday 10:30, so the phone records but cannot upload; the backlog arrives on Sunday.</li></ul>
</body></html>`;
}

/** Plain-language findings, worked out from the results so a rerun stays honest. */
function findingsFor(results: Result[], edges: ReturnType<typeof edgeCases>): string[] {
  const out: string[] = [];
  const label = (r: Result) => `<b>${esc(r.profile.label)}</b>`;
  out.push(`No upload touches Neon: ${fmt(results.reduce((n, r) => n + r.uploads.length, 0))} uploads across all setups went to the Durable Object only.`);
  for (const r of results) {
    const s = summary(r);
    const b = r.base.score;
    const f = r.filled.score;
    if (s.dropped) {
      out.push(`${label(r)} goes over the daily limits: ${fmt(s.dropped)} points dropped, ${fmt(s.peakRequests)} uploads on the busiest day (${s.peakDay}).`);
    }
    if (b.coverage < 0.6 && f.coverage >= 0.8) {
      out.push(
        `${label(r)}: today's detector finds only ${b.found} of ${b.truthStays} stays, because the phone goes quiet once you stop. Holding the last position across a long silence (PR5's gap rule) finds ${f.found}, covering ${pct(f.coverage)} of the time.`,
      );
    } else if (f.found / f.truthStays < 0.6 && !s.dropped) {
      out.push(`${label(r)} records too little to tell where you stopped: ${f.found} of ${f.truthStays} stays even with the gap rule, from ${fmt(s.stored)} points all week.`);
    }
    if (f.extra > b.extra && b.coverage >= 0.8) {
      out.push(`${label(r)} already works without the gap rule (${b.found}/${b.truthStays} stays); the rule adds ${f.extra - b.extra} false stays, so PR5 should apply it only to phones that fall silent when still (Overland).`);
    }
  }
  const within = results.filter((r) => !summary(r).dropped).map((r) => summary(r).peakRequests);
  const peak = Math.max(...within);
  out.push(`The busiest setup that stays within the limits peaks at ${fmt(peak)} uploads a day: ${((peak / FREE.workerRequests) * 100).toFixed(1)}% of the account's free Worker requests.`);
  const failed = edges.filter((e) => !e.ok);
  out.push(failed.length ? `Odd payloads handled wrongly: ${failed.map((e) => esc(e.name)).join("; ")}.` : `All ${edges.length} odd payloads are handled as intended.`);
  return out;
}

async function main() {
  const w = buildWorld(TODAY);
  const results: Result[] = [];
  for (const p of PROFILES) results.push(await runProfile(w, p));
  const edges = edgeCases(Math.floor(Date.now() / 1000));
  const findings = findingsFor(results, edges);

  console.log(`Week ${w.days[0]} .. ${w.days[6]}\n`);
  for (const r of results) {
    const s = summary(r);
    const b = r.base.score;
    const f = r.filled.score;
    console.log(
      `${r.profile.label.padEnd(36)} uploads ${String(s.uploads).padStart(6)} (peak ${String(s.peakRequests).padStart(5)}/day)  rows/day ${String(s.rowsPerDay).padStart(5)}  stored ${String(s.stored).padStart(6)}  dropped ${String(s.dropped).padStart(6)}  maxKB ${s.maxKb.toFixed(0).padStart(4)}  slowest ${s.slowestMs.toFixed(1)}ms  rows ${s.batches} prune ${s.pruneMs.toFixed(1)}ms read-day ${s.readMs.toFixed(1)}ms (${s.dayPoints} pts)`,
    );
    console.log(
      `${"".padEnd(36)} stays found ${b.found}/${b.truthStays} -> ${f.found}/${f.truthStays} with gap rule; covered ${pct(b.coverage)} -> ${pct(f.coverage)}; extra ${b.extra}/${f.extra}; trips ${b.trips}/${f.trips} of ${b.truthTrips}`,
    );
  }
  console.log("\nFindings:");
  for (const f of findings) console.log(`  - ${f.replace(/<[^>]+>/g, "")}`);
  console.log("\nOdd payloads:");
  for (const e of edges) console.log(`  ${e.ok ? "ok  " : "FAIL"} ${e.name}: want ${e.want}, got ${e.got}`);

  mkdirSync(OUT, { recursive: true });
  writeFileSync(resolve(OUT, "report.html"), report(w, results, edges, findings));
  writeFileSync(
    resolve(OUT, "summary.json"),
    JSON.stringify(results.map((r) => ({ id: r.profile.id, ...summary(r), base: r.base.score, filled: r.filled.score })), null, 1),
  );
  // --dump id,id: the uploads, in order, for replaying against a real server (serve.mjs).
  for (const id of (arg("dump") ?? "").split(",").filter(Boolean)) {
    const r = results.find((x) => x.profile.id === id);
    if (!r) throw new Error(`no profile ${id}`);
    const sent = r.uploads.reduce((sum, u) => sum + u.fixes, 0);
    writeFileSync(resolve(OUT, `uploads-${id}.json`), JSON.stringify({ id, expectPoints: summary(r).stored, sentPoints: sent, uploads: r.uploads }));
  }
  console.log(`\nReport: ${resolve(OUT, "report.html")}`);
}

await main();

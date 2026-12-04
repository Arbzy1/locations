/**
 * Builds data/sample-location-history.json: two years of made-up Timeline for the demo
 * login, centred on central London. Deterministic (fixed seed), so the file only
 * changes when this script does.
 *
 *   node scripts/demo/generate-demo.mjs
 *
 * The person is fictional; every place is a public landmark (see places.mjs).
 */
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AWAY, HOME, LONDON, WORK } from "./places.mjs";

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), "../../data/sample-location-history.json");
const FIRST_DAY = "2024-12-01";
const LAST_DAY = "2026-11-30";

// ---- deterministic randomness -------------------------------------------------
let seed = 20241201;
function rand() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const chance = (p) => rand() < p;
const between = (a, b) => Math.round(a + rand() * (b - a));
const pick = (list) => list[Math.floor(rand() * list.length)];
function weighted(entries) {
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of entries) if ((r -= w) <= 0) return v;
  return entries[entries.length - 1][0];
}

// ---- time ------------------------------------------------------------------------
const DAY_MS = 86_400_000;
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const weekday = (d) => new Date(`${d}T12:00:00Z`).getUTCDay(); // 0 Sun .. 6 Sat
function nthSunday(year, month, n) {
  // n > 0: nth Sunday; n = -1: last Sunday.
  if (n === -1) {
    const last = new Date(Date.UTC(year, month + 1, 0));
    return last.getUTCDate() - last.getUTCDay();
  }
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return 1 + ((7 - first) % 7) + (n - 1) * 7;
}
/** Hours ahead of UTC for a zone on a date (day-level DST is close enough here). */
function offset(zone, date) {
  const [y, m, d] = date.split("-").map(Number);
  const md = m * 100 + d;
  const euSummer = md >= 300 + nthSunday(y, 2, -1) && md < 1000 + nthSunday(y, 9, -1);
  if (zone === "cet") return euSummer ? 2 : 1;
  if (zone === "ny") {
    const usSummer = md >= 300 + nthSunday(y, 2, 2) && md < 1100 + nthSunday(y, 10, 1);
    return usSummer ? -4 : -5;
  }
  return euSummer ? 1 : 0; // uk and lis
}
const iso = (date, minutes, zone) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + (minutes - offset(zone, date) * 60) * 60_000).toISOString();

// ---- geometry --------------------------------------------------------------------
function km(a, b) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const geo = (lat, lon) => `geo:${lat.toFixed(6)},${lon.toFixed(6)}`;

const MODE = {
  walking: { type: "walking", kmh: 4.8, factor: 1.25, wait: 0 },
  cycling: { type: "cycling", kmh: 15, factor: 1.3, wait: 2 },
  bus: { type: "in bus", kmh: 13, factor: 1.4, wait: 5 },
  subway: { type: "in subway", kmh: 27, factor: 1.3, wait: 6 },
  train: { type: "in train", kmh: 0, factor: 1.15, wait: 8 },
  car: { type: "in passenger vehicle", kmh: 0, factor: 1.35, wait: 2 },
  flying: { type: "flying", kmh: 780, factor: 1.05, wait: 0 },
};
function speed(mode, distKm) {
  if (mode === "train") return distKm > 60 ? 115 : 50;
  if (mode === "car") return distKm > 15 ? 72 : 26;
  return MODE[mode].kmh;
}

// ---- the record stream -----------------------------------------------------------
const records = [];
let cur = HOME;
let date = FIRST_DAY;
let t = 0; // local minutes since midnight in cur.zone

function stay(place, minutes) {
  const end = Math.min(t + Math.max(minutes, 5), 1439);
  if (end <= t) return;
  records.push({
    startTime: iso(date, t, place.zone),
    endTime: iso(date, end, place.zone),
    visit: { hierarchyLevel: 0, topCandidate: { placeID: place.id, semanticType: place.type, name: place.name, placeLocation: geo(place.lat, place.lon) } },
  });
  t = end;
  cur = place;
}

function go(to, mode) {
  const from = cur;
  const straight = km(from, to);
  const dist = straight * MODE[mode].factor;
  const minutes = Math.max(3, Math.round((dist / speed(mode, dist)) * 60 + MODE[mode].wait));
  const startIso = iso(date, t, from.zone);
  // Arrival is written in the destination's clock, which may differ after a flight.
  const shift = (offset(to.zone, date) - offset(from.zone, date)) * 60;
  const endT = Math.min(t + minutes + shift, 1438);
  if (endT <= t + 1) {
    // Out of day: arrive without a journey rather than write one that ends before it starts.
    cur = to;
    return;
  }
  const endIso = iso(date, endT, to.zone);
  records.push({
    startTime: startIso,
    endTime: endIso,
    activity: { start: geo(from.lat, from.lon), end: geo(to.lat, to.lon), distanceMeters: Math.round(dist * 1000), topCandidate: { type: MODE[mode].type } },
  });
  // A few breadcrumbs that bow away from the straight line, so routes look travelled.
  if (mode !== "flying" || straight > 0) {
    const n = mode === "flying" ? 4 : Math.min(8, Math.max(2, Math.round(straight / 0.9)));
    const bow = (mode === "flying" ? 0.04 : 0.08) * (rand() - 0.5) * 2;
    const path = [];
    const startMs = Date.parse(startIso);
    const span = Date.parse(endIso) - startMs;
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const off = Math.sin(Math.PI * f) * bow;
      const lat = from.lat + (to.lat - from.lat) * f - (to.lon - from.lon) * off;
      const lon = from.lon + (to.lon - from.lon) * f + (to.lat - from.lat) * off;
      path.push({ point: geo(lat, lon), time: new Date(startMs + span * f).toISOString() });
    }
    records.push({ startTime: startIso, endTime: endIso, timelinePath: path });
  }
  t = endT;
  cur = to;
}

/** Choose how to get somewhere in a city by distance. */
function cityMode(to, { bikes = 0.45, metro = true } = {}) {
  const d = km(cur, to);
  const winter = [11, 12, 1, 2].includes(Number(date.slice(5, 7)));
  if (d < 1.2) return "walking";
  if (d < 5) return weighted([["cycling", winter ? bikes * 0.5 : bikes], ["bus", 0.2], [metro ? "subway" : "bus", 0.2], ["walking", 0.12]]);
  return weighted([[metro ? "subway" : "bus", 0.55], ["train", 0.2], ["bus", 0.12], ["cycling", winter ? 0.03 : 0.1]]);
}
const travel = (to, opts) => go(to, cityMode(to, opts));

function endDay() {
  stay(cur, 1439 - t);
}

// ---- London days -----------------------------------------------------------------
const monthsIn = (d) => (Number(d.slice(0, 4)) - 2024) * 12 + Number(d.slice(5, 7)) - 12;
/** New places unlock month by month, so "Firsts" and new-place counts keep growing. */
const unlocked = (list, d, base) => list.slice(0, Math.min(list.length, base + Math.floor(monthsIn(d) / 2)));

function evening() {
  const choice = weighted([["home", 0.4], ["gym", 0.2], ["social", 0.27], ["shop", 0.13]]);
  if (choice === "gym") {
    travel(LONDON.gym);
    stay(LONDON.gym, between(50, 80));
  } else if (choice === "shop") {
    travel(LONDON.supermarket);
    stay(LONDON.supermarket, between(20, 40));
  } else if (choice === "social") {
    const spot = pick(unlocked(LONDON.evening, date, 4));
    travel(spot);
    stay(spot, between(90, 200));
  }
  if (cur !== HOME) go(HOME, t > 22 * 60 ? weighted([["bus", 0.5], ["subway", 0.4], ["walking", 0.1]]) : cityMode(HOME));
}

function weekdayAtWork() {
  stay(HOME, between(450, 525) - t);
  const commute = weighted([["cycling", 0.45], ["walking", 0.25], ["bus", 0.15], ["subway", 0.15]]);
  go(WORK, commute === "cycling" && [12, 1, 2].includes(Number(date.slice(5, 7))) && chance(0.5) ? "bus" : commute);
  stay(WORK, between(735, 775) - t);
  if (chance(0.45)) {
    const lunch = pick(LONDON.lunch);
    go(lunch, "walking");
    stay(lunch, between(30, 50));
    go(WORK, "walking");
  }
  stay(WORK, between(1050, 1125) - t);
  if (chance(0.6)) {
    go(HOME, commute === "cycling" ? "cycling" : cityMode(HOME));
    stay(HOME, between(30, 90));
  }
  evening();
  endDay();
}

function workFromHome() {
  stay(HOME, between(600, 690) - t);
  const coffee = { ...LONDON.supermarket, id: "demo-clerkenwell-green", name: "Clerkenwell Green", lat: 51.5233, lon: -0.105 };
  go(coffee, "walking");
  stay(coffee, between(25, 45));
  go(HOME, "walking");
  stay(HOME, between(1020, 1080) - t);
  evening();
  endDay();
}

function weekendInLondon(isSunday) {
  stay(HOME, between(540, 660) - t);
  const outings = isSunday ? between(1, 2) : between(1, 3);
  for (let i = 0; i < outings && t < 1080; i++) {
    const spot = pick(unlocked(LONDON.weekend, date, 6));
    const far = km(cur, spot) > 8;
    go(spot, far && chance(0.3) ? "car" : cityMode(spot));
    stay(spot, between(70, 180));
  }
  if (!isSunday && chance(0.5)) {
    const spot = pick(unlocked(LONDON.evening, date, 4));
    travel(spot);
    stay(spot, between(90, 180));
  }
  if (cur !== HOME) go(HOME, cityMode(HOME));
  endDay();
}

function londonDay() {
  const wd = weekday(date);
  if (wd === 0 || wd === 6) return weekendInLondon(wd === 0);
  if ((wd === 5 && chance(0.5)) || (wd === 1 && chance(0.15))) return workFromHome();
  return weekdayAtWork();
}

// ---- trips -----------------------------------------------------------------------
const S = LONDON.stations;
const A = LONDON.airports;

/** Leave home for a station or airport. */
function leaveLondon(hub, startAt) {
  stay(HOME, startAt - t);
  go(hub, km(HOME, hub) > 10 ? "train" : cityMode(hub, { bikes: 0 }));
  stay(hub, hub.id.includes("airport") || hub.id.includes("heathrow") || hub.id.includes("gatwick") || hub.id.includes("stansted") ? between(90, 140) : between(15, 30));
}
function comeHome(hub) {
  stay(hub, 15);
  go(HOME, km(hub, HOME) > 10 ? "train" : cityMode(HOME, { bikes: 0 }));
  endDay();
}
/** One sightseeing day from where you are staying. */
function sightseeing(city, opts = {}) {
  stay(city.stay, between(510, 600) - t);
  const seen = [...city.sights].sort(() => rand() - 0.5).slice(0, between(2, 4));
  for (const s of seen) {
    if (t > 1140) break;
    travel(s, opts);
    stay(s, between(60, 160));
  }
  if (cur !== city.stay) travel(city.stay, opts);
  endDay();
}
function dayTrip(city, { bike = false } = {}) {
  const hub = { brighton: S.victoria, oxford: S.paddington, cambridge: S.kingsCross, bath: S.paddington }[city];
  const c = AWAY[city];
  leaveLondon(hub, between(480, 560));
  go(c.arrive, "train");
  for (const s of c.sights) {
    go(s, bike ? "cycling" : "walking");
    stay(s, between(50, 120));
  }
  go(c.arrive, bike ? "cycling" : "walking");
  stay(c.arrive, 20);
  go(hub, "train");
  comeHome(hub);
}

/** A multi-day trip: travel out, days there, travel back. */
function trip(city, start, end, how) {
  const c = AWAY[city];
  const days = [];
  for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
  records.push({
    startTime: iso(start, 0, "uk"),
    endTime: iso(end, 1439, "uk"),
    timelineMemory: { destinations: [{ identifier: c.stay.id }], distanceFromOriginKms: Math.round(km(HOME, c.stay)) },
  });
  return days.map((d, i) => () => {
    if (i === 0) {
      if (how.car) {
        stay(HOME, between(480, 540));
        go(c.stay, "car");
      } else {
        leaveLondon(how.hub, between(500, 620));
        go(how.arrive ?? c.arrive, how.flight ? "flying" : "train");
        stay(cur, how.flight ? between(30, 50) : 15);
        go(c.stay, how.transfer ?? "walking");
      }
      stay(c.stay, between(40, 90));
      const s = pick(c.sights);
      travel(s, how.cityOpts);
      stay(s, between(60, 120));
      travel(c.stay, how.cityOpts);
      return endDay();
    }
    if (i === days.length - 1) {
      // Long flights west land hours later on the clock, so leave first thing.
      stay(c.stay, (how.early ? between(330, 360) : between(540, 660)) - t);
      if (how.car) {
        go(HOME, "car");
        return endDay();
      }
      go(how.arrive ?? c.arrive, how.transfer ?? "walking");
      stay(cur, how.flight ? between(90, 130) : 20);
      go(how.hub, how.flight ? "flying" : "train");
      return comeHome(how.hub);
    }
    if (how.extra && i === 2) {
      stay(c.stay, 540 - t);
      go(how.extra, "train");
      stay(how.extra, between(150, 210));
      go(c.stay, "train");
      return endDay();
    }
    if (how.drives && chance(0.6)) {
      // Road-trip days: drive between the sights.
      stay(c.stay, between(510, 570) - t);
      for (const s of [...c.sights].sort(() => rand() - 0.5).slice(0, 2)) {
        go(s, "car");
        stay(s, between(90, 180));
      }
      go(c.stay, "car");
      return endDay();
    }
    return sightseeing(c, how.cityOpts);
  });
}

const plan = new Map();
const add = (fns, start) => fns.forEach((fn, i) => plan.set(addDays(start, i), fn));
const tripAt = (city, start, end, how) => add(trip(city, start, end, how), start);

tripAt("edinburgh", "2024-12-21", "2024-12-27", { hub: S.kingsCross });
tripAt("paris", "2025-02-14", "2025-02-16", { hub: S.stPancras, cityOpts: { bikes: 0.1 } });
tripAt("cotswolds", "2025-04-18", "2025-04-21", { car: true, drives: true });
tripAt("barcelona", "2025-05-24", "2025-05-30", { hub: A.gatwick, arrive: AWAY.barcelona.airport, flight: true, transfer: "train", cityOpts: { bikes: 0.1 } });
plan.set("2025-07-05", () => dayTrip("brighton"));
tripAt("lakes", "2025-08-09", "2025-08-15", { car: true, drives: true });
plan.set("2025-09-13", () => dayTrip("oxford"));
tripAt("newYork", "2025-10-17", "2025-10-25", { hub: A.heathrow, arrive: AWAY.newYork.airport, flight: true, transfer: "car", early: true, cityOpts: { bikes: 0.05 } });
tripAt("manchester", "2025-12-20", "2025-12-28", { hub: S.euston, cityOpts: { bikes: 0 } });
tripAt("amsterdam", "2026-02-27", "2026-03-01", { hub: S.stPancras, cityOpts: { bikes: 0.8, metro: false } });
tripAt("cornwall", "2026-04-03", "2026-04-06", { hub: S.paddington, transfer: "bus", cityOpts: { bikes: 0, metro: false } });
tripAt("lisbon", "2026-05-15", "2026-05-21", { hub: A.heathrow, arrive: AWAY.lisbon.airport, flight: true, transfer: "subway", extra: AWAY.lisbon.dayTrip, cityOpts: { bikes: 0 } });
plan.set("2026-06-20", () => dayTrip("cambridge", { bike: true }));
tripAt("rome", "2026-07-24", "2026-07-31", { hub: A.stansted, arrive: AWAY.rome.airport, flight: true, transfer: "train", cityOpts: { bikes: 0 } });
plan.set("2026-09-12", () => dayTrip("bath"));
tripAt("edinburgh", "2026-10-09", "2026-10-11", { hub: S.kingsCross });

// Phone off or lost: whole days with nothing recorded, for the Gaps page.
const GAPS = new Set();
for (const [from, n] of [["2025-03-03", 7], ["2026-01-12", 3], ["2025-11-05", 1]]) {
  for (let i = 0; i < n; i++) GAPS.add(addDays(from, i));
}

for (; date <= LAST_DAY; date = addDays(date, 1)) {
  t = 0;
  if (GAPS.has(date)) continue;
  (plan.get(date) ?? londonDay)();
}

records.sort((a, b) => a.startTime.localeCompare(b.startTime));
writeFileSync(OUT, JSON.stringify(records));
const visits = records.filter((r) => r.visit).length;
const activities = records.filter((r) => r.activity).length;
console.log(`Wrote ${records.length} records (${visits} visits, ${activities} journeys) to ${OUT}`);

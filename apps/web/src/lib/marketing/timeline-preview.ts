/**
 * A quick look at a Timeline export before any account exists: worked out in the
 * browser from the parsed file, never sent anywhere.
 */
import type { ActivityDraft, VisitDraft } from '@locations/db/pure';

export type PreviewPlace = { key: string; name: string; visits: number; hours: number; lat: number; lon: number };
export type PreviewMode = { mode: string; journeys: number; miles: number };
export type TimelinePreview = {
  first: string | null;
  last: string | null;
  days: number;
  visits: number;
  journeys: number;
  miles: number;
  modes: PreviewMode[];
  years: { year: string; days: number }[];
  places: PreviewPlace[];
  /** Visit spots for the map, [lon, lat, visits], merged to about 100 m. */
  spots: [number, number, number][];
};

const METRES_PER_MILE = 1609.344;
/** Google types that say how it knows a place, not what it is. */
const NOT_A_NAME = /^(unknown|aliased location|searched address)$/i;
const PREFIX = /^(?:aliased location|searched address|inferred home|inferred work)\s*,\s*/i;

function placeName(v: VisitDraft): string | null {
  const google = v.googleName?.trim().replace(PREFIX, '').trim();
  if (google) return google;
  const type = (v.semanticType ?? '').replace(/_/g, ' ').trim();
  if (!type || NOT_A_NAME.test(type)) return null;
  if (/home$/i.test(type)) return 'Home';
  if (/work$/i.test(type)) return 'Work';
  return type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
}

export function timelinePreview(
  visits: VisitDraft[],
  activities: ActivityDraft[],
  opts: { places?: number; spots?: number } = {},
): TimelinePreview {
  const dates = new Set<string>();
  for (const v of visits) dates.add(v.date);
  for (const a of activities) dates.add(a.date);
  const sorted = [...dates].sort();

  const byYear = new Map<string, number>();
  for (const d of sorted) byYear.set(d.slice(0, 4), (byYear.get(d.slice(0, 4)) ?? 0) + 1);

  const byMode = new Map<string, PreviewMode>();
  let metres = 0;
  for (const a of activities) {
    const m = byMode.get(a.mode) ?? { mode: a.mode, journeys: 0, miles: 0 };
    m.journeys += 1;
    m.miles += (a.distanceMeters || 0) / METRES_PER_MILE;
    byMode.set(a.mode, m);
    metres += a.distanceMeters || 0;
  }

  const places = new Map<string, PreviewPlace>();
  const spots = new Map<string, [number, number, number]>();
  for (const v of visits) {
    const key = v.placeKey || v.cluster;
    const p = places.get(key) ?? { key, name: '', visits: 0, hours: 0, lat: v.lat, lon: v.lon };
    p.visits += 1;
    p.hours += (v.durationMinutes || 0) / 60;
    if (!p.name) p.name = placeName(v) ?? '';
    places.set(key, p);
    const spot = `${v.lat.toFixed(3)},${v.lon.toFixed(3)}`;
    const s = spots.get(spot) ?? [Number(v.lon.toFixed(3)), Number(v.lat.toFixed(3)), 0];
    s[2] += 1;
    spots.set(spot, s);
  }

  return {
    first: sorted[0] ?? null,
    last: sorted.at(-1) ?? null,
    days: sorted.length,
    visits: visits.length,
    journeys: activities.length,
    miles: Math.round(metres / METRES_PER_MILE),
    modes: [...byMode.values()]
      .map((m) => ({ ...m, miles: Math.round(m.miles) }))
      .sort((a, b) => b.miles - a.miles || b.journeys - a.journeys),
    years: [...byYear.entries()].map(([year, days]) => ({ year, days })),
    places: [...places.values()]
      .map((p) => ({ ...p, hours: Math.round(p.hours) }))
      .sort((a, b) => b.visits - a.visits || b.hours - a.hours)
      .slice(0, opts.places ?? 10),
    spots: [...spots.values()].sort((a, b) => b[2] - a[2]).slice(0, opts.spots ?? 20_000),
  };
}

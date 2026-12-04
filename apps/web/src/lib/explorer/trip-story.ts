import { formatDate, formatMilesOrKm, type DistanceUnit } from '../../utils/format';

/** One day's facts from /api/trips/summary. */
export type TripDayFacts = {
  date: string;
  home: boolean;
  places: number;
  mode_miles: Record<string, number>;
  longest: { mode: string; miles: number } | null;
};

export type TripStory = {
  /** e.g. "3 days away from home, drove 150 mi" */
  headline: string;
  /** e.g. "Longest journey 120 mi by car on Fri, 16 Oct 2026 · 14 stops" */
  detail: string;
};

/** A mode becomes a phrase: "drove 150 mi", "40 mi by train". */
function modePhrase(mode: string, miles: string): string {
  switch (mode) {
    case 'car':
      return `drove ${miles}`;
    case 'flying':
      return `flew ${miles}`;
    case 'walking':
      return `walked ${miles}`;
    case 'cycling':
      return `cycled ${miles}`;
    case 'train':
    case 'bus':
    case 'subway':
      return `${miles} by ${mode}`;
    default:
      return `travelled ${miles}`;
  }
}

function byMode(mode: string): string {
  if (mode === 'car') return ' by car';
  if (mode === 'flying') return ' by air';
  if (mode === 'walking') return ' on foot';
  if (mode === 'cycling') return ' by bike';
  if (mode === 'train' || mode === 'bus' || mode === 'subway') return ` by ${mode}`;
  return '';
}

const capitalise = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/**
 * Says what happened over a run of days without needing place names: whether the
 * days were spent away from home, how most of the distance was covered, and the
 * longest single journey. `knowsHome` is false when no stay is ever tagged Home,
 * so "away" would be a guess.
 */
export function describeTrip(
  dates: string[],
  facts: TripDayFacts[],
  opts: { unit: DistanceUnit; knowsHome: boolean },
): TripStory | null {
  const wanted = new Set(dates);
  const days = facts.filter((f) => wanted.has(f.date));
  if (!days.length) return null;

  const n = dates.length;
  let lead = `${n} days`;
  if (opts.knowsHome) {
    const away = days.filter((d) => !d.home).length;
    if (away === days.length) lead = `${n} days away from home`;
    else if (away === 0) lead = `${n} days around home`;
    else lead = `${n} days, ${away} away from home`;
  }

  const miles: Record<string, number> = {};
  for (const d of days) {
    for (const [mode, m] of Object.entries(d.mode_miles)) miles[mode] = (miles[mode] ?? 0) + m;
  }
  const total = Object.values(miles).reduce((a, b) => a + b, 0);
  const movement = Object.entries(miles)
    .filter(([, m]) => m >= 0.5)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    // A second mode is worth naming only when it carried a real share of the distance.
    .filter(([, m], i) => i === 0 || m >= total * 0.2)
    .map(([mode, m]) => modePhrase(mode, formatMilesOrKm(m, opts.unit)));
  const headline = capitalise([lead, movement.join(' and ')].filter(Boolean).join(', '));

  let longest: TripDayFacts | undefined;
  for (const d of days) {
    if (!d.longest || d.longest.miles < 1) continue;
    if (!longest?.longest || d.longest.miles > longest.longest.miles) longest = d;
  }
  const stops = days.reduce((sum, d) => sum + d.places, 0);
  const detail = [
    longest?.longest
      ? `Longest journey ${formatMilesOrKm(longest.longest.miles, opts.unit)}${byMode(longest.longest.mode)} on ${formatDate(longest.date)}`
      : null,
    stops ? `${stops} ${stops === 1 ? 'stop' : 'stops'}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return { headline, detail };
}

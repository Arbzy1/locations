import type { ActivityRow, VisitRow } from "./schema.js";
import { METERS_TO_MILES } from "./geo.js";

export type ActivityGuess = {
  id: string;
  label: string;
};

export type ActivityGuessCount = ActivityGuess & { count: number };

export type CoverageBadge = {
  id: string;
  label: string;
  earned: boolean;
  detail: string;
};

export type BadgeSummary = {
  coveragePercent: number;
  daysWithData: number;
  spanDays: number;
  uniquePlaces: number;
  visitCount: number;
  badges: CoverageBadge[];
};

const HOUR_FORMATS = new Map<string, Intl.DateTimeFormat>();

export function hourFromStart(start: string, timeZone?: string | null): number {
  const d = new Date(start);
  if (Number.isNaN(d.getTime())) return 12;
  const tz = timeZone?.trim();
  if (!tz) return d.getUTCHours();
  try {
    let fmt = HOUR_FORMATS.get(tz);
    if (!fmt) {
      fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        hour: "numeric",
        hourCycle: "h23",
      });
      HOUR_FORMATS.set(tz, fmt);
    }
    const raw = fmt.formatToParts(d).find((p) => p.type === "hour")?.value;
    const hour = Number(raw);
    if (Number.isFinite(hour)) return hour === 24 ? 0 : hour;
  } catch {
    // Fall back to UTC if an invalid timezone string was supplied.
  }
  return d.getUTCHours();
}

/** Heuristic only: dwell + hour + Google semantic type. No coordinates, no LLM. */
export function guessActivityLabel(input: {
  semanticType: string;
  durationMinutes: number;
  start: string;
  timezone?: string | null;
}): ActivityGuess {
  const type = (input.semanticType || "").toLowerCase();
  const hour = hourFromStart(input.start, input.timezone);
  const mins = input.durationMinutes;

  if (type === "home") {
    if (mins >= 360) return { id: "home_long", label: "At home" };
    return { id: "home", label: "Home stop" };
  }
  if (type === "work") {
    if (mins >= 180) return { id: "work_day", label: "Workday" };
    return { id: "work", label: "At work" };
  }
  if (mins >= 480 && (hour >= 20 || hour < 8)) {
    return { id: "overnight", label: "Overnight stay" };
  }
  if (/restaurant|cafe|coffee|food|meal|bar/.test(type) && mins >= 20) {
    return { id: "meal", label: "A meal" };
  }
  if (/gym|fitness|sport/.test(type)) return { id: "exercise", label: "Exercise" };
  if (/school|university|college/.test(type)) return { id: "school", label: "School" };
  if (/airport|transit|station|subway/.test(type)) {
    return { id: "transit", label: "In transit" };
  }
  if (/park|outdoor/.test(type)) return { id: "outdoors", label: "Outdoors" };
  if (/shop|store|mall|supermarket|grocery/.test(type)) {
    return { id: "errand", label: "Errand" };
  }
  if (hour >= 6 && hour < 10 && mins < 90) {
    return { id: "morning", label: "Morning stop" };
  }
  if (hour >= 17 && hour < 21 && mins >= 30) {
    return { id: "evening", label: "Evening stop" };
  }
  if (mins >= 120) return { id: "long_stay", label: "Long stay" };
  return { id: "stop", label: "A stop" };
}

export function computeActivityGuesses(
  visits: VisitRow[],
  timezone?: string | null,
): ActivityGuessCount[] {
  const counts = new Map<string, ActivityGuessCount>();
  for (const v of visits) {
    const guess = guessActivityLabel({
      semanticType: v.semanticType,
      durationMinutes: v.durationMinutes,
      start: v.start,
      timezone,
    });
    const prev = counts.get(guess.id);
    if (prev) prev.count += 1;
    else counts.set(guess.id, { ...guess, count: 1 });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

function utcDaySpan(first: string, last: string): number {
  const a = Date.parse(`${first}T00:00:00Z`);
  const b = Date.parse(`${last}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return Math.round((b - a) / 86_400_000) + 1;
}

export function computeBadges(input: {
  visits: VisitRow[];
  activities: ActivityRow[];
  allDates: string[];
}): BadgeSummary {
  const dates = [...input.allDates].sort();
  const daysWithData = dates.length;
  const spanDays = dates.length ? utcDaySpan(dates[0], dates[dates.length - 1]) : 0;
  const coveragePercent =
    spanDays > 0 ? Math.round((daysWithData / spanDays) * 1000) / 10 : 0;
  // A place is a place key where Google gave one; the cluster is only a coarse area.
  const uniquePlaces = new Set(input.visits.map((v) => v.placeKey ?? v.cluster)).size;
  const progress = (n: number, goal: number, unit: string) =>
    n >= goal ? `${n.toLocaleString()} ${unit}` : `${n.toLocaleString()} of ${goal.toLocaleString()} ${unit}`;
  const visitCount = input.visits.length;
  let walkMiles = 0;
  for (const a of input.activities) {
    if (a.mode === "walking") walkMiles += a.distanceMeters * METERS_TO_MILES;
  }

  const badges: CoverageBadge[] = [
    {
      id: "first_import",
      label: "First import",
      earned: visitCount > 0,
      detail: visitCount > 0 ? "Timeline visits are in" : "Import a Timeline export",
    },
    {
      id: "week_tracked",
      label: "Week of history",
      earned: daysWithData >= 7,
      detail: progress(daysWithData, 7, "days of Timeline"),
    },
    {
      id: "month_tracked",
      label: "Month of history",
      earned: daysWithData >= 28,
      detail: progress(daysWithData, 28, "days of Timeline"),
    },
    {
      id: "hundred_places",
      label: "Hundred places",
      earned: uniquePlaces >= 100,
      detail: progress(uniquePlaces, 100, "places"),
    },
    {
      id: "thousand_visits",
      label: "Thousand visits",
      earned: visitCount >= 1000,
      detail: progress(visitCount, 1000, "visits"),
    },
    {
      id: "walker",
      label: "Walker",
      earned: walkMiles >= 50,
      detail: "At least 50 mi (80 km) recorded as walking",
    },
    {
      id: "coverage_half",
      label: "Half coverage",
      earned: coveragePercent >= 50,
      detail: `${coveragePercent}% of days in the span have Timeline`,
    },
  ];

  return {
    coveragePercent,
    daysWithData,
    spanDays,
    uniquePlaces,
    visitCount,
    badges,
  };
}

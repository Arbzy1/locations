import { formatDate } from '../../utils/format';

export type GapRange = { start: string; end: string; days: number };

const DAY_MS = 86_400_000;
/** Noon UTC, so a clock change can never move a date across midnight. */
const toNoon = (iso: string) => Date.parse(`${iso}T12:00:00Z`);
const toIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Runs of missing calendar days between imported days, newest first. */
export function gapRanges(dates: readonly string[]): GapRange[] {
  const sorted = [...new Set(dates)].sort();
  const out: GapRange[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const prev = toNoon(sorted[i - 1]);
    const cur = toNoon(sorted[i]);
    const diff = Math.round((cur - prev) / DAY_MS);
    if (diff > 1) out.push({ start: toIso(prev + DAY_MS), end: toIso(cur - DAY_MS), days: diff - 1 });
  }
  return out.reverse();
}

/** "Sun 3 Mar 2019" for one day, "Sat 16 Mar 2019 to Sun 17 Mar 2019" for a range. */
export function formatDayRange(start: string, end: string): string {
  return start === end ? formatDate(start) : `${formatDate(start)} to ${formatDate(end)}`;
}

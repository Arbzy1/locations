/**
 * Helpers for editing stays. Times are edited as the clock time written in the item
 * (local to where you were), keeping the item's own date and UTC offset.
 */
import { useQueryClient } from '@tanstack/react-query';

const OFFSET = /(Z|[+-]\d{2}:\d{2})$/;

/** "09:30" from "2024-06-01T09:30:00.000+01:00". */
export function clockOf(iso: string): string {
  return iso.slice(11, 16);
}

/** The offset an item was recorded with ("+01:00", "Z"); "Z" when it has none. */
export function offsetOf(iso: string): string {
  return OFFSET.exec(iso)?.[1] ?? 'Z';
}

/** Same date and offset as `iso`, at clock time `hhmm`. */
export function withClock(iso: string, hhmm: string): string {
  return `${iso.slice(0, 10)}T${hhmm}:00.000${offsetOf(iso)}`;
}

/** The browser's offset on a date, as "+01:00", for stays added to a day with no items. */
export function localOffset(date: string): string {
  const minutes = -new Date(`${date}T12:00:00`).getTimezoneOffset();
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

/** A timestamp on `date` at `hhmm` with `offset`. */
export function stamp(date: string, hhmm: string, offset: string): string {
  return `${date}T${hhmm}:00.000${offset}`;
}

/**
 * New start and end for a stay from two clock times. An end clock earlier than the
 * start clock means the next day. A clock that was not changed keeps its seconds.
 */
export function stayTimes(start: string, end: string, startClock: string, endClock: string) {
  // A clock left as it was keeps its exact time, seconds included.
  const newStart = clockOf(start) === startClock ? start : withClock(start, startClock);
  if (clockOf(end) === endClock && Date.parse(end) > Date.parse(newStart)) return { start: newStart, end };
  let newEnd = withClock(start, endClock).replace(offsetOf(start), offsetOf(end));
  if (Date.parse(newEnd) <= Date.parse(newStart)) {
    const next = new Date(`${newEnd.slice(0, 10)}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    newEnd = `${next.toISOString().slice(0, 10)}${newEnd.slice(10)}`;
  }
  return { start: newStart, end: newEnd };
}

/** A place picked in the editor: one of your places, or a search hit with no key. */
export function placeChoice(hit: { cluster: string; lat: number; lon: number }) {
  return /^(g|c):/.test(hit.cluster) ? { placeKey: hit.cluster } : { lat: hit.lat, lon: hit.lon };
}

export async function postEdit<T = Record<string, unknown>>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error || `Request failed: ${res.status}`);
  return json;
}

/** Refresh everything an edit can change: the day, routes, statistics and hidden items. */
export function useRefreshAfterEdit() {
  const queryClient = useQueryClient();
  return () => {
    for (const key of ['day', 'routes', 'aggregates-status', 'hidden-items', 'days', 'area-points'])
      void queryClient.invalidateQueries({ queryKey: [key] });
  };
}

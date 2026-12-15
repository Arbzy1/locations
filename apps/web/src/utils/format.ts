import { currentLocale } from '../lib/locale';

/** HMRC mileage is a UK claim, so those pages stay in the UK format whatever the reader uses. */
export const UK_LOCALE = 'en-GB';

const numberFormats = new Map<string, Intl.NumberFormat>();

/** 1,234 or 1.234 depending on the reader. Give `digits` for a fixed number of decimals. */
export function formatNumber(value: number, digits?: number, locale = currentLocale()): string {
  const key = `${locale}|${digits ?? ''}`;
  let format = numberFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(
      locale,
      digits == null ? undefined : { minimumFractionDigits: digits, maximumFractionDigits: digits },
    );
    numberFormats.set(key, format);
  }
  return format.format(value);
}

export type DistanceUnit = 'mi' | 'km';

export function metersToMiles(meters: number): number {
  return meters * 0.000621371;
}

export function metersToKm(meters: number): number {
  return meters / 1000;
}

export function formatMiles(miles: number): string {
  if (miles < 0.1) return `< ${formatNumber(0.1, 1)} mi`;
  if (miles < 10) return `${formatNumber(miles, 1)} mi`;
  return `${formatNumber(Math.round(miles))} mi`;
}

export function formatKm(km: number): string {
  if (km < 0.1) return `< ${formatNumber(0.1, 1)} km`;
  if (km < 10) return `${formatNumber(km, 1)} km`;
  return `${formatNumber(Math.round(km))} km`;
}

export function formatDistance(meters: number, unit: DistanceUnit = 'mi'): string {
  return unit === 'km' ? formatKm(metersToKm(meters)) : formatMiles(metersToMiles(meters));
}

export function formatMilesOrKm(miles: number, unit: DistanceUnit = 'mi'): string {
  if (unit === 'km') return formatKm(miles / 0.621371);
  return formatMiles(miles);
}

const MINUTES_PER_DAY = 24 * 60;

/** Days, then hours, then minutes. A zero part is left out. */
export function formatDuration(minutes: number): string {
  if (minutes < 1) return '< 1 min';
  const total = Math.round(minutes);
  if (total < 60) return `${total} min`;
  const days = Math.floor(total / MINUTES_PER_DAY);
  const hrs = Math.floor((total % MINUTES_PER_DAY) / 60);
  const mins = total % 60;
  if (days === 0) {
    if (mins === 0) return `${hrs}h`;
    return `${hrs}h ${mins}m`;
  }
  const parts = [`${days}d`];
  if (hrs > 0) parts.push(`${hrs}h`);
  if (mins > 0) parts.push(`${mins}m`);
  return parts.join(' ');
}

export function isValidIanaTimeZone(timeZone: string): boolean {
  const trimmed = timeZone.trim();
  if (!trimmed) return false;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns undefined when no timezone was supplied (use runtime default),
 * the trimmed valid IANA zone, or 'UTC' if an invalid zone string was stored.
 */
export function resolveSafeTimeZone(timeZone?: string | null): string | undefined {
  if (timeZone == null) return undefined;
  const trimmed = timeZone.trim();
  if (!trimmed) return undefined;
  return isValidIanaTimeZone(trimmed) ? trimmed : 'UTC';
}

/** The zone this browser is set to, if it says. */
export function browserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

const ISO_DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A plain yyyy-mm-dd is a calendar day, so it is never moved into another zone. */
function writeDate(
  value: string | Date,
  options: Intl.DateTimeFormatOptions,
  timeZone: string | null | undefined,
  locale: string,
): string {
  const dayOnly = typeof value === 'string' && ISO_DATE_ONLY_RE.test(value);
  const d = new Date(dayOnly ? `${value}T12:00:00Z` : value);
  if (Number.isNaN(d.getTime())) return String(value);
  return new Intl.DateTimeFormat(locale, {
    ...options,
    timeZone: dayOnly ? 'UTC' : resolveSafeTimeZone(timeZone),
  }).format(d);
}

/** "14:35", or "2:35 PM" for readers who use a 12-hour clock. */
export function formatTime(isoString: string, timeZone?: string | null, locale = currentLocale()): string {
  return writeDate(isoString, timeOptions(locale), timeZone, locale);
}

function timeOptions(locale: string): Intl.DateTimeFormatOptions {
  const { hour12 } = new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions();
  return { hour: hour12 ? 'numeric' : '2-digit', minute: '2-digit' };
}

/** "Sun, 15 Mar 2026" */
export function formatDate(dateStr: string, timeZone?: string | null): string {
  const options = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' } as const;
  return writeDate(dateStr, options, timeZone, currentLocale());
}

/** "15 Mar 2026" */
export function formatShortDate(value: string | Date, locale = currentLocale()): string {
  return writeDate(value, { day: 'numeric', month: 'short', year: 'numeric' }, null, locale);
}

/** "Sun, 15 Mar" */
export function formatDayMonth(dateStr: string, locale = currentLocale()): string {
  return writeDate(dateStr, { weekday: 'short', day: 'numeric', month: 'short' }, null, locale);
}

/** "15 Mar 2026, 14:35" */
export function formatDateTime(value: string | Date, timeZone?: string | null): string {
  const locale = currentLocale();
  const date = { day: 'numeric', month: 'short', year: 'numeric' } as const;
  return writeDate(value, { ...date, ...timeOptions(locale) }, timeZone, locale);
}

/** "Feb 2022" from a yyyy-mm-dd date, for compact first/last ranges. */
export function formatMonthYear(dateStr: string): string {
  if (!ISO_DATE_ONLY_RE.test(dateStr)) return dateStr;
  return writeDate(dateStr, { month: 'short', year: 'numeric' }, null, currentLocale());
}

/** "February 2022" from yyyy-mm */
export function formatMonth(ym: string): string {
  return writeDate(`${ym}-01`, { month: 'long', year: 'numeric' }, null, currentLocale());
}

/** "14:00" or "2:00 PM" for an hour of the day. */
export function formatHour(hour: number): string {
  return formatTime(`2000-01-01T${String(hour).padStart(2, '0')}:00:00Z`, 'UTC');
}

/** Today as yyyy-mm-dd in the given zone. */
export function localTodayIso(timeZone?: string | null, now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone?.trim() || undefined,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const part = (type: string) => parts.find((p) => p.type === type)?.value;
    if (part('year') && part('month') && part('day')) return `${part('year')}-${part('month')}-${part('day')}`;
  } catch {
    /* UTC fallback */
  }
  return now.toISOString().slice(0, 10);
}

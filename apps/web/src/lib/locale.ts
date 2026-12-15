import { useSyncExternalStore } from 'react';
import { preferenceStorage } from './preference-storage';

export type DateFormat = 'auto' | 'en-GB' | 'en-US';
export type WeekStart = 'auto' | 'monday' | 'sunday' | 'saturday';
/** 0 is Sunday, as in JavaScript dates. */
export type WeekStartDay = 0 | 1 | 6;

const DATE_KEY = 'locations-date-format';
const WEEK_KEY = 'locations-week-start';
const DATE_FORMATS: DateFormat[] = ['auto', 'en-GB', 'en-US'];
const WEEK_STARTS: WeekStart[] = ['auto', 'monday', 'sunday', 'saturday'];

/**
 * English in the browser's region: "de-DE" gives "en-DE", so a German visitor sees 1.234,5
 * and a 24-hour clock without German words in the middle of English pages.
 */
export function regionalEnglish(language: string | undefined): string {
  try {
    const region = new Intl.Locale(language || 'en-GB').maximize().region;
    if (region) return Intl.getCanonicalLocales(`en-${region}`)[0];
  } catch {
    /* Not a language tag. */
  }
  return 'en-GB';
}

// For browsers that don't say which day a week starts on (older Firefox).
const SUNDAY_REGIONS = new Set(['US', 'CA', 'MX', 'BR', 'JP', 'KR', 'IN', 'IL', 'ZA', 'PH', 'HK', 'TW', 'AR', 'CO', 'PE', 'SA']);

export function weekStartOf(locale: string): WeekStartDay {
  try {
    const l = new Intl.Locale(locale) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const first = (l.getWeekInfo?.() ?? l.weekInfo)?.firstDay;
    if (first === 7) return 0;
    if (first === 6) return 6;
    if (first == null && l.region && SUNDAY_REGIONS.has(l.region)) return 0;
  } catch {
    /* Monday below. */
  }
  return 1;
}

type Choice = { dateFormat: DateFormat; weekStart: WeekStart };
let choice: Choice | null = null;
const listeners = new Set<() => void>();

function pick<T extends string>(allowed: T[], saved: string | null): T {
  return allowed.find((a) => a === saved) ?? allowed[0];
}

export function localeChoice(): Choice {
  choice ??= {
    dateFormat: pick(DATE_FORMATS, preferenceStorage.getItem(DATE_KEY)),
    weekStart: pick(WEEK_STARTS, preferenceStorage.getItem(WEEK_KEY)),
  };
  return choice;
}

export function setLocaleChoice(next: Partial<Choice>): void {
  choice = { ...localeChoice(), ...next };
  preferenceStorage.setItem(DATE_KEY, choice.dateFormat);
  preferenceStorage.setItem(WEEK_KEY, choice.weekStart);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLocaleChoice(): Choice {
  return useSyncExternalStore(subscribe, localeChoice, localeChoice);
}

/** The locale every date and number in the app is written in. */
export function currentLocale(): string {
  const { dateFormat } = localeChoice();
  if (dateFormat !== 'auto') return dateFormat;
  return regionalEnglish(typeof navigator === 'undefined' ? undefined : navigator.language);
}

export function currentWeekStart(): WeekStartDay {
  const { weekStart } = localeChoice();
  if (weekStart === 'auto') return weekStartOf(currentLocale());
  return weekStart === 'sunday' ? 0 : weekStart === 'saturday' ? 6 : 1;
}

import { preferenceStorage } from '../preference-storage';
export const RECENT_PLACES_KEY = "locations-recent-places";
export const FILTER_PRESETS_KEY = "locations-filter-presets";
export const FILTER_PRESETS_SYNCED_KEY = "locations-filter-presets-synced";
export const NAV_EXPANDED_KEY = "locations-nav-expanded";

export type RecentPlace = { cluster: string; label: string; at: number };
export type FilterPreset = { id?: string; name: string; path: string };

export const MAX_FILTER_PRESETS = 8;
const MAX_RECENTS = 8;
const MAX_PRESETS = MAX_FILTER_PRESETS;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = preferenceStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function validPreset(row: unknown): row is FilterPreset {
  if (!row || typeof row !== "object") return false;
  const preset = row as FilterPreset;
  return (
    typeof preset.name === "string" &&
    typeof preset.path === "string" &&
    preset.path.startsWith("/") &&
    (preset.id === undefined || typeof preset.id === "string")
  );
}

export function loadNavExpanded(): boolean {
  try {
    return preferenceStorage.getItem(NAV_EXPANDED_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveNavExpanded(expanded: boolean): void {
  try {
    preferenceStorage.setItem(NAV_EXPANDED_KEY, expanded ? "1" : "0");
  } catch {
    /* ignore */
  }
}

export function loadRecentPlaces(): RecentPlace[] {
  const rows = readJson<unknown>(RECENT_PLACES_KEY, []);
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r): r is RecentPlace => {
      if (!r || typeof r !== "object") return false;
      const row = r as RecentPlace;
      return typeof row.cluster === "string" && typeof row.label === "string" && typeof row.at === "number";
    })
    .slice(0, MAX_RECENTS);
}

export function rememberRecentPlace(cluster: string, label: string): void {
  const key = cluster.trim().slice(0, 200);
  if (!key) return;
  const next: RecentPlace[] = [
    { cluster: key, label: (label || key).slice(0, 200), at: Date.now() },
    ...loadRecentPlaces().filter((r) => r.cluster !== key),
  ].slice(0, MAX_RECENTS);
  preferenceStorage.setItem(RECENT_PLACES_KEY, JSON.stringify(next));
}

export function loadFilterPresets(): FilterPreset[] {
  const rows = readJson<unknown>(FILTER_PRESETS_KEY, []);
  if (!Array.isArray(rows)) return [];
  return rows
    .filter(validPreset)
    .map(({ id, name, path }) => (id ? { id, name, path } : { name, path }))
    .slice(0, MAX_PRESETS);
}

export function replaceFilterPresets(rows: FilterPreset[]): FilterPreset[] {
  const next = rows.filter(validPreset).slice(0, MAX_PRESETS);
  preferenceStorage.setItem(FILTER_PRESETS_KEY, JSON.stringify(next));
  return next;
}

export function saveFilterPreset(name: string, path: string): FilterPreset[] {
  const trimmed = name.replace(/\s+/g, " ").trim().slice(0, 40);
  if (!trimmed || !path.startsWith("/") || path.startsWith("//")) return loadFilterPresets();
  const existing = loadFilterPresets().find((p) => p.name === trimmed);
  const next = [
    { ...(existing?.id ? { id: existing.id } : {}), name: trimmed, path },
    ...loadFilterPresets().filter((p) => p.name !== trimmed),
  ].slice(0, MAX_PRESETS);
  preferenceStorage.setItem(FILTER_PRESETS_KEY, JSON.stringify(next));
  return next;
}

export function deleteFilterPreset(name: string): FilterPreset[] {
  const next = loadFilterPresets().filter((p) => p.name !== name);
  preferenceStorage.setItem(FILTER_PRESETS_KEY, JSON.stringify(next));
  return next;
}

/** Account id this device last merged its local presets into, or null. */
export function loadFilterPresetsSynced(): string | null {
  try {
    return preferenceStorage.getItem(FILTER_PRESETS_SYNCED_KEY);
  } catch {
    return null;
  }
}

export function markFilterPresetsSynced(accountId: string): void {
  preferenceStorage.setItem(FILTER_PRESETS_SYNCED_KEY, accountId);
}

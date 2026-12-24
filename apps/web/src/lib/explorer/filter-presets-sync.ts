import type { FilterPreset } from "../nav/nav-memory";

export type SyncFilterPreset = FilterPreset & {
  id?: string;
  createdAt?: string;
  updatedAt?: string;
};

/**
 * Sync only when the user is signed in (not the shared demo), optional storage
 * is allowed, and the browser has an account id to remember the merge by.
 */
export function shouldSyncFilterPresets(opts: {
  userId?: string | null;
  role?: string | null;
  storage: string | null;
}): boolean {
  return Boolean(opts.userId) && opts.role !== "demo" && opts.storage === "allow";
}

/**
 * Local presets that are not on the server yet, respecting the server cap.
 * Matches by display name, so an edit on one device does not duplicate a row
 * on the next sign-in. The first sign-in merges these once.
 */
export function missingLocalPresets(
  server: readonly SyncFilterPreset[],
  local: readonly FilterPreset[],
  max = 8,
): FilterPreset[] {
  const names = new Set(server.map((p) => p.name));
  const free = Math.max(0, max - server.length);
  const out: FilterPreset[] = [];
  for (const preset of local) {
    if (out.length >= free) break;
    if (names.has(preset.name)) continue;
    names.add(preset.name);
    out.push({ name: preset.name, path: preset.path });
  }
  return out;
}

/** Merge server rows with local ones for an immediate list before/after upload. */
export function mergePresets(
  server: readonly SyncFilterPreset[],
  local: readonly FilterPreset[],
  max = 8,
): SyncFilterPreset[] {
  return [...server, ...missingLocalPresets(server, local, max)].slice(0, max);
}

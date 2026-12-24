import { createDb, createHttpDb, sql } from "@locations/db";
import type { Env } from "../env";

/** Geographic coordinate pair as [latitude, longitude]. */
export type LatLon = [number, number];

/**
 * Live Nominatim lookups allowed per request, spaced to its 1 request/second policy.
 * Misses past the cap stay unnamed this time and resolve on a later view.
 */
export type LiveLookupBudget = { live: number; lastAt?: number };

export function getDb(env: Env) {
  return createDb(env.DATABASE_URL);
}

/**
 * Connection for the shared route/place caches, used outside any tenant transaction
 * (they have no RLS). A pooled WebSocket, not the HTTP driver: on Workers every HTTP
 * query is a subrequest, and a busy day makes far more lookups than the cap allows.
 * Callers close it with `closeDb`.
 */
export function getCacheDb(env: Env) {
  return createDb(env.DATABASE_URL);
}

/** End a pool-backed connection; safe on test doubles without one. */
export async function closeDb(db: unknown) {
  await (db as { $client?: { end?: () => Promise<void> } }).$client?.end?.().catch(() => undefined);
}

/** Worker liveness helper. Never logs the connection string or query errors. */
export async function pingDatabase(env: Env): Promise<boolean> {
  if (!env.DATABASE_URL) return false;
  try {
    const db = createHttpDb(env.DATABASE_URL);
    await db.execute(sql`select 1`);
    return true;
  } catch {
    return false;
  }
}

/**
 * Session-side phone sync: create, rotate and revoke the token, read the buffer's
 * status, and wipe it. Each call is one request to the user's own Durable Object.
 */
import type { Env } from "../env";
import { formatToken, hashSecret, newSecret } from "./token";
import type { LiveStatus } from "./store";
import type { LiveSyncState } from "@locations/db/pure";

/** Name of a user's buffer. Changing it would orphan every buffer and token. */
export const liveObjectName = (userId: string) => `live:v1:${userId}`;

const INTERNAL = "https://live.internal";

export function liveIngestEnabled(env: Pick<Env, "LIVE_INGEST_ENABLED" | "LIVE">): boolean {
  return env.LIVE_INGEST_ENABLED === "true" && Boolean(env.LIVE);
}

function stubFor(env: Env, userId: string) {
  const ns = env.LIVE!;
  const id = ns.idFromName(liveObjectName(userId));
  return { id, stub: ns.get(id) };
}

/** A new token (shown once). Any old token stops working at once. */
export async function createLiveToken(env: Env, userId: string): Promise<string> {
  const { id, stub } = stubFor(env, userId);
  const secret = newSecret();
  const res = await stub.fetch(`${INTERNAL}/token`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ hash: await hashSecret(secret) }),
  });
  if (!res.ok) throw new Error(`live token store failed (${res.status})`);
  return formatToken(id.toString(), secret);
}

/** Stop the token working; with `wipe`, also delete every buffered point. */
export async function revokeLiveToken(env: Env, userId: string, wipe: boolean): Promise<void> {
  const { stub } = stubFor(env, userId);
  const res = await stub.fetch(`${INTERNAL}/${wipe ? "wipe" : "token"}`, { method: wipe ? "POST" : "DELETE" });
  if (!res.ok) throw new Error(`live token revoke failed (${res.status})`);
}

export async function liveStatus(env: Env, userId: string): Promise<LiveStatus> {
  const { stub } = stubFor(env, userId);
  const res = await stub.fetch(`${INTERNAL}/status`);
  if (!res.ok) throw new Error(`live status failed (${res.status})`);
  return (await res.json()) as LiveStatus;
}

/** Uploads (without points) and written days, for the browser to plan a sync. */
export async function liveSyncState(env: Env, userId: string): Promise<LiveSyncState> {
  const { stub } = stubFor(env, userId);
  const res = await stub.fetch(`${INTERNAL}/sync-state`);
  if (!res.ok) throw new Error(`live sync state failed (${res.status})`);
  return (await res.json()) as LiveSyncState;
}

/** One page of packed uploads touching a time range (see LiveStore.pointsPage). */
export async function livePointsPage(
  env: Env,
  userId: string,
  range: { from: number; to: number; after: number },
): Promise<{ batches: string[]; next: number | null }> {
  const { stub } = stubFor(env, userId);
  const q = new URLSearchParams({ from: String(range.from), to: String(range.to), after: String(range.after) });
  const res = await stub.fetch(`${INTERNAL}/points?${q}`);
  if (!res.ok) throw new Error(`live points failed (${res.status})`);
  return (await res.json()) as { batches: string[]; next: number | null };
}

/** Record days as written, so they are rewritten only when newer uploads touch them. */
export async function markLiveCommitted(env: Env, userId: string, days: string[], through: number): Promise<void> {
  const { stub } = stubFor(env, userId);
  const res = await stub.fetch(`${INTERNAL}/committed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ days, through }),
  });
  if (!res.ok) throw new Error(`live committed failed (${res.status})`);
}

/** Account deletion: drop the buffer's token, points and counters. Missing binding: nothing to do. */
export async function wipeLiveBuffer(env: Pick<Env, "LIVE">, userId: string): Promise<void> {
  if (!env.LIVE) return;
  const id = env.LIVE.idFromName(liveObjectName(userId));
  const res = await env.LIVE.get(id).fetch(`${INTERNAL}/wipe`, { method: "POST" });
  if (!res.ok) throw new Error(`live wipe failed (${res.status})`);
}

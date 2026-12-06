/**
 * Session-side phone sync: create, rotate and revoke the token, read the buffer's
 * status, and wipe it. Each call is one request to the user's own Durable Object.
 */
import type { Env } from "../env";
import { formatToken, hashSecret, newSecret } from "./token";
import type { LiveStatus } from "./store";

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

/** Account deletion: drop the buffer's token, points and counters. Missing binding: nothing to do. */
export async function wipeLiveBuffer(env: Pick<Env, "LIVE">, userId: string): Promise<void> {
  if (!env.LIVE) return;
  const id = env.LIVE.idFromName(liveObjectName(userId));
  const res = await env.LIVE.get(id).fetch(`${INTERNAL}/wipe`, { method: "POST" });
  if (!res.ok) throw new Error(`live wipe failed (${res.status})`);
}

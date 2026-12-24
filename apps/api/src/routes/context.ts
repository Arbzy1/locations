import type { Context } from "hono";
import { endTime, startTime, type TimingVariables } from "hono/timing";
import type { Env } from "../env";
import { getDb } from "../services";
import { sharedRateLimit } from "../limits/shared";
import type { TenantId } from "@locations/db";

export type Variables = {
  user: { id: string; email: string; name: string; role: string } | null;
  tenant: TenantId;
  /** Neon pools opened by this request, closed once the response is sent. */
  pools: { end: () => Promise<void> }[];
  /** This request's pool-backed DB, opened on first use and shared by every query. */
  db?: ReturnType<typeof getDb>;
};

export type AppEnv = { Bindings: Env; Variables: Variables & TimingVariables };

/**
 * Pool-backed DB for this request; the pool is closed after the response. One pool
 * per request: tenant transactions and the shared route/place cache reads (which run
 * after the transaction commits) reuse the same WebSocket instead of opening another.
 */
export function requestDb(c: Context<AppEnv>) {
  const existing = c.get("db");
  if (existing) return existing;
  const db = getDb(c.env);
  const client = (db as { $client?: { end?: () => Promise<void> } }).$client;
  if (client?.end) c.get("pools")?.push(client as { end: () => Promise<void> });
  c.set("db", db);
  return db;
}

/** Run `fn` and record its duration as a `Server-Timing` metric on this response. */
export async function timed<T>(c: Context<AppEnv>, metric: string, fn: () => Promise<T>): Promise<T> {
  startTime(c, metric);
  try {
    return await fn();
  } finally {
    endTime(c, metric);
  }
}

export async function rejectIfLimited(
  c: { env: Env; header: (name: string, value: string) => void; json: (body: unknown, status: 429) => Response },
  key: string,
  limit: number,
  windowMs: number,
) {
  const limited = await sharedRateLimit(c.env, { key, limit, windowMs });
  if (limited.ok) return null;
  c.header("Retry-After", String(limited.retryAfterSec));
  return c.json({ error: "Too many requests. Try again later." }, 429);
}

export function isErrorResult(value: unknown): value is { error: string } {
  return typeof value === "object" && value !== null && "error" in value;
}

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseSourceIds(raw: string | undefined): string[] | undefined {
  if (!raw) return undefined;
  const ids = raw.split(",").map((s) => s.trim()).filter(Boolean);
  return ids.length ? ids : undefined;
}




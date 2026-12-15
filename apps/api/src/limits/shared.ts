import type { Env } from "../env";
import { rateLimit, type RateLimitResult } from "../rate-limit";

const TIMEOUT_MS = 1500;

/**
 * The limiter to use in routes. Checks this instance's own counter first, then the shared
 * one, so a flood that hits one instance never uses up Durable Object requests. Without
 * the binding (tests), or if the shared counter is down or slow, the local counter still
 * applies: a limiter fault must not lock people out.
 */
export async function sharedRateLimit(
  env: Pick<Env, "LIMITS">,
  opts: { key: string; limit: number; windowMs: number },
): Promise<RateLimitResult> {
  const local = rateLimit(opts);
  if (!local.ok || !env.LIMITS) return local;
  try {
    const key = await sha256Hex(opts.key);
    // 16 objects share the load; each key always lands on the same one.
    const stub = env.LIMITS.get(env.LIMITS.idFromName(`limits-${key[0]}`));
    const response = await withTimeout(
      stub.fetch("https://limits/hit", {
        method: "POST",
        body: JSON.stringify({ key, limit: opts.limit, windowMs: opts.windowMs }),
      }),
    );
    if (!response.ok) throw new Error(`status ${response.status}`);
    return (await response.json()) as RateLimitResult;
  } catch (err) {
    console.error(JSON.stringify({ kind: "shared_rate_limit", ok: false, error: err instanceof Error ? err.message : "unknown" }));
    return local;
  }
}

async function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Auth requests that send an email to an address the caller chose. */
const EMAIL_SENDING = [
  "/sign-up/",
  "/sign-in/magic-link",
  "/request-password-reset",
  "/send-verification-email",
  "/email-otp/send-verification-otp",
  "/email-otp/request-password-reset",
  "/change-email",
];

/** Shared limits for one `/api/auth/*` request. Session reads stay on the local limit only. */
export function authLimits(method: string, path: string, ip: string): { key: string; limit: number; windowMs: number }[] {
  if (method !== "POST" || path.endsWith("/sign-out")) return [];
  const limits = [{ key: `auth-write:${ip}`, limit: 15, windowMs: 60_000 }];
  if (EMAIL_SENDING.some((p) => path.startsWith(`/api/auth${p}`))) {
    limits.push({ key: `auth-email:${ip}`, limit: 20, windowMs: 60 * 60_000 });
  }
  return limits;
}

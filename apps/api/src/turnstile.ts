/**
 * Cloudflare Turnstile for auth requests (paths in @locations/db turnstile-paths).
 * Off until TURNSTILE_SITE_KEY, TURNSTILE_SECRET and TURNSTILE_HOSTNAMES are all set.
 * The token is checked here, before Better Auth sees the request; failures fail closed.
 */
import { turnstileActionsFor, type TurnstileAction } from "@locations/db/pure";
import type { Env } from "./env";

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TOKEN_MAX = 2048;

type TurnstileEnv = Pick<Env, "TURNSTILE_SITE_KEY" | "TURNSTILE_SECRET" | "TURNSTILE_HOSTNAMES">;

export function turnstileHostnames(env: TurnstileEnv): Set<string> {
  return new Set(
    (env.TURNSTILE_HOSTNAMES ?? "")
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function turnstileEnabled(env: TurnstileEnv): boolean {
  return Boolean(env.TURNSTILE_SITE_KEY?.trim() && env.TURNSTILE_SECRET?.trim() && turnstileHostnames(env).size > 0);
}

/** The site key the sign-in pages render with, or null while Turnstile is off. */
export function turnstileSiteKey(env: TurnstileEnv): string | null {
  return turnstileEnabled(env) ? env.TURNSTILE_SITE_KEY!.trim() : null;
}

export type TurnstileVerdict = { ok: true } | { ok: false; reason: string };

/** Siteverify: success, one of the expected actions, and an approved hostname. */
export async function verifyTurnstile(
  env: TurnstileEnv,
  token: string | null | undefined,
  actions: TurnstileAction[],
  ip: string | null,
  fetcher: typeof fetch = fetch,
): Promise<TurnstileVerdict> {
  const hosts = turnstileHostnames(env);
  if (typeof token !== "string" || !token || token.length > TOKEN_MAX) return { ok: false, reason: "missing" };
  let result: { success?: boolean; action?: string; hostname?: string };
  try {
    const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET ?? "", response: token });
    if (ip) body.set("remoteip", ip);
    const r = await fetcher(SITEVERIFY, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) return { ok: false, reason: `siteverify ${r.status}` };
    result = (await r.json()) as typeof result;
  } catch {
    return { ok: false, reason: "siteverify unreachable" };
  }
  if (result.success !== true) return { ok: false, reason: "failed" };
  if (!actions.includes(result.action as TurnstileAction)) return { ok: false, reason: "action" };
  if (!hosts.has(String(result.hostname ?? "").toLowerCase())) return { ok: false, reason: "hostname" };
  return { ok: true };
}

/** A 403 for an auth request that needed a valid token and lacked one; null to go on. */
export async function turnstileGate(
  env: TurnstileEnv,
  request: Request,
  ip: string | null,
  fetcher: typeof fetch = fetch,
): Promise<Response | null> {
  if (!turnstileEnabled(env)) return null;
  const actions = turnstileActionsFor(request.method, new URL(request.url).pathname);
  if (!actions) return null;
  const verdict = await verifyTurnstile(env, request.headers.get("x-turnstile-token"), actions, ip, fetcher);
  if (verdict.ok) return null;
  return Response.json(
    { error: "Please complete the check that you are not a robot, then try again.", code: "TURNSTILE_FAILED" },
    { status: 403 },
  );
}

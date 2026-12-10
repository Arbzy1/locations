/**
 * Error reports to Sentry (or any Sentry-compatible endpoint) by plain fetch, no SDK:
 * off unless SENTRY_DSN is set. Text is scrubbed first: this app holds location
 * history, so coordinates, emails, tokens and query strings never leave.
 */
import type { Env } from "./env";

export type ErrorSource = "api" | "web" | "queue" | "cron";
export type ErrorMeta = {
  source: ErrorSource;
  route?: string | null;
  method?: string | null;
  requestId?: string | null;
  host?: string | null;
  release?: string | null;
};

const MESSAGE_MAX = 500;
const STACK_MAX = 4000;

/** Envelope URL and public key from a DSN like https://KEY@o1.ingest.sentry.io/123. */
export function parseSentryDsn(dsn: string | null | undefined): { url: string; key: string } | null {
  if (!dsn?.trim()) return null;
  try {
    const u = new URL(dsn.trim());
    const project = u.pathname.replace(/^\/+|\/+$/g, "");
    if (!u.username || !project || !/^\d+$/.test(project.split("/").at(-1) ?? "")) return null;
    const prefix = project.split("/").slice(0, -1).join("/");
    const id = project.split("/").at(-1);
    return { url: `${u.protocol}//${u.host}/${prefix ? `${prefix}/` : ""}api/${id}/envelope/`, key: u.username };
  } catch {
    return null;
  }
}

/** Removes anything that could identify a person or a place. */
export function scrubText(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
    .replace(/-?\d{1,3}\.\d{3,}/g, "[n]")
    .replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/g, "$1")
    .replace(/\b(?:Bearer\s+)?[A-Za-z0-9_-]{32,}\b/g, "[token]");
}

export function errorEvent(err: unknown, meta: ErrorMeta) {
  const e = err instanceof Error ? err : new Error(typeof err === "string" ? err : "Unknown error");
  const env = meta.host && /staging|localhost|127\.0\.0\.1/.test(meta.host) ? "staging" : "production";
  return {
    event_id: crypto.randomUUID().replace(/-/g, ""),
    timestamp: Date.now() / 1000,
    platform: "javascript",
    level: "error",
    environment: env,
    ...(meta.release ? { release: meta.release } : {}),
    tags: {
      source: meta.source,
      ...(meta.route ? { route: meta.route } : {}),
      ...(meta.method ? { method: meta.method } : {}),
      ...(meta.requestId ? { request_id: meta.requestId } : {}),
    },
    exception: {
      values: [{ type: e.name || "Error", value: scrubText(e.message || "").slice(0, MESSAGE_MAX) }],
    },
    extra: { stack: scrubText(e.stack ?? "").slice(0, STACK_MAX) },
  };
}

/** Sends one event; never throws (reporting must not break the request). */
export async function reportError(
  env: Pick<Env, "SENTRY_DSN">,
  err: unknown,
  meta: ErrorMeta,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  const dsn = parseSentryDsn(env.SENTRY_DSN);
  if (!dsn) return false;
  const event = errorEvent(err, meta);
  const envelope = [
    JSON.stringify({ event_id: event.event_id, sent_at: new Date().toISOString() }),
    JSON.stringify({ type: "event" }),
    JSON.stringify(event),
  ].join("\n");
  try {
    const r = await fetcher(dsn.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${dsn.key}, sentry_client=locations/1.0`,
      },
      body: envelope,
      signal: AbortSignal.timeout(5000),
    });
    return r.ok;
  } catch {
    return false;
  }
}

/** A browser error report as posted to /api/client-errors, or null when malformed. */
export function checkClientError(body: unknown): { name: string; message: string; stack: string; path: string } | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (typeof b.message !== "string" || !b.message.trim()) return null;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  return {
    name: str(b.name, 80) || "Error",
    message: str(b.message, MESSAGE_MAX),
    stack: str(b.stack, STACK_MAX),
    path: str(b.path, 200).split(/[?#]/)[0],
  };
}

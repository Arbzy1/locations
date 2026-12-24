import type { Hono } from "hono";
import { handleLiveIngest } from "../live/ingest";
import { checkClientError, parseSentryDsn, reportError } from "../error-report";
import { readCspReport } from "../csp-report";
import { clientIp, networkOf, rateLimit } from "../rate-limit";
import { APP_VERSION } from "../version";
import type { AppEnv } from "./context";

/** Public routes registered before the session middleware. */
export function registerPublicRoutes(app: Hono<AppEnv>) {

// Phone uploads (OwnTracks, Overland). Registered before the session middleware and
// skipped by it: the token, not a cookie, is the credential, and Postgres is never touched.
app.post("/api/live/ingest", (c) => handleLiveIngest(c.req.raw, c.env));

// Browser errors, from any page (signed in or not). Small, rate-limited, scrubbed,
// and only forwarded when SENTRY_DSN is set.
app.post("/api/client-errors", async (c) => {
  if (!parseSentryDsn(c.env.SENTRY_DSN)) return c.body(null, 204);
  const ip = clientIp(c.req.raw.headers);
  if (!rateLimit({ key: `client-errors:${ip}`, limit: 10, windowMs: 60_000 }).ok) return c.body(null, 204);
  const raw = await c.req.text();
  if (raw.length > 10_000) return c.body(null, 413);
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    /* ignored below */
  }
  const report = checkClientError(parsed);
  if (!report) return c.body(null, 400);
  const err = Object.assign(new Error(report.message), { name: report.name, stack: report.stack });
  c.executionCtx.waitUntil(
    reportError(c.env, err, { source: "web", route: report.path, host: new URL(c.req.url).host, release: APP_VERSION }),
  );
  return c.body(null, 204);
});

// Content Security Policy violations, sent by the browser itself.
app.post("/api/csp-report", async (c) => {
  const ip = networkOf(clientIp(c.req.raw.headers));
  if (!rateLimit({ key: `csp-report:${ip}`, limit: 10, windowMs: 60_000 }).ok) return c.body(null, 204);
  const raw = await c.req.text();
  if (raw.length > 10_000) return c.body(null, 413);
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    /* ignored below */
  }
  const violation = readCspReport(parsed);
  if (violation) console.warn(JSON.stringify({ kind: "csp_violation", ...violation }));
  return c.body(null, 204);
});

}

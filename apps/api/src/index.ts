import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { routePath } from "hono/route";
import { timing } from "hono/timing";
import { cors } from "hono/cors";
import { isEntitled, isStaffRole, tenantForUser, withTenant } from "@locations/db";
import { APP_VERSION } from "./version";
import type { Env } from "./env";
import { createAuth } from "./auth";
import { corsOriginFor } from "./cors";
import { clientIp } from "./rate-limit";
import { applySecurityHeaders, isProductionHttps } from "./security-headers";
import { registerAdminRoutes } from "./admin";
import { registerBrimRoutes } from "./brim/routes";
import { BRIM_SYNC_CRON, runBrimSync } from "./brim/sync";
import { proFeatureFor, proRequiredMessage } from "./plan";
import { cspSourcesForHosts, extraCspHostsFromEnv } from "./map-tiles";
import { configureGeoEndpoints, getSubscription } from "./services";
import { runMonthlyRecaps } from "./monthly-recap";
import { runRetention } from "./retention";
import { runHousekeeping } from "./housekeeping";
import { runExportPackJob } from "./export-pack-job";
import { isProbePath, probeNotFound } from "./probe-paths";
import { reportError } from "./error-report";
import { rewritePageHead, seoResponse } from "./seo";
import { requestDb, timed, type AppEnv, type Variables } from "./routes/context";
import { registerPublicRoutes } from "./routes/public";
import { registerAuthRoutes } from "./routes/auth";
import { registerConfigRoutes } from "./routes/config";
import { registerAccountRoutes } from "./routes/account";
import { registerAnalyticsRoutes } from "./routes/analytics";
import { registerDayRoutes } from "./routes/days";
import { registerPlaceRoutes } from "./routes/places";
import { registerImportRoutes } from "./routes/imports";
import { registerTimelineRoutes } from "./routes/timeline";
import { registerLiveRoutes } from "./routes/live";
import { registerTripRoutes } from "./routes/trips";
import { registerBillingRoutes } from "./routes/billing";

export const app = new Hono<AppEnv>();

/**
 * Last-resort handler for anything a route did not catch. The client gets a generic
 * message and a request id; the log gets the route pattern and the error's class name
 * only. Never the message, stack, path or query: Postgres errors can carry bound
 * parameters (coordinates, place names), and paths can carry place keys.
 */
app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  const requestId = c.req.header("cf-ray") ?? crypto.randomUUID();
  console.error(
    JSON.stringify({
      kind: "api_error",
      ok: false,
      requestId,
      method: c.req.method,
      route: routePath(c),
      error: err instanceof Error ? err.name : "unknown",
    }),
  );
  c.executionCtx.waitUntil(
    reportError(c.env, err, {
      source: "api",
      route: routePath(c),
      method: c.req.method,
      requestId,
      host: new URL(c.req.url).host,
      release: APP_VERSION,
    }),
  );
  return c.json({ error: "Something went wrong. Try again in a moment.", requestId }, 500);
});

// Server-Timing (total, auth, db, ...) so each request's cost shows in DevTools.
// Durations only; never names, coordinates, or query text.
app.use("/api/*", timing({ crossOrigin: false }));

app.use("/api/*", async (c, next) => {
  const pools: Variables["pools"] = [];
  c.set("pools", pools);
  try {
    await next();
  } finally {
    if (pools.length) {
      c.executionCtx.waitUntil(Promise.allSettled(pools.map((p) => p.end())));
    }
  }
});

app.use("*", async (c, next) => {
  await next();
  const noStore = c.req.path.startsWith("/api/") && c.req.path !== "/api/health";
  applySecurityHeaders(c.res.headers, {
    isProductionHttps: isProductionHttps(c.env.BETTER_AUTH_URL, c.req.url),
    noStore,
    enforceCsp: c.env.CSP_ENFORCE === "true",
    extraCspSources: cspSourcesForHosts(extraCspHostsFromEnv(c.env)),
  });
});

app.use(
  "*",
  cors({
    origin: (origin, c) => corsOriginFor(c.env, origin) ?? undefined,
    credentials: true,
    allowHeaders: ["Content-Type", "Authorization"],
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  }),
);

// Public routes: phone uploads (token, not cookie) and browser error reports.
registerPublicRoutes(app);
registerAuthRoutes(app);

app.use("/api/*", async (c, next) => {
  if (
    c.req.path.startsWith("/api/auth") ||
    c.req.path === "/api/health" ||
    c.req.path === "/api/config" ||
    c.req.path === "/api/billing/webhook" ||
    c.req.path === "/api/live/ingest" ||
    c.req.path === "/api/client-errors" ||
    c.req.path === "/api/csp-report"
  ) {
    return next();
  }
  const auth = createAuth(c.env);
  const session = await timed(c, "auth", () => auth.api.getSession({ headers: c.req.raw.headers }));
  if (!session?.user) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  const role = ((session.user as { role?: string }).role ?? "user") as string;
  const user = {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    role,
  };
  c.set("user", user);
  c.set("tenant", tenantForUser(user));
  configureGeoEndpoints(c.env);
  return next();
});

/* Pro features (src/plan.ts): 402 for free accounts once billing is on. */
app.use("/api/*", async (c, next) => {
  const feature = proFeatureFor(c.req.method, c.req.path);
  if (!feature || !c.env.STRIPE_SECRET_KEY) return next();
  const user = c.get("user");
  if (!user || user.role === "demo" || isStaffRole(user.role)) return next();
  const tenant = c.get("tenant");
  const sub = await withTenant(requestDb(c), tenant, (tx) => getSubscription(tx, tenant));
  if (isEntitled(sub)) return next();
  return c.json({ error: proRequiredMessage(feature), upgrade: feature }, 402);
});

// Everything else runs behind the session (and optional Pro) gates.
registerConfigRoutes(app);
registerAccountRoutes(app);
registerDayRoutes(app);
registerAnalyticsRoutes(app);
registerPlaceRoutes(app);
registerImportRoutes(app);
registerTimelineRoutes(app);
registerLiveRoutes(app);
registerTripRoutes(app);
registerAdminRoutes(app);
registerBrimRoutes(app);
registerBillingRoutes(app);

function withAssetSecurityHeaders(
  response: Response,
  env: Env,
  requestUrl: string,
): Response {
  const isGeo = new URL(requestUrl).pathname.startsWith("/geo/");
  // A missing file is answered with the app's page. Sent as a boundary file it would be
  // cached for a year (public/_headers), so say it is missing instead.
  if (isGeo && response.headers.get("content-type")?.includes("text/html")) {
    void response.body?.cancel();
    response = new Response("Not found", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  }
  const headers = new Headers(response.headers);
  // Boundary files carry ?v=, so they can be cached for a year; bump the version to
  // change one. Rail tiles under /assets/ skip the Worker and get theirs from _headers.
  if (isGeo && response.ok) {
    headers.set("cache-control", "public, max-age=31536000, immutable");
  }
  applySecurityHeaders(headers, {
    isProductionHttps: isProductionHttps(env.BETTER_AUTH_URL, requestUrl),
    noStore: false,
    enforceCsp: env.CSP_ENFORCE === "true",
    extraCspSources: cspSourcesForHosts(extraCspHostsFromEnv(env)),
  });
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function isDailyTick(controller: Pick<ScheduledController, "cron" | "scheduledTime">): boolean {
  if (controller.cron !== BRIM_SYNC_CRON) return true;
  const at = new Date(controller.scheduledTime);
  return at.getUTCHours() === 8 && at.getUTCMinutes() === 0;
}

/**
 * The monthly recap runs on the 08:00 UTC tick of the 1st, before daily retention.
 * Both ride the 6-hourly cron because the free plan allows only 5 cron triggers
 * per account, shared with other Workers. Any other cron trigger runs both.
 */
export function isMonthlyTick(controller: Pick<ScheduledController, "cron" | "scheduledTime">): boolean {
  if (controller.cron !== BRIM_SYNC_CRON) return true;
  const at = new Date(controller.scheduledTime);
  return at.getUTCDate() === 1 && at.getUTCHours() === 8 && at.getUTCMinutes() === 0;
}

export { LiveBuffer } from "./live/buffer";
export { RateCounter } from "./limits/counter";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return app.fetch(request, env, ctx);
    }
    if (isProbePath(url.pathname)) return probeNotFound();
    const seo = seoResponse(url);
    if (seo) return seo;
    const asset = await env.ASSETS.fetch(request);
    return withAssetSecurityHeaders(rewritePageHead(asset, url), env, request.url);
  },
  async queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    for (const msg of batch.messages) {
      const body = msg.body as {
        kind?: string;
        jobId?: string;
        tenant?: string;
        userId?: string;
        r2Key?: string;
      } | null;
      if (
        body?.kind === "export_pack" &&
        typeof body.jobId === "string" &&
        typeof body.tenant === "string" &&
        typeof body.userId === "string" &&
        typeof body.r2Key === "string"
      ) {
        try {
          await runExportPackJob(env, {
            kind: "export_pack",
            jobId: body.jobId,
            tenant: body.tenant,
            userId: body.userId,
            r2Key: body.r2Key,
          });
          msg.ack();
        } catch (err) {
          await reportError(env, err, { source: "queue", route: "export_pack", host: new URL(env.BETTER_AUTH_URL).host, release: APP_VERSION });
          msg.retry();
        }
      } else {
        msg.ack();
      }
    }
  },
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    const now = controller.scheduledTime ? new Date(controller.scheduledTime) : new Date();
    const jobs: Array<[kind: string, run: () => Promise<unknown>]> = [];
    if (controller.cron === BRIM_SYNC_CRON) {
      jobs.push(
        ["brim_sync", () => runBrimSync(env, now.toISOString())],
        ["housekeeping", () => runHousekeeping(env, now)],
      );
    }
    if (isDailyTick(controller)) {
      jobs.push([
        "daily_maintenance",
        async () => {
          if (isMonthlyTick(controller)) {
            try {
              await runMonthlyRecaps(env, now);
            } catch {
              console.error(JSON.stringify({ kind: "monthly_recap", ok: false }));
            }
          }
          await runRetention(env, now);
        },
      ]);
    }
    const results = await Promise.allSettled(jobs.map(([, run]) => run()));
    for (const [i, r] of results.entries()) {
      if (r.status === "rejected") {
        console.error(JSON.stringify({ kind: jobs[i][0], ok: false }));
        await reportError(env, r.reason, { source: "cron", route: jobs[i][0], host: new URL(env.BETTER_AUTH_URL).host, release: APP_VERSION });
      }
    }
  },
};

import { Hono, type Context } from "hono";
import { checkAreaDayCells } from "./area-days";
import {
  checkHiddenDate,
  checkItemRef,
  checkManualVisit,
  checkMerge,
  checkSplit,
  checkVisitEdit,
} from "./timeline-edit-checks";
import { checkBusinessMark, checkTaxYear } from "./mileage-checks";
import {
  createLiveToken,
  liveIngestEnabled,
  livePointsPage,
  liveStatus,
  liveSyncState,
  markLiveCommitted,
  revokeLiveToken,
  wipeLiveBuffer,
} from "./live/service";
import { proFeatureFor, proRequiredMessage } from "./plan";
import { LIVE_COMMITS_PER_HOUR, LIVE_COMMIT_MAX_BYTES, checkLiveCommit, commitLiveDay } from "./live/commit";
import { handleLiveIngest } from "./live/ingest";
import { cors } from "hono/cors";
import { stream } from "hono/streaming";
import { HTTPException } from "hono/http-exception";
import { routePath } from "hono/route";
import { endTime, startTime, timing, type TimingVariables } from "hono/timing";
import {
  tenantForUser,
  withTenant,
  isEntitled,
  isReadOnlyGrace,
  subscriptionAllowsImport,
  isStaffRole,
  quotaForEntitled,
  PLAN_QUOTAS,
  type TenantId,
  type PlaceColorToken,
} from "@locations/db";
import { APP_VERSION } from "./version";
import { googleAuthEnabled, type Env } from "./env";
import { createAuth, decodeVerifyTokenPayload } from "./auth";
import { corsOriginFor } from "./cors";
import { blockDemo, isDemoBlockedAuthPath } from "./guards";
import { clientIp, networkOf, rateLimit } from "./rate-limit";
import { authLimits, sharedRateLimit } from "./limits/shared";
import { readCspReport } from "./csp-report";
import { applySecurityHeaders, isProductionHttps } from "./security-headers";
import { registerAdminRoutes } from "./admin";
import { registerBrimRoutes } from "./brim/routes";
import { BRIM_SYNC_CRON, runBrimSync } from "./brim/sync";
import { resolveOpsFlags } from "./ops-flags";
import {
  cspSourcesForHosts,
  extraCspHostsFromEnv,
  mapStyleUrls,
  parseCustomTileHosts,
  sanitizeBookmarks,
  validateTileTemplate,
} from "./map-tiles";
import { sniffTimelineJson } from "./upload-sniff";
import { extractTimelineJsonFromZip, isZipMagic } from "./unzip-takeout";
import { deleteR2Prefix } from "./r2-prefix";
import {
  stripeClient,
  priceIdForInterval,
  hasStripeEvent,
  recordStripeEvent,
  syncSubscriptionFromStripe,
} from "./billing";
import {
  configureGeoEndpoints,
  getAnalytics,
  loadDayRows,
  buildDay,
  closeDb,
  getDays,
  getDb,
  getHeatmap,
  enrichHeatmapSettlements,
  getImportStatus,
  getOverview,
  getRouteProgress,
  getSubscription,
  getUserSettings,
  listPlaceLabels,
  listFilterPresets,
  saveFilterPreset,
  deleteFilterPreset,
  listSources,
  removeSource,
  resolveCoords,
  searchTenant,
  updateImportJob,
  upsertPlaceLabel,
  upsertUserSettings,
  wipeTenantData,
  emailForTenant,
  getImportJob,
  getAccountExportPayload,
  createExportJob,
  getExportJob,
  getActiveExportJob,
  updateExportJob,
  listClusters,
  getCluster,
  listClusterVisits,
  getCorridorDetail,
  getTripRange,
  getRouteLines,
  getHotspotDays,
  getExportRows,
  deletePlaceData,
  getRangeInsights,
  getAreaPoints,
  getAreaDays,
  getTripDaySummaries,
  mergePlaceKeys,
  splitPlaceMerge,
  getOnThisDay,
  saveTimelineOverride,
  hideItem,
  restoreItem,
  listHidden,
  editVisit,
  addManualVisit,
  splitVisit,
  mergeVisits,
  listMileage,
  markBusinessJourneys,
  applyRetention,
  RETENTION_YEAR_OPTIONS,
  listNamedTrips,
  upsertNamedTrip,
  deleteNamedTrip,
  listChapters,
  upsertChapter,
  deleteChapter,
  listImportJobs,
  patchSource,
  deleteTenantDateRange,
  rewarmRoutes,
  pingDatabase,
} from "./services";
import { billingEmailKind, sendProductEmail } from "./email";
import { parsePlaceColor, sanitizePlaceTags } from "./place-labels";
import { runMonthlyRecaps } from "./monthly-recap";
import { runRetention } from "./retention";
import { runHousekeeping } from "./housekeeping";
import { notifyImportJob } from "./import-notify";
import { isProbePath, probeNotFound } from "./probe-paths";
import {
  AGGREGATE_INPUT_PAGE,
  IMPORT_BATCH_ROWS,
  MODE_DETECT_PAGE,
  applyModeUpdates,
  checkModeUpdates,
  modeDetectInputPage,
  modeDetectionVersion,
  aggregateInputPage,
  aggregatesStale,
  appendImportRows,
  cancelImportJob,
  checkAggregateWrite,
  checkMemories,
  checkRowBatch,
  existingImportDays,
  readBatchBody,
  startImportJob,
  finishImportJob,
  openImportJob,
  writeAggregates,
} from "./import-session";
import { runExportPackJob } from "./export-pack-job";
import { publicExportJob } from "./export-pack";
import {
  EXPORT_FORMATS,
  blurHome,
  guessHomePlace,
  toGeoJson,
  toGpx,
  toVisitsCsv,
  type ExportFormat,
} from "./exports";

type Variables = {
  user: { id: string; email: string; name: string; role: string } | null;
  tenant: TenantId;
  /** Neon pools opened by this request, closed once the response is sent. */
  pools: { end: () => Promise<void> }[];
  /** This request's pool-backed DB, opened on first use and shared by every query. */
  db?: ReturnType<typeof getDb>;
};

type AppEnv = { Bindings: Env; Variables: Variables & TimingVariables };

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

/**
 * Pool-backed DB for this request; the pool is closed after the response. One pool
 * per request: tenant transactions and the shared route/place cache reads (which run
 * after the transaction commits) reuse the same WebSocket instead of opening another.
 */
function requestDb(c: Context<AppEnv>) {
  const existing = c.get("db");
  if (existing) return existing;
  const db = getDb(c.env);
  const client = (db as { $client?: { end?: () => Promise<void> } }).$client;
  if (client?.end) c.get("pools")?.push(client as { end: () => Promise<void> });
  c.set("db", db);
  return db;
}

/** Run `fn` and record its duration as a `Server-Timing` metric on this response. */
async function timed<T>(c: Context<AppEnv>, metric: string, fn: () => Promise<T>): Promise<T> {
  startTime(c, metric);
  try {
    return await fn();
  } finally {
    endTime(c, metric);
  }
}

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

app.post("/api/auth/demo", async (c) => {
  const ip = clientIp(c.req.raw.headers);
  const limited = await sharedRateLimit(c.env, { key: `demo:${networkOf(ip)}`, limit: 10, windowMs: 60_000 });
  if (!limited.ok) {
    c.header("Retry-After", String(limited.retryAfterSec));
    return c.json({ error: "Too many demo requests" }, 429);
  }
  const email = c.env.DEMO_EMAIL || "demo@locations.app";
  const password = c.env.DEMO_PASSWORD;
  if (!password) {
    return c.json({ error: "Demo is not configured" }, 503);
  }
  const auth = createAuth(c.env);
  return auth.api.signInEmail({
    body: { email, password },
    headers: c.req.raw.headers,
    asResponse: true,
  });
});

app.all("/api/auth/*", async (c) => {
  const ip = clientIp(c.req.raw.headers);
  const limited = rateLimit({
    key: `auth:${ip}`,
    limit: 30,
    windowMs: 60_000,
  });
  if (!limited.ok) {
    c.header("Retry-After", String(limited.retryAfterSec));
    return c.json({ error: "Too many auth requests" }, 429);
  }
  for (const limit of authLimits(c.req.method, c.req.path, networkOf(ip))) {
    const shared = await sharedRateLimit(c.env, limit);
    if (!shared.ok) {
      c.header("Retry-After", String(shared.retryAfterSec));
      return c.json({ error: "Too many auth requests" }, 429);
    }
  }
  const blocked = await turnstileGate(c.env, c.req.raw, ip);
  if (blocked) return blocked;
  const needsPassword = await twoFactorBlocksEmailSignIn(c.req.raw, dbTwoFactorLookup(c.env));
  if (needsPassword) return needsPassword;
  const needsPasswordForPasskey = await twoFactorBlocksPasskeySignIn(
    c.req.raw,
    dbPasskeyTwoFactorLookup(c.env),
  );
  if (needsPasswordForPasskey) return needsPasswordForPasskey;
  const flags = await resolveOpsFlags(c.env);
  const auth = createAuth(c.env, { disableSignUp: flags.signupDisabled });
  if (isDemoBlockedAuthPath(c.req.method, c.req.path)) {
    const current = await auth.api.getSession({ headers: c.req.raw.headers });
    if ((current?.user as { role?: string } | undefined)?.role === "demo") {
      return c.json({ error: "The shared demo account cannot change account settings" }, 403);
    }
  }
  if (
    c.req.method === "POST" &&
    c.req.path.replace(/\/+$/, "") === "/api/auth/passkey/delete-passkey"
  ) {
    const current = await auth.api.getSession({ headers: c.req.raw.headers });
    const userId = current?.user?.id;
    if (userId) {
      const blocked = await passkeyRemovalGuard(
        c.req.raw,
        userId,
        dbPasskeyRemovalLookup(c.env),
      );
      if (blocked) return blocked;
    }
  }
  const res = await auth.handler(c.req.raw);
  if (res.ok && c.req.method === "POST" && c.req.path.endsWith("/change-password")) {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    const email = session?.user?.email;
    const role = (session?.user as { role?: string } | undefined)?.role;
    if (email) {
      c.executionCtx.waitUntil(
        sendProductEmail(c.env, { kind: "password_changed", to: email, role }),
      );
    }
  }
  if (res.ok && c.req.method === "POST" && c.req.path.endsWith("/change-email")) {
    try {
      await auth.api.revokeOtherSessions({ headers: c.req.raw.headers });
    } catch {
      /* ignore */
    }
  }
  if (
    (res.ok || (res.status >= 300 && res.status < 400)) &&
    c.req.path.endsWith("/verify-email") &&
    decodeVerifyTokenPayload(c.req.url)?.requestType === "change-email-verification"
  ) {
    try {
      await auth.api.revokeOtherSessions({ headers: c.req.raw.headers });
    } catch {
      /* ignore */
    }
  }
  if (res.ok && c.req.method === "POST" && c.req.path.endsWith("/email-otp/change-email")) {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    const email = session?.user?.email;
    const role = (session?.user as { role?: string } | undefined)?.role;
    if (email) {
      c.executionCtx.waitUntil(
        sendProductEmail(c.env, { kind: "email_changed", to: email, role }),
      );
    }
    try {
      await auth.api.revokeOtherSessions({ headers: c.req.raw.headers });
    } catch {
      /* ignore */
    }
  }
  return res;
});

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

async function rejectIfLimited(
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

function isErrorResult(value: unknown): value is { error: string } {
  return typeof value === "object" && value !== null && "error" in value;
}

function isUploadFile(value: unknown): value is File {
  return (
    !!value &&
    typeof value === "object" &&
    "arrayBuffer" in value &&
    "size" in value &&
    "name" in value &&
    typeof (value as File).arrayBuffer === "function"
  );
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseSourceIds(raw: string | undefined): string[] | undefined {
  if (!raw) return undefined;
  const ids = raw.split(",").map((s) => s.trim()).filter(Boolean);
  return ids.length ? ids : undefined;
}

function zipBasename(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/");
  return parts[parts.length - 1] || path;
}

type TimelineUpload = {
  jsonText: string;
  chosenPath: string | null;
  candidates: string[];
};

async function readTimelineUpload(
  file: File,
  maxBytes: number,
): Promise<{ ok: true; value: TimelineUpload } | { ok: false; error: string; status: 400 | 413 }> {
  if (file.size > maxBytes) {
    return {
      ok: false,
      status: 413,
      error: `File too large (${Math.round(file.size / 1024 / 1024)}MB). Max ${Math.round(maxBytes / 1024 / 1024)}MB.`,
    };
  }
  const name = file.name.toLowerCase();
  if (name.endsWith(".mbox")) {
    return { ok: false, status: 400, error: "mbox is not supported. Upload Timeline JSON or a Takeout zip." };
  }
  const bytes = await file.arrayBuffer();
  if (name.endsWith(".zip") || isZipMagic(bytes)) {
    try {
      const extracted = await extractTimelineJsonFromZip(bytes);
      const sniffed = sniffTimelineJson(new TextEncoder().encode(extracted.text));
      if (!sniffed.ok) {
        return { ok: false, status: 400, error: sniffed.error };
      }
      return {
        ok: true,
        value: {
          jsonText: sniffed.text,
          chosenPath: extracted.chosenPath,
          candidates: extracted.candidates,
        },
      };
    } catch (err) {
      return { ok: false, status: 400, error: err instanceof Error ? err.message : "Invalid zip" };
    }
  }
  const sniffed = sniffTimelineJson(bytes);
  if (!sniffed.ok) {
    return { ok: false, status: 400, error: sniffed.error };
  }
  return {
    ok: true,
    value: { jsonText: sniffed.text, chosenPath: file.name || null, candidates: [file.name].filter(Boolean) },
  };
}

app.get("/api/config", async (c) => {
  const customTileHosts = parseCustomTileHosts(c.env.MAP_CUSTOM_TILE_HOSTS);
  const flags = await resolveOpsFlags(c.env);
  return c.json({
    mapTileDark:
      c.env.MAP_TILE_DARK_URL ||
      "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
    mapTileLight:
      c.env.MAP_TILE_LIGHT_URL ||
      "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
    mapAttr: c.env.MAP_TILE_ATTR || "&copy; OSM &copy; CARTO",
    mapStyleDark: mapStyleUrls(c.env).dark,
    mapStyleLight: mapStyleUrls(c.env).light,
    customTiles: customTileHosts.length > 0,
    customTileHosts,
    signupDisabled: flags.signupDisabled,
    googleAuth: googleAuthEnabled(c.env),
    turnstileSiteKey: turnstileSiteKey(c.env),
    globe: flags.globeEnabled,
    billingConfigured: Boolean(c.env.STRIPE_SECRET_KEY),
    errorReports: Boolean(parseSentryDsn(c.env.SENTRY_DSN)),
    pricing: {
      monthlyLabel: c.env.PUBLIC_PRICE_MONTHLY_LABEL || "£4 / month",
      yearlyLabel: c.env.PUBLIC_PRICE_YEARLY_LABEL || "£36 / year",
      trialDays: Number(c.env.PUBLIC_TRIAL_DAYS || 0) || null,
    },
    version: APP_VERSION,
    flags: {
      globe: flags.globeEnabled,
      demoTour: flags.demoTour,
      landing: flags.landingEnabled,
    },
  });
});

app.get("/api/me", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const user = c.get("user");
  const [sub, settings] = await withTenant(db, tenant, async (tx) => [
    await getSubscription(tx, tenant),
    await getUserSettings(tx, tenant),
  ]);
  const entitled =
    isEntitled(sub, { isDemo: user?.role === "demo" }) || isStaffRole(user?.role);
  const readOnlyGrace = isReadOnlyGrace(sub);
  return c.json({
    user,
    tenant,
    entitlements: {
      entitled,
      readOnlyGrace,
      status: sub?.status ?? "none",
      graceUntil: sub?.graceUntil ?? null,
    },
    // Same plan quota the import routes enforce, so the UI can check size up front.
    uploadLimitBytes: quotaForEntitled(Boolean(c.env.STRIPE_SECRET_KEY) ? entitled : true).maxUploadBytes,
    // "pro" whenever billing is off, so nothing is locked on sites that do not charge.
    plan: !c.env.STRIPE_SECRET_KEY || entitled ? "pro" : "free",
    settings,
  });
});

app.get("/api/overview", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await timed(c, "db", () => withTenant(db, tenant, (tx) => getOverview(tx, tenant))));
});

app.get("/api/days", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await timed(c, "db", () => withTenant(db, tenant, (tx) => getDays(tx, tenant))));
});

app.get("/api/day/:date", async (c) => {
  const date = c.req.param("date");
  if (!ISO_DATE.test(date)) return c.json({ error: "date must be YYYY-MM-DD" }, 400);
  const tenant = c.get("tenant");
  const sourceIds = parseSourceIds(c.req.query("sources"));
  // compare=1 also fetches the OSRM-predicted route for each journey.
  const dayOpts = { compare: c.req.query("compare") === "1", signal: c.req.raw.signal };
  // Tenant rows in a short transaction; routing and geocoding then run on the same
  // pool after it commits, so a slow day never holds a transaction open. The pool is
  // owned here (not by requestDb) because the streamed body outlives the middleware.
  const db = getDb(c.env);
  const loadRows = () => withTenant(db, tenant, (tx) => loadDayRows(tx, tenant, date, sourceIds));

  if (c.req.query("stream") === "1") {
    c.header("Content-Type", "application/x-ndjson; charset=utf-8");
    c.header("Cache-Control", "no-cache");
    return stream(c, async (out) => {
      const write = async (payload: unknown) => {
        await out.write(`${JSON.stringify(payload)}\n`);
      };
      try {
        await write({ type: "progress", stage: "Loading day records", detail: date, percent: 2 });
        const rows = await loadRows();
        if (!rows) {
          await write({ type: "error", error: "No data for this date" });
          return;
        }
        const result = await buildDay(db, tenant, date, rows, async (progress) => {
          await write({ type: "progress", ...progress });
        }, dayOpts);
        await write({ type: "result", data: result });
      } catch (err) {
        // Never send query text or coordinates to the client; log the kind only.
        console.error(JSON.stringify({ kind: "day_build", ok: false, error: err instanceof Error ? err.name : "unknown" }));
        await write({ type: "error", error: "Building this day failed. Try again in a moment." });
      } finally {
        await closeDb(db);
      }
    });
  }

  try {
    const rows = await timed(c, "db", loadRows);
    if (!rows) return c.json({ error: "No data for this date" }, 404);
    return c.json(await timed(c, "build", () => buildDay(db, tenant, date, rows, undefined, dayOpts)));
  } finally {
    await closeDb(db);
  }
});

app.delete("/api/days", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);

  const from = (c.req.query("from") ?? "").trim();
  const to = (c.req.query("to") ?? "").trim();
  const sourceId = (c.req.query("sourceId") ?? "").trim() || undefined;
  if (!ISO_DATE.test(from) || !ISO_DATE.test(to) || from > to) {
    return c.json({ error: "from and to must be YYYY-MM-DD with from <= to" }, 400);
  }

  const db = requestDb(c);
  const tenant = c.get("tenant");
  const result = await withTenant(db, tenant, (tx) =>
    deleteTenantDateRange(tx, tenant, { from, to, sourceId }),
  );
  if ("error" in result) return c.json(result, 404);
  return c.json(result);
});

app.get("/api/heatmap", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const sources = c.req.query("sources");
  const from = c.req.query("from") || undefined;
  const to = c.req.query("to") || undefined;
  if ((from && !ISO_DATE.test(from)) || (to && !ISO_DATE.test(to))) {
    return c.json({ error: "from and to must be YYYY-MM-DD" }, 400);
  }
  const band = c.req.query("band") || undefined;
  const season = c.req.query("season") || undefined;
  const includeDates = c.req.query("dates") === "1" || c.req.query("dates") === "true";
  if (band && !["morning", "daytime", "evening", "night"].includes(band)) {
    return c.json({ error: "band must be morning, daytime, evening or night" }, 400);
  }
  if (season && !["spring", "summer", "autumn", "winter"].includes(season)) {
    return c.json({ error: "season must be spring, summer, autumn or winter" }, 400);
  }
  const points = await timed(c, "db", () =>
    withTenant(db, tenant, (tx) =>
      getHeatmap(tx, tenant, {
        sourceIds: sources ? sources.split(",").filter(Boolean) : undefined,
        from,
        to,
        band: band as never,
        season: season as never,
        includeDates,
      }),
    ),
  );
  // Same pool, outside the tenant transaction (the cache tables have no RLS).
  return c.json(await timed(c, "geo", () => enrichHeatmapSettlements(db, points)));
});

app.get("/api/analytics/monthly", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => getAnalytics(tx, tenant, "monthly")));
});

app.get("/api/analytics/yearly", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => getAnalytics(tx, tenant, "yearly")));
});

app.get("/api/analytics/day-trips", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => getAnalytics(tx, tenant, "day-trips")));
});

app.get("/api/analytics/corridors", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => getAnalytics(tx, tenant, "corridors")));
});

app.get("/api/analytics/facts", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => getAnalytics(tx, tenant, "facts")));
});

app.get("/api/analytics/multi-day", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => getAnalytics(tx, tenant, "multi-day")));
});

app.get("/api/analytics/home-work", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => getAnalytics(tx, tenant, "home-work")));
});

app.get("/api/analytics/areas", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => getAnalytics(tx, tenant, "areas")));
});

app.get("/api/analytics/year-in-review", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const yearRaw = c.req.query("year");
  const year = yearRaw ? Number(yearRaw) : undefined;
  if (year && Number.isFinite(year)) {
    const keyed = await withTenant(db, tenant, (tx) => getAnalytics(tx, tenant, `year-in-review:${year}`));
    if (keyed && !Array.isArray(keyed)) return c.json(keyed);
    const yearly = (await withTenant(db, tenant, (tx) => getAnalytics(tx, tenant, "yearly"))) as {
      year: number;
      distance_miles: number;
      visits: number;
      activities: number;
      days_tracked: number;
      modes: Record<string, number>;
    }[];
    const monthly = (await withTenant(db, tenant, (tx) => getAnalytics(tx, tenant, "monthly"))) as {
      month: string;
      top_places: [string, number][];
    }[];
    const y = Array.isArray(yearly) ? yearly.find((row) => row.year === year) : undefined;
    if (!y) return c.json(null);
    const places = new Map<string, number>();
    for (const m of Array.isArray(monthly) ? monthly : []) {
      if (!m.month.startsWith(String(year))) continue;
      for (const [name, n] of m.top_places ?? []) places.set(name, (places.get(name) ?? 0) + n);
    }
    return c.json({
      ...y,
      top_places: [...places.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
    });
  }
  return c.json(await withTenant(db, tenant, (tx) => getAnalytics(tx, tenant, "year-in-review")));
});

app.get("/api/analytics/flights", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => getAnalytics(tx, tenant, "flights")));
});

app.get("/api/analytics/train-hops", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => getAnalytics(tx, tenant, "train-hops")));
});

app.get("/api/analytics/low-movement", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => getAnalytics(tx, tenant, "low-movement")));
});

app.get("/api/route-progress", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => getRouteProgress(tx, tenant)));
});

app.post("/api/routes/rewarm", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const user = c.get("user")!;
  const ip = clientIp(c.req.raw.headers);
  const limited = await rejectIfLimited(c, `rewarm:${user.id}:${ip}`, 20, 60_000);
  if (limited) return limited;
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await rewarmRoutes(db, tenant));
});

app.get("/api/place/:placeId", async (c) => {
  const user = c.get("user")!;
  const ip = clientIp(c.req.raw.headers);
  const limited = await rejectIfLimited(c, `place:${user.id}:${ip}`, 30, 60_000);
  if (limited) return limited;
  const db = requestDb(c);
  const lat = Number(c.req.query("lat") ?? 0);
  const lon = Number(c.req.query("lon") ?? 0);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180 ||
    (!lat && !lon)
  ) {
    return c.json({ name: "Unknown", address: "" });
  }
  const qLat = Math.round(lat * 1e5) / 1e5;
  const qLon = Math.round(lon * 1e5) / 1e5;
  return c.json(await resolveCoords(db, qLat, qLon));
});

app.get("/api/sources", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => listSources(tx, tenant)));
});

app.patch("/api/sources/:id", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);

  const body = (await c.req.json().catch(() => null)) as { label?: string; color?: unknown } | null;
  const hasLabel = typeof body?.label === "string";
  const hasColor = body !== null && typeof body === "object" && "color" in body;
  if (!hasLabel && !hasColor) return c.json({ error: "label or color is required" }, 400);

  let color: PlaceColorToken | null | undefined;
  if (hasColor) {
    const parsed = parsePlaceColor(body.color);
    if (!parsed.ok) return c.json({ error: "Invalid color" }, 400);
    color = parsed.value;
  }

  const db = requestDb(c);
  const tenant = c.get("tenant");
  const result = await withTenant(db, tenant, (tx) =>
    patchSource(tx, tenant, c.req.param("id"), {
      label: hasLabel ? body.label : undefined,
      color,
    }),
  );
  if ("error" in result) {
    const status = result.error === "Source not found" ? 404 : 400;
    return c.json(result, status);
  }
  return c.json(result);
});

app.delete("/api/sources/:id", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);

  const db = requestDb(c);
  const tenant = c.get("tenant");
  const result = await withTenant(db, tenant, (tx) => removeSource(tx, tenant, c.req.param("id")));
  if ("error" in result) return c.json(result, 404);
  return c.json(result);
});

app.get("/api/import/status", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => getImportStatus(tx, tenant)));
});

// ---- Browser-driven import (Workers free plan: the browser parses, these store batches) ----

/** Days already stored for one source, so the browser can preview overlap and skip days. */
app.get("/api/import/existing", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const tenant = c.get("tenant");
  const sourceId = (c.req.query("sourceId") ?? "").trim();
  const db = requestDb(c);
  const result = await withTenant(db, tenant, (tx) => existingImportDays(tx, tenant, sourceId || undefined));
  if (!result) return c.json({ error: "Source not found" }, 404);
  return c.json(result);
});

app.post("/api/import/start", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const user = c.get("user")!;
  const tenant = c.get("tenant");
  const ip = clientIp(c.req.raw.headers);
  const limited = await sharedRateLimit(c.env, { key: `import:${user.id}`, limit: 5, windowMs: 60 * 60_000 });
  if (!limited.ok) {
    c.header("Retry-After", String(limited.retryAfterSec));
    return c.json({ error: "Too many import requests. Try again later." }, 429);
  }
  const verified = Boolean(
    (await createAuth(c.env).api.getSession({ headers: c.req.raw.headers }))?.user?.emailVerified,
  );
  if (!verified) return c.json({ error: "Verify your email before importing Timeline data" }, 403);

  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  const visitCount = Number(body.visitCount);
  const activityCount = Number(body.activityCount);
  const parsedCount = Number(body.parsedCount);
  if (![visitCount, activityCount, parsedCount].every((n) => Number.isInteger(n) && n >= 0)) {
    return c.json({ error: "visitCount, activityCount and parsedCount must be whole numbers" }, 400);
  }
  if (visitCount + activityCount === 0) return c.json({ error: "No stays or journeys found in this file" }, 400);
  const merge = body.merge === true;
  const sourceIdField = typeof body.sourceId === "string" ? body.sourceId.trim().slice(0, 64) : "";
  const labelField = typeof body.label === "string" ? body.label.trim().slice(0, 80) : "";
  const chosenFile = typeof body.chosenFile === "string" ? body.chosenFile.slice(0, 200) : null;

  const db = requestDb(c);
  const sub = await withTenant(db, tenant, (tx) => getSubscription(tx, tenant));
  // Everyone may import: free accounts within the free plan's limits (one source).
  const pro = subscriptionAllowsImport(sub?.status) || isStaffRole(user.role);
  const quota = quotaForEntitled(Boolean(c.env.STRIPE_SECRET_KEY) ? pro : true);
  if (visitCount + activityCount > quota.maxImportRows) {
    return c.json({ error: `This plan stores up to ${quota.maxImportRows.toLocaleString("en-GB")} stays and journeys per import` }, 413);
  }

  const started = await withTenant(db, tenant, (tx) =>
    startImportJob(tx, tenant, {
      userId: user.id,
      sourceId: sourceIdField || undefined,
      label: labelField,
      merge,
      chosenFile,
      parsedCount,
      maxSources: quota.maxSources,
    }),
  );
  if (started.status === 409) return c.json({ error: "An import is already running. If an earlier one stopped, wait three minutes and try again" }, 409);
  if (started.status === 404) return c.json({ error: "Source not found" }, 404);
  if (started.status === 403) {
    return c.json(
      {
        error:
          quota.maxSources === 1
            ? "The free plan keeps one Timeline source. Add to it or replace it, or upgrade to Pro for up to 20."
            : "Source limit reached for this plan",
      },
      403,
    );
  }
  if (started.status === 422) return c.json({ error: "That source is kept for phone sync. Choose another name." }, 400);
  if (started.status !== 200) return c.json({ error: "Could not start import" }, 500);
  return c.json({ jobId: started.jobId, sourceId: started.sourceId, label: started.label, batchRows: IMPORT_BATCH_ROWS });
});

app.post("/api/import/:jobId/rows", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const tenant = c.get("tenant");
  const body = await readBatchBody(c.req.raw);
  if (!body.ok) return c.json({ error: body.status === 413 ? "Batch too large" : "JSON body required" }, body.status);
  const db = requestDb(c);
  const result = await withTenant(db, tenant, async (tx) => {
    // Ownership first: another tenant's or unknown job is 404 whatever the body says.
    const job = await openImportJob(tx, tenant, c.req.param("jobId"));
    if (!job) return null;
    const checked = checkRowBatch(body.value);
    if (!checked.ok) return { invalid: checked.error };
    const stored = (job.visitCount ?? 0) + (job.activityCount ?? 0);
    const incoming = checked.value.visits.length + checked.value.activities.length;
    if (stored + incoming > PLAN_QUOTAS.pro.maxImportRows) return { tooMany: true as const };
    if (incoming > 0) await appendImportRows(tx, tenant, job, checked.value);
    // `reason` is a field name and rule ("visit duration out of range"), never a value.
    return { stored: stored + incoming, skipped: checked.value.skipped, reason: checked.value.firstSkipped };
  });
  if (!result) return c.json({ error: "Import not found" }, 404);
  if ("invalid" in result) return c.json({ error: result.invalid }, 400);
  if ("tooMany" in result) return c.json({ error: "Import is larger than allowed" }, 413);
  return c.json(result);
});

app.post("/api/import/:jobId/finish", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const tenant = c.get("tenant");
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown> | null;
  const db = requestDb(c);
  const jobId = c.req.param("jobId");
  const done = await withTenant(db, tenant, async (tx) => {
    const job = await openImportJob(tx, tenant, jobId);
    if (!job) return null;
    const memories = checkMemories(body?.memories);
    if (!memories.ok) return { invalid: memories.error };
    await finishImportJob(tx, tenant, job, memories.value);
    return job.id;
  });
  if (!done) return c.json({ error: "Import not found" }, 404);
  if (typeof done !== "string") return c.json({ error: done.invalid }, 400);
  c.executionCtx.waitUntil(notifyImportJob(c.env, tenant, done).catch(() => undefined));
  return c.json({ jobId: done, status: "ready", aggregatesStale: true });
});

/** The browser gave up on an upload: fail the job and drop its rows so a retry can start. */
app.post("/api/import/:jobId/cancel", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const tenant = c.get("tenant");
  const db = requestDb(c);
  const jobId = c.req.param("jobId");
  const cancelled = await withTenant(db, tenant, (tx) => cancelImportJob(tx, tenant, jobId));
  if (!cancelled) return c.json({ error: "Import not found" }, 404);
  c.executionCtx.waitUntil(notifyImportJob(c.env, tenant, jobId).catch(() => undefined));
  return c.json({ jobId, status: "error" });
});

// ---- Aggregates the browser recomputes (day_stats, analytics_cache) ----

app.get("/api/aggregates/status", async (c) => {
  const tenant = c.get("tenant");
  const db = requestDb(c);
  // modeVersion: GPS mode detection last finished with this detector version (null: never).
  const status = await withTenant(db, tenant, async (tx) => ({
    stale: await aggregatesStale(tx, tenant),
    modeVersion: await modeDetectionVersion(tx, tenant),
  }));
  return c.json(status);
});

app.get("/api/aggregates/input", async (c) => {
  const tenant = c.get("tenant");
  const table = c.req.query("table");
  if (table !== "visits" && table !== "activities") return c.json({ error: "table must be visits or activities" }, 400);
  const after = Number(c.req.query("after") ?? 0);
  if (!Number.isInteger(after) || after < 0) return c.json({ error: "after must be a row id" }, 400);
  const db = requestDb(c);
  const rows = await withTenant(db, tenant, (tx) => aggregateInputPage(tx, tenant, table, after));
  const last = rows.at(-1);
  return c.json({ rows, next: rows.length === AGGREGATE_INPUT_PAGE && last ? last.id : null });
});

app.post("/api/aggregates", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const tenant = c.get("tenant");
  const body = await readBatchBody(c.req.raw);
  if (!body.ok) return c.json({ error: body.status === 413 ? "Chunk too large" : "JSON body required" }, body.status);
  const checked = checkAggregateWrite(body.value);
  if (!checked.ok) return c.json({ error: checked.error }, 400);
  const db = requestDb(c);
  await withTenant(db, tenant, (tx) => writeAggregates(tx, tenant, checked.value));
  return c.json({ ok: true, days: checked.value.dayStats.length, keys: checked.value.analytics.length, done: checked.value.done });
});

// GPS mode detection (trains Google labelled as driving, etc.) runs in the browser:
// it pages journeys out here and writes back the few that change.
app.get("/api/journeys/detect-input", async (c) => {
  const tenant = c.get("tenant");
  const after = Number(c.req.query("after") ?? 0);
  if (!Number.isInteger(after) || after < 0) return c.json({ error: "after must be a row id" }, 400);
  const db = requestDb(c);
  const { rows, version } = await withTenant(db, tenant, async (tx) => ({
    rows: await modeDetectInputPage(tx, tenant, after),
    version: after === 0 ? await modeDetectionVersion(tx, tenant) : null,
  }));
  const last = rows.at(-1);
  return c.json({ rows, version, next: rows.length === MODE_DETECT_PAGE && last ? last.id : null });
});

app.post("/api/journeys/modes", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const tenant = c.get("tenant");
  const body = await readBatchBody(c.req.raw);
  if (!body.ok) return c.json({ error: body.status === 413 ? "Chunk too large" : "JSON body required" }, body.status);
  const checked = checkModeUpdates(body.value);
  if (!checked.ok) return c.json({ error: checked.error }, 400);
  const db = requestDb(c);
  const changed = await withTenant(db, tenant, (tx) => applyModeUpdates(tx, tenant, checked.value));
  return c.json({ ok: true, changed });
});

app.get("/api/search", async (c) => {
  const user = c.get("user")!;
  const ip = clientIp(c.req.raw.headers);
  const limited = await rejectIfLimited(c, `search:${user.id}:${ip}`, 60, 60_000);
  if (limited) return limited;
  const q = c.req.query("q") ?? "";
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => searchTenant(tx, tenant, q)));
});

app.get("/api/clusters", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const limit = Number(c.req.query("limit") ?? 50);
  return c.json(
    await withTenant(db, tenant, (tx) =>
      listClusters(tx, tenant, {
        q: c.req.query("q") ?? undefined,
        sort: c.req.query("sort") ?? undefined,
        limit: Number.isFinite(limit) ? limit : 50,
        cursor: c.req.query("cursor") ?? undefined,
      }),
    ),
  );
});

app.get("/api/clusters/:key/visits", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const key = decodeURIComponent(c.req.param("key"));
  return c.json(
    await withTenant(db, tenant, (tx) =>
      listClusterVisits(tx, tenant, key, {
        from: c.req.query("from") ?? undefined,
        to: c.req.query("to") ?? undefined,
        limit: Number(c.req.query("limit") ?? 40),
        cursor: c.req.query("cursor") ?? undefined,
      }),
    ),
  );
});

app.get("/api/clusters/:key", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const key = decodeURIComponent(c.req.param("key"));
  const row = await withTenant(db, tenant, (tx) => getCluster(tx, tenant, key));
  if (!row) return c.json({ error: "Not found" }, 404);
  return c.json(row);
});

app.get("/api/corridors/:a/:b", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const a = decodeURIComponent(c.req.param("a"));
  const b = decodeURIComponent(c.req.param("b"));
  const row = await withTenant(db, tenant, (tx) => getCorridorDetail(tx, tenant, a, b));
  if (!row) return c.json({ error: "Not found" }, 404);
  return c.json(row);
});

app.get("/api/routes", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const result = await withTenant(db, tenant, (tx) =>
    getRouteLines(tx, tenant, {
      from: (c.req.query("from") ?? "").trim(),
      to: (c.req.query("to") ?? "").trim(),
      sourceIds: parseSourceIds(c.req.query("sources")),
    }),
  );
  if (isErrorResult(result)) return c.json(result, 400);
  return c.json(result);
});

app.delete("/api/places/:key/data", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const result = await withTenant(db, tenant, (tx) =>
    deletePlaceData(tx, tenant, decodeURIComponent(c.req.param("key"))),
  );
  if ("error" in result) return c.json({ error: result.error }, result.status);
  return c.json(result);
});

app.patch("/api/overrides", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: "JSON body required" }, 400);
  const db = requestDb(c);
  const tenant = c.get("tenant");
  // Pick fields explicitly: never spread the request body into a write.
  const result = await withTenant(db, tenant, (tx) =>
    saveTimelineOverride(tx, tenant, { kind: body.kind, start: body.start, note: body.note, mode: body.mode }),
  );
  if ("error" in result) return c.json({ error: result.error }, result.status);
  return c.json(result);
});

/* Visit editing: each body is checked field by field before any write. */
type EditResult = { error: string; status: 400 | 404 | 409 } | Record<string, unknown>;
const editRoute =
  <T,>(check: (body: unknown) => { ok: true; value: T } | { ok: false; error: string }, run: (tx: Parameters<typeof hideItem>[0], tenant: Parameters<typeof hideItem>[1], value: T) => Promise<EditResult>) =>
  async (c: Context<AppEnv>) => {
    const blocked = blockDemo(c.get("user"));
    if (blocked) return c.json(blocked, 403);
    const body = await c.req.json().catch(() => null);
    const checked = check(body);
    if (!checked.ok) return c.json({ error: checked.error }, 400);
    const tenant = c.get("tenant");
    const result = await withTenant(requestDb(c), tenant, (tx) => run(tx, tenant, checked.value));
    if ("error" in result && typeof result.error === "string") return c.json({ error: result.error }, result.status as 400);
    return c.json(result);
  };

app.post("/api/timeline/hide", editRoute(checkItemRef, (tx, tenant, v) => hideItem(tx, tenant, v)));
app.post("/api/timeline/restore", editRoute(checkItemRef, (tx, tenant, v) => restoreItem(tx, tenant, v)));
app.post("/api/visits/edit", editRoute(checkVisitEdit, (tx, tenant, v) => editVisit(tx, tenant, v)));
app.post("/api/visits/manual", editRoute(checkManualVisit, (tx, tenant, v) => addManualVisit(tx, tenant, v)));
app.post("/api/visits/split", editRoute(checkSplit, (tx, tenant, v) => splitVisit(tx, tenant, v)));
app.post("/api/visits/merge", editRoute(checkMerge, (tx, tenant, v) => mergeVisits(tx, tenant, v)));

app.get("/api/timeline/hidden", async (c) => {
  const date = checkHiddenDate(c.req.query("date"));
  if (!date) return c.json({ error: "date must be YYYY-MM-DD" }, 400);
  const tenant = c.get("tenant");
  const items = await withTenant(requestDb(c), tenant, (tx) => listHidden(tx, tenant, date));
  return c.json({ items });
});

/* Phone sync: a token for OwnTracks or Overland, and the buffer's status. */
app.post("/api/live/token", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  if (!liveIngestEnabled(c.env)) return c.json({ error: "Phone sync is not available yet" }, 404);
  const user = c.get("user")!;
  const limited = await rejectIfLimited(c, `live-token:${user.id}`, 10, 60 * 60_000);
  if (limited) return limited;
  const verified = Boolean(
    (await createAuth(c.env).api.getSession({ headers: c.req.raw.headers }))?.user?.emailVerified,
  );
  if (!verified) return c.json({ error: "Verify your email before turning on phone sync" }, 403);
  const tenant = c.get("tenant");
  const sub = await withTenant(requestDb(c), tenant, (tx) => getSubscription(tx, tenant));
  if (c.env.STRIPE_SECRET_KEY && !(subscriptionAllowsImport(sub?.status) || isStaffRole(user.role))) {
    return c.json({ error: "An active subscription is required for phone sync" }, 402);
  }
  const token = await createLiveToken(c.env, user.id);
  c.header("Cache-Control", "no-store");
  return c.json({ token });
});

app.delete("/api/live/token", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  if (!c.env.LIVE) return c.json({ ok: true });
  await revokeLiveToken(c.env, c.get("user")!.id, c.req.query("wipe") === "1");
  return c.json({ ok: true });
});

app.get("/api/live/status", async (c) => {
  const user = c.get("user")!;
  const enabled = liveIngestEnabled(c.env);
  // The demo never has a buffer; asking would create one.
  if (!enabled || user.role === "demo") return c.json({ enabled, status: null });
  return c.json({ enabled, status: await liveStatus(c.env, user.id) });
});

/* Phone sync, browser side: plan from the buffer's state, read packed points, write a day. */
app.get("/api/live/sync-state", async (c) => {
  const user = c.get("user")!;
  const enabled = liveIngestEnabled(c.env);
  // The demo never has a buffer; asking would create one.
  if (!enabled || user.role === "demo") return c.json({ enabled, state: null });
  c.header("Cache-Control", "no-store");
  return c.json({ enabled, state: await liveSyncState(c.env, user.id) });
});

app.get("/api/live/points", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  if (!liveIngestEnabled(c.env)) return c.json({ error: "Phone sync is not available yet" }, 404);
  const from = Number(c.req.query("from"));
  const to = Number(c.req.query("to"));
  const after = Number(c.req.query("after") ?? "0");
  if (![from, to, after].every(Number.isSafeInteger) || after < 0 || to < from) {
    return c.json({ error: "from, to and after must be whole numbers" }, 400);
  }
  c.header("Cache-Control", "no-store");
  return c.json(await livePointsPage(c.env, c.get("user")!.id, { from, to, after }));
});

app.post("/api/live/commit", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  if (!liveIngestEnabled(c.env)) return c.json({ error: "Phone sync is not available yet" }, 404);
  const user = c.get("user")!;
  const limited = await rejectIfLimited(c, `live-commit:${user.id}`, LIVE_COMMITS_PER_HOUR, 60 * 60_000);
  if (limited) return limited;
  const text = await c.req.text();
  if (text.length > LIVE_COMMIT_MAX_BYTES) return c.json({ error: "Day too large" }, 413);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return c.json({ error: "JSON body required" }, 400);
  }
  const checked = checkLiveCommit(raw);
  if (!checked.ok) return c.json({ error: checked.error }, 400);
  const tenant = c.get("tenant");
  const db = requestDb(c);
  const sub = await withTenant(db, tenant, (tx) => getSubscription(tx, tenant));
  if (c.env.STRIPE_SECRET_KEY && !(subscriptionAllowsImport(sub?.status) || isStaffRole(user.role))) {
    return c.json({ error: "An active subscription is required for phone sync" }, 402);
  }
  const result = await withTenant(db, tenant, (tx) => commitLiveDay(tx, tenant, checked.value));
  if (result.status === "busy") return c.json({ error: "An import is running. Phone points are added after it finishes." }, 409);
  // A skipped day is recorded too, so it is only looked at again when new points arrive.
  await markLiveCommitted(c.env, user.id, [checked.value.day], checked.value.through);
  return c.json({ ...result, day: checked.value.day, skippedRows: checked.value.skipped });
});

/* Business mileage: car journeys in one UK tax year, and marking them as business. */
app.get("/api/mileage", async (c) => {
  const year = checkTaxYear(c.req.query("taxYear"));
  if (!year.ok) return c.json({ error: year.error }, 400);
  const tenant = c.get("tenant");
  const result = await withTenant(requestDb(c), tenant, (tx) => listMileage(tx, tenant, year.value));
  return c.json(result);
});

app.post("/api/mileage/mark", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const checked = checkBusinessMark(await c.req.json().catch(() => null));
  if (!checked.ok) return c.json({ error: checked.error }, 400);
  const tenant = c.get("tenant");
  const result = await withTenant(requestDb(c), tenant, (tx) => markBusinessJourneys(tx, tenant, checked.value));
  if ("error" in result) return c.json({ error: result.error }, result.status);
  return c.json(result);
});

app.get("/api/on-this-day", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  // The client sends its local date so "today" matches the user's calendar.
  const date = (c.req.query("date") ?? new Date().toISOString().slice(0, 10)).trim();
  if (!ISO_DATE.test(date)) return c.json({ error: "date must be YYYY-MM-DD" }, 400);
  const result = await withTenant(db, tenant, (tx) => getOnThisDay(tx, tenant, { date }));
  if (isErrorResult(result)) return c.json(result, 400);
  return c.json(result);
});

app.get("/api/areas/points", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => getAreaPoints(tx, tenant)));
});

// Read-only (a POST only because the cell list is too long for a URL), so the demo may use it.
app.post("/api/areas/days", async (c) => {
  const tenant = c.get("tenant");
  const body = await readBatchBody(c.req.raw);
  if (!body.ok) return c.json({ error: body.status === 413 ? "Request too large" : "JSON body required" }, body.status);
  const checked = checkAreaDayCells(body.value);
  if (!checked.ok) return c.json({ error: checked.error }, 400);
  const db = requestDb(c);
  return c.json(await withTenant(db, tenant, (tx) => getAreaDays(tx, tenant, checked.value)));
});

app.get("/api/trips/summary", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const result = await withTenant(db, tenant, (tx) =>
    getTripDaySummaries(tx, tenant, {
      from: (c.req.query("from") ?? "").trim(),
      to: (c.req.query("to") ?? "").trim(),
    }),
  );
  if (isErrorResult(result)) return c.json(result, 400);
  return c.json(result);
});

app.get("/api/insights/range", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const result = await withTenant(db, tenant, (tx) =>
    getRangeInsights(tx, tenant, {
      from: (c.req.query("from") ?? "").trim(),
      to: (c.req.query("to") ?? "").trim(),
    }),
  );
  if (isErrorResult(result)) return c.json(result, 400);
  return c.json(result);
});

app.get("/api/export/:format", async (c) => {
  const user = c.get("user")!;
  const ip = clientIp(c.req.raw.headers);
  const limited = await rejectIfLimited(c, `export-file:${user.id}:${ip}`, 20, 60_000);
  if (limited) return limited;
  const format = c.req.param("format") as ExportFormat;
  if (!EXPORT_FORMATS.includes(format)) return c.json({ error: "Format must be gpx, geojson or csv" }, 400);
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const result = await withTenant(db, tenant, (tx) =>
    getExportRows(tx, tenant, {
      from: c.req.query("from"),
      to: c.req.query("to"),
      journeys: format !== "csv",
    }),
  );
  if (isErrorResult(result)) return c.json(result, 400);
  // Home is guessed from all of the range's stays, before anything is blurred.
  const data =
    c.req.query("blur_home") === "1" ? blurHome(result, guessHomePlace(result.visits)) : result;
  // Only well-formed dates reach the download filename (it is a response header).
  const span =
    [c.req.query("from"), c.req.query("to")].filter((d): d is string => !!d && ISO_DATE.test(d)).join("_to_") || "all";
  const name = `locations-${span}`;
  if (format === "gpx") {
    c.header("Content-Type", "application/gpx+xml; charset=utf-8");
    c.header("Content-Disposition", `attachment; filename="${name}.gpx"`);
    return c.body(toGpx(data));
  }
  if (format === "geojson") {
    c.header("Content-Type", "application/geo+json; charset=utf-8");
    c.header("Content-Disposition", `attachment; filename="${name}.geojson"`);
    return c.body(JSON.stringify(toGeoJson(data)));
  }
  c.header("Content-Type", "text/csv; charset=utf-8");
  c.header("Content-Disposition", `attachment; filename="${name}-stays.csv"`);
  return c.body(toVisitsCsv(data.visits));
});

app.get("/api/hotspots/days", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const result = await withTenant(db, tenant, (tx) =>
    getHotspotDays(tx, tenant, {
      lat: Number(c.req.query("lat")),
      lon: Number(c.req.query("lon")),
      radiusM: c.req.query("radius_m") ? Number(c.req.query("radius_m")) : undefined,
    }),
  );
  if (isErrorResult(result)) return c.json(result, 400);
  return c.json(result);
});

app.get("/api/trip-range/:start/:end", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const result = await withTenant(db, tenant, (tx) =>
    getTripRange(tx, tenant, c.req.param("start"), c.req.param("end")),
  );
  if (isErrorResult(result)) {
    return c.json(result, 400);
  }
  return c.json(result);
});

app.get("/api/trips", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => listNamedTrips(tx, tenant)));
});

app.post("/api/trips", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const body = (await c.req.json().catch(() => null)) as {
    name?: string;
    start?: string;
    end?: string;
    dates?: string[];
  } | null;
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const result = await withTenant(db, tenant, (tx) =>
    upsertNamedTrip(tx, tenant, {
      name: body?.name ?? "",
      start: body?.start ?? "",
      end: body?.end ?? "",
      dates: body?.dates,
    }),
  );
  if (isErrorResult(result)) {
    return c.json(result, result.error === "Not found" ? 404 : 400);
  }
  return c.json(result);
});

app.patch("/api/trips/:id", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const body = (await c.req.json().catch(() => null)) as {
    name?: string;
    start?: string;
    end?: string;
    dates?: string[];
  } | null;
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const result = await withTenant(db, tenant, (tx) =>
    upsertNamedTrip(tx, tenant, {
      id: c.req.param("id"),
      name: body?.name ?? "",
      start: body?.start ?? "",
      end: body?.end ?? "",
      dates: body?.dates,
    }),
  );
  if (isErrorResult(result)) {
    return c.json(result, result.error === "Not found" ? 404 : 400);
  }
  return c.json(result);
});

app.delete("/api/trips/:id", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const result = await withTenant(db, tenant, (tx) => deleteNamedTrip(tx, tenant, c.req.param("id")));
  if (isErrorResult(result)) return c.json(result, 404);
  return c.json(result);
});

app.get("/api/chapters", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => listChapters(tx, tenant)));
});

app.post("/api/chapters", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const body = (await c.req.json().catch(() => null)) as {
    name?: string;
    start?: string;
    end?: string;
  } | null;
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const result = await withTenant(db, tenant, (tx) =>
    upsertChapter(tx, tenant, {
      name: body?.name ?? "",
      start: body?.start ?? "",
      end: body?.end ?? "",
    }),
  );
  if (isErrorResult(result)) {
    return c.json(result, result.error === "Not found" ? 404 : 400);
  }
  return c.json(result);
});

app.patch("/api/chapters/:id", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const body = (await c.req.json().catch(() => null)) as {
    name?: string;
    start?: string;
    end?: string;
  } | null;
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const result = await withTenant(db, tenant, (tx) =>
    upsertChapter(tx, tenant, {
      id: c.req.param("id"),
      name: body?.name ?? "",
      start: body?.start ?? "",
      end: body?.end ?? "",
    }),
  );
  if (isErrorResult(result)) {
    return c.json(result, result.error === "Not found" ? 404 : 400);
  }
  return c.json(result);
});

app.delete("/api/chapters/:id", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const result = await withTenant(db, tenant, (tx) => deleteChapter(tx, tenant, c.req.param("id")));
  if (isErrorResult(result)) return c.json(result, 404);
  return c.json(result);
});

app.get("/api/import/jobs", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => listImportJobs(tx, tenant)));
});

registerAdminRoutes(app);
registerBrimRoutes(app);

for (const key of [
  "away-nights",
  "commute",
  "firsts",
  "data-health",
  "moving",
  "anomaly",
  "streaks",
  "place-deltas",
  "lapsed-places",
  "hour-of-week",
  "personality",
  "activity-guesses",
  "badges",
] as const) {
  app.get(`/api/analytics/${key}`, async (c) => {
    const db = requestDb(c);
    const tenant = c.get("tenant");
    return c.json(await withTenant(db, tenant, (tx) => getAnalytics(tx, tenant, key)));
  });
}

app.patch("/api/account/settings", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const body = (await c.req.json().catch(() => null)) as {
    distanceUnit?: "mi" | "km";
    timezone?: string | null;
    monthlyRecapEnabled?: boolean;
    mapBookmarks?: unknown;
    mapTileDarkUrl?: string | null;
    mapTileLightUrl?: string | null;
    retentionYears?: number | null;
  } | null;
  const retentionYears = body?.retentionYears;
  if (
    retentionYears !== undefined &&
    retentionYears !== null &&
    !(RETENTION_YEAR_OPTIONS as readonly number[]).includes(retentionYears)
  ) {
    return c.json({ error: `Keep history for ${RETENTION_YEAR_OPTIONS.join(", ")} years, or forever` }, 400);
  }
  const allowedHosts = parseCustomTileHosts(c.env.MAP_CUSTOM_TILE_HOSTS);
  if (body?.mapTileDarkUrl != null && body.mapTileDarkUrl !== "") {
    const check = validateTileTemplate(body.mapTileDarkUrl, allowedHosts);
    if (!check.ok) return c.json({ error: check.error }, 400);
  }
  if (body?.mapTileLightUrl != null && body.mapTileLightUrl !== "") {
    const check = validateTileTemplate(body.mapTileLightUrl, allowedHosts);
    if (!check.ok) return c.json({ error: check.error }, 400);
  }
  let mapBookmarks: ReturnType<typeof sanitizeBookmarks> | undefined;
  if (body?.mapBookmarks !== undefined) {
    mapBookmarks = sanitizeBookmarks(body.mapBookmarks);
    if (!Array.isArray(mapBookmarks)) return c.json({ error: mapBookmarks.error }, 400);
  }
  let validatedTimezone: string | null | undefined = undefined;
  if (body?.timezone !== undefined) {
    if (body.timezone === null) {
      validatedTimezone = null;
    } else if (typeof body.timezone !== "string") {
      return c.json({ error: "Invalid IANA timezone" }, 400);
    } else {
      const trimmed = body.timezone.trim();
      if (trimmed === "") {
        validatedTimezone = null;
      } else {
        try {
          new Intl.DateTimeFormat(undefined, { timeZone: trimmed });
          validatedTimezone = trimmed;
        } catch {
          return c.json({ error: "Invalid IANA timezone" }, 400);
        }
      }
    }
  }
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const settings = await withTenant(db, tenant, (tx) =>
    upsertUserSettings(tx, tenant, {
      distanceUnit: body?.distanceUnit,
      timezone: validatedTimezone,
      monthlyRecapEnabled: body?.monthlyRecapEnabled,
      mapBookmarks: Array.isArray(mapBookmarks) ? mapBookmarks : undefined,
      mapTileDarkUrl: body?.mapTileDarkUrl,
      mapTileLightUrl: body?.mapTileLightUrl,
      retentionYears,
    }),
  );
  if (typeof retentionYears === "number") {
    // Apply the new limit now rather than waiting for the monthly run.
    c.executionCtx.waitUntil(
      (async () => {
        const jobDb = getDb(c.env);
        try {
          await withTenant(jobDb, tenant, (tx) => applyRetention(tx, tenant, retentionYears));
        } finally {
          await (jobDb as { $client?: { end?: () => Promise<void> } }).$client?.end?.();
        }
      })(),
    );
  }
  return c.json(settings);
});

app.get("/api/account/export", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const data = await withTenant(db, tenant, (tx) =>
    getAccountExportPayload(tx, tenant, { vrmEncryptionKey: c.env.VRM_ENCRYPTION_KEY }),
  );
  const stamp = new Date().toISOString().slice(0, 10);
  c.header("Content-Disposition", `attachment; filename="locations-export-${stamp}.json"`);
  return c.json({ tenant, exportedAt: new Date().toISOString(), ...data });
});

app.post("/api/account/export-pack", async (c) => {
  const user = c.get("user")!;
  // The demo tenant is shared sample data; a pack job per visitor is wasted work.
  if (user.role === "demo") {
    return c.json({ error: "The demo account cannot build export packs" }, 403);
  }
  const tenant = c.get("tenant");
  const ip = clientIp(c.req.raw.headers);
  const limited = await sharedRateLimit(c.env, { key: `export-pack:${tenant}`, limit: 3, windowMs: 10 * 60_000 });
  if (!limited.ok) {
    c.header("Retry-After", String(limited.retryAfterSec));
    return c.json({ error: "Too many export requests" }, 429);
  }
  const db = requestDb(c);
  const active = await withTenant(db, tenant, (tx) => getActiveExportJob(tx, tenant));
  if (active) {
    return c.json({ error: "An export is already running", job: publicExportJob(active) }, 409);
  }
  const jobId = crypto.randomUUID();
  const r2Key = `exports/${user.id}/${jobId}.zip`;
  await withTenant(db, tenant, (tx) =>
    createExportJob(tx, { id: jobId, tenant, userId: user.id, r2Key, status: "pending" }),
  );
  const message = { kind: "export_pack" as const, jobId, tenant, userId: user.id, r2Key };
  if (c.env.IMPORT_QUEUE) {
    await c.env.IMPORT_QUEUE.send(message);
  } else {
    c.executionCtx.waitUntil(runExportPackJob(c.env, message));
  }
  return c.json({ jobId, status: "pending" });
});

app.get("/api/account/export-pack/:jobId/file", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const jobId = c.req.param("jobId");
  const job = await withTenant(db, tenant, (tx) => getExportJob(tx, jobId, tenant));
  if (!job) return c.json({ error: "Not found" }, 404);
  if (job.status === "pending" || job.status === "processing") {
    return c.json({ error: "Pack is still building" }, 409);
  }
  if (job.status !== "ready" || !job.r2Key) {
    return c.json({ error: "Pack expired. Request a new download." }, 410);
  }
  const obj = await c.env.UPLOADS.get(job.r2Key);
  if (!obj) {
    return c.json({ error: "Pack expired. Request a new download." }, 410);
  }
  const bytes = await obj.arrayBuffer();
  try {
    await c.env.UPLOADS.delete(job.r2Key);
  } catch {
    /* ignore missing object */
  }
  await withTenant(db, tenant, (tx) =>
    updateExportJob(tx, jobId, tenant, { r2Key: null }),
  );
  const stamp = new Date().toISOString().slice(0, 10);
  c.header("Content-Type", "application/zip");
  c.header("Content-Disposition", `attachment; filename="locations-gdpr-pack-${stamp}.zip"`);
  return c.body(bytes);
});

app.get("/api/account/export-pack/:jobId", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const jobId = c.req.param("jobId");
  const job = await withTenant(db, tenant, (tx) => getExportJob(tx, jobId, tenant));
  if (!job) return c.json({ error: "Not found" }, 404);
  return c.json(publicExportJob(job));
});

app.get("/api/places/labels", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const labels = await withTenant(db, tenant, (tx) => listPlaceLabels(tx, tenant));
  return c.json(labels);
});

app.get("/api/filter-presets", async (c) => {
  const db = requestDb(c);
  const tenant = c.get("tenant");
  return c.json(await withTenant(db, tenant, (tx) => listFilterPresets(tx, tenant)));
});

app.post("/api/filter-presets", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const body = await c.req.json().catch(() => null);
  const tenant = c.get("tenant");
  const db = requestDb(c);
  const result = await withTenant(db, tenant, (tx) => saveFilterPreset(tx, tenant, body));
  if ("error" in result) return c.json({ error: result.error }, 400);
  return c.json(result);
});

app.delete("/api/filter-presets/:id", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const tenant = c.get("tenant");
  const db = requestDb(c);
  const removed = await withTenant(db, tenant, (tx) =>
    deleteFilterPreset(tx, tenant, c.req.param("id")),
  );
  if (!removed) return c.json({ error: "Not found" }, 404);
  return c.json({ ok: true });
});

app.post("/api/account/delete", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const user = c.get("user")!;
  const ip = clientIp(c.req.raw.headers);
  const limited = await rejectIfLimited(c, `account-delete:${user.id}:${ip}`, 5, 60 * 60_000);
  if (limited) return limited;
  const tenant = c.get("tenant");
  const db = requestDb(c);
  const prefix = `uploads/${user.id}/`;
  await deleteR2Prefix(c.env.UPLOADS, prefix);
  await deleteR2Prefix(c.env.UPLOADS, `exports/${user.id}/`);
  await wipeLiveBuffer(c.env, user.id);
  const stripe = await stripeClient(c.env);
  const sub = await withTenant(db, tenant, (tx) => getSubscription(tx, tenant));
  // Wipe the database before touching Stripe or sending the email. If the wipe
  // fails, the account is intact and the user can try again; nothing has been
  // cancelled and no "account deleted" email has gone out for a live account.
  await withTenant(db, tenant, (tx) => wipeTenantData(tx, tenant, user.id, user.email));
  if (stripe && sub?.stripeCustomerId) {
    await stripe.customers.del(sub.stripeCustomerId).catch(() => undefined);
  }
  await sendProductEmail(c.env, {
    kind: "account_deleted",
    to: user.email,
    role: user.role,
  }).catch(() => undefined);
  return c.json({ ok: true });
});

app.patch("/api/places/labels", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const body = (await c.req.json().catch(() => null)) as {
    placeKey?: string;
    label?: string;
    hidden?: boolean;
    favourite?: boolean;
    color?: unknown;
    tags?: unknown;
  } | null;
  if (!body) return c.json({ error: "placeKey required" }, 400);
  const placeKey = body.placeKey?.trim();
  if (!placeKey) return c.json({ error: "placeKey required" }, 400);
  if (
    body.label === undefined &&
    body.hidden === undefined &&
    body.favourite === undefined &&
    body.color === undefined &&
    body.tags === undefined
  ) {
    return c.json({ error: "No fields to update" }, 400);
  }
  let color: PlaceColorToken | null | undefined;
  if (body.color !== undefined) {
    const parsed = parsePlaceColor(body.color);
    if (!parsed.ok) return c.json({ error: "Invalid color" }, 400);
    color = parsed.value;
  }
  let tags: string[] | undefined;
  if (body.tags !== undefined) {
    const parsed = sanitizePlaceTags(body.tags);
    if (!parsed.ok) return c.json({ error: "Invalid tags" }, 400);
    tags = parsed.value;
  }
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const row = await withTenant(db, tenant, (tx) =>
    upsertPlaceLabel(tx, tenant, {
      placeKey,
      label: typeof body.label === "string" ? body.label : undefined,
      hidden: typeof body.hidden === "boolean" ? body.hidden : undefined,
      favourite: typeof body.favourite === "boolean" ? body.favourite : undefined,
      color,
      tags,
    }),
  );
  return c.json(row);
});

app.post("/api/places/merge", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const body = (await c.req.json().catch(() => null)) as { keys?: unknown; into?: unknown; label?: unknown } | null;
  if (!body || !Array.isArray(body.keys) || typeof body.into !== "string") {
    return c.json({ error: "Choose at least two places" }, 400);
  }
  const keys = body.keys.filter((key): key is string => typeof key === "string");
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const result = await withTenant(db, tenant, (tx) =>
    mergePlaceKeys(tx, tenant, {
      keys,
      into: body.into as string,
      label: typeof body.label === "string" ? body.label : undefined,
    }),
  );
  if ("error" in result) return c.json({ error: result.error }, result.status);
  return c.json(result);
});

app.post("/api/places/split", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const body = (await c.req.json().catch(() => null)) as { key?: unknown } | null;
  if (!body || typeof body.key !== "string") return c.json({ error: "Choose a place to split" }, 400);
  const db = requestDb(c);
  const tenant = c.get("tenant");
  const result = await withTenant(db, tenant, (tx) => splitPlaceMerge(tx, tenant, body.key as string));
  if ("error" in result) return c.json({ error: result.error }, result.status);
  return c.json(result);
});

app.post("/api/billing/checkout", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const user = c.get("user")!;
  const ip = clientIp(c.req.raw.headers);
  const limited = await rejectIfLimited(c, `checkout:${user.id}:${ip}`, 10, 60 * 60_000);
  if (limited) return limited;
  const stripe = await stripeClient(c.env);
  if (!stripe) return c.json({ error: "Billing is not configured" }, 503);
  const body = (await c.req.json().catch(() => null)) as { interval?: "monthly" | "yearly" } | null;
  const interval = body?.interval === "yearly" ? "yearly" : "monthly";
  const priceId = priceIdForInterval(c.env, interval);
  if (!priceId) return c.json({ error: "Price is not configured" }, 503);
  const tenant = c.get("tenant");
  const db = requestDb(c);
  const existing = await withTenant(db, tenant, (tx) => getSubscription(tx, tenant));
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: existing?.stripeCustomerId || undefined,
    customer_email: existing?.stripeCustomerId ? undefined : user.email,
    line_items: [{ price: priceId, quantity: 1 }],
    custom_text: {
      submit: { message: `Renews automatically until cancelled. Cancel in Settings > Billing > Manage billing. UK/EU statutory cancellation rights apply; immediate access does not waive them. Terms: ${c.env.BETTER_AUTH_URL}/terms Privacy: ${c.env.BETTER_AUTH_URL}/privacy Cookies: ${c.env.BETTER_AUTH_URL}/cookies` },
    },
    success_url: `${c.env.BETTER_AUTH_URL}/settings?billing=success`,
    cancel_url: `${c.env.BETTER_AUTH_URL}/settings?billing=cancel`,
    client_reference_id: tenant,
    metadata: { tenant },
    subscription_data: { metadata: { tenant } },
    automatic_tax: { enabled: true },
  });
  return c.json({ url: session.url });
});

app.post("/api/billing/portal", async (c) => {
  const blocked = blockDemo(c.get("user"));
  if (blocked) return c.json(blocked, 403);
  const user = c.get("user")!;
  const ip = clientIp(c.req.raw.headers);
  const limited = await rejectIfLimited(c, `portal:${user.id}:${ip}`, 10, 60 * 60_000);
  if (limited) return limited;
  const stripe = await stripeClient(c.env);
  if (!stripe) return c.json({ error: "Billing is not configured" }, 503);
  const tenant = c.get("tenant");
  const db = requestDb(c);
  const existing = await withTenant(db, tenant, (tx) => getSubscription(tx, tenant));
  if (!existing?.stripeCustomerId) return c.json({ error: "No billing account" }, 404);
  const portal = await stripe.billingPortal.sessions.create({
    customer: existing.stripeCustomerId,
    return_url: `${c.env.BETTER_AUTH_URL}/settings`,
  });
  return c.json({ url: portal.url });
});

app.post("/api/billing/webhook", async (c) => {
  const stripe = await stripeClient(c.env);
  const secret = c.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret) return c.json({ error: "Billing is not configured" }, 503);
  const raw = await c.req.raw.text();
  const sig = c.req.header("stripe-signature");
  if (!sig) return c.json({ error: "Missing signature" }, 400);
  let event;
  try {
    event = await stripe.webhooks.constructEventAsync(raw, sig, secret);
  } catch {
    return c.json({ error: "Invalid signature" }, 400);
  }
  const db = requestDb(c);
  if (await hasStripeEvent(db, event.id)) {
    return c.json({ received: true, duplicate: true });
  }

  const obj = event.data.object as {
    customer?: string;
    id?: string;
    subscription?: string;
    metadata?: { tenant?: string };
    client_reference_id?: string;
  };
  let tenant = obj.metadata?.tenant || obj.client_reference_id;
  if (!tenant && event.type.startsWith("customer.subscription") && obj.id) {
    const sub = await stripe.subscriptions.retrieve(obj.id);
    tenant = sub.metadata?.tenant;
    if (tenant) {
      await withTenant(db, tenant, (tx) => syncSubscriptionFromStripe(tx, c.env, sub, tenant!));
      const fresh = await recordStripeEvent(db, event.id, event.type);
      if (!fresh) return c.json({ received: true, duplicate: true });
      await sendBillingNotice(c.env, db, tenant, event.type, sub.status, event.id);
      return c.json({ received: true });
    }
    const fresh = await recordStripeEvent(db, event.id, event.type);
    if (!fresh) return c.json({ received: true, duplicate: true });
    return c.json({ received: true });
  }
  if (event.type.startsWith("customer.subscription") && tenant && obj.id) {
    const sub = await stripe.subscriptions.retrieve(obj.id);
    await withTenant(db, tenant, (tx) => syncSubscriptionFromStripe(tx, c.env, sub, tenant!));
    const fresh = await recordStripeEvent(db, event.id, event.type);
    if (!fresh) return c.json({ received: true, duplicate: true });
    await sendBillingNotice(c.env, db, tenant, event.type, sub?.status, event.id);
    return c.json({ received: true });
  }
  if (event.type === "checkout.session.completed") {
    const session = event.data.object as { subscription?: string; client_reference_id?: string };
    tenant = tenant || session.client_reference_id;
    if (tenant && session.subscription) {
      const sub = await stripe.subscriptions.retrieve(String(session.subscription));
      await withTenant(db, tenant, (tx) => syncSubscriptionFromStripe(tx, c.env, sub, tenant!));
      const fresh = await recordStripeEvent(db, event.id, event.type);
      if (!fresh) return c.json({ received: true, duplicate: true });
      await sendBillingNotice(c.env, db, tenant, event.type, sub?.status, event.id);
      return c.json({ received: true });
    }
  }
  const fresh = await recordStripeEvent(db, event.id, event.type);
  if (!fresh) return c.json({ received: true, duplicate: true });
  return c.json({ received: true });
});

app.get("/api/health", async (c) => {
  const dbOk = await pingDatabase(c.env).catch(() => false);
  return c.json({ ok: true, worker: "ok", db: dbOk ? "ok" : "error", version: APP_VERSION });
});

async function sendBillingNotice(
  env: Env,
  db: ReturnType<typeof getDb>,
  tenant: string,
  eventType: string,
  status: string | undefined,
  eventId: string,
): Promise<void> {
  const kind = billingEmailKind(eventType, status);
  if (!kind) return;
  const recipient = await emailForTenant(db, tenant);
  if (!recipient) return;
  await sendProductEmail(env, {
    kind,
    to: recipient.email,
    role: recipient.role,
    idempotencyKey: eventId,
  });
}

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

import { rewritePageHead, seoResponse } from "./seo";
import { checkClientError, parseSentryDsn, reportError } from "./error-report";
import { turnstileGate, turnstileSiteKey } from "./turnstile";
import {
  dbPasskeyRemovalLookup,
  dbPasskeyTwoFactorLookup,
  dbTwoFactorLookup,
  passkeyRemovalGuard,
  twoFactorBlocksEmailSignIn,
  twoFactorBlocksPasskeySignIn,
} from "./two-factor-guard";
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

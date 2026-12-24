import type { Hono } from "hono";
import {
  isEntitled,
  isReadOnlyGrace,
  isStaffRole,
  quotaForEntitled,
  withTenant,
} from "@locations/db";
import {
  RETENTION_YEAR_OPTIONS,
  applyRetention,
  createExportJob,
  getAccountExportPayload,
  getActiveExportJob,
  getDb,
  getExportJob,
  getSubscription,
  getUserSettings,
  updateExportJob,
  upsertUserSettings,
  wipeTenantData,
} from "../services";
import { blockDemo } from "../guards";
import { clientIp } from "../rate-limit";
import { sharedRateLimit } from "../limits/shared";
import { parseCustomTileHosts, sanitizeBookmarks, validateTileTemplate } from "../map-tiles";
import { publicExportJob } from "../export-pack";
import { runExportPackJob } from "../export-pack-job";
import { deleteR2Prefix } from "../r2-prefix";
import { wipeLiveBuffer } from "../live/service";
import { stripeClient } from "../billing";
import { sendProductEmail } from "../email";
import { timed, rejectIfLimited, requestDb, type AppEnv } from "./context";

export function registerAccountRoutes(app: Hono<AppEnv>) {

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

}

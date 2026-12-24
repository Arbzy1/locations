import type { Hono } from "hono";
import { createAuth } from "../auth";
import { blockDemo } from "../guards";
import { rejectIfLimited, requestDb, type AppEnv } from "./context";
import { withTenant, isStaffRole, subscriptionAllowsImport } from "@locations/db";
import { getSubscription } from "../services";
import {
  createLiveToken,
  liveIngestEnabled,
  livePointsPage,
  liveStatus,
  liveSyncState,
  markLiveCommitted,
  revokeLiveToken,
} from "../live/service";
import { LIVE_COMMITS_PER_HOUR, LIVE_COMMIT_MAX_BYTES, checkLiveCommit, commitLiveDay } from "../live/commit";

export function registerLiveRoutes(app: Hono<AppEnv>) {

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

}

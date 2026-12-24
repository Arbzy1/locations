import type { Hono } from "hono";
import { createAuth, decodeVerifyTokenPayload } from "../auth";
import { authLimits, sharedRateLimit } from "../limits/shared";
import { clientIp, networkOf, rateLimit } from "../rate-limit";
import { turnstileGate } from "../turnstile";
import {
  dbPasskeyRemovalLookup,
  dbPasskeyTwoFactorLookup,
  dbTwoFactorLookup,
  passkeyRemovalGuard,
  twoFactorBlocksEmailSignIn,
  twoFactorBlocksPasskeySignIn,
} from "../two-factor-guard";
import { resolveOpsFlags } from "../ops-flags";
import { isDemoBlockedAuthPath } from "../guards";
import { sendProductEmail } from "../email";
import type { AppEnv } from "./context";

/** Auth routes registered before the session middleware. */
export function registerAuthRoutes(app: Hono<AppEnv>) {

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

}

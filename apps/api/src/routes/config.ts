import type { Hono } from "hono";
import { googleAuthEnabled } from "../env";
import { APP_VERSION } from "../version";
import { resolveOpsFlags } from "../ops-flags";
import {
  cspSourcesForHosts,
  extraCspHostsFromEnv,
  mapStyleUrls,
  parseCustomTileHosts,
} from "../map-tiles";
import { turnstileSiteKey } from "../turnstile";
import { parseSentryDsn } from "../error-report";
import { pingDatabase } from "../services";
import type { AppEnv } from "./context";

export function registerConfigRoutes(app: Hono<AppEnv>) {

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

app.get("/api/health", async (c) => {
  const dbOk = await pingDatabase(c.env).catch(() => false);
  return c.json({ ok: true, worker: "ok", db: dbOk ? "ok" : "error", version: APP_VERSION });
});

}

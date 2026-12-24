import type { Hono } from "hono";
import { withTenant } from "@locations/db";
import { getAnalytics } from "../services";
import { requestDb, type AppEnv } from "./context";

export function registerAnalyticsRoutes(app: Hono<AppEnv>) {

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

}

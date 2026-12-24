import type { Hono } from "hono";
import { stream } from "hono/streaming";
import { withTenant } from "@locations/db";
import {
  buildDay,
  closeDb,
  deleteTenantDateRange,
  enrichHeatmapSettlements,
  getAreaDays,
  getAreaPoints,
  getDays,
  getDb,
  getExportRows,
  getHeatmap,
  getHotspotDays,
  getOnThisDay,
  getOverview,
  getRangeInsights,
  getRouteProgress,
  getTripDaySummaries,
  getTripRange,
  loadDayRows,
  rewarmRoutes,
} from "../services";
import { blockDemo } from "../guards";
import { readBatchBody } from "../import-session";
import { clientIp } from "../rate-limit";
import { checkAreaDayCells } from "../area-days";
import { checkHiddenDate } from "../timeline-edit-checks";
import {
  EXPORT_FORMATS,
  blurHome,
  guessHomePlace,
  toGeoJson,
  toGpx,
  toVisitsCsv,
  type ExportFormat,
} from "../exports";
import {
  ISO_DATE,
  isErrorResult,
  parseSourceIds,
  rejectIfLimited,
  requestDb,
  timed,
  type AppEnv,
} from "./context";

export function registerDayRoutes(app: Hono<AppEnv>) {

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

}

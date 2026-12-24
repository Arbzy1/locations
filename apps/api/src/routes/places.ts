import type { Hono } from "hono";
import type { PlaceColorToken } from "@locations/db";
import { withTenant } from "@locations/db";
import {
  deleteFilterPreset,
  deletePlaceData,
  listFilterPresets,
  saveFilterPreset,
  getCluster,
  getCorridorDetail,
  getRouteLines,
  listClusterVisits,
  listClusters,
  listPlaceLabels,
  listSources,
  mergePlaceKeys,
  patchSource,
  removeSource,
  resolveCoords,
  searchTenant,
  splitPlaceMerge,
  upsertPlaceLabel,
} from "../services";
import { blockDemo } from "../guards";
import { clientIp } from "../rate-limit";
import { parsePlaceColor, sanitizePlaceTags } from "../place-labels";
import { isErrorResult, parseSourceIds, rejectIfLimited, requestDb, type AppEnv } from "./context";

export function registerPlaceRoutes(app: Hono<AppEnv>) {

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

}

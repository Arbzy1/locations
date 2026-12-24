import type { Hono } from "hono";
import { withTenant } from "@locations/db";
import {
  deleteChapter,
  deleteNamedTrip,
  getTripDaySummaries,
  listChapters,
  listNamedTrips,
  upsertChapter,
  upsertNamedTrip,
} from "../services";
import { blockDemo } from "../guards";
import { isErrorResult, requestDb, type AppEnv } from "./context";

export function registerTripRoutes(app: Hono<AppEnv>) {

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

}

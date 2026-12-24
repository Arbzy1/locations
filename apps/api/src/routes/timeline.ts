import type { Context, Hono } from "hono";
import { withTenant } from "@locations/db";
import {
  addManualVisit,
  editVisit,
  hideItem,
  listHidden,
  listMileage,
  markBusinessJourneys,
  mergeVisits,
  restoreItem,
  saveTimelineOverride,
  splitVisit,
} from "../services";
import {
  checkHiddenDate,
  checkItemRef,
  checkManualVisit,
  checkMerge,
  checkVisitEdit,
  checkSplit,
} from "../timeline-edit-checks";
import { checkBusinessMark, checkTaxYear } from "../mileage-checks";
import { blockDemo } from "../guards";
import { requestDb, type AppEnv } from "./context";

export function registerTimelineRoutes(app: Hono<AppEnv>) {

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

}

/**
 * The Durable Object that holds one user's phone-sync buffer. A plain class with a
 * fetch() handler (no RPC base class), so the API's tests can load it in Node; all
 * logic is in LiveStore. Requests come only from this Worker, never from the internet.
 */
import { LiveStore, type SqlValue } from "./store";

type SqlCursor = { toArray(): Record<string, SqlValue>[] };
type SqlStorageLike = { exec(query: string, ...bindings: SqlValue[]): SqlCursor };
type StateLike = { storage: { sql: SqlStorageLike } };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export class LiveBuffer {
  private readonly store: LiveStore;

  constructor(state: StateLike) {
    const sql = state.storage.sql;
    this.store = new LiveStore((query, ...params) => sql.exec(query, ...params).toArray());
  }

  async fetch(request: Request): Promise<Response> {
    return handleLiveBuffer(this.store, request);
  }
}

/** The buffer's internal routes (also used by tests with a node:sqlite store). */
export async function handleLiveBuffer(store: LiveStore, request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  const nowSec = Math.floor(Date.now() / 1000);
  if (request.method === "POST" && pathname === "/ingest") {
    const result = await store.ingest({
      secret: request.headers.get("x-live-secret") ?? "",
      device: request.headers.get("x-live-device"),
      body: await request.text(),
      nowSec,
    });
    return result.ok ? json(result) : json({ ok: false }, result.status);
  }
  if (request.method === "PUT" && pathname === "/token") {
    const body = (await request.json().catch(() => null)) as { hash?: unknown } | null;
    if (typeof body?.hash !== "string" || !/^[0-9a-f]{64}$/.test(body.hash)) return json({ error: "bad hash" }, 400);
    store.setToken(body.hash, nowSec);
    return json({ ok: true });
  }
  if (request.method === "DELETE" && pathname === "/token") {
    store.revokeToken();
    return json({ ok: true });
  }
  if (request.method === "POST" && pathname === "/wipe") {
    store.wipe();
    return json({ ok: true });
  }
  if (request.method === "GET" && pathname === "/status") return json(store.status(nowSec));
  if (request.method === "GET" && pathname === "/sync-state") return json(store.syncState());
  if (request.method === "GET" && pathname === "/points") {
    const q = new URL(request.url).searchParams;
    const from = Number(q.get("from"));
    const to = Number(q.get("to"));
    const after = Number(q.get("after") ?? 0);
    if (![from, to, after].every(Number.isSafeInteger) || after < 0) return json({ error: "bad range" }, 400);
    return json(store.pointsPage(from, to, after));
  }
  if (request.method === "POST" && pathname === "/committed") {
    const body = (await request.json().catch(() => null)) as { days?: unknown; through?: unknown } | null;
    const days = body?.days;
    if (
      !Array.isArray(days) ||
      days.length > 400 ||
      !days.every((d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)) ||
      !Number.isSafeInteger(body?.through)
    ) {
      return json({ error: "bad days" }, 400);
    }
    store.markCommitted(days as string[], body!.through as number, nowSec);
    return json({ ok: true });
  }
  return json({ error: "Not found" }, 404);
}

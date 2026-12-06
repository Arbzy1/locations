/**
 * POST /api/live/ingest: where OwnTracks and Overland send points. It never opens a
 * session or touches Postgres: the token names the user's Durable Object, which
 * checks the secret, parses and stores the upload. The Worker only checks the
 * header's shape and the body's size, so it stays well inside 10 ms of CPU.
 */
import type { Env } from "../env";
import { liveIngestEnabled } from "./service";
import { MAX_BODY_BYTES } from "./store";
import { parseToken, tokenFromAuthorization } from "./token";

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** The body as text, or null when it is larger than `max` bytes (with or without Content-Length). */
export async function readCappedText(request: Request, max: number): Promise<string | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export async function handleLiveIngest(request: Request, env: Env): Promise<Response> {
  if (!liveIngestEnabled(env)) return reply({ error: "Not found" }, 404);
  const auth = tokenFromAuthorization(request.headers.get("authorization"));
  const token = parseToken(auth?.token);
  if (!auth || !token) return reply({ error: "Unauthorized" }, 401);
  let id: DurableObjectId;
  try {
    id = env.LIVE!.idFromString(token.objectId);
  } catch {
    return reply({ error: "Unauthorized" }, 401);
  }
  const body = await readCappedText(request, MAX_BODY_BYTES);
  if (body === null) return reply({ error: "Upload too large; use a smaller batch size" }, 413);
  const headers: Record<string, string> = { "x-live-secret": token.secret };
  if (auth.device) headers["x-live-device"] = auth.device;
  const res = await env.LIVE!.get(id).fetch("https://live.internal/ingest", { method: "POST", headers, body });
  if (res.status === 401) return reply({ error: "Unauthorized" }, 401);
  if (!res.ok) return reply({ error: "Try again later" }, 503);
  const result = (await res.json()) as { format?: string };
  // Each app has its own idea of success: Overland needs "result":"ok", OwnTracks an array.
  return result.format === "overland" ? reply({ result: "ok" }) : reply([]);
}

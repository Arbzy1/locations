/**
 * Serves scripts/live-sim/out/ on http://localhost:8789 so a signed-in browser tab on
 * staging can fetch the dumped uploads and replay them with its own token. The token
 * never leaves that tab. Development only.
 *
 *   node scripts/live-sim/serve.mjs
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), "out");
const PORT = Number(process.env.PORT ?? 8789);

createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Private-Network", "true");
  if (req.method === "OPTIONS") return res.writeHead(204).end();
  const file = resolve(OUT, decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname).replace(/^\/+/, ""));
  if (!file.startsWith(OUT + sep)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": file.endsWith(".html") ? "text/html" : "application/json" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(PORT, "127.0.0.1", () => console.log(`live-sim files on http://localhost:${PORT}`));

/**
 * Replays dumped uploads (simulate.mts --dump ...) against a real ingest endpoint, in
 * order, the way the phone would send them, and prints what came back.
 *
 *   LIVE_SIM_TOKEN=<token from Settings> node scripts/live-sim/replay.mjs \
 *     https://locations-staging.aden.website uploads-overland-standard.json [...]
 *
 * The token is read from the environment and never printed. Use a staging token and
 * revoke it afterwards.
 */
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), "out");
const [base, ...files] = process.argv.slice(2);
const token = (process.env.LIVE_SIM_TOKEN ?? "").trim();
if (!base || !files.length) throw new Error("usage: replay.mjs <base-url> <uploads file>...");
if (!/^lt1\.[0-9a-f]{64}\.[A-Za-z0-9_-]{43}$/.test(token)) throw new Error("LIVE_SIM_TOKEN is missing or not a phone-sync token");

for (const name of files) {
  const dump = JSON.parse(await readFile(resolve(OUT, name), "utf8"));
  const statuses = {};
  const ms = [];
  let bad = 0;
  let bytes = 0;
  const started = Date.now();
  for (const u of dump.uploads) {
    const auth = u.auth === "bearer" ? `Bearer ${token}` : `Basic ${Buffer.from(`sim-phone:${token}`).toString("base64")}`;
    const t0 = performance.now();
    const res = await fetch(`${base}/api/live/ingest`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: auth, "user-agent": u.auth === "bearer" ? "Overland/live-sim" : "OwnTracks/live-sim" },
      body: u.body,
    });
    const text = await res.text();
    ms.push(performance.now() - t0);
    statuses[res.status] = (statuses[res.status] ?? 0) + 1;
    if (res.status === 200 && text.replace(/\s/g, "") !== (u.auth === "bearer" ? '{"result":"ok"}' : "[]")) bad++;
    bytes += u.body.length;
  }
  ms.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      file: name,
      uploads: dump.uploads.length,
      sentPoints: dump.sentPoints,
      expectStored: dump.expectPoints,
      statuses,
      wrongReplies: bad,
      mb: +(bytes / 1048576).toFixed(2),
      seconds: Math.round((Date.now() - started) / 1000),
      latencyMs: { median: Math.round(ms[ms.length >> 1]), p95: Math.round(ms[Math.floor(ms.length * 0.95)]), max: Math.round(ms.at(-1)) },
    }),
  );
}

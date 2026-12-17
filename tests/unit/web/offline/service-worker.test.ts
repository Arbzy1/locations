import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { COLOUR_MOODS } from "@locations/web/lib/theme/moods";

const source = readFileSync("apps/web/public/sw.js", "utf8").replace("__BUILD__", "index-new.js");
const origin = "https://app.example.test";
type Handler = (event: Record<string, unknown>) => void;

/** Runs the real sw.js against an in-memory cache. */
function worker(network: (url: string) => Response | Promise<Response>, oldCaches: string[] = []) {
  const stores = new Map<string, Map<string, Response>>(oldCaches.map((name) => [name, new Map()]));
  const handlers = new Map<string, Handler>();
  const urlOf = (r: string | { url: string }) => new URL(typeof r === "string" ? r : r.url, origin).href;
  const fetchMock = vi.fn(async (r: string | { url: string }) => network(urlOf(r)));
  const open = async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name)!;
    return {
      addAll: async (paths: string[]) => {
        for (const p of paths) store.set(urlOf(p), await fetchMock(p));
      },
      match: async (r: { url: string }) => store.get(urlOf(r))?.clone(),
      put: async (r: { url: string }, res: Response) => void store.set(urlOf(r), res),
      keys: async () => [...store.keys()].map((url) => ({ url })),
      delete: async (r: { url: string }) => store.delete(urlOf(r)),
    };
  };
  const skipWaiting = vi.fn(async () => undefined);
  runInNewContext(source, {
    URL,
    Promise,
    fetch: fetchMock,
    caches: {
      open,
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
      match: async (p: string) => [...stores.values()].map((s) => s.get(urlOf(p))).find(Boolean)?.clone(),
    },
    self: {
      location: { origin },
      clients: { claim: async () => undefined },
      skipWaiting,
      addEventListener: (type: string, handler: Handler) => handlers.set(type, handler),
    },
  });
  const fire = async (type: string, props: Record<string, unknown> = {}) => {
    const waits: Promise<unknown>[] = [];
    let response: Promise<Response> | undefined;
    handlers.get(type)!({
      ...props,
      waitUntil: (p: Promise<unknown>) => waits.push(p),
      respondWith: (p: Promise<Response>) => (response = p),
    });
    const res = await response;
    await Promise.all(waits);
    return res;
  };
  return {
    fire,
    skipWaiting,
    fetchMock,
    cacheNames: () => [...stores.keys()],
    cached: () => [...(stores.get("locations-index-new.js")?.keys() ?? [])].map((u) => u.replace(origin, "")),
    get: (path: string, mode = "cors", method = "GET") =>
      fire("fetch", { request: { url: urlOf(path), mode, method } }),
  };
}

const file = () => new Response("code", { headers: { "content-type": "text/javascript" } });
const page = (text = "page") => new Response(text, { headers: { "content-type": "text/html; charset=utf-8" } });

describe("service worker", () => {
  it("never keeps a page or anything from the API", async () => {
    const sw = worker((url) => (url.includes("/assets/") ? file() : page()));
    await sw.fire("install");
    for (const path of ["/", "/day?date=2024-01-01", "/insights"]) await sw.get(path, "navigate");
    for (const path of ["/api/days", "/api/export.json"]) {
      expect(await sw.get(path), `${path} is left to the browser`).toBeUndefined();
    }
    expect(await sw.get("/assets/a.js", "cors", "POST")).toBeUndefined();
    await sw.get("/assets/a.js");
    expect(sw.cached()).toEqual(["/offline", "/theme-boot.js", "/assets/a.js"]);
  });

  it("keeps versioned boundary files and rail tiles in the long-lived cache", async () => {
    const sw = worker(() => new Response("{}", { headers: { "content-type": "application/json" } }));
    await sw.get("/geo/countries.json?v=1");
    await sw.get("/assets/rail/v1/index.json");
    await sw.get("/geo/countries.json?v=1");
    expect(sw.fetchMock).toHaveBeenCalledTimes(2);
    expect(sw.cacheNames()).toEqual(["locations-static-v1"]);
    const headers = readFileSync("apps/web/public/_headers", "utf8").replaceAll("\r\n", "\n");
    expect(headers).toContain("/geo/*\n  Cache-Control: public, max-age=31536000, immutable");
    expect(headers).toContain("/assets/rail/*\n  Cache-Control: public, max-age=31536000, immutable");
    expect(headers).not.toContain("/api/");
  });

  it("shows the offline page only when there is no connection", async () => {
    let online = true;
    const sw = worker((url) => {
      if (!online) throw new TypeError("Failed to fetch");
      return page(url.endsWith("/offline") ? "offline page" : "live page");
    });
    await sw.fire("install");
    expect(await (await sw.get("/insights", "navigate"))!.text()).toBe("live page");
    online = false;
    expect(await (await sw.get("/insights", "navigate"))!.text()).toBe("offline page");
  });

  it("does not keep the home page in place of a script that is gone", async () => {
    let deployed = false;
    const sw = worker(() => (deployed ? file() : page()));
    await sw.get("/assets/gone.js");
    expect(sw.cached()).toEqual([]);
    deployed = true;
    expect(await (await sw.get("/assets/gone.js"))!.text()).toBe("code");
  });

  it("keeps at most 150 files, dropping the oldest but not the offline page", async () => {
    const sw = worker(file);
    await sw.fire("install");
    for (let i = 0; i < 153; i++) await sw.get(`/assets/${i}.js`);
    expect(sw.cached()).toHaveLength(152);
    expect(sw.cached()).toContain("/offline");
    expect(sw.cached()).not.toContain("/assets/2.js");
    expect(sw.cached()).toContain("/assets/3.js");
  });

  it("waits to be told before taking over, then deletes older caches", async () => {
    const sw = worker(file, ["locations-static-v1", "locations-index-old.js"]);
    await sw.fire("install");
    expect(sw.skipWaiting).not.toHaveBeenCalled();
    await sw.fire("message", { data: "activate" });
    expect(sw.skipWaiting).toHaveBeenCalledOnce();
    await sw.fire("activate");
    expect(sw.cacheNames().sort()).toEqual(["locations-index-new.js", "locations-static-v1"]);
  });
});

describe("offline page", () => {
  it("uses the default mood's colours", () => {
    const html = readFileSync("apps/web/public/offline.html", "utf8");
    const line = (needle: string) => html.split("\n").find((l) => l.includes(needle))!;
    for (const [mode, needle] of [["dark", ":root {"], ["light", "data-theme='light'"]] as const) {
      const { bg, text, textMuted, accent, onAccent } = COLOUR_MOODS[0][mode];
      for (const colour of [bg, text, textMuted, accent, onAccent]) expect(line(needle)).toContain(colour);
    }
  });
});

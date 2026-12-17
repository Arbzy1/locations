import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchStaticJson } from "@locations/web/lib/import/static-json";

const page = () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } });
const json = () => new Response('{"z":9}', { headers: { "content-type": "application/json" } });

afterEach(() => vi.unstubAllGlobals());

describe("fetchStaticJson", () => {
  it("reads a file with one request", async () => {
    const fetcher = vi.fn(async () => json());
    vi.stubGlobal("fetch", fetcher);
    expect(await fetchStaticJson("/a.json")).toEqual({ z: 9 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("asks the server again when the kept copy is the app's page", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(page()).mockResolvedValueOnce(json());
    vi.stubGlobal("fetch", fetcher);
    expect(await fetchStaticJson("/a.json")).toEqual({ z: 9 });
    expect(fetcher).toHaveBeenLastCalledWith("/a.json", { cache: "reload" });
  });

  it("returns null when the file is missing or the network fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => page()));
    expect(await fetchStaticJson("/a.json")).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    expect(await fetchStaticJson("/a.json")).toBeNull();
  });
});

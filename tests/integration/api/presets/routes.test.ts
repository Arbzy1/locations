import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestApp, sessionUser } from "@tests/helpers/api-app";
import { testEnv } from "@tests/helpers/env";

const getSession = vi.fn();

vi.mock("@locations/api/auth", () => ({
  createAuth: () => ({
    handler: async () => new Response("auth"),
    api: { getSession: (...args: unknown[]) => getSession(...args) },
  }),
}));

vi.mock("@locations/api/services", async () => {
  const { createServicesMock: factory } = await import("@tests/helpers/api-app");
  return factory();
});

import { app } from "@locations/api/index";
import {
  deleteFilterPreset,
  listFilterPresets,
  saveFilterPreset,
} from "@locations/api/services";

const env = testEnv();

async function request(path: string, init?: RequestInit) {
  return requestApp(app, path, init, env);
}

const json = (body: unknown, method = "POST"): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const preset = {
  id: "preset-1",
  name: "Work trips",
  path: "/hotspots?tags=work",
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

describe("filter presets routes", () => {
  beforeEach(() => {
    getSession.mockReset();
    vi.mocked(listFilterPresets).mockReset();
    vi.mocked(saveFilterPreset).mockReset();
    vi.mocked(deleteFilterPreset).mockReset();
    vi.mocked(listFilterPresets).mockResolvedValue([]);
    vi.mocked(saveFilterPreset).mockResolvedValue({ error: "Invalid saved view" });
    vi.mocked(deleteFilterPreset).mockResolvedValue(false);
  });

  it("rejects unauthenticated requests to list, save and delete", async () => {
    getSession.mockResolvedValue(null);
    expect((await request("/api/filter-presets")).status).toBe(401);
    expect((await request("/api/filter-presets", json({ name: "x", path: "/hotspots" }))).status).toBe(401);
    expect((await request("/api/filter-presets/preset-1", { method: "DELETE" })).status).toBe(401);
    expect(listFilterPresets).not.toHaveBeenCalled();
    expect(saveFilterPreset).not.toHaveBeenCalled();
    expect(deleteFilterPreset).not.toHaveBeenCalled();
  });

  it("lists the owner's presets scoped to the session tenant", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a" }));
    vi.mocked(listFilterPresets).mockResolvedValueOnce([preset] as never);
    const res = await request("/api/filter-presets");
    expect(res.status).toBe(200);
    expect(listFilterPresets).toHaveBeenCalledWith(expect.anything(), "user-a");
    const body = (await res.json()) as Array<{ id: string; name: string }>;
    expect(body).toMatchObject([{ id: "preset-1", name: "Work trips" }]);
  });

  it("saves a preset for the owner", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a" }));
    vi.mocked(saveFilterPreset).mockResolvedValueOnce({ preset } as never);
    const res = await request("/api/filter-presets", json({ name: "Work trips", path: "/hotspots?tags=work" }));
    expect(res.status).toBe(200);
    expect(saveFilterPreset).toHaveBeenCalledWith(expect.anything(), "user-a", {
      name: "Work trips",
      path: "/hotspots?tags=work",
    });
    expect(await res.json()).toMatchObject({ preset: { id: "preset-1", name: "Work trips" } });
  });

  it("returns 400 for invalid saved views", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a" }));
    vi.mocked(saveFilterPreset).mockResolvedValueOnce({ error: "name and path are required" });
    const res = await request("/api/filter-presets", json({ name: "Work trips" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "name and path are required" });

    const badJson = await request("/api/filter-presets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{",
    });
    expect(badJson.status).toBe(400);
    expect(saveFilterPreset).toHaveBeenLastCalledWith(expect.anything(), "user-a", null);
  });

  it("blocks demo writes but lets the demo list its empty view", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "demo-1", role: "demo" }));
    expect((await request("/api/filter-presets")).status).toBe(200);
    const save = await request("/api/filter-presets", json({ name: "Mine", path: "/hotspots" }));
    expect(save.status).toBe(403);
    const del = await request("/api/filter-presets/preset-1", { method: "DELETE" });
    expect(del.status).toBe(403);
    expect(saveFilterPreset).not.toHaveBeenCalled();
    expect(deleteFilterPreset).not.toHaveBeenCalled();
  });

  it("deletes the owner's preset and returns 404 for a missing or other tenant id", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a" }));
    vi.mocked(deleteFilterPreset).mockResolvedValueOnce(true);
    const ok = await request("/api/filter-presets/preset-1", { method: "DELETE" });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });
    expect(deleteFilterPreset).toHaveBeenCalledWith(expect.anything(), "user-a", "preset-1");

    vi.mocked(deleteFilterPreset).mockResolvedValueOnce(false);
    const missing = await request("/api/filter-presets/other-tenant-id", { method: "DELETE" });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "Not found" });
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestApp, sessionUser } from "@tests/helpers/api-app";
import { testEnv } from "@tests/helpers/env";
import { fakeLiveNamespace } from "@tests/helpers/live";
import { hashSecret, parseToken } from "@locations/api/live/token";

const getSession = vi.fn();

vi.mock("@locations/api/auth", () => ({
  createAuth: () => ({
    handler: async () => new Response("auth"),
    api: {
      getSession: (...args: unknown[]) => getSession(...args),
    },
  }),
}));

vi.mock("@locations/api/services", async () => {
  const { createServicesMock: factory } = await import("@tests/helpers/api-app");
  return factory();
});

import { app } from "@locations/api/index";
import { getSubscription } from "@locations/api/services";

function setup(flag = "true") {
  const live = fakeLiveNamespace();
  const env = testEnv({ LIVE: live.ns as never, LIVE_INGEST_ENABLED: flag });
  const call = (path: string, method = "GET") => requestApp(app, path, { method }, env);
  return { live, env, call };
}

describe("phone sync token routes", () => {
  beforeEach(() => {
    getSession.mockReset();
    vi.mocked(getSubscription).mockReset();
    vi.mocked(getSubscription).mockResolvedValue(null as never);
  });

  it("rejects unauthenticated access", async () => {
    getSession.mockResolvedValue(null);
    const { call } = setup();
    expect((await call("/api/live/token", "POST")).status).toBe(401);
    expect((await call("/api/live/status")).status).toBe(401);
  });

  it("creates a token whose secret only the buffer can check", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a", emailVerified: true }));
    const { call, live } = setup();
    const res = await call("/api/live/token", "POST");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const { token } = (await res.json()) as { token: string };
    const parsed = parseToken(token)!;
    expect(parsed).not.toBeNull();
    const store = live.storeFor("live:v1:user-a")!;
    expect(store.status(Math.floor(Date.now() / 1000)).token).not.toBeNull();
    const ok = await store.ingest({ secret: parsed.secret, device: null, body: "", nowSec: Math.floor(Date.now() / 1000) });
    expect(ok.ok).toBe(true);
    expect(JSON.stringify(store.status(0))).not.toContain(await hashSecret(parsed.secret));
  });

  it("needs a verified email", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a", emailVerified: false }));
    expect((await setup().call("/api/live/token", "POST")).status).toBe(403);
  });

  it("needs a subscription when billing is on", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a", emailVerified: true }));
    const live = fakeLiveNamespace();
    const env = testEnv({ LIVE: live.ns as never, LIVE_INGEST_ENABLED: "true", STRIPE_SECRET_KEY: "sk_test_x" });
    expect((await requestApp(app, "/api/live/token", { method: "POST" }, env)).status).toBe(402);
  });

  it("blocks the demo", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "demo-1", role: "demo", emailVerified: true }));
    const { call, live } = setup();
    expect((await call("/api/live/token", "POST")).status).toBe(403);
    expect((await call("/api/live/token", "DELETE")).status).toBe(403);
    const status = await call("/api/live/status");
    expect(await status.json()).toEqual({ enabled: true, status: null });
    expect(live.stores.size).toBe(0);
  });

  it("is off when the flag is off", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a", emailVerified: true }));
    const { call } = setup("false");
    expect((await call("/api/live/token", "POST")).status).toBe(404);
    expect(await (await call("/api/live/status")).json()).toEqual({ enabled: false, status: null });
  });

  it("reports status, then revokes and wipes", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a", emailVerified: true }));
    const { call, live } = setup();
    await call("/api/live/token", "POST");
    const status = (await (await call("/api/live/status")).json()) as { enabled: boolean; status: { token: unknown } };
    expect(status.enabled).toBe(true);
    expect(status.status.token).not.toBeNull();
    expect((await call("/api/live/token", "DELETE")).status).toBe(200);
    expect(live.storeFor("live:v1:user-a")!.status(0).token).toBeNull();
    expect((await call("/api/live/token?wipe=1", "DELETE")).status).toBe(200);
  });

  it("keeps each user's buffer separate", async () => {
    const { call, live } = setup();
    getSession.mockResolvedValue(sessionUser({ id: "user-a", emailVerified: true }));
    await call("/api/live/token", "POST");
    getSession.mockResolvedValue(sessionUser({ id: "user-b", emailVerified: true }));
    const status = (await (await call("/api/live/status")).json()) as { status: { token: unknown } };
    expect(status.status.token).toBeNull();
    expect(live.storeFor("live:v1:user-a")!.status(0).token).not.toBeNull();
  });
});

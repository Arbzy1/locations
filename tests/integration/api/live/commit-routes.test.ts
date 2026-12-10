import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestApp, sessionUser } from "@tests/helpers/api-app";
import { testEnv } from "@tests/helpers/env";
import { fakeLiveNamespace } from "@tests/helpers/live";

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

vi.mock("@locations/api/live/commit", async () => {
  const actual = await vi.importActual<typeof import("@locations/api/live/commit")>("@locations/api/live/commit");
  return { ...actual, commitLiveDay: vi.fn() };
});

import { app } from "@locations/api/index";
import { getSubscription } from "@locations/api/services";
import { commitLiveDay } from "@locations/api/live/commit";
import { resetRateLimits } from "@locations/api/rate-limit";

const DAY = "2026-12-01";
const stay = {
  start: "2026-12-01T08:00:00.000+00:00",
  end: "2026-12-01T09:00:00.000+00:00",
  date: DAY,
  lat: 10,
  lon: 20,
  cluster: "c",
  semanticType: "Unknown",
  placeId: null,
  durationMinutes: 60,
};

function setup(extra: Record<string, string> = {}) {
  const live = fakeLiveNamespace();
  const env = testEnv({ LIVE: live.ns as never, LIVE_INGEST_ENABLED: "true", ...extra });
  const call = (path: string, init: RequestInit = {}) => requestApp(app, path, init, env);
  const commit = (body: unknown) =>
    call("/api/live/commit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  return { live, call, commit, store: () => live.storeFor("live:v1:user-a")! };
}

describe("phone sync commit routes", () => {
  beforeEach(() => {
    resetRateLimits();
    getSession.mockReset().mockResolvedValue(sessionUser({ id: "user-a", emailVerified: true }));
    vi.mocked(getSubscription).mockReset().mockResolvedValue(null as never);
    vi.mocked(commitLiveDay).mockReset().mockResolvedValue({ status: "written", visits: 1, activities: 0 });
  });

  it("rejects unauthenticated access", async () => {
    getSession.mockResolvedValue(null);
    const { call, commit } = setup();
    expect((await call("/api/live/sync-state")).status).toBe(401);
    expect((await call("/api/live/points?from=0&to=1")).status).toBe(401);
    expect((await commit({ day: DAY, through: 1, visits: [stay] })).status).toBe(401);
  });

  it("writes a day, then records it in the buffer with the newest upload it saw", async () => {
    const { commit, call, store } = setup();
    const res = await commit({ day: DAY, through: 7, visits: [stay], activities: [] });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "written", day: DAY, skippedRows: 0 });
    expect(vi.mocked(commitLiveDay).mock.calls[0][2]).toMatchObject({ day: DAY, through: 7, visits: [stay] });
    expect(store().syncState().committed).toEqual([{ day: DAY, through: 7 }]);
    const state = (await (await call("/api/live/sync-state")).json()) as { enabled: boolean; state: unknown };
    expect(state).toEqual({ enabled: true, state: { batches: [], committed: [{ day: DAY, through: 7 }] } });
  });

  it("records a day left as imported, so it is not tried again until new points arrive", async () => {
    vi.mocked(commitLiveDay).mockResolvedValue({ status: "skipped" });
    const { commit, store } = setup();
    expect(await (await commit({ day: DAY, through: 3, visits: [stay] })).json()).toMatchObject({ status: "skipped" });
    expect(store().syncState().committed).toEqual([{ day: DAY, through: 3 }]);
  });

  it("answers 409 while an import runs, and leaves the day to write later", async () => {
    vi.mocked(commitLiveDay).mockResolvedValue({ status: "busy" });
    const { commit, live } = setup();
    expect((await commit({ day: DAY, through: 3, visits: [stay] })).status).toBe(409);
    expect(live.storeFor("live:v1:user-a")?.syncState().committed ?? []).toEqual([]);
  });

  it("refuses bad bodies before touching the database", async () => {
    const { commit } = setup();
    expect((await commit("not json")).status).toBe(400);
    expect((await commit({ day: "1 Dec", through: 1, visits: [] })).status).toBe(400);
    expect((await commit({ day: DAY, through: -1, visits: [] })).status).toBe(400);
    expect((await commit({ day: "2026-12-02", through: 1, visits: [stay] })).status).toBe(400);
    expect((await commit({ day: DAY, through: 1, visits: "x".repeat(600_000) })).status).toBe(413);
    expect(commitLiveDay).not.toHaveBeenCalled();
  });

  it("leaves out a malformed row and says so", async () => {
    const { commit } = setup();
    const res = await commit({ day: DAY, through: 1, visits: [stay, { ...stay, lat: 500 }] });
    expect(await res.json()).toMatchObject({ skippedRows: 1 });
    expect(vi.mocked(commitLiveDay).mock.calls[0][2].visits).toHaveLength(1);
  });

  it("needs a subscription when billing is on", async () => {
    const { commit } = setup({ STRIPE_SECRET_KEY: "sk_test_x" });
    expect((await commit({ day: DAY, through: 1, visits: [stay] })).status).toBe(402);
    expect(commitLiveDay).not.toHaveBeenCalled();
  });

  it("is off while phone sync is off", async () => {
    const { commit, call } = setup({ LIVE_INGEST_ENABLED: "false" });
    expect((await commit({ day: DAY, through: 1, visits: [stay] })).status).toBe(404);
    expect((await call("/api/live/points?from=0&to=1")).status).toBe(404);
    expect(await (await call("/api/live/sync-state")).json()).toEqual({ enabled: false, state: null });
  });

  it("keeps the demo out without creating a buffer", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "demo-1", role: "demo", emailVerified: true }));
    const { commit, call, live } = setup();
    expect((await commit({ day: DAY, through: 1, visits: [stay] })).status).toBe(403);
    expect((await call("/api/live/points?from=0&to=1")).status).toBe(403);
    expect(await (await call("/api/live/sync-state")).json()).toEqual({ enabled: true, state: null });
    expect(live.stores.size).toBe(0);
  });

  it("pages packed points for a time range", async () => {
    const { call } = setup();
    expect((await call("/api/live/points?from=10&to=1")).status).toBe(400);
    const res = await call("/api/live/points?from=0&to=99");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(await res.json()).toEqual({ batches: [], next: null });
  });
});

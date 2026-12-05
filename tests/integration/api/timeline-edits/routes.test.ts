import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestApp, sessionUser } from "@tests/helpers/api-app";
import { testEnv } from "@tests/helpers/env";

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
import {
  addManualVisit,
  editVisit,
  hideItem,
  listHidden,
  mergeVisits,
  restoreItem,
  splitVisit,
} from "@locations/api/services";

const env = testEnv();
const post = (path: string, body: unknown) =>
  requestApp(app, path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, env);

const START = "2024-06-01T09:00:00.000+01:00";
const END = "2024-06-01T11:00:00.000+01:00";

const cases: Array<{ path: string; body: unknown; bad: unknown; fn: unknown }> = [
  { path: "/api/timeline/hide", body: { kind: "visit", start: START }, bad: { kind: "place", start: START }, fn: hideItem },
  { path: "/api/timeline/restore", body: { kind: "activity", start: START }, bad: { kind: "visit" }, fn: restoreItem },
  {
    path: "/api/visits/edit",
    body: { start: START, times: { start: START, end: END } },
    bad: { start: START },
    fn: editVisit,
  },
  {
    path: "/api/visits/manual",
    body: { start: START, end: END, place: { lat: 10.5, lon: 20.25, label: "Somewhere" } },
    bad: { start: START, end: END, place: { lat: 100, lon: 0 } },
    fn: addManualVisit,
  },
  { path: "/api/visits/split", body: { start: START, at: "2024-06-01T10:00:00.000+01:00" }, bad: { start: START, at: "soon" }, fn: splitVisit },
  { path: "/api/visits/merge", body: { start: START, nextStart: END }, bad: { start: START, nextStart: START }, fn: mergeVisits },
];

describe("visit editing routes", () => {
  beforeEach(() => {
    getSession.mockReset();
    for (const c of cases) vi.mocked(c.fn as () => unknown).mockClear();
  });

  for (const c of cases) {
    describe(c.path, () => {
      it("rejects unauthenticated access", async () => {
        getSession.mockResolvedValue(null);
        expect((await post(c.path, c.body)).status).toBe(401);
        expect(c.fn).not.toHaveBeenCalled();
      });

      it("writes only the session tenant", async () => {
        getSession.mockResolvedValue(sessionUser({ id: "user-a" }));
        const res = await post(`${c.path}?tenant=user-b`, { ...(c.body as object), tenant: "user-b" });
        expect(res.status).toBe(200);
        expect(vi.mocked(c.fn as () => unknown).mock.calls[0]?.[1]).toBe("user-a");
      });

      it("rejects a malformed body", async () => {
        getSession.mockResolvedValue(sessionUser({ id: "user-a" }));
        expect((await post(c.path, c.bad)).status).toBe(400);
        expect(c.fn).not.toHaveBeenCalled();
      });

      it("blocks the demo", async () => {
        getSession.mockResolvedValue(sessionUser({ id: "demo-1", role: "demo" }));
        expect((await post(c.path, c.body)).status).toBe(403);
        expect(c.fn).not.toHaveBeenCalled();
      });
    });
  }

  it("passes only the checked fields to the edit", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a" }));
    await post("/api/visits/edit", { start: START, place: { placeKey: "c:1.000,2.000", extra: 1 }, tenant: "x" });
    expect(editVisit).toHaveBeenCalledWith(expect.anything(), "user-a", {
      start: START,
      place: { placeKey: "c:1.000,2.000" },
      times: null,
    });
  });

  it("returns the service's not-found status", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a" }));
    vi.mocked(hideItem).mockResolvedValueOnce({ error: "Not found", status: 404 });
    expect((await post("/api/timeline/hide", { kind: "visit", start: START })).status).toBe(404);
  });

  it("lists hidden items for a day", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a" }));
    const ok = await requestApp(app, "/api/timeline/hidden?date=2024-06-01", {}, env);
    expect(ok.status).toBe(200);
    expect(listHidden).toHaveBeenCalledWith(expect.anything(), "user-a", "2024-06-01");
    expect((await requestApp(app, "/api/timeline/hidden?date=June", {}, env)).status).toBe(400);
  });
});

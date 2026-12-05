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
import { getAreaDays } from "@locations/api/services";

const env = testEnv();
const post = (body: unknown, path = "/api/areas/days") =>
  requestApp(app, path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, env);

describe("POST /api/areas/days", () => {
  beforeEach(() => {
    getSession.mockReset();
    vi.mocked(getAreaDays).mockClear();
  });

  it("rejects unauthenticated access", async () => {
    getSession.mockResolvedValue(null);
    expect((await post({ stays: [[51.5, -0.1]] })).status).toBe(401);
    expect(getAreaDays).not.toHaveBeenCalled();
  });

  it("reads only the session tenant", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a" }));
    const res = await post({ stays: [[51.5, -0.1]], passes: [[51.5, -0.12]] }, "/api/areas/days?tenant=user-b");
    expect(res.status).toBe(200);
    expect(getAreaDays).toHaveBeenCalledWith(expect.anything(), "user-a", { stays: [[51.5, -0.1]], passes: [[51.5, -0.12]] });
  });

  it("rejects a malformed body", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a" }));
    expect((await post({ stays: [[200, 0]] })).status).toBe(400);
    expect(getAreaDays).not.toHaveBeenCalled();
  });

  it("lets the demo look up its own days", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "demo-1", role: "demo" }));
    expect((await post({ stays: [[51.5, -0.1]] })).status).toBe(200);
    expect(vi.mocked(getAreaDays).mock.calls[0]?.[1]).toBe("demo");
  });
});

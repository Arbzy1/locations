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
import { listMileage, markBusinessJourneys } from "@locations/api/services";

const env = testEnv();
const START = "2024-06-03T08:00:00.000+01:00";
const mark = (body: unknown, path = "/api/mileage/mark") =>
  requestApp(app, path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, env);

describe("business mileage routes", () => {
  beforeEach(() => {
    getSession.mockReset();
    vi.mocked(listMileage).mockClear();
    vi.mocked(markBusinessJourneys).mockClear();
  });

  it("rejects unauthenticated access", async () => {
    getSession.mockResolvedValue(null);
    expect((await requestApp(app, "/api/mileage?taxYear=2024", {}, env)).status).toBe(401);
    expect((await mark({ starts: [START], business: true })).status).toBe(401);
    expect(listMileage).not.toHaveBeenCalled();
    expect(markBusinessJourneys).not.toHaveBeenCalled();
  });

  it("lists the session tenant's tax year", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a" }));
    const res = await requestApp(app, "/api/mileage?taxYear=2024&tenant=user-b", {}, env);
    expect(res.status).toBe(200);
    expect(listMileage).toHaveBeenCalledWith(expect.anything(), "user-a", 2024);
    await requestApp(app, "/api/mileage", {}, env);
    expect(listMileage).toHaveBeenLastCalledWith(expect.anything(), "user-a", null);
  });

  it("rejects a bad tax year", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a" }));
    expect((await requestApp(app, "/api/mileage?taxYear=24", {}, env)).status).toBe(400);
    expect((await requestApp(app, "/api/mileage?taxYear=1999", {}, env)).status).toBe(400);
    expect(listMileage).not.toHaveBeenCalled();
  });

  it("marks with only the checked fields, for the session tenant", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a" }));
    const res = await mark({ starts: [START, START], business: true, purpose: "  Site visit ", tenant: "user-b", extra: 1 });
    expect(res.status).toBe(200);
    expect(markBusinessJourneys).toHaveBeenCalledWith(expect.anything(), "user-a", {
      starts: [START],
      business: true,
      purpose: "Site visit",
    });
  });

  it("rejects a malformed mark", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a" }));
    expect((await mark({ starts: [], business: true })).status).toBe(400);
    expect((await mark({ starts: [START], business: "yes" })).status).toBe(400);
    expect((await mark({ starts: [START], business: true, purpose: 5 })).status).toBe(400);
    expect(markBusinessJourneys).not.toHaveBeenCalled();
  });

  it("blocks the demo from marking", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "demo-1", role: "demo" }));
    expect((await mark({ starts: [START], business: true })).status).toBe(403);
    expect(markBusinessJourneys).not.toHaveBeenCalled();
  });

  it("returns the service's not-found status", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "user-a" }));
    vi.mocked(markBusinessJourneys).mockResolvedValueOnce({ error: "No car journeys at those times", status: 404 });
    expect((await mark({ starts: [START], business: false })).status).toBe(404);
  });
});

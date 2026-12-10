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
import { getSubscription } from "@locations/api/services";
import { resetRateLimits } from "@locations/api/rate-limit";

const billed = testEnv({ STRIPE_SECRET_KEY: "sk_test_x" });
const PRO_REQUESTS: Array<[string, string]> = [
  ["GET", "/api/mileage?taxYear=2025"],
  ["POST", "/api/mileage/mark"],
  ["GET", "/api/export/gpx"],
  ["GET", "/api/export/geojson"],
  ["POST", "/api/brim/vehicles"],
  ["POST", "/api/brim/fill-ups"],
  ["POST", "/api/brim/journeys"],
];
const call = (method: string, path: string, env = billed) =>
  requestApp(app, path, { method, headers: { "Content-Type": "application/json" }, body: method === "GET" ? undefined : "{}" }, env);

describe("Pro features", () => {
  beforeEach(() => {
    resetRateLimits();
    getSession.mockReset().mockResolvedValue(sessionUser({ id: "user-a", emailVerified: true }));
    vi.mocked(getSubscription).mockReset().mockResolvedValue(null as never);
  });

  it("answer 402 with an upgrade hint for a free account", async () => {
    for (const [method, path] of PRO_REQUESTS) {
      const res = await call(method, path);
      expect(res.status, `${method} ${path}`).toBe(402);
      const body = (await res.json()) as { error: string; upgrade: string };
      expect(body.error).toContain("Locations Pro");
      expect(body.upgrade).toBeTruthy();
    }
  });

  it("stay free: the stays CSV, the full data export and reading the garage", async () => {
    for (const [method, path] of [
      ["GET", "/api/export/csv"],
      ["POST", "/api/account/export-pack"],
      ["GET", "/api/brim/vehicles"],
    ] as const) {
      expect((await call(method, path)).status, `${method} ${path}`).not.toBe(402);
    }
  });

  it("are open to subscribers, including payment grace, staff and the demo", async () => {
    vi.mocked(getSubscription).mockResolvedValue({ tenant: "user-a", status: "active", graceUntil: null } as never);
    expect((await call("GET", "/api/export/gpx")).status).not.toBe(402);
    vi.mocked(getSubscription).mockResolvedValue({
      tenant: "user-a",
      status: "past_due",
      graceUntil: new Date(Date.now() + 86_400_000),
    } as never);
    expect((await call("GET", "/api/export/gpx")).status).not.toBe(402);
    vi.mocked(getSubscription).mockResolvedValue(null as never);
    getSession.mockResolvedValue(sessionUser({ id: "staff-1", role: "admin", emailVerified: true }));
    expect((await call("GET", "/api/export/gpx")).status).not.toBe(402);
    getSession.mockResolvedValue(sessionUser({ id: "demo-1", role: "demo", emailVerified: true }));
    expect((await call("GET", "/api/export/gpx")).status).not.toBe(402);
  });

  it("are not locked on a site that does not charge", async () => {
    expect((await call("GET", "/api/export/gpx", testEnv())).status).not.toBe(402);
  });

  it("tell the app which plan the account is on", async () => {
    const me = async (env = billed) => ((await (await call("GET", "/api/me", env)).json()) as { plan: string }).plan;
    expect(await me()).toBe("free");
    expect(await me(testEnv())).toBe("pro");
    vi.mocked(getSubscription).mockResolvedValue({ tenant: "user-a", status: "trialing", graceUntil: null } as never);
    expect(await me()).toBe("pro");
  });
});

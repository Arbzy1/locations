import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestApp, sessionUser } from "@tests/helpers/api-app";
import { testEnv } from "@tests/helpers/env";

const getSession = vi.fn();
const handler = vi.fn(async () => new Response("auth"));

vi.mock("@locations/api/auth", () => ({
  createAuth: () => ({
    handler: (...args: unknown[]) => handler(...args),
    api: { getSession: (...args: unknown[]) => getSession(...args) },
  }),
}));

vi.mock("@locations/api/services", async () => {
  const { createServicesMock: factory } = await import("@tests/helpers/api-app");
  return factory();
});

import { app } from "@locations/api/index";

const env = testEnv();

async function request(path: string, init?: RequestInit) {
  return requestApp(app, path, init, env);
}

describe("passkey auth routes", () => {
  beforeEach(() => {
    getSession.mockReset();
    handler.mockClear();
  });

  it("blocks demo sessions from listing, registering, updating or removing passkeys", async () => {
    getSession.mockResolvedValue(sessionUser({ id: "demo-1", role: "demo" }));
    const list = await request("/api/auth/passkey/list-user-passkeys");
    expect(list.status).toBe(403);
    const registerOptions = await request("/api/auth/passkey/generate-register-options");
    expect(registerOptions.status).toBe(403);
    const register = await request("/api/auth/passkey/verify-registration", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ response: {} }),
    });
    expect(register.status).toBe(403);
    const remove = await request("/api/auth/passkey/delete-passkey", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "pk-1" }),
    });
    expect(remove.status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });
});

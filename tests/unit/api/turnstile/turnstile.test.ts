import { describe, expect, it, vi } from "vitest";
import { turnstileActionsFor } from "@locations/db/pure";
import { turnstileEnabled, turnstileGate, turnstileSiteKey, verifyTurnstile } from "../../../../apps/api/src/turnstile";

const on = { TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET: "secret", TURNSTILE_HOSTNAMES: "app.example.com, www.example.com" };
const reply = (body: unknown, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })) as unknown as typeof fetch;
const req = (path: string, token?: string, method = "POST") =>
  new Request(`https://app.example.com${path}`, { method, headers: token ? { "x-turnstile-token": token } : {} });

describe("turnstile paths", () => {
  it("gates sign-up, sign-in, emailed codes and resets, only on POST", () => {
    expect(turnstileActionsFor("POST", "/api/auth/sign-up/email")).toEqual(["signup"]);
    expect(turnstileActionsFor("POST", "/api/auth/email-otp/send-verification-otp")).toEqual(["login", "signup"]);
    expect(turnstileActionsFor("POST", "/api/auth/request-password-reset")).toEqual(["reset"]);
    expect(turnstileActionsFor("GET", "/api/auth/sign-up/email")).toBeNull();
    expect(turnstileActionsFor("POST", "/api/auth/sign-in/email-otp")).toBeNull();
    expect(turnstileActionsFor("POST", "/api/auth/sign-out")).toBeNull();
  });
});

describe("turnstile gate", () => {
  it("is off until the site key, secret and hostnames are all set", async () => {
    expect(turnstileEnabled({})).toBe(false);
    expect(turnstileEnabled({ ...on, TURNSTILE_HOSTNAMES: " , " })).toBe(false);
    expect(turnstileSiteKey({ TURNSTILE_SITE_KEY: "site" })).toBeNull();
    const f = reply({ success: false });
    expect(await turnstileGate({}, req("/api/auth/sign-up/email"), null, f)).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it("lets ungated paths through without calling siteverify", async () => {
    const f = reply({ success: false });
    expect(await turnstileGate(on, req("/api/auth/get-session", undefined, "GET"), null, f)).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it("refuses a gated request with no token", async () => {
    const res = await turnstileGate(on, req("/api/auth/sign-up/email"), null, reply({ success: true }));
    expect(res?.status).toBe(403);
    expect(await res?.json()).toMatchObject({ code: "TURNSTILE_FAILED" });
  });

  it("accepts a good token for the right action and hostname", async () => {
    const f = reply({ success: true, action: "signup", hostname: "app.example.com" });
    expect(await turnstileGate(on, req("/api/auth/sign-up/email", "tok"), "203.0.113.9", f)).toBeNull();
    const body = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0][1].body as URLSearchParams;
    expect(body.get("remoteip")).toBe("203.0.113.9");
    expect(body.get("response")).toBe("tok");
  });

  it("fails closed on a wrong action, wrong hostname, failure or outage", async () => {
    const actions = ["login" as const];
    expect((await verifyTurnstile(on, "t", ["signup"], null, reply({ success: true, action: "login", hostname: "app.example.com" }))).ok).toBe(false);
    expect((await verifyTurnstile(on, "t", actions, null, reply({ success: true, action: "login", hostname: "evil.example" }))).ok).toBe(false);
    expect((await verifyTurnstile(on, "t", actions, null, reply({ success: false }))).ok).toBe(false);
    expect((await verifyTurnstile(on, "t", actions, null, reply({}, 500))).ok).toBe(false);
    const down = vi.fn(async () => {
      throw new Error("down");
    }) as unknown as typeof fetch;
    expect((await verifyTurnstile(on, "t", actions, null, down)).ok).toBe(false);
    expect((await verifyTurnstile(on, "x".repeat(3000), actions, null, reply({ success: true }))).ok).toBe(false);
  });
});

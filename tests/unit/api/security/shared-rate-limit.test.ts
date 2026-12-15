import { beforeEach, describe, expect, it, vi } from "vitest";
import { CounterStore } from "@locations/api/limits/counter";
import { authLimits, sharedRateLimit } from "@locations/api/limits/shared";
import { networkOf, resetRateLimits } from "@locations/api/rate-limit";
import { fakeLimitsNamespace } from "@tests/helpers/limits";
import { sqliteExec } from "@tests/helpers/live";

const opts = { key: "test:someone", limit: 3, windowMs: 60_000 };

describe("sharedRateLimit", () => {
  beforeEach(() => resetRateLimits());

  it("holds across two instances that only share the counter", async () => {
    const { ns } = fakeLimitsNamespace();
    for (let i = 0; i < opts.limit; i++) {
      resetRateLimits(); // a different instance: its own memory is empty
      expect((await sharedRateLimit({ LIMITS: ns }, opts)).ok).toBe(true);
    }
    resetRateLimits();
    const blocked = await sharedRateLimit({ LIMITS: ns }, opts);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.retryAfterSec).toBeGreaterThan(0);
      expect(blocked.retryAfterSec).toBeLessThanOrEqual(60);
    }
    expect((await sharedRateLimit({ LIMITS: ns }, { ...opts, key: "test:someone-else" })).ok).toBe(true);
  });

  it("stops asking the shared counter once this instance is over the limit", async () => {
    const { ns, calls } = fakeLimitsNamespace();
    for (let i = 0; i < 50; i++) await sharedRateLimit({ LIMITS: ns }, opts);
    expect(calls()).toBe(opts.limit);
  });

  it("falls back to the local limit when the shared counter fails or hangs", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const once = { ...opts, limit: 1 };
    for (const fetch of [() => Promise.reject(new Error("down")), () => new Promise<Response>(() => {})]) {
      resetRateLimits();
      const broken = { idFromName: (n: string) => n, get: () => ({ fetch }) } as unknown as DurableObjectNamespace;
      expect((await sharedRateLimit({ LIMITS: broken }, once)).ok).toBe(true);
      expect((await sharedRateLimit({ LIMITS: broken }, once)).ok).toBe(false);
    }
    expect(error).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });
});

describe("CounterStore", () => {
  it("starts again after the window and sweeps finished counters", () => {
    const store = new CounterStore(sqliteExec());
    expect(store.hit("a", 1, 1000, 0)).toEqual({ ok: true });
    expect(store.hit("a", 1, 1000, 500)).toEqual({ ok: false, retryAfterSec: 1 });
    expect(store.hit("a", 1, 1000, 1000)).toEqual({ ok: true });
    expect(store.sweep(1500)).toBe(true);
    expect(store.sweep(2000)).toBe(false);
  });
});

describe("authLimits", () => {
  const keys = (method: string, path: string) => authLimits(method, `/api/auth${path}`, "ip").map((l) => l.key);

  it("covers sign-in, sign-up, reset and two-step codes, and leaves session reads alone", () => {
    for (const path of ["/sign-in/email", "/sign-up/email", "/request-password-reset", "/two-factor/verify-totp"]) {
      expect(keys("POST", path)).toContain("auth-write:ip");
    }
    expect(keys("GET", "/get-session")).toEqual([]);
    expect(keys("POST", "/sign-out")).toEqual([]);
  });

  it("limits requests that send email more tightly", () => {
    for (const path of ["/sign-up/email", "/request-password-reset", "/sign-in/magic-link", "/email-otp/send-verification-otp"]) {
      expect(keys("POST", path)).toContain("auth-email:ip");
    }
    expect(keys("POST", "/sign-in/email")).not.toContain("auth-email:ip");
  });
});

describe("networkOf", () => {
  it("counts one IPv6 /64 as one network and leaves IPv4 alone", () => {
    expect(networkOf("192.0.2.7")).toBe("192.0.2.7");
    expect(networkOf("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2::/64");
    expect(networkOf("2001:0db8:1:2::9")).toBe("2001:db8:1:2::/64");
    expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(networkOf("unknown")).toBe("unknown");
  });
});

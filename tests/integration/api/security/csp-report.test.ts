import { afterEach, describe, expect, it, vi } from "vitest";
import { app } from "@locations/api/index";
import { resetRateLimits } from "@locations/api/rate-limit";

const send = (body: string) =>
  app.request("/api/csp-report", { method: "POST", headers: { "Content-Type": "application/csp-report" }, body }, { BETTER_AUTH_URL: "http://localhost" });
const violation = JSON.stringify({
  "csp-report": { "effective-directive": "img-src", "blocked-uri": "https://bad.example/10.12345.png?x=1", "document-uri": "https://app.example/day/2024-01-01" },
});

describe("POST /api/csp-report", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetRateLimits();
  });

  it("logs the directive and host without a session, and nothing else", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await send(violation)).status).toBe(204);
    expect(warn.mock.calls).toEqual([[JSON.stringify({ kind: "csp_violation", directive: "img-src", blocked: "bad.example" })]]);
  });

  it("stays quiet on junk, refuses large bodies and stops after ten a minute", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await send("not json")).status).toBe(204);
    expect((await send("x".repeat(10_001))).status).toBe(413);
    expect(warn).not.toHaveBeenCalled();
    for (let i = 0; i < 20; i++) await send(violation);
    expect(warn).toHaveBeenCalledTimes(8);
  });
});

import { describe, expect, it, vi } from "vitest";
import { checkClientError, errorEvent, parseSentryDsn, reportError, scrubText } from "../../../../apps/api/src/error-report";

const DSN = "https://abc123@o42.ingest.example.io/7";

describe("error reports", () => {
  it("parses a DSN into the envelope URL and key, and rejects junk", () => {
    expect(parseSentryDsn(DSN)).toEqual({ url: "https://o42.ingest.example.io/api/7/envelope/", key: "abc123" });
    expect(parseSentryDsn("")).toBeNull();
    expect(parseSentryDsn("not a url")).toBeNull();
    expect(parseSentryDsn("https://o42.ingest.example.io/7")).toBeNull();
  });

  it("scrubs coordinates, emails, query strings and tokens", () => {
    const out = scrubText(
      "Failed at 10.12345,-20.98765 for someone@example.com on https://app.example.com/day?date=2025-01-01&lat=1 with Bearer abcdefghijklmnopqrstuvwxyz0123456789",
    );
    expect(out).not.toMatch(/10\.12345|20\.98765|someone@example\.com|date=|abcdefghijklmnop/);
    expect(out).toContain("https://app.example.com/day");
    expect(out).toContain("[email]");
  });

  it("builds a tagged event with a scrubbed message and stack", () => {
    const err = new TypeError("bad point 10.12345");
    const e = errorEvent(err, { source: "api", route: "/api/day/:date", method: "GET", requestId: "r1", host: "locations-staging.example.com" });
    expect(e.environment).toBe("staging");
    expect(e.tags).toMatchObject({ source: "api", route: "/api/day/:date", method: "GET", request_id: "r1" });
    expect(e.exception.values[0]).toEqual({ type: "TypeError", value: "bad point [n]" });
    expect(e.extra.stack).not.toContain("10.12345");
  });

  it("does nothing without a DSN, and posts an envelope with one", async () => {
    const f = vi.fn(async () => new Response(null, { status: 200 })) as unknown as typeof fetch;
    expect(await reportError({}, new Error("x"), { source: "api" }, f)).toBe(false);
    expect(f).not.toHaveBeenCalled();
    expect(await reportError({ SENTRY_DSN: DSN }, new Error("boom"), { source: "cron", route: "retention" }, f)).toBe(true);
    const [url, init] = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0];
    expect(url).toBe("https://o42.ingest.example.io/api/7/envelope/");
    expect((init.headers as Record<string, string>)["X-Sentry-Auth"]).toContain("sentry_key=abc123");
    const lines = String(init.body).split("\n");
    expect(lines).toHaveLength(3);
    expect(JSON.parse(lines[2]).tags).toMatchObject({ source: "cron", route: "retention" });
  });

  it("never throws when the tracker is down", async () => {
    const down = vi.fn(async () => {
      throw new Error("down");
    }) as unknown as typeof fetch;
    expect(await reportError({ SENTRY_DSN: DSN }, new Error("x"), { source: "api" }, down)).toBe(false);
  });

  it("checks browser reports and drops the query string", () => {
    expect(checkClientError({ message: "x", path: "/day?date=2025-01-01" })).toEqual({ name: "Error", message: "x", stack: "", path: "/day" });
    expect(checkClientError({ message: "" })).toBeNull();
    expect(checkClientError("nope")).toBeNull();
  });
});

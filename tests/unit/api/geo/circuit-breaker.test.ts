import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CircuitBreaker,
  classifyFetchError,
  classifyHttpStatus,
  providerBreakerSnapshots,
  resetProviderBreakers,
  routingBreaker,
} from "@locations/api/circuit-breaker";
import { configureGeoEndpoints, fetchRoute, resolveCoords } from "@locations/api/services";
import { placeCache, routeCache } from "@locations/db";

function emptyDb() {
  return {
    select: () => ({
      from: (table: unknown) => ({
        where: () => ({
          limit: async () => (table === routeCache || table === placeCache ? [] : []),
        }),
      }),
    }),
    insert: () => ({
      values: () => ({
        onConflictDoUpdate: async () => undefined,
        onConflictDoNothing: async () => undefined,
      }),
    }),
  };
}

afterEach(() => {
  configureGeoEndpoints({});
  resetProviderBreakers();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("configureGeoEndpoints", () => {
  it("keeps an open breaker open between requests, and clears it for a new provider", () => {
    for (let i = 0; i < 5; i++) routingBreaker.recordFailure("http-5xx");
    configureGeoEndpoints({});
    expect(routingBreaker.snapshot().state).toBe("open");
    configureGeoEndpoints({ OSRM_BASE: "https://osrm.example" });
    expect(routingBreaker.snapshot().state).toBe("closed");
  });
});

describe("CircuitBreaker", () => {
  it("opens after the failure threshold inside the window, then skips calls", () => {
    let now = 1_000_000;
    const breaker = new CircuitBreaker({ failureThreshold: 3, windowMs: 60_000, cooldownMs: 180_000, now: () => now });
    for (let i = 0; i < 3; i++) {
      expect(breaker.tryAcquire()).toBe(true);
      breaker.recordFailure("http-5xx");
      now += 1000;
    }
    expect(breaker.snapshot().state).toBe("open");
    expect(breaker.tryAcquire()).toBe(false);
    expect(breaker.snapshot().lastErrorClass).toBe("http-5xx");
    expect(breaker.snapshot().retryAt).not.toBeNull();
  });

  it("failures older than the window do not open it", () => {
    let now = 0;
    const breaker = new CircuitBreaker({ failureThreshold: 3, windowMs: 60_000, now: () => now });
    breaker.recordFailure("network");
    now += 61_000;
    breaker.recordFailure("network");
    breaker.recordFailure("network");
    expect(breaker.snapshot().state).toBe("closed");
    expect(breaker.tryAcquire()).toBe(true);
  });

  it("half-open allows exactly one probe; success closes, failure re-opens", () => {
    let now = 0;
    const breaker = new CircuitBreaker({ failureThreshold: 1, cooldownMs: 180_000, now: () => now });
    breaker.recordFailure("timeout");
    expect(breaker.tryAcquire()).toBe(false);
    now += 180_000;
    expect(breaker.snapshot().state).toBe("half-open");
    expect(breaker.tryAcquire()).toBe(true);
    expect(breaker.tryAcquire()).toBe(false); // second caller waits for the probe
    breaker.recordFailure("timeout");
    expect(breaker.snapshot().state).toBe("open");
    now += 180_000;
    expect(breaker.tryAcquire()).toBe(true);
    breaker.recordSuccess();
    expect(breaker.snapshot().state).toBe("closed");
    expect(breaker.tryAcquire()).toBe(true);
    expect(breaker.snapshot().consecutiveFailures).toBe(0);
  });

  it("success clears the failure window and the snapshot reports the rate", () => {
    const breaker = new CircuitBreaker({ failureThreshold: 2 });
    breaker.recordFailure("http-429");
    breaker.recordSuccess();
    breaker.recordFailure("http-429");
    expect(breaker.snapshot().state).toBe("closed");
    expect(breaker.snapshot().successRate).toBeCloseTo(1 / 3, 3);
  });

  it("classifies errors without leaking messages", () => {
    const timeout = new Error("secret place name in here");
    timeout.name = "TimeoutError";
    expect(classifyFetchError(timeout)).toBe("timeout");
    expect(classifyFetchError(new Error("boom"))).toBe("network");
    expect(classifyHttpStatus(429)).toBe("http-429");
    expect(classifyHttpStatus(503)).toBe("http-5xx");
    expect(classifyHttpStatus(400)).toBeNull(); // provider alive, definite answer
    expect(classifyHttpStatus(200)).toBeNull();
  });
});

describe("provider breakers in services", () => {
  it("while open, routing makes no outbound call and still returns a straight line", async () => {
    const fetchMock = vi.fn(async () => new Response("nope", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const db = emptyDb();
    for (let i = 0; i < 5; i++) {
      await fetchRoute(db as never, 40.7 + i / 100, -74, 40.8, -73.9, "car");
    }
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(routingBreaker.snapshot().state).toBe("open");
    const result = await fetchRoute(db as never, 41, -74, 41.1, -73.9, "car");
    expect(fetchMock).toHaveBeenCalledTimes(5); // no sixth outbound call
    expect(result.geometry).toEqual([
      [41, -74],
      [41.1, -73.9],
    ]);
    const snapshots = providerBreakerSnapshots();
    expect(snapshots.routing.state).toBe("open");
    expect(snapshots.routing.lastErrorClass).toBe("http-5xx");
    // Every longitude above is -74 or -73.9. A bare "41" also matches the clock at 14:41.
    expect(JSON.stringify(snapshots)).not.toMatch(/-7[34]/);
  });

  it("an open geocode breaker returns Unknown without fetching or spending budget", async () => {
    const fetchMock = vi.fn(async () => new Response("nope", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    const db = emptyDb();
    for (let i = 0; i < 5; i++) {
      await resolveCoords(db as never, 40.7 + i / 100, -74);
    }
    expect(fetchMock).toHaveBeenCalledTimes(5);
    const budget = { live: 3 };
    const result = await resolveCoords(db as never, 41, -74, budget);
    expect(result.name).toBe("Unknown");
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(budget.live).toBe(3);
  });

  it("concurrent callers reserve budget and breaker slots without overspending", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => new Response("nope", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const db = emptyDb();
    const budget = { live: 2 };
    const pending = Promise.all([
      resolveCoords(db as never, 40.71, -74, budget),
      resolveCoords(db as never, 40.72, -74, budget),
      resolveCoords(db as never, 40.73, -74, budget),
    ]);
    await vi.runAllTimersAsync();
    const results = await pending;
    expect(results.map((r) => r.name)).toEqual(["Unknown", "Unknown", "Unknown"]);
    expect(fetchMock).toHaveBeenCalledTimes(2); // budget of 2, spaced slots intact
    expect(budget.live).toBe(0);
  });
});

/**
 * Small per-isolate circuit breaker for live provider calls (issue #112).
 *
 * Routing (OSRM) and place-name (Nominatim) lookups already have timeouts,
 * caches and per-request budgets, but during a provider outage every Day
 * View request still paid the timeout. After `failureThreshold` failures
 * inside `windowMs` the breaker opens: callers skip the live call and
 * degrade exactly as they do today (straight lines, "Unknown"). After
 * `cooldownMs` one half-open probe is allowed through; success closes the
 * breaker, failure re-opens it for another cooldown.
 *
 * State is per Worker isolate and in memory only. That is deliberate: it
 * needs no storage, resets on deploy, and the worst case is one probe per
 * isolate per cooldown. Diagnostics reads `snapshot()`; it carries counts
 * and an error class only, never coordinates or place names.
 */

export type BreakerState = "closed" | "open" | "half-open";

export type ProviderErrorClass =
  | "timeout"
  | "network"
  | "http-429"
  | "http-5xx"
  | "http-4xx"
  | "bad-response";

export type CircuitBreakerSnapshot = {
  state: BreakerState;
  successes: number;
  failures: number;
  consecutiveFailures: number;
  /** 0..1 over all recorded calls this isolate, or null before any call. */
  successRate: number | null;
  lastErrorClass: ProviderErrorClass | null;
  lastFailureAt: string | null;
  /** When the next half-open probe will be allowed, while open. */
  retryAt: string | null;
};

export type CircuitBreakerOptions = {
  failureThreshold?: number;
  windowMs?: number;
  cooldownMs?: number;
  now?: () => number;
};

export class CircuitBreaker {
  private readonly failureThreshold: number;
  private readonly windowMs: number;
  private readonly cooldownMs: number;
  private readonly now: () => number;

  private state: BreakerState = "closed";
  private failureTimes: number[] = [];
  private openedAt = 0;
  private probeInFlight = false;
  private successes = 0;
  private failures = 0;
  private consecutiveFailures = 0;
  private lastErrorClass: ProviderErrorClass | null = null;
  private lastFailureAt: number | null = null;

  constructor(options: CircuitBreakerOptions = {}) {
    this.failureThreshold = options.failureThreshold ?? 5;
    this.windowMs = options.windowMs ?? 60_000;
    this.cooldownMs = options.cooldownMs ?? 180_000;
    this.now = options.now ?? Date.now;
  }

  /**
   * Synchronous on purpose: callers reserve budget/spacing slots in the
   * same tick, so concurrent lookups cannot all slip past an open breaker
   * or all become the half-open probe.
   */
  tryAcquire(): boolean {
    if (this.state === "closed") return true;
    if (this.state === "open") {
      if (this.now() - this.openedAt < this.cooldownMs) return false;
      this.state = "half-open";
      this.probeInFlight = true;
      return true;
    }
    // half-open: only the one probe already in flight may proceed.
    if (this.probeInFlight) return false;
    this.probeInFlight = true;
    return true;
  }

  recordSuccess(): void {
    this.successes += 1;
    this.consecutiveFailures = 0;
    this.failureTimes = [];
    this.state = "closed";
    this.probeInFlight = false;
  }

  recordFailure(errorClass: ProviderErrorClass): void {
    const now = this.now();
    this.failures += 1;
    this.consecutiveFailures += 1;
    this.lastErrorClass = errorClass;
    this.lastFailureAt = now;
    this.probeInFlight = false;
    if (this.state === "half-open") {
      this.state = "open";
      this.openedAt = now;
      this.failureTimes = [now];
      return;
    }
    this.failureTimes = this.failureTimes.filter((t) => now - t < this.windowMs);
    this.failureTimes.push(now);
    if (this.failureTimes.length >= this.failureThreshold) {
      this.state = "open";
      this.openedAt = now;
    }
  }

  snapshot(): CircuitBreakerSnapshot {
    const total = this.successes + this.failures;
    const state =
      this.state === "open" && this.now() - this.openedAt >= this.cooldownMs
        ? "half-open"
        : this.state;
    return {
      state,
      successes: this.successes,
      failures: this.failures,
      consecutiveFailures: this.consecutiveFailures,
      successRate: total === 0 ? null : Math.round((this.successes / total) * 1000) / 1000,
      lastErrorClass: this.lastErrorClass,
      lastFailureAt: this.lastFailureAt ? new Date(this.lastFailureAt).toISOString() : null,
      retryAt:
        this.state === "open"
          ? new Date(this.openedAt + this.cooldownMs).toISOString()
          : null,
    };
  }

  reset(): void {
    this.state = "closed";
    this.failureTimes = [];
    this.openedAt = 0;
    this.probeInFlight = false;
    this.successes = 0;
    this.failures = 0;
    this.consecutiveFailures = 0;
    this.lastErrorClass = null;
    this.lastFailureAt = null;
  }
}

/** Error class for a thrown fetch error. Never includes the message. */
export function classifyFetchError(error: unknown): ProviderErrorClass {
  const name = error instanceof Error ? error.name : "";
  return name === "TimeoutError" || name === "AbortError" ? "timeout" : "network";
}

/**
 * Error class for an HTTP status, or null when the provider answered
 * definitively (2xx, or a 4xx such as OSRM NoRoute): it is alive, so the
 * call counts as a success for breaker purposes.
 */
export function classifyHttpStatus(status: number): ProviderErrorClass | null {
  if (status === 429) return "http-429";
  if (status >= 500) return "http-5xx";
  return null;
}

/** Record a finished provider call from its HTTP status. */
export function recordHttpOutcome(breaker: CircuitBreaker, status: number): void {
  const errorClass = classifyHttpStatus(status);
  if (errorClass) breaker.recordFailure(errorClass);
  else breaker.recordSuccess();
}

/** The two live providers behind Day View. One breaker each, per isolate. */
export const routingBreaker = new CircuitBreaker();
export const geocodeBreaker = new CircuitBreaker();

export function providerBreakerSnapshots(): {
  routing: CircuitBreakerSnapshot;
  geocode: CircuitBreakerSnapshot;
} {
  return { routing: routingBreaker.snapshot(), geocode: geocodeBreaker.snapshot() };
}

/** Tests share module state; reset between cases. */
export function resetProviderBreakers(): void {
  routingBreaker.reset();
  geocodeBreaker.reset();
}

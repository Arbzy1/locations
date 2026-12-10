import { describe, expect, it } from "vitest";
import { agoText, liveWarnings, type LiveStatus } from "@locations/web/lib/live/status";

const NOW = 1_780_000_000;
const status = (over: Partial<LiveStatus> = {}, today: Partial<LiveStatus["today"]> = {}): LiveStatus => ({
  token: { createdAt: NOW - 86_400, device: "phone" },
  lastReceivedAt: NOW - 60,
  today: { day: "2026-05-28", requests: 10, points: 100, dropped: 0, rejected: 0, unsupported: 0, ...today },
  pending: { points: 100, batches: 10, oldest: NOW - 3_600, newest: NOW - 60 },
  caps: { requests: 2000, points: 20000 },
  ...over,
});

describe("agoText", () => {
  it("speaks in rough units", () => {
    expect(agoText(null, NOW)).toBe("never");
    expect(agoText(NOW - 30, NOW)).toBe("just now");
    expect(agoText(NOW - 600, NOW)).toBe("10 min ago");
    expect(agoText(NOW - 3 * 3_600, NOW)).toBe("3 h ago");
    expect(agoText(NOW - 5 * 86_400, NOW)).toBe("5 days ago");
  });
});

describe("liveWarnings", () => {
  it("is quiet when all is well", () => {
    expect(liveWarnings(status(), NOW)).toEqual([]);
  });

  it("flags encryption, dropped points, near-limit and silence", () => {
    expect(liveWarnings(status({}, { unsupported: 1 }), NOW)[0]).toMatch(/encryption/);
    expect(liveWarnings(status({}, { dropped: 12 }), NOW)[0]).toMatch(/12 points were not kept/);
    expect(liveWarnings(status({}, { requests: 1700 }), NOW)[0]).toMatch(/close to today's limit/);
    expect(liveWarnings(status({ lastReceivedAt: NOW - 3 * 86_400 }), NOW)[0]).toMatch(/Nothing has arrived/);
  });
});

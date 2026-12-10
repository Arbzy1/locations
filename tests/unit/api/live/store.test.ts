import { describe, expect, it } from "vitest";
import { DAILY_POINT_CAP, DAILY_REQUEST_CAP, PENDING_MAX_AGE_S } from "@locations/api/live/store";
import { hashSecret } from "@locations/api/live/token";
import { memoryLiveStore } from "@tests/helpers/live";

const NOW = 1_780_000_000;
const SECRET = "s".repeat(43);

const ot = (tst: number, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ _type: "location", lat: 10.5, lon: 20.5, tst, acc: 10, ...extra });

async function storeWithToken() {
  const store = memoryLiveStore();
  store.setToken(await hashSecret(SECRET), NOW - 100);
  return store;
}

describe("LiveStore", () => {
  it("refuses uploads without the right secret", async () => {
    const store = memoryLiveStore();
    expect(await store.ingest({ secret: SECRET, device: null, body: ot(NOW), nowSec: NOW })).toEqual({ ok: false, status: 401 });
    store.setToken(await hashSecret(SECRET), NOW);
    expect(await store.ingest({ secret: "x".repeat(43), device: null, body: ot(NOW), nowSec: NOW })).toEqual({ ok: false, status: 401 });
  });

  it("stores an upload as one batch and counts it", async () => {
    const store = await storeWithToken();
    const r = await store.ingest({ secret: SECRET, device: "phone", body: ot(NOW - 30), nowSec: NOW });
    expect(r).toMatchObject({ ok: true, format: "owntracks", stored: 1, dropped: 0 });
    const s = store.status(NOW);
    expect(s.token).toEqual({ createdAt: NOW - 100, device: "phone" });
    expect(s.today).toMatchObject({ requests: 1, points: 1, dropped: 0 });
    expect(s.pending).toEqual({ points: 1, batches: 1, oldest: NOW - 30, newest: NOW - 30 });
    expect(s.lastReceivedAt).toBe(NOW);
  });

  it("acknowledges empty and non-location bodies without storing", async () => {
    const store = await storeWithToken();
    expect(await store.ingest({ secret: SECRET, device: null, body: "", nowSec: NOW })).toMatchObject({ ok: true, stored: 0 });
    expect(await store.ingest({ secret: SECRET, device: null, body: '{"_type":"card"}', nowSec: NOW })).toMatchObject({ ok: true, stored: 0 });
    expect(await store.ingest({ secret: SECRET, device: null, body: "{nope", nowSec: NOW })).toMatchObject({ ok: true, stored: 0, rejected: 1 });
    expect(store.status(NOW).pending.batches).toBe(0);
  });

  it("returns merged points for a time range, without resent duplicates", async () => {
    const store = await storeWithToken();
    const overland = (secs: number[]) =>
      JSON.stringify({
        locations: secs.map((t) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: [20.5, 10.5] },
          properties: { timestamp: new Date(t * 1000).toISOString(), horizontal_accuracy: 5 },
        })),
      });
    await store.ingest({ secret: SECRET, device: null, body: overland([NOW - 300, NOW - 200]), nowSec: NOW });
    await store.ingest({ secret: SECRET, device: null, body: overland([NOW - 200, NOW - 100]), nowSec: NOW });
    expect(store.points(NOW - 250, NOW).map((p) => p.t)).toEqual([NOW - 200, NOW - 100]);
    expect(store.points(0, NOW)).toHaveLength(3);
  });

  it("acknowledges but drops uploads over the daily caps", async () => {
    const store = await storeWithToken();
    const many = JSON.stringify(Array.from({ length: DAILY_POINT_CAP }, (_, i) => JSON.parse(ot(NOW - 50_000 + i))));
    expect(await store.ingest({ secret: SECRET, device: null, body: many, nowSec: NOW })).toMatchObject({ stored: DAILY_POINT_CAP });
    const over = await store.ingest({ secret: SECRET, device: null, body: ot(NOW - 1), nowSec: NOW });
    expect(over).toMatchObject({ ok: true, stored: 0, dropped: 1 });
    expect(store.status(NOW).today).toMatchObject({ requests: 2, points: DAILY_POINT_CAP, dropped: 1 });
    expect(DAILY_REQUEST_CAP).toBeGreaterThan(0);
  });

  it("prunes old points on the first upload of a day", async () => {
    const store = await storeWithToken();
    const old = NOW - PENDING_MAX_AGE_S + 3_600;
    await store.ingest({ secret: SECRET, device: null, body: ot(old - 100), nowSec: old });
    const later = old + 61 * 86_400;
    await store.ingest({ secret: SECRET, device: null, body: ot(later - 10), nowSec: later });
    expect(store.status(later).pending.batches).toBe(1);
  });

  it("revokes and wipes", async () => {
    const store = await storeWithToken();
    await store.ingest({ secret: SECRET, device: null, body: ot(NOW), nowSec: NOW });
    store.revokeToken();
    expect(store.status(NOW).token).toBeNull();
    expect(store.status(NOW).pending.points).toBe(1);
    store.wipe();
    expect(store.status(NOW).pending.points).toBe(0);
    expect(store.status(NOW).lastReceivedAt).toBeNull();
  });
});

describe("LiveStore sync reads", () => {
  it("lists uploads without points, pages them by size, and records written days", async () => {
    const store = await storeWithToken();
    for (let i = 0; i < 3; i++) {
      await store.ingest({ secret: SECRET, device: null, body: ot(NOW - 3000 + i * 60), nowSec: NOW });
    }
    const state = store.syncState();
    expect(state.batches.map((b) => b.n)).toEqual([1, 1, 1]);
    expect(state.committed).toEqual([]);
    expect(JSON.stringify(state)).not.toContain("10.5");

    const first = store.pointsPage(NOW - 4000, NOW, 0);
    expect(first.batches).toHaveLength(3);
    expect(first.next).toBeNull();
    expect(store.pointsPage(NOW - 4000, NOW, state.batches[1].id).batches).toHaveLength(1);
    expect(store.pointsPage(NOW + 10, NOW + 20, 0).batches).toHaveLength(0);

    store.markCommitted(["2026-05-28"], 3, NOW);
    store.markCommitted(["2026-05-28"], 2, NOW);
    expect(store.syncState().committed).toEqual([{ day: "2026-05-28", through: 3 }]);
    store.wipe();
    expect(store.syncState()).toEqual({ batches: [], committed: [] });
  });
});

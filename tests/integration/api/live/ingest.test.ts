import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestApp } from "@tests/helpers/api-app";
import { testEnv } from "@tests/helpers/env";
import { fakeLiveNamespace } from "@tests/helpers/live";
import { formatToken, hashSecret, newSecret } from "@locations/api/live/token";
import { MAX_BODY_BYTES } from "@locations/api/live/store";
import { readCappedText } from "@locations/api/live/ingest";

const getSession = vi.fn();
const createAuthSpy = vi.fn();

vi.mock("@locations/api/auth", () => ({
  createAuth: (...args: unknown[]) => {
    createAuthSpy(...args);
    return {
      handler: async () => new Response("auth"),
      api: { getSession: (...a: unknown[]) => getSession(...a) },
    };
  },
}));

vi.mock("@locations/api/services", async () => {
  const { createServicesMock: factory } = await import("@tests/helpers/api-app");
  return factory();
});

import { app } from "@locations/api/index";
import { getDb } from "@locations/api/services";

const now = () => Math.floor(Date.now() / 1000);

async function setup(flag = "true") {
  const live = fakeLiveNamespace();
  const env = testEnv({ LIVE: live.ns as never, LIVE_INGEST_ENABLED: flag });
  const id = live.ns.idFromName("live:v1:user-a");
  const secret = newSecret();
  const store = (live.ns.get(id), live.storeFor("live:v1:user-a")!);
  store.setToken(await hashSecret(secret), now());
  const token = formatToken(id.toString(), secret);
  const post = (body: BodyInit | null, authorization: string | null = `Bearer ${token}`, extra: Record<string, string> = {}) =>
    requestApp(
      app,
      "/api/live/ingest",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(authorization ? { Authorization: authorization } : {}), ...extra },
        body,
      },
      env,
    );
  return { live, env, store, token, secret, post };
}

const owntracks = () => JSON.stringify({ _type: "location", lat: 10.5, lon: 20.5, tst: now() - 60, acc: 9, tid: "ab" });
const overland = () =>
  JSON.stringify({
    locations: [
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [20.5, 10.5] },
        properties: { timestamp: new Date((now() - 30) * 1000).toISOString(), horizontal_accuracy: 5 },
      },
    ],
  });

describe("POST /api/live/ingest", () => {
  beforeEach(() => {
    getSession.mockReset();
    createAuthSpy.mockReset();
    vi.mocked(getDb).mockClear();
  });

  it("stores an OwnTracks point (Basic auth) and replies with an array", async () => {
    const { post, store, token } = await setup();
    const res = await post(owntracks(), `Basic ${btoa(`my-phone:${token}`)}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
    expect(store.status(now()).pending.points).toBe(1);
    expect(store.status(now()).token?.device).toBe("my-phone");
  });

  it("stores an Overland batch (Bearer) and replies result ok", async () => {
    const { post, store } = await setup();
    const res = await post(overland());
    expect(await res.json()).toEqual({ result: "ok" });
    expect(store.status(now()).pending.points).toBe(1);
  });

  it("never opens a session or the database", async () => {
    const { post } = await setup();
    await post(owntracks());
    await post(overland(), null);
    expect(getSession).not.toHaveBeenCalled();
    expect(createAuthSpy).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("refuses missing, malformed and wrong tokens", async () => {
    const { post, token, store } = await setup();
    expect((await post(owntracks(), null)).status).toBe(401);
    expect((await post(owntracks(), "Bearer nonsense")).status).toBe(401);
    expect((await post(owntracks(), `Bearer ${token.slice(0, -1)}x`)).status).toBe(401);
    expect((await post(owntracks(), `Bearer ${formatToken("b".repeat(64), newSecret())}`)).status).toBe(401);
    expect(store.status(now()).pending.points).toBe(0);
  });

  it("never takes the token from the URL", async () => {
    const { env, token } = await setup();
    const res = await requestApp(app, `/api/live/ingest?token=${token}`, { method: "POST", body: owntracks() }, env);
    expect(res.status).toBe(401);
  });

  it("refuses bodies over the limit, with or without Content-Length", async () => {
    const { post } = await setup();
    const big = "x".repeat(MAX_BODY_BYTES + 1);
    expect((await post(big)).status).toBe(413);
    const streamed = (text: string) =>
      new Request("https://x/", {
        method: "POST",
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(text));
            controller.close();
          },
        }),
        duplex: "half",
      } as RequestInit);
    expect(await readCappedText(streamed(big), MAX_BODY_BYTES)).toBeNull();
    expect(await readCappedText(streamed("ok"), MAX_BODY_BYTES)).toBe("ok");
  });

  it("acknowledges empty and unreadable bodies so phones stop resending", async () => {
    const { post } = await setup();
    expect((await post("")).status).toBe(200);
    expect((await post("{broken")).status).toBe(200);
  });

  it("is a 404 while the flag is off", async () => {
    const { post } = await setup("false");
    expect((await post(owntracks())).status).toBe(404);
  });
});

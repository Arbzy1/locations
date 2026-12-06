import { describe, expect, it } from "vitest";
import {
  formatToken,
  hashSecret,
  newSecret,
  parseToken,
  safeEqual,
  tokenFromAuthorization,
} from "../../../../apps/api/src/live/token";

const ID = "a".repeat(64);

describe("phone sync tokens", () => {
  it("formats and parses a token", () => {
    const secret = newSecret();
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(parseToken(formatToken(ID, secret))).toEqual({ objectId: ID, secret });
  });

  it("rejects malformed tokens without throwing", () => {
    const secret = newSecret();
    for (const bad of [null, "", "lt1", `lt2.${ID}.${secret}`, `lt1.${ID.slice(1)}.${secret}`, `lt1.${ID.toUpperCase()}.${secret}`, `lt1.${ID}.short`, `lt1.${ID}.${secret}.x`]) {
      expect(parseToken(bad)).toBeNull();
    }
  });

  it("hashes with SHA-256 and compares safely", async () => {
    const h = await hashSecret("abc");
    expect(h).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(safeEqual(h, h)).toBe(true);
    expect(safeEqual(h, h.replace(/.$/, "0"))).toBe(false);
    expect(safeEqual(h, h.slice(1))).toBe(false);
  });

  it("reads Bearer and Basic auth, never anything else", () => {
    expect(tokenFromAuthorization("Bearer lt1.x.y")).toEqual({ token: "lt1.x.y", device: null });
    expect(tokenFromAuthorization(`Basic ${btoa("phone:lt1.x.y")}`)).toEqual({ token: "lt1.x.y", device: "phone" });
    expect(tokenFromAuthorization(`Basic ${btoa(":lt1.x.y")}`)).toEqual({ token: "lt1.x.y", device: null });
    expect(tokenFromAuthorization(`Basic ${btoa("no-colon")}`)).toBeNull();
    expect(tokenFromAuthorization("Token abc")).toBeNull();
    expect(tokenFromAuthorization(null)).toBeNull();
  });
});

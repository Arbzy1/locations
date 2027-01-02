import { describe, expect, it } from "vitest";
import { assertLocalDatabase, readPairs, stripeTestEnvLines } from "../../../../scripts/dev-local.mjs";

describe("dev:local", () => {
  it("only ever accepts its own Docker database", () => {
    const local = "postgres://locations_app:made-up@db.localtest.me/main";
    expect(assertLocalDatabase(local)).toBe(local);
    for (const other of [
      undefined,
      "",
      "postgres://u:p@ep-made-up-1.eu.aws.neon.tech/neondb",
      "postgres://u:p@db.localtest.me.example.com/main",
      "postgres://db.localtest.me:p@ep-made-up-1.eu.aws.neon.tech/neondb",
    ]) {
      expect(() => assertLocalDatabase(other)).toThrow(/Docker database/);
    }
  });

  it("reads the values the setup scripts print, with either kind of line ending", () => {
    expect(readPairs("Created demo login.\r\nDEMO_EMAIL=demo@example.test\r\nDEMO_PASSWORD=a=b-c\n")).toEqual({
      DEMO_EMAIL: "demo@example.test",
      DEMO_PASSWORD: "a=b-c",
    });
  });

  it("forwards only Stripe test-mode billing vars to the local Worker", () => {
    expect(stripeTestEnvLines({})).toBe("");
    // A live key under the production name is never read.
    expect(stripeTestEnvLines({ STRIPE_SECRET_KEY: "sk_live_made-up" })).toBe("");
    expect(() => stripeTestEnvLines({ STRIPE_TEST_SECRET_KEY: "sk_live_made-up" })).toThrow(/test-mode/);
    expect(
      stripeTestEnvLines({
        STRIPE_TEST_SECRET_KEY: "sk_test_made-up",
        STRIPE_TEST_WEBHOOK_SECRET: "whsec_made-up",
        STRIPE_TEST_PRICE_MONTHLY: "price_made-up",
      }),
    ).toBe("STRIPE_SECRET_KEY=sk_test_made-up\nSTRIPE_WEBHOOK_SECRET=whsec_made-up\nSTRIPE_PRICE_MONTHLY=price_made-up\n");
  });
});

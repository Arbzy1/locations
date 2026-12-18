import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EV_NETWORK_TABLE } from "@locations/brim/shared/tariffs/table.js";

const networksJsonPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../../data/brim/tariffs/networks.json",
);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function assertValidIsoDate(value: string, label: string) {
  expect(ISO_DATE_RE.test(value), `${label} format`).toBe(true);
  const ms = Date.parse(`${value}T00:00:00Z`);
  expect(Number.isFinite(ms), `${label} finite`).toBe(true);
  expect(new Date(ms).toISOString().slice(0, 10), `${label} calendar`).toBe(value);
}

describe("EV network table sync", () => {
  it("keeps EV_NETWORK_TABLE and data/brim/tariffs/networks.json in exact sync with major UK networks", () => {
    const parsed = JSON.parse(readFileSync(networksJsonPath, "utf8")) as typeof EV_NETWORK_TABLE;
    expect(parsed).toEqual(EV_NETWORK_TABLE);
    for (const requiredId of [
      "gridserve",
      "fastned",
      "mfg-ev-power",
      "chargeplace-scotland",
      "mer",
      "instavolt",
      "ionity",
      "osprey",
    ]) {
      expect(EV_NETWORK_TABLE.networks.some((n) => n.id === requiredId), requiredId).toBe(true);
    }
  });

  it("carries valid verified_on dates and https source_url metadata on fallbacks and every network", () => {
    assertValidIsoDate(EV_NETWORK_TABLE.verified_on, "table.verified_on");
    assertValidIsoDate(EV_NETWORK_TABLE.fallbacks.home.verified_on, "fallbacks.home.verified_on");
    assertValidIsoDate(EV_NETWORK_TABLE.fallbacks.public.verified_on, "fallbacks.public.verified_on");
    expect(EV_NETWORK_TABLE.fallbacks.home.source_url).toMatch(/^https:\/\//);
    expect(EV_NETWORK_TABLE.fallbacks.public.source_url).toMatch(/^https:\/\//);

    for (const network of EV_NETWORK_TABLE.networks) {
      assertValidIsoDate(network.verified_on, `${network.id}.verified_on`);
      expect(network.source_url, `${network.id}.source_url`).toMatch(/^https:\/\//);
      expect(network.pencePerKwh, `${network.id}.pencePerKwh`).toBeGreaterThan(0);
    }
  });
});

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  collectReferenceEntries,
  daysBetween,
  evaluateEntries,
  isIsoDate,
  renderMarkdownReport,
} from "../../../../scripts/brim/check-reference-data.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../../..");

describe("brim check-reference-data", () => {
  it("validates ISO calendar dates and UTC day diffs", () => {
    expect(isIsoDate("2026-11-24")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("not-a-date")).toBe(false);
    expect(daysBetween("2026-11-24", "2026-12-18")).toBe(24);
  });

  it("collects all zones, tolls, tariffs, vca, emissions, and hmrc reference entries", async () => {
    const entries = await collectReferenceEntries(root);
    const counts = entries.reduce<Record<string, number>>((acc, e) => {
      acc[e.kind] = (acc[e.kind] ?? 0) + 1;
      return acc;
    }, {});

    expect(counts.zone).toBe(13);
    expect(counts.toll).toBe(10);
    expect(counts.tariff).toBeGreaterThanOrEqual(10);
    expect(counts.vca).toBe(1);
    expect(counts.emissions).toBe(1);
    expect(counts.hmrc).toBe(1);
  });

  it("detects stale dates and live URL findings using mocked fetch without em dashes", async () => {
    const entries = await collectReferenceEntries(root);
    const mockedFetch = async (url: string) => {
      if (url.includes("greenhouse-gas-reporting-conversion-factors-2026")) {
        return new Response("2026 factors", { status: 200 });
      }
      if (url.includes("dart-charge")) {
        return new Response("Not found", { status: 404 });
      }
      return new Response("45p per business mile, 25p after 10,000 miles", { status: 200 });
    };

    const summary = await evaluateEntries(entries, {
      today: "2026-12-18",
      fetch: true,
      fetchImpl: mockedFetch as typeof globalThis.fetch,
    });

    const dart = summary.results.find((r) => r.item === "dart-charge");
    expect(dart?.hasFinding).toBe(true);
    expect(dart?.difference).toContain("HTTP 404");

    const emissions = summary.results.find((r) => r.kind === "emissions");
    expect(emissions?.hasFinding).toBe(true);
    expect(emissions?.difference).toContain("2026");

    const staleSummary = await evaluateEntries(entries, {
      today: "2027-08-01",
      fetch: false,
    });
    expect(staleSummary.staleCount).toBeGreaterThan(0);

    const md = renderMarkdownReport(summary, {
      extraChecks: [{ name: "brim:verify-zones", ok: true, output: "23 features ok" }],
    });
    expect(md).toContain("| File | Item | Source URL | Last Verified | Status | Difference |");
    expect(md).toContain("dart-charge");
    expect(md).not.toContain("\u2014");
  });
});

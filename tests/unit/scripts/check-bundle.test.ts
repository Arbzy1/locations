import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { evaluateBundle, parseIndexHtml } from "../../../scripts/check-bundle.mjs";

const tempDirs: string[] = [];

function makeDist({
  entryJs = "console.log('entry');",
  maplibreJs = "console.log('maplibre');",
  extraChunks = {},
  preloads = ["react-abc.js"],
}: {
  entryJs?: string;
  maplibreJs?: string;
  extraChunks?: Record<string, string>;
  preloads?: string[];
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), "loc-bundle-test-"));
  tempDirs.push(dir);
  const assets = join(dir, "assets");
  mkdirSync(assets, { recursive: true });
  writeFileSync(join(assets, "index-111.js"), entryJs);
  writeFileSync(join(assets, "index-111.css"), "body{color:red}");
  writeFileSync(join(assets, "maplibre-222.js"), maplibreJs);
  writeFileSync(join(assets, "react-abc.js"), "console.log('react');");
  for (const [name, content] of Object.entries(extraChunks)) {
    writeFileSync(join(assets, name), content);
  }
  const preloadTags = preloads
    .map((file) => `<link rel="modulepreload" crossorigin href="/assets/${file}">`)
    .join("\n");
  writeFileSync(
    join(dir, "index.html"),
    `<!doctype html><html><head>
      <script type="module" crossorigin src="/assets/index-111.js"></script>
      ${preloadTags}
      <link rel="stylesheet" crossorigin href="/assets/index-111.css">
    </head><body></body></html>`,
  );
  return dir;
}

const TIGHT_BUDGET = {
  entryJsGzipBytes: 500,
  entryCssGzipBytes: 500,
  initialPreloadJsGzipBytes: 1000,
  maplibreGzipBytes: 500,
  maxModulepreloads: 3,
  forbiddenModulepreloads: ["recharts", "InsightsView", "maplibre"],
};

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("check-bundle", () => {
  it("parses entry scripts, modulepreloads, and stylesheets from index.html", () => {
    const parsed = parseIndexHtml(`
      <script type="module" crossorigin src="/assets/index-abc.js"></script>
      <link rel="modulepreload" crossorigin href="/assets/react-123.js">
      <link rel="stylesheet" crossorigin href="/assets/index-xyz.css">
    `);
    expect(parsed.entryScripts).toEqual(["index-abc.js"]);
    expect(parsed.modulepreloads).toEqual(["react-123.js"]);
    expect(parsed.stylesheets).toEqual(["index-xyz.css"]);
  });

  it("passes when chunks and modulepreloads stay inside budget", () => {
    const dist = makeDist();
    const res = evaluateBundle(dist, TIGHT_BUDGET);
    expect(res.ok).toBe(true);
    expect(res.failures).toEqual([]);
    expect(res.report).toContain("Entry JS (index-111.js)");
  });

  it("fails when the entry chunk exceeds budget", () => {
    // High-entropy random-looking incompressible payload exceeds 500 B gzip.
    const big = Array.from({ length: 1200 }, (_, i) => `v${i}=${(i * 7919) % 100003};`).join("");
    const dist = makeDist({ entryJs: big });
    const res = evaluateBundle(dist, TIGHT_BUDGET);
    expect(res.ok).toBe(false);
    expect(res.failures.some((msg) => msg.includes("Entry JS index-111.js"))).toBe(true);
  });

  it("fails when a lazy view or recharts leaks into modulepreloads", () => {
    const dist = makeDist({
      extraChunks: { "InsightsView-999.js": "console.log('chart');" },
      preloads: ["react-abc.js", "InsightsView-999.js"],
    });
    const res = evaluateBundle(dist, TIGHT_BUDGET);
    expect(res.ok).toBe(false);
    expect(res.failures.some((msg) => msg.includes("InsightsView-999.js"))).toBe(true);
  });

  it("fails when an initial preloaded chunk bundles recharts code", () => {
    const dist = makeDist({
      extraChunks: { "vendor-999.js": "export const lib = 'recharts';" },
      preloads: ["react-abc.js", "vendor-999.js"],
    });
    const res = evaluateBundle(dist, TIGHT_BUDGET);
    expect(res.ok).toBe(false);
    expect(res.failures.some((msg) => msg.includes("recharts"))).toBe(true);
  });
});

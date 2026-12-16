#!/usr/bin/env node
/**
 * Print a table of built web chunk sizes (raw + gzip) and fail if any budget
 * in `scripts/bundle-budget.mjs` is exceeded or a lazy view leaks into
 * `apps/web/dist/index.html` modulepreloads.
 *
 *   npm run build:web && npm run check:bundle
 */
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { BUNDLE_BUDGET } from "./bundle-budget.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/** @param {number} bytes */
export function formatBytes(bytes) {
  return `${(bytes / 1024).toFixed(2)} KiB`;
}

/** @param {string} html */
export function parseIndexHtml(html) {
  const entryScripts = [...html.matchAll(/<script[^>]+type=["']module["'][^>]+src=["']([^"']+)["']/gi)].map((m) =>
    basename(m[1]),
  );
  const modulepreloads = [...html.matchAll(/<link[^>]+rel=["']modulepreload["'][^>]+href=["']([^"']+)["']/gi)].map(
    (m) => basename(m[1]),
  );
  const stylesheets = [...html.matchAll(/<link[^>]+rel=["']stylesheet["'][^>]+href=["']([^"']+)["']/gi)].map((m) =>
    basename(m[1]),
  );
  return { entryScripts, modulepreloads, stylesheets };
}

/**
 * Inspect a built `dist/` directory against `budget`.
 * @param {string} distDir
 * @param {typeof BUNDLE_BUDGET} [budget]
 */
export function evaluateBundle(distDir, budget = BUNDLE_BUDGET) {
  const indexPath = join(distDir, "index.html");
  const assetsDir = join(distDir, "assets");
  if (!existsSync(indexPath) || !existsSync(assetsDir)) {
    throw new Error(`Built web assets not found in ${distDir}. Run "npm run build:web" first.`);
  }

  const html = readFileSync(indexPath, "utf8");
  const { entryScripts, modulepreloads, stylesheets } = parseIndexHtml(html);

  const assetFiles = readdirSync(assetsDir).filter((file) => /\.(js|css)$/i.test(file));
  const chunks = assetFiles
    .map((file) => {
      const buf = readFileSync(join(assetsDir, file));
      return {
        file,
        rawBytes: buf.length,
        gzipBytes: gzipSync(buf, { level: 9 }).length,
        preloaded: entryScripts.includes(file) || modulepreloads.includes(file),
        contentLower: file.endsWith(".js") ? buf.toString("utf8").toLowerCase() : "",
      };
    })
    .sort((a, b) => b.gzipBytes - a.gzipBytes);

  const byFile = new Map(chunks.map((c) => [c.file, c]));
  const failures = [];

  const entryJsFile = entryScripts.find((f) => /^index-.*\.js$/i.test(f)) ?? entryScripts[0];
  const entryJs = entryJsFile ? byFile.get(entryJsFile) : undefined;
  if (!entryJs) {
    failures.push("Entry JS chunk not found in index.html.");
  } else if (entryJs.gzipBytes > budget.entryJsGzipBytes) {
    failures.push(
      `Entry JS ${entryJs.file} is ${formatBytes(entryJs.gzipBytes)} gzip (budget ${formatBytes(budget.entryJsGzipBytes)}).`,
    );
  }

  const entryCssFile = stylesheets.find((f) => /^index-.*\.css$/i.test(f)) ?? stylesheets[0];
  const entryCss = entryCssFile ? byFile.get(entryCssFile) : undefined;
  if (entryCss && entryCss.gzipBytes > budget.entryCssGzipBytes) {
    failures.push(
      `Entry CSS ${entryCss.file} is ${formatBytes(entryCss.gzipBytes)} gzip (budget ${formatBytes(budget.entryCssGzipBytes)}).`,
    );
  }

  const initialJsFiles = [...new Set([...entryScripts, ...modulepreloads])];
  const initialPreloadJsGzipBytes = initialJsFiles.reduce((sum, file) => sum + (byFile.get(file)?.gzipBytes ?? 0), 0);
  if (initialPreloadJsGzipBytes > budget.initialPreloadJsGzipBytes) {
    failures.push(
      `Initial JS (entry + ${modulepreloads.length} modulepreloads) is ${formatBytes(initialPreloadJsGzipBytes)} gzip (budget ${formatBytes(budget.initialPreloadJsGzipBytes)}).`,
    );
  }

  const maplibre = chunks.find((c) => /^maplibre-.*\.js$/i.test(c.file));
  if (!maplibre) {
    failures.push("Expected maplibre chunk in dist/assets.");
  } else if (maplibre.gzipBytes > budget.maplibreGzipBytes) {
    failures.push(
      `MapLibre chunk ${maplibre.file} is ${formatBytes(maplibre.gzipBytes)} gzip (budget ${formatBytes(budget.maplibreGzipBytes)}).`,
    );
  }

  if (modulepreloads.length > budget.maxModulepreloads) {
    failures.push(
      `index.html has ${modulepreloads.length} modulepreload links (budget ${budget.maxModulepreloads}): ${modulepreloads.join(", ")}`,
    );
  }

  for (const preload of modulepreloads) {
    const matched = budget.forbiddenModulepreloads.find((pattern) =>
      preload.toLowerCase().includes(pattern.toLowerCase()),
    );
    if (matched) {
      failures.push(`Lazy chunk "${preload}" must not be modulepreloaded in index.html (matched "${matched}").`);
    }
  }

  for (const file of initialJsFiles) {
    const chunk = byFile.get(file);
    if (chunk && chunk.contentLower.includes("recharts")) {
      failures.push(`Initial chunk "${file}" contains "recharts" code; keep recharts lazy-loaded.`);
    }
  }

  const summaryRows = [
    "| Asset / Metric | Actual (gzip) | Budget | Status |",
    "| --- | ---: | ---: | --- |",
    `| Entry JS (${entryJs?.file ?? "missing"}) | ${entryJs ? formatBytes(entryJs.gzipBytes) : "missing"} | ${formatBytes(budget.entryJsGzipBytes)} | ${entryJs && entryJs.gzipBytes <= budget.entryJsGzipBytes ? "ok" : "FAIL"} |`,
    `| Entry CSS (${entryCss?.file ?? "none"}) | ${entryCss ? formatBytes(entryCss.gzipBytes) : "n/a"} | ${formatBytes(budget.entryCssGzipBytes)} | ${!entryCss || entryCss.gzipBytes <= budget.entryCssGzipBytes ? "ok" : "FAIL"} |`,
    `| Initial JS (${initialJsFiles.length} files) | ${formatBytes(initialPreloadJsGzipBytes)} | ${formatBytes(budget.initialPreloadJsGzipBytes)} | ${initialPreloadJsGzipBytes <= budget.initialPreloadJsGzipBytes ? "ok" : "FAIL"} |`,
    `| MapLibre (${maplibre?.file ?? "missing"}) | ${maplibre ? formatBytes(maplibre.gzipBytes) : "missing"} | ${formatBytes(budget.maplibreGzipBytes)} | ${maplibre && maplibre.gzipBytes <= budget.maplibreGzipBytes ? "ok" : "FAIL"} |`,
    `| Modulepreloads | ${modulepreloads.length} | ${budget.maxModulepreloads} | ${modulepreloads.length <= budget.maxModulepreloads ? "ok" : "FAIL"} |`,
  ];

  const topChunks = chunks
    .slice(0, 15)
    .map(
      (c) =>
        `  ${c.file.padEnd(36)} ${formatBytes(c.rawBytes).padStart(10)} raw  ${formatBytes(c.gzipBytes).padStart(10)} gzip${c.preloaded ? "  [preload]" : ""}`,
    );

  const report = [
    ...summaryRows,
    "",
    `Modulepreloads (${modulepreloads.length}): ${modulepreloads.join(", ") || "none"}`,
    "",
    "Top chunks by gzip size:",
    ...topChunks,
  ].join("\n");

  return { ok: failures.length === 0, failures, report, summaryMarkdown: summaryRows.join("\n") };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const distDir = join(ROOT, "apps/web/dist");
  const result = evaluateBundle(distDir);
  console.log(result.report);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Web bundle budget\n\n${result.summaryMarkdown}\n`);
  }
  if (!result.ok) {
    console.error("\ncheck:bundle failed:\n");
    for (const err of result.failures) console.error(`  - ${err}`);
    console.error("\nSee scripts/bundle-budget.mjs and AGENTS.md for how to fix or intentionally raise a budget.");
    process.exit(1);
  }
  console.log("\ncheck:bundle ok");
}

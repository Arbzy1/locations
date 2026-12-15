#!/usr/bin/env node
/**
 * Run every test that needs no database, with coverage, and fail if the total drops below
 * the floor in vitest.config.ts. The browsable report is reports/coverage/index.html.
 *
 *   npm run test:coverage
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderCoverage } from "./coverage-summary.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const summaryPath = join(root, "reports/coverage/coverage-summary.json");
// So a failed run cannot print the numbers of the run before it.
rmSync(summaryPath, { force: true });

const projects = ["unit", "web-dom", "integration", "admin", "security"];
const result = spawnSync(
  "npx",
  ["vitest", "run", "--coverage", ...projects.flatMap((name) => ["--project", name])],
  { cwd: root, stdio: "inherit", shell: process.platform === "win32" },
);

if (existsSync(summaryPath)) {
  const table = renderCoverage(JSON.parse(readFileSync(summaryPath, "utf8")));
  console.log(`\n${table}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Test coverage\n\n${table}\n`);
}
process.exit(result.status ?? 1);

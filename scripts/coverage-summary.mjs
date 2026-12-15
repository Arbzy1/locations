/**
 * Group an istanbul coverage-summary.json by package and render it as a markdown table.
 * Used by scripts/test-coverage.mjs.
 */
export const PACKAGES = ["apps/api/src", "packages/db/src", "packages/brim/src", "apps/web/src/lib"];
const METRICS = ["lines", "statements", "functions", "branches"];

/** @param {Record<string, any>} summary keys are absolute file paths, plus "total" */
export function groupByPackage(summary, packages = PACKAGES) {
  return packages.map((name) => {
    const row = { name, files: 0 };
    for (const metric of METRICS) row[metric] = { total: 0, covered: 0 };
    for (const [file, data] of Object.entries(summary)) {
      if (!file.replace(/\\/g, "/").includes(`/${name}/`)) continue;
      row.files += 1;
      for (const metric of METRICS) {
        row[metric].total += data[metric].total;
        row[metric].covered += data[metric].covered;
      }
    }
    return row;
  });
}

const pct = ({ total, covered }) => (total === 0 ? "-" : `${((covered / total) * 100).toFixed(1)}%`);

export function renderCoverage(summary) {
  const cells = (row) => METRICS.map((metric) => pct(row[metric])).join(" | ");
  return [
    "| Package | Files | Lines | Statements | Functions | Branches |",
    "|---|---|---|---|---|---|",
    ...groupByPackage(summary).map((row) => `| \`${row.name}\` | ${row.files} | ${cells(row)} |`),
    `| **Total** | ${Object.keys(summary).length - 1} | ${cells(summary.total)} |`,
  ].join("\n");
}

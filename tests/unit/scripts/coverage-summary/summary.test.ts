import { describe, expect, it } from "vitest";
import { groupByPackage, renderCoverage } from "../../../../scripts/coverage-summary.mjs";

const file = (covered: number, total: number) => ({
  lines: { total, covered },
  statements: { total, covered },
  functions: { total, covered },
  branches: { total: 0, covered: 0 },
});

const summary = {
  total: file(5, 20),
  "C:\\repo\\apps\\api\\src\\a.ts": file(1, 10),
  "/repo/apps/api/src/nested/b.ts": file(4, 10),
};

describe("coverage summary", () => {
  it("adds up files per package, on Windows and Linux paths", () => {
    const [api, db] = groupByPackage(summary);
    expect(api).toMatchObject({ name: "apps/api/src", files: 2, lines: { total: 20, covered: 5 } });
    expect(db.files).toBe(0);
  });

  it("renders percentages, and a dash when there is nothing to cover", () => {
    const table = renderCoverage(summary);
    expect(table).toContain("| `apps/api/src` | 2 | 25.0% | 25.0% | 25.0% | - |");
    expect(table).toContain("| **Total** | 2 | 25.0% |");
  });
});

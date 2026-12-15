import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

describe("documentation", () => {
  it("only links to files that exist", () => {
    const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "*.md"], { encoding: "utf8" })
      .split("\n")
      // The Copilot file is generated from AGENTS.md, whose links start at the root.
      .filter((f) => f && !f.startsWith(".github/copilot") && existsSync(f));
    const broken = files.flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/\]\(([^)\s]+)\)/g)]
        .map((m) => m[1].split("#")[0])
        .filter((href) => href && !/^[a-z]+:|^\//i.test(href))
        .filter((href) => !existsSync(join(dirname(file), decodeURIComponent(href))))
        .map((href) => `${file}: ${href}`),
    );
    expect(broken).toEqual([]);
  });
});

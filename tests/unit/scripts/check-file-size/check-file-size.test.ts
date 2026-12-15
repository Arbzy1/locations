import { describe, expect, it } from "vitest";
import { ALLOWED, LIMIT_BYTES, findOversized } from "../../../../scripts/check-file-size.mjs";

const big = LIMIT_BYTES + 1;

describe("findOversized", () => {
  it("passes files up to the limit and reports larger ones", () => {
    expect(
      findOversized([
        { path: "a.png", bytes: LIMIT_BYTES },
        { path: "b.png", bytes: big },
      ]),
    ).toEqual([{ path: "b.png", bytes: big }]);
  });

  it("allows listed files and folders, but not lookalike names", () => {
    const allowed = [{ path: "data/sample.json" }, { path: "tiles/" }];
    const files = ["data/sample.json", "tiles/1/2.json", "data/sample.json.bak", "other/tiles/1.json"].map(
      (path) => ({ path, bytes: big }),
    );
    expect(findOversized(files, allowed).map((f) => f.path)).toEqual(["data/sample.json.bak", "other/tiles/1.json"]);
  });

  it("gives a reason for every allowed path", () => {
    for (const entry of ALLOWED) expect(entry.reason.length).toBeGreaterThan(10);
  });
});

import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const source = readFileSync("apps/web/public/recover.js", "utf8");

/** Runs recover.js as one page load. `saved` is the tab's session storage, kept between loads. */
function pageLoad(saved: Map<string, string>, now: number, blocked = false) {
  const root = { firstChild: null, textContent: "", style: {} };
  const reloads: number[] = [];
  const handlers = new Map<string, (event: unknown) => void>();
  runInNewContext(source, {
    Date: { now: () => now },
    document: {
      getElementById: () => root,
      documentElement: { getAttribute: () => "dark" },
      body: { style: {} },
    },
    addEventListener: (type: string, handler: (event: unknown) => void) => handlers.set(type, handler),
    location: { reload: () => undefined },
    setTimeout: (_run: () => void, wait: number) => reloads.push(wait),
    sessionStorage: {
      getItem: (key: string) => {
        if (blocked) throw new Error("blocked");
        return saved.get(key) ?? null;
      },
      setItem: (key: string, value: string) => void saved.set(key, value),
    },
  });
  return { root, reloads, fire: (type: string, event: unknown = {}) => handlers.get(type)!(event) };
}

const missingMain = { target: { tagName: "SCRIPT", type: "module" } };

describe("recovering from a missing script", () => {
  it("reloads once per page load, waits longer each time, then stops", () => {
    const saved = new Map<string, string>();
    const waits = [0, 1, 2, 3, 4, 5].map((i) => {
      const page = pageLoad(saved, 1_000_000 + i * 1000);
      page.fire("error", missingMain);
      page.fire("vite:preloadError");
      return page.reloads;
    });
    expect(waits).toEqual([[0], [5000], [10000], [20000], [20000], []]);
    const later = pageLoad(saved, 2_000_000);
    later.fire("vite:preloadError");
    expect(later.reloads).toEqual([0]);
    expect(later.root.textContent).toContain("latest version");
  });

  it("ignores other errors, and never reloads when tries can't be counted", () => {
    const page = pageLoad(new Map(), 1_000_000);
    page.fire("error", { target: { tagName: "IMG" } });
    page.fire("error", { message: "a bug in the app" });
    expect(page.reloads).toEqual([]);
    expect(page.root.textContent).toBe("");
    page.fire("error", { target: { tagName: "LINK", rel: "stylesheet" } });
    expect(page.reloads).toEqual([0]);
    const blocked = pageLoad(new Map(), 1_000_000, true);
    blocked.fire("error", missingMain);
    expect(blocked.reloads).toEqual([]);
  });
});

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  COLOUR_MOODS,
  DEFAULT_MOOD_ID,
  getMood,
  isMoodId,
  moodStyleSheet,
  resolveMoodId,
  shuffleMoodId,
} from "@locations/web/lib/theme/moods";

describe("colour moods", () => {
  it("ships 30 unique ids with light and dark tokens", () => {
    expect(COLOUR_MOODS).toHaveLength(30);
    const ids = COLOUR_MOODS.map((mood) => mood.id);
    expect(new Set(ids).size).toBe(30);
    for (const mood of COLOUR_MOODS) {
      expect(mood.name.length).toBeGreaterThan(3);
      expect(mood.blurb.length).toBeGreaterThan(8);
      expect(mood.dark.bg).toMatch(/^#/);
      expect(mood.light.bg).toMatch(/^#/);
      expect(mood.dark.accent).toMatch(/^#/);
      expect(mood.light.accent).toMatch(/^#/);
      expect(mood.dark.visit).toMatch(/^#/);
      expect(mood.light.visit).toMatch(/^#/);
    }
  });

  it("keeps the default mood on the current GitHub-blue tokens", () => {
    const mood = getMood(DEFAULT_MOOD_ID);
    expect(mood.id).toBe("unsolicited-linkedin-advice");
    expect(mood.dark.bg).toBe("#0d1117");
    expect(mood.dark.accent).toBe("#58a6ff");
    expect(mood.dark.visit).toBe("#bc8cff");
    expect(mood.light.bg).toBe("#f6f8fa");
    expect(mood.light.accent).toBe("#0969da");
    expect(mood.light.visit).toBe("#8250df");
  });

  it("falls back to the default for unknown storage", () => {
    expect(resolveMoodId(null)).toBe(DEFAULT_MOOD_ID);
    expect(resolveMoodId("not-a-mood")).toBe(DEFAULT_MOOD_ID);
    expect(isMoodId("hotdog-stand-energy")).toBe(true);
    expect(isMoodId("not-a-mood")).toBe(false);
  });

  it("shuffles to a different valid mood", () => {
    const next = shuffleMoodId(DEFAULT_MOOD_ID);
    expect(next).not.toBe(DEFAULT_MOOD_ID);
    expect(isMoodId(next)).toBe(true);
  });

  it("emits dark and light CSS for every mood id", () => {
    const css = moodStyleSheet();
    for (const mood of COLOUR_MOODS) {
      expect(css).toContain(`[data-theme="dark"][data-mood="${mood.id}"]`);
      expect(css).toContain(`[data-theme="light"][data-mood="${mood.id}"]`);
    }
  });
});

describe("error and warning colours", () => {
  const css = readFileSync(new URL("../../../../apps/web/src/index.css", import.meta.url), "utf8");
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const luminance = (c: number[]) => {
    const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: number[], b: number[]) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  it.each(["dark", "light"] as const)("read at 4.5:1 on every mood in %s", (mode) => {
    const block = css.slice(css.indexOf(`[data-theme="${mode}"] {`));
    const faint: string[] = [];
    for (const token of ["destructive", "warning"]) {
      const colour = rgb(new RegExp(`--${token}: (#[0-9a-f]{6});`).exec(block)![1]);
      for (const mood of COLOUR_MOODS) {
        for (const behind of [rgb(mood[mode].bg), rgb(mood[mode].surface)]) {
          // Boxed notes sit on a 10% tint of their own colour.
          const tint = colour.map((v, i) => v * 0.1 + behind[i] * 0.9);
          const worst = Math.min(contrast(colour, behind), contrast(colour, tint));
          if (worst < 4.5) faint.push(`${token} on ${mood.id}: ${worst.toFixed(2)}`);
        }
      }
    }
    expect(faint).toEqual([]);
  });

  it("the train colour is never used for an error", () => {
    // Real uses: the train's own colour, a heat icon, and a downward trend.
    const allowed = ["PlaceActions.tsx", "HotspotsView.tsx", "RangeInsightsCard.tsx"];
    const src = fileURLToPath(new URL("../../../../apps/web/src", import.meta.url));
    const bad = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".tsx") && !allowed.some((a) => f.endsWith(a)))
      .filter((f) => /\b(text|bg|border)-train\b/.test(readFileSync(join(src, f), "utf8")));
    expect(bad, "use InlineNote, text-destructive or text-warning").toEqual([]);
  });
});

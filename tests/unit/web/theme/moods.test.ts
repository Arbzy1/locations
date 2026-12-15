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
  type MoodTokens,
} from "@locations/web/lib/theme/moods";
import { contrast, mix, rgb } from "@tests/helpers/contrast";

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
    expect(mood.light.accent).toBe("#0968d8");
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

describe("mood contrast", () => {
  /** Every token is used for words somewhere, the travel modes included, so all of them need 4.5:1. */
  const PAIRS: [keyof MoodTokens, (keyof MoodTokens)[]][] = [
    ["text", ["bg", "surface", "surfaceHover"]],
    ["textMuted", ["bg", "surface", "surfaceHover"]],
    ["accent", ["bg", "surface", "surfaceHover"]],
    ["onAccent", ["accent"]],
    ...(["walk", "car", "bus", "train", "cycle", "fly", "visit"] as const).map(
      (mode): [keyof MoodTokens, (keyof MoodTokens)[]] => [mode, ["bg", "surface"]],
    ),
  ];

  it.each(["dark", "light"] as const)("reads at 4.5:1 in every mood in %s", (mode) => {
    const faint: string[] = [];
    const lowest: Record<string, string> = {};
    for (const [token, backgrounds] of PAIRS) {
      let min = Infinity;
      for (const mood of COLOUR_MOODS) {
        for (const behind of backgrounds) {
          const ratio = contrast(rgb(mood[mode][token]), rgb(mood[mode][behind]));
          if (ratio < 4.5) faint.push(`${mood.id}: ${token} on ${behind} is ${ratio.toFixed(2)}`);
          if (ratio < min) [min, lowest[token]] = [ratio, `${ratio.toFixed(2)} (${mood.id})`];
        }
      }
    }
    console.info(`Lowest contrast per token, ${mode}:`, lowest);
    expect(faint).toEqual([]);
  });

  it.each(["dark", "light"] as const)("the -strong colours read on a tint of their own colour in %s", (mode) => {
    const css = readFileSync(new URL("../../../../apps/web/src/index.css", import.meta.url), "utf8");
    const faint: string[] = [];
    for (const token of ["accent", "visit", "walk", "bus"] as const) {
      const share = Number(new RegExp(`--${token}-strong: color-mix\\(in srgb, var\\(--${token}\\) (\\d+)%, var\\(--text\\)\\)`).exec(css)![1]) / 100;
      for (const mood of COLOUR_MOODS) {
        const plain = rgb(mood[mode][token]);
        for (const behind of [rgb(mood[mode].bg), rgb(mood[mode].surface)]) {
          const ratio = contrast(mix(plain, rgb(mood[mode].text), share), mix(plain, behind, 0.2));
          if (ratio < 4.5) faint.push(`${token} on ${mood.id}: ${ratio.toFixed(2)}`);
        }
      }
    }
    expect(faint).toEqual([]);
  });

  it("moods.css matches moods.ts (npm run test:unit -- moods -u rewrites it)", async () => {
    const css = `/* Generated from moods.ts. Do not edit by hand. */\n${moodStyleSheet()}\n`;
    await expect(css).toMatchFileSnapshot("../../../../apps/web/src/lib/theme/moods.css");
  });
});

describe("colours that stay the same in every mood", () => {
  const css = readFileSync(new URL("../../../../apps/web/src/index.css", import.meta.url), "utf8");
  it.each(["dark", "light"] as const)("read at 4.5:1 on every mood in %s", (mode) => {
    const block = css.slice(css.indexOf(`[data-theme="${mode}"] {`));
    const faint: string[] = [];
    const modes = [...block.slice(0, block.indexOf("}")).matchAll(/--(mode-[a-z]+):/g)].map((m) => m[1]);
    expect(modes).toHaveLength(8);
    for (const token of ["destructive", "warning", ...modes]) {
      const colour = rgb(new RegExp(`--${token}: (#[0-9a-f]{6});`).exec(block)![1]);
      for (const mood of COLOUR_MOODS) {
        for (const behind of [rgb(mood[mode].bg), rgb(mood[mode].surface)]) {
          // Boxed notes and mode chips sit on a tint of their own colour, 13% at most.
          const tint = mix(colour, behind, 0.13);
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

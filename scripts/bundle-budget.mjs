/**
 * Production web bundle budgets (gzipped bytes unless noted).
 *
 * Baseline measured on 2026-12-16 via `npm run build:web` (`apps/web/dist`):
 *   - Entry JS (`index-*.js`):            81,833 B gzip
 *   - Entry CSS (`index-*.css`):          18,213 B gzip
 *   - Initial JS (entry + 7 preloads):   215,552 B gzip
 *   - MapLibre (`maplibre-*.js`):        300,404 B gzip
 *   - `index.html` modulepreload links:        7
 *
 * Each limit leaves ~10-16% headroom for routine bugfixes while failing the build
 * if a lazy library (such as `recharts` or `maplibre`) or large dependency leaks
 * onto the initial entry path.
 *
 * How to raise a budget on purpose:
 *   1. Confirm the growth is intentional (e.g. a real feature on the entry path,
 *      not an accidental static import that should be `lazy()`).
 *   2. Run `npm run build:web && npm run check:bundle` to observe the new gzipped sizes.
 *   3. Update the relevant number and baseline comment in this file, and explain why
 *      in the pull request description.
 */
export const BUNDLE_BUDGET = {
  // Max gzipped bytes for the main entry script (`index-*.js`).
  entryJsGzipBytes: 95_000,
  // Max gzipped bytes for the main entry stylesheet (`index-*.css`).
  entryCssGzipBytes: 24_000,
  // Max combined gzipped bytes for entry JS + all `<link rel="modulepreload">` scripts.
  initialPreloadJsGzipBytes: 245_000,
  // Max gzipped bytes for the lazy `maplibre-*.js` chunk.
  maplibreGzipBytes: 330_000,
  // Max `<link rel="modulepreload">` tags emitted in `apps/web/dist/index.html`.
  maxModulepreloads: 9,
  // Lazy chunk names (case-insensitive substrings) that must never appear in `index.html` modulepreloads.
  forbiddenModulepreloads: [
    "recharts",
    "InsightsView",
    "maplibre",
    "AdminShell",
    "YearReviewView",
    "VisitedWorldMap",
  ],
};

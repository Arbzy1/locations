# UI: shadcn + Motion

- Primitives: `apps/web/src/components/ui/`
- `cn()`: `apps/web/src/lib/utils.ts`
- Springs: `apps/web/src/lib/motion.ts`

Every interactive control needs hover, active, and release springs. MapLibre tile pan/zoom is exempt. `prefers-reduced-motion: reduce` drops scale bounce to opacity-only.

Theme tokens in `apps/web/src/index.css` feed both Tailwind (`bg-bg`) and shadcn (`bg-background`).

## Colours must stay readable

`tests/unit/web/theme/moods.test.ts` measures every colour mood in dark and light. When you add or change a mood in `lib/theme/moods.ts`:

1. Text, muted text and the accent need 4.5:1 on the background, the surface and the hover surface. `onAccent` needs 4.5:1 on the accent. The travel and stay colours need 4.5:1 on the background and surface, because they are used for words as well as shapes.
2. Run `npm run test:unit -- moods`. It prints the lowest ratio for each token and names each pair that fails. Darken the colour in light mode, or lighten it in dark mode, until it passes.
3. Run `npm run test:unit -- moods -u` to rewrite `moods.css` from `moods.ts`. A stale `moods.css` fails the same test.

The error, warning and `--mode-*` colours in `index.css` are the same in every mood, so they are measured against all of them, including on a 13% tint of themselves.

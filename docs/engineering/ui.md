# Building a screen

How to add or change a screen so it fits the rest. The rules themselves are in `AGENTS.md`; this is the order to work in.

## Steps

1. **Look for an existing piece first** in `apps/web/src/components/ui/`. The ones people most often rebuild by mistake:

   | You need | Use |
   |---|---|
   | Loading, empty or error message | `states.tsx`. Errors get a retry button |
   | "Are you sure?" | `alert-dialog.tsx`, never `window.confirm` |
   | A panel that slides up on a phone | `sheet.tsx`, or `MobilePanel` over a map |
   | A labelled box to type in | `eject-field.tsx` |
   | A short "done" message | `toast` from Sonner |

2. **Colour it with tokens** such as `bg-surface` and `text-text-muted`, never a hex code. For words on a tint of the same colour, use the `-strong` token: `bg-accent/15 text-accent-strong`.
3. **Make it move** with the springs in `apps/web/src/lib/motion.ts`. `useReducedMotion()` switches to a short fade. The map itself doesn't use springs.
4. **Label it.** Every control has a `title`. If it has visible words, let those be its name: an `aria-label` that says something else confuses voice control. Don't put a button inside a button.
5. **Size it for a thumb**: 44px or more, and text no smaller than `text-xs`.
6. **Combine class names** with `cn()` from `apps/web/src/lib/utils.ts`.

## Check it

1. `npm run lint:web` catches missing titles, tiny text and most keyboard problems.
2. Look at it at 390px and 1280px, in dark and light.
3. Use it with only the Tab, Enter and Escape keys. You should always see where you are.
4. If it's a new page, add it to `tests/e2e/46-a11y.spec.ts`.

## Colours must stay readable

`tests/unit/web/theme/moods.test.ts` measures every colour mood in dark and light. When you add or change a mood in `lib/theme/moods.ts`:

1. Text, muted text and the accent need 4.5:1 on the background, the surface and the hover surface. `onAccent` needs 4.5:1 on the accent. The travel and stay colours need 4.5:1 on the background and surface, because they are used for words as well as shapes.
2. Run `npm run test:unit -- moods`. It prints the lowest ratio for each token and names each pair that fails. Darken the colour in light mode, or lighten it in dark mode, until it passes.
3. Run `npm run test:unit -- moods -u` to rewrite `moods.css` from `moods.ts`. A stale `moods.css` fails the same test.

The error, warning and `--mode-*` colours in `index.css` are the same in every mood, so they are measured against all of them, including on a 13% tint of themselves.

# web

Two Vitest projects cover this tree:

| Kind | Files | Command | Environment |
| --- | --- | --- | --- |
| Helpers | `**/*.test.ts` | `npm run test:unit` | `node` |
| Components | `**/*.test.tsx` | `npm run test:dom` | `jsdom` + Testing Library |

Helper tests stay pure (format, hotspot ranking, app version). Component tests use [`tests/helpers/render.tsx`](../../helpers/render.tsx) (`renderWithProviders`) so Query, router, theme, and units providers are already mounted. Do not put Playwright specs here; those live under `tests/e2e/`.

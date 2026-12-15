# @locations/web

The React app: Vite, Tailwind 4, shadcn/ui, Motion and MapLibre.

Run it from the repository root, not from here:

```bash
npm run dev:all        # app on http://localhost:5173, API on http://localhost:8787
npm run lint:web
npm run test:unit      # logic
npm run test:dom       # components
npm run build:web      # writes apps/web/dist, which the Worker serves
```

| Folder in `src/` | What's there |
|---|---|
| `App.tsx`, `AuthedApp.tsx` | Public routes, then the signed-in app: navigation and lazy-loaded pages |
| `components/explorer`, `catalog` | Map, Day, Trips, Insights, Places and the smaller pages |
| `components/brim` | Journey cost |
| `components/ui` | Shared controls. Use these before writing a new one |
| `lib/` | Logic without React: import, map drawing, theme, photos |
| `hooks/` | Data loading, with TanStack Query |
| `config/` | Legal details and service providers |

The browser reads Timeline files and works out the statistics in a Web Worker (`lib/import`), because the server only gets 10 ms of CPU per request.

House rules for screens are in the [UI guide](../../docs/engineering/ui.md). New here? Start with [local setup](../../docs/engineering/local-setup.md).

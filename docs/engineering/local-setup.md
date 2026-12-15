# Local setup

There are two ways to run the app on your computer.

| | `npm run dev:local` | `npm run dev:all` |
|---|---|---|
| Database | A throwaway one in Docker | Your own on Neon |
| Accounts needed | None | Neon |
| Data | The demo | Yours |
| Reads `.env` and `.dev.vars` | Never | Yes |
| Best for | Trying the app, fixing code, running tests | Working with your own history |

## Without any accounts

You need [Node 22](https://nodejs.org), [Docker](https://docs.docker.com/get-started/get-docker/) (started), and on Windows [Git for Windows](https://git-scm.com/download/win).

```bash
git clone https://github.com/Arbzy1/locations.git
cd locations
npm install
npm run dev:local
```

The first start downloads about 1 GB of images. When you see `Ready on http://localhost:8787`, open <http://localhost:5173> and choose **Try the demo**.

- **Ctrl+C** stops the app. The database keeps running, so the next start is quicker.
- `npm run dev:local -- --stop` stops the database and deletes its data.
- Signing up needs an email to be sent, so it doesn't finish here. Use the demo.

To run the privacy and browser tests against it, see [testing](testing.md).

### Troubleshooting

| You see | Do this |
|---|---|
| `Docker is needed` | Start Docker Desktop and wait until it says it's running |
| `port is already allocated` or `443` | Something else uses port 443. Stop it (often IIS, Skype or another web server) and try again |
| `Port 5173 is already in use`, or 8787 | `npm run dev:kill` |
| `The database proxy did not come up` | Check that `nslookup db.localtest.me` says `127.0.0.1`. Some routers block this: use another DNS server, or add `127.0.0.1 api.localtest.me db.localtest.me` to your hosts file |
| A certificate error after 30 days | Delete `scripts/ci-db/.certs`, run `npm run dev:local -- --stop`, then start again |
| Pages load but the map is blank | The map background comes from OpenFreeMap, so it needs internet access |

## With your own Neon database

```bash
npm install
npm run setup:project
npm run dev:all
```

Day-to-day UI is **http://localhost:5173** (Vite HMR; `/api` proxies to 8787). Wrangler on **http://localhost:8787** is the API. It serves the last `apps/web/dist` if you have built one, or a stub that points you at :5173.

Magic links, Google OAuth, Stripe returns, and Playwright need the production SPA on :8787:

```bash
npm run dev:e2e
```

`dev:web` / `dev:api` still start a single workspace. `dev:api` writes a stub `apps/web/dist/index.html` when dist is missing so Wrangler can start.

Secrets live in per-environment files (all gitignored except `*.example`):

| Environment | Node / CLI | Wrangler (`wrangler dev`) |
|-------------|------------|---------------------------|
| Local | `.env` | `.dev.vars` |
| Staging | `.env.staging` | `.dev.vars.staging` |
| Production | `.env.production` | `.dev.vars.production` |

Helpers:

```bash
npm run env:merge                         # create/fill all three pairs from examples
npm run env:merge -- --env staging        # staging only
npm run env:sync -- --env staging         # copy secrets .env.staging → .dev.vars.staging
npm run secrets:generate                      # fill placeholder BETTER_AUTH_SECRET in all env pairs
npm run cf:sync:staging                       # upload .env.staging secrets to the Worker
npm run dev:kill                          # free leftover Vite / Wrangler / inspector ports
npm run auth:promote-admin -- you@email.com --env staging
npm run db:migrate:dev
npm run db:migrate:staging
```

See the root [README](../../README.md).

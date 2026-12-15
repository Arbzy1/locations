# Deploy

Named Wrangler environments isolate staging and production. Top-level `wrangler.toml` is for `wrangler dev` only (`locations-dev`). Never run a bare `wrangler deploy`.

| | Staging | Production |
|---|---|---|
| Worker | `locations-staging` | `locations` |
| URL | https://locations-staging.aden.website | https://locations.aden.website |
| R2 | `locations-uploads-staging` | `locations-uploads` |
| Queue | `locations-imports-staging` | `locations-imports` |
| Neon | separate `DATABASE_URL` secret | production `DATABASE_URL` |
| Stripe | test-mode keys + webhook to staging URL | live keys |
| CSP | `CSP_ENFORCE=true` | `CSP_ENFORCE=true` |

Push to `master` deploys staging. Production is a manual promote: run the **Deploy production** GitHub workflow on `master` (or `npm run deploy:prod` locally).

**Migrations are not part of any deploy.** Neither workflow nor `deploy:*` touches the database. Before deploying code that reads a new table or column, run `npm run db:migrate:prod` (and `db:migrate:staging`). Migrations are idempotent (`ADD ... IF NOT EXISTS`; the runner skips "already exists"), so running them again is safe. Deploying first leaves the new feature failing until they run.

## Cron triggers

The Workers free plan allows 5 cron triggers per account, shared with the account's other Workers. Each Locations Worker therefore has one trigger, `0 2,8,14,20 * * *`. Every tick runs the Journey cost data sync and housekeeping; the 08:00 UTC tick also runs history retention, and on the 1st of the month the recap email. Keep the trigger this sparse: every tick wakes the Neon compute for about 5 minutes, and the old 20-minute trigger on staging and production used up the Neon free plan's 100 CU-hours a month by itself. Any other cron expression, such as a manual run, also counts as "run the monthly jobs". Jobs run independently and log failures by `kind`. Do not add a second trigger without freeing one elsewhere: the deploy fails at the schedules step.

## First-run checklist

1. Create a Neon **staging** database (or branch). Do not reuse the production connection string.
2. Migrate each database:

   ```bash
   npm run db:migrate:staging
   npm run db:migrate:prod
   ```

   Fill `.env.staging` / `.env.production` first (`npm run env:merge`). Each file needs its own `DATABASE_URL`.

3. Cloudflare resources (same account as `wrangler.toml`): R2 `locations-uploads-staging`, queues `locations-imports-staging` and `locations-imports`. Production R2 `locations-uploads` already exists. Staging custom domain is `locations-staging.aden.website` (`custom_domain = true` in the staging env).
4. Put Worker secrets per env. Worker secrets stay on Cloudflare. Do not put `DATABASE_URL` in GitHub Actions.

   ```bash
   npm run secrets:generate -- --env staging
   npm run cf:sync:staging
   npm run secrets:generate -- --env production
   npm run cf:sync:prod
   ```

   Or `node scripts/cf-sync.mjs --dry-run` / `npm run cf:sync:dry` to list keys without uploading. Keys come from `.env*.example` minus plaintext `[vars]` in `wrangler.toml`. Blank and example placeholders are skipped (existing Cloudflare values stay). Secrets on the Worker that are no longer in that list are deleted. Use `--no-prune` to skip deletion.

   Staging Stripe: test-mode keys. Add a Stripe test webhook to `https://locations-staging.aden.website/api/billing/webhook`. Production keeps live keys and the existing live webhook.

   Optional map vars (`MAP_TILE_*`, `MAP_STYLE_*`, `MAP_CUSTOM_TILE_HOSTS`, `OSRM_BASE`, `GEOCODE_BASE`) can live in `[env.*.vars]` or as secrets.

5. Deploy staging and confirm health:

   ```bash
   npm run deploy:staging
   # GET https://locations-staging.aden.website/api/health
   ```

6. Deploy production once staging looks right:

   ```bash
   npm run deploy:prod
   ```

7. GitHub: add repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (`8507815ae44383c8d60535ea462f5124`). Enable the deploy workflows. Token needs Workers, R2, and Queues edit on this account.

Local CLI secrets: `.env` / `.dev.vars` (these also hold `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, so Wrangler commands run without `wrangler login`). Staging: `.env.staging` / `.dev.vars.staging`. Production: `.env.production` / `.dev.vars.production`. Wrangler named envs read `.dev.vars.<env>` during `wrangler dev --env …`.

## npm scripts

| Script | Command |
|--------|---------|
| `deploy:staging` | Build, then `wrangler deploy --env staging --secrets-file` from local env files |
| `deploy:prod` | Same for `--env production` |
| `deploy:both` | Build once, then staging, then production |
| `deploy:preview` | `wrangler versions upload --env staging --secrets-file` |
| `release` / `release:patch` | Patch bump, changelog promote, tag, push |
| `release:minor` / `release:major` | Minor or major bump, then the same |
| `release:set -- vX.Y.Z` | Tag a specific version |

`deploy:prod` always uses `--env production`. A deploy without `--env` targets the local-only Worker name `locations-dev`, not production.

Local `deploy:*` scripts pass `--secrets-file` from `.env.<env>` / `.dev.vars.<env>`. That is required on first deploy: `wrangler secret bulk` can store secrets on a version that `secrets.required` does not count until they are attached to a code deploy.

## Release tags

`npm run release` (patch by default) bumps every workspace `package.json`, syncs `package-lock.json`, promotes the Unreleased section in `docs/changelog.md` into the new version, updates the in-app marketing changelog, commits, tags, and pushes the current branch plus the tag.

```bash
npm run release              # patch (vX.Y.Z+1)
npm run release:patch
npm run release:minor
npm run release:major
npm run release:set -- v1.3.0
npm run release -- --current
npm run release:minor -- --dry-run
npm run release:patch -- --no-push
```

The working tree must be clean (untracked files are ignored). Use `--force` only to replace an existing tag of the same name. Staging still deploys on push to `master`; production is a separate promote (the production workflow or `npm run deploy:prod`).

## GitHub Actions

CI (`.github/workflows/ci.yml`) stays on pull requests and pushes: unit, integration, typecheck, and RLS when `DATABASE_URL` is set for that job only. Workflows use least-privilege `permissions: contents: read`, pin third-party Actions to commit SHAs, and CI cancels older in-progress runs for the same branch. Node is pinned via `.nvmrc` (22) so local and CI stay aligned.

| Workflow | Trigger | Wrangler |
|----------|---------|----------|
| `deploy-staging.yml` | push to `master` | `deploy --env staging` |
| `deploy-production.yml` | `workflow_dispatch` only | `deploy --env production` |

Both workflows first fail fast if the Cloudflare secrets are missing, then run `npm ci`, test placement, unit, integration and admin tests, typecheck, `build:all`, then `cloudflare/wrangler-action`. They must **not** receive `DATABASE_URL` or other Worker secrets (those are already on the Worker from `npm run cf:sync`), which is also why they cannot run migrations.

Required GitHub secrets:

- `CLOUDFLARE_API_TOKEN` (an account API token: check it with `/accounts/<id>/tokens/verify`; the user `/user/tokens/verify` endpoint reports account tokens as invalid)
- `CLOUDFLARE_ACCOUNT_ID`

E2E against staging (`PLAYWRIGHT_BASE_URL=https://locations-staging.aden.website`) is a later follow-up.

## Helper

```bash
node scripts/deploy-setup.mjs
```

# Rotate secrets

Use this when a secret may have leaked, when someone with access leaves, or to change a provider's key. If there was a leak, start with [incident response](../../security/incident-response.md).

## Before you start

- The env files for that environment (`.env.production` and `.dev.vars.production`, or the staging pair), filled in.
- Wrangler signed in to the right Cloudflare account.
- Run `npm run cf:sync:dry` first. It lists the keys without uploading. Secrets on the Worker that aren't in the list are **deleted** by a real sync.

## Steps

1. To replace the sign-in secret in one environment and upload it:

   ```bash
   npm run secrets:rotate -- --env staging
   npm run secrets:rotate -- --env production
   ```

   Always pass `--env`. Without it, the script changes local, staging **and** production.

2. After changing `DATABASE_URL`, Stripe, Resend, map URLs, or any other Worker secret in those files, run `npm run cf:sync:staging` or `npm run cf:sync:prod`. `cf:sync` uploads every filled key from `.env*.example` that is not a wrangler.toml var.
3. Staging and production must stay on separate Neon databases.

## Where each secret is changed

| Secret | Change it here first | What people notice |
|---|---|---|
| `BETTER_AUTH_SECRET` | The command in step 1 | Everyone is signed out. **Two-step sign-in stops working** for accounts that use it, because its keys are encrypted with this secret |
| `DATABASE_URL` | Neon: reset the role's password | Errors until the new value is on the Worker |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe dashboard | Nothing. Resend any failed events afterwards |
| `RESEND_API_KEY` | Resend dashboard | No emails until it's changed |
| `VRM_ENCRYPTION_KEY` | Don't change it. `secrets:rotate` leaves it alone | A new key makes every saved number plate unreadable for good |

## After changing `BETTER_AUTH_SECRET`: two-step sign-in

Accounts with two-step sign-in can't pass the code step any more, and their recovery codes don't work either. Turn it off for them, then email them to set it up again. In the Neon SQL editor, as the owner role:

```sql
SELECT email FROM "user" WHERE two_factor_enabled;   -- who to email

BEGIN;
DELETE FROM two_factor;
UPDATE "user" SET two_factor_enabled = false WHERE two_factor_enabled;
COMMIT;
```

Until they set it up again, those accounts are protected by their password alone. If passwords may have leaked too, ask them to reset it.

## Check it worked

1. `/api/health` on that host says `"db":"ok"`.
2. Sign in with a test account, and start the demo.
3. The old value no longer works at the provider.

## Undo

Put the old value back in the env files and run the same `cf:sync` command. If it leaked, don't: make another new one.

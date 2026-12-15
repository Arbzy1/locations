# Incident response

Use this when someone may have seen, changed or deleted data they shouldn't have, or a secret has leaked. If the app is just down, start at [Roll back a deploy](#roll-back-a-deploy).

Location history shows where people live, work and sleep. If you aren't sure whether it's serious, treat it as serious.

## First 15 minutes

1. **Start a private log** with UTC times: what you saw, what you did. Don't use a public GitHub issue.
2. **Stop it getting worse.** Pick what fits:

   | What happened | Do this |
   |---|---|
   | Accounts or sessions taken over, or `BETTER_AUTH_SECRET` leaked | `npm run secrets:rotate -- --env production`. Signs everyone out. Read the [two-step sign-in warning](../engineering/runbooks/rotate-secrets.md) first |
   | One account taken over | Delete its sessions: `DELETE FROM session WHERE user_id = '<user id>';` Then ask them to reset their password |
   | `DATABASE_URL` leaked | Reset the role's password in Neon, then `npm run cf:sync:prod` |
   | A bad deploy shows people each other's data | [Roll back](#roll-back-a-deploy) |
   | Stripe, Resend, Google or Cloudflare key leaked | Revoke it at the provider, then `npm run cf:sync:prod` |
   | A secret was committed to GitHub | Revoke it first. Deleting the commit isn't enough: the repository is public |
   | Data deleted | [Restore it](../engineering/runbooks/restore-tenant.md). You have 6 hours on the Neon free plan |

3. **Keep the evidence.** Save Cloudflare's Worker logs and the `/admin/audit` page before they expire. Don't delete rows or branches yet.

## Then

1. **Tell the other maintainer**, by phone or a private message.
2. **Work out who is affected**: which accounts, which data, from when to when. Write down what you don't know.
3. **Fix the cause**, with a test that fails without the fix.
4. **Decide about the ICO.** Under UK GDPR, a breach that could put people at risk must be reported **within 72 hours of finding out**, even if you don't have every detail. Exposed location history almost always counts. Report at <https://ico.org.uk/for-organisations/report-a-breach/>. If you decide not to report, write down why. People in the EU may mean another regulator too: get legal advice.
5. **Tell the people affected**, without delay if the risk to them is high.
6. **Write it up** within a week: what happened, how you found out, what you did, what changes. Keep it even if you didn't report it.

## What to say

Say what happened, which kinds of data, when, what you've done, what they should do, and how to reach you. Email each person separately, never in a shared To or Cc line.

**Never put these in an email, issue, log, screenshot or chat:**

- coordinates, place names, addresses or a map of anyone's day
- dates and times of someone's visits
- anyone's email address, next to the fact that they use the app
- secrets, connection strings, session tokens or rows copied from the database

If you need to point at a record, use its id.

The `/status` page only shows live health checks. It can't show a message yet.

## Roll back a deploy

```bash
npx wrangler deployments list --env production
npx wrangler rollback --env production
```

Then check `/api/health` and sign in. Two limits:

- Cloudflare won't roll back past a Durable Object migration (the `[[migrations]]` entries in `wrangler.toml`). Fix forward instead.
- Rolling back doesn't undo a database migration. Older code must still work with the newer tables.

To undo the rollback, run the **Deploy production** workflow on `master` again.

## Check it's over

- The way in is closed, and you've tried it yourself.
- Old secrets no longer work at the provider.
- `/api/health` is `ok`, and a test account can sign in and see only its own data.
- The log has an end time and a list of follow-up issues without private details.

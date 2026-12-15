# Restore lost data

Use this when an account's data was deleted or damaged by mistake. For the whole database, see [the last section](#restore-everything).

**Be quick.** On Neon's free plan you can only go back 6 hours, and less if more than 1 GB changed in that time. Nothing older exists unless someone made a snapshot or the person still has their own export. If a user deleted their account on purpose, don't bring it back.

Often the easier fix is for the person to import their Timeline file again. Use this guide when names, trips, edits or the garage were lost, or there's no file.

## Before you start

- Access to the Neon project, and its CLI signed in: `npx neonctl auth`.
- This repository with `npm install` done.
- The account's `user.id`, from the Neon SQL editor. For the demo, use `demo`.

  ```sql
  SELECT id FROM "user" WHERE email = '<their email>';
  ```

  If the user row is gone too, run the same query on the branch from step 2.
- The time just before the mistake, in UTC, such as `2030-01-31T09:15:00Z`. Look in `/admin/audit`, or ask the person.

## Steps

1. Make an undo point from the live data as it is now:

   ```bash
   npx neonctl branches create --project-id <project> --name undo-restore
   ```

2. Make a branch of the data as it was:

   ```bash
   npx neonctl branches create --project-id <project> --name before-mistake --parent <time>
   ```

   If Neon says the time is out of range, the data has gone. Stop and tell the person.

3. Put both connection strings in your terminal. Copy them from the Neon console, using the **owner** role. These are secrets: don't save them in a file or paste them in a chat.

   ```bash
   read -rs RESTORE_FROM_URL   # paste the before-mistake string, then press Enter
   read -rs RESTORE_TO_URL     # paste the live string
   export RESTORE_FROM_URL RESTORE_TO_URL
   ```

4. Compare the two. This writes nothing:

   ```bash
   npm run db:restore-tenant -- --tenant <user id>
   ```

   Check that `From` is the `before-mistake` host and `To` is the live one. The `from` counts should look like what the person expects.

5. Ask the person to stop using the app for a minute. The next step replaces everything in the account, so changes made since the mistake are lost.

6. Write it:

   ```bash
   npm run db:restore-tenant -- --tenant <user id> --apply
   ```

   If it says the user no longer exists, add `--with-login`. That brings back their email, password and two-step sign-in too.

The script works in one transaction, so a failure changes nothing. It copies every account table, including `day_stats` and `analytics_cache`, so there is nothing to rebuild.

It doesn't copy `subscriptions`. If billing looks wrong afterwards, follow [Stripe webhook replay](stripe-webhook-replay.md). Phone points still waiting to be saved are in the phone sync buffer, not Postgres, and aren't touched.

## Check it worked

1. The script prints the counts again. `from` and `to` should match on every row.
2. Ask the person to reload, then look at Insights, a day they remember and their named places.

## Undo

Run steps 3 to 6 again with `RESTORE_FROM_URL` set to the `undo-restore` branch.

## Tidy up

Once the person is happy, delete the extra branches. They hold everyone's location history.

```bash
npx neonctl branches delete before-mistake --project-id <project>
npx neonctl branches delete undo-restore --project-id <project>
unset RESTORE_FROM_URL RESTORE_TO_URL
```

## Restore everything

Only when most accounts are damaged, for example by a bad migration. **Everyone** loses what they did after the time you choose.

```bash
npx neonctl branches restore <live branch> ^self@<time> --project-id <project> --preserve-under-name before-full-restore
```

The app reconnects by itself and the connection string stays the same. Check `/api/health` says `"db":"ok"`, then sign in. If a migration caused the damage, the restore also undoes it, so deploy code that matches the older tables.

To undo, restore from the copy that command made:

```bash
npx neonctl branches restore <live branch> before-full-restore --project-id <project>
```

After that undo, Neon treats the live branch as a child branch, which can't have snapshots.

## Make the next one easier

Before a risky change, take a snapshot in the Neon console (**Backup & Restore**). The free plan keeps one. It's the only backup older than 6 hours.

## How this was tested

`tests/rls/restore` runs the script on a throwaway database in CI. The Neon commands come from [Neon's documentation](https://neon.com/docs/postgres/backup-restore/branch-restore) (December 2026). Nobody has done the whole guide against a real Neon branch yet: do that once, and fix any unclear step here.

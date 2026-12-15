# Replay a Stripe webhook

Use this when someone paid but the app says they haven't, or cancelled but still has access.

## Before you start

- Access to the Stripe dashboard, in the right mode: test for staging, live for production.
- The person's `user.id`. It's in the subscription's metadata in Stripe as `tenant`.

## Steps

1. In Stripe, open **Developers > Webhooks**, choose the endpoint that ends in `/api/billing/webhook`, and find the event. Use the latest `customer.subscription.updated` or `customer.subscription.created`.
2. Look at the response our app gave:

   | Response | Meaning | Do this |
   |---|---|---|
   | `400 Invalid signature` | `STRIPE_WEBHOOK_SECRET` doesn't match this endpoint | Fix the secret ([rotate secrets](rotate-secrets.md)), then go to step 3 |
   | `503 Billing is not configured` | A Stripe secret is missing on the Worker | Add it, then go to step 3 |
   | `5xx` or a timeout | The app or the database failed | Check `/api/health`, then go to step 3 |
   | `200` with `"duplicate": true` | Already handled | Resending does nothing. Go to step 4 |
   | `200` | Handled, but the subscription may have no `tenant` | Check the metadata, then go to step 4 |

3. Press **Resend**. Each event id is only handled once (`stripe_events`), so this is safe to repeat.
4. If it's still wrong, make Stripe send a **new** event: open the subscription and edit its metadata. Set `tenant` to the `user.id` if it's missing, or add any note. Stripe then sends `customer.subscription.updated`, and the app fetches the subscription from Stripe and saves it.

Don't change the `subscriptions` table by hand. The app always copies what Stripe says, so a manual change is overwritten by the next event.

## Check it worked

- The new delivery shows `200` in Stripe.
- In the Neon SQL editor, as the owner role:

  ```sql
  SELECT status, current_period_end, grace_until, updated_at
  FROM subscriptions WHERE tenant = '<user id>';
  ```

  `status` should match Stripe, and `updated_at` should be a moment ago.
- The person reloads **Settings > Billing**.

## Undo

Nothing to undo. If you set the wrong `tenant`, correct it in Stripe, then fix the account that was changed by mistake in the same way.

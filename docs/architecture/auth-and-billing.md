# Auth and billing

## Auth

Better Auth 1.7 email/password, plus optional Google OAuth, magic link, email OTP, authenticator two-step and passkey plugins. Signup is enabled unless `DISABLE_SIGNUP=true`. Email verification is always required (signup kill switch does not turn it off). Verification, reset, magic link, OTP, and change-email use Resend (`RESEND_API_KEY`, `EMAIL_FROM`). If the API key is unset, send is skipped and signup still succeeds. Magic-link `callbackURL` is checked with origin equality against `trustedOrigins` (`BETTER_AUTH_URL`).

### Passkeys

Better Auth's passkey plugin (`@better-auth/passkey`) adds WebAuthn passkeys without removing password, Google, magic-link or email-code sign-in. The relying party id is the hostname of `BETTER_AUTH_URL`, the name is Locations, and allowed origins are the same CORS/trusted origin allowlist (`http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:8787`, `http://127.0.0.1:8787` locally, and `BETTER_AUTH_URL` in staging/production). Registration and sign-in fetch short-lived options, run the browser WebAuthn ceremony, then verify on the server against the stored public key and counter. The WebAuthn challenge uses the signed `better-auth.passkey` cookie.

Credentials live in the `passkey` table (migration `0032_passkey`), keyed by user id and with a unique credential id; deleting the user cascades. Settings > Account lists passkeys, adds one with an optional device label, and removes one. The sign-in page shows **Sign in with a passkey** when the browser exposes `PublicKeyCredential`.

Lock-out guards (`apps/api/src/two-factor-guard.ts` and `apps/api/src/guards.ts`):

- Passkey verification is refused with 403 `TWO_FACTOR_PASSWORD_REQUIRED` for accounts with two-factor on, like emailed sign-in, so a passkey cannot skip the authenticator.
- Removing a passkey is refused with 403 `PASSKEY_LAST_SIGN_IN_METHOD` when it is the account's only passkey and there is no password or Google account left.
- Demo sessions cannot list, register, update or delete passkeys; demo keeps its shared read-only session.
- Turnstile gating stays on the existing auth actions; passkey routes are covered by the same auth rate limits and security headers.

Recovery: keep a password or Google sign-in alongside passkeys. If a device is lost, sign in with the other method and remove that passkey. If only the passkey remains, use Forgot password (the account must have an email/password credential) or Google sign-in, then remove the lost passkey. There is no passkey-only account recovery path. Browser passkey managers can also sync or export credentials according to the user's own platform settings. Passkeys still need a review by Humza before merge because this changes auth.

### Google OAuth

Optional. Set both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` as Worker secrets (never `VITE_*`). `GET /api/config` then returns `googleAuth: true` so the UI can show Continue with Google. The client id is not sent to the browser.

In Google Cloud Console, create an OAuth 2.0 **Web application** client:

1. Authorized JavaScript origins: `BETTER_AUTH_URL` (for example `https://locations.aden.website` or `http://localhost:8787`).
2. Authorized redirect URI: `{BETTER_AUTH_URL}/api/auth/callback/google`.
3. Copy the client id and secret into `.env*` / `.dev.vars*` and `npm run cf:sync` for staging/prod.

Sign-in is a full-page redirect, not a popup, so `Cross-Origin-Opener-Policy: same-origin` stays. Do not add Google JS CDNs or GIS One Tap. CSP does not need `accounts.google.com` in `connect-src`.

`DISABLE_SIGNUP` and the ops signup flag also set Google `disableSignUp`. Existing Google users can still sign in. Google-verified emails count as verified, so import is not blocked the way unverified password signups are. Existing email users with the same verified address can link via `trustedProviders: ["google"]`.

Forgot-password links go to `/reset-password`. Settings can change password (other sessions revoked), change email (confirm current inbox, then verify the new inbox; other sessions revoked), resend verification, list sessions, and revoke a device or all other sessions. Password reset also revokes existing sessions (`revokeSessionsOnPasswordReset`). Stored email OTPs are hashed.

Demo: `POST /api/auth/demo` signs in with server-side `DEMO_EMAIL` / `DEMO_PASSWORD`. The client must not embed the demo password. Demo never receives email. Because the login is shared, Better Auth's change-password, change-email, update-user, delete-user, link/unlink, list-sessions, and revoke routes return 403 for the demo role (`isDemoBlockedAuthPath`): the session list would show other visitors' IP addresses and browsers. `POST /api/account/export-pack` also returns 403 for demo.

Set up or reset the demo for an env (owner `DATABASE_URL` in `.env.<env>`):

1. `npm run auth:create-demo -- --env production` creates the `demo` role user, or resets its password and sessions, with a random password it prints once.
2. `npm run db:import-demo -- --env production` loads `data/sample-location-history.json` into the `demo` tenant (replaces the `demo` source). That file is generated by `npm run demo:generate` (`scripts/demo/`): two years of a fictional central-London life built from public landmarks.
3. `npx wrangler secret put DEMO_EMAIL --env production` and `npx wrangler secret put DEMO_PASSWORD --env production` with the printed values, and keep both in `.env.production` so `cf:sync` / `deploy:prod` carry them.

Staff (`admin`, `developer`) skip the Stripe import gate on their **own** tenant. They also get `/api/admin/*` for accounts and ops. `admin` may mutate flags (including reset-to-env), invite `user`/`developer`, send password reset, verify/unverify, revoke sessions, fail stuck jobs, email a self-test to their own inbox, and wipe (email confirm). `developer` is read-only on those routes (404 on PATCH/POST). Non-staff gets **404**, not 403. Location reads still use `withTenant(tenantForUser(target))` for counts only. No impersonation and no admin map of another user’s Timeline.

`ops_flags` overlays wrangler `DISABLE_SIGNUP` / `LANDING_ENABLED` / `GLOBE_ENABLED` / `DEMO_TOUR` when a row is present. `ops_audit` logs staff actions (ids and counts, no coordinates).

See [Transactional email](../product/email.md) for the kind catalog.

## Billing

- `POST /api/billing/checkout` creates a Stripe Checkout Session for `monthly` or `yearly`.
- `POST /api/billing/portal` creates a Customer Portal session.
- `POST /api/billing/webhook` verifies Stripe signatures, upserts `stripe_events` for idempotency, syncs `subscriptions`, then may send `subscription_active` / `subscription_past_due` / `subscription_canceled` (not on every `subscription.updated` to `active`).

Invoices, payment method, pause, and cancel live in the Stripe Customer Portal. In the Stripe Dashboard, enable Customer Portal pause so subscribers can pause instead of only cancel. Pause keeps the Stripe subscription (access follows Stripe pause rules; `paused` is a stored status). Cancel ends access at period end. Failed payment still uses the in-app grace copy.

Entitlements: `active` and `trialing` may import. Demo is always allowed to read sample data. Lapsed subscribers get a read-only grace (`GRACE_DAYS`, default 3). Stripe still sends its own receipts.

## Account export

- `GET /api/account/export` is a small JSON summary (overview, sources, settings, labels).
- `POST /api/account/export-pack` builds a ZIP on R2 (`exports/{userId}/{jobId}.zip`) via `waitUntil`: `account.json`, `visits.jsonl`, `activities.jsonl`, `README.html` (counts and source labels, no map tiles). One active job per tenant. The file is deleted after download. Never emailed.

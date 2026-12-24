# Threat model

What we protect, from whom, how, and what is still open. Update it when you add a place where data is stored, a provider, or a way in.

## What we protect

| Asset | Where it is | Why it matters |
|---|---|---|
| Location history: stays, journeys, GPS paths | Postgres (`visits`, `activities` and what is worked out from them) | Shows home, work, habits and who someone visits |
| Place names, notes, trips, mileage purposes | Postgres | Says what a place means to the person |
| Phone sync points | A Durable Object per account until they're saved | Near-live location |
| Photo times and positions | The browser only. Never uploaded | Same as location history |
| Sign-in data: password hashes, sessions, two-step keys and passkey public keys/credential ids | Postgres. Two-step keys are encrypted with `BETTER_AUTH_SECRET`; passkey private keys stay in the user's authenticator | Opens everything above |
| Number plates | Postgres, encrypted with `VRM_ENCRYPTION_KEY` | Identifies a person |
| Stripe ids | Postgres. Card details stay with Stripe | Billing |
| Worker secrets | Cloudflare, and the maintainers' env files | Opens everything |

## Who might attack, and what stops them

| Who | What they try | What stops them |
|---|---|---|
| Another signed-in user | Reading or changing someone else's rows by guessing ids | The account comes only from the session. Every query filters by it, and Postgres checks again: [with-tenant.ts](../../packages/db/src/with-tenant.ts), [tenancy and RLS](../architecture/tenancy-and-rls.md), `tests/rls` |
| A stranger | Guessing passwords, flooding sign-up, sending email through us | Shared limits ([limits/shared.ts](../../apps/api/src/limits/shared.ts)), verified email before import, optional two-step sign-in and Turnstile |
| A stranger | Running up cost through import, routing or search | Import size checks and [quotas](../../packages/db/src/quotas.ts), one active import per account, shared limits, a routing spend cap |
| Someone with a crafted Timeline file | Running script on the map through a place name | Escaped popup text ([escapeHtml.ts](../../apps/web/src/lib/map/escapeHtml.ts)), a strict content policy ([security-headers.ts](../../apps/api/src/security-headers.ts)), `tests/unit/security/map-xss.test.ts` |
| Someone with a crafted zip | Filling memory | Limits on entries and unpacked size ([takeout-zip.ts](../../packages/db/src/takeout-zip.ts)) |
| A demo visitor | Changing the shared demo | The demo is read-only on the server ([guards.ts](../../apps/api/src/guards.ts)) |
| Someone sending fake Stripe events | Free access | Signature check, each event once, and the subscription is fetched from Stripe ([billing.ts](../../apps/api/src/billing.ts)) |
| Someone with a stolen session | Reading everything in that account | HttpOnly and Secure cookies. A password reset signs out other sessions. Passkey management needs a session and the fresh-session check; the shared demo cannot manage passkeys |
| A phished password | Signing in without the real site | Passkeys bind to the relying party origin and are phishing-resistant; optional two-step sign-in adds an authenticator code after password. Passkey sign-in itself is refused for two-factor accounts so it cannot skip their authenticator |
| Someone with `DATABASE_URL` | Reading everything | The Worker's role can't bypass row-level security, but it can pick any account. Rotate it at once |
| Someone reading logs or error reports | Learning where people were | No coordinates or place names in logs, and error text is scrubbed ([error-report.ts](../../apps/api/src/error-report.ts)) |
| A harmful npm package | Stealing secrets in CI or the build | Lockfile, `npm audit` in CI, actions pinned to a commit, no database secret in GitHub |

## Still open

- **No long-term backup.** The Neon free plan keeps up to 6 hours of history. Damage found later can't be undone.
- **Maintainers can read the data.** It's encrypted on disk by Neon, not with a key only the user has.
- **Row-level security depends on the role in `DATABASE_URL`.** If it's ever the owner role, only the app's own filters protect accounts.
- **A large flood still uses the free plan's daily requests.** Limits are per network, so many addresses each get an allowance. A Cloudflare WAF rule would help.
- **Routes and place names come from public servers.** They see coordinates, though not whose they are, when a route or name isn't already saved.
- **Two-step sign-in is optional**, and off by default. Passkey removal keeps one other sign-in method, but a user who loses every device and has no password or Google recovery cannot sign in with a passkey alone; passkey support still needs Humza's review before merge.
- **No outside security test yet.** Plan one before charging people.

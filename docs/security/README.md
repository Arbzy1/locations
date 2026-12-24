# Security catalog

Location history is precise geolocation over years. Treat a leak as catastrophic.

Keep Drizzle tenant filters **and** FORCE RLS. Full classes:

## Access control

- Tenant only from the session. Cross-tenant → 404.
- Demo cannot import, rename, delete sources, or mutate billing.
- `user.role` is server-only. Job updates are tenant-scoped.
- Hide-place is discovery only (heatmap, search, directory). Day View still returns visits.
- Account delete must run inside `withTenant` so FORCE RLS actually deletes Timeline rows.

## Auth

- Verified email before import (always on, including when signup is disabled). Session cookies HttpOnly, Secure on HTTPS, SameSite=Lax.
- Passkeys (Better Auth passkey plugin): Settings > Account lists, adds and removes WebAuthn credentials, and the sign-in page offers a passkey when the browser supports it. Passkeys are refused for two-factor accounts so they cannot skip the authenticator, demo cannot manage them, and removing the last passkey is blocked when no password or Google sign-in remains. Details and recovery: [auth and billing](../architecture/auth-and-billing.md#passkeys).
- Password reset and email change revoke other sessions. Email OTPs are stored hashed (3 attempts). Better Auth 1.7.
- Limit new expensive or email-sending routes with `sharedRateLimit` (`apps/api/src/limits/shared.ts`). It checks this instance's own counter, then one in a Durable Object (`LIMITS`) that every instance shares. Sign-in, sign-up, reset and code requests, the demo, search, places, import, exports, billing, admin changes and journey cost all use it. Reading the session, and browser error reports, use the local counter only.
- Auth limits per network (an IPv6 /64 counts as one): 15 writes a minute, and 20 requests an hour that send an email.
- Why a Durable Object: it is on the Workers free plan (100,000 requests a day) and counts worldwide. Cloudflare's rate limiting binding counts per location and only offers 10 or 60 second windows. Keys are hashed and deleted within about an hour of their window ending.
- If the shared counter fails or takes over 1.5 seconds, the local counter still applies and `shared_rate_limit` is logged.
- A Cloudflare WAF rule on `/api/auth/*` would also stop floods before they use up the Worker's daily requests.
- Demo password lives in Worker env, not the JS bundle.
- Google OAuth secrets (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) stay in the Worker. `GET /api/config` exposes only `googleAuth: boolean`. No Google JS CDN or One Tap.
- CORS allowlist is `BETTER_AUTH_URL` only in staging/production. Localhost origins are added only when that URL is loopback.

## Headers and XSS

- Enforcing CSP in staging and production (`CSP_ENFORCE=true`). Map popup HTML must escape labels. `style-src-attr 'none'` blocks `style="..."` in HTML, so marker and popup looks live in `lib/map/map-html.css`. `<style>` tags are still allowed because Radix, Sonner, Motion and the colour moods add them at run time. Browsers send violations to `/api/csp-report`, which logs only the directive and the blocked host (`csp_violation`).
- No `dangerouslySetInnerHTML` for user/OSM text.
- Auth JSON and Set-Cookie responses use `Cache-Control: no-store`.
- Staging/production Workers use custom domains; `workers_dev` and `preview_urls` are off there.

## Uploads

- Size/quota, JSON sniff (including after zip extract), bounded zip (entry count while listing, uncompressed cap), server-generated R2 keys, delete after parse.
- One active import job per tenant (409 if pending/processing).

## Stripe

- Verify webhook signatures, idempotent event ids, re-fetch subscription state. No client `customerId`.
- Tenant for webhooks comes from signed Stripe metadata / `client_reference_id` (or the retrieved subscription metadata). Do not look up `subscriptions` under an empty GUC.

## Privacy

- No coordinates, place names, or Takeout paths in logs, email, or error trackers.

## Database role

- Worker `DATABASE_URL` must be `locations_app` (NOBYPASSRLS) with table GRANTs. A BYPASSRLS owner URL makes Drizzle filters the only barrier. `npm run test:rls` checks FORCE flags and fail-closed empty GUC when the connected role cannot bypass RLS.

## Automated catalog (`npm run test:security`)

Encodes this catalog as failing checks: static policy scanners, a complete API threat matrix, FORCE RLS leak tests, privacy/XSS assertions, and `npm audit --audit-level=high`. It is not a live pentest. Out of scope: WAF dashboard config, live Stripe charges, staging/prod traffic, WebAuthn.

## Process

- MFA on GitHub, Cloudflare, Neon, Stripe. Pen test before paid GA.

See also [checklist](checklist.md), [threat model](threat-model.md), [incident response](incident-response.md).

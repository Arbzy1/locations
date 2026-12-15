# Security checklist for a pull request

Use this when a change touches data, sign-in, an API route, a file upload, the map or billing. Tick what applies in the PR, and say why anything else doesn't. `npm run test:security` checks part of it for you.

## Whose data is it?

- [ ] The account comes from the session, never from the URL, body or a header
- [ ] Every query runs inside `withTenant` and filters by `tenant`
- [ ] Another account's id gives 404, not 403
- [ ] A new table with account data has FORCE row-level security, a policy, a `GRANT` to `locations_app`, a leak test, and a line in `RESTORED_TABLES` (`restore-tenant.ts`)
- [ ] Deleting an account and exporting its data both cover the new table
- [ ] No `sql.raw` with anything a user typed

## Who can call it?

- [ ] A new `/api/*` route needs a session, unless it's health, sign-in, the webhook or a browser report
- [ ] The demo can't change anything (`blockDemo`)
- [ ] A costly route, or one that sends email, uses `sharedRateLimit`
- [ ] A staff route checks the role on the server and writes to `ops_audit`

## What comes in and out?

- [ ] Uploads: size limit, content check (also after unzipping), a key made by the server, one active import
- [ ] Text shown on the map is escaped, with no `dangerouslySetInnerHTML` and no `style="..."` in HTML
- [ ] No coordinates, place names, file names or emails in logs and errors
- [ ] A new outside service is in `legal.ts`, the content policy and the [threat model](threat-model.md)

## Secrets and billing

- [ ] No secret in code, tests, the PR text, or a `VITE_*` variable
- [ ] A webhook checks its signature, handles each event once, and takes the account from signed metadata

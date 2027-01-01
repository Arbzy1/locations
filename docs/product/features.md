# Features

What the app does today. Nothing here is a roadmap. Some features wait for a setting on the
server, and say so.

## Maps

- **Hotspots:** visit-density heatmap, ranked places (each real place listed once, with totals across every square it covers), date range, filter by Timeline source; multiple sources draw as coloured heat layers
- Rank by visit count or time spent
- Filter by Google place type, favourite, and your tags
- Heatmap on/off, opacity, and strength
- Rename a place (saved for your account only)
- Favourite, colour, and tags on a place
- Hide a place from Hotspots, search, Insights lists, and the place directory (discovery only). Day View, place-history rows, cluster detail, and corridors still list those visits. Hide is not a delete.
- Home and work guess pins on the Hotspots map when those clusters have coordinates
- Draw a circle or polygon area on Hotspots (mouse or touch, draggable handles) or enter a centre and radius from the keyboard; see visits, days, time spent, first/last date and links to matching days, all worked out in the browser from the loaded heatmap with no extra request
- **Day View:** one day on a map plus a chronological timeline; optional source chips colour the timeline and journeys
- **Photos of a day:** choose photos from your device and see them on the day they were taken, as pins on the map at your position then. They are read in the browser, never uploaded or saved, and gone when you reload
- Calendar of days that have data; previous/next day
- Visits and journeys on the map; tap a timeline row to zoom
- Time scrubber and playback with speed control; the map follows an estimated playhead along stays and predicted routes (not raw GPS breadcrumbs)
- Sunrise and sunset times on the scrubber, computed on-device from the day's first point
- Overnight stays: labelled when a visit started yesterday or continues past midnight; those stays also appear on the next morning
- Timeline rows show arrived-by / left-by when Google recorded a mode
- Gaps without a recorded journey show as unknown movement, with a note that the dashed path is inferred
- Journeys are drawn from the GPS points your phone recorded: matched onto roads, or along the railway for trains, with turn-by-turn steps in the timeline; without GPS, the fastest road route between start and end
- Journey lines: Best, Recorded GPS, Predicted (fastest road route, with how closely it matches your GPS), or Points (only the GPS points, no lines)
- Each journey shows an accuracy badge (GPS points, longest gap, distance from the line) and the towns its GPS trace passed through
- Journeys are coloured by transport (Layers can switch to one colour per journey), numbered on the map to match the timeline, with direction arrows; a trip there and back along the same road shows as two lines side by side
- Tap a journey (on the map or in the timeline) to bring it forward and fade the rest; a legend of the day's transport modes hides or shows each one
- Trains detected from GPS: a journey Google called driving, a bus, unknown, or a "walk" at train speed becomes a train (or Underground) when most of its points sit on a railway (Great Britain and Ireland). Walks at cycling speed, "drives" at walking pace and flights are fixed too. Each change has a "Detected" badge with one tap back to Google's label; weaker matches say "Might be a train"
- Notes on any stay or journey, and transport-mode fixes that also update stats and Routes; both survive re-imports
- **Edit stays:** change arrival and leave times, move a stay to another of your places, split it at a time, merge it with the next one, or hide it. Journeys can be hidden too. Add a stay (time range and place) from Day View; "Hidden on this day" lists hidden items with Restore. Edits are kept and replayed after re-importing the same export; added stays live in an "Added by you" source that imports never replace
- **Routes** (Map > Lines, `/routes`): every journey line for a day, month, year, or custom range, coloured by mode, with month and year chips and a mode legend
- Basemaps: auto (follows theme), street, satellite; optional vector style from env
- 3D buildings when a vector style is configured
- Measure tool, visit clustering with spiderfy, Street View / Mapillary link-out (coordinates only)
- Saved map views (capped) and a desktop overview mini-map
- Optional custom raster XYZ in Settings when the operator allowlists hosts
- Dark / light UI theme
- Colour moods in Settings, Display (30 named palettes, each with light and dark). Light/dark stays on the rail; moods tint chrome and accents. Map tiles still follow light/dark.
- Optional 3D globe of heatmap points at `/globe` (MapLibre, config flag `globe`)

## Trips and stats

- **Day Trips:** days with more range or more places, listed with distance, stops, and modes
- Filter by year, mode, minimum range, and place name; sort by date, distance, range, or stops
- Open a trip to that day in Day View
- **Explore** overflow (desktop rail, mobile More): place directory and place pages, corridors, coverage, compare, replay, month/week/on this day/gaps, year-in-review, trip stories, commute, away nights, chapters, activity guesses, badges, changelog, and related screens
- Auto-named multi-day trips (start and end place names, modes, distance) on Insights and Day Trips; tap opens the trip story
- **Insights:** total distance, days tracked, visits, journeys, unique places
- Any period (this year, last year, 12 months, 90 days, all time, or custom) with distance, days, journeys, places, transport mix, top places and first visits, against the same dates a year earlier
- On this day: the same date in earlier years (in the app only, never emailed)
- Monthly distance chart, per-month top places, and transport-mode breakdown
- Yearly table with driving vs public-transit miles, plus a year-in-review teaser and a `/review/:year` chapter page (places, modes, trips, firsts, streaks)
- Streaks, new places this month vs last, lapsed places, two-year compare, stacked modes-by-year, and hour-of-week heatmap
- Skippable personality cards and a local-only walk goal (this device only)
- CSV and private PNG download of Insights and the year review
- Frequent travel corridors and frequent areas, with a compact map of area markers and corridor lines
- Home and work guesses from overnight / weekday visits (not confirmed addresses)
- Flights: Timeline flying mode vs a distance/speed guess (heuristic; mode is not overwritten)
- Train hops guessed from consecutive train legs and nearby stations (not named rail lines)
- Low-movement days: little range and few places (a guess, not a diagnosis)
- Extra stats: busiest day, longest day, farthest from home, most stops, longest journey, estimated steps, most boring Tuesday, longest stay without leaving
- Activity guesses from dwell, hour of day, and Google place type (not an LLM; place names stay off the list)
- Coverage percent and visit badges (days tracked, places, walking miles)

## Business mileage (Pro)

- **Mileage** (`/mileage`): every car journey in a UK tax year (6 April to 5 April), opening on the latest year with car journeys
- Mark journeys business or personal, with a purpose; mark all journeys to or from Work in one go (with HMRC's commuting note)
- **Mark by place:** the places you drove to most that year, each with journeys and miles, marked business in one go with a purpose
- HMRC approved mileage allowance: 55p a mile for the first 10,000 business miles (45p for tax years up to 2025/26), then 25p; motorcycles 24p
- Export the business journeys as CSV, or **Print or PDF** a claim (name, vehicle, optional registration, rate bands, every journey with time and purpose, totals, a warning for journeys with no purpose, and a note that it supports your records and is not tax advice)
- Journey ends are named by your label, Google's name, Home or Work, then a street from places already looked up

## Phone sync (Pro)

- Settings → Phone sync: an endpoint URL and a token for **Overland** (iPhone) or **OwnTracks** (Android or iPhone), with set-up steps for each
- Points wait in a per-user buffer for up to 60 days (daily limits on uploads and points); "What has arrived" shows the last upload, points today and points kept
- While the app is open, finished days become stays and journeys in a "Phone (live)" source (first after 15 seconds, then every 30 minutes); **Sync now** does it at once. A day is finished 3 hours after midnight, or 36 hours after, if a stay is still open
- A late upload rewrites the affected days with the same rows each time; days that already have imported Google history are skipped
- Journey modes use the phone's motion label (Overland) when most points agree, otherwise speed; trains still come from the railway check
- Stop accepting points, or turn off and delete waiting points
- Off on a server until `LIVE_INGEST_ENABLED` is `"true"`

## Where you've been

- `/visited` (Places): countries, UK council areas and cities from your own history, with a map, worked out in the browser
- Merge places Google split into one, and split them again

## Search

- Command palette from the header (`Ctrl/Cmd+K`). Desktop dialog, bottom sheet on phones
- Search places (including your labels and tags), ISO dates, months, Explore pages, and `lat,lon` GPS jump
- Hidden places stay out of search, heatmap, and directory lists. Day View and place-history rows still list those visits. Hide is discovery-only, not a privacy wipe.
- Recent places stay on this device. Named filter presets stay local-only when optional storage is refused or you are signed out; with storage allowed they sync to your signed-in account across devices (and are included in account export and deletion)
- Keyboard: `g` then `h`/`d`/`t`/`i`/`e`/`s` for main pages; `[` / `]` previous/next day
- Hotspots and Day Trips filters live in the URL so refresh keeps them

## Import

- Export instructions and troubleshooting for Android, iPhone and iPad, and older Takeout archives at `/timeline-guide`, in onboarding, and in Timeline settings
- Upload Google Timeline JSON or a Takeout ZIP. Your browser reads the file and computes statistics, then uploads checked batches with progress updates. File and record limits depend on your plan
- Choose or drop a file in onboarding or Timeline settings. The preview shows the file used, date range and counts. When updating a source, it also shows date overlap and explains the update choices
- Also imports GPX, KML and KMZ files from other GPS apps
- One source per Google account; label, colour, rename, re-upload, merge (optional skip overlapping days), or delete a source. The free plan keeps one Timeline source; Pro allows up to 20
- Delete a date range (optionally per source) from Settings
- Keep only recent years: history older than the limit you choose is deleted automatically
- Delete everything at a place (stays, journeys to or from it, GPS points within 200 m)
- Export GPX or GeoJSON (Pro; up to a year, journeys included) or a stays CSV, with home blurred to about 1 km by default
- Reprocess a capped batch of predicted routes from Settings
- Import progress shows records parsed, visits written, and the chosen file name
- Timezone skew is a warning only (dates are not rewritten)
- Email must be verified before import
- Demo accounts cannot import

## Account

- Sign up with Google (when configured) or email and password (unless signup is turned off; then `/signup` shows a closed-signup page)
- Onboarding at `/onboarding` guides users through export, email verification and import. Empty accounts are sent there from Hotspots.
- Import history and data-health counts under Explore
- Verify email with a link or a 6-digit code; resend from Settings
- Sign in with Google (when `GET /api/config` `googleAuth` is true), password, a one-time email link, a 6-digit code, or a passkey on devices/browsers that support WebAuthn
- Forgot password; choose a new password at `/reset-password`
- **Two-step sign-in:** a code from an authenticator app after your password, with one-time backup codes; turn it on or off and make new codes in Settings
- **Passkeys:** add, list and remove passkeys in Settings > Account for a phishing-resistant sign-in on this device; password, Google and emailed sign-in stay available, and removing the last passkey is blocked while no other sign-in method remains
- Change display name, email (re-verify), and password from Settings
- List signed-in sessions and revoke one or all other devices from Settings
- Download a JSON summary of overview, sources, settings, and place labels
- Download a GDPR pack ZIP (account JSON, visits/activities JSONL, HTML summary with no map tiles)
- Public demo with sample journeys (read-only) and a skippable scripted tour for the demo role
- Public marketing pages outside the app shell: `/` landing, `/pricing`, `/status`, `/changelog` (Privacy, Terms, and Cookies links on those pages)
- **Free Timeline viewer** at `/view`, no account: drop a Timeline export and see its date range, days, visits, journeys and miles, a heatmap, top places, transport modes and days per year. The file is read in the browser and never uploaded
- **Guides** at `/guides`: viewing Timeline on a computer, exporting on Android and iPhone, deleted or missing Timeline, the file formats, and HMRC mileage from Timeline
- `/robots.txt` and `/sitemap.xml` from the Worker: only the production host is indexed
- In-app changelog under Explore (`/updates`)
- Staff (`admin` / `developer`) can open the `/admin` Admin panel for accounts, flags, billing, imports, exports, email, maps, analytics, audit, and diagnostics. They cannot open another user’s maps. Own-tenant counts stay on `/admin/me`. Admin can invite (`user` / `developer`), send a password reset, unverify, unlock stuck jobs (fail only, user re-uploads), reset flags to env, and send a self-test email to their own inbox. Developer stays GET-only. Demo create/reset stays `npm run auth:create-demo`.
- Env feature flags on `GET /api/config` (`globe`, `demoTour`, `landing`)
- Installable to the home screen (PWA). History is never stored for offline use
- Miles or kilometres, and an IANA timezone
- Opt-in monthly recap email (counts only; off by default)
- **Plans:** Free imports and views everything, with one Timeline source. Pro adds the Journey Cost garage and fill-ups, the business mileage log, GPX and GeoJSON exports, phone sync and up to 20 sources. With billing not configured (no Stripe key), everything is open
- Stripe subscribe (monthly or yearly) and customer portal when billing is configured
- Customer portal for invoices, payment method, pause, and cancel (enable pause in the Stripe Dashboard)
- Failed payment: read-only grace copy in Settings until `graceUntil`, with import paused
- Status email when import finishes or fails, and when billing becomes active, past due, or canceled
- Delete one Timeline source, or delete the account (wipes Timeline rows, uploads, export packs, sessions, and the Stripe customer)
- Privacy, Terms, and Cookies pages
- Cloudflare Turnstile on sign-up, password sign-in, magic links, emailed codes and password reset, when `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` and `TURNSTILE_HOSTNAMES` are set
- Error reports to Sentry when `SENTRY_DSN` is set, from the API, queue, cron and browser, scrubbed of coordinates, emails, query strings and tokens

Possible later work (not a roadmap): [Further features and pages](ideas.md).

## Not in the app

- Live Google Location sharing, or a phone app of our own (phone sync uses Overland or OwnTracks)
- Sharing a map with other people
- Photo uploads or storage (day photos stay on your device)

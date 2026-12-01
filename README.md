# Pacenote

Closed-road motorsport for your phone. Build stages from real roads, hear every corner called out, and time runs
against your crew.

> **Pacenote is only for roads that are officially closed to public traffic**, with spotters in place. Users must
> accept a safety agreement on first launch, and must confirm a closed-road checklist before arming the timer for
> each live session.

Pace notes are computed from road geometry, timing from GPS, and callouts use the phone's built-in text-to-speech
voice, so the core features work offline and need no external services.

## What works today

| Area | Status |
| --- | --- |
| Safety agreement (versioned, timestamped, blocks the whole app until accepted) | ✅ |
| 3D map: Mapbox Standard style with 3D buildings, terrain, relief shading, haze and day/dusk/night lighting | ✅ (needs a Mapbox token) |
| Track builder: tap points → snapped to roads → gates and pace notes generated | ✅ |
| Timing: interpolated gate crossings, sectors, laps, shortcut and GPS-glitch detection | ✅ tested |
| Callouts: rally-style notes ("Left 4 tightens, 100, into hairpin right") timed to your speed, called as 1–6, reversed 6–1, or words (flat → very tight) | ✅ tested |
| Callout sound: music from other apps lowers, keeps playing or pauses during callouts (iPhone); callout volume | ✅ needs a check on a phone |
| Hazards: report for everyone (rate-limited, must be within 150 m) or just for you; announced before you reach them | ✅ tested |
| Hazard verification: unconfirmed reports shown faded, "Still there?" when you pass one, one confirmation confirms, two "gone" remove; settings to hide or silence unconfirmed reports | ✅ on device · sharing needs Supabase |
| Live delta to your best, ghost car, sector colours, smooth native chase camera | ✅ |
| Desk simulation: drive any stage virtually to test callouts and timing | ✅ |
| Leaderboards | ✅ on device · server version in phase 2 |
| Accounts (email code sign-in) | ✅ when Supabase is configured |
| Partner program (Pacenote Partners): codes, links, applications, dashboard, commissions, payouts | ✅ app + server; tested against a local database; needs Supabase and RevenueCat to go live |
| Sharing, friends, crews, events | 🟡 schema written (`supabase/`), app wiring is phase 2 |
| Walkie-talkie and live locations | 🟡 UI and privacy setting in place, transport is phase 3 |

## Getting started

Mapbox's native SDK doesn't run in Expo Go, so the app runs as a **development build**.

1. Install dependencies.

   ```bash
   npm install
   ```

2. Create a free Mapbox account, copy your **public** token (it starts with `pk.`) and add it to `.env`.

   ```bash
   cp .env.example .env
   ```

3. Build and run on a device or simulator. iOS needs a Mac with Xcode; Android needs Android Studio.

   ```bash
   npx expo run:ios
   ```

   ```bash
   npx expo run:android
   ```

   No Mac? Use EAS to build in the cloud and install on your phone.

   ```bash
   npx eas-cli@latest build --profile development --platform ios
   ```

Without a token the app still runs. It shows a flat preview map, and the builder draws straight lines between points.
`npm run web` also starts a browser preview of the UI (the 3D map is native only).

### Try it without driving

**You → Add a sample track near me**, then **Start session → Simulate**. A virtual car drives the stage with full
callouts, timing and splits. Simulated runs are marked and never reach a leaderboard.

## Project layout

```
src/
  app/                 Screens (Expo Router)
    agreement.tsx      First-launch safety agreement
    (tabs)/            Map · Tracks · Crew · You
    builder.tsx        Track builder
    track/[id].tsx     Track detail: 3D model, podium, pace notes
    drive/[id].tsx     Session: checklist → armed → timing HUD → result
    partners.tsx       Partner program: overview, application, dashboard
    sign-in.tsx        Email code sign-in
    r/[code].tsx       Partner links land here and store the code
  core/                Pure TypeScript engine (no React Native), unit-tested
    geo.ts             Distances, bearings, projection onto the route
    gates.ts           Timing gates and interpolated crossing detection
    timing.ts          Run timer state machine, validation, live delta
    paceNotes.ts       Corner detection and rally grading from geometry
    callouts.ts        When to speak each note, hazard warnings
    hazardRules.ts     Report limits, duplicates, "Still there?", what is shown and spoken
    simulate.ts        Physics-based virtual drive for testing
    affiliate.ts       Partner program rules (shared with the server)
  components/          Glass UI, 3D track model, map, HUD
  services/            Location, speech and music ducking, shared hazards, routing, haptics
  state/store.ts       Persisted app state (on-device)
supabase/
  migrations/          Database schema (0002 = accounts + partner program, 0003 = hazard verification)
  functions/           Edge functions (revenuecat-webhook) and _shared code
  tests/               SQL tests for the partner program and hazard verification
```

## How the engine works

- **Timing gates** are lines across the road. A run starts when the segment between two GPS fixes crosses the start
  line in the direction of travel. The crossing time is interpolated between the fixes, which takes 1 Hz phone GPS
  from ±1 s to a few hundredths (`core.test.ts` checks 1 Hz against 20 Hz).
- **Valid runs** must cross every gate in order, pass at least 90% of the 100 m checkpoints, stay within 60 m of the
  route, and show no impossible speed jumps.
- **Pace notes**: the route is resampled every 5 m, curvature is measured through three-point circles, and corners are
  graded by their tightest radius: 1 (< 20 m) to 6 (< 200 m), plus hairpin, square and kink. Modifiers (tightens,
  opens, long) and links (into, distances) are worked out from the same profile.
- **Callouts** are spoken `leadSeconds × speed` before each corner, clamped between 50 and 350 m. Hazards within
  25 m of the line are called first. Other drivers' unconfirmed reports are called "Possible pothole" (or not at all,
  depending on the hazard settings).
- **Hazard reports** for everyone are limited to one every 30 s, 10 an hour and 5 per run, and must be made within
  150 m of the spot. The same type within 50 m counts as a confirmation instead of a new report. The server applies
  the same limits, and much stricter ones (one every 10 minutes, 2 an hour) to anyone with 3 reports voted away in
  30 days. Personal hazards stay on the phone and have no limits.
- **Music**: on iPhone the app's audio session is switched on only while a callout is speaking, so music from other
  apps lowers (or pauses) for just that moment. iOS sets how much it lowers; the callout volume setting changes the
  balance. Android's text-to-speech doesn't take audio focus, so music keeps playing at full volume there.

For leaderboard-grade timing, plan to support external 10–25 Hz GNSS receivers over Bluetooth. They can feed the
same `RunTimer.push()` used by phone GPS.

## Commands

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npm run lint
```

After editing `src/core/affiliate.ts`, copy it to the server (a test fails until you do):

```bash
npm run sync:shared
```

The database tests run against scratch Postgres 15+ databases (the hazard tests also need PostGIS):

```bash
psql -v ON_ERROR_STOP=1 -d pacenote_test -f supabase/tests/partners_test.sql
```

```bash
psql -v ON_ERROR_STOP=1 -d pacenote_hazards_test -f supabase/tests/hazards_test.sql
```

## Partner program (Pacenote Partners)

Modelled on the Meridian Fleet design: partners earn **10%** of what Pacenote receives from each customer they bring
in, for the customer's first **12 months**, plus a **1%** override on sales by partners they recruited (two levels
only). Commissions are held **30 days** for refunds and paid monthly once a partner's balance reaches **$50**. Every
rate and rule lives in `src/core/affiliate.ts` (`PARTNER_PROGRAM`), which the app and the server share.

How a sale is attributed:

1. A viewer opens a partner link (`pacenote://r/CODE`, or `https://<your domain>/r/CODE` once
   `EXPO_PUBLIC_LINK_BASE` is set) or types the code under **You → Partner code**. A typed code beats a link; otherwise
   the latest wins, for 60 days.
2. When they sign in, the code is attached to their account (`claim_referral`).
3. Subscription payments reach the `revenuecat-webhook` edge function, which records the payment and the commission
   lines. Refunds reverse unpaid commissions and claw back paid ones.
4. `create_payouts()` batches monthly payouts for partners with a tax form on file. Sending the money (PayPal or
   Stripe) and marking payouts `sent` is a manual step for now.

Switching it on:

1. Create a Supabase project and set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in `.env`.
2. Apply `supabase/migrations/0001_init.sql`, then `0002_accounts_partners.sql`, then
   `0003_hazard_verification.sql` (shared hazards).
3. In Supabase **Authentication → Email templates**, make the sign-in email include the code: `{{ .Token }}`.
4. Deploy the webhook and set its secret:

   ```bash
   supabase functions deploy revenuecat-webhook --no-verify-jwt
   ```

   ```bash
   supabase secrets set REVENUECAT_WEBHOOK_AUTH="Bearer <a long random value>"
   ```

5. In RevenueCat, add a webhook to `https://<project>.supabase.co/functions/v1/revenuecat-webhook` with the same
   Authorization value. When subscriptions are added to the app, call `Purchases.logIn(user.id)` after sign-in so
   payments can be matched to referrals.
6. Approve partners by setting `partners.status = 'approved'` (and `tax_form` once their W-9 or W-8BEN is in).

Without a web domain, partner links only open the app where it's already installed. The App Store doesn't pass a link
through an install, so new users rely on typing the code. A small landing page at your domain that shows the code and
links to the store fixes that.

## Roadmap

**Phase 2: subscriptions and sharing.** Pro subscriptions through RevenueCat (which also feeds partner commissions),
Sign in with Apple and Google, sync tracks, runs and hazards, and
friends, so the server leaderboard (`track_leaderboard`) only counts runs set inside a scheduled event window.
Organizers enter the closure or permit reference for each event.

**Phase 3: crew.** Push-to-talk voice via LiveKit (WebRTC) and opt-in live locations via Supabase Realtime, sent only
during a session and only to your crew.

**Phase 4: polish.** Offline map packs for stages without signal, background location, external GNSS, track
thumbnails from map snapshots, and recorded-drive track building with map matching.

## Before release

- Have a lawyer review the agreement text, the terms of service, liability, the privacy policy and the partner rules
  (`src/app/partners.tsx`).
- App Store and Play reviewers will look closely at a timing app. Lead with the event and closed-road framing in the
  listing and screenshots.
- Location data is sensitive. Keep sharing opt-in, scoped to a session and visible to the user.

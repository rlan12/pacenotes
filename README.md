# Pacenote

Closed-road motorsport for your phone. Build stages from real roads, hear every corner called out, and time runs
against your crew.

> **Pacenote is only for roads that are officially closed to public traffic**, with spotters in place. Users must
> accept a safety agreement on first launch, and must confirm a closed-road checklist before arming the timer for
> each live session.

No AI is used in the app. Pace notes come from road geometry, timing from GPS, and callouts from the phone's
built-in text-to-speech voice.

## What works today

| Area | Status |
| --- | --- |
| Safety agreement (versioned, timestamped, blocks the whole app until accepted) | ✅ |
| 3D map: Mapbox Standard style with 3D buildings, terrain, day/dusk/night lighting | ✅ (needs a Mapbox token) |
| Track builder: tap points → snapped to roads → gates and pace notes generated | ✅ |
| Timing: interpolated gate crossings, sectors, laps, shortcut and GPS-glitch detection | ✅ tested |
| Callouts: rally-style notes ("Left 4 tightens, 100, into hairpin right") timed to your speed | ✅ tested |
| Hazards: long-press map or one-tap "Mark hazard" while driving; announced before you reach them | ✅ |
| Live delta to your best, ghost car, sector colours, chase camera | ✅ |
| Desk simulation: drive any stage virtually to test callouts and timing | ✅ |
| Leaderboards | ✅ on device · server version in phase 2 |
| Accounts, sharing, friends, crews, events | 🟡 schema written (`supabase/`), app wiring is phase 2 |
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
  core/                Pure TypeScript engine (no React Native), unit-tested
    geo.ts             Distances, bearings, projection onto the route
    gates.ts           Timing gates and interpolated crossing detection
    timing.ts          Run timer state machine, validation, live delta
    paceNotes.ts       Corner detection and rally grading from geometry
    callouts.ts        When to speak each note, hazard warnings
    simulate.ts        Physics-based virtual drive for testing
  components/          Glass UI, 3D track model, map, HUD
  services/            Location, speech, routing, haptics
  state/store.ts       Persisted app state (on-device)
supabase/migrations/   Backend schema for phase 2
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
  25 m of the line are called first.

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

## Roadmap

**Phase 2: accounts and sharing.** Supabase auth (Sign in with Apple and Google), sync tracks, runs and hazards, and
friends, so the server leaderboard (`track_leaderboard`) only counts runs set inside a scheduled event window.
Organizers enter the closure or permit reference for each event.

**Phase 3: crew.** Push-to-talk voice via LiveKit (WebRTC) and opt-in live locations via Supabase Realtime, sent only
during a session and only to your crew.

**Phase 4: polish.** Offline map packs for stages without signal, background location, external GNSS, track
thumbnails from map snapshots, and recorded-drive track building with map matching.

## Before release

- Have a lawyer review the agreement text, the terms of service, liability and the privacy policy.
- App Store and Play reviewers will look closely at a timing app. Lead with the event and closed-road framing in the
  listing and screenshots.
- Location data is sensitive. Keep sharing opt-in, scoped to a session and visible to the user.

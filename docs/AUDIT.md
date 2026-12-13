# Phase 1 Audit

Date: 2026-12-11  
Project path: `E:\bus traking web` (the original folder, kept in place)  
Backup: `C:\Users\Admin\AppData\Local\Temp\openbus-backup-20261211-200402`

## Summary

The existing app was a promising real-time prototype: working demo simulation,
Leaflet map, driver GPS streaming, and a basic Firebase structure. It was not
yet secure or feature-complete:

- student auth existed but is no longer required;
- the public bus record leaked driver name and UID;
- the README's database rules allowed any authenticated user to write any bus;
- the driver could type any bus number;
- a stopped trip kept its last public coordinates;
- a heartbeat could keep an old GPS fix looking "live";
- Firebase was not configured (only `databaseURL` was filled);
- no invitations, Cloud Functions, trip history, merge workflow, tests or
  deployment configuration existed.

## Findings

| # | Severity | Finding | Status |
| - | -------- | ------- | ------ |
| 1 | Critical | `firebase-config.js` has only `databaseURL` filled; every other key is a `YOUR_...` placeholder, so the app silently runs in demo mode. | Documented; real config still required. |
| 2 | Critical | README rules used `publicBuses/.write: auth != null`, allowing any authenticated account (including a former student account) to write any bus. | Replaced with a draft rules file restricted to driver claim + assigned bus. Needs emulator testing. |
| 3 | Critical | No trusted backend for driver invitations, custom claims, merges or trip history. | Planned in Phases 4, 5 and 7. |
| 4 | High | Driver dashboard published `driverName` and `driverId` in the public bus node. | Fixed: public payload no longer contains either field. |
| 5 | High | Driver could type any bus number and route, self-assigning a bus. | Not fixed yet; Phase 5 will require an assigned bus. |
| 6 | High | Ending a trip kept the last lat/lng publicly visible. | Fixed: stop trip clears public coordinates and sets `isTracking: false`. |
| 7 | High | Heartbeat refreshed `updatedAt` even when GPS had stopped, making stale locations look live. | Fixed: heartbeat only refreshes after a recent GPS fix. |
| 8 | High | Student login/registration/dashboard existed against the new requirements. | Removed from the live app; archived to `archive/student-auth/`. |
| 9 | Medium | Student branches inside `auth.js` and `dashboard.js` added dead code and role confusion. | Removed. Driver-only flow remains. |
| 10 | Medium | Map/Leaflet CDN had no Subresource Integrity. | Fixed: pinned Leaflet 1.9.4 with SHA-384 SRI and `crossorigin`. |
| 11 | Medium | No Content-Security-Policy or hosting security headers. | Added draft `firebase.json` headers including CSP, HSTS, frame denial and permissions policy. |
| 12 | Medium | No tests. | Added Node unit/static tests. |
| 13 | Medium | Tracker only supported select + map; no search, favorites, stops, ETA, merge announcements or connectivity warnings. | Implemented in Phase 2. |
| 14 | Medium | Merge data model did not exist publicly. | Tracker now understands `mergedInto`, `mergedAt`, `mergeNote`, resolves chains safely and redirects. Backend writer still pending. |
| 15 | Medium | `sample-data.json` is unused reference data. | Kept as a seed/reference file; not loaded by the app. |
| 16 | Low | Dead `script.js` only redirected from the homepage. | Archived with student pages. |
| 17 | Low | Emoji-only UI and basic inline styles; not product-quality or fully accessible. | Replaced with a responsive design system, accessible labels and focus states. |
| 18 | Low | No local server instructions beyond `python -m http.server`. | Added a zero-dependency Node server (`npm run serve`). |
| 19 | Info | Git and the Firebase CLI are not installed. No version control exists. | A full backup was made. Recommend installing Git and Firebase CLI before deployment. |
| 20 | Info | The database URL belongs to project `college-bus-tracker-e75b3`. | Do not share service-account keys. Confirm ownership before deploying rules. |

## Files removed from the live app (archived, not deleted)

- `student-login.html`
- `student-register.html`
- `student-dashboard.html`
- `script.js`

Archive location: `archive/student-auth/`.

## Files created

- `lib/bus-status.js`
- `lib/favorites.js`
- `lib/merge.js`
- `lib/tracker-map.js`
- `tests/bus-status.test.js`
- `tests/favorites.test.js`
- `tests/merge.test.js`
- `tests/static.test.js`
- `tools/serve.js`
- `package.json`
- `.gitignore`
- `firebase.json`
- `database.rules.json`
- `.firebaserc.example`
- `DEVELOPMENT_PLAN.md`
- `docs/AUDIT.md`

## Files rewritten or significantly changed

- `index.html` — landing page with exactly two primary actions.
- `track-bus.html` — full tracker UI.
- `track-bus.js` — search, favorites, statuses, merge redirect, warnings, map.
- `style.css` — new design system and responsive layouts.
- `driver-login.html` — accessible driver-only login.
- `driver-dashboard.html` — clearer safety/demo messaging.
- `auth.js` — driver-only login and role-claim check.
- `dashboard.js` — driver-only guard; demo banner.
- `driver-dashboard.js` — removes personal data, clears location on stop,
  protects against stale heartbeats and warns on connection loss.
- `demo-buses.js` — added stops and stop metadata.
- `README.md` — current, honest project documentation.

## Preserved

- Firebase modular SDK loading with demo fallback.
- Realtime store abstraction (`realtime-store.js`).
- Leaflet map and animated marker/trail.
- Driver start/end trip and GPS streaming.
- Public tracking in demo mode.
- Existing `sample-data.json`.

## Verification performed in this phase

- Static inspection of every original file.
- Node syntax/import checks for new modules (see test run results in the
  conversation).
- Unit tests for status logic, favorites, merge resolution and static
  invariants.
- Manual browser tests of homepage, tracker, demo movement and driver demo
  broadcast (to be recorded after the local server run).

## Next steps

1. Configure Firebase and test the rules in the Emulator Suite.
2. Build the Cloud Functions scaffold.
3. Implement secure invitations (Phase 4) and bus assignment (Phase 5).
4. Add the driver merge workflow and backend validation (Phase 7).
5. Add private trip history.
6. Deploy and test on a real phone with HTTPS.

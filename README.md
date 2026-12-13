# CampusBus — College Bus Tracking & Management System

A mobile-first college bus tracker built with HTML, CSS, vanilla JavaScript,
Firebase Realtime Database, Firebase Authentication and Leaflet/OpenStreetMap.

- **Students:** open the tracker, search for a bus, and watch it live. No
  account, no registration.
- **Drivers:** sign in with an invitation-only account, start a trip, and share
  GPS location without interacting with the phone while driving.
- **Merges:** when a bus is merged into another bus, students following the old
  bus are redirected to the replacement bus and see a public announcement.

> **Current status:** Phase 1 (audit/restructure) and Phase 2 (public homepage +
  tracker) are implemented. The app is connected to the
  **`college-bus-tracker-e75b3`** Firebase project and reads live data; it only
  falls back to local demo mode if the script forces demo mode or the SDK cannot
  load. Secure invitations, the merge backend, trip history and hosting
  deployment are later phases.
> See [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) for exact progress.

---

## Quick start (local)

Requirements: **Node.js 20+** (Node 24 is installed on this machine).

```powershell
cd "E:\bus traking web"
npm run serve
```

Open <http://127.0.0.1:8000>.

There are no npm dependencies to install. The dev server only serves files —
ES modules cannot run from `file://` URLs.

### Demo mode

The app automatically falls back to local demo mode when the Firebase web
config is incomplete or the Firebase SDK cannot be loaded. To force demo mode
during development, temporarily change this line in `firebase-config.js`:

```js
let isFirebaseConfigured = false; // force local demo — never deploy this
```

In demo mode:

- Three simulated buses (100, 105, 110) move around Chennai.
- The driver dashboard has a **Use simulated GPS** button.
- A driver tab broadcasts to other tabs in the same browser through
  `localStorage` + `BroadcastChannel`.
- The public tracker shows a clear **LOCAL DEMO MODE** warning. It never
  pretends simulated data is real.
- Nothing is written to the real Realtime Database.

Restore `let isFirebaseConfigured = configLooksComplete;` before deploying.

### What works right now (tested)

- Homepage with exactly two primary actions: **Track My Bus** and
  **Driver Login**.
- Public tracker with:
  - searchable bus list,
  - live Leaflet map with a preview marker for every bus that has a position,
  - tap a preview marker (or a list card) to track that bus with an animated
    marker, trail, accuracy circle and stop markers,
  - statuses: active, inactive, delayed, merged, signal lost, offline,
  - last GPS update time, speed, accuracy and approximate next-stop ETA,
  - route/stop list when a bus publishes stops,
  - merge announcements derived from `publicBuses/<key>/mergedInto`,
  - automatic redirect from a merged bus to the replacement bus,
  - favorites saved on the device only,
  - online/offline, stale-GPS and Firebase-read warnings,
  - deep links such as `track-bus.html?bus=100`,
  - mobile and desktop layouts.
- Driver login page that accepts the `role: "driver"` custom claim or a
  database registration (`drivers/<uid>/email`) when Firebase is configured.
- Driver dashboard with start/end trip and live GPS (or simulated GPS in demo
  mode). The public payload no longer contains driver name or driver UID.
- Live GPS is allowed only during service hours, **7:00–9:30 AM and
  4:30–6:30 PM IST**. In live mode, opening the dashboard inside a window with
  location permission already granted starts sharing automatically; a trip is
  stopped and its public position cleared when the window ends.
- The bus number is registered to the driver's account, so it is loaded
  automatically on the next sign-in. The dashboard shows the registered bus
  with an **Edit** button instead of asking for it again. Cross-device sync
  needs the updated `drivers` rules to be deployed; until then the bus is also
  cached on the device so the same phone never asks twice.
- An **Invite driver** button creates the driver's Firebase login with the
  temporary password `driver`, records the email at `drivers/<uid>/email`, and
  then prepares an invitation email, WhatsApp message or copyable text with the
  login link. The invited driver can sign in immediately and change the
  password from the dashboard. This is a simple client-side flow, **not** the
  secure Phase 4 invitation backend, and the shared password is deliberately
  weak.
- A **Registered drivers** view lists every email saved by the invite flow with
  the driver's bus, route and last update. Any authorized driver (claim or
  registered email) can open it; it is not restricted to a separate admin role.
- Ending a trip removes the live latitude/longitude from the public record.
- A heartbeat only refreshes `updatedAt` when a recent GPS fix exists, so a
  paused phone cannot look "live" forever.
- Live mode hides any leftover demo record (`isDemo: true`) so simulated
  buses never appear in the public feed.
- Security Rules draft for public reads and driver-only writes.
- Unit tests for bus state, ETA helpers, service windows, favorites and merge
  resolution.

### Not built yet / placeholders

Be honest about these in a demo or viva:

- **The updated `database.rules.json` must be deployed** before invitations can
  save `drivers/<uid>/email` or invited drivers can sign in. With the old rules,
  the invite shows a permission error and login cannot verify the registration.
- **Hosting is not deployed yet.** The Firebase project and Realtime Database
  are connected and readable, but `https://college-bus-tracker-e75b3.web.app`
  still returns "Site Not Found" until `firebase deploy --only hosting` runs.
- **Secure driver invitations** (tokens, 24-hour expiry, revocation, audit,
  bootstrap) are **not implemented yet**. The current invite button creates the
  login from browser code with the shared temporary password `driver`; it does
  not set an admin-managed custom claim. Invited drivers can change their own
  password from the dashboard, but there is no forgotten-password reset yet.
- **Driver directory privacy:** the **Registered drivers** view exposes every
  registered driver email to any authorized driver. There is no separate admin
  role or per-field restriction yet; add an admin claim if that list must be
  private.
- **Merge request/accept/reject backend** is **not implemented yet**. The
  public tracker already understands merge fields, but no driver UI or Cloud
  Function writes them yet.
- **Route/stop editing and a bus registry** are not implemented yet. A driver
  can register one bus to their own account, but there is no admin view of
  registration numbers, routes or ordered stops.
- **Bus edits are self-service.** `drivers/<uid>/assignedBus` is writable by
  that signed-in driver so the registration persists across devices. Replace
  this with admin-assigned buses in Phase 5 if drivers must not choose their
  own bus.
- **Trip history** and **push notifications** are not implemented yet.
- **ETA is approximate**: current speed + straight-line distance. It is not
  road routing and is labelled as an estimate.
- Security Rules have been written but **not yet tested in the Firebase
  Emulator Suite**.
- Demo mode is intentionally open and is **not** a production security model.

---

## Project structure

```text
index.html                 Homepage (two primary actions)
track-bus.html             Public tracker
track-bus.js               Tracker controller
driver-login.html          Driver login
driver-dashboard.html      Driver trip controls
auth.js                    Driver login form logic
dashboard.js               Driver dashboard auth guard
driver-dashboard.js        GPS streaming / trip start-stop
firebase-config.js         Firebase initialisation + demo fallback
realtime-store.js          Shared public bus store (Firebase or demo)
demo-buses.js              Demo routes, stops and movement simulator

lib/
  bus-status.js            Pure status/time/ETA helpers (tested)
  tracking-window.js       Service-hour gate in IST (tested)
  favorites.js             Device-local favorites (tested)
  merge.js                 Cycle-safe merge resolution (tested)
  tracker-map.js           Leaflet wrapper
  driver-invite.js         Invited-driver account registration (tested)
  driver-directory.js      Registered-driver list formatting (tested)
  password.js              Password-change validation (tested)

style.css                  Design system (blue/white, green/red accents)
database.rules.json        Realtime Database Security Rules draft
firebase.json              Hosting headers, CSP and emulator ports

tests/                     Node test runner tests
tools/serve.js             Zero-dependency local static server
archive/student-auth/      Removed student pages kept for reference
docs/AUDIT.md              Phase 1 audit and fixed issues
```

---

## Public data model

Only this node is publicly readable:

```text
publicBuses/
  <busKey>/
    busNumber       string
    routeName       string
    status          active | inactive | delayed | merged
    isTracking      boolean
    isDemo          boolean
    lat, lng        number | null
    speedKph        number | null
    heading         number | null
    accuracy        number | null
    updatedAt       number (ms)
    tripStartedAt   number
    tripEndedAt     number
    mergedInto      string (busKey of replacement bus)
    mergedAt        number
    mergeNote       string
```

Private / not public:

- `drivers/<uid>` — driver profile, registered email, assigned bus (readable by
  authorized drivers for the directory)
- `invitations/**` — invitation tokens and recipient binding
- `invitationAudit/**` — invitation audit trail
- `tripHistory/<uid>/**` — private trip history
- `mergeRequests/**` — driver-only merge workflow

Driver names and UIDs are **not** written into `publicBuses`.

---

## Security model (intended)

1. **Public read:** `publicBuses` is readable; everything else is denied by
   default.
2. **Public write:** denied.
3. **Driver write:** a signed-in user with the custom claim
   `role: "driver"`, **or** an account whose email is registered at
   `drivers/<uid>/email`, may write only the bus key stored at
   `drivers/<uid>/assignedBus`.
4. **Registration:** an authorized driver may create `drivers/<uid>/email` for a
   newly invited account. The value cannot be changed once written, and a
   registered driver may edit only their own bus assignment.
5. **Driver directory:** authorized drivers may read the `drivers` node to see
   registered emails and assignments. Unauthenticated visitors still cannot
   read it, and there is no separate admin-only role yet.
6. **Custom claims:** the secure path still assigns driver privileges with the
   Firebase Admin SDK, never from browser code. The invite button's client-side
   account creation is a temporary convenience, not the final model.
7. **Invitations:** tokens are single-use, expire after 24 hours, are bound to
   the recipient, and are created/validated by trusted Cloud Functions.
8. **Service account:** never placed in frontend files. Add only to Cloud
   Functions environment/secret configuration.
9. **Merge:** backend validates both drivers, active trips, route compatibility,
   duplicate/circular requests and applies updates atomically. Accepting a
   request does not mean passengers have physically transferred; a separate
   confirmation step is required.

`database.rules.json` is a **draft**. It must be tested with the Emulator Suite
before production. Frontend redirects and hidden buttons are UX only; Rules and
Functions are the real boundary.

### Privacy note for the viva

Live bus positions are intentionally public while a trip is active. This means
anyone with the link could observe a bus's recent path. That is acceptable for
a college shuttle only if:

- the public record contains **no driver identity**,
- publishing stops when the trip ends (implemented),
- stale live positions stop being presented as live (implemented),
- historical GPS is stored privately, not in `publicBuses`,
- students know the map is approximate.

---

## Firebase setup (when you are ready)

1. Create a Firebase project and enable **Realtime Database**.
2. Enable **Authentication → Sign-in method → Email/Password**.
3. Copy the web app config into `firebase-config.js` (replace every `YOUR_...`
   value; keep the database URL).
4. Install the Firebase CLI (`npm i -g firebase-tools`), copy
   `.firebaserc.example` to `.firebaserc`, and set your project ID.
5. Deploy rules and hosting:

   ```powershell
   firebase login
   firebase deploy --only database,hosting
   ```

   Without the CLI, open **Firebase Console → Realtime Database → Rules** and
   paste the contents of `database.rules.json`, then publish. The invite flow,
   invited-driver login and the **Registered drivers** directory all need these
   rules. If the dashboard reports “Firebase denied reading the driver
   directory”, the deployed rules are still the old version.

6. Create the first driver with the Admin SDK (bootstrap is planned as a
   one-time Cloud Function):

   ```js
   await getAuth().setCustomUserClaims(uid, { role: "driver" });
   await getDatabase().ref(`drivers/${uid}`).set({
     role: "driver",
     assignedBus: "100",
     displayName: "Driver Name",
     canInviteDrivers: true,
     createdAt: Date.now()
   });
   ```

7. Sign in on `driver-login.html`, start a trip, and open
   `track-bus.html?bus=100`.

> **Billing:** the Spark (free) plan is enough for hosting, auth and the
> Realtime Database at this scale. Cloud Functions may require the Blaze
> pay-as-you-go plan. Do not enable Blaze without discussing it first.

---

## Tests

```powershell
npm test
```

The tests use Node's built-in test runner and cover:

- status transitions (active / demo / delayed / merged / inactive / stale),
- time and unit formatting,
- ETA and nearest-stop helpers,
- numeric bus sorting,
- favorites persistence and storage failures,
- merge chains, missing targets, circular merges and announcements,
- static checks: no student auth pages, homepage actions, Leaflet SRI, security
  rules shape and no service-account secrets.

Rules tests with the Firebase Emulator Suite are a Phase 9 task.

---

## Related documents

- [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md)
- [docs/AUDIT.md](docs/AUDIT.md)

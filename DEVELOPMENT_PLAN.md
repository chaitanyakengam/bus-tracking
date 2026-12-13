# Development Plan

Status legend: ✅ done · 🟡 partial · ⬜ not started

## Phase 1 — Inspect and restructure existing code ✅

- [x] Read every existing HTML/CSS/JS file.
- [x] Back up the project before changes (timestamped copy in the system temp
      folder; no Git is installed).
- [x] Audit errors, incomplete features and unnecessary files.
- [x] Archive student login, registration and dashboard pages to
      `archive/student-auth/` (kept for reference, not served).
- [x] Remove student branches from `auth.js` and `dashboard.js`.
- [x] Remove the dead `script.js` homepage navigation.
- [x] Replace the homepage with two accessible primary actions.
- [x] Add `package.json`, local dev server, `.gitignore`, Firebase config draft.
- [x] Add unit tests and docs (`README.md`, `DEVELOPMENT_PLAN.md`,
      `docs/AUDIT.md`).

## Phase 2 — Public homepage and bus tracking interface ✅

- [x] Mobile-first blue/white design system, green active and red/warn accents.
- [x] Public tracking page with searchable bus list.
- [x] Interactive Leaflet map, marker animation, trail, accuracy, stop markers.
- [x] Statuses: active, inactive, delayed, merged, signal lost, offline.
- [x] Last GPS update, speed, accuracy and approximate ETA.
- [x] Route and stop list when stops are published.
- [x] Local favorites (no student account, no server profile).
- [x] Merge announcements and automatic replacement-bus redirect.
- [x] Online/offline, stale GPS and Firebase-read warnings.
- [x] Deep links (`?bus=100`), keyboard search, accessible labels.
- [x] Demo mode keeps working with simulated buses.
- [ ] Real route/stop data from drivers (depends on Phase 5).
- [ ] Push notifications (Phase 8).

## Phase 3 — Firebase driver authentication and authorization 🟡

- [x] Driver login form preserved.
- [x] Driver login accepts the `role: "driver"` claim or a
      database-registered email.
- [x] Dashboard guard hides controls until the claim or registration is
      verified.
- [x] Public payload no longer leaks driver name/UID.
- [x] Security Rules draft restricts writes to the assigned bus.
- [x] Configure the real Firebase project (`college-bus-tracker-e75b3`).
- [x] Verify live reads from the Realtime Database in the browser.
- [ ] Test signed-in / non-driver / driver access in the Emulator Suite.
- [x] Add a signed-in password-change flow.
- [ ] Add password reset (forgotten password) and session-expiry messaging.
- [ ] Add one-time first-driver bootstrap Cloud Function.

## Phase 4 — Secure driver invitations ⬜

- [x] Driver dashboard **Invite driver** button creates the login with the
      temporary password `driver`, records the email at `drivers/<uid>/email`,
      and prepares an email, WhatsApp or copyable message with the login link.
- [x] Registered drivers directory lists saved emails and bus assignments for
      authorized drivers.
- [ ] Replace the shared temporary password with an email-based activation link.
- [ ] Deploy the updated `database.rules.json` before inviting drivers.
- [ ] Cloud Functions scaffold with Admin SDK.
- [ ] Generate cryptographically random single-use tokens.
- [ ] 24-hour expiry and server-side validation.
- [ ] Bind token to intended verified recipient email.
- [ ] Revoke invitation.
- [ ] Assign `role: "driver"` and `drivers/<uid>` via Admin SDK.
- [ ] Explicit `canInviteDrivers` permission check.
- [ ] Invitation audit records.
- [ ] No public driver registration.
- [ ] Never expose service account credentials.

## Phase 5 — Bus registration, routes and stops 🟡

- [ ] Bus registry with bus number, registration number, route name.
- [ ] Route start/destination and ordered stops.
- [ ] Add/edit/remove stops from the driver dashboard.
- [x] Assign each driver to one bus (account-bound, dashboard Edit button).
- [x] Remove free-text bus number in production (use assignment).
- [ ] Validate stops and route data in Rules/Functions.

## Phase 6 — Live GPS tracking 🟡

- [x] Start/end trip controls with large buttons.
- [x] `watchPosition` high-accuracy GPS streaming.
- [x] Heartbeat and stale-fix protection.
- [x] Stop publishing live coordinates when a trip ends.
- [x] Internet-loss warning on the driver dashboard.
- [x] Fleet preview markers on the public map; tapping a marker (or list
      card) tracks that bus, with the other buses still visible around it.
- [x] Service-hour gate: 7:00–9:30 AM and 4:30–6:30 PM IST, with automatic
      trip stop when a window closes.
- [x] Automatic start inside a window when location permission is already
      granted.
- [ ] Driver status update UI (active/delayed).
- [ ] Background behaviour guidance / wake-lock testing.
- [ ] Private trip history writes.
- [ ] Production bus assignment enforcement.

## Phase 7 — Dynamic bus merging ⬜

- [ ] Driver merge request UI (only while safely stopped).
- [ ] Target driver accept/reject UI.
- [ ] Backend validation: drivers, active trips, route compatibility, capacity.
- [ ] Duplicate and circular merge prevention.
- [ ] Atomic database update (bus assignment + announcement).
- [ ] Public merge announcement node.
- [ ] Redirect students from old bus to replacement.
- [ ] Separate "transfer physically completed" confirmation.
- [ ] Private merge audit/history entry.

## Phase 8 — ETA, notifications and favorites 🟡

- [x] Local favorites.
- [x] Approximate straight-line ETA with clear disclaimer.
- [ ] Real road-based ETA (only if a free option is available).
- [ ] Firebase Cloud Messaging / web push permission flow.
- [ ] Merge notification to affected students.
- [ ] Favorites stay usable without accounts.

## Phase 9 — Security testing and bug fixes ⬜

- [ ] Firebase Emulator Suite with Auth + Realtime Database.
- [ ] Rules tests for public read, public write denial, driver-only write,
      assigned-bus isolation, private node denial.
- [ ] Invitation token replay/expiry/revocation tests.
- [ ] Merge authorization and circularity tests.
- [ ] Cross-browser mobile testing.
- [ ] Accessibility pass (focus order, contrast, screen reader labels).
- [ ] Performance pass on low-end devices.

## Phase 10 — Deployment and documentation ⬜

- [ ] Create Firebase project, deploy rules and hosting.
- [ ] Configure production driver accounts.
- [ ] Verify HTTPS and security headers.
- [ ] Final README, screenshots and demo script.
- [ ] Viva notes: architecture, data model, security trade-offs, limitations.

---

## Recommended next step

Finish **Phase 3** by configuring a real Firebase project and testing the
current rules in the Emulator Suite. Then build **Phase 4 (invitations)** and
**Phase 5 (bus assignment)** together, because a driver must have an assigned
bus before invitation acceptance is meaningful.

## Decisions / constraints to remember

- No student accounts, ever. Favorites are local only.
- No admin dashboard; trusted operations are Cloud Functions.
- Free-tier compatible. Ask before enabling paid Firebase billing.
- Frontend guards are not security. Rules and Functions are.
- Do not claim a feature works until it is tested.

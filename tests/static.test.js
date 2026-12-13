import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function read(relativePath) {
    return readFileSync(join(ROOT, relativePath), "utf8");
}

test("homepage has exactly two primary actions", () => {
    const html = read("index.html");

    assert.match(html, /href="track-bus\.html"/);
    assert.match(html, /href="driver-login\.html"/);

    const primaryActions = html.match(
        /class="btn btn-(?:primary|outline) btn-xl"/g
    ) || [];

    assert.equal(primaryActions.length, 2);
});

test("student authentication is absent from the live app", () => {
    const html = read("index.html");
    const auth = read("auth.js");
    const dashboard = read("dashboard.js");

    assert.doesNotMatch(html, /student-(login|register|dashboard)/i);
    assert.doesNotMatch(auth, /createUserWithEmailAndPassword/);
    assert.doesNotMatch(auth, /studentForm|registerForm|studentEmail/);
    assert.doesNotMatch(dashboard, /data-role="student"|student-dashboard/);
});

test("driver auth still checks the driver custom claim", () => {
    const auth = read("auth.js");
    const dashboard = read("dashboard.js");

    assert.match(auth, /getIdTokenResult/);
    assert.match(auth, /token\.claims\.role === "driver"/);
    assert.match(auth, /hasDriverRecord/);
    assert.match(dashboard, /token\.claims\.role === "driver"/);
    assert.match(dashboard, /hasDriverRecord/);
});

test("public tracker includes search, map, favorites and merge UI", () => {
    const html = read("track-bus.html");
    const js = read("track-bus.js");

    assert.match(html, /id="busSearch"/);
    assert.match(html, /id="favoritesOnly"/);
    assert.match(html, /id="map"/);
    assert.match(html, /id="mergeBanner"/);
    assert.match(js, /resolveMergeTarget/);
    assert.match(js, /isDemoMode/);
    assert.match(js, /navigator\.onLine/);
});

test("tracker map previews every bus and tracks the selected one", () => {
    const html = read("track-bus.html");
    const js = read("track-bus.js");
    const map = read("lib/tracker-map.js");

    assert.match(html, /id="mapEmpty"/);
    assert.match(map, /renderOverview/);
    assert.match(map, /previewMarkers/);
    assert.match(map, /onSelectBus/);
    assert.match(js, /renderOverview/);
    assert.match(js, /onSelectBus/);
    assert.match(js, /trackerMap\.update/);
});

test("Leaflet is pinned with Subresource Integrity", () => {
    const html = read("track-bus.html");

    assert.match(html, /leaflet@1\.9\.4/);
    assert.match(html, /integrity="sha384-/);
    assert.match(html, /crossorigin="anonymous"/);
});

test("required project files exist", () => {
    const files = [
        "index.html",
        "track-bus.html",
        "track-bus.js",
        "driver-login.html",
        "driver-dashboard.html",
        "auth.js",
        "dashboard.js",
        "driver-dashboard.js",
        "style.css",
        "firebase-config.js",
        "realtime-store.js",
        "lib/bus-status.js",
        "lib/tracking-window.js",
        "lib/favorites.js",
        "lib/merge.js",
        "lib/tracker-map.js",
        "database.rules.json",
        "firebase.json",
        "README.md",
        "DEVELOPMENT_PLAN.md",
        "docs/AUDIT.md"
    ];

    files.forEach((file) => {
        assert.ok(existsSync(join(ROOT, file)), file + " should exist");
    });
});

test("removed student pages are archived, not deleted", () => {
    [
        "student-login.html",
        "student-register.html",
        "student-dashboard.html",
        "script.js"
    ].forEach((file) => {
        assert.ok(
            existsSync(join(ROOT, "archive", "student-auth", file)),
            file + " should be archived"
        );
        assert.ok(
            !existsSync(join(ROOT, file)),
            file + " should not be in the live root"
        );
    });
});

test("frontend config contains no service account secrets", () => {
    const config = read("firebase-config.js");

    assert.doesNotMatch(config, /BEGIN PRIVATE KEY|private_key|client_email/i);
});

test("security rules default to public read only for public buses", () => {
    const rules = JSON.parse(read("database.rules.json"));

    assert.equal(rules.rules.publicBuses[".read"], true);
    assert.equal(rules.rules.invitations[".read"], false);
    assert.equal(rules.rules.invitationAudit[".read"], false);
    assert.equal(rules.rules.tripHistory[".write"], false);
    assert.equal(rules.rules.mergeRequests[".write"], false);
    assert.equal(rules.rules.announcements[".write"], false);

    const busWrite = rules.rules.publicBuses.$busKey[".write"];
    assert.match(busWrite, /auth\.token\.role === 'driver'/);
    assert.match(busWrite, /assignedBus/);
});

test("hosting config includes a restrictive CSP and security headers", () => {
    const config = JSON.parse(read("firebase.json"));
    const headers = config.hosting.headers[0].headers;
    const csp = headers.find(
        (header) => header.key === "Content-Security-Policy"
    );
    const permissions = headers.find(
        (header) => header.key === "Permissions-Policy"
    );

    assert.ok(csp);
    assert.match(csp.value, /default-src 'self'/);
    assert.match(csp.value, /frame-ancestors 'none'/);
    assert.ok(permissions);
    assert.match(permissions.value, /geolocation=\(self\)/);
});

test("driver dashboard no longer publishes driver identity", () => {
    const driver = read("driver-dashboard.js");

    assert.doesNotMatch(driver, /driverName|driverId/);
    assert.match(driver, /lat: null/);
    assert.match(driver, /lng: null/);
});

test("driver dashboard requires the driver to enter trip details", () => {
    const html = read("driver-dashboard.html");

    assert.match(
        html,
        /id="busNumberInput"[\s\S]*?placeholder="e\.g\. 100"/
    );
    assert.doesNotMatch(html, /id="busNumberInput"[^>]*\bvalue=/);
    assert.doesNotMatch(html, /id="routeNameInput"[^>]*\bvalue=/);
});

test("driver dashboard enforces service hours and a saved bus", () => {
    const html = read("driver-dashboard.html");
    const js = read("driver-dashboard.js");
    const lib = read("lib/tracking-window.js");

    assert.match(html, /id="assignmentBox"/);
    assert.match(html, /id="editBus"/);
    assert.match(html, /id="saveBus"/);

    assert.match(js, /getTrackingSchedule/);
    assert.match(js, /assignedBus/);
    assert.match(js, /maybeAutoStart/);

    assert.match(lib, /7 \* 60/);
    assert.match(lib, /9 \* 60 \+ 30/);
    assert.match(lib, /16 \* 60 \+ 30/);
    assert.match(lib, /18 \* 60 \+ 30/);
});

test("driver dashboard can invite another driver", () => {
    const html = read("driver-dashboard.html");
    const js = read("driver-dashboard.js");

    assert.match(html, /id="inviteDriver"/);
    assert.match(html, /id="inviteDialog"/);
    assert.match(html, /id="inviteEmail"/);
    assert.match(html, /id="emailInvite"/);
    assert.match(html, /id="whatsappInvite"/);
    assert.match(html, /id="copyInvite"/);
    assert.match(js, /showModal/);
    assert.match(js, /navigator\.clipboard\.writeText/);
    assert.match(js, /mailto:/);
    assert.match(js, /wa\.me/);
});

test("invited drivers are registered by email in the database", () => {
    const rules = JSON.parse(read("database.rules.json"));
    const driver = rules.rules.drivers.$uid;
    const busWrite = rules.rules.publicBuses.$busKey[".write"];

    /* The invited driver can read their own record without a custom claim. */
    assert.match(driver[".read"], /auth\.uid === \$uid/);

    /* Only an authorized driver may create the email, and it cannot change. */
    assert.ok(driver.email);
    assert.match(driver.email[".write"], /data\.exists/);
    assert.match(driver.email[".validate"], /contains\('@'\)/);

    /* Registered drivers may write their own assignment and bus position. */
    assert.match(driver.assignedBus[".write"], /email/);
    assert.match(busWrite, /email/);

    const js = read("driver-dashboard.js");
    const registrar = read("lib/driver-invite.js");

    assert.match(js, /createDriverRegistrar/);
    assert.match(registrar, /DEFAULT_DRIVER_PASSWORD = "driver"/);
    assert.match(registrar, /createUserWithEmailAndPassword/);
    assert.match(registrar, /initializeApp/);
    assert.match(registrar, /deleteApp/);
    assert.match(registrar, /drivers\/" \+ uid \+ "\/email/);
});

test("driver login accepts the claim or a database registration", () => {
    const login = read("auth.js");
    const dashboard = read("dashboard.js");

    assert.match(login, /token\.claims\.role === "driver"/);
    assert.match(login, /drivers\/" \+ uid \+ "\/email/);
    assert.match(dashboard, /token\.claims\.role === "driver"/);
    assert.match(dashboard, /hasDriverRecord/);
});

test("driver dashboard offers a password change", () => {
    const html = read("driver-dashboard.html");
    const js = read("driver-dashboard.js");

    assert.match(html, /id="changePassword"/);
    assert.match(html, /id="passwordDialog"/);
    assert.match(html, /id="currentPassword"/);
    assert.match(html, /id="newPassword"/);
    assert.match(html, /id="confirmPassword"/);
    assert.match(js, /reauthenticateWithCredential/);
    assert.match(js, /updatePassword/);
    assert.match(js, /validatePasswordChange/);
});

test("authorized drivers can view the registered driver directory", () => {
    const rules = JSON.parse(read("database.rules.json"));
    const html = read("driver-dashboard.html");
    const js = read("driver-dashboard.js");

    assert.match(
        rules.rules.drivers[".read"],
        /auth\.token\.role === 'driver'/
    );
    assert.match(rules.rules.drivers[".read"], /email/);
    assert.match(html, /id="viewDrivers"/);
    assert.match(html, /id="driversDialog"/);
    assert.match(html, /id="driversList"/);
    assert.match(js, /listRegisteredDrivers/);
    assert.match(js, /firebase\.ref\(db, "drivers"\)/);
});

test("permission errors are detected without relying on error.code", () => {
    const helper = read("lib/firebase-errors.js");

    assert.match(helper, /isPermissionDenied/);
    assert.match(helper, /permission_denied/);
    assert.match(helper, /message/);

    ["auth.js", "dashboard.js", "driver-dashboard.js"].forEach((file) => {
        assert.match(read(file), /isPermissionDenied/);
    });
});

test("drivers can update only their own bus assignment", () => {
    const rules = JSON.parse(read("database.rules.json"));
    const driver = rules.rules.drivers.$uid;

    assert.match(driver.assignedBus[".write"], /auth\.uid === \$uid/);
    assert.match(driver.routeName[".write"], /auth\.uid === \$uid/);
    assert.equal(driver[".write"], false);
});

test("package scripts are present", () => {
    const pkg = JSON.parse(read("package.json"));

    assert.equal(pkg.scripts.serve, "node tools/serve.js");
    assert.equal(pkg.scripts.test, "node --test tests/*.test.js");
    assert.equal(pkg.type, "module");
});

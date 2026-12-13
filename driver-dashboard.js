import {
    auth,
    db,
    firebase,
    firebaseConfig,
    isFirebaseConfigured
} from "./firebase-config.js";
import { publishBus, sanitizeBusKey } from "./realtime-store.js";
import { createDemoSimulator } from "./demo-buses.js";
import {
    DEFAULT_DRIVER_PASSWORD,
    createDriverRegistrar
} from "./lib/driver-invite.js";
import { validatePasswordChange } from "./lib/password.js";
import { listRegisteredDrivers } from "./lib/driver-directory.js";
import { isPermissionDenied, isNetworkError } from "./lib/firebase-errors.js";
import {
    TRACKING_WINDOWS,
    getTrackingSchedule,
    describeSchedule
} from "./lib/tracking-window.js";

const startButton = document.getElementById("startTrip");
const stopButton = document.getElementById("stopTrip");
const demoButton = document.getElementById("useDemoGps");
const busInput = document.getElementById("busNumberInput");
const routeInput = document.getElementById("routeNameInput");
const tripStatus = document.getElementById("tripStatus");
const tripMessage = document.getElementById("tripMessage");
const coordsElement = document.getElementById("tripCoords");
const speedElement = document.getElementById("tripSpeed");
const accuracyElement = document.getElementById("tripAccuracy");
const updatesElement = document.getElementById("tripUpdates");

const windowPill = document.getElementById("windowPill");
const serviceWindow = document.getElementById("serviceWindow");
const assignmentBox = document.getElementById("assignmentBox");
const assignmentText = document.getElementById("assignmentText");
const assignmentSync = document.getElementById("assignmentSync");
const editButton = document.getElementById("editBus");
const busFields = document.getElementById("busFields");
const busHint = document.getElementById("busHint");
const saveRow = document.getElementById("saveRow");
const saveButton = document.getElementById("saveBus");
const cancelButton = document.getElementById("cancelBusEdit");

const PROFILE_KEY_PREFIX = "collegeBusTracker:driverProfile:";
const HOURS_SUMMARY = TRACKING_WINDOWS.map((window) => window.label).join(" and ");

if (startButton && stopButton && busInput) {
    let watchId = null;
    let heartbeatTimer = null;
    let simulationTimer = null;
    let windowTimer = null;

    let active = false;
    let busKey = "";
    let busNumber = "";
    let routeName = "";
    let tripStartedAt = 0;

    let lastPosition = null;
    let lastFixAt = 0;
    let lastPublishAt = 0;
    let updatesSent = 0;

    let currentUser = null;
    let currentUid = "";
    let profile = null;
    let profileSource = "none";
    let profileReady = false;
    let editing = false;
    let usingSimulation = false;
    let windowState = getTrackingSchedule();

    let autoStartedForWindow = "";
    let manualStopForWindow = "";
    let autoStartAttemptedWindow = "";

    const isLocalDemo = !isFirebaseConfigured;

    if (demoButton) {
        demoButton.hidden = !isLocalDemo;
    }

    startButton.addEventListener("click", () => startTrip());
    stopButton.addEventListener("click", () => stopTrip());
    demoButton?.addEventListener("click", startDemoGps);
    editButton?.addEventListener("click", () => enterEditMode(false));
    saveButton?.addEventListener("click", saveBusAssignment);
    cancelButton?.addEventListener("click", cancelBusEdit);

    window.addEventListener("offline", () => {
        if (active) {
            setStatus("NO INTERNET", "warn");
            setMessage(
                "Internet connection lost. Location updates cannot reach " +
                "students until you are back online.",
                "error"
            );
        }
    });

    window.addEventListener("online", () => {
        if (active) {
            setStatus("LIVE GPS", "live");
            setMessage("Connection restored. Resuming live updates.", "success");
        }
    });

    refreshWindowState();
    windowTimer = window.setInterval(() => refreshWindowState(), 20_000);

    setMessage(
        isLocalDemo
            ? "Demo mode: enter a bus number once, then start a trip or use " +
              "simulated GPS to watch it on the student tracker."
            : "Your registered bus is filled in automatically. Live GPS is " +
              "shared only during service hours (" + HOURS_SUMMARY + " IST)."
    );

    loadProfile();

    /* ---------- Account-bound bus registration ---------- */

    function profileStorageKey(uid) {
        return PROFILE_KEY_PREFIX + (uid || "demo");
    }

    function readLocalProfile(key) {
        try {
            const raw = localStorage.getItem(key);
            const parsed = raw ? JSON.parse(raw) : null;

            if (!parsed || typeof parsed !== "object") return null;
            if (!parsed.busNumber) return null;

            return {
                busNumber: String(parsed.busNumber).slice(0, 12),
                routeName: String(parsed.routeName || "").slice(0, 60)
            };
        } catch (error) {
            return null;
        }
    }

    function writeLocalProfile(key, value) {
        try {
            localStorage.setItem(
                key,
                JSON.stringify({
                    busNumber: value.busNumber,
                    routeName: value.routeName
                })
            );
        } catch (error) {
            console.warn("[driver] could not cache the bus on this device", error);
        }
    }

    async function readAccountProfile(user) {
        if (!user || !firebase?.get || !db) return null;

        const snapshot = await firebase.get(
            firebase.ref(db, "drivers/" + user.uid)
        );
        const value = snapshot.val() || {};

        if (!value.assignedBus) return null;

        return {
            busNumber: String(value.assignedBus).slice(0, 12),
            routeName: String(value.routeName || "").slice(0, 60)
        };
    }

    async function writeAccountProfile(user, value) {
        if (!user || !firebase?.update || !db) {
            throw new Error("Firebase is not available");
        }

        await firebase.update(firebase.ref(db, "drivers/" + user.uid), {
            assignedBus: value.busNumber,
            routeName: value.routeName,
            updatedAt: Date.now()
        });
    }

    async function loadProfile() {
        profileReady = false;
        updateControls();

        if (!isLocalDemo && auth && firebase?.onAuthStateChanged) {
            firebase.onAuthStateChanged(auth, (user) => {
                if (!user) return; // dashboard.js redirects to login

                if (profileReady && currentUid === user.uid) return;

                currentUser = user;
                currentUid = user.uid;
                hydrateProfile(user);
            });

            return;
        }

        currentUser = null;
        currentUid = "";
        hydrateProfile(null);
    }

    async function hydrateProfile(user) {
        profileReady = false;

        const local = readLocalProfile(profileStorageKey(currentUid));
        let account = null;

        if (user) {
            try {
                account = await readAccountProfile(user);
            } catch (error) {
                console.warn(
                    "[driver] could not load the driver profile from Firebase",
                    error
                );
            }
        }

        const effective = account
            ? {
                busNumber: account.busNumber,
                routeName:
                    account.routeName ||
                    (local && local.busNumber === account.busNumber
                        ? local.routeName
                        : "")
            }
            : local;

        profileReady = true;

        if (effective) {
            applyProfile(effective, account ? "account" : "device");

            setMessage(
                "Bus " + effective.busNumber + " loaded" +
                (account ? " from your account" : " from this device") +
                ". Live GPS is shared only during service hours (" +
                HOURS_SUMMARY + " IST).",
                "info"
            );

            maybeAutoStart();
            return;
        }

        profile = null;
        profileSource = "none";
        enterEditMode(true);
        setMessage(
            "Enter your bus number once. It is saved to your account so you " +
            "will not be asked again.",
            "info"
        );
    }

    function applyProfile(value, source) {
        profile = {
            busNumber: value.busNumber,
            routeName: value.routeName || ""
        };
        profileSource = source;
        editing = false;

        busInput.value = profile.busNumber;
        routeInput.value = profile.routeName;
        busInput.disabled = true;
        routeInput.disabled = true;

        busFields.hidden = true;
        assignmentBox.hidden = false;
        assignmentText.textContent =
            "Bus " + profile.busNumber +
            (profile.routeName ? " · " + profile.routeName : "");
        assignmentSync.textContent = source === "account"
            ? "Loaded from your driver account."
            : "Saved on this device.";

        saveRow.hidden = true;
        cancelButton.hidden = true;
        editButton.hidden = false;
        busHint.hidden = true;

        updateControls();
    }

    function enterEditMode(firstTime) {
        if (active) return;

        editing = true;

        busFields.hidden = false;
        assignmentBox.hidden = true;
        saveRow.hidden = false;
        cancelButton.hidden = !profile;
        busHint.hidden = false;
        busInput.disabled = false;
        routeInput.disabled = false;

        busHint.textContent = firstTime
            ? "Register your bus once. It is saved to your driver account " +
              "and filled automatically next time."
            : "Change the bus assigned to your account. Students will see " +
              "the new bus after the next trip starts.";

        updateControls();

        if (!firstTime) {
            setMessage("Editing the registered bus. Save to apply.", "info");
        }

        busInput.focus();
    }

    function cancelBusEdit() {
        if (!profile) return;

        applyProfile(profile, profileSource);
        setMessage("Kept Bus " + profile.busNumber + ".", "info");
    }

    async function saveBusAssignment() {
        if (active) return;

        const nextBus = busInput.value.trim();
        const nextRoute = routeInput.value.trim();

        if (!nextBus) {
            setMessage("Enter a bus number first.", "error");
            busInput.focus();
            return;
        }

        if (nextBus.length > 12) {
            setMessage("Bus numbers can be at most 12 characters.", "error");
            return;
        }

        const nextProfile = {
            busNumber: nextBus,
            routeName: nextRoute
        };

        writeLocalProfile(profileStorageKey(currentUid), nextProfile);

        let synced = false;
        let saveError = null;

        if (!isLocalDemo && currentUser) {
            try {
                await writeAccountProfile(currentUser, nextProfile);
                synced = true;
            } catch (error) {
                saveError = error;
                console.warn(
                    "[driver] could not save the bus to Firebase",
                    error
                );
            }
        }

        applyProfile(nextProfile, synced ? "account" : "device");

        if (isLocalDemo) {
            setMessage(
                "Bus saved for this demo device. Start a trip when ready.",
                "success"
            );
        } else if (synced) {
            setMessage(
                "Bus " + nextBus + " is registered to your account. " +
                "You will not be asked again on this or another device.",
                "success"
            );
        } else {
            setMessage(
                "Bus " + nextBus + " is saved on this device, but your driver " +
                (isPermissionDenied(saveError)
                    ? "account could not be updated because Firebase denied " +
                        "the write. Publish the updated database rules, then " +
                        "save again."
                    : "account could not be updated. Ask the administrator " +
                        "to allow driver profile writes."),
                "error"
            );
        }

        maybeAutoStart();
    }

    /* ---------- Service hours ---------- */

    function currentWindowKey() {
        return windowState?.isOpen
            ? windowState.currentWindow.startMinute + "-" +
              windowState.currentWindow.endMinute
            : "";
    }

    function refreshWindowState() {
        const previous = windowState;
        const wasOpen = Boolean(previous?.isOpen);
        windowState = getTrackingSchedule();

        if (windowPill) {
            windowPill.textContent = windowState.isOpen ? "OPEN NOW" : "CLOSED";
            windowPill.className =
                "pill " + (windowState.isOpen ? "live" : "offline");
        }

        if (serviceWindow) {
            serviceWindow.textContent = describeSchedule(windowState);
        }

        if (!windowState.isOpen && active && !usingSimulation) {
            stopTrip({
                automatic: true,
                endedAtLabel: previous?.currentWindow?.endLabel
            });
        }

        updateControls();

        if (windowState.isOpen && !wasOpen) {
            maybeAutoStart();
        }

        return windowState;
    }

    async function maybeAutoStart() {
        if (!windowState?.isOpen) return;
        if (isLocalDemo) return;
        if (active || editing || !profile || !profileReady) return;

        const windowKey = currentWindowKey();

        if (autoStartedForWindow === windowKey) return;
        if (manualStopForWindow === windowKey) return;

        if (autoStartAttemptedWindow === windowKey) return;
        autoStartAttemptedWindow = windowKey;

        const permission = await geolocationPermission();

        if (permission !== "granted") return;

        autoStartedForWindow = windowKey;
        startTrip({ automatic: true });
    }

    async function geolocationPermission() {
        try {
            if (!navigator.permissions?.query) return "unknown";

            const status = await navigator.permissions.query({
                name: "geolocation"
            });

            return status.state;
        } catch (error) {
            return "unknown";
        }
    }

    /* ---------- Trip control ---------- */

    function startTrip(options = {}) {
        if (active) return;

        refreshWindowState();

        if (!windowState.isOpen) {
            setMessage(
                "Live GPS is only shared during service hours (" +
                HOURS_SUMMARY + " IST). " + describeSchedule(windowState),
                "error"
            );
            return;
        }

        if (!profile) {
            enterEditMode(true);
            setMessage("Save your bus before starting a trip.", "error");
            return;
        }

        if (editing) {
            setMessage("Save your bus before starting a trip.", "error");
            return;
        }

        if (!("geolocation" in navigator)) {
            setMessage(
                "This browser does not support GPS. " +
                (isLocalDemo
                    ? "Use simulated GPS for the demo below."
                    : "Use a phone or a browser with location support."),
                "error"
            );

            if (isLocalDemo && demoButton) {
                demoButton.hidden = false;
            }

            return;
        }

        usingSimulation = false;
        beginTrip();

        setStatus("LOCATING…", "warn");
        setMessage(
            options.automatic
                ? "Service hours are open. Requesting GPS so students can " +
                  "follow this bus automatically…"
                : "Requesting GPS permission…"
        );

        watchId = navigator.geolocation.watchPosition(
            handlePosition,
            handlePositionError,
            {
                enableHighAccuracy: true,
                maximumAge: 2000,
                timeout: 15000
            }
        );

        heartbeatTimer = window.setInterval(() => {
            if (Date.now() - lastFixAt > 15000) {
                setStatus("GPS STALE", "warn");
                setMessage(
                    "No recent GPS fix. Students will see a signal warning " +
                    "until the phone gets a new location.",
                    "error"
                );
                return;
            }

            publishCurrent();
        }, 5000);
    }

    function startDemoGps() {
        if (active) {
            stopTimers();
            active = false;
        }

        if (!profile) {
            enterEditMode(true);
            setMessage("Save your bus before starting a trip.", "error");
            return;
        }

        if (editing) {
            setMessage("Save your bus before starting a trip.", "error");
            return;
        }

        usingSimulation = true;
        beginTrip();

        const simulator = createDemoSimulator(busKey);

        const tick = () => {
            const data = simulator.advance(1);

            lastPosition = {
                lat: data.lat,
                lng: data.lng,
                accuracy: data.accuracy,
                heading: data.heading,
                speedKph: data.speedKph
            };
            lastFixAt = Date.now();

            setStatus("SIMULATED GPS", "demo");
            updateStats();
            publishCurrent(true);
        };

        tick();

        simulationTimer = window.setInterval(tick, 1000);

        setMessage(
            "Simulated GPS is live (demo only, ignores service hours). " +
            "Open the student tracker in another tab to watch this bus move.",
            "success"
        );
    }

    function beginTrip() {
        busNumber = profile.busNumber;
        routeName = profile.routeName || "Unassigned route";
        busKey = sanitizeBusKey(busNumber);
        tripStartedAt = Date.now();

        active = true;
        lastPosition = null;
        lastFixAt = 0;
        lastPublishAt = 0;
        updatesSent = 0;

        updateStats();

        busInput.disabled = true;
        routeInput.disabled = true;
        updateControls();

        if (demoButton) {
            demoButton.hidden = !isLocalDemo;
        }
    }

    function handlePosition(position) {
        const { latitude, longitude, accuracy, heading, speed } =
            position.coords;

        lastPosition = {
            lat: latitude,
            lng: longitude,
            accuracy: Number.isFinite(accuracy) ? accuracy : null,
            heading: Number.isFinite(heading) ? heading : null,
            speedKph: Number.isFinite(speed)
                ? Math.max(0, speed * 3.6)
                : null
        };
        lastFixAt = Date.now();

        setStatus("LIVE GPS", "live");
        updateStats();
        publishCurrent();
    }

    function handlePositionError(error) {
        const reasons = {
            1:
                "Location permission was denied. Allow location access " +
                "for this site in your browser settings and try again.",
            2:
                "GPS signal is unavailable. Move to an open area and " +
                "try again.",
            3: "Timed out while waiting for a GPS fix."
        };

        setStatus("GPS ERROR", "warn");
        setMessage(reasons[error.code] || "Unable to read GPS.", "error");

        stopTimers();
        active = false;
        usingSimulation = false;
        updateControls();

        if (isLocalDemo && demoButton) {
            demoButton.hidden = false;
            setMessage(
                (reasons[error.code] || "Unable to read GPS.") +
                " You can use simulated GPS for the demo below.",
                "error"
            );
        }
    }

    function publishCurrent(force = false) {
        if (!active || !lastPosition) return;

        const now = Date.now();

        /*
         * Do not refresh updatedAt with an old fix. Otherwise a paused GPS
         * or backgrounded phone would look "live" forever to students.
         */
        if (!force && now - lastFixAt > 15000) return;

        if (!force && now - lastPublishAt < 1800) return;

        lastPublishAt = now;

        const payload = {
            busNumber,
            routeName,
            status: "active",
            isTracking: true,
            isDemo: isLocalDemo,
            lat: lastPosition.lat,
            lng: lastPosition.lng,
            accuracy: lastPosition.accuracy,
            heading: lastPosition.heading,
            speedKph: lastPosition.speedKph,
            tripStartedAt,
            updatedAt: now
        };

        publishBus(busKey, payload)
            .then(() => {
                updatesSent += 1;
                updateStats();

                setMessage(
                    "Sending live location · last update " +
                    formatTime(now) + ".",
                    "success"
                );
            })
            .catch((error) => {
                console.error(error);

                setStatus("SAVE ERROR", "warn");

                setMessage(
                    isLocalDemo
                        ? "Could not save the demo location."
                        : "Could not save to Firebase. Make sure the " +
                          "realtime database rules allow authenticated " +
                          "writes to publicBuses.",
                    "error"
                );
            });
    }

    function stopTrip(options = {}) {
        if (!active) return;

        if (!options.automatic) {
            manualStopForWindow = currentWindowKey();
        }

        /*
         * Privacy: once a trip ends, remove the last live position from the
         * public record. The private trip history will hold the actual
         * route (Phase 7), not the public bus node.
         */
        const payload = {
            busNumber,
            routeName,
            status: "inactive",
            isTracking: false,
            isDemo: isLocalDemo,
            lat: null,
            lng: null,
            accuracy: null,
            heading: null,
            speedKph: null,
            tripEndedAt: Date.now()
        };

        publishBus(busKey, payload).catch((error) => {
            console.error(error);
        });

        stopTimers();
        active = false;
        usingSimulation = false;
        updateControls();

        setStatus("OFFLINE", "offline");

        if (options.automatic) {
            setMessage(
                "Service hours ended" +
                (options.endedAtLabel ? " at " + options.endedAtLabel : "") +
                " IST. The trip was stopped automatically and the live " +
                "position is no longer public.",
                "info"
            );
        } else {
            setMessage(
                "Trip ended. Live location is no longer public.",
                "info"
            );
        }
    }

    function stopTimers() {
        if (watchId !== null) {
            navigator.geolocation.clearWatch(watchId);
            watchId = null;
        }

        if (heartbeatTimer) {
            window.clearInterval(heartbeatTimer);
            heartbeatTimer = null;
        }

        if (simulationTimer) {
            window.clearInterval(simulationTimer);
            simulationTimer = null;
        }
    }

    function updateControls() {
        const windowOpen = Boolean(windowState?.isOpen);

        startButton.disabled =
            active || editing || !profileReady || !profile || !windowOpen;

        stopButton.disabled = !active;

        if (editButton) {
            editButton.disabled = active;
        }

        if (saveButton) {
            saveButton.disabled = active;
        }
    }

    function updateStats() {
        if (lastPosition) {
            coordsElement.textContent =
                lastPosition.lat.toFixed(5) +
                ", " +
                lastPosition.lng.toFixed(5);

            accuracyElement.textContent = Number.isFinite(
                lastPosition.accuracy
            )
                ? "±" + Math.round(lastPosition.accuracy) + " m"
                : "--";

            speedElement.textContent = Number.isFinite(
                lastPosition.speedKph
            )
                ? Math.round(lastPosition.speedKph) + " km/h"
                : "--";
        }

        updatesElement.textContent = String(updatesSent);
    }

    function setStatus(label, tone) {
        if (!tripStatus) return;

        tripStatus.textContent = label;
        tripStatus.className = "pill " + tone;
    }

    function setMessage(text, tone = "info") {
        if (!tripMessage) return;

        tripMessage.textContent = text;
        tripMessage.dataset.tone = tone;
    }

    function formatTime(timestamp) {
        return new Date(timestamp).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit"
        });
    }
}

/* ---------- Invite another driver ---------- */

const inviteButton = document.getElementById("inviteDriver");
const inviteDialog = document.getElementById("inviteDialog");
const inviteForm = document.getElementById("inviteForm");
const inviteEmail = document.getElementById("inviteEmail");
const inviteMessage = document.getElementById("inviteMessage");
const inviteStatus = document.getElementById("inviteStatus");
const closeInviteButton = document.getElementById("closeInvite");
const emailInviteButton = document.getElementById("emailInvite");
const whatsappInviteButton = document.getElementById("whatsappInvite");
const copyInviteButton = document.getElementById("copyInvite");

const inviteLocalDemo = !isFirebaseConfigured;
const registerInvitedDriver = createDriverRegistrar({
    firebase,
    db,
    primaryAuth: auth,
    firebaseConfig
});

if (inviteButton && inviteDialog) {
    const loginUrl = new URL("driver-login.html", window.location.href).href;
    let registeredEmail = "";

    function setInviteStatus(text, tone = "info") {
        if (!inviteStatus) return;

        inviteStatus.textContent = text;
        inviteStatus.dataset.tone = tone;
    }

    function openInviteDialog() {
        setInviteStatus("");

        if (typeof inviteDialog.showModal === "function") {
            inviteDialog.showModal();
        } else {
            inviteDialog.setAttribute("open", "");
        }

        window.setTimeout(() => inviteEmail?.focus(), 0);
    }

    function closeInviteDialog() {
        if (typeof inviteDialog.close === "function") {
            inviteDialog.close();
        } else {
            inviteDialog.removeAttribute("open");
        }
    }

    function setInviteBusy(busy) {
        [emailInviteButton, whatsappInviteButton, copyInviteButton]
            .forEach((button) => {
                if (button) button.disabled = busy;
            });

        if (inviteEmail) inviteEmail.disabled = busy;
    }

    function describeInviteError(error) {
        switch (error?.code) {
            case "invite/account-exists":
                return "An account already exists for this email with a " +
                    "different password. Ask the driver to sign in, or " +
                    "reset the password in Firebase Authentication.";
            case "invite/not-signed-in":
                return "Your driver session ended. Sign in again and retry.";
            case "auth/email-already-in-use":
                return "This email already has an account.";
            case "auth/invalid-email":
                return "That email address does not look valid.";
            case "auth/network-request-failed":
                return "Network error while creating the driver account. " +
                    "Check your connection and try again.";
            case "auth/too-many-requests":
                return "Too many requests. Wait a moment and try again.";
            case "auth/operation-not-allowed":
                return "Email/password sign-in is not enabled in Firebase.";
            case "auth/weak-password":
                return "The temporary password was rejected by Firebase.";
            default:
                if (isPermissionDenied(error)) {
                    return "The login account was created, but Firebase " +
                        "Security Rules blocked saving the email. Deploy " +
                        "the updated database rules, then retry.";
                }

                return "Could not register this driver email. Try again.";
        }
    }

    async function registerInvitee(email) {
        if (
            registeredEmail &&
            registeredEmail.toLowerCase() === email.toLowerCase()
        ) {
            return true;
        }

        if (inviteLocalDemo) {
            registeredEmail = email;
            return true;
        }

        setInviteBusy(true);
        setInviteStatus(
            "Registering " + email + " with the temporary password…"
        );

        try {
            await registerInvitedDriver(email);
            registeredEmail = email;
            setInviteStatus(
                "Registered " + email +
                ". Temporary password: " + DEFAULT_DRIVER_PASSWORD + ".",
                "success"
            );
            return true;
        } catch (error) {
            console.error("[driver invite]", error);
            setInviteStatus(describeInviteError(error), "error");
            return false;
        } finally {
            setInviteBusy(false);
        }
    }

    async function prepareInvite() {
        const email = readInviteEmail();

        if (!email) return "";

        return (await registerInvitee(email)) ? email : "";
    }

    function buildInviteText(email) {
        const note = inviteMessage?.value.trim() || "";

        const lines = [
            "You're invited to CampusBus driver access.",
            "",
            "Sign in here: " + loginUrl,
            "",
            "Email: " + email,
            "Temporary password: " + DEFAULT_DRIVER_PASSWORD,
            "",
            "Your driver account has been created. Sign in with the email " +
                "and temporary password above, then change the password from " +
                "your dashboard."
        ];

        if (note) {
            lines.push("", note);
        }

        return lines.join("\n");
    }

    function readInviteEmail() {
        const email = inviteEmail?.value.trim() || "";

        if (!email) {
            setInviteStatus("Enter the driver's email address first.", "error");
            inviteEmail?.focus();
            return "";
        }

        if (inviteEmail && !inviteEmail.checkValidity()) {
            inviteEmail.reportValidity();
            setInviteStatus("That email address does not look valid.", "error");
            return "";
        }

        return email;
    }

    async function sendEmailInvite() {
        const email = await prepareInvite();

        if (!email) return;

        const subject = "CampusBus driver invitation";
        const body = buildInviteText(email);

        setInviteStatus(
            "Opening your email app with the invitation for " + email + ".",
            "success"
        );

        window.location.href =
            "mailto:" + email +
            "?subject=" + encodeURIComponent(subject) +
            "&body=" + encodeURIComponent(body);
    }

    async function shareOnWhatsApp() {
        const email = await prepareInvite();

        if (!email) return;

        const text = buildInviteText(email);
        const url = "https://wa.me/?text=" + encodeURIComponent(text);
        const opened = window.open(
            url,
            "_blank",
            "noopener,noreferrer"
        );

        if (!opened) {
            setInviteStatus(
                "WhatsApp could not open. Allow pop-ups, or use Copy invite.",
                "error"
            );
            return;
        }

        setInviteStatus(
            "Opening WhatsApp with the invitation. Choose the driver's " +
            "contact and send.",
            "success"
        );
    }

    async function copyInvite() {
        const email = await prepareInvite();

        if (!email) return;

        const text = buildInviteText(email);

        try {
            await navigator.clipboard.writeText(text);
        } catch (error) {
            const area = document.createElement("textarea");

            area.value = text;
            area.setAttribute("readonly", "");
            area.style.position = "fixed";
            area.style.opacity = "0";
            document.body.append(area);
            area.select();

            const copied = document.execCommand("copy");

            area.remove();

            if (!copied) {
                setInviteStatus(
                    "Could not copy automatically. Use “Email invite” instead.",
                    "error"
                );
                return;
            }
        }

        setInviteStatus(
            "Invitation copied. Paste it into email, WhatsApp or SMS.",
            "success"
        );
    }

    inviteButton.addEventListener("click", openInviteDialog);
    closeInviteButton?.addEventListener("click", closeInviteDialog);
    emailInviteButton?.addEventListener("click", sendEmailInvite);
    whatsappInviteButton?.addEventListener("click", shareOnWhatsApp);
    copyInviteButton?.addEventListener("click", copyInvite);

    inviteForm?.addEventListener("submit", (event) => {
        event.preventDefault();
        sendEmailInvite();
    });

    inviteDialog.addEventListener("click", (event) => {
        /* Clicking the dimmed backdrop closes the dialog. */
        if (event.target === inviteDialog) closeInviteDialog();
    });
}

/* ---------- Change the temporary password ---------- */

const changePasswordButton = document.getElementById("changePassword");
const passwordDialog = document.getElementById("passwordDialog");
const passwordForm = document.getElementById("passwordForm");
const currentPasswordInput = document.getElementById("currentPassword");
const newPasswordInput = document.getElementById("newPassword");
const confirmPasswordInput = document.getElementById("confirmPassword");
const passwordStatus = document.getElementById("passwordStatus");
const closePasswordButton = document.getElementById("closePassword");
const cancelPasswordButton = document.getElementById("cancelPassword");
const savePasswordButton = document.getElementById("savePassword");

if (changePasswordButton && passwordDialog && passwordForm) {
    let passwordBusy = false;

    function setPasswordStatus(text, tone = "info") {
        if (!passwordStatus) return;

        passwordStatus.textContent = text;
        passwordStatus.dataset.tone = tone;
    }

    function setPasswordBusy(busy) {
        passwordBusy = busy;

        [
            savePasswordButton,
            cancelPasswordButton,
            closePasswordButton,
            currentPasswordInput,
            newPasswordInput,
            confirmPasswordInput
        ].forEach((element) => {
            if (element) element.disabled = busy;
        });
    }

    function openPasswordDialog() {
        passwordForm.reset();
        setPasswordStatus("");

        if (typeof passwordDialog.showModal === "function") {
            passwordDialog.showModal();
        } else {
            passwordDialog.setAttribute("open", "");
        }

        window.setTimeout(() => currentPasswordInput?.focus(), 0);
    }

    function closePasswordDialog() {
        if (passwordBusy) return;

        if (typeof passwordDialog.close === "function") {
            passwordDialog.close();
        } else {
            passwordDialog.removeAttribute("open");
        }
    }

    function describePasswordError(error) {
        switch (error?.code) {
            case "auth/invalid-credential":
            case "auth/wrong-password":
                return "Current password is incorrect.";
            case "auth/weak-password":
                return "Firebase rejected that password. Use at least 6 " +
                    "characters.";
            case "auth/too-many-requests":
                return "Too many attempts. Wait a moment and try again.";
            case "auth/network-request-failed":
                return "Network error. Check your connection and try again.";
            case "auth/requires-recent-login":
                return "Please sign in again, then change your password.";
            default:
                return "Could not update the password. Try again.";
        }
    }

    async function submitPasswordChange(event) {
        event.preventDefault();

        if (passwordBusy) return;

        const current = currentPasswordInput?.value || "";
        const next = newPasswordInput?.value || "";
        const confirm = confirmPasswordInput?.value || "";
        const validation = validatePasswordChange({
            current,
            next,
            confirm
        });

        if (validation) {
            setPasswordStatus(validation, "error");
            return;
        }

        if (!isFirebaseConfigured || !firebase || !auth?.currentUser) {
            setPasswordStatus(
                isFirebaseConfigured
                    ? "Your driver session ended. Sign in again."
                    : "Password changes need a live Firebase driver account.",
                "error"
            );
            return;
        }

        setPasswordBusy(true);
        setPasswordStatus("Updating your password…");

        try {
            const user = auth.currentUser;
            const credential = firebase.EmailAuthProvider.credential(
                user.email,
                current
            );

            await firebase.reauthenticateWithCredential(user, credential);
            await firebase.updatePassword(user, next);

            passwordForm.reset();
            setPasswordStatus(
                "Password updated. Use the new password next time you " +
                "sign in.",
                "success"
            );
        } catch (error) {
            console.error("[driver password]", error);
            setPasswordStatus(describePasswordError(error), "error");
        } finally {
            setPasswordBusy(false);
        }
    }

    changePasswordButton.addEventListener("click", openPasswordDialog);
    closePasswordButton?.addEventListener("click", closePasswordDialog);
    cancelPasswordButton?.addEventListener("click", closePasswordDialog);
    passwordForm.addEventListener("submit", submitPasswordChange);

    passwordDialog.addEventListener("click", (event) => {
        if (event.target === passwordDialog) closePasswordDialog();
    });

    passwordDialog.addEventListener("cancel", (event) => {
        if (passwordBusy) event.preventDefault();
    });
}

/* ---------- Registered drivers directory ---------- */

const viewDriversButton = document.getElementById("viewDrivers");
const driversDialog = document.getElementById("driversDialog");
const driversList = document.getElementById("driversList");
const driversStatus = document.getElementById("driversStatus");
const driversCount = document.getElementById("driversCount");
const refreshDriversButton = document.getElementById("refreshDrivers");
const closeDriversButton = document.getElementById("closeDrivers");

if (viewDriversButton && driversDialog && driversList) {
    let driversLoading = false;

    function setDriversStatus(text, tone = "info") {
        if (!driversStatus) return;

        driversStatus.textContent = text;
        driversStatus.dataset.tone = tone;
    }

    function setDriversBusy(busy) {
        driversLoading = busy;

        [refreshDriversButton, closeDriversButton].forEach((element) => {
            if (element) element.disabled = busy;
        });
    }

    function renderDrivers(drivers) {
        driversList.replaceChildren();

        if (driversCount) {
            driversCount.textContent =
                drivers.length +
                (drivers.length === 1 ? " driver" : " drivers");
        }

        if (!drivers.length) {
            const empty = document.createElement("li");
            empty.className = "driver-empty";
            empty.textContent = "No driver emails are registered yet.";
            driversList.append(empty);
            return;
        }

        drivers.forEach((driver) => {
            const item = document.createElement("li");
            const email = document.createElement("span");
            const meta = document.createElement("span");

            email.className = "driver-email";
            email.textContent = driver.email;

            const details = [
                driver.assignedBus
                    ? "Bus " + driver.assignedBus
                    : "No bus assigned"
            ];

            if (driver.routeName) details.push(driver.routeName);

            details.push(
                driver.updatedAt
                    ? "Updated " +
                        new Date(driver.updatedAt).toLocaleString()
                    : "Not updated yet"
            );

            meta.className = "driver-meta";
            meta.textContent = details.join(" · ");

            item.append(email, meta);
            driversList.append(item);
        });
    }

    function renderDriversUnavailable() {
        driversList.replaceChildren();

        if (driversCount) {
            driversCount.textContent = "Unavailable";
        }

        const item = document.createElement("li");
        item.className = "driver-empty";
        item.textContent = "The driver list could not be loaded.";
        driversList.append(item);
    }

    async function loadRegisteredDrivers() {
        if (driversLoading) return;

        if (!isFirebaseConfigured) {
            renderDrivers([]);
            setDriversStatus(
                "Registered drivers are available only with a live Firebase " +
                "project.",
                "info"
            );
            return;
        }

        if (!firebase || !db || !auth?.currentUser) {
            setDriversStatus(
                "Your driver session ended. Sign in again.",
                "error"
            );
            return;
        }

        setDriversBusy(true);
        setDriversStatus("Loading registered drivers…");

        try {
            const snapshot = await firebase.get(
                firebase.ref(db, "drivers")
            );
            const drivers = listRegisteredDrivers(snapshot.val());

            renderDrivers(drivers);
            setDriversStatus(
                drivers.length
                    ? "Loaded " + drivers.length + " registered " +
                        (drivers.length === 1 ? "driver." : "drivers.")
                    : "No driver emails are registered yet.",
                "success"
            );
        } catch (error) {
            console.error("[driver directory]", error);
            renderDriversUnavailable();

            if (isPermissionDenied(error)) {
                setDriversStatus(
                    "Firebase denied reading the driver directory. Publish " +
                    "the updated database rules (Firebase Console → " +
                    "Realtime Database → Rules), then press Refresh.",
                    "error"
                );
            } else if (isNetworkError(error)) {
                setDriversStatus(
                    "Could not reach Firebase. Check your connection and " +
                    "try again.",
                    "error"
                );
            } else {
                setDriversStatus(
                    "Could not load the driver list. Check your connection " +
                    "and try again.",
                    "error"
                );
            }
        } finally {
            setDriversBusy(false);
        }
    }

    function openDriversDialog() {
        setDriversStatus("");

        if (typeof driversDialog.showModal === "function") {
            driversDialog.showModal();
        } else {
            driversDialog.setAttribute("open", "");
        }

        loadRegisteredDrivers();
    }

    function closeDriversDialog() {
        if (driversLoading) return;

        if (typeof driversDialog.close === "function") {
            driversDialog.close();
        } else {
            driversDialog.removeAttribute("open");
        }
    }

    viewDriversButton.addEventListener("click", openDriversDialog);
    closeDriversButton?.addEventListener("click", closeDriversDialog);
    refreshDriversButton?.addEventListener("click", loadRegisteredDrivers);

    driversDialog.addEventListener("click", (event) => {
        if (event.target === driversDialog) closeDriversDialog();
    });

    driversDialog.addEventListener("cancel", (event) => {
        if (driversLoading) event.preventDefault();
    });
}

/*
 * Driver authentication only.
 *
 * Students never create accounts or log in. Public visitors use
 * track-bus.html directly.
 *
 * This file handles the login FORM. It does not grant privileges: driver
 * privileges come from a Firebase custom claim (`role: "driver"`) or a
 * database registration (`drivers/<uid>/email`), and are enforced again by
 * Realtime Database Security Rules.
 */
import {
    auth,
    db,
    firebase,
    isFirebaseConfigured
} from "./firebase-config.js";
import { isPermissionDenied } from "./lib/firebase-errors.js";

const {
    signInWithEmailAndPassword,
    signOut,
    getIdTokenResult
} = firebase || {};

const message = document.getElementById("message");

const errorMessages = {
    "auth/invalid-credential": "Incorrect email or password.",
    "auth/invalid-email": "That email address does not look valid.",
    "auth/user-not-found": "No account exists with that email.",
    "auth/wrong-password": "Incorrect email or password.",
    "auth/too-many-requests": "Too many attempts. Please wait and try again.",
    "auth/network-request-failed": "Network error. Check your connection.",
    "auth/operation-not-allowed": "Email/password sign-in is not enabled in Firebase.",
    "auth/invalid-api-key": "The Firebase API key is not valid. Check firebase-config.js.",
    "auth/user-disabled": "This driver account has been disabled."
};

function setMessage(text, tone = "info") {
    if (!message) return;

    message.textContent = text;
    message.dataset.tone = tone;
}

function describeError(error) {
    return errorMessages[error?.code] ||
        "Something went wrong. Please try again.";
}

function setBusy(button, busy) {
    if (!button) return;

    button.disabled = busy;
    button.dataset.busy = busy ? "true" : "false";
}

async function hasDriverRecord(uid) {
    if (!uid || !db || !firebase?.get || !firebase?.ref) return false;

    const snapshot = await firebase.get(
        firebase.ref(db, "drivers/" + uid + "/email")
    );

    return Boolean(snapshot.val());
}

if (!isFirebaseConfigured) {
    setMessage(
        "Local demo mode: Firebase is not configured. " +
        "Login is not checked and only simulated data is available.",
        "info"
    );
} else if (
    new URLSearchParams(window.location.search).get("reason") === "rules"
) {
    setMessage(
        "Signed out because the database could not verify your driver " +
        "registration. Ask the administrator to publish the updated " +
        "database rules (database.rules.json), then sign in again.",
        "error"
    );
}

const driverForm = document.getElementById("driverForm");

if (driverForm) {
    driverForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        if (!isFirebaseConfigured) {
            setMessage(
                "Opening the local demo dashboard…",
                "info"
            );

            window.setTimeout(() => {
                window.location.replace("driver-dashboard.html");
            }, 500);

            return;
        }

        const emailInput = document.getElementById("driverEmail");
        const passwordInput = document.getElementById("driverPassword");
        const submitButton = driverForm.querySelector('button[type="submit"]');

        const email = emailInput?.value.trim() || "";
        const password = passwordInput?.value || "";

        if (!email || !password) {
            setMessage("Enter your email and password.", "error");
            return;
        }

        setBusy(submitButton, true);
        setMessage("Checking credentials…");

        try {
            const result = await signInWithEmailAndPassword(
                auth,
                email,
                password
            );

            /*
             * Force-refresh the token so a newly granted custom claim is
             * visible immediately after an invitation is accepted.
             */
            const token = await getIdTokenResult(result.user, true);

            /*
             * A driver is authorized when either Firebase Auth carries the
             * `role: "driver"` custom claim, or the account was registered in
             * the database by an inviter (`drivers/<uid>/email` exists).
             */
            let authorized = token.claims.role === "driver";

            if (!authorized) {
                try {
                    authorized = await hasDriverRecord(result.user.uid);
                } catch (error) {
                    /*
                     * Do not sign out on a transient read failure: the
                     * credentials were valid, so the driver can retry once
                     * the connection or deployed rules are available.
                     */
                    console.warn(
                        "[driver-login] could not verify driver registration",
                        error
                    );

                    if (isPermissionDenied(error)) {
                        setMessage(
                            "Signed in, but the database blocked checking " +
                            "your driver registration. Ask the administrator " +
                            "to deploy the updated database rules.",
                            "error"
                        );
                    } else {
                        setMessage(
                            "Signed in, but your driver registration could " +
                            "not be checked. Try again in a moment.",
                            "error"
                        );
                    }
                    return;
                }
            }

            if (!authorized) {
                await signOut(auth);
                setMessage(
                    "Access denied. This account is not an authorized driver.",
                    "error"
                );
                return;
            }

            setMessage("Authorized. Opening your dashboard…", "success");

            window.setTimeout(() => {
                window.location.replace("driver-dashboard.html");
            }, 250);
        } catch (error) {
            if (auth?.currentUser) {
                await signOut(auth).catch(() => {});
            }

            setMessage(describeError(error), "error");
            console.error("[driver-login]", error);
        } finally {
            setBusy(submitButton, false);
        }
    });
}

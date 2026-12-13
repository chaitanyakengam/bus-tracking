/*
 * Driver dashboard guard.
 *
 * This is a UX guard: it hides the dashboard until a signed-in user has the
 * `role: "driver"` custom claim or a database registration
 * (`drivers/<uid>/email`). It is NOT the security boundary. The real
 * enforcement is in Realtime Database Security Rules.
 */
import {
    auth,
    db,
    firebase,
    isFirebaseConfigured
} from "./firebase-config.js";
import { isPermissionDenied } from "./lib/firebase-errors.js";

const {
    onAuthStateChanged,
    signOut,
    getIdTokenResult
} = firebase || {};

const dashboard = document.getElementById("dashboard");
const welcome = document.getElementById("welcome");
const logoutButton = document.getElementById("logout");
const demoBanner = document.getElementById("demoBanner");

function showDashboard(text) {
    if (welcome) {
        welcome.textContent = text;
    }

    if (dashboard) {
        dashboard.hidden = false;
    }
}

function showDemoBanner() {
    if (demoBanner) demoBanner.hidden = false;
}

async function hasDriverRecord(uid) {
    if (!uid || !db || !firebase?.get || !firebase?.ref) return false;

    const snapshot = await firebase.get(
        firebase.ref(db, "drivers/" + uid + "/email")
    );

    return Boolean(snapshot.val());
}

logoutButton?.addEventListener("click", async () => {
    if (isFirebaseConfigured && auth) {
        await signOut(auth).catch(() => {});
    }

    window.location.replace("index.html");
});

if (!isFirebaseConfigured) {
    /*
     * Demo mode has no real Firebase project, no real students and no real
     * bus data. Access is deliberately open so the project can be
     * demonstrated locally. Never deploy a production build without a
     * complete Firebase configuration.
     */
    showDemoBanner();
    showDashboard("Local demo driver — no real account is being used.");
} else {
    onAuthStateChanged(auth, async (user) => {
        if (dashboard) {
            dashboard.hidden = true;
        }

        if (!user) {
            window.location.replace("driver-login.html");
            return;
        }

        try {
            const token = await getIdTokenResult(user, true);

            /*
             * Accept either the `role: "driver"` custom claim or a database
             * registration created by an inviter (`drivers/<uid>/email`).
             */
            let authorized = token.claims.role === "driver";

            if (!authorized) {
                try {
                    authorized = await hasDriverRecord(user.uid);
                } catch (readError) {
                    /*
                     * Do not sign out on a transient network failure, but a
                     * permission denial means the deployed rules cannot verify
                     * registration, so send the user back to sign in.
                     */
                    console.warn(
                        "[driver-dashboard guard] could not verify driver " +
                        "registration",
                        readError
                    );

                    if (isPermissionDenied(readError)) {
                        await signOut(auth);
                        window.location.replace("driver-login.html?reason=rules");
                        return;
                    }

                    authorized = true;
                }
            }

            if (!authorized) {
                await signOut(auth);
                window.location.replace("driver-login.html");
                return;
            }

            showDashboard(
                "Welcome, " + (user.displayName || user.email || "Driver")
            );
        } catch (error) {
            console.error("[driver-dashboard guard]", error);

            await signOut(auth).catch(() => {});
            window.location.replace("driver-login.html");
        }
    });
}

/*
 * Register an invited driver without disturbing the inviter's session.
 *
 * Firebase Auth is a single signed-in user per app instance, so the new login
 * is created on a short-lived secondary app. The new UID is then recorded at
 * `drivers/<uid>/email` from the primary (inviter) session. Security Rules
 * allow an authorized driver to create that email field and prevent it from
 * being changed afterwards.
 */

export const DEFAULT_DRIVER_PASSWORD = "driver";

export function createDriverRegistrar({
    firebase,
    db,
    primaryAuth,
    firebaseConfig,
    now = Date.now,
    random = Math.random
}) {
    return async function registerInvitedDriver(email) {
        if (!firebase || !db || !primaryAuth?.currentUser) {
            const error = new Error("No signed-in driver session");
            error.code = "invite/not-signed-in";
            throw error;
        }

        const appName =
            "campusbus-invite-" +
            now().toString(36) +
            "-" +
            random().toString(36).slice(2, 8);

        let secondaryApp = null;

        try {
            secondaryApp = firebase.initializeApp(firebaseConfig, appName);

            const secondaryAuth = firebase.getAuth(secondaryApp);
            let credential;

            try {
                credential = await firebase.createUserWithEmailAndPassword(
                    secondaryAuth,
                    email,
                    DEFAULT_DRIVER_PASSWORD
                );
            } catch (error) {
                if (error?.code !== "auth/email-already-in-use") throw error;

                /*
                 * A previous invite may have created the account already.
                 * Signing in with the temporary password recovers its UID so
                 * the database record can be written again safely.
                 */
                try {
                    credential = await firebase.signInWithEmailAndPassword(
                        secondaryAuth,
                        email,
                        DEFAULT_DRIVER_PASSWORD
                    );
                } catch (signInError) {
                    const accountError = new Error(
                        "Account exists with a different password"
                    );
                    accountError.code = "invite/account-exists";
                    throw accountError;
                }
            }

            const uid = credential.user.uid;

            await firebase.set(
                firebase.ref(db, "drivers/" + uid + "/email"),
                email
            );

            return { uid, created: true };
        } finally {
            if (secondaryApp && typeof firebase?.deleteApp === "function") {
                await firebase.deleteApp(secondaryApp).catch(() => {});
            }
        }
    };
}

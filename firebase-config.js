/*
 * Firebase is optional.
 *
 * A real Firebase web config is installed below, so the SDKs are imported,
 * the app runs in live mode, and all pages use the shared Realtime Database.
 *
 * If these values are replaced with placeholders (or the Firebase CDN cannot
 * be reached), the SDKs are never loaded and the app falls back to the local
 * real-time demo.
 */
const firebaseConfig = {
    apiKey: "AIzaSyBeIXpJrlfLDLAIG1vrYEquaolOtEUFeOA",
    authDomain: "college-bus-tracker-e75b3.firebaseapp.com",
    databaseURL: "https://college-bus-tracker-e75b3-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "college-bus-tracker-e75b3",
    storageBucket: "college-bus-tracker-e75b3.firebasestorage.app",
    messagingSenderId: "558096716453",
    appId: "1:558096716453:web:12c743ac689f973152f34c"
};

const configLooksComplete = Object.values(firebaseConfig).every(
    (value) =>
        typeof value === "string" &&
        value.length > 0 &&
        !value.startsWith("YOUR_")
);

let isFirebaseConfigured = configLooksComplete;
let app = null;
let auth = null;
let db = null;
let firebase = null;
let initError = null;

if (configLooksComplete) {
    try {
        const [appSdk, authSdk, databaseSdk] = await Promise.all([
            import("https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js"),
            import("https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js"),
            import("https://www.gstatic.com/firebasejs/11.0.2/firebase-database.js")
        ]);

        app = appSdk.initializeApp(firebaseConfig);
        auth = authSdk.getAuth(app);
        db = databaseSdk.getDatabase(app);

        firebase = {
            ...appSdk,
            ...authSdk,
            ...databaseSdk
        };
    } catch (error) {
        console.warn(
            "[firebase] Could not initialize Firebase. " +
            "Falling back to the local demo.",
            error
        );

        initError = error;
        isFirebaseConfigured = false;
        app = null;
        auth = null;
        db = null;
        firebase = null;
    }
}

const dataMode = isFirebaseConfigured ? "firebase" : "demo";

if (typeof document !== "undefined") {
    document.documentElement.dataset.dataMode = dataMode;
}

export {
    app,
    auth,
    db,
    firebase,
    dataMode,
    initError,
    isFirebaseConfigured,
    firebaseConfig
};

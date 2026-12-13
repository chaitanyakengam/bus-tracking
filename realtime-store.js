import {
    db,
    firebase,
    isFirebaseConfigured
} from "./firebase-config.js";
import { withoutDemoBuses } from "./lib/bus-status.js";

const DB_ROOT = "publicBuses";
const STORAGE_KEY = "collegeBusTracker:publicBuses";
const CHANNEL_NAME = "collegeBusTracker:realtime";

/*
 * Real-time bus store.
 *
 * Firebase mode : one shared database, every tab gets onValue updates.
 * Demo mode     : no Firebase config, so positions are shared between
 *                 tabs in this browser with BroadcastChannel + localStorage.
 */
const firebaseMode = isFirebaseConfigured && Boolean(firebase) && Boolean(db);

export const isDemoMode = !firebaseMode;

let demoBuses = readStoredBuses();
const listeners = new Set();
let channel = null;

try {
    channel = new BroadcastChannel(CHANNEL_NAME);

    channel.addEventListener("message", (event) => {
        const message = event.data;

        if (message?.type === "buses" && message.buses) {
            demoBuses = message.buses;
            emitDemoBuses();
        }
    });
} catch (error) {
    channel = null;
}

window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;

    demoBuses = readStoredBuses();
    emitDemoBuses();
});

function readStoredBuses() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : null;

        return parsed && typeof parsed === "object" ? parsed : {};
    } catch (error) {
        return {};
    }
}

function emitDemoBuses() {
    listeners.forEach((listener) => {
        try {
            listener(demoBuses);
        } catch (error) {
            console.error("[realtime] listener failed", error);
        }
    });
}

export function sanitizeBusKey(value) {
    const key = String(value ?? "")
        .trim()
        .replace(/[.#$\[\]\/]/g, "-");

    return key || "bus";
}

/*
 * subscribeBuses(onBuses, onError) -> unsubscribe()
 */
export function subscribeBuses(onBuses, onError) {
    if (firebaseMode) {
        const busesRef = firebase.ref(db, DB_ROOT);

        return firebase.onValue(
            busesRef,
            (snapshot) => onBuses(withoutDemoBuses(snapshot.val() || {})),
            (error) => {
                console.error("[realtime] Firebase read failed", error);

                if (typeof onError === "function") {
                    onError(error);
                }
            }
        );
    }

    listeners.add(onBuses);

    queueMicrotask(() => onBuses(demoBuses));

    return () => {
        listeners.delete(onBuses);
    };
}

/*
 * Write the latest position for one bus.
 */
export async function publishBus(busKey, data) {
    const key = sanitizeBusKey(busKey);
    const payload = {
        ...data,
        updatedAt: Date.now()
    };

    if (firebaseMode) {
        await firebase.set(
            firebase.ref(db, `${DB_ROOT}/${key}`),
            payload
        );

        return;
    }

    demoBuses = {
        ...demoBuses,
        [key]: {
            ...(demoBuses[key] || {}),
            ...payload
        }
    };

    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(demoBuses));
    } catch (error) {
        console.warn("[realtime] could not persist demo data", error);
    }

    if (channel) {
        channel.postMessage({ type: "buses", buses: demoBuses });
    }

    emitDemoBuses();
}

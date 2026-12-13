/*
 * Pure helpers for interpreting one public bus record.
 *
 * Nothing in this file touches the DOM or Firebase, so it can be unit
 * tested with plain Node.js. Keeping rules such as "when is a bus stale?"
 * in one place prevents the tracker and dashboard from disagreeing.
 */

export const LIVE_WINDOW_MS = 20_000;      // 20 seconds
export const STALE_WINDOW_MS = 120_000;    // 2 minutes
export const EARTH_RADIUS_M = 6_371_000;

function numberOrNull(value) {
    if (value === null || value === undefined || value === "") return null;

    const number = Number(value);

    return Number.isFinite(number) ? number : null;
}

export function getBusLabel(bus, fallbackKey = "") {
    const number = String(bus?.busNumber ?? fallbackKey ?? "").trim();

    return number ? "Bus " + number : "Unnamed bus";
}

/*
 * Turn a raw public bus record into the exact state shown in the UI.
 *
 * Order matters:
 *   1. merged     - the bus is no longer the bus students should follow
 *   2. delayed    - a driver explicitly flagged a delay
 *   3. inactive   - trip has ended or never started
 *   4. offline    - no GPS update for more than two minutes
 *   5. signal lost- no GPS update for more than twenty seconds
 *   6. active     - healthy live data
 */
export function getBusState(bus = {}, now = Date.now()) {
    const status = String(bus.status || "").toLowerCase();
    const updatedAt = numberOrNull(bus.updatedAt);
    const ageMs = updatedAt === null ? Infinity : Math.max(0, now - updatedAt);
    const isTracking = Boolean(bus.isTracking);

    if (status === "merged" || bus.mergedInto) {
        return {
            code: "merged",
            label: "MERGED",
            tone: "merged",
            ageMs,
            isLive: false,
            isStale: false
        };
    }

    if (status === "delayed") {
        return {
            code: "delayed",
            label: "DELAYED",
            tone: "warn",
            ageMs,
            isLive: false,
            isStale: ageMs > LIVE_WINDOW_MS
        };
    }

    if (!isTracking || status === "inactive" || updatedAt === null) {
        return {
            code: "inactive",
            label: "INACTIVE",
            tone: "offline",
            ageMs,
            isLive: false,
            isStale: false
        };
    }

    if (ageMs > STALE_WINDOW_MS) {
        return {
            code: "offline",
            label: "OFFLINE",
            tone: "offline",
            ageMs,
            isLive: false,
            isStale: true
        };
    }

    if (ageMs > LIVE_WINDOW_MS) {
        return {
            code: "signal-lost",
            label: "SIGNAL LOST",
            tone: "warn",
            ageMs,
            isLive: false,
            isStale: true
        };
    }

    if (bus.isDemo || bus.source === "simulation") {
        return {
            code: "demo",
            label: "DEMO · LIVE",
            tone: "demo",
            ageMs,
            isLive: true,
            isStale: false
        };
    }

    return {
        code: "active",
        label: "ACTIVE",
        tone: "live",
        ageMs,
        isLive: true,
        isStale: false
    };
}

export function timeAgo(timestamp, now = Date.now()) {
    const value = numberOrNull(timestamp);

    if (value === null || value <= 0) return "—";

    const seconds = Math.max(0, Math.round((now - value) / 1000));

    if (seconds < 2) return "just now";
    if (seconds < 60) return seconds + "s ago";

    const minutes = Math.floor(seconds / 60);

    if (minutes < 60) return minutes + "m " + (seconds % 60) + "s ago";

    const hours = Math.floor(minutes / 60);

    if (hours < 24) return hours + "h " + (minutes % 60) + "m ago";

    return new Date(value).toLocaleDateString();
}

export function formatSpeed(speedKph) {
    const speed = numberOrNull(speedKph);

    return speed === null ? "—" : Math.round(speed) + " km/h";
}

export function formatHeading(degrees) {
    const value = numberOrNull(degrees);

    if (value === null) return "—";

    const normalized = ((value % 360) + 360) % 360;
    const directions = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    const direction = directions[Math.round(normalized / 45) % 8];

    return direction + " " + Math.round(normalized) + "°";
}

export function formatAccuracy(accuracyMeters) {
    const accuracy = numberOrNull(accuracyMeters);

    return accuracy === null ? "—" : "±" + Math.round(accuracy) + " m";
}

export function formatEta(minutes) {
    const value = numberOrNull(minutes);

    if (value === null) return "—";
    if (value <= 1) return "< 1 min";

    return "~" + Math.round(value) + " min";
}

export function formatDistance(meters) {
    const value = numberOrNull(meters);

    if (value === null) return "—";
    if (value < 1000) return Math.round(value) + " m";

    return (value / 1000).toFixed(1) + " km";
}

/*
 * Simulated buses are a local-demo feature, never part of the public feed.
 * Earlier builds wrote demo records into `publicBuses`, so live mode must
 * ignore any leftover entry that is explicitly flagged `isDemo: true`.
 */
export function withoutDemoBuses(buses = {}) {
    return Object.fromEntries(
        Object.entries(buses || {}).filter(
            ([, bus]) => bus?.isDemo !== true
        )
    );
}

export function sortBusEntries(buses = {}) {
    return Object.entries(buses).sort(([keyA, busA], [keyB, busB]) => {
        const labelA = String(busA?.busNumber || keyA);
        const labelB = String(busB?.busNumber || keyB);

        return labelA.localeCompare(labelB, undefined, {
            numeric: true,
            sensitivity: "base"
        });
    });
}

export function distanceMeters(a, b) {
    const lat1 = numberOrNull(a?.lat ?? a?.[0]);
    const lng1 = numberOrNull(a?.lng ?? a?.[1]);
    const lat2 = numberOrNull(b?.lat ?? b?.[0]);
    const lng2 = numberOrNull(b?.lng ?? b?.[1]);

    if ([lat1, lng1, lat2, lng2].some((value) => value === null)) {
        return null;
    }

    const toRadians = (degrees) => (degrees * Math.PI) / 180;
    const dLat = toRadians(lat2 - lat1);
    const dLng = toRadians(lng2 - lng1);
    const h =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRadians(lat1)) *
            Math.cos(toRadians(lat2)) *
            Math.sin(dLng / 2) ** 2;

    return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/*
 * Stops are ordered by the route array. Without a reliable "next stop"
 * index we pick the geometrically nearest stop and label the result as an
 * estimate, never as a guaranteed arrival time.
 */
export function findNearestStop(stops, position) {
    if (!Array.isArray(stops) || stops.length === 0) return null;

    let nearest = null;

    stops.forEach((stop, index) => {
        const distance = distanceMeters(position, stop);

        if (distance === null) return;

        if (!nearest || distance < nearest.distanceMeters) {
            nearest = {
                stop,
                index,
                distanceMeters: distance
            };
        }
    });

    return nearest;
}

/*
 * Straight-line ETA estimate. It deliberately uses the bus's current speed
 * only when the speed is believable, otherwise a conservative 20 km/h.
 * The UI labels the value "Est." because this is not road-routing data.
 */
export function estimateEtaMinutes(
    distance,
    speedKph,
    fallbackSpeedKph = 20
) {
    const meters = numberOrNull(distance);

    if (meters === null || meters <= 0) return null;

    const speed = numberOrNull(speedKph);
    const usableSpeed =
        speed !== null && speed > 2 ? speed : fallbackSpeedKph;

    const minutes = (meters / 1000 / usableSpeed) * 60;

    return Math.min(999, Math.max(1, Math.round(minutes)));
}

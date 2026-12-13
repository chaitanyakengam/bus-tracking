/*
 * Device-local favorites.
 *
 * Favorites are intentionally NOT stored in Firebase: students do not have
 * accounts and should not be tracked. Each browser keeps its own list.
 */

export const FAVORITES_KEY = "collegeBusTracker:favorites:v1";

function cleanList(value) {
    if (!Array.isArray(value)) return [];

    return [...new Set(
        value
            .filter((item) => typeof item === "string")
            .map((item) => item.trim())
            .filter(Boolean)
    )];
}

/*
 * createFavorites(storage) accepts a Storage-like object (localStorage in
 * the browser, a tiny mock in tests). If storage is blocked, the list still
 * works for the current page via an in-memory fallback.
 */
export function createFavorites(storage = globalThis.localStorage) {
    let memory = [];
    let storageAvailable = Boolean(storage);

    function read() {
        if (!storageAvailable) return [...memory];

        try {
            const raw = storage.getItem(FAVORITES_KEY);

            memory = cleanList(raw ? JSON.parse(raw) : []);
        } catch (error) {
            storageAvailable = false;
        }

        return [...memory];
    }

    function write(list) {
        memory = cleanList(list);

        if (!storageAvailable) return [...memory];

        try {
            storage.setItem(FAVORITES_KEY, JSON.stringify(memory));
        } catch (error) {
            // Quota or private-mode failure: keep the in-memory copy.
            storageAvailable = false;
        }

        return [...memory];
    }

    return {
        list: read,
        has(key) {
            return read().includes(String(key));
        },
        toggle(key) {
            const value = String(key);
            const list = read();
            const next = list.includes(value)
                ? list.filter((item) => item !== value)
                : [...list, value];

            return write(next);
        },
        clear() {
            return write([]);
        }
    };
}

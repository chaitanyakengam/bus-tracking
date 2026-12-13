/*
 * Normalize Firebase failures.
 *
 * Realtime Database errors differ between SDK versions. Some carry
 * `error.code = "PERMISSION_DENIED"`, while the modular SDK currently used by
 * this app can throw a plain error with only `message: "Permission denied"`.
 * Callers use these helpers so the guidance they show does not depend on the
 * shape of the error object.
 */

function textValues(error) {
    if (!error || typeof error !== "object") return [];

    return [
        error.code,
        error.name,
        error.message,
        error.serverCode,
        error.serverResponse,
        error.customData?.serverResponse,
        error.error?.message
    ].filter((value) => typeof value === "string" && value.length > 0);
}

function normalize(value) {
    return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

export function isPermissionDenied(error) {
    return textValues(error).some((value) => {
        const text = normalize(value);

        return (
            text.includes("permission_denied") ||
            text.includes("permissiondenied") ||
            text === "unauthorized"
        );
    });
}

export function isNetworkError(error) {
    return textValues(error).some((value) => {
        const text = normalize(value);

        return (
            text.includes("network") ||
            text.includes("connection") ||
            text.includes("unavailable") ||
            text.includes("timed_out") ||
            text.includes("timeout") ||
            text.includes("offline")
        );
    });
}

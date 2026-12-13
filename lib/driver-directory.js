/*
 * Turn the private `drivers` snapshot into a safe, ordered directory for the
 * dashboard. Only records that actually have a registered email are included.
 */

function cleanString(value, maxLength) {
    return typeof value === "string"
        ? value.trim().slice(0, maxLength)
        : "";
}

export function listRegisteredDrivers(value) {
    if (!value || typeof value !== "object") return [];

    return Object.entries(value)
        .filter(([, driver]) => {
            return (
                driver &&
                typeof driver === "object" &&
                typeof driver.email === "string" &&
                driver.email.trim().length > 0
            );
        })
        .map(([uid, driver]) => ({
            uid,
            email: cleanString(driver.email, 254).toLowerCase(),
            assignedBus: cleanString(driver.assignedBus, 12),
            routeName: cleanString(driver.routeName, 60),
            updatedAt: Number.isFinite(driver.updatedAt) ? driver.updatedAt : 0
        }))
        .sort((a, b) => a.email.localeCompare(b.email));
}

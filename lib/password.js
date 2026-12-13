/*
 * Validation for changing a driver password.
 *
 * Kept free of DOM and Firebase code so the rules can be unit tested and the
 * dashboard can show the same message every time.
 */

import { DEFAULT_DRIVER_PASSWORD } from "./driver-invite.js";

export const MIN_PASSWORD_LENGTH = 6;

export function validatePasswordChange({ current, next, confirm }) {
    if (!current) {
        return "Enter your current password.";
    }

    if (!next) {
        return "Enter a new password.";
    }

    if (next.length < MIN_PASSWORD_LENGTH) {
        return "Use at least " + MIN_PASSWORD_LENGTH + " characters.";
    }

    if (next === DEFAULT_DRIVER_PASSWORD) {
        return "Choose a password different from the temporary password.";
    }

    if (next === current) {
        return "The new password must be different from the current one.";
    }

    if (next !== confirm) {
        return "The new passwords do not match.";
    }

    return "";
}

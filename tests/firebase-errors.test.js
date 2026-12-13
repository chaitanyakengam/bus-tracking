import test from "node:test";
import assert from "node:assert/strict";
import {
    isNetworkError,
    isPermissionDenied
} from "../lib/firebase-errors.js";

test("the plain permission-denied error used by the Realtime Database SDK is detected", () => {
    /*
     * Observed live shape: no `code`, only the message.
     */
    assert.equal(
        isPermissionDenied({
            name: "Error",
            message: "Permission denied",
            serverResponse: null
        }),
        true
    );
});

test("coded permission-denied variants are detected", () => {
    assert.equal(
        isPermissionDenied({ code: "PERMISSION_DENIED" }),
        true
    );
    assert.equal(
        isPermissionDenied({ code: "database/permission-denied" }),
        true
    );
    assert.equal(
        isPermissionDenied({ code: "permission_denied" }),
        true
    );
});

test("permission denial in a server response or nested error is detected", () => {
    assert.equal(
        isPermissionDenied({ serverResponse: "Permission denied" }),
        true
    );
    assert.equal(
        isPermissionDenied({
            customData: { serverResponse: "PERMISSION_DENIED" }
        }),
        true
    );
    assert.equal(
        isPermissionDenied({ error: { message: "Permission denied" } }),
        true
    );
});

test("unrelated failures are not treated as permission denials", () => {
    assert.equal(isPermissionDenied(null), false);
    assert.equal(isPermissionDenied(undefined), false);
    assert.equal(isPermissionDenied("Permission denied"), false);
    assert.equal(isPermissionDenied(new Error("Network error")), false);
    assert.equal(
        isPermissionDenied({ code: "auth/wrong-password" }),
        false
    );
});

test("network failures are recognized", () => {
    assert.equal(
        isNetworkError({ code: "auth/network-request-failed" }),
        true
    );
    assert.equal(isNetworkError({ message: "Connection lost" }), true);
    assert.equal(isNetworkError({ message: "Permission denied" }), false);
    assert.equal(isNetworkError(null), false);
});

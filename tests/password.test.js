import test from "node:test";
import assert from "node:assert/strict";
import {
    MIN_PASSWORD_LENGTH,
    validatePasswordChange
} from "../lib/password.js";

function check(values) {
    return validatePasswordChange({
        current: "driver",
        next: "Route-2026",
        confirm: "Route-2026",
        ...values
    });
}

test("a complete, different password is accepted", () => {
    assert.equal(check({}), "");
    assert.equal(MIN_PASSWORD_LENGTH, 6);
});

test("the current password is required", () => {
    assert.match(check({ current: "" }), /current password/i);
});

test("a new password is required", () => {
    assert.match(check({ next: "" }), /new password/i);
});

test("short passwords are rejected", () => {
    assert.match(
        check({ next: "12345", confirm: "12345" }),
        /at least 6/i
    );

    assert.equal(check({ next: "123456", confirm: "123456" }), "");
});

test("the temporary password cannot be reused", () => {
    assert.match(
        check({ next: "driver", confirm: "driver" }),
        /different from the temporary password/i
    );
});

test("the new password must differ from the current one", () => {
    assert.match(
        check({
            current: "Route-2026",
            next: "Route-2026",
            confirm: "Route-2026"
        }),
        /different from the current one/i
    );
});

test("the confirmation must match", () => {
    assert.match(
        check({ confirm: "Route-2027" }),
        /do not match/i
    );
});

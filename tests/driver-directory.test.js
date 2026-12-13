import test from "node:test";
import assert from "node:assert/strict";
import { listRegisteredDrivers } from "../lib/driver-directory.js";

test("missing or malformed driver data becomes an empty list", () => {
    assert.deepEqual(listRegisteredDrivers(null), []);
    assert.deepEqual(listRegisteredDrivers(undefined), []);
    assert.deepEqual(listRegisteredDrivers("drivers"), []);
    assert.deepEqual(listRegisteredDrivers({}), []);
});

test("only records with a usable email are listed", () => {
    const directory = listRegisteredDrivers({
        "uid-a": { email: "a@college.edu" },
        "uid-x": { assignedBus: "200" },
        "uid-y": null,
        "uid-z": { email: "   " },
        "uid-n": { email: "n@college.edu" }
    });

    assert.deepEqual(
        directory.map((driver) => driver.email),
        ["a@college.edu", "n@college.edu"]
    );
});

test("emails are trimmed, lowercased and sorted", () => {
    const directory = listRegisteredDrivers({
        "uid-b": { email: " B@College.edu " },
        "uid-a": { email: "a@college.edu" }
    });

    assert.deepEqual(
        directory.map((driver) => driver.email),
        ["a@college.edu", "b@college.edu"]
    );
});

test("bus, route and timestamp are cleaned for display", () => {
    const [driver] = listRegisteredDrivers({
        "uid-b": {
            email: "b@college.edu",
            assignedBus: "  105-EXTRA-LONG  ",
            routeName: "  Route B  ",
            updatedAt: 1700000000000
        }
    });

    assert.equal(driver.uid, "uid-b");
    assert.equal(driver.assignedBus, "105-EXTRA-LO");
    assert.equal(driver.routeName, "Route B");
    assert.equal(driver.updatedAt, 1700000000000);
});

test("wrong field types fall back to empty values", () => {
    const [driver] = listRegisteredDrivers({
        "uid-n": {
            email: "n@college.edu",
            assignedBus: 123,
            routeName: 456,
            updatedAt: "soon"
        }
    });

    assert.equal(driver.assignedBus, "");
    assert.equal(driver.routeName, "");
    assert.equal(driver.updatedAt, 0);
});

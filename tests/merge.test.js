import test from "node:test";
import assert from "node:assert/strict";

import {
    resolveMergeTarget,
    collectMergeAnnouncements
} from "../lib/merge.js";

test("resolves a chain of merges", () => {
    const buses = {
        "100": { busNumber: "100", mergedInto: "105" },
        "105": { busNumber: "105", mergedInto: "110" },
        "110": { busNumber: "110" }
    };

    const result = resolveMergeTarget(buses, "100");

    assert.equal(result.key, "110");
    assert.equal(result.bus.busNumber, "110");
    assert.deepEqual(result.chain, ["100", "105", "110"]);
    assert.equal(result.missing, false);
    assert.equal(result.circular, false);
});

test("reports a missing replacement bus", () => {
    const result = resolveMergeTarget(
        { "100": { busNumber: "100", mergedInto: "999" } },
        "100"
    );

    assert.equal(result.key, "999");
    assert.equal(result.bus, null);
    assert.equal(result.missing, true);
    assert.equal(result.circular, false);
});

test("detects a circular merge", () => {
    const buses = {
        "100": { busNumber: "100", mergedInto: "105" },
        "105": { busNumber: "105", mergedInto: "100" }
    };

    const result = resolveMergeTarget(buses, "100");

    assert.equal(result.circular, true);
    assert.deepEqual(result.chain, ["100", "105"]);
});

test("detects a self merge", () => {
    const result = resolveMergeTarget(
        { "100": { busNumber: "100", mergedInto: "100" } },
        "100"
    );

    assert.equal(result.circular, true);
    assert.equal(result.key, "100");
});

test("respects the maximum number of hops", () => {
    const buses = {
        "1": { mergedInto: "2" },
        "2": { mergedInto: "3" },
        "3": { mergedInto: "4" },
        "4": { mergedInto: "5" }
    };

    const result = resolveMergeTarget(buses, "1", 2);

    assert.equal(result.key, "3");
    assert.deepEqual(result.chain, ["1", "2", "3"]);
});

test("unknown starting key returns an empty result", () => {
    const result = resolveMergeTarget({}, "100");

    assert.equal(result.key, "100");
    assert.equal(result.bus, null);
    assert.equal(result.missing, true);
});

test("collects public merge announcements", () => {
    const buses = {
        "100": {
            busNumber: "100",
            mergedInto: "105",
            mergedAt: 1_700_000_000_000,
            mergeNote: "Low passenger count"
        },
        "105": {
            busNumber: "105"
        },
        "110": {
            busNumber: "110"
        }
    };

    const announcements = collectMergeAnnouncements(buses);

    assert.equal(announcements.length, 1);
    assert.equal(announcements[0].fromNumber, "100");
    assert.equal(announcements[0].toNumber, "105");
    assert.equal(announcements[0].note, "Low passenger count");
    assert.equal(announcements[0].missing, false);
});

test("announcements include missing replacement details", () => {
    const announcements = collectMergeAnnouncements({
        "100": {
            busNumber: "100",
            mergedInto: "999",
            mergedAt: 1
        }
    });

    assert.equal(announcements.length, 1);
    assert.equal(announcements[0].toKey, "999");
    assert.equal(announcements[0].missing, true);
});

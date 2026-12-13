import test from "node:test";
import assert from "node:assert/strict";

import {
    getBusState,
    timeAgo,
    formatSpeed,
    formatHeading,
    formatAccuracy,
    formatEta,
    formatDistance,
    sortBusEntries,
    withoutDemoBuses,
    distanceMeters,
    findNearestStop,
    estimateEtaMinutes
} from "../lib/bus-status.js";

const NOW = 1_700_000_000_000;

test("active bus inside the 20 second window", () => {
    const state = getBusState(
        { isTracking: true, status: "active", updatedAt: NOW - 5_000 },
        NOW
    );

    assert.equal(state.code, "active");
    assert.equal(state.label, "ACTIVE");
    assert.equal(state.tone, "live");
    assert.equal(state.isLive, true);
});

test("demo bus keeps a demo label", () => {
    const state = getBusState(
        {
            isTracking: true,
            isDemo: true,
            status: "active",
            updatedAt: NOW - 1_000
        },
        NOW
    );

    assert.equal(state.code, "demo");
    assert.equal(state.tone, "demo");
});

test("delayed status wins over a fresh timestamp", () => {
    const state = getBusState(
        { isTracking: true, status: "delayed", updatedAt: NOW },
        NOW
    );

    assert.equal(state.code, "delayed");
    assert.equal(state.tone, "warn");
});

test("merged bus is never shown as live", () => {
    const state = getBusState(
        {
            isTracking: true,
            status: "active",
            updatedAt: NOW,
            mergedInto: "105"
        },
        NOW
    );

    assert.equal(state.code, "merged");
    assert.equal(state.tone, "merged");
});

test("inactive trip has no live position", () => {
    const state = getBusState(
        { isTracking: false, status: "inactive", updatedAt: NOW },
        NOW
    );

    assert.equal(state.code, "inactive");
    assert.equal(state.tone, "offline");
});

test("missing updatedAt is treated as inactive", () => {
    assert.equal(
        getBusState({ isTracking: true, status: "active" }, NOW).code,
        "inactive"
    );
});

test("stale GPS becomes signal lost after 20 seconds", () => {
    const state = getBusState(
        { isTracking: true, status: "active", updatedAt: NOW - 30_000 },
        NOW
    );

    assert.equal(state.code, "signal-lost");
    assert.equal(state.tone, "warn");
    assert.equal(state.isStale, true);
});

test("stale GPS becomes offline after two minutes", () => {
    const state = getBusState(
        { isTracking: true, status: "active", updatedAt: NOW - 121_000 },
        NOW
    );

    assert.equal(state.code, "offline");
    assert.equal(state.tone, "offline");
});

test("timeAgo handles valid and invalid timestamps", () => {
    assert.equal(timeAgo(null, NOW), "—");
    assert.equal(timeAgo(NOW, NOW), "just now");
    assert.equal(timeAgo(NOW - 5_000, NOW), "5s ago");
    assert.equal(timeAgo(NOW - 65_000, NOW), "1m 5s ago");
    assert.equal(timeAgo(NOW - 3_900_000, NOW), "1h 5m ago");
});

test("formatting helpers stay readable", () => {
    assert.equal(formatSpeed(34.4), "34 km/h");
    assert.equal(formatSpeed(null), "—");
    assert.equal(formatSpeed(undefined), "—");
    assert.equal(formatSpeed(""), "—");
    assert.equal(formatHeading(0), "N 0°");
    assert.equal(formatHeading(45), "NE 45°");
    assert.equal(formatHeading(350), "N 350°");
    assert.equal(formatAccuracy(12.6), "±13 m");
    assert.equal(formatEta(1), "< 1 min");
    assert.equal(formatEta(5), "~5 min");
    assert.equal(formatEta(null), "—");
    assert.equal(formatDistance(500), "500 m");
    assert.equal(formatDistance(1_500), "1.5 km");
});

test("bus list sorts numerically by bus number", () => {
    const entries = sortBusEntries({
        "110": { busNumber: "110" },
        "100": { busNumber: "100" },
        "105": { busNumber: "105" }
    });

    assert.deepEqual(
        entries.map(([key]) => key),
        ["100", "105", "110"]
    );
});

test("live feed drops leftover demo records", () => {
    const filtered = withoutDemoBuses({
        "100": { busNumber: "100", isDemo: true },
        "105": { busNumber: "105", isDemo: false },
        "557": { busNumber: "557" }
    });

    assert.deepEqual(Object.keys(filtered), ["105", "557"]);
});

test("demo filter tolerates empty or null input", () => {
    assert.deepEqual(withoutDemoBuses(), {});
    assert.deepEqual(withoutDemoBuses(null), {});
});

test("distanceMeters returns zero for the same point", () => {
    assert.equal(
        distanceMeters(
            { lat: 12.9249, lng: 80.1 },
            { lat: 12.9249, lng: 80.1 }
        ),
        0
    );
});

test("distanceMeters returns a plausible Chennai distance", () => {
    const distance = distanceMeters(
        { lat: 12.9249, lng: 80.1 },
        { lat: 13.0067, lng: 80.2206 }
    );

    assert.ok(distance > 10_000);
    assert.ok(distance < 30_000);
});

test("findNearestStop picks the closest stop", () => {
    const stops = [
        { name: "A", lat: 12.95, lng: 80.1 },
        { name: "B", lat: 12.96, lng: 80.12 },
        { name: "C", lat: 13.0, lng: 80.2 }
    ];

    const nearest = findNearestStop(stops, { lat: 12.9601, lng: 80.1201 });

    assert.equal(nearest.index, 1);
    assert.equal(nearest.stop.name, "B");
});

test("findNearestStop returns null without usable stops", () => {
    assert.equal(findNearestStop([], { lat: 12.9, lng: 80.1 }), null);
    assert.equal(findNearestStop(null, { lat: 12.9, lng: 80.1 }), null);
});

test("ETA estimate uses speed, fallback and clamping", () => {
    assert.equal(estimateEtaMinutes(1_000, 30), 2);
    assert.equal(estimateEtaMinutes(1_000, 0), 3);
    assert.equal(estimateEtaMinutes(1_000, 30, 20), 2);
    assert.equal(estimateEtaMinutes(0, 30), null);
    assert.equal(estimateEtaMinutes(null, 30), null);
});

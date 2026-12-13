import test from "node:test";
import assert from "node:assert/strict";

import {
    TRACKING_WINDOWS,
    getZonedMinutes,
    getTrackingSchedule,
    formatDuration,
    describeSchedule
} from "../lib/tracking-window.js";

const IST = "Asia/Kolkata";
const at = (iso) => new Date(iso);

test("service windows are 07:00-09:30 and 16:30-18:30 IST", () => {
    assert.deepEqual(
        TRACKING_WINDOWS.map((window) => [
            window.startMinute,
            window.endMinute
        ]),
        [
            [420, 570],
            [990, 1110]
        ]
    );
});

test("morning window is open at 07:00 IST", () => {
    /* 01:30 UTC is 07:00 IST. */
    const schedule = getTrackingSchedule(at("2026-12-12T01:30:00Z"), IST);

    assert.equal(schedule.isOpen, true);
    assert.equal(schedule.currentWindow.startMinute, 420);
    assert.equal(schedule.minutesUntilClose, 150);
});

test("morning window closes exactly at 09:30 IST", () => {
    /* 04:00 UTC is 09:30 IST. */
    const schedule = getTrackingSchedule(at("2026-12-12T04:00:00Z"), IST);

    assert.equal(schedule.isOpen, false);
    assert.equal(schedule.nextWindow.startMinute, 990);
    assert.equal(schedule.minutesUntilOpen, 420);
});

test("midday break points to the evening window", () => {
    /* 06:00 UTC is 11:30 IST. */
    const schedule = getTrackingSchedule(at("2026-12-12T06:00:00Z"), IST);

    assert.equal(schedule.isOpen, false);
    assert.equal(schedule.minutes, 690);
    assert.equal(schedule.nextWindow.startMinute, 990);
    assert.equal(schedule.minutesUntilOpen, 300);
});

test("evening window is open at 16:30 IST", () => {
    /* 11:00 UTC is 16:30 IST. */
    const schedule = getTrackingSchedule(at("2026-12-12T11:00:00Z"), IST);

    assert.equal(schedule.isOpen, true);
    assert.equal(schedule.currentWindow.startMinute, 990);
});

test("after 18:30 the next window is tomorrow morning", () => {
    /* 13:00 UTC is 18:30 IST. */
    const schedule = getTrackingSchedule(at("2026-12-12T13:00:00Z"), IST);

    assert.equal(schedule.isOpen, false);
    assert.equal(schedule.nextWindow.startMinute, 420);
    assert.equal(schedule.minutesUntilOpen, 750);
});

test("midnight is outside service hours", () => {
    /* 18:30 UTC is 00:00 IST the next day. */
    const schedule = getTrackingSchedule(at("2026-12-12T18:30:00Z"), IST);

    assert.equal(schedule.isOpen, false);
    assert.equal(schedule.minutes, 0);
    assert.equal(schedule.nextWindow.startMinute, 420);
    assert.equal(schedule.minutesUntilOpen, 420);
});

test("timezone conversion ignores the host clock", () => {
    /* 01:30 UTC is always 07:00 in India. */
    assert.equal(getZonedMinutes(at("2026-12-12T01:30:00Z"), IST), 420);
});

test("duration formatting stays readable", () => {
    assert.equal(formatDuration(0), "0 min");
    assert.equal(formatDuration(45), "45 min");
    assert.equal(formatDuration(60), "1h");
    assert.equal(formatDuration(90), "1h 30m");
    assert.equal(formatDuration(750), "12h 30m");
});

test("schedule description mentions the right time", () => {
    const open = getTrackingSchedule(at("2026-12-12T11:00:00Z"), IST);
    const closed = getTrackingSchedule(at("2026-12-12T04:00:00Z"), IST);

    assert.match(describeSchedule(open), /open until 6:30 PM IST/);
    assert.match(describeSchedule(closed), /Opens at 4:30 PM IST/);
});

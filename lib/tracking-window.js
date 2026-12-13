/*
 * Service hours for live GPS sharing.
 *
 * Drivers may only broadcast their location during the college bus
 * service windows. Times are evaluated in India Standard Time so a phone
 * with the wrong timezone still follows the college timetable.
 *
 * This file is pure (no DOM, no Firebase) so it can be unit tested.
 */

export const TRACKING_TIME_ZONE = "Asia/Kolkata";

export const TRACKING_WINDOWS = [
    {
        startMinute: 7 * 60,        // 07:00
        endMinute: 9 * 60 + 30,     // 09:30
        startLabel: "7:00 AM",
        endLabel: "9:30 AM",
        label: "7:00–9:30 AM"
    },
    {
        startMinute: 16 * 60 + 30,  // 16:30
        endMinute: 18 * 60 + 30,    // 18:30
        startLabel: "4:30 PM",
        endLabel: "6:30 PM",
        label: "4:30–6:30 PM"
    }
];

const MINUTES_PER_DAY = 24 * 60;

/*
 * Minutes since midnight in the requested timezone.
 */
export function getZonedMinutes(date = new Date(), timeZone = TRACKING_TIME_ZONE) {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23"
    }).formatToParts(date);

    const hour = Number(parts.find((part) => part.type === "hour")?.value);
    const minute = Number(parts.find((part) => part.type === "minute")?.value);

    return ((Number.isFinite(hour) ? hour : 0) % 24) * 60 +
        (Number.isFinite(minute) ? minute : 0);
}

/*
 * Where we are relative to the daily service windows.
 *
 * Returns:
 *   isOpen          - GPS sharing is allowed right now
 *   currentWindow   - the window in progress (null when closed)
 *   nextWindow      - the next window that will open
 *   minutesUntilClose / minutesUntilOpen
 */
export function getTrackingSchedule(
    date = new Date(),
    timeZone = TRACKING_TIME_ZONE
) {
    const minutes = getZonedMinutes(date, timeZone);

    for (const window of TRACKING_WINDOWS) {
        if (minutes >= window.startMinute && minutes < window.endMinute) {
            return {
                isOpen: true,
                minutes,
                currentWindow: window,
                nextWindow: window,
                minutesUntilClose: window.endMinute - minutes,
                minutesUntilOpen: 0
            };
        }
    }

    const upcoming = TRACKING_WINDOWS.find(
        (window) => window.startMinute > minutes
    );

    if (upcoming) {
        return {
            isOpen: false,
            minutes,
            currentWindow: null,
            nextWindow: upcoming,
            minutesUntilClose: null,
            minutesUntilOpen: upcoming.startMinute - minutes
        };
    }

    const first = TRACKING_WINDOWS[0];

    return {
        isOpen: false,
        minutes,
        currentWindow: null,
        nextWindow: first,
        minutesUntilClose: null,
        minutesUntilOpen: MINUTES_PER_DAY - minutes + first.startMinute
    };
}

export function formatDuration(totalMinutes) {
    const minutes = Math.max(0, Math.round(Number(totalMinutes) || 0));
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;

    if (hours && rest) return hours + "h " + rest + "m";
    if (hours) return hours + "h";
    return rest + " min";
}

/*
 * One-line summary for the driver dashboard.
 */
export function describeSchedule(schedule) {
    if (schedule?.isOpen) {
        return "Service hours open until " +
            schedule.currentWindow.endLabel + " IST.";
    }

    if (!schedule?.nextWindow) return "Service hours are closed.";

    return "Service hours closed. Opens at " +
        schedule.nextWindow.startLabel + " IST (in " +
        formatDuration(schedule.minutesUntilOpen) + ").";
}

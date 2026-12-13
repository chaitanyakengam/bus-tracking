/*
 * Public bus tracker.
 *
 * Data sources:
 *   - Firebase mode: one publicBuses node, read with onValue().
 *   - Local demo:    simulated buses that move every second and support a
 *                    driver tab broadcasting through localStorage.
 *
 * The page never asks for an account and never reads private nodes.
 */
import {
    subscribeBuses,
    isDemoMode
} from "./realtime-store.js";

import {
    DEMO_BUSES,
    createDemoSimulator
} from "./demo-buses.js";

import {
    getBusLabel,
    getBusState,
    timeAgo,
    formatSpeed,
    formatAccuracy,
    formatEta,
    formatDistance,
    sortBusEntries,
    findNearestStop,
    estimateEtaMinutes
} from "./lib/bus-status.js";

import { createFavorites } from "./lib/favorites.js";
import {
    resolveMergeTarget,
    collectMergeAnnouncements
} from "./lib/merge.js";
import { createTrackerMap } from "./lib/tracker-map.js";

/* ---------- DOM ---------- */

const busSearch = document.getElementById("busSearch");
const clearSearch = document.getElementById("clearSearch");
const busList = document.getElementById("busList");
const busCount = document.getElementById("busCount");
const busCountLabel = document.getElementById("busCountLabel");
const listEmpty = document.getElementById("listEmpty");
const favoritesOnly = document.getElementById("favoritesOnly");
const favoriteButton = document.getElementById("favoriteButton");
const selectedTitle = document.getElementById("selectedTitle");
const selectedRoute = document.getElementById("selectedRoute");
const statusPill = document.getElementById("statusPill");
const mergeBanner = document.getElementById("mergeBanner");
const mapElement = document.getElementById("map");
const mapEmpty = document.getElementById("mapEmpty");
const followInput = document.getElementById("follow");
const updatedValue = document.getElementById("updated");
const speedValue = document.getElementById("speed");
const accuracyValue = document.getElementById("accuracy");
const etaValue = document.getElementById("eta");
const dataAgeNote = document.getElementById("dataAgeNote");
const routeMeta = document.getElementById("routeMeta");
const sourcePill = document.getElementById("sourcePill");
const stopList = document.getElementById("stopList");
const announcementList = document.getElementById("announcementList");
const alertStack = document.getElementById("alertStack");
const connectionPill = document.getElementById("connectionPill");

/* ---------- State ---------- */

const favorites = createFavorites();

const state = {
    buses: {},
    liveBuses: {},
    selectedKey: "",
    query: "",
    favorites: new Set(favorites.list()),
    favoritesOnly: false,
    mergeContext: null,
    online: navigator.onLine !== false,
    firebaseError: "",
    listSignature: "",
    announcementSignature: "",
    alertSignature: "",
    lastStatusSignature: "",
    mapVisible: false,
    pendingDeepLink:
        new URLSearchParams(window.location.search).get("bus") ||
        window.location.hash.replace(/^#/, "") ||
        ""
};

const simulators = new Map();
let simulationTimer = null;

const trackerMap = createTrackerMap(mapElement, {
    onManualPan() {
        if (followInput) followInput.checked = false;
    },

    /*
     * Tapping a preview marker on the map selects that bus, exactly like
     * choosing it from the list.
     */
    onSelectBus(key) {
        selectBus(key);
    }
});

/* ---------- Helpers ---------- */

function selectedBus() {
    return state.buses[state.selectedKey] || null;
}

function stopsFor(bus, key = state.selectedKey) {
    if (Array.isArray(bus?.stops) && bus.stops.length > 0) {
        return bus.stops;
    }

    return DEMO_BUSES[key]?.stops || [];
}

function withSource(buses, source) {
    return Object.fromEntries(
        Object.entries(buses || {}).map(([key, bus]) => [
            key,
            { ...bus, source }
        ])
    );
}

function findBusKey(identifier) {
    const value = String(identifier || "").trim().toLowerCase();

    if (!value) return "";

    if (state.buses[identifier]) return identifier;

    const direct = Object.keys(state.buses).find(
        (key) => key.toLowerCase() === value
    );

    if (direct) return direct;

    const byNumber = Object.entries(state.buses).find(
        ([key, bus]) => String(bus.busNumber || key).toLowerCase() === value
    );

    return byNumber ? byNumber[0] : "";
}

function visibleEntries() {
    return sortBusEntries(state.buses).filter(([key, bus]) => {
        if (state.favoritesOnly && !state.favorites.has(key)) {
            return false;
        }

        if (!state.query) return true;

        const haystack = [
            key,
            bus.busNumber || "",
            bus.routeName || ""
        ].join(" ").toLowerCase();

        return haystack.includes(state.query);
    });
}

function setText(element, text) {
    if (element) element.textContent = text;
}

function createStatusPill(status) {
    const pill = document.createElement("span");

    pill.className = "pill " + status.tone;
    pill.textContent = status.label;

    return pill;
}

function setStatusPill(status) {
    if (!statusPill) return;

    statusPill.className = "pill " + status.tone;
    statusPill.textContent = status.label;
}

function updateUrl() {
    try {
        const url = new URL(window.location.href);

        if (state.selectedKey) {
            url.searchParams.set("bus", state.selectedKey);
        } else {
            url.searchParams.delete("bus");
        }

        window.history.replaceState(null, "", url);
    } catch (error) {
        // file:// or a restricted browser: ignore, the page still works.
    }
}

/*
 * If the requested bus has been merged, follow the merge pointer and show
 * the replacement. Circular or missing links stay on the original key and
 * display a verification warning instead of an endless redirect.
 */
function resolveSelection(key) {
    const bus = state.buses[key];

    if (!bus) return key;

    const merged =
        Boolean(bus.mergedInto) ||
        String(bus.status || "").toLowerCase() === "merged";

    if (merged) {
        const target = resolveMergeTarget(state.buses, key);
        const usableTarget = target.bus && !target.circular;

        state.mergeContext = {
            fromKey: key,
            fromNumber: getBusLabel(bus, key),
            toKey: target.key,
            toNumber: target.bus
                ? getBusLabel(target.bus, target.key)
                : null,
            missing: target.missing,
            circular: target.circular
        };

        return usableTarget ? target.key : key;
    }

    if (state.mergeContext?.toKey === key) {
        return key;
    }

    state.mergeContext = null;
    return key;
}

function selectBus(key) {
    if (!state.buses[key]) return;

    state.selectedKey = resolveSelection(key);
    state.listSignature = "";
    state.lastStatusSignature = "";

    updateUrl();
    renderBusList();
    renderSelected();
    renderAlerts();
}

/* ---------- Bus list ---------- */

function renderBusList() {
    if (!busList) return;

    const entries = visibleEntries();
    const total = Object.keys(state.buses).length;

    if (busCount) busCount.textContent = String(entries.length);

    if (busCountLabel) {
        busCountLabel.textContent = total === 0
            ? "Waiting for buses…"
            : entries.length + " of " + total +
              " bus" + (total === 1 ? "" : "es") + " shown";
    }

    if (listEmpty) listEmpty.hidden = entries.length > 0;

    const signature = entries
        .map(([key, bus]) => {
            const status = getBusState(bus);

            return [
                key,
                bus.busNumber || "",
                bus.routeName || "",
                status.label,
                state.favorites.has(key) ? "fav" : "",
                key === state.selectedKey ? "selected" : ""
            ].join("|");
        })
        .join("~");

    if (signature === state.listSignature) return;

    state.listSignature = signature;

    const fragment = document.createDocumentFragment();

    entries.forEach(([key, bus]) => {
        const status = getBusState(bus);
        const isSelected = key === state.selectedKey;
        const isFavorite = state.favorites.has(key);
        const label = getBusLabel(bus, key);

        const card = document.createElement("article");
        card.className = "bus-card";
        card.setAttribute("role", "listitem");

        if (isSelected) card.classList.add("is-selected");

        const select = document.createElement("button");
        select.type = "button";
        select.className = "bus-card-select";
        select.dataset.busKey = key;
        select.setAttribute("aria-pressed", String(isSelected));

        const avatar = document.createElement("span");
        avatar.className = "bus-avatar";
        avatar.textContent = "🚌";
        avatar.setAttribute("aria-hidden", "true");

        const copy = document.createElement("span");
        copy.className = "bus-card-copy";

        const title = document.createElement("strong");
        title.textContent = label;

        const route = document.createElement("span");
        route.className = "bus-card-route";
        route.textContent = bus.routeName || "Route not provided";

        copy.append(title, route);

        const lastUpdate = document.createElement("span");
        lastUpdate.className = "bus-card-time";
        lastUpdate.textContent = bus.updatedAt
            ? timeAgo(bus.updatedAt)
            : "No GPS yet";

        const chevron = document.createElement("span");
        chevron.className = "bus-card-chevron";
        chevron.textContent = "›";
        chevron.setAttribute("aria-hidden", "true");

        select.append(
            avatar,
            copy,
            createStatusPill(status),
            lastUpdate,
            chevron
        );

        const fav = document.createElement("button");
        fav.type = "button";
        fav.className = "bus-fav";
        fav.dataset.favoriteKey = key;
        fav.textContent = isFavorite ? "★" : "☆";
        fav.setAttribute(
            "aria-label",
            (isFavorite ? "Remove " : "Add ") + label +
            (isFavorite ? " from favorites" : " to favorites")
        );
        fav.setAttribute("aria-pressed", String(isFavorite));

        if (isFavorite) fav.classList.add("is-active");

        card.append(select, fav);
        fragment.append(card);
    });

    busList.replaceChildren(fragment);
}

/* ---------- Selected bus ---------- */

function showMapEmpty(message) {
    if (mapEmpty) {
        mapEmpty.hidden = false;

        const text = mapEmpty.querySelector("p");
        if (text) text.textContent = message;
    }

    state.mapVisible = false;
}

function showMap() {
    if (mapEmpty) mapEmpty.hidden = true;

    if (!state.mapVisible) {
        state.mapVisible = true;
        trackerMap.invalidate();
    }
}

function previewTone(status) {
    if (!status) return "live";
    if (status.code === "demo") return "demo";
    if (status.code === "offline") return "offline";
    if (status.code === "signal-lost" || status.code === "delayed") {
        return "warn";
    }

    return "live";
}

/*
 * Draw a small marker for every bus that has a position, so students can
 * preview the whole fleet before choosing one. Ended or merged trips are
 * skipped because their live location is intentionally not public.
 */
function renderOverview(excludeKey = "") {
    const entries = [];

    Object.entries(state.buses).forEach(([key, bus]) => {
        if (key === excludeKey) return;

        const status = getBusState(bus);

        if (status.code === "inactive" || status.code === "merged") return;

        const lat = Number(bus.lat);
        const lng = Number(bus.lng);

        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

        entries.push({
            key,
            bus,
            label: getBusLabel(bus, key),
            tone: previewTone(status)
        });
    });

    trackerMap.renderOverview(entries, {
        selectedKey: excludeKey,
        fit: !excludeKey
    });

    return entries.length;
}

function computeEta(bus, status) {
    const position = {
        lat: Number(bus?.lat),
        lng: Number(bus?.lng)
    };

    const hasPosition =
        Number.isFinite(position.lat) &&
        Number.isFinite(position.lng);

    if (!hasPosition) return null;

    const nearest = findNearestStop(stopsFor(bus), position);

    if (!nearest) return null;

    const hiddenCodes = ["inactive", "offline", "merged"];

    const minutes = hiddenCodes.includes(status.code)
        ? null
        : estimateEtaMinutes(nearest.distanceMeters, bus.speedKph);

    return { nearest, minutes };
}

function updateDataAgeNote(bus, status) {
    if (!dataAgeNote) return;

    const age = timeAgo(bus.updatedAt);

    if (!bus.updatedAt) {
        dataAgeNote.hidden = false;
        dataAgeNote.textContent =
            "No GPS update has been received for this bus yet.";
        return;
    }

    if (status.code === "signal-lost") {
        dataAgeNote.hidden = false;
        dataAgeNote.textContent =
            "No GPS update for " + age +
            ". Showing the last known position, not live data.";
        return;
    }

    if (status.code === "offline") {
        dataAgeNote.hidden = false;
        dataAgeNote.textContent =
            "No GPS update for " + age +
            ". Live location is hidden until the driver reconnects.";
        return;
    }

    if (status.code === "merged") {
        dataAgeNote.hidden = false;
        dataAgeNote.textContent =
            "This bus was merged into another bus. Follow the replacement " +
            "bus for live position.";
        return;
    }

    dataAgeNote.hidden = true;
    dataAgeNote.textContent = "";
}

function updateSelectedMeta(bus, status) {
    const label = getBusLabel(bus, state.selectedKey);
    const stops = stopsFor(bus);
    const eta = computeEta(bus, status);
    const isDemoData = isDemoMode || bus.isDemo;

    setText(selectedTitle, label);
    setText(selectedRoute, bus.routeName || "Route not provided");
    setStatusPill(status);

    if (updatedValue) {
        updatedValue.textContent = timeAgo(bus.updatedAt);
        updatedValue.title = bus.updatedAt
            ? new Date(Number(bus.updatedAt)).toLocaleString()
            : "";
    }

    setText(speedValue, formatSpeed(bus.speedKph));
    setText(accuracyValue, formatAccuracy(bus.accuracy));

    if (etaValue) {
        etaValue.textContent = eta?.minutes
            ? formatEta(eta.minutes)
            : "—";

        etaValue.title = eta?.nearest
            ? eta.nearest.stop.name + " · " +
              formatDistance(eta.nearest.distanceMeters) + " away"
            : "";
    }

    if (routeMeta) {
        routeMeta.textContent = stops.length
            ? stops.length + " stop" + (stops.length === 1 ? "" : "s") +
              " · " + (bus.routeName || "Route")
            : "No stops published for this route";
    }

    if (sourcePill) {
        sourcePill.className = "source-pill" + (isDemoData ? " demo" : "");
        sourcePill.textContent = isDemoData ? "DEMO DATA" : "LIVE DATA";
    }

    updateDataAgeNote(bus, status);
    renderStops(bus, eta);
    updateSelectedFavorite();
}

function updateSelectedFavorite() {
    if (!favoriteButton) return;

    const bus = selectedBus();
    const enabled = Boolean(bus);
    const isFavorite = enabled && state.favorites.has(state.selectedKey);
    const label = enabled
        ? getBusLabel(bus, state.selectedKey)
        : "bus";

    favoriteButton.disabled = !enabled;
    favoriteButton.textContent = isFavorite ? "★" : "☆";
    favoriteButton.classList.toggle("is-active", isFavorite);
    favoriteButton.setAttribute("aria-pressed", String(isFavorite));
    favoriteButton.setAttribute(
        "aria-label",
        enabled
            ? (isFavorite ? "Remove " : "Save ") + label + " favorites"
            : "Select a bus first"
    );
}

function renderStops(bus, eta) {
    if (!stopList) return;

    const stops = stopsFor(bus);
    const nearestIndex = eta?.nearest?.index ?? -1;
    const status = getBusState(bus);

    stopList.replaceChildren();

    if (stops.length === 0) {
        const item = document.createElement("li");

        item.className = "empty-state";
        item.textContent = "No stops have been published for this route.";
        stopList.append(item);
        return;
    }

    stops.forEach((stop, index) => {
        const item = document.createElement("li");
        item.className = "stop-item";

        if (index === nearestIndex) item.classList.add("is-next");
        if (index === 0) item.classList.add("is-first");
        if (index === stops.length - 1) item.classList.add("is-last");

        const dot = document.createElement("span");
        dot.className = "stop-dot";
        dot.textContent = String(index + 1);
        dot.setAttribute("aria-hidden", "true");

        const copy = document.createElement("div");
        copy.className = "stop-copy";

        const name = document.createElement("strong");
        name.textContent = stop.name || "Stop " + (index + 1);

        const meta = document.createElement("span");
        meta.className = "stop-meta";
        meta.textContent = index === nearestIndex && eta?.minutes
            ? "Nearest · " + formatDistance(eta.nearest.distanceMeters) +
              " · " + formatEta(eta.minutes)
            : index === 0
                ? "Starting point"
                : index === stops.length - 1
                    ? "Destination"
                    : "Stop " + (index + 1);

        copy.append(name, meta);
        item.append(dot, copy);
        stopList.append(item);
    });

    if (status.code === "merged") {
        const item = document.createElement("li");

        item.className = "empty-state";
        item.textContent =
            "Stop list is shown for reference. Follow the replacement " +
            "bus for live progress.";
        stopList.append(item);
    }
}

function renderMergeBanner() {
    if (!mergeBanner) return;

    const context = state.mergeContext;

    if (!context) {
        mergeBanner.hidden = true;
        mergeBanner.replaceChildren();
        return;
    }

    mergeBanner.hidden = false;
    mergeBanner.replaceChildren();

    const icon = document.createElement("span");
    icon.className = "alert-icon";
    icon.textContent = "🔀";
    icon.setAttribute("aria-hidden", "true");

    const copy = document.createElement("div");
    copy.className = "alert-copy";

    const title = document.createElement("strong");
    const text = document.createElement("span");

    if (context.circular) {
        title.textContent = "Merge information needs verification";
        text.textContent =
            "A merge was reported for " + context.fromNumber +
            ", but the replacement link is circular. Follow your college " +
            "notice until it is corrected.";
    } else if (context.missing || !context.toNumber) {
        title.textContent =
            context.fromNumber + " has been merged";
        text.textContent =
            "The replacement bus has not started reporting yet. Keep this " +
            "page open; it will switch automatically when live data arrives.";
    } else {
        title.textContent =
            context.fromNumber + " → " + context.toNumber;
        text.textContent =
            "This bus merged. You are now following the live location of " +
            context.toNumber + ".";
    }

    copy.append(title, text);

    if (!context.missing && !context.circular &&
        context.toKey !== state.selectedKey && state.buses[context.toKey]) {
        const button = document.createElement("button");

        button.type = "button";
        button.className = "btn btn-secondary btn-small";
        button.textContent = "View replacement";
        button.dataset.mergeTo = context.toKey;

        mergeBanner.append(icon, copy, button);
        return;
    }

    mergeBanner.append(icon, copy);
}

function renderSelected() {
    const bus = selectedBus();

    if (!bus) {
        setText(selectedTitle, "Choose a bus");
        setText(
            selectedRoute,
            "All buses with a live position are previewed on the map. " +
            "Select one to follow it."
        );
        setStatusPill({ label: "—", tone: "offline" });
        setText(updatedValue, "—");
        setText(speedValue, "—");
        setText(accuracyValue, "—");
        setText(etaValue, "—");
        setText(routeMeta, "—");
        setText(sourcePill, "—");

        if (sourcePill) sourcePill.className = "source-pill";
        if (dataAgeNote) dataAgeNote.hidden = true;

        renderStops({ stops: [] }, null);
        renderMergeBanner();
        updateSelectedFavorite();

        trackerMap.clear();

        if (renderOverview() > 0) {
            showMap();
        } else {
            showMapEmpty("No buses are sharing a location right now.");
        }

        return;
    }

    const status = getBusState(bus);

    updateSelectedMeta(bus, status);
    renderMergeBanner();

    const lat = Number(bus.lat);
    const lng = Number(bus.lng);
    const hasPosition = Number.isFinite(lat) && Number.isFinite(lng);

    const hiddenCodes = ["inactive", "offline", "merged"];

    if (!hasPosition || hiddenCodes.includes(status.code)) {
        let message = "No live GPS position is available for this bus.";

        if (status.code === "merged") {
            message = "This bus has merged. Select the replacement bus.";
        } else if (status.code === "offline") {
            message = "Live location is hidden because GPS data is too old.";
        } else if (status.code === "inactive") {
            message = "This bus is not on a trip right now.";
        }

        trackerMap.clear();

        if (renderOverview() > 0) {
            showMap();
        } else {
            showMapEmpty(message);
        }

        return;
    }

    showMap();

    trackerMap.update({
        key: state.selectedKey,
        bus,
        stops: stopsFor(bus),
        follow: followInput ? followInput.checked : true
    });

    /*
     * Keep the other buses visible around the tracked one so students can
     * switch by tapping another marker.
     */
    renderOverview(state.selectedKey);
}

/* ---------- Announcements ---------- */

function renderAnnouncements() {
    if (!announcementList) return;

    const announcements = collectMergeAnnouncements(state.buses);

    const signature = announcements
        .map((item) => [
            item.fromKey,
            item.toKey,
            item.at,
            item.missing ? "missing" : "",
            item.circular ? "circular" : ""
        ].join("|"))
        .join("~");

    if (signature === state.announcementSignature) return;

    state.announcementSignature = signature;
    announcementList.replaceChildren();

    if (announcements.length === 0) {
        const empty = document.createElement("p");

        empty.className = "empty-state";
        empty.textContent = "No announcements right now.";
        announcementList.append(empty);
        return;
    }

    announcements.forEach((item) => {
        const card = document.createElement("article");
        card.className = "announcement";

        const icon = document.createElement("span");
        icon.className = "announcement-icon";
        icon.textContent = "🔀";
        icon.setAttribute("aria-hidden", "true");

        const copy = document.createElement("div");
        copy.className = "announcement-copy";

        const title = document.createElement("strong");

        if (item.circular || item.fromKey === item.toKey) {
            title.textContent =
                "Merge update for Bus " + item.fromNumber;
        } else {
            title.textContent =
                "Bus " + item.fromNumber + " → Bus " + item.toNumber;
        }

        const text = document.createElement("p");

        if (item.circular) {
            text.textContent =
                "The merge link is circular and is being verified.";
        } else if (item.missing) {
            text.textContent =
                "Replacement bus has not started reporting yet.";
        } else {
            text.textContent =
                "Students on Bus " + item.fromNumber +
                " are now following Bus " + item.toNumber + ".";
        }

        const time = document.createElement("span");
        time.className = "announcement-time";
        time.textContent = item.at ? timeAgo(item.at) : "Recently";

        copy.append(title, text, time);
        card.append(icon, copy);

        if (!item.circular && !item.missing &&
            item.fromKey !== item.toKey) {
            const button = document.createElement("button");

            button.type = "button";
            button.className = "btn btn-secondary btn-small";
            button.textContent = "View";
            button.dataset.mergeTo = item.toKey;
            card.append(button);
        }

        announcementList.append(card);
    });
}

/* ---------- Alerts ---------- */

function renderAlerts() {
    if (!alertStack) return;

    const alerts = [];
    const bus = selectedBus();
    const status = bus ? getBusState(bus) : null;

    if (!state.online) {
        alerts.push({
            tone: "error",
            title: "You are offline.",
            text: "Live updates will resume when your internet connection returns."
        });
    }

    if (state.firebaseError) {
        alerts.push({
            tone: "error",
            title: "Live bus data could not be loaded.",
            text: state.firebaseError
        });
    }

    if (isDemoMode) {
        alerts.push({
            tone: "info",
            title: "Local demo mode.",
            text: "Buses are simulated because Firebase is not configured yet. " +
                  "Start a trip from the driver dashboard to broadcast a local position."
        });
    }

    if (bus && status) {
        if (status.code === "signal-lost") {
            alerts.push({
                tone: "warn",
                title: "GPS signal lost.",
                text: getBusLabel(bus, state.selectedKey) +
                      " has not sent a location update for " +
                      timeAgo(bus.updatedAt) + "."
            });
        } else if (status.code === "offline") {
            alerts.push({
                tone: "error",
                title: "Bus offline.",
                text: getBusLabel(bus, state.selectedKey) +
                      " has stopped sending location data. Its live " +
                      "position is hidden."
            });
        }
    }

    const signature = JSON.stringify(alerts);

    if (signature === state.alertSignature) return;

    state.alertSignature = signature;
    alertStack.replaceChildren();

    alerts.forEach((alert) => {
        const box = document.createElement("div");
        box.className = "alert alert-" + alert.tone;

        const icon = document.createElement("span");
        icon.className = "alert-icon";
        icon.textContent = alert.tone === "error"
            ? "⚠"
            : alert.tone === "info"
                ? "ℹ"
                : "⚠";
        icon.setAttribute("aria-hidden", "true");

        const copy = document.createElement("div");
        copy.className = "alert-copy";

        const title = document.createElement("strong");
        title.textContent = alert.title;

        const text = document.createElement("span");
        text.textContent = alert.text;

        copy.append(title, text);
        box.append(icon, copy);
        alertStack.append(box);
    });
}

/* ---------- Time-sensitive refresh ---------- */

function updateConnectionPill() {
    state.online = navigator.onLine !== false;

    if (!connectionPill) return;

    connectionPill.className = "pill " + (state.online ? "live" : "offline");
    connectionPill.textContent = state.online ? "ONLINE" : "OFFLINE";
}

function refreshLiveLabels() {
    updateConnectionPill();

    const bus = selectedBus();

    if (!bus) {
        renderAlerts();
        return;
    }

    const status = getBusState(bus);
    const signature = state.selectedKey + ":" + status.code;

    if (signature !== state.lastStatusSignature) {
        state.lastStatusSignature = signature;
        renderSelected();
        renderAlerts();
        renderBusList();
        return;
    }

    updateSelectedMeta(bus, status);
    renderAlerts();
}

/* ---------- Data sources ---------- */

function ensureSimulation() {
    if (!isDemoMode || simulationTimer) return;

    Object.keys(DEMO_BUSES).forEach((key) => {
        if (!simulators.has(key)) {
            simulators.set(key, createDemoSimulator(key));
        }
    });

    simulationTimer = window.setInterval(tickSimulation, 1000);
    tickSimulation();
}

function tickSimulation() {
    const merged = {};

    const keys = new Set([
        ...Object.keys(DEMO_BUSES),
        ...Object.keys(state.liveBuses)
    ]);

    keys.forEach((key) => {
        const driverBus = state.liveBuses[key];

        /*
         * A bus published by a driver tab in this browser takes priority
         * over the simulator. This includes an ended trip, which must stay
         * inactive instead of quietly turning back into a simulated bus.
         */
        if (driverBus && driverBus.updatedAt) {
            const demo = DEMO_BUSES[key] ||
                DEMO_BUSES[String(driverBus.busNumber || "")];

            merged[key] = {
                stops: demo?.stops || [],
                ...driverBus,
                source: "driver"
            };

            return;
        }

        if (!simulators.has(key)) {
            simulators.set(key, createDemoSimulator(key));
        }

        merged[key] = {
            ...simulators.get(key).advance(1),
            source: "simulation"
        };
    });

    renderBuses(merged);
}

function subscribeToBuses() {
    subscribeBuses(
        (buses) => {
            state.firebaseError = "";

            if (isDemoMode) {
                state.liveBuses = buses || {};
                return;
            }

            renderBuses(withSource(buses, "firebase"));
        },
        (error) => {
            console.error("[tracker] Firebase read failed", error);

            if (isDemoMode) return;

            state.firebaseError =
                "Check your connection and try again. If this continues, " +
                "the live database may be unavailable.";
            renderBuses({});
            renderAlerts();
        }
    );
}

function renderBuses(buses) {
    state.buses = buses || {};

    if (state.pendingDeepLink) {
        const key = findBusKey(state.pendingDeepLink);

        if (key) {
            state.pendingDeepLink = "";
            state.selectedKey = key;
        }
    }

    if (state.selectedKey && !state.buses[state.selectedKey]) {
        state.selectedKey = "";
        state.mergeContext = null;
        state.lastStatusSignature = "";
    }

    if (state.selectedKey) {
        const nextKey = resolveSelection(state.selectedKey);

        if (nextKey !== state.selectedKey) {
            state.selectedKey = nextKey;
            state.listSignature = "";
            state.lastStatusSignature = "";
            updateUrl();
        }
    }

    renderBusList();
    renderAnnouncements();
    renderSelected();
    renderAlerts();
}

/* ---------- Events ---------- */

busList?.addEventListener("click", (event) => {
    const favorite = event.target.closest("[data-favorite-key]");

    if (favorite) {
        const key = favorite.dataset.favoriteKey;

        state.favorites = new Set(favorites.toggle(key));
        state.listSignature = "";
        renderBusList();
        updateSelectedFavorite();
        return;
    }

    const select = event.target.closest("[data-bus-key]");

    if (select) {
        selectBus(select.dataset.busKey);
    }
});

busSearch?.addEventListener("input", () => {
    state.query = busSearch.value.trim().toLowerCase();

    if (clearSearch) clearSearch.hidden = !busSearch.value;

    renderBusList();
});

busSearch?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;

    event.preventDefault();

    const first = visibleEntries()[0];

    if (first) selectBus(first[0]);
});

clearSearch?.addEventListener("click", () => {
    if (!busSearch) return;

    busSearch.value = "";
    state.query = "";
    clearSearch.hidden = true;
    busSearch.focus();
    renderBusList();
});

favoritesOnly?.addEventListener("change", () => {
    state.favoritesOnly = favoritesOnly.checked;
    state.listSignature = "";
    renderBusList();
});

favoriteButton?.addEventListener("click", () => {
    if (!state.selectedKey) return;

    state.favorites = new Set(favorites.toggle(state.selectedKey));
    state.listSignature = "";
    renderBusList();
    updateSelectedFavorite();
});

followInput?.addEventListener("change", () => {
    trackerMap.setFollow(followInput.checked);
});

mergeBanner?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-merge-to]");

    if (button) {
        selectBus(button.dataset.mergeTo);
    }
});

announcementList?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-merge-to]");

    if (button) {
        selectBus(button.dataset.mergeTo);
    }
});

window.addEventListener("online", () => {
    updateConnectionPill();
    state.alertSignature = "";
    renderAlerts();
});

window.addEventListener("offline", () => {
    updateConnectionPill();
    state.alertSignature = "";
    renderAlerts();
});

document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
        refreshLiveLabels();
    }
});

/* ---------- Start ---------- */

updateConnectionPill();
subscribeToBuses();
ensureSimulation();
renderBusList();
renderAnnouncements();
renderSelected();
renderAlerts();
setInterval(refreshLiveLabels, 1000);

if (followInput) {
    trackerMap.setFollow(followInput.checked);
}

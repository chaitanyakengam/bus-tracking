/*
 * Thin wrapper around Leaflet so the tracking page does not have to know
 * about marker animation, trails, accuracy circles or stop layers.
 *
 * Two rendering modes share one map:
 *   - Overview: small markers for every bus that currently has a position.
 *     Tapping one selects that bus.
 *   - Tracking: the selected bus gets a large animated marker, trail,
 *     accuracy circle, stop markers and (optionally) the map follows it.
 *
 * Leaflet is loaded from a <script> tag before this module, so `L` is a
 * global. If it failed to load, the wrapper returns available:false and the
 * page keeps working with text-only live data.
 */

const DEFAULT_CENTER = [13.0, 80.18];
const DEFAULT_ZOOM = 11;
const FOLLOW_ZOOM = 15;
const OVERVIEW_ZOOM = 13;
const OVERVIEW_MAX_FIT_ZOOM = 14;

function toLatLng(bus) {
    const lat = Number(bus?.lat);
    const lng = Number(bus?.lng);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;

    return [lat, lng];
}

function stopSignature(key, stops) {
    return key + "|" + (Array.isArray(stops) ? stops : [])
        .map((stop) => [
            stop?.name || "",
            stop?.lat ?? "",
            stop?.lng ?? ""
        ].join(":"))
        .join("|");
}

function unavailableApi() {
    return {
        available: false,
        update() {},
        clear() {},
        renderOverview() {},
        clearOverview() {},
        invalidate() {},
        setFollow() {},
        destroy() {}
    };
}

export function createTrackerMap(element, options = {}) {
    if (!element) return unavailableApi();

    if (typeof L === "undefined") {
        element.classList.add("map-unavailable");
        element.textContent =
            "The map library could not load. Live bus details still update below.";

        return unavailableApi();
    }

    const map = L.map(element, {
        zoomControl: true,
        attributionControl: true
    }).setView(DEFAULT_CENTER, DEFAULT_ZOOM);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(map);

    const busIcon = L.divIcon({
        className: "bus-marker",
        html: '<div class="bus-marker-body" aria-hidden="true">🚌</div>',
        iconSize: [42, 42],
        iconAnchor: [21, 21]
    });

    const previewLayer = L.layerGroup().addTo(map);
    const previewMarkers = new Map();
    const previewIcons = new Map();

    let previewSignature = "";
    let previewOnSelect =
        typeof options.onSelectBus === "function" ? options.onSelectBus : null;

    const state = {
        marker: null,
        trail: L.polyline([], {
            color: "#2563eb",
            weight: 4,
            opacity: 0.5
        }).addTo(map),
        accuracyCircle: null,
        stopLayer: L.layerGroup().addTo(map),
        currentKey: "",
        follow: true,
        animationFrame: null,
        animationFrom: null,
        animationTo: null,
        animationStart: 0,
        renderedStopSignature: ""
    };

    map.on("dragstart", () => {
        state.follow = false;

        if (typeof options.onManualPan === "function") {
            options.onManualPan();
        }
    });

    function clearBus() {
        if (state.animationFrame) {
            cancelAnimationFrame(state.animationFrame);
            state.animationFrame = null;
        }

        if (state.marker) {
            state.marker.remove();
            state.marker = null;
        }

        state.trail.setLatLngs([]);

        if (state.accuracyCircle) {
            state.accuracyCircle.remove();
            state.accuracyCircle = null;
        }

        state.stopLayer.clearLayers();
        state.currentKey = "";
        state.renderedStopSignature = "";
    }

    /*
     * Overview markers. One small icon per bus so students can see every
     * bus at a glance and tap the map instead of only using the list.
     */
    function previewIcon(tone) {
        const name = tone || "live";

        if (!previewIcons.has(name)) {
            previewIcons.set(name, L.divIcon({
                className: "bus-preview-marker bus-preview-" + name,
                html: '<span aria-hidden="true">🚌</span>',
                iconSize: [30, 30],
                iconAnchor: [15, 15]
            }));
        }

        return previewIcons.get(name);
    }

    function selectPreview(key) {
        if (typeof previewOnSelect === "function") previewOnSelect(key);
    }

    function createPreviewMarker(key, latLng, label, tone) {
        const marker = L.marker(latLng, {
            icon: previewIcon(tone),
            // Below the tracked marker, above stops/trail.
            zIndexOffset: 200,
            title: label,
            alt: label
        });

        marker.on("click", () => selectPreview(key));
        marker.bindTooltip(label, {
            permanent: true,
            direction: "top",
            offset: [0, -14],
            className: "bus-preview-tooltip"
        });
        marker.addTo(previewLayer);

        return { marker, label, tone };
    }

    function fitOverview() {
        const points = [];

        previewMarkers.forEach(({ marker }) => {
            points.push(marker.getLatLng());
        });

        if (points.length === 0) return;

        if (points.length === 1) {
            map.setView(points[0], OVERVIEW_ZOOM);
            return;
        }

        map.fitBounds(L.latLngBounds(points).pad(0.2), {
            maxZoom: OVERVIEW_MAX_FIT_ZOOM
        });
    }

    function renderOverview(entries = [], config = {}) {
        if (typeof config.onSelect === "function") {
            previewOnSelect = config.onSelect;
        }

        const selectedKey = String(config.selectedKey || "");
        const seen = new Set();
        const list = Array.isArray(entries) ? entries : [];

        list.forEach((entry) => {
            const key = String(entry?.key || "");

            if (!key || key === selectedKey) return;

            const latLng = toLatLng(entry.bus);

            if (!latLng) return;

            seen.add(key);

            const label = String(entry.label || key);
            const tone = String(entry.tone || "live");
            const record = previewMarkers.get(key);

            if (!record) {
                previewMarkers.set(
                    key,
                    createPreviewMarker(key, latLng, label, tone)
                );
                return;
            }

            record.marker.setLatLng(latLng);

            if (record.tone !== tone) {
                record.tone = tone;
                record.marker.setIcon(previewIcon(tone));
            }

            if (record.label !== label) {
                record.label = label;
                record.marker.setTooltipContent(label);
            }
        });

        Array.from(previewMarkers.keys()).forEach((key) => {
            if (seen.has(key)) return;

            previewMarkers.get(key).marker.remove();
            previewMarkers.delete(key);
        });

        const signature = Array.from(seen).sort().join("|");
        const keySetChanged = signature !== previewSignature;

        previewSignature = signature;

        /*
         * Only refit when the set of buses changed and nothing is being
         * tracked. Re-fitting on every GPS tick would fight the student
         * while they pan around.
         */
        if (config.fit !== false && keySetChanged && !state.currentKey) {
            fitOverview();
        }
    }

    function clearOverview() {
        previewMarkers.forEach(({ marker }) => marker.remove());
        previewMarkers.clear();
        previewSignature = "";
    }

    function renderStops(key, stops) {
        const nextSignature = stopSignature(key, stops);

        if (nextSignature === state.renderedStopSignature) return;

        state.renderedStopSignature = nextSignature;
        state.stopLayer.clearLayers();

        if (!Array.isArray(stops)) return;

        stops.forEach((stop, index) => {
            const lat = Number(stop?.lat);
            const lng = Number(stop?.lng);

            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

            const marker = L.circleMarker([lat, lng], {
                radius: 5,
                color: "#1d4ed8",
                weight: 2,
                fillColor: "#ffffff",
                fillOpacity: 1
            });

            marker.bindTooltip(
                (index + 1) + ". " + (stop.name || "Stop"),
                { direction: "top", offset: [0, -4] }
            );

            marker.addTo(state.stopLayer);
        });
    }

    function animateMarkerTo(target) {
        const from = state.marker.getLatLng();

        if (from.distanceTo(target) < 0.5) return;

        state.animationFrom = from;
        state.animationTo = target;
        state.animationStart = performance.now();

        if (state.animationFrame) {
            cancelAnimationFrame(state.animationFrame);
        }

        const step = (now) => {
            const elapsed = Math.min(
                1,
                (now - state.animationStart) / 900
            );

            const eased =
                elapsed < 0.5
                    ? 2 * elapsed * elapsed
                    : 1 - ((-2 * elapsed + 2) ** 2) / 2;

            const fromPoint = state.animationFrom;
            const toPoint = state.animationTo;

            if (!fromPoint || !toPoint) return;

            state.marker.setLatLng([
                fromPoint.lat + (toPoint.lat - fromPoint.lat) * eased,
                fromPoint.lng + (toPoint.lng - fromPoint.lng) * eased
            ]);

            if (elapsed < 1) {
                state.animationFrame = requestAnimationFrame(step);
            }
        };

        state.animationFrame = requestAnimationFrame(step);
    }

    function update({ key = "", bus = null, stops = [], follow } = {}) {
        if (typeof follow === "boolean") {
            state.follow = follow;
        }

        const target = toLatLng(bus);

        if (!target) {
            clearBus();
            return;
        }

        const latLng = L.latLng(target[0], target[1]);
        const isNewBus = key !== state.currentKey;

        if (!state.marker || isNewBus) {
            clearBus();
            state.currentKey = key;

            state.marker = L.marker(latLng, {
                icon: busIcon,
                zIndexOffset: 1000,
                title: bus?.busNumber
                    ? "Bus " + bus.busNumber
                    : "Selected bus"
            }).addTo(map);

            state.trail.setLatLngs([latLng]);

            if (state.follow) {
                map.setView(latLng, FOLLOW_ZOOM);
            }
        } else {
            animateMarkerTo(latLng);

            const trailPoints = state.trail.getLatLngs();
            const lastPoint = trailPoints[trailPoints.length - 1];

            if (!lastPoint || lastPoint.distanceTo(latLng) >= 4) {
                state.trail.addLatLng(latLng);

                if (state.trail.getLatLngs().length > 250) {
                    state.trail.setLatLngs(
                        state.trail.getLatLngs().slice(-250)
                    );
                }
            }

            if (state.follow) {
                map.panTo(latLng, {
                    animate: true,
                    duration: 0.8
                });
            }
        }

        renderStops(key, stops);

        const accuracy = Number(bus?.accuracy);

        if (Number.isFinite(accuracy) && accuracy > 0) {
            if (!state.accuracyCircle) {
                state.accuracyCircle = L.circle(latLng, {
                    radius: accuracy,
                    color: "#2563eb",
                    weight: 1,
                    opacity: 0.4,
                    fillColor: "#2563eb",
                    fillOpacity: 0.08
                }).addTo(map);
            } else {
                state.accuracyCircle
                    .setLatLng(latLng)
                    .setRadius(accuracy);
            }
        } else if (state.accuracyCircle) {
            state.accuracyCircle.remove();
            state.accuracyCircle = null;
        }
    }

    function invalidate() {
        window.setTimeout(() => map.invalidateSize(), 250);
    }

    function destroy() {
        clearBus();
        clearOverview();
        map.remove();
    }

    return {
        available: true,
        update,
        clear: clearBus,
        renderOverview,
        clearOverview,
        invalidate,
        setFollow(value) {
            state.follow = Boolean(value);
        },
        destroy
    };
}

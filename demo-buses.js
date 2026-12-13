const EARTH_RADIUS_M = 6371000;

/*
 * Demo routes around Chennai. Used only when Firebase is not configured
 * so the app can show genuinely moving buses in real time.
 */
export const DEMO_BUSES = {
    "100": {
        busNumber: "100",
        routeName: "Route A - Tambaram to Guindy",
        speedKph: 34,
        startFraction: 0.02,
        path: [
            [12.9249, 80.1000],
            [12.9400, 80.1250],
            [12.9516, 80.1415],
            [12.9675, 80.1490],
            [12.9820, 80.1630],
            [12.9957, 80.1800],
            [13.0019, 80.2000],
            [13.0067, 80.2206]
        ],
        stops: [
            { name: "Tambaram", lat: 12.9249, lng: 80.1000 },
            { name: "Chromepet", lat: 12.9516, lng: 80.1415 },
            { name: "Pallavaram", lat: 12.9675, lng: 80.1490 },
            { name: "Guindy", lat: 13.0067, lng: 80.2206 }
        ]
    },
    "105": {
        busNumber: "105",
        routeName: "Route B - Chromepet to Adyar",
        speedKph: 29,
        startFraction: 0.38,
        path: [
            [12.9516, 80.1415],
            [12.9600, 80.1700],
            [12.9700, 80.1950],
            [12.9800, 80.2200],
            [12.9900, 80.2400],
            [13.0012, 80.2565]
        ],
        stops: [
            { name: "Chromepet", lat: 12.9516, lng: 80.1415 },
            { name: "Velachery", lat: 12.9800, lng: 80.2200 },
            { name: "Adyar", lat: 13.0012, lng: 80.2565 }
        ]
    },
    "110": {
        busNumber: "110",
        routeName: "Route C - Velachery to T. Nagar",
        speedKph: 24,
        startFraction: 0.66,
        path: [
            [12.9791, 80.2210],
            [12.9900, 80.2300],
            [13.0100, 80.2350],
            [13.0300, 80.2380],
            [13.0418, 80.2341]
        ],
        stops: [
            { name: "Velachery", lat: 12.9791, lng: 80.2210 },
            { name: "Saidapet", lat: 13.0100, lng: 80.2350 },
            { name: "T. Nagar", lat: 13.0418, lng: 80.2341 }
        ]
    }
};

function toRadians(degrees) {
    return (degrees * Math.PI) / 180;
}

function distanceMeters(a, b) {
    const lat1 = toRadians(a[0]);
    const lat2 = toRadians(b[0]);
    const dLat = toRadians(b[0] - a[0]);
    const dLng = toRadians(b[1] - a[1]);

    const h =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;

    return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

function bearingDegrees(a, b) {
    const lat1 = toRadians(a[0]);
    const lat2 = toRadians(b[0]);
    const dLng = toRadians(b[1] - a[1]);

    const y = Math.sin(dLng) * Math.cos(lat2);
    const x =
        Math.cos(lat1) * Math.sin(lat2) -
        Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);

    return (Math.atan2(y, x) * 180) / Math.PI;
}

function interpolate(a, b, t) {
    return [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t
    ];
}

function buildRoute(path) {
    const segments = [];
    let total = 0;

    for (let index = 1; index < path.length; index += 1) {
        const length = distanceMeters(path[index - 1], path[index]);

        if (length <= 0) continue;

        segments.push({
            from: path[index - 1],
            to: path[index],
            start: total,
            length
        });

        total += length;
    }

    return { segments, total };
}

function positionAtDistance(route, distance) {
    const clamped = Math.max(0, Math.min(distance, route.total));

    const segment =
        route.segments.find(
            (item) => clamped <= item.start + item.length
        ) || route.segments[route.segments.length - 1];

    const t = segment.length
        ? (clamped - segment.start) / segment.length
        : 0;

    const [lat, lng] = interpolate(segment.from, segment.to, t);

    return {
        lat,
        lng,
        heading: bearingDegrees(segment.from, segment.to)
    };
}

/*
 * A simulated bus that drives back and forth along its route.
 * Call advance(seconds) to move it and get the latest position.
 */
export function createDemoSimulator(busKey) {
    const meta = DEMO_BUSES[busKey] || DEMO_BUSES["100"];

    const route = buildRoute(meta.path);
    const loopLength = route.total * 2;

    let progress = (meta.startFraction || 0) * loopLength;
    let speedKph = meta.speedKph;

    function sample() {
        const wrapped = ((progress % loopLength) + loopLength) % loopLength;
        const reversed = wrapped > route.total;
        const along = reversed ? loopLength - wrapped : wrapped;
        const position = positionAtDistance(route, along);

        return {
            busNumber: meta.busNumber,
            routeName: meta.routeName,
            stops: meta.stops || [],
            status: "active",
            isTracking: true,
            isDemo: true,
            lat: position.lat,
            lng: position.lng,
            heading: reversed
                ? (position.heading + 180) % 360
                : position.heading,
            speedKph,
            accuracy: 6 + Math.random() * 8,
            updatedAt: Date.now()
        };
    }

    const state = { data: sample() };

    state.advance = (seconds = 1) => {
        speedKph = Math.max(
            18,
            Math.min(46, speedKph + (Math.random() - 0.5) * 2)
        );

        progress =
            (progress + ((speedKph * 1000) / 3600) * seconds) % loopLength;

        state.data = sample();

        return state.data;
    };

    return state;
}

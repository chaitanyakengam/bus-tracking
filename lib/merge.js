/*
 * Merge helpers shared by the public tracker (and, later, driver tooling).
 *
 * A merge is only "real" when the bus record has mergedInto. Following that
 * pointer must never loop forever, even if bad data is written. The helpers
 * below stop after a small number of hops and report the chain.
 */

export const MAX_MERGE_HOPS = 5;

export function resolveMergeTarget(buses = {}, startKey, maxHops = MAX_MERGE_HOPS) {
    const key = String(startKey || "");
    const chain = key ? [key] : [];
    const seen = new Set(key ? [key] : []);
    let currentKey = key;
    let circular = false;

    for (let hop = 0; hop < maxHops; hop += 1) {
        const bus = buses[currentKey];
        const nextKey = bus?.mergedInto
            ? String(bus.mergedInto)
            : "";

        if (!nextKey) break;

        if (seen.has(nextKey)) {
            circular = true;
            break;
        }

        seen.add(nextKey);
        chain.push(nextKey);
        currentKey = nextKey;
    }

    return {
        key: currentKey,
        bus: buses[currentKey] || null,
        chain,
        missing: Boolean(currentKey) && !buses[currentKey],
        circular
    };
}

/*
 * Build the public announcement list from merge fields already present in
 * publicBuses. Later, Cloud Functions can write an announcements node; this
 * derivation is useful now and acts as a fallback.
 */
export function collectMergeAnnouncements(buses = {}) {
    return Object.entries(buses)
        .filter(([, bus]) => Boolean(bus?.mergedInto))
        .map(([fromKey, bus]) => {
            const target = resolveMergeTarget(buses, fromKey);

            return {
                fromKey,
                fromNumber: String(bus.busNumber || fromKey),
                toKey: target.key,
                toNumber: String(target.bus?.busNumber || target.key),
                at: Number(bus.mergedAt || bus.updatedAt || 0),
                note: String(bus.mergeNote || "").trim(),
                missing: target.missing,
                circular: target.circular
            };
        })
        .sort((a, b) => b.at - a.at);
}

import { locateLiveNode } from "./live_graph.js";
import {
    AWIW_WIRELESS_RULES,
    resolveGraphInputOrigin,
} from "./wireless_autolink.js";
import {
    currentWirelessSelections,
    wirelessProviderChoices,
} from "./wireless_selection.js";


// Shared consumers can receive native seeds beyond Seed Memory's own range.
// Keep number-based workflow properties exact; uint64 requires another codec.
const MAX_SEED = Number.MAX_SAFE_INTEGER;
const LAST_SEED_VERSION = 1;
export const V3_LAST_SEED_PROPERTY = "awiw_v3_last_seed";
export const V3_SEED_SOURCE_CHANGE_EVENT = "anythingwhatiwant:v3-seed-source-change";


function text(value) {
    return String(value ?? "");
}


export function notifyV3SeedSourceChange(node) {
    if (typeof globalThis.dispatchEvent !== "function") return false;
    const detail = { node };
    const event = typeof globalThis.CustomEvent === "function"
        ? new globalThis.CustomEvent(V3_SEED_SOURCE_CHANGE_EVENT, { detail })
        : { type: V3_SEED_SOURCE_CHANGE_EVENT, detail };
    try {
        globalThis.dispatchEvent(event);
        return true;
    } catch {
        return false;
    }
}


function inputHasLink(node, inputName) {
    const input = (node?.inputs ?? []).find((candidate) => candidate?.name === inputName);
    return input?.link !== null && input?.link !== undefined;
}


function sameSelection(selection, record) {
    if (!selection || !record?.node) return false;
    const locator = text(selection.source_locator);
    if (locator) return locator === text(record.locator);
    return text(selection.source_id) === text(record.node.id);
}


function providerSeed(record) {
    const widgets = record?.node?.widgets ?? [];
    for (const name of ["seed", "seed_value"]) {
        const candidate = widgets.find((widget) => text(widget?.name) === name)?.value;
        const value = parseV3Seed(candidate);
        if (value !== null) return value;
    }
    return null;
}


function providerRunsRandomly(record) {
    const value = (record?.node?.widgets ?? [])
        .find((widget) => text(widget?.name) === "mode")?.value;
    return text(value).trim().toUpperCase() === "RANDOM EACH RUN";
}


function selectedSource(node, records, inputName, app) {
    const selection = currentWirelessSelections(node, app)?.[inputName];
    if (!selection) return { selection: null, record: null };
    return {
        selection,
        record: records.find((candidate) => sameSelection(selection, candidate)) ?? null,
    };
}


/** Resolve the effective seed source using the same rules as queue-time wireless linking. */
export function resolveV3SeedSource(node, nodeId, app, { inputName = "seed" } = {}) {
    if (inputHasLink(node, inputName)) {
        const origin = resolveGraphInputOrigin(node, inputName);
        if (!origin?.node) {
            return Object.freeze({
                kind: "missing-wire",
                record: null,
                records: Object.freeze([]),
                count: 0,
                external: true,
                blocked: true,
                random: false,
                value: null,
            });
        }
        const live = locateLiveNode(origin.node, app);
        const record = Object.freeze({
            node: origin.node,
            locator: live?.locator ?? origin.node.id,
            output: origin.output,
        });
        return Object.freeze({
            kind: "linked",
            record,
            records: Object.freeze([]),
            count: 1,
            external: true,
            blocked: false,
            random: providerRunsRandomly(record),
            value: providerSeed(record),
        });
    }

    const rules = AWIW_WIRELESS_RULES[nodeId]?.[inputName] ?? [];
    const records = wirelessProviderChoices(node, rules, app);
    const selected = selectedSource(node, records, inputName, app);
    if (selected.selection && !selected.record) {
        return Object.freeze({
            kind: "missing-selection",
            record: null,
            records: Object.freeze(records),
            count: 0,
            external: true,
            blocked: true,
            random: false,
            value: null,
            selection: selected.selection,
        });
    }
    if (selected.record) {
        return Object.freeze({
            kind: "selected",
            record: selected.record,
            records: Object.freeze(records),
            count: 1,
            external: true,
            blocked: false,
            random: providerRunsRandomly(selected.record),
            value: providerSeed(selected.record),
        });
    }
    if (!records.length) {
        return Object.freeze({
            kind: "local",
            record: null,
            records: Object.freeze([]),
            count: 0,
            external: false,
            blocked: false,
            random: false,
            value: null,
        });
    }
    const tier = Math.min(...records.map((record) => Number(record?.tier ?? 0)));
    const candidates = records.filter((record) => Number(record?.tier ?? 0) === tier);
    if (candidates.length === 1) {
        return Object.freeze({
            kind: "auto",
            record: candidates[0],
            records: Object.freeze(records),
            count: 1,
            external: true,
            blocked: false,
            random: providerRunsRandomly(candidates[0]),
            value: providerSeed(candidates[0]),
        });
    }
    return Object.freeze({
        kind: "ambiguous",
        record: null,
        records: Object.freeze(records),
        candidates: Object.freeze(candidates),
        count: candidates.length,
        external: true,
        blocked: true,
        random: false,
        value: null,
    });
}


/** Parse an exact number-based seed without rounding or coercing an empty value. */
export function parseV3Seed(value) {
    if (typeof value !== "number" && typeof value !== "string") return null;
    if (typeof value === "string" && !/^\d+$/.test(value.trim())) return null;
    const candidate = Number(value);
    return Number.isSafeInteger(candidate) && candidate >= 0 && candidate <= MAX_SEED
        ? candidate : null;
}


function normalizedLastSeedSnapshot(value) {
    if (!value || typeof value !== "object" || value.version !== LAST_SEED_VERSION) return null;
    const seed = parseV3Seed(value.value);
    if (seed === null) return null;
    return Object.freeze({
        version: LAST_SEED_VERSION,
        value: seed,
        source: text(value.source).trim().toLowerCase() === "linked" ? "linked" : "local",
        signature: text(value.signature),
        owner: text(value.owner),
        backendValue: parseV3Seed(value.backendValue),
    });
}


/** Remove a persisted execution seed without touching any editable seed widget. */
export function clearV3LastSeed(node) {
    if (!node?.properties || !Object.hasOwn(node.properties, V3_LAST_SEED_PROPERTY)) return false;
    delete node.properties[V3_LAST_SEED_PROPERTY];
    node.graph?.change?.();
    return true;
}


/**
 * Read the last effective execution seed. A mismatched source signature is discarded so
 * returning to an older source can never resurrect telemetry from a different run.
 */
export function readV3LastSeed(node, signature = "") {
    const snapshot = normalizedLastSeedSnapshot(node?.properties?.[V3_LAST_SEED_PROPERTY]);
    if (!snapshot) return null;
    const owner = text(node?.id);
    if ((snapshot.owner && owner && snapshot.owner !== owner)
        || (signature && snapshot.signature && snapshot.signature !== text(signature))) {
        clearV3LastSeed(node);
        return null;
    }
    return snapshot;
}


/** Persist the actual seed reported by a node backend, independently of its local editor. */
export function storeV3LastSeed(node, value, {
    signature = "",
    source = "local",
    backendValue = null,
} = {}) {
    if (!node) return null;
    const seed = parseV3Seed(value);
    if (seed === null) {
        // An unknown seed from the latest run must not expose an older run's seed.
        clearV3LastSeed(node);
        return null;
    }
    const snapshot = {
        version: LAST_SEED_VERSION,
        value: seed,
        source: text(source).trim().toLowerCase() === "linked" ? "linked" : "local",
        signature: text(signature),
        owner: text(node.id),
        backendValue: parseV3Seed(backendValue),
    };
    const previous = normalizedLastSeedSnapshot(node.properties?.[V3_LAST_SEED_PROPERTY]);
    if (previous && JSON.stringify(previous) === JSON.stringify(snapshot)) return previous;
    node.properties ??= {};
    node.properties[V3_LAST_SEED_PROPERTY] = snapshot;
    node.graph?.change?.();
    return Object.freeze({ ...snapshot });
}


export { MAX_SEED as V3_MAX_SEED };

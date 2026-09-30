import { element, installStyleOnce } from "./dom.js";
import { locateLiveNode } from "./live_graph.js";
import {
    AWIW_WIRELESS_RULES,
    resolveGraphInputOrigin,
} from "./wireless_autolink.js";
import {
    currentWirelessSelections,
    wirelessProviderChoices,
} from "./wireless_selection.js";


const STYLE_ID = "anythingwhatiwant-v3-seed-status-style";
const MAX_SEED = 1_125_899_906_842_624;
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


function providerTitle(record) {
    if (!record?.node) return "Seed source";
    return text(record.node.title || record.node.comfyClass || record.node.type).trim()
        || "Seed source";
}


function providerLabel(record) {
    if (!record?.node) return "Seed source";
    return `${providerTitle(record)} · #${text(record.locator ?? record.node.id ?? "?")}`;
}


function providerSeed(record) {
    const widgets = record?.node?.widgets ?? [];
    for (const name of ["seed", "seed_value"]) {
        const candidate = widgets.find((widget) => text(widget?.name) === name)?.value;
        const value = Number(candidate);
        if (Number.isFinite(value) && value >= 0 && value <= MAX_SEED) {
            return Math.round(value);
        }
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


export function v3SeedSourceMode(source) {
    return ({
        linked: "WIRED",
        selected: "SELECTED",
        auto: "AUTO",
        local: "LOCAL",
        ambiguous: "CHOOSE SOURCE",
        "missing-selection": "SELECTED",
        "missing-wire": "WIRED",
    })[source?.kind] ?? "LOCAL";
}


export function v3SeedSourceLabel(source, { local = "Local fixed seed" } = {}) {
    if (source?.kind === "local") return local;
    if (source?.kind === "ambiguous") return `${source.count} Seed sources · choose one`;
    if (source?.kind === "missing-selection") return "Saved Seed source unavailable";
    if (source?.kind === "missing-wire") return "Connected Seed source unavailable";
    return providerLabel(source?.record);
}


export function v3SeedSourceSignature(source, localValue = 0) {
    const selectedLocator = source?.selection?.source_locator ?? source?.selection?.source_id ?? "";
    const recordLocator = source?.record?.locator ?? source?.record?.node?.id ?? "";
    const concrete = source?.kind === "local" ? Number(localValue) : source?.value;
    return JSON.stringify([
        source?.kind ?? "local",
        text(recordLocator),
        text(selectedLocator),
        source?.random === true,
        Number.isFinite(Number(concrete)) ? Math.round(Number(concrete)) : null,
        Number(source?.count ?? 0),
    ]);
}


export function normalizedV3Seed(value, fallback = 0) {
    const candidate = Number(value);
    const resolved = Number.isFinite(candidate) ? candidate : Number(fallback);
    return Math.max(0, Math.min(MAX_SEED, Math.round(Number.isFinite(resolved) ? resolved : 0)));
}


function normalizedLastSeedSnapshot(value) {
    if (!value || typeof value !== "object" || value.version !== LAST_SEED_VERSION) return null;
    const seed = Number(value.value);
    if (!Number.isSafeInteger(seed) || seed < 0 || seed > MAX_SEED) return null;
    const hasBackendValue = value.backendValue !== null
        && value.backendValue !== undefined
        && value.backendValue !== "";
    const backendValue = hasBackendValue ? Number(value.backendValue) : Number.NaN;
    return Object.freeze({
        version: LAST_SEED_VERSION,
        value: seed,
        source: text(value.source).trim().toLowerCase() === "linked" ? "linked" : "local",
        signature: text(value.signature),
        owner: text(value.owner),
        backendValue: Number.isSafeInteger(backendValue) && backendValue >= 0 && backendValue <= MAX_SEED
            ? backendValue
            : null,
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
    const seed = Number(value);
    if (!Number.isSafeInteger(seed) || seed < 0 || seed > MAX_SEED || !node) return null;
    const normalizedBackend = Number(backendValue);
    const snapshot = {
        version: LAST_SEED_VERSION,
        value: seed,
        source: text(source).trim().toLowerCase() === "linked" ? "linked" : "local",
        signature: text(signature),
        owner: text(node.id),
        backendValue: Number.isSafeInteger(normalizedBackend)
            && normalizedBackend >= 0
            && normalizedBackend <= MAX_SEED
            ? normalizedBackend
            : null,
    };
    const previous = normalizedLastSeedSnapshot(node.properties?.[V3_LAST_SEED_PROPERTY]);
    if (previous && JSON.stringify(previous) === JSON.stringify(snapshot)) return previous;
    node.properties ??= {};
    node.properties[V3_LAST_SEED_PROPERTY] = snapshot;
    node.graph?.change?.();
    return Object.freeze({ ...snapshot });
}


function installSeedStatusStyle() {
    installStyleOnce(STYLE_ID, `
        .awiw-v3-seed-status {
            min-height:38px; padding:7px 9px; display:grid;
            grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:4px 10px;
            border:1px solid color-mix(in srgb,var(--awiw-v3-accent) 22%,var(--awiw-v3-border-subtle));
            border-radius:9px; background:color-mix(in srgb,var(--awiw-v3-surface-raised) 93%,transparent);
        }
        .awiw-v3-seed-status__state {
            color:var(--awiw-v3-accent); font-size:7.5px; font-weight:820;
            letter-spacing:.085em; line-height:1.2;
        }
        .awiw-v3-seed-status__value {
            grid-column:2; grid-row:1 / span 2; color:var(--awiw-v3-text);
            font-size:14px; font-weight:780; line-height:1; text-align:right;
        }
        .awiw-v3-seed-status__source {
            min-width:0; overflow:hidden; color:var(--awiw-v3-muted); font-size:8px;
            line-height:1.3; text-overflow:ellipsis; white-space:nowrap;
        }
        .awiw-v3-seed-status[data-state="blocked"] {
            border-color:var(--awiw-v3-warning-border);
            background:var(--awiw-v3-warning-surface);
        }
        .awiw-v3-seed-status[data-state="unused"] { opacity:.82; }
    `);
}


export function createV3SeedStatusView() {
    installSeedStatusStyle();
    const root = element("section", "awiw-v3-seed-status");
    const state = element("span", "awiw-v3-seed-status__state", "LAST SEED");
    const value = element("strong", "awiw-v3-seed-status__value", "—");
    const source = element("span", "awiw-v3-seed-status__source", "LOCAL · Local fixed seed");
    root.append(state, value, source);
    return { root, state, value, source };
}


export function syncV3SeedStatusView(view, presentation) {
    if (!view) return;
    view.state.textContent = text(presentation?.state || "LAST SEED");
    view.value.textContent = text(presentation?.value ?? "—") || "—";
    view.source.textContent = text(presentation?.source || "LOCAL · Local fixed seed");
    view.root.dataset.state = text(presentation?.tone || "ready");
    view.root.title = text(presentation?.title || view.source.textContent);
}


export { MAX_SEED as V3_MAX_SEED };

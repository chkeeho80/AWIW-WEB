import {
    locateLiveNode,
    providerRecordsForTarget,
    rootHostForLocator,
} from "./live_graph.js";
import {
    WIRELESS_INSTANCE_SELECTION_PROPERTY,
    WIRELESS_SELECTION_PROPERTY,
} from "./wireless_autolink.js";


export const WIRELESS_SELECTION_CHANGE_EVENT = "anythingwhatiwant:wireless-selection-change";


function nodeType(node) {
    return String(node?.comfyClass ?? node?.type ?? "").trim();
}


function activeNode(node) {
    return Boolean(node) && node.mode !== 2 && node.mode !== 4;
}


function selectionsFor(node, create = false) {
    if (!node || typeof node !== "object") return null;
    if (!node.properties || typeof node.properties !== "object") {
        if (!create) return null;
        node.properties = {};
    }
    let selections = node.properties[WIRELESS_SELECTION_PROPERTY];
    if (!selections || typeof selections !== "object" || Array.isArray(selections)) {
        if (!create) return null;
        selections = {};
        node.properties[WIRELESS_SELECTION_PROPERTY] = selections;
    }
    return selections;
}


function instanceSelectionsFor(node, app, create = false) {
    const target = locateLiveNode(node, app);
    if (!target || !target.locator.includes(":")) return null;
    const host = rootHostForLocator(target.rootGraph, target.locator);
    if (!host) return null;
    if (!host.properties || typeof host.properties !== "object") {
        if (!create) return null;
        host.properties = {};
    }
    let all = host.properties[WIRELESS_INSTANCE_SELECTION_PROPERTY];
    if (!all || typeof all !== "object" || Array.isArray(all)) {
        if (!create) return null;
        all = {};
        host.properties[WIRELESS_INSTANCE_SELECTION_PROPERTY] = all;
    }
    let selections = all[target.locator];
    if (!selections || typeof selections !== "object" || Array.isArray(selections)) {
        if (!create) return null;
        selections = {};
        all[target.locator] = selections;
    }
    return { all, host, selections, target };
}


export function currentWirelessSelections(node, app) {
    return instanceSelectionsFor(node, app, false)?.selections
        ?? selectionsFor(node, false)
        ?? {};
}


export function setWirelessSelections(node, changes, app) {
    if (!node || !changes || typeof changes !== "object") return false;
    const instance = instanceSelectionsFor(node, app, true);
    const selections = instance?.selections ?? selectionsFor(node, true);
    if (!selections) return false;

    let changed = false;
    for (const [inputName, sourceRecord] of Object.entries(changes)) {
        const source = sourceRecord?.node ?? null;
        const previous = selections[inputName];
        if (!source) {
            if (previous !== undefined) {
                delete selections[inputName];
                changed = true;
            }
            continue;
        }
        const next = {
            source_id: String(source.id),
            source_locator: String(sourceRecord.locator ?? source.id),
            source_type: nodeType(source),
        };
        if (
            String(previous?.source_id ?? "") !== next.source_id
            || String(previous?.source_locator ?? "") !== next.source_locator
            || String(previous?.source_type ?? "") !== next.source_type
        ) {
            selections[inputName] = next;
            changed = true;
        }
    }

    if (!Object.keys(selections).length) {
        if (instance) {
            delete instance.all[instance.target.locator];
            if (!Object.keys(instance.all).length) {
                delete instance.host.properties[WIRELESS_INSTANCE_SELECTION_PROPERTY];
            }
        } else {
            delete node.properties[WIRELESS_SELECTION_PROPERTY];
        }
    }
    if (!changed) return false;
    const dirtyGraph = instance?.host?.graph ?? node.graph;
    dirtyGraph?.change?.();
    dirtyGraph?.setDirtyCanvas?.(true, true);
    node.setDirtyCanvas?.(true, true);
    if (
        typeof globalThis.dispatchEvent === "function"
        && typeof globalThis.CustomEvent === "function"
    ) {
        globalThis.dispatchEvent(new globalThis.CustomEvent(
            WIRELESS_SELECTION_CHANGE_EVENT,
            { detail: { changes, node } },
        ));
    }
    return true;
}


export function setWirelessSelection(node, inputName, sourceRecord = null, app = null) {
    return setWirelessSelections(node, { [inputName]: sourceRecord }, app);
}


export function wirelessProviderChoices(node, sourceRules, app) {
    const rules = Array.isArray(sourceRules) ? sourceRules : [];
    const types = new Set(rules.map((rule) => rule.classType));
    const includeGlobal = rules.some((rule) => (
        rule?.globalUnique === true
        || rule?.externalCrossSubgraph === "global-unique"
    ));
    return providerRecordsForTarget(node, types, app, { includeGlobal })
        .filter((record) => record.active !== false && activeNode(record.node))
        .sort((left, right) => {
            const leftTier = Number(left?.tier ?? 0);
            const rightTier = Number(right?.tier ?? 0);
            if (leftTier !== rightTier) return leftTier - rightTier;
            const leftId = Number(left?.node?.id);
            const rightId = Number(right?.node?.id);
            if (Number.isFinite(leftId) && Number.isFinite(rightId) && leftId !== rightId) {
                return leftId - rightId;
            }
            return String(left.locator).localeCompare(String(right.locator));
        });
}


export const AWIW_WIRELESS_SELECTION_VERSION = 1;

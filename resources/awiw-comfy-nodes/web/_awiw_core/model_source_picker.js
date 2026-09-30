import {
    ancestorScopes,
    indexLiveGraph,
    liveGraphNodes,
    locateLiveNode,
    providerRecordsForTarget,
    rootHostForLocator,
} from "./live_graph.js";
import {
    isSetGetRelayNode,
    NODE_IDS,
    WIRELESS_INSTANCE_SELECTION_PROPERTY,
    WIRELESS_SELECTION_PROPERTY,
} from "./wireless_autolink.js";


const MODEL_STUDIO_NODE_IDS = Object.freeze([
    NODE_IDS.modelStudio,
]);
const LORA_STUDIO_NODE_IDS = Object.freeze([
    NODE_IDS.loraStudio,
]);
const MODEL_STUDIO_PRIMARY_OUTPUT = 0;
const MODEL_STUDIO_SECONDARY_OUTPUT = 3;


function nodeType(node) {
    return String(node?.comfyClass ?? node?.type ?? "").trim();
}


function activeNode(node) {
    return node && node.mode !== 2 && node.mode !== 4;
}


export function modelInput(node, inputName = "model") {
    return (node?.inputs ?? []).find((input) => input?.name === inputName) ?? null;
}


export function hasExplicitModelLink(node, inputName = "model") {
    const link = modelInput(node, inputName)?.link;
    return link !== null && link !== undefined;
}


function instanceSelectionRecord(node, appObject, create = false) {
    const target = locateLiveNode(node, appObject);
    if (!target?.locator?.includes(":")) return null;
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


function localSelections(node, create = false) {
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


export function currentModelSelection(node, appObject, inputName = "model") {
    return instanceSelectionRecord(node, appObject, false)?.selections?.[inputName]
        ?? localSelections(node, false)?.[inputName]
        ?? null;
}


export function setModelSelection(node, record = null, appObject, inputName = "model") {
    const instance = instanceSelectionRecord(node, appObject, true);
    const selections = instance?.selections ?? localSelections(node, true);
    if (!record?.node) delete selections[inputName];
    else {
        selections[inputName] = {
            source_id: String(record.node.id),
            source_locator: String(record.locator ?? record.node.id),
            source_type: nodeType(record.node),
            source_output_index: Number(record.outputIndex) || 0,
            source_output_name: String(record.outputName ?? ""),
        };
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
    const graph = instance?.host?.graph ?? node.graph;
    graph?.change?.();
    graph?.setDirtyCanvas?.(true, true);
    node.setDirtyCanvas?.(true, true);
}


function outputCarriesModel(output) {
    const type = output?.type;
    if (Array.isArray(type)) {
        return type.some((candidate) => String(candidate ?? "").trim().toUpperCase() === "MODEL");
    }
    return String(type ?? "").trim().toUpperCase() === "MODEL";
}


function namedWidgetValue(node, name) {
    const widget = (node?.widgets ?? []).find(
        (candidate) => String(candidate?.name ?? "").toLowerCase() === name.toLowerCase(),
    );
    return String(widget?.value ?? "").trim();
}


function modelStudioOutputAvailable(node, outputIndex) {
    if (!MODEL_STUDIO_NODE_IDS.includes(nodeType(node))) return true;
    if (outputIndex === MODEL_STUDIO_PRIMARY_OUTPUT) return true;
    if (outputIndex !== MODEL_STUDIO_SECONDARY_OUTPUT) return false;
    return Boolean(namedWidgetValue(node, "secondary_diffusion_name"));
}


function modelOutputs(node) {
    return (node?.outputs ?? []).flatMap((output, outputIndex) => {
        if (!outputCarriesModel(output) || !modelStudioOutputAvailable(node, outputIndex)) return [];
        const outputName = String(output?.name ?? "").trim() || `output ${outputIndex + 1}`;
        let displayOutputName = outputName;
        if (MODEL_STUDIO_NODE_IDS.includes(nodeType(node))) {
            if (outputIndex === MODEL_STUDIO_PRIMARY_OUTPUT) displayOutputName = "primary model";
            if (outputIndex === MODEL_STUDIO_SECONDARY_OUTPUT) displayOutputName = "secondary model";
        }
        return [{ output, outputIndex, outputName, displayOutputName }];
    });
}


function graphLink(graph, linkId) {
    if (linkId === null || linkId === undefined) return null;
    const links = graph?.links;
    if (links instanceof Map) return links.get(linkId) ?? links.get(String(linkId)) ?? null;
    if (links && typeof links === "object") return links[linkId] ?? links[String(linkId)] ?? null;
    return null;
}


function graphNodeById(graph, nodeId) {
    if (nodeId === null || nodeId === undefined) return null;
    try {
        const resolved = graph?.getNodeById?.(nodeId) ?? graph?.getNodeById?.(String(nodeId));
        if (resolved) return resolved;
    } catch {
        // Subgraph indexes can be transient while tabs are switching.
    }
    return liveGraphNodes(graph).find((candidate) => String(candidate?.id) === String(nodeId)) ?? null;
}


function inputOriginNode(node, input) {
    const link = graphLink(node?.graph, input?.link);
    if (!link) return null;
    const originId = Array.isArray(link) ? link[1] : link.origin_id;
    return graphNodeById(node?.graph, originId);
}


function sourceDependsOnTarget(source, target) {
    if (!source || !target) return false;
    const pending = [source];
    const visited = new Set();
    while (pending.length) {
        const current = pending.pop();
        if (!current || visited.has(current)) continue;
        if (current === target) return true;
        visited.add(current);
        for (const input of current.inputs ?? []) {
            const origin = inputOriginNode(current, input);
            if (origin && !visited.has(origin)) pending.push(origin);
        }
    }
    return false;
}


export function modelSourceRecords(node, appObject) {
    const target = locateLiveNode(node, appObject);
    const indexed = target
        ? indexLiveGraph(target.rootGraph)
        : liveGraphNodes(node?.graph).map((candidate) => ({ node: candidate }));
    const types = new Set(indexed.flatMap((record) => (
        modelOutputs(record.node).length ? [nodeType(record.node)] : []
    )).filter(Boolean));
    if (!types.size) return [];

    const ancestorNodes = new Set(target?.ancestorNodes ?? []);
    return providerRecordsForTarget(node, types, appObject, { includeGlobal: true })
        .filter((record) => (
            activeNode(record.node)
            && !isSetGetRelayNode(record.node)
            && !ancestorNodes.has(record.node)
            && !sourceDependsOnTarget(record.node, node)
        ))
        .flatMap((record) => modelOutputs(record.node).map((modelOutput) => ({
            ...record,
            ...modelOutput,
        })));
}


export function sortedModelSources(node, appObject) {
    return modelSourceRecords(node, appObject).sort((left, right) => {
        const leftTier = Number(left?.tier);
        const rightTier = Number(right?.tier);
        if (Number.isFinite(leftTier) && Number.isFinite(rightTier) && leftTier !== rightTier) {
            return leftTier - rightTier;
        }
        const leftId = Number(left?.node?.id);
        const rightId = Number(right?.node?.id);
        if (Number.isFinite(leftId) && Number.isFinite(rightId) && leftId !== rightId) {
            return leftId - rightId;
        }
        const locatorOrder = String(left.locator).localeCompare(String(right.locator));
        if (locatorOrder) return locatorOrder;
        return Number(left.outputIndex) - Number(right.outputIndex);
    });
}


export function modelSourceName(record) {
    const title = String(record?.node?.title ?? nodeType(record?.node) ?? "Model source").trim()
        || "Model source";
    const outputName = String(
        record?.displayOutputName ?? record?.outputName ?? "model",
    ).trim() || "model";
    return `${title} · ${outputName} #${record.locator}`;
}


export function modelSourceKey(record) {
    return `${String(record?.locator ?? record?.node?.id ?? "")}::${Number(record?.outputIndex) || 0}`;
}


export function selectedModelSource(node, records, appObject, inputName = "model") {
    const selection = currentModelSelection(node, appObject, inputName);
    if (!selection) return null;
    const locator = String(selection.source_locator ?? "").trim();
    const selectedType = String(
        selection.source_type
        ?? selection.sourceType
        ?? selection.class_type
        ?? "",
    ).trim();
    const candidates = records.filter((record) => (
        (
            locator
                ? String(record.locator) === locator
                : String(record.node?.id) === String(selection.source_id ?? "")
        )
        && (
            !selectedType
            || nodeType(record.node) === selectedType
        )
    ));
    if (!candidates.length) return null;

    const selectedOutputIndex = selection.source_output_index
        ?? selection.sourceOutputIndex
        ?? selection.output_index
        ?? null;
    const selectedOutputName = String(
        selection.source_output_name
        ?? selection.sourceOutputName
        ?? selection.output_name
        ?? "",
    ).trim();
    if (selectedOutputIndex !== null && selectedOutputIndex !== undefined && selectedOutputIndex !== "") {
        const numericIndex = Number(selectedOutputIndex);
        const indexed = candidates.filter((record) => (
            Number(record.outputIndex) === numericIndex
            && (
                !selectedOutputName
                || String(record.outputName) === selectedOutputName
            )
        ));
        return indexed.length === 1 ? indexed[0] : null;
    }

    if (selectedOutputName) {
        const named = candidates.filter((record) => String(record.outputName) === selectedOutputName);
        if (named.length === 1) return named[0];
    }
    return candidates.length === 1 ? candidates[0] : null;
}


export function automaticModelSourceState(node, records, appObject) {
    const automaticRecords = records.filter((record) => {
        const type = nodeType(record.node);
        const outputIndex = Number(record.outputIndex);
        return (
            LORA_STUDIO_NODE_IDS.includes(type)
            && outputIndex === 0
        ) || (
            MODEL_STUDIO_NODE_IDS.includes(type)
            && outputIndex === MODEL_STUDIO_PRIMARY_OUTPUT
        );
    });
    const target = locateLiveNode(node, appObject);
    const ancestorTierCount = target ? ancestorScopes(target.locator).length : 1;
    const availableTiers = new Set(
        automaticRecords.map((record) => Number(record.tier) || 0),
    );
    for (let tier = 0; tier <= ancestorTierCount; tier += 1) {
        if (!availableTiers.has(tier)) continue;
        for (const roleTypes of [
            LORA_STUDIO_NODE_IDS,
            MODEL_STUDIO_NODE_IDS,
        ]) {
            const candidates = automaticRecords.filter((record) => (
                (Number(record.tier) || 0) === tier
                && roleTypes.includes(nodeType(record.node))
            ));
            if (candidates.length === 1) {
                return { status: "resolved", record: candidates[0], candidates };
            }
            if (candidates.length > 1) {
                return { status: "ambiguous", record: null, candidates };
            }
        }
    }
    return { status: "missing", record: null, candidates: [] };
}


export function resolvedModelSource(node, records, appObject, inputName = "model") {
    if (hasExplicitModelLink(node, inputName)) {
        return { status: "explicit", record: null, candidates: [] };
    }
    const selection = currentModelSelection(node, appObject, inputName);
    if (selection) {
        const selected = selectedModelSource(node, records, appObject, inputName);
        return selected
            ? { status: "selected", record: selected, candidates: [selected] }
            : { status: "missing-selection", record: null, candidates: [] };
    }
    return automaticModelSourceState(node, records, appObject);
}

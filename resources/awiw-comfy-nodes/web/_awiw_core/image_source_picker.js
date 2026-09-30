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
    WIRELESS_INSTANCE_SELECTION_PROPERTY,
    WIRELESS_SELECTION_PROPERTY,
} from "./wireless_autolink.js";


function nodeType(node) {
    return String(node?.comfyClass ?? node?.type ?? "").trim();
}


function activeNode(node) {
    return node && node.mode !== 2 && node.mode !== 4;
}


export function imageInput(node, inputName = "images") {
    return (node?.inputs ?? []).find((input) => input?.name === inputName) ?? null;
}


export function hasExplicitImageLink(node, inputName = "images") {
    const link = imageInput(node, inputName)?.link;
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


export function currentImageSelection(node, appObject, inputName = "images") {
    return instanceSelectionRecord(node, appObject, false)?.selections?.[inputName]
        ?? localSelections(node, false)?.[inputName]
        ?? null;
}


export function setImageSelection(node, record = null, appObject, inputName = "images") {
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


function outputCarriesImage(output) {
    const type = output?.type;
    if (Array.isArray(type)) {
        return type.some((candidate) => String(candidate ?? "").trim().toUpperCase() === "IMAGE");
    }
    return String(type ?? "").trim().toUpperCase() === "IMAGE";
}


function imageOutputs(node) {
    return (node?.outputs ?? []).flatMap((output, outputIndex) => {
        if (!outputCarriesImage(output)) return [];
        const outputName = String(output?.name ?? "").trim() || `output ${outputIndex + 1}`;
        return [{ output, outputIndex, outputName }];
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


export function imageSourceRecords(node, appObject, options = {}) {
    const target = locateLiveNode(node, appObject);
    const indexed = target
        ? indexLiveGraph(target.rootGraph)
        : liveGraphNodes(node?.graph).map((candidate) => ({ node: candidate }));
    const types = new Set(indexed.filter(
        (record) => !isSetGetRelayNode(record.node),
    ).flatMap((record) => (
        imageOutputs(record.node).length ? [nodeType(record.node)] : []
    )).filter(Boolean));
    if (!types.size) return [];

    const ancestorNodes = new Set(target?.ancestorNodes ?? []);
    return providerRecordsForTarget(node, types, appObject, options)
        .filter((record) => (
            activeNode(record.node)
            && !isSetGetRelayNode(record.node)
            && !ancestorNodes.has(record.node)
            && !sourceDependsOnTarget(record.node, node)
        ))
        .flatMap((record) => imageOutputs(record.node).map((imageOutput) => ({
            ...record,
            ...imageOutput,
        })));
}


export function sortedImageSources(node, appObject, options = {}) {
    return imageSourceRecords(node, appObject, options).sort((left, right) => {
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


export function imageSourceName(record) {
    const title = String(record?.node?.title ?? nodeType(record?.node) ?? "Image source").trim()
        || "Image source";
    const outputName = String(record?.outputName ?? "image").trim() || "image";
    return `${title} · ${outputName} #${record.locator}`;
}


export function imageSourceKey(record) {
    return `${String(record?.locator ?? record?.node?.id ?? "")}::${Number(record?.outputIndex) || 0}`;
}


export function selectedImageSource(node, records, appObject, inputName = "images") {
    const selection = currentImageSelection(node, appObject, inputName);
    if (!selection) return null;
    const locator = String(selection.source_locator ?? "").trim();
    const sourceType = String(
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
        && (!sourceType || nodeType(record.node) === sourceType)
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


export function automaticImageSourceState(node, records, appObject, options = {}) {
    const target = locateLiveNode(node, appObject);
    const scopes = target ? ancestorScopes(target.locator) : [""];
    for (const scope of scopes) {
        const candidates = records.filter((record) => String(record.scope ?? "") === scope);
        if (candidates.length === 1) {
            return { status: "resolved", record: candidates[0], candidates };
        }
        if (candidates.length > 1) {
            return { status: "ambiguous", record: null, candidates };
        }
    }
    if (options?.globalUnique === true) {
        const ancestorScopeSet = new Set(scopes);
        const candidates = records.filter(
            (record) => !ancestorScopeSet.has(String(record.scope ?? "")),
        );
        if (candidates.length === 1) {
            return { status: "resolved", record: candidates[0], candidates };
        }
        if (candidates.length > 1) {
            return { status: "ambiguous", record: null, candidates };
        }
    }
    return { status: "missing", record: null, candidates: [] };
}


export function resolvedImageSource(node, records, appObject, inputName = "images") {
    if (hasExplicitImageLink(node, inputName)) {
        return { status: "explicit", record: null, candidates: [] };
    }
    const selection = currentImageSelection(node, appObject, inputName);
    if (selection) {
        const selected = selectedImageSource(node, records, appObject, inputName);
        return selected
            ? { status: "selected", record: selected, candidates: [selected] }
            : { status: "missing-selection", record: null, candidates: [] };
    }
    return automaticImageSourceState(node, records, appObject);
}

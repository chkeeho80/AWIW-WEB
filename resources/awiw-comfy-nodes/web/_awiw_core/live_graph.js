// AWIW live graph locator helpers.
//
// ComfyUI flattens queued subgraph nodes into locators such as `10:20:3`.
// These helpers mirror that identity on the live LiteGraph side without
// mutating either the graph or its serialized workflow.


const GRAPH_CHANGE_SUBSCRIPTIONS = new WeakMap();


function scheduleGraphRefresh(callback) {
    if (typeof globalThis.queueMicrotask === "function") globalThis.queueMicrotask(callback);
    else globalThis.setTimeout?.(callback, 0);
}


export function subscribeLiveGraphChanges(graph, callback) {
    if (!graph || typeof graph !== "object" || typeof callback !== "function") return () => {};
    let record = GRAPH_CHANGE_SUBSCRIPTIONS.get(graph);
    if (!record) {
        record = { graph, listeners: new Set(), previous: graph.change, wrapper: null, queued: false };
        record.wrapper = function (...args) {
            const result = record.previous?.apply(this, args);
            if (!record.queued) {
                record.queued = true;
                scheduleGraphRefresh(() => {
                    record.queued = false;
                    for (const listener of [...record.listeners]) listener();
                });
            }
            return result;
        };
        graph.change = record.wrapper;
        GRAPH_CHANGE_SUBSCRIPTIONS.set(graph, record);
    }
    record.listeners.add(callback);
    return () => {
        record.listeners.delete(callback);
        if (record.listeners.size) return;
        if (graph.change !== record.wrapper) {
            // Another extension may currently wrap and chain this hub. Keep
            // the dormant record so a later subscriber reuses the same
            // wrapper instead of stacking a second one into that chain.
            return;
        }
        graph.change = record.previous;
        GRAPH_CHANGE_SUBSCRIPTIONS.delete(graph);
    };
}


function nodeType(node) {
    return String(node?.comfyClass ?? node?.type ?? "").trim();
}


function nodeActive(node) {
    return Boolean(node) && node.mode !== 2 && node.mode !== 4;
}


function compareLocators(left, right) {
    const leftParts = String(left).split(":");
    const rightParts = String(right).split(":");
    const length = Math.max(leftParts.length, rightParts.length);
    for (let index = 0; index < length; index += 1) {
        if (leftParts[index] === undefined) return -1;
        if (rightParts[index] === undefined) return 1;
        const leftNumber = Number(leftParts[index]);
        const rightNumber = Number(rightParts[index]);
        if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
            if (leftNumber !== rightNumber) return leftNumber - rightNumber;
            continue;
        }
        const compared = leftParts[index].localeCompare(rightParts[index]);
        if (compared) return compared;
    }
    return 0;
}


export function liveGraphNodes(graph) {
    if (Array.isArray(graph?._nodes)) return graph._nodes;
    if (Array.isArray(graph?.nodes)) return graph.nodes;
    if (graph?._nodes_by_id && typeof graph._nodes_by_id === "object") {
        return Object.values(graph._nodes_by_id);
    }
    return [];
}


export function locatorScope(locator) {
    const text = String(locator ?? "");
    const index = text.lastIndexOf(":");
    return index < 0 ? "" : text.slice(0, index);
}


export function locatorLeaf(locator) {
    return String(locator ?? "").split(":").filter(Boolean).at(-1) ?? "";
}


export function ancestorScopes(locator) {
    const parts = locatorScope(locator).split(":").filter(Boolean);
    const scopes = [];
    while (parts.length) {
        scopes.push(parts.join(":"));
        parts.pop();
    }
    scopes.push("");
    return scopes;
}


function candidateRoots(node, app) {
    const graph = node?.graph ?? null;
    const inheritedRoot = graph?.rootGraph && graph.rootGraph !== graph
        ? graph.rootGraph
        : null;
    const values = [
        inheritedRoot,
        app?.canvas?.graph?.rootGraph,
        app?.rootGraph,
        app?.graph?.rootGraph,
        app?.canvas?.graph,
        app?.graph,
        graph,
    ];
    const unique = [];
    for (const value of values) {
        if (!value || unique.includes(value)) continue;
        unique.push(value);
    }
    return unique;
}


export function indexLiveGraph(rootGraph) {
    const records = [];
    const visit = (graph, prefix = "", graphAncestry = new Set(), ancestorNodes = []) => {
        if (!graph || graphAncestry.has(graph)) return;
        const nextGraphAncestry = new Set(graphAncestry);
        nextGraphAncestry.add(graph);
        for (const node of liveGraphNodes(graph)) {
            if (!node || node.id === null || node.id === undefined) continue;
            const locator = prefix ? `${prefix}:${node.id}` : String(node.id);
            const pathNodes = [...ancestorNodes, node];
            records.push({
                node,
                graph,
                locator,
                scope: locatorScope(locator),
                type: nodeType(node),
                rootGraph,
                ancestorNodes: Object.freeze([...ancestorNodes]),
                active: pathNodes.every(nodeActive),
            });
            if (node.subgraph) {
                visit(node.subgraph, locator, nextGraphAncestry, pathNodes);
            }
        }
    };
    visit(rootGraph);
    return records;
}


function locateLiveNodeIndex(node, app) {
    if (!node || typeof node !== "object") return null;
    // Roots are ordered from the node's authoritative rootGraph through the
    // currently visible app graphs and finally the node's local graph.  Stop
    // at the first root that contains the exact live node.  Collecting matches
    // across every candidate incorrectly indexed one nested node twice: once
    // as `host:child` from the root and again as bare `child` from its local
    // subgraph, making an otherwise unambiguous target impossible to locate.
    for (const rootGraph of candidateRoots(node, app)) {
        const records = indexLiveGraph(rootGraph);
        const matches = records.filter((record) => record.node === node);
        if (matches.length === 1) return { target: matches[0], records };
        if (matches.length > 1) return null;
    }
    return null;
}


export function locateLiveNode(node, app) {
    return locateLiveNodeIndex(node, app)?.target ?? null;
}


export function providerRecordsForTarget(node, sourceTypes, app, options = {}) {
    const types = sourceTypes instanceof Set ? sourceTypes : new Set(sourceTypes ?? []);
    const includeGlobal = options?.includeGlobal === true;
    // Locate the target and collect providers from one call-local snapshot.
    // The next request always re-indexes, including node removal and changes
    // to subgraph hosts or BYPASS/NEVER modes.
    const located = locateLiveNodeIndex(node, app);
    const target = located?.target;
    if (!target) {
        return liveGraphNodes(node?.graph)
            .filter((candidate) => (
                candidate !== node
                && nodeActive(candidate)
                && types.has(nodeType(candidate))
            ))
            .map((candidate) => ({
                node: candidate,
                graph: node.graph,
                locator: String(candidate.id),
                scope: "",
                type: nodeType(candidate),
                rootGraph: node.graph,
                ancestorNodes: Object.freeze([]),
                active: true,
                tier: 0,
            }));
    }
    const indexed = located.records.filter((record) => (
        record.node !== node
        && record.active
        && types.has(record.type)
    ));
    const covered = new Set();
    const records = [];
    ancestorScopes(target.locator).forEach((scope, tier) => {
        indexed
            .filter((record) => record.scope === scope)
            .sort((left, right) => compareLocators(left.locator, right.locator))
            .forEach((record) => {
                covered.add(record.locator);
                records.push({ ...record, tier });
            });
    });
    if (includeGlobal) {
        const tier = ancestorScopes(target.locator).length;
        indexed
            .filter((record) => !covered.has(record.locator))
            .sort((left, right) => compareLocators(left.locator, right.locator))
            .forEach((record) => records.push({ ...record, tier }));
    }
    return records;
}


export function rootHostForLocator(rootGraph, locator) {
    const rootId = String(locator ?? "").split(":").filter(Boolean)[0];
    if (!rootId) return null;
    return liveGraphNodes(rootGraph).find((node) => String(node?.id) === rootId) ?? null;
}


export const AWIW_LIVE_GRAPH_VERSION = 3;

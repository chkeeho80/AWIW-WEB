import { locateLiveNode } from "./live_graph.js";


export function firstExecutionValue(output, name, fallback = undefined) {
    const value = output?.[name];
    return Array.isArray(value) ? (value[0] ?? fallback) : (value ?? fallback);
}


function executionReferences(event) {
    const detail = event?.detail;
    const references = [detail?.display_node, detail?.node];
    if (["string", "number"].includes(typeof detail)) references.push(detail);
    return references.filter((value) => value !== null && value !== undefined);
}


function matchScore(event, node, app) {
    if (!node) return 0;
    const locator = String(locateLiveNode(node, app)?.locator ?? "");
    const nodeId = String(node.id ?? "");
    let score = 0;
    for (const reference of executionReferences(event)) {
        if (reference === node) score = Math.max(score, 4);
        const value = reference && typeof reference === "object"
            ? reference.id
            : reference;
        if (value === null || value === undefined) continue;
        const key = String(value);
        // A bare root locator is indistinguishable from the same leaf id in a
        // nested graph.  Only a scoped locator may outrank the leaf-id tie;
        // object identity remains the authoritative root-node signal.
        if (locator && key.includes(":") && key === locator) score = Math.max(score, 3);
        if (nodeId && key === nodeId) score = Math.max(score, 2);
    }
    return score;
}


/**
 * Resolve one executed event to exactly one live item.
 *
 * Object identity wins, then a full subgraph locator, then a leaf node id.
 * Ties are intentionally rejected so duplicate ids in multiple workflow tabs
 * never receive each other's execution payload.
 */
export function uniquelyMatchedExecutionItem(
    event,
    items,
    app,
    nodeFor = (item) => item,
) {
    const candidates = Array.from(items ?? [])
        .map((item) => ({ item, score: matchScore(event, nodeFor(item), app) }))
        .filter((entry) => entry.score > 0);
    if (!candidates.length) return null;
    const best = Math.max(...candidates.map((entry) => entry.score));
    const winners = candidates.filter((entry) => entry.score === best);
    return winners.length === 1 ? winners[0].item : null;
}

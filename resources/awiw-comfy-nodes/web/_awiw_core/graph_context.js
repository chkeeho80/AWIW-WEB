// AWIW Context v1
//
// A deliberately small, graph-local discovery layer.  It only describes
// providers; it never mutates prompt links or executes backend objects.  That
// separation lets DOM nodes discover one another without making hidden graph
// rewrites part of restore, copy, or tab-switch lifecycles.

const GRAPH_REGISTRIES = new WeakMap();
const NODE_REFERENCES = new WeakMap();
let referenceSequence = 0;


function graphFrom(target) {
    if (!target || (typeof target !== "object" && typeof target !== "function")) return null;
    return target.graph && typeof target.graph === "object" ? target.graph : target;
}


function registryFor(graph, create = false) {
    if (!graph || (typeof graph !== "object" && typeof graph !== "function")) return null;
    let registry = GRAPH_REGISTRIES.get(graph);
    if (!registry && create) {
        registry = {
            graph,
            providers: new Map(),
            subscribers: new Set(),
            revision: 0,
        };
        GRAPH_REGISTRIES.set(graph, registry);
    }
    return registry ?? null;
}


function stringList(value) {
    const source = Array.isArray(value)
        ? value
        : (value instanceof Set ? [...value] : (value == null ? [] : [value]));
    return [...new Set(source.map((item) => String(item ?? "").trim().toLowerCase()).filter(Boolean))];
}


function clonePlain(value) {
    try {
        return JSON.parse(JSON.stringify(value));
    } catch {
        return value && typeof value === "object" ? { ...value } : value;
    }
}


function freezePlain(value) {
    if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
    for (const child of Object.values(value)) freezePlain(child);
    return Object.freeze(value);
}


function normalizeDescriptor(value = {}) {
    const source = value && typeof value === "object" ? clonePlain(value) : {};
    return {
        ...source,
        capabilities: stringList(source.capabilities),
        channel: String(source.channel ?? "MAIN").trim().toUpperCase() || "MAIN",
        label: String(source.label ?? "AWIW provider").trim() || "AWIW provider",
        ready: source.ready !== false,
    };
}


function referenceFor(node) {
    let reference = NODE_REFERENCES.get(node);
    if (!reference) {
        reference = Object.freeze({ id: `awiw-provider-${++referenceSequence}` });
        NODE_REFERENCES.set(node, reference);
    }
    return reference;
}


function providerView(record) {
    const descriptor = freezePlain(clonePlain(record.descriptor));
    return Object.freeze({
        reference: record.reference,
        node: record.node,
        graph: record.graph,
        revision: record.revision,
        descriptor,
        capabilities: Object.freeze([...descriptor.capabilities]),
        channel: record.descriptor.channel,
        label: record.descriptor.label,
        ready: record.descriptor.ready,
    });
}


function matchesProvider(record, options = {}) {
    const required = stringList(options.capabilities);
    const available = new Set(record.descriptor.capabilities);
    if (!required.every((capability) => available.has(capability))) return false;
    const channel = String(options.channel ?? "").trim().toUpperCase();
    return !channel || record.descriptor.channel === channel;
}


function compareProviders(left, right) {
    const leftId = Number(left.node?.id);
    const rightId = Number(right.node?.id);
    if (Number.isFinite(leftId) && Number.isFinite(rightId) && leftId !== rightId) {
        return leftId - rightId;
    }
    return left.reference.id.localeCompare(right.reference.id);
}


export function snapshotGraphContext(target, options = {}) {
    const graph = graphFrom(target);
    const registry = registryFor(graph, false);
    const records = registry
        ? [...registry.providers.values()].filter((record) => matchesProvider(record, options))
        : [];
    records.sort(compareProviders);
    const providers = Object.freeze(records.map(providerView));
    const selection = providers.length === 0
        ? "none"
        : (providers.length === 1 ? "auto" : "ambiguous");
    return Object.freeze({
        graph,
        revision: registry?.revision ?? 0,
        providers,
        count: providers.length,
        selection,
        provider: selection === "auto" ? providers[0] : null,
    });
}


function notify(registry) {
    if (!registry) return;
    for (const subscription of [...registry.subscribers]) {
        try {
            subscription.listener(snapshotGraphContext(registry.graph, subscription.options));
        } catch (error) {
            console.warn("[Anythingwhatiwant] AWIW Context subscriber failed", error);
        }
    }
}


function detach(record) {
    const registry = registryFor(record.graph, false);
    if (!registry || registry.providers.get(record.reference) !== record) return false;
    registry.providers.delete(record.reference);
    registry.revision += 1;
    notify(registry);
    return true;
}


function attach(record, graph) {
    const registry = registryFor(graph, true);
    record.graph = graph;
    registry.providers.set(record.reference, record);
    registry.revision += 1;
    notify(registry);
}


export function registerGraphProvider(node, descriptor = {}) {
    if (!node || typeof node !== "object") {
        throw new TypeError("AWIW Context provider requires a node object.");
    }
    const reference = referenceFor(node);
    const record = {
        reference,
        node,
        graph: null,
        revision: 1,
        descriptor: normalizeDescriptor(descriptor),
        active: true,
    };

    const synchronizeGraph = () => {
        if (!record.active) return false;
        const nextGraph = graphFrom(node.graph);
        if (nextGraph === record.graph) return Boolean(nextGraph);
        if (record.graph) detach(record);
        if (nextGraph) attach(record, nextGraph);
        else record.graph = null;
        return Boolean(nextGraph);
    };
    synchronizeGraph();

    return Object.freeze({
        reference,
        get revision() { return record.revision; },
        get graph() { return record.graph; },
        update(nextDescriptor = {}) {
            if (!record.active) return false;
            record.descriptor = normalizeDescriptor(nextDescriptor);
            record.revision += 1;
            const nextGraph = graphFrom(node.graph);
            const graphChanged = nextGraph !== record.graph;
            if (graphChanged) {
                if (record.graph) detach(record);
                if (nextGraph) attach(record, nextGraph);
                else record.graph = null;
                return true;
            }
            const registry = registryFor(record.graph, false);
            if (registry) {
                registry.revision += 1;
                notify(registry);
            }
            return true;
        },
        refreshGraph() {
            return synchronizeGraph();
        },
        unregister() {
            if (!record.active) return false;
            record.active = false;
            const removed = record.graph ? detach(record) : false;
            record.graph = null;
            return removed;
        },
        snapshot() {
            return providerView(record);
        },
    });
}


export function subscribeGraphContext(target, listener, options = {}) {
    if (typeof listener !== "function") {
        throw new TypeError("AWIW Context subscription requires a listener.");
    }
    const graph = graphFrom(target);
    if (!graph) return () => {};
    const registry = registryFor(graph, true);
    const subscription = {
        listener,
        options: {
            capabilities: stringList(options.capabilities),
            channel: String(options.channel ?? "").trim().toUpperCase(),
        },
    };
    registry.subscribers.add(subscription);
    if (options.immediate !== false) listener(snapshotGraphContext(graph, subscription.options));
    let active = true;
    return () => {
        if (!active) return false;
        active = false;
        return registry.subscribers.delete(subscription);
    };
}


export const AWIW_CONTEXT_VERSION = 1;

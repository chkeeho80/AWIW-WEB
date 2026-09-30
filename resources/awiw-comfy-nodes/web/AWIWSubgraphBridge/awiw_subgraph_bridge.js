import { app } from "/scripts/app.js";


const EXTENSION_NAME = "Anythingwhatiwant.AWIWSubgraphBridge";
const PANEL_WIDGET_NAMES = new Set([
    "awiw_v3_panel",
    "prompt_library_manager_ui",
]);
const PATCHED_CALLBACK = Symbol.for("Anythingwhatiwant.promotedCallback");
const STATE_KEY = Symbol.for("Anythingwhatiwant.subgraphBridgeState");
const state = globalThis[STATE_KEY] ??= {
    scheduled: false,
    microtaskScheduled: false,
    callbackDepth: 0,
    watchedPromotionStore: null,
    stopPromotionWatcher: null,
};
state.callbackDepth ??= 0;
state.microtaskScheduled ??= false;


function requestFrame(callback) {
    if (typeof globalThis.requestAnimationFrame === "function") {
        return globalThis.requestAnimationFrame(callback);
    }
    return globalThis.setTimeout?.(callback, 0);
}


function graphNodes(graph) {
    if (Array.isArray(graph?.nodes)) return graph.nodes;
    if (Array.isArray(graph?._nodes)) return graph._nodes;
    if (graph?._nodes_by_id && typeof graph._nodes_by_id === "object") {
        return Object.values(graph._nodes_by_id);
    }
    return [];
}


function domWidgetStates(store) {
    const states = store?.widgetStates;
    if (states instanceof Map) return states;
    if (states?.value instanceof Map) return states.value;
    return null;
}


function piniaStores() {
    const document = globalThis.document;
    if (!document) return { promotionStore: null, domWidgetStore: null };
    const roots = new Set([document.documentElement, document.body].filter(Boolean));
    try {
        for (const root of document.querySelectorAll?.("[data-v-app]") || []) roots.add(root);
    } catch {
        // Minimal test documents and older frontends may not support selectors.
    }
    for (const root of roots) {
        const provides = root?.__vue_app__?._context?.provides;
        if (!provides || (typeof provides !== "object" && typeof provides !== "function")) continue;
        let keys;
        try {
            keys = Reflect.ownKeys(provides);
        } catch {
            continue;
        }
        for (const key of keys) {
            let candidate;
            try {
                candidate = provides[key];
            } catch {
                continue;
            }
            const stores = candidate?._s;
            if (!(stores instanceof Map)) continue;
            return {
                promotionStore: stores.get("promotion") ?? null,
                domWidgetStore: stores.get("domWidget") ?? null,
            };
        }
    }
    return { promotionStore: null, domWidgetStore: null };
}


function isPromotedView(widget) {
    return Boolean(
        widget
        && widget.sourceNodeId !== undefined
        && typeof widget.sourceWidgetName === "string",
    );
}


function resolveDeepest(view, host = null) {
    for (const methodName of ["resolveDeepest", "resolveAtHost"]) {
        try {
            const resolver = view?.[methodName];
            if (typeof resolver === "function") {
                const resolved = resolver.call(view);
                if (resolved?.widget) return resolved;
            }
        } catch {
            // Subgraph view caches can be temporarily incomplete while reconciling.
        }
    }
    try {
        const sourceNode = host?.subgraph?.getNodeById?.(view?.sourceNodeId);
        const sourceWidget = sourceNode?.widgets?.find?.(
            (widget) => widget?.name === view?.sourceWidgetName,
        );
        if (sourceWidget) return { node: sourceNode, widget: sourceWidget };
    } catch {
        // A disconnected promotion is handled by the stale override sweep.
    }
    return null;
}


function controlMarker(view, host = null) {
    let resolved = resolveDeepest(view, host);
    const visited = new Set();
    for (let depth = 0; resolved?.widget && depth < 32; depth += 1) {
        const widget = resolved.widget;
        if (widget?._awiwSubgraphControl) return widget._awiwSubgraphControl;
        if (!isPromotedView(widget) || visited.has(widget)) return null;
        visited.add(widget);
        resolved = resolveDeepest(widget, resolved.node);
    }
    return null;
}


function patchPromotedControl(host, view) {
    const marker = controlMarker(view, host);
    if (!marker) return false;

    const hiddenDescriptor = Object.getOwnPropertyDescriptor(view, "hidden");
    if (!hiddenDescriptor || hiddenDescriptor.get?.__awiw !== true) {
        const getHidden = () => false;
        getHidden.__awiw = true;
        try {
            Object.defineProperty(view, "hidden", {
                configurable: true,
                enumerable: false,
                get: getHidden,
            });
        } catch {
            return false;
        }
    }

    if (!view[PATCHED_CALLBACK]) {
        const originalCallback = typeof view.callback === "function" ? view.callback : null;
        const callback = function (...args) {
            const outermost = state.callbackDepth === 0;
            state.callbackDepth += 1;
            let result;
            try {
                result = originalCallback?.apply(this, args);
            } finally {
                state.callbackDepth = Math.max(0, state.callbackDepth - 1);
            }
            if (!outermost) return result;
            const markerAtCompletion = controlMarker(this, host);
            const value = args.length ? args[0] : this.value;
            const notifyCurrentOwner = () => {
                const promotionStore = piniaStores().promotionStore;
                if (!promotionStillExists(host, this, promotionStore)) return;
                const latestMarker = controlMarker(this, host);
                if (!markerAtCompletion || latestMarker !== markerAtCompletion) return;
                latestMarker.notify?.(value);
            };
            globalThis.queueMicrotask?.(notifyCurrentOwner);
            if (typeof globalThis.queueMicrotask !== "function") {
                requestFrame(notifyCurrentOwner);
            }
            return result;
        };
        try {
            Object.defineProperty(view, "callback", {
                configurable: true,
                enumerable: false,
                writable: true,
                value: callback,
            });
            Object.defineProperty(view, PATCHED_CALLBACK, {
                configurable: true,
                enumerable: false,
                value: true,
            });
        } catch {
            return false;
        }
    }
    return true;
}


function visitPromotedControls(graph, visitedGraphs = new Set()) {
    if (!graph || visitedGraphs.has(graph)) return 0;
    visitedGraphs.add(graph);
    let patched = 0;
    for (const node of graphNodes(graph)) {
        let nodePatched = false;
        for (const widget of node?.widgets || []) {
            if (!isPromotedView(widget)) continue;
            if (patchPromotedControl(node, widget)) {
                patched += 1;
                nodePatched = true;
            }
        }
        if (nodePatched) {
            node.setDirtyCanvas?.(true, true);
        }
        if (node?.subgraph) patched += visitPromotedControls(node.subgraph, visitedGraphs);
    }
    return patched;
}


function isAWIWPanel(widget) {
    return Boolean(widget?._awiwDOMPanel || PANEL_WIDGET_NAMES.has(widget?.name));
}


function promotionSource(view) {
    if (!isPromotedView(view)) return null;
    const source = {
        sourceNodeId: String(view.sourceNodeId),
        sourceWidgetName: view.sourceWidgetName,
    };
    if (view.disambiguatingSourceNodeId) {
        source.disambiguatingSourceNodeId = view.disambiguatingSourceNodeId;
    }
    return source;
}


function promotionStillExists(host, view, promotionStore) {
    const source = promotionSource(view);
    if (!host || !source) return false;
    const rootGraphId = host.rootGraph?.id
        ?? host.graph?.rootGraph?.id
        ?? host.graph?.id;
    if (typeof promotionStore?.isPromoted === "function" && rootGraphId !== undefined) {
        try {
            // The store is authoritative after demotion.  Do not let a cached
            // PromotedWidgetView keep a removed DOM override alive for a frame.
            return Boolean(promotionStore.isPromoted(rootGraphId, host.id, source));
        } catch {
            // Fall through to direct host membership for older frontends.
        }
    }
    return Boolean(
        host.widgets?.includes?.(view)
        || host.inputs?.some?.((input) => input?._widget === view),
    );
}


function clearStalePanelOverrides(domWidgetStore, promotionStore) {
    const states = domWidgetStates(domWidgetStore);
    if (!states || typeof domWidgetStore?.clearPositionOverride !== "function") return 0;
    let cleared = 0;
    for (const [id, widgetState] of states) {
        const widget = widgetState?.widget;
        const override = widgetState?.positionOverride;
        if (!override?.node || !override?.widget || !isAWIWPanel(widget)) continue;
        if (promotionStillExists(override.node, override.widget, promotionStore)) continue;
        try {
            domWidgetStore.clearPositionOverride(id);
            widgetState.visible = false;
            override.node.setDirtyCanvas?.(true, true);
            cleared += 1;
        } catch {
            // A late unmount will be retried during the next lifecycle sweep.
        }
    }
    return cleared;
}


function activeRootGraph() {
    const graph = app?.canvas?.graph ?? app?.graph ?? null;
    return graph?.rootGraph ?? graph;
}


function installPromotionWatcher(promotionStore = piniaStores().promotionStore) {
    if (!promotionStore || state.watchedPromotionStore === promotionStore) return false;
    state.stopPromotionWatcher?.();
    state.stopPromotionWatcher = null;
    state.watchedPromotionStore = promotionStore;
    if (typeof promotionStore.$onAction !== "function") return false;
    state.stopPromotionWatcher = promotionStore.$onAction(({ name, after }) => {
        if (!["promote", "demote", "setPromotions", "clearGraph"].includes(name)) return;
        after(() => scheduleSweep());
    });
    return true;
}


function reconcileSubgraphDOM(
    rootGraph = activeRootGraph(),
    stores = piniaStores(),
) {
    installPromotionWatcher(stores.promotionStore);
    const patched = visitPromotedControls(rootGraph);
    const cleared = clearStalePanelOverrides(
        stores.domWidgetStore,
        stores.promotionStore,
    );
    if (patched || cleared) app?.canvas?.setDirty?.(true, true);
    return { patched, cleared };
}


function scheduleSweep() {
    if (!state.microtaskScheduled) {
        state.microtaskScheduled = true;
        const sweepBeforeNextInput = () => {
            state.microtaskScheduled = false;
            reconcileSubgraphDOM();
        };
        if (typeof globalThis.queueMicrotask === "function") {
            globalThis.queueMicrotask(sweepBeforeNextInput);
        } else {
            sweepBeforeNextInput();
        }
    }
    if (state.scheduled) return;
    state.scheduled = true;
    requestFrame(() => {
        state.scheduled = false;
        reconcileSubgraphDOM();
        // Promotion view creation and Vue DOM mounting can straddle one frame.
        requestFrame(() => reconcileSubgraphDOM());
    });
}


globalThis.__AWIWSubgraphBridge = {
    ...(globalThis.__AWIWSubgraphBridge || {}),
    scheduleSweep,
    reconcileSubgraphDOM,
};


app.registerExtension({
    name: EXTENSION_NAME,
    init() {
        installPromotionWatcher();
        scheduleSweep();
    },
    nodeCreated() {
        scheduleSweep();
    },
    loadedGraphNode() {
        scheduleSweep();
    },
});


export {
    clearStalePanelOverrides,
    installPromotionWatcher,
    patchPromotedControl,
    reconcileSubgraphDOM,
    scheduleSweep,
};

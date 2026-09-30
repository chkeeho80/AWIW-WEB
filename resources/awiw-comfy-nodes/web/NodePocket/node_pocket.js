import { app } from "/scripts/app.js";


const EXTENSION_NAME = "Anythingwhatiwant.NodePocket";
const META_KEY = "__awiwNodePocket";
const META_VERSION = 1;
const SINGLETON_KEY = Symbol.for("anythingwhatiwant.node-pocket.controller");
const HOOKS_KEY = Symbol.for("anythingwhatiwant.node-pocket.node-hooks");
const KEY_EVENTS_KEY = Symbol.for("anythingwhatiwant.node-pocket.keyboard-events");
const POINTER_EVENTS_KEY = Symbol.for("anythingwhatiwant.node-pocket.pointer-events");
const UI_EVENTS_KEY = Symbol.for("anythingwhatiwant.node-pocket.ui-events");
const RUNTIME_KEY = Symbol.for("anythingwhatiwant.node-pocket.runtime-pocket");
const BASE_STYLE_ID = "awiw-node-pocket-style";
const RUNTIME_STYLE_ID = "awiw-node-pocket-runtime-style";
const LITEGRAPH_CLIPBOARD_KEY = "litegrapheditor_clipboard";

const COMMANDS = Object.freeze({
    fold: `${EXTENSION_NAME}.fold`,
    unfold: `${EXTENSION_NAME}.unfold`,
    rename: `${EXTENSION_NAME}.rename`,
    copy: `${EXTENSION_NAME}.copy`,
    tone: `${EXTENSION_NAME}.tone`,
});

const POCKET_WIDTH = 214;
const POCKET_HEIGHT = 26;

const ACTION_TOOLTIPS = Object.freeze({
    "awiw-pocket-fold-icon": "Pocket selected nodes",
    "awiw-pocket-unfold-icon": "Unfold Node Pocket",
    "awiw-pocket-rename-icon": "Rename Node Pocket",
    "awiw-pocket-copy-icon": "Copy Node Pocket",
    "awiw-pocket-tone-icon": "Cycle pocket accent",
});

const BASE_STYLE = `
.awiw-pocket-action-icon {
    transition: color 120ms ease, filter 120ms ease;
}
.awiw-pocket-action-icon:hover {
    filter: brightness(1.22);
}
.awiw-pocket-fold-icon { color: #5eead4 !important; }
.awiw-pocket-unfold-icon { color: #86efac !important; }
.awiw-pocket-rename-icon { color: #fbbf24 !important; }
.awiw-pocket-copy-icon { color: #60a5fa !important; }
.awiw-pocket-tone-icon { color: #c084fc !important; }
`;

const TONES = Object.freeze([
    Object.freeze({ id: "teal", color: "#28514d", bgcolor: "#172a28", edge: "#1e3c39" }),
    Object.freeze({ id: "slate", color: "#3e4a58", bgcolor: "#242c35", edge: "#303a46" }),
    Object.freeze({ id: "violet", color: "#514268", bgcolor: "#2d263b", edge: "#403452" }),
    Object.freeze({ id: "rose", color: "#663d50", bgcolor: "#38242e", edge: "#4f3040" }),
    Object.freeze({ id: "amber", color: "#685238", bgcolor: "#392f23", edge: "#51412d" }),
]);


function controller() {
    return globalThis[SINGLETON_KEY] || null;
}


function finite(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}


function pair(value, fallback = [0, 0]) {
    if (!value || value.length < 2) return [...fallback];
    return [finite(value[0], fallback[0]), finite(value[1], fallback[1])];
}


function setPair(object, key, value) {
    const next = pair(value);
    if (!object) return;
    try {
        // Assignment intentionally goes through modern LGraphNode's pos/size setters,
        // which keep the Vue layout store in sync. Older LiteGraph nodes accept it too.
        object[key] = next;
        return;
    } catch {
        const current = object[key];
        if (current && typeof current === "object" && current.length >= 2) {
            current[0] = next[0];
            current[1] = next[1];
        }
    }
}


function clone(value) {
    if (value === undefined) return undefined;
    if (typeof globalThis.structuredClone === "function") {
        try {
            return globalThis.structuredClone(value);
        } catch {
            // Fall through to the JSON-safe graph metadata clone.
        }
    }
    try {
        return JSON.parse(JSON.stringify(value));
    } catch {
        return value;
    }
}


function ownValue(object, key) {
    const present = Object.prototype.hasOwnProperty.call(object, key);
    return { present, value: present ? clone(object[key]) : null };
}


function restoreOwnValue(object, key, snapshot) {
    if (snapshot?.present) object[key] = clone(snapshot.value);
    else {
        try {
            delete object[key];
        } catch {
            object[key] = undefined;
        }
    }
}


function cleanLabel(value) {
    const label = String(value ?? "").replace(/\s+/g, " ").trim();
    return (label || "Node Pocket").slice(0, 48);
}


function shortLabel(value, maximum = 22) {
    const label = cleanLabel(value);
    return label.length <= maximum ? label : `${label.slice(0, maximum - 1)}…`;
}


function randomId() {
    if (typeof globalThis.crypto?.randomUUID === "function") {
        return globalThis.crypto.randomUUID();
    }
    return `pocket-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`;
}


function toneById(id) {
    return TONES.find((tone) => tone.id === id) || TONES[0];
}


function graphNodes(graph) {
    const result = [];
    const seen = new Set();
    const add = (node) => {
        if (!node || seen.has(node)) return;
        seen.add(node);
        result.push(node);
    };
    if (Array.isArray(graph?._nodes)) graph._nodes.forEach(add);
    if (Array.isArray(graph?.nodes)) graph.nodes.forEach(add);
    const byId = graph?._nodes_by_id;
    if (byId instanceof Map) [...byId.values()].forEach(add);
    else if (byId && typeof byId === "object") Object.values(byId).forEach(add);
    return result;
}


function isGraphNode(value, graph = value?.graph) {
    if (!value || !graph || typeof value.serialize !== "function") return false;
    return graphNodes(graph).includes(value);
}


function metaFor(node) {
    const meta = node?.properties?.[META_KEY];
    return meta && typeof meta === "object" ? meta : null;
}


function ensureProperties(node) {
    if (!node.properties || typeof node.properties !== "object") node.properties = {};
    return node.properties;
}


function captureOriginal(node) {
    return {
        pos: pair(node.pos),
        size: pair(node.size, [180, 80]),
        title: String(node.title ?? node.type ?? "Node"),
        flags: clone(node.flags || {}),
        color: ownValue(node, "color"),
        bgcolor: ownValue(node, "bgcolor"),
        collapsedWidth: ownValue(node, "_collapsed_width"),
        resizable: ownValue(node, "resizable"),
    };
}


function validOriginal(original) {
    return Boolean(
        original
        && Array.isArray(original.pos)
        && original.pos.length >= 2
        && Array.isArray(original.size)
        && original.size.length >= 2
        && original.flags
        && typeof original.flags === "object"
    );
}


function normalizeMeta(node) {
    const meta = metaFor(node);
    if (!meta || Number(meta.version) !== META_VERSION) return null;
    if (!meta.pocketId || !validOriginal(meta.original)) return null;
    const index = Number(meta.index);
    const count = Number(meta.count);
    if (!Number.isInteger(index) || index < 0) return null;
    if (!Number.isInteger(count) || count < 2 || index >= count) return null;
    meta.index = index;
    meta.count = count;
    meta.label = cleanLabel(meta.label);
    meta.tone = toneById(meta.tone).id;
    meta.pocketPos = pair(meta.pocketPos, meta.original.pos);
    meta.original.pos = pair(meta.original.pos);
    meta.original.size = pair(meta.original.size, [180, 80]);
    meta.original.title = String(meta.original.title ?? node.title ?? node.type ?? "Node");
    meta.original.flags = clone(meta.original.flags || {});
    return meta;
}


function overwriteFlags(node, flags) {
    const target = node.flags && typeof node.flags === "object" ? node.flags : {};
    for (const key of Object.keys(target)) delete target[key];
    Object.assign(target, clone(flags || {}));
    node.flags = target;
}


function setSerializedOwn(data, key, snapshot) {
    if (snapshot?.present) data[key] = clone(snapshot.value);
    else delete data[key];
}


function widgetDiscovery(node) {
    const widgets = new Set();
    const promoted = new Set();
    const pending = [];
    const add = (widget, isPromoted = false, depth = 0) => {
        if (!widget || (typeof widget !== "object" && typeof widget !== "function")) return;
        if (isPromoted) promoted.add(widget);
        if (widgets.has(widget)) return;
        widgets.add(widget);
        pending.push({ widget, depth });
    };

    for (const widget of node?.widgets || []) {
        add(widget, widget?.sourceNodeId !== undefined && Boolean(widget?.sourceWidgetName));
    }
    for (const input of node?.inputs || []) add(input?._widget, true);

    // Promoted Subgraph widgets are views over an interior widget. The actual DOM
    // element belongs to that interior widget and is rendered in ComfyUI's global
    // DOM-widget layer, so it is not reachable through the host view's fields.
    // Current ComfyUI exposes these TypeScript-private resolvers at runtime; the
    // source-id fallback keeps one-level promoted widgets working if that changes.
    for (let index = 0; index < pending.length; index += 1) {
        const { widget, depth } = pending[index];
        if (depth >= 32) continue;
        for (const methodName of ["resolveDeepest", "resolveAtHost"]) {
            let resolved = null;
            try {
                const resolver = widget?.[methodName];
                if (typeof resolver === "function") resolved = resolver.call(widget);
            } catch {
                // A temporarily disconnected Subgraph promotion is safe to ignore.
            }
            add(resolved?.widget, true, depth + 1);
        }

        const sourceNodeId = widget?.sourceNodeId;
        const sourceWidgetName = widget?.sourceWidgetName;
        if (sourceNodeId === undefined || !sourceWidgetName) continue;
        let sourceNode = null;
        try {
            sourceNode = node?.subgraph?.getNodeById?.(sourceNodeId) || null;
        } catch {
            // The Subgraph may be between configure passes.
        }
        const sourceWidget = sourceNode?.widgets?.find?.(
            (candidate) => candidate?.name === sourceWidgetName,
        );
        add(sourceWidget, true, depth + 1);
    }

    return { widgets, promoted };
}


function widgetElements(node, discovery = widgetDiscovery(node)) {
    const elements = new Set();
    const keys = ["element", "el", "inputEl", "textarea", "canvas"];
    for (const widget of discovery.widgets) {
        for (const key of keys) {
            const value = widget?.[key];
            if (value?.style && typeof value.style === "object") elements.add(value);
        }
    }
    return [...elements];
}


let cachedDomWidgetStore = null;


function domWidgetStates(store) {
    const states = store?.widgetStates;
    if (states instanceof Map) return states;
    if (states?.value instanceof Map) return states.value;
    return null;
}


function validDomWidgetStore(store) {
    return Boolean(domWidgetStates(store))
        && typeof store?.clearPositionOverride === "function";
}


function findDomWidgetStore() {
    if (validDomWidgetStore(cachedDomWidgetStore)) return cachedDomWidgetStore;
    cachedDomWidgetStore = null;

    const document = globalThis.document;
    if (!document) return null;
    const roots = new Set([document.documentElement, document.body]);
    try {
        for (const root of document.querySelectorAll?.("[data-v-app]") || []) roots.add(root);
    } catch {
        // A non-browser test host may not support attribute selectors.
    }

    for (const root of roots) {
        const provides = root?.__vue_app__?._context?.provides;
        if (!provides || (typeof provides !== "object" && typeof provides !== "function")) continue;
        let keys = [];
        try {
            keys = Reflect.ownKeys(provides);
        } catch {
            continue;
        }
        for (const key of keys) {
            let pinia = null;
            try {
                pinia = provides[key];
            } catch {
                continue;
            }
            const stores = pinia?._s;
            if (!(stores instanceof Map)) continue;
            const store = stores.get("domWidget");
            if (!validDomWidgetStore(store)) continue;
            cachedDomWidgetStore = store;
            return store;
        }
    }
    return null;
}


function restoreWidgetState(widget, state) {
    if (!widget || !state) return;
    try {
        if (!state.hadOwn && state.createdOwn) delete widget.hidden;
        else widget.hidden = state.value;
    } catch {
        // The element-style fallback below still restores visual state safely.
    }
}


function linkFrom(graph, reference) {
    if (reference && typeof reference === "object") return reference;
    const links = graph?.links;
    if (links instanceof Map) return links.get(reference) || links.get(String(reference)) || null;
    if (links && typeof links === "object") return links[reference] || links[String(reference)] || null;
    return null;
}


function linkId(link, fallback) {
    return String(link?.id ?? fallback ?? "");
}


function nodeId(value) {
    return String(value?.id ?? value ?? "");
}


function selectionItems(canvas) {
    const items = canvas?.selectedItems;
    return items && typeof items[Symbol.iterator] === "function"
        ? [...items]
        : Object.values(canvas?.selected_nodes || {});
}


function selectionNodes(canvas, graph) {
    const values = selectionItems(canvas);
    const allowed = new Set(graphNodes(graph));
    return values.filter((item) => allowed.has(item) && isGraphNode(item, graph));
}


function parseClipboardPayload(value) {
    let payload = value;
    if (typeof payload === "string") {
        try {
            payload = JSON.parse(payload);
        } catch {
            return null;
        }
    }
    return payload && typeof payload === "object" && Array.isArray(payload.nodes)
        ? payload
        : null;
}


function isCompletePocketClipboard(payload, pocketId, expectedCount) {
    if (!payload || payload.nodes.length !== expectedCount) return false;
    const indexes = new Set();
    for (const data of payload.nodes) {
        const meta = data?.properties?.[META_KEY];
        if (!meta || meta.pocketId !== pocketId || finite(meta.count, -1) !== expectedCount) return false;
        const index = finite(meta.index, -1);
        if (!Number.isInteger(index) || index < 0 || index >= expectedCount) return false;
        indexes.add(index);
    }
    return indexes.size === expectedCount;
}


function stageCanvasSelection(canvas, nodes) {
    const selectedItems = canvas?.selectedItems;
    if (!selectedItems || typeof selectedItems.clear !== "function"
        || typeof selectedItems.add !== "function") return null;

    const previousItems = [...selectedItems];
    const selectedNodes = canvas?.selected_nodes;
    const previousLegacyEntries = selectedNodes && typeof selectedNodes === "object"
        ? Object.entries(selectedNodes)
        : null;

    selectedItems.clear();
    for (const node of nodes) selectedItems.add(node);
    if (previousLegacyEntries) {
        for (const key of Object.keys(selectedNodes)) delete selectedNodes[key];
        for (const node of nodes) selectedNodes[node.id] = node;
    }

    return () => {
        selectedItems.clear();
        for (const item of previousItems) selectedItems.add(item);
        if (previousLegacyEntries) {
            for (const key of Object.keys(selectedNodes)) delete selectedNodes[key];
            for (const [key, item] of previousLegacyEntries) selectedNodes[key] = item;
        }
    };
}


function requestFrame(callback) {
    if (typeof globalThis.requestAnimationFrame === "function") {
        return globalThis.requestAnimationFrame(callback);
    }
    return globalThis.setTimeout?.(callback, 0);
}


function ensureStyleElement(id, content = "") {
    const document = globalThis.document;
    if (!document?.createElement) return null;
    let style = document.getElementById?.(id) || null;
    if (!style) {
        style = document.createElement("style");
        style.id = id;
        (document.head || document.body)?.appendChild?.(style);
    }
    if (content && style.textContent !== content) style.textContent = content;
    return style;
}


function cssString(value) {
    return `"${String(value)
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"')
        .replace(/[\r\n\f]/g, "\\a ")}"`;
}


function ancestors(value) {
    const result = [];
    for (let current = value; current; current = current.parentElement || current.parentNode) {
        result.push(current);
    }
    return result;
}


function eventPath(event) {
    try {
        const path = event?.composedPath?.();
        if (path && typeof path[Symbol.iterator] === "function") {
            const values = [...path];
            if (values.length) return values;
        }
    } catch {
        // Fall back to the ordinary DOM parent chain below.
    }
    return ancestors(event?.target);
}


function classNames(element) {
    return String(element?.className || "").split(/\s+/).filter(Boolean);
}


function toolbarAction(target) {
    const elements = ancestors(target);
    const button = elements.find((element) => String(element?.tagName || "").toLowerCase() === "button");
    const descendants = button?.querySelectorAll?.(".awiw-pocket-action-icon") || [];
    const icon = elements.find((element) => classNames(element).includes("awiw-pocket-action-icon"))
        || descendants[0]
        || null;
    if (!icon) return null;
    const actionClass = classNames(icon).find((name) => ACTION_TOOLTIPS[name]);
    if (!actionClass) return null;
    return button ? { button, label: ACTION_TOOLTIPS[actionClass] } : null;
}


function decorateToolbar(root) {
    if (!root) return;
    const icons = [];
    if (classNames(root).includes("awiw-pocket-action-icon")) icons.push(root);
    for (const icon of root.querySelectorAll?.(".awiw-pocket-action-icon") || []) {
        if (!icons.includes(icon)) icons.push(icon);
    }
    for (const icon of icons) {
        const actionClass = classNames(icon).find((name) => ACTION_TOOLTIPS[name]);
        const button = ancestors(icon).find(
            (element) => String(element?.tagName || "").toLowerCase() === "button",
        );
        if (!actionClass || !button) continue;
        const label = ACTION_TOOLTIPS[actionClass];
        button.title = label;
        button.setAttribute?.("aria-label", label);
    }
}


function nodeElement(target, path = null) {
    return (path || ancestors(target)).find((element) => (
        element?.dataset?.nodeId !== undefined
        || (typeof element?.getAttribute === "function"
            && element.getAttribute("data-node-id") !== null)
    )) || null;
}


function descendantElements(root) {
    const result = [];
    const pending = [...(root?.children || [])];
    while (pending.length) {
        const element = pending.shift();
        if (!element) continue;
        result.push(element);
        pending.push(...(element.children || []));
    }
    return result;
}


function cancelNodeTitleEditors(nodes) {
    const document = globalThis.document;
    if (!document) return;
    const ids = new Set((nodes || []).map((node) => nodeId(node)));
    if (!ids.size) return;
    for (const root of document.querySelectorAll?.(".lg-node") || []) {
        const id = root?.dataset?.nodeId ?? root?.getAttribute?.("data-node-id");
        if (!ids.has(String(id))) continue;
        for (const element of descendantElements(root)) {
            if (element?.getAttribute?.("data-testid") !== "node-title-input") continue;
            let escapeEvent = null;
            try {
                if (typeof globalThis.KeyboardEvent === "function") {
                    escapeEvent = new globalThis.KeyboardEvent("keydown", {
                        key: "Escape",
                        code: "Escape",
                        bubbles: true,
                        cancelable: true,
                    });
                }
            } catch {
                // A lightweight event object is sufficient for older/fake DOMs.
            }
            escapeEvent ||= {
                type: "keydown",
                key: "Escape",
                code: "Escape",
                bubbles: true,
                cancelable: true,
                preventDefault() { this.defaultPrevented = true; },
                stopPropagation() { this.cancelBubble = true; },
            };
            element.dispatchEvent?.(escapeEvent);
        }
    }
    try {
        (globalThis.getSelection?.() || document.getSelection?.())?.removeAllRanges?.();
    } catch {
        // Selection cleanup is visual only; title restoration below remains authoritative.
    }
}


function graphNodeById(graph, id) {
    if (!graph || id === null || id === undefined) return null;
    const direct = graph.getNodeById?.(id);
    if (direct) return direct;
    const numeric = Number(id);
    if (Number.isFinite(numeric)) {
        const byNumber = graph.getNodeById?.(numeric);
        if (byNumber) return byNumber;
    }
    return graphNodes(graph).find((node) => nodeId(node) === String(id)) || null;
}


function pocketNodeFromEvent(active, event) {
    const graph = active?.currentGraph();
    if (!graph) return null;

    const path = eventPath(event);
    const root = nodeElement(event?.target, path);
    if (root) {
        const id = root.dataset?.nodeId ?? root.getAttribute?.("data-node-id");
        const node = graphNodeById(graph, id);
        if (metaFor(node)) return node;
    }

    const canvas = active.currentCanvas();
    const canvasElement = canvas?.canvas;
    if (!canvasElement || !path.includes(canvasElement)) return null;
    let position = null;
    try {
        position = canvas.convertEventToCanvasOffset?.(event) || null;
    } catch {
        // Fall through to the event coordinates added by LiteGraph.
    }
    if (!position && Number.isFinite(event?.canvasX) && Number.isFinite(event?.canvasY)) {
        position = [event.canvasX, event.canvasY];
    }
    if (!position || !Number.isFinite(Number(position[0])) || !Number.isFinite(Number(position[1]))) {
        return null;
    }
    const x = Number(position[0]);
    const y = Number(position[1]);
    let hit = null;
    try {
        hit = graph.getNodeOnPos?.(x, y) || null;
    } catch {
        // The scoped Pocket rectangle fallback below works across LiteGraph revisions.
    }
    if (metaFor(hit)) return hit;
    for (const pocket of [...active.pockets.values()].reverse()) {
        const [left, top] = pair(pocket.anchor?.pos);
        if (x >= left - 3 && x <= left + POCKET_WIDTH + 3
            && y >= top - POCKET_HEIGHT - 3 && y <= top + POCKET_HEIGHT + 3) {
            return pocket.anchor;
        }
    }
    return null;
}


function eventArgument(values) {
    return [...values].find((value) => value && typeof value === "object" && (
        typeof value.preventDefault === "function"
        || typeof value.stopPropagation === "function"
        || typeof value.type === "string"
    )) || null;
}


function consumeEvent(event) {
    if (!event) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    event.stopImmediatePropagation?.();
    try {
        event.cancelBubble = true;
    } catch {
        // Read-only synthetic events are already handled by the methods above.
    }
}


function installNodeHooks(node) {
    if (!node || node[HOOKS_KEY]) return;

    const previous = {
        onSerialize: node.onSerialize,
        onConfigure: node.onConfigure,
        onRemoved: node.onRemoved,
        onDblClick: node.onDblClick,
        onNodeTitleDblClick: node.onNodeTitleDblClick,
        onDrawCollapsed: node.onDrawCollapsed,
        isPointInside: node.isPointInside,
        collapse: node.collapse,
        onMoved: node.onMoved,
    };

    node.onSerialize = function onNodePocketSerialize(data) {
        const result = previous.onSerialize?.apply(this, arguments);
        controller()?.prepareSerializedNode(this, data);
        return result;
    };

    node.onConfigure = function onNodePocketConfigure() {
        const result = previous.onConfigure?.apply(this, arguments);
        controller()?.handleConfiguredNode(this, arguments[0]);
        return result;
    };

    node.onRemoved = function onNodePocketRemoved() {
        controller()?.handleNodeRemoved(this);
        return previous.onRemoved?.apply(this, arguments);
    };

    if (typeof previous.collapse === "function") {
        node.collapse = function onNodePocketCollapse() {
            const active = controller();
            if (metaFor(this) && !active?.internalCollapseDepth) {
                if (arguments[0] === true && this.flags?.collapsed) return true;
                active?.queuePocketUnfold(this, eventArgument(arguments));
                return false;
            }
            return previous.collapse.apply(this, arguments);
        };
    }

    node.onDblClick = function onNodePocketDoubleClick() {
        if (metaFor(this)) {
            controller()?.queuePocketUnfold(this, eventArgument(arguments));
            return true;
        }
        return previous.onDblClick?.apply(this, arguments);
    };

    node.onNodeTitleDblClick = function onNodePocketTitleDoubleClick() {
        if (metaFor(this)) {
            controller()?.queuePocketUnfold(this, eventArgument(arguments));
            return true;
        }
        return previous.onNodeTitleDblClick?.apply(this, arguments);
    };

    node.onDrawCollapsed = function onNodePocketDrawCollapsed() {
        const meta = normalizeMeta(this);
        if (meta) return meta.index > 0;
        return previous.onDrawCollapsed?.apply(this, arguments);
    };

    if (typeof previous.isPointInside === "function") {
        node.isPointInside = function onNodePocketPointInside() {
            const meta = normalizeMeta(this);
            if (meta?.index > 0) return false;
            return previous.isPointInside.apply(this, arguments);
        };
    }

    node.onMoved = function onNodePocketMoved() {
        const result = previous.onMoved?.apply(this, arguments);
        controller()?.schedulePocketSync(this);
        return result;
    };

    Object.defineProperty(node, HOOKS_KEY, {
        configurable: true,
        enumerable: false,
        value: previous,
    });
}


class NodePocketController {
    constructor(comfyApp) {
        this.app = comfyApp;
        this.activeGraph = null;
        this.pockets = new Map();
        this.restoringGraph = false;
        this.disposed = false;
        this.reconcileQueued = false;
        this.syncQueued = new Set();
        this.restoreEpoch = 0;
        this.restoreWatchdog = null;
        this.pendingUnfolds = new Set();
        this.pendingRenames = new Map();
        this.domRefreshQueued = false;
        this.internalCollapseDepth = 0;
        this.widgetStyleState = new WeakMap();
        this.widgetHiddenState = new WeakMap();
        this.graphRemovalListener = (event) => {
            const node = event?.detail?.node || event?.node || event?.detail;
            if (node) this.handleBeforeRemoved(node);
        };
    }

    dispose() {
        if (this.restoreWatchdog !== null) {
            globalThis.clearTimeout?.(this.restoreWatchdog);
            this.restoreWatchdog = null;
        }
        for (const pocket of this.pockets.values()) {
            this.syncPocket(pocket);
            for (const node of pocket.members) this.restoreWidgetElements(node);
        }
        this.pendingUnfolds.clear();
        this.pendingRenames.clear();
        const runtimeStyle = ensureStyleElement(RUNTIME_STYLE_ID);
        if (runtimeStyle) runtimeStyle.textContent = "";
        this.disposed = true;
        this.detachGraphListener(this.activeGraph);
    }

    isActive() {
        return !this.disposed && controller() === this;
    }

    currentGraph() {
        return this.app?.canvas?.graph || this.app?.graph || null;
    }

    currentCanvas() {
        return this.app?.canvas || null;
    }

    toast(severity, summary, detail) {
        const add = this.app?.extensionManager?.toast?.add;
        if (typeof add !== "function") return;
        add.call(this.app.extensionManager.toast, {
            severity,
            summary,
            detail,
            life: 2800,
        });
    }

    markDirty(nodes = []) {
        this.refreshRuntimeStyles();
        for (const node of nodes) node?.setDirtyCanvas?.(true, true);
        this.currentCanvas()?.setDirty?.(true, true);
        this.currentGraph()?.setDirtyCanvas?.(true, true);
    }

    withChange(operation) {
        const canvas = this.currentCanvas();
        const graph = this.currentGraph();
        const before = canvas?.emitBeforeChange;
        const after = canvas?.emitAfterChange;
        if (typeof before === "function") before.call(canvas);
        else graph?.beforeChange?.();
        try {
            return operation();
        } finally {
            this.markDirty();
            if (typeof after === "function") after.call(canvas);
            else {
                graph?.afterChange?.();
                graph?.change?.();
            }
        }
    }

    attachGraph(graph) {
        if (graph === this.activeGraph) return;
        if (this.activeGraph) {
            for (const pocket of this.pockets.values()) {
                this.syncPocket(pocket);
                for (const node of pocket.members) this.restoreWidgetElements(node);
            }
            this.detachGraphListener(this.activeGraph);
        }
        this.activeGraph = graph || null;
        this.pockets.clear();
        this.refreshRuntimeStyles();
        const events = graph?.events;
        events?.addEventListener?.("node:before-removed", this.graphRemovalListener);
    }

    detachGraphListener(graph) {
        graph?.events?.removeEventListener?.("node:before-removed", this.graphRemovalListener);
    }

    refreshRuntimeStyles() {
        const style = ensureStyleElement(RUNTIME_STYLE_ID);
        if (!style) return;
        const hiddenIds = new Set();
        const anchorIds = new Set();
        for (const pocket of this.pockets.values()) {
            if (pocket.graph !== this.activeGraph) continue;
            anchorIds.add(nodeId(pocket.anchor));
            for (const node of pocket.members) {
                const meta = normalizeMeta(node);
                if (meta?.index > 0) hiddenIds.add(nodeId(node));
            }
        }
        const hiddenRules = [...hiddenIds].map((id) => {
            const selector = cssString(id);
            return `.lg-node[data-node-id=${selector}][data-collapsed] {\n`
                + "    visibility: hidden !important;\n"
                + "    pointer-events: none !important;\n"
                + "}\n";
        });
        const anchorRules = [...anchorIds].map((id) => {
            const selector = cssString(id);
            return `.lg-node[data-node-id=${selector}][data-collapsed] .lg-node-header {\n`
                + "    user-select: none !important;\n"
                + "    -webkit-user-select: none !important;\n"
                + "}\n";
        });
        style.textContent = [...hiddenRules, ...anchorRules].join("");
    }

    schedulePocketDomRefresh() {
        if (this.domRefreshQueued || !this.pockets.size) return;
        this.domRefreshQueued = true;
        requestFrame(() => {
            this.domRefreshQueued = false;
            if (!this.isActive()) return;
            for (const pocket of this.pockets.values()) {
                for (const node of pocket.members) this.hideWidgetElements(node);
            }
        });
    }

    queuePocketUnfold(node, event = null) {
        const pocket = this.pocketForNode(node);
        if (!pocket) return false;
        consumeEvent(event);
        cancelNodeTitleEditors(pocket.members);
        if (this.pendingUnfolds.has(pocket.id)) return true;
        this.pendingUnfolds.add(pocket.id);
        requestFrame(() => {
            this.pendingUnfolds.delete(pocket.id);
            if (!this.isActive() || pocket.graph !== this.currentGraph()) return;
            const current = this.pockets.get(pocket.id);
            if (!current) return;
            const members = [...current.members];
            const foldedTitle = this.pocketTitle(current);
            const originalTitles = new Map(members.map((member) => {
                const meta = normalizeMeta(member);
                return [member, String(meta?.original?.title ?? member.title ?? member.type ?? "Node")];
            }));
            this.unfoldPocket(current);
            requestFrame(() => {
                cancelNodeTitleEditors(members);
                for (const member of members) {
                    if (String(member.title ?? "") === foldedTitle) {
                        member.title = originalTitles.get(member);
                        member.setDirtyCanvas?.(true, true);
                    }
                }
            });
        });
        return true;
    }

    setNodeCollapsed(node, collapsed) {
        if (!node.flags || typeof node.flags !== "object") node.flags = {};
        if (Boolean(node.flags.collapsed) !== Boolean(collapsed)
            && typeof node.collapse === "function") {
            this.internalCollapseDepth += 1;
            try {
                node.collapse(Boolean(collapsed));
            } finally {
                this.internalCollapseDepth -= 1;
            }
        }
        node.flags.collapsed = Boolean(collapsed);
    }

    selectedNodes() {
        const graph = this.currentGraph();
        return selectionNodes(this.currentCanvas(), graph);
    }

    selectOnly(node) {
        const canvas = this.currentCanvas();
        if (!canvas || !node) return;
        if (typeof canvas.selectNodes === "function") {
            try {
                canvas.selectNodes([node]);
                return;
            } catch {
                // Fall through to current and legacy selection containers.
            }
        }
        if (typeof canvas.deselectAllNodes === "function") canvas.deselectAllNodes();
        if (typeof canvas.selectNode === "function") {
            canvas.selectNode(node, false);
            return;
        }
        if (canvas.selectedItems?.clear && canvas.selectedItems?.add) {
            canvas.selectedItems.clear();
            canvas.selectedItems.add(node);
        }
        if (canvas.selected_nodes && typeof canvas.selected_nodes === "object") {
            for (const key of Object.keys(canvas.selected_nodes)) delete canvas.selected_nodes[key];
            canvas.selected_nodes[node.id] = node;
        }
    }

    foldableSelection() {
        const items = selectionItems(this.currentCanvas());
        const nodes = this.selectedNodes();
        return nodes.length >= 2
            && items.length === nodes.length
            && nodes.every((node) => !node.flags?.pinned)
            && nodes.every((node) => !metaFor(node));
    }

    foldSelection() {
        const graph = this.currentGraph();
        this.attachGraph(graph);
        const selectedItems = selectionItems(this.currentCanvas());
        const selected = this.selectedNodes();
        if (selected.length < 2) {
            this.toast("info", "Node Pocket", "Select at least two nodes first.");
            return null;
        }
        if (selected.some((node) => metaFor(node))) {
            this.toast("warn", "Node Pocket", "Unfold an existing pocket before making a new one.");
            return null;
        }
        if (selected.some((node) => node.flags?.pinned)) {
            this.toast("warn", "Node Pocket", "Unpin the selected nodes before folding them into a movable pocket.");
            return null;
        }
        if (selectedItems.length !== selected.length) {
            this.toast("warn", "Node Pocket", "Select nodes only; groups and other canvas items are not folded.");
            return null;
        }

        const order = new Map(graphNodes(graph).map((node, index) => [node, index]));
        selected.sort((left, right) => (order.get(left) || 0) - (order.get(right) || 0));
        const anchor = selected[selected.length - 1];
        const members = [anchor, ...selected.filter((node) => node !== anchor)];
        const originals = members.map((node) => captureOriginal(node));
        const pocketPos = [
            Math.min(...originals.map((original) => original.pos[0])),
            Math.min(...originals.map((original) => original.pos[1])),
        ];
        const pocketId = randomId();
        const label = "Node Pocket";
        const tone = TONES[0].id;

        const pocket = {
            id: pocketId,
            graph,
            members,
            anchor,
            label,
            tone,
        };

        this.withChange(() => {
            members.forEach((node, index) => {
                installNodeHooks(node);
                const properties = ensureProperties(node);
                properties[META_KEY] = {
                    version: META_VERSION,
                    pocketId,
                    index,
                    count: members.length,
                    label,
                    tone,
                    pocketPos: [...pocketPos],
                    original: originals[index],
                };
            });
            this.pockets.set(pocketId, pocket);
            this.applyPocket(pocket);
        });

        this.selectOnly(anchor);
        this.toast("success", "Pocketed", `${members.length} nodes now share one compact capsule.`);
        return pocket;
    }

    pocketForNode(node) {
        const meta = normalizeMeta(node);
        if (!meta) return null;
        let pocket = this.pockets.get(meta.pocketId) || null;
        if (pocket && (pocket.graph !== node?.graph || !pocket.members.includes(node))) {
            pocket = null;
        }
        if (!pocket && !this.restoringGraph && !this.reconcileQueued
            && node?.graph === this.currentGraph()) {
            this.reconcileGraph(node.graph);
            pocket = this.pockets.get(meta.pocketId) || null;
        }
        return pocket;
    }

    pocketForSelection() {
        const nodes = this.selectedNodes();
        if (!nodes.length) return null;
        const metadata = nodes.map((node) => normalizeMeta(node));
        if (metadata.some((meta) => !meta)) return null;
        const ids = new Set(metadata.map((meta) => meta.pocketId));
        if (ids.size !== 1) return null;
        return this.pocketForNode(nodes[0]);
    }

    externalCounts(pocket) {
        const memberIds = new Set(pocket.members.map((node) => nodeId(node)));
        const incoming = new Set();
        const outgoing = new Set();
        for (const node of pocket.members) {
            for (const input of node.inputs || []) {
                if (input?.link === null || input?.link === undefined) continue;
                const link = linkFrom(pocket.graph, input.link);
                if (link && !memberIds.has(nodeId(link.origin_id))) {
                    incoming.add(linkId(link, input.link));
                }
            }
            for (const output of node.outputs || []) {
                for (const reference of output?.links || []) {
                    const link = linkFrom(pocket.graph, reference);
                    if (link && !memberIds.has(nodeId(link.target_id))) {
                        outgoing.add(linkId(link, reference));
                    }
                }
            }
        }
        return { incoming: incoming.size, outgoing: outgoing.size };
    }

    pocketTitle(pocket) {
        const counts = this.externalCounts(pocket);
        return `▣ ${shortLabel(pocket.label)} · ${pocket.members.length}   ${counts.incoming}↦${counts.outgoing}`;
    }

    runtimePosition(meta) {
        return pair(meta.pocketPos);
    }

    applyPocket(pocket) {
        const anchorMeta = normalizeMeta(pocket.anchor);
        if (!anchorMeta) return;
        pocket.label = anchorMeta.label;
        pocket.tone = anchorMeta.tone;
        const tone = toneById(pocket.tone);
        const title = this.pocketTitle(pocket);
        for (const node of pocket.members) {
            const meta = normalizeMeta(node);
            if (!meta) continue;
            meta.label = pocket.label;
            meta.tone = pocket.tone;
            meta.count = pocket.members.length;
            meta.pocketPos = [...anchorMeta.pocketPos];
            this.setNodeCollapsed(node, true);
            setPair(node, "pos", this.runtimePosition(meta));
            setPair(node, "size", [POCKET_WIDTH, POCKET_HEIGHT]);
            node._collapsed_width = POCKET_WIDTH;
            node.resizable = false;
            node.title = title;
            node.color = tone.color;
            node.bgcolor = tone.bgcolor;
            try {
                Object.defineProperty(node, RUNTIME_KEY, {
                    configurable: true,
                    enumerable: false,
                    writable: true,
                    value: meta.pocketId,
                });
            } catch {
                node[RUNTIME_KEY] = meta.pocketId;
            }
            this.hideWidgetElements(node);
        }
        this.markDirty(pocket.members);
        requestFrame(() => {
            if (!this.isActive()) return;
            for (const node of pocket.members) {
                if (metaFor(node)) this.hideWidgetElements(node);
            }
        });
    }

    hideWidgetElements(node) {
        const discovery = widgetDiscovery(node);
        // Undo snapshots from the older shared-widget implementation after a
        // development-time reload, then use the host-specific override below.
        const hiddenStates = this.widgetHiddenState.get(node);
        if (hiddenStates) {
            for (const [widget, state] of hiddenStates) restoreWidgetState(widget, state);
            hiddenStates.clear();
            this.widgetHiddenState.delete(node);
        }

        const promotedElements = new Set();
        const store = findDomWidgetStore();
        const domStates = domWidgetStates(store);
        for (const widget of discovery.promoted) {
            if (widget?.element?.style) promotedElements.add(widget.element);
            if (!domStates || widget?.id === undefined || widget?.id === null) continue;
            const state = domStates.get(widget.id);
            if (!state || state.widget !== widget || state.positionOverride?.node !== node) continue;
            try {
                store.clearPositionOverride(widget.id);
                state.visible = false;
            } catch {
                // A late/unmounted store entry will be retried on the next refresh.
            }
        }

        let styleStates = this.widgetStyleState.get(node);
        if (!styleStates) {
            styleStates = new Map();
            this.widgetStyleState.set(node, styleStates);
        }
        const currentElements = new Set(
            widgetElements(node, discovery).filter((element) => !promotedElements.has(element)),
        );
        for (const [element, state] of styleStates) {
            if (currentElements.has(element)) continue;
            if (!promotedElements.has(element) && element?.isConnected !== false) continue;
            if (element?.style) {
                element.style.display = state.display;
                element.style.visibility = state.visibility;
                element.style.pointerEvents = state.pointerEvents;
            }
            styleStates.delete(element);
        }
        for (const element of currentElements) {
            if (!styleStates.has(element)) {
                styleStates.set(element, {
                    display: element.style.display,
                    visibility: element.style.visibility,
                    pointerEvents: element.style.pointerEvents,
                });
            }
            element.style.display = "none";
            element.style.visibility = "hidden";
            element.style.pointerEvents = "none";
        }
    }

    restoreWidgetElements(node) {
        const hiddenStates = this.widgetHiddenState.get(node);
        if (hiddenStates) {
            for (const [widget, state] of hiddenStates) restoreWidgetState(widget, state);
            hiddenStates.clear();
            this.widgetHiddenState.delete(node);
        }

        const states = this.widgetStyleState.get(node);
        if (!states) return;
        for (const [element, state] of states) {
            if (!element?.style) continue;
            element.style.display = state.display;
            element.style.visibility = state.visibility;
            element.style.pointerEvents = state.pointerEvents;
        }
        states.clear();
        this.widgetStyleState.delete(node);
    }

    syncPocket(pocket, movedNode = null) {
        if (!pocket?.anchor) return;
        const candidates = movedNode && pocket.members.includes(movedNode)
            ? [movedNode, ...pocket.members.filter((node) => node !== movedNode)]
            : pocket.members;
        let delta = null;
        for (const candidate of candidates) {
            const meta = normalizeMeta(candidate);
            if (!meta) continue;
            const expected = this.runtimePosition(meta);
            const current = pair(candidate.pos, expected);
            const candidateDelta = [
                current[0] - expected[0],
                current[1] - expected[1],
            ];
            if (Math.abs(candidateDelta[0]) >= 0.001 || Math.abs(candidateDelta[1]) >= 0.001) {
                delta = candidateDelta;
                break;
            }
        }
        if (!delta) return;
        for (const node of pocket.members) {
            const meta = normalizeMeta(node);
            if (!meta) continue;
            meta.original.pos[0] += delta[0];
            meta.original.pos[1] += delta[1];
            meta.pocketPos[0] += delta[0];
            meta.pocketPos[1] += delta[1];
        }
        this.applyPocket(pocket);
    }

    schedulePocketSync(node) {
        const meta = normalizeMeta(node);
        if (!meta || this.syncQueued.has(meta.pocketId)) return;
        this.syncQueued.add(meta.pocketId);
        queueMicrotask(() => {
            this.syncQueued.delete(meta.pocketId);
            if (!this.isActive()) return;
            const pocket = this.pockets.get(meta.pocketId);
            if (pocket) this.syncPocket(pocket, node);
        });
    }

    restoreNode(node, removeMetadata = true) {
        const rawMeta = metaFor(node);
        const meta = normalizeMeta(node);
        const original = meta?.original
            || (validOriginal(rawMeta?.original) ? rawMeta.original : null);
        if (!original) {
            if (node?.[RUNTIME_KEY]) {
                const currentSize = pair(node.size, [180, 80]);
                setPair(node, "size", [
                    Math.max(180, currentSize[0]),
                    Math.max(80, currentSize[1]),
                ]);
                this.setNodeCollapsed(node, false);
                const title = String(node.title || "");
                if (title === "·" || /^[▶!✓▣]\s/.test(title)) {
                    node.title = String(node.type || node.comfyClass || "Recovered Node");
                }
                try {
                    delete node._collapsed_width;
                    delete node.color;
                    delete node.bgcolor;
                    delete node.resizable;
                } catch {
                    // Geometry and collapse state are the essential safe recovery.
                    node.resizable = true;
                }
            }
            if (removeMetadata && node?.properties) delete node.properties[META_KEY];
            try {
                delete node[RUNTIME_KEY];
            } catch {
                node[RUNTIME_KEY] = null;
            }
            this.restoreWidgetElements(node);
            return;
        }
        setPair(node, "pos", original.pos);
        setPair(node, "size", original.size);
        node.title = original.title;
        const restoredCollapsed = Boolean(original.flags?.collapsed);
        this.setNodeCollapsed(node, restoredCollapsed);
        overwriteFlags(node, original.flags);
        restoreOwnValue(node, "color", original.color);
        restoreOwnValue(node, "bgcolor", original.bgcolor);
        restoreOwnValue(node, "_collapsed_width", original.collapsedWidth);
        restoreOwnValue(node, "resizable", original.resizable);
        try {
            delete node[RUNTIME_KEY];
        } catch {
            node[RUNTIME_KEY] = null;
        }
        this.restoreWidgetElements(node);
        if (removeMetadata) delete node.properties[META_KEY];
        node.setDirtyCanvas?.(true, true);
    }

    unfoldPocket(pocket, announce = true) {
        if (!pocket) return false;
        this.pendingUnfolds.delete(pocket.id);
        this.pendingRenames.delete(pocket.id);
        this.syncPocket(pocket);
        this.withChange(() => {
            for (const node of pocket.members) this.restoreNode(node, true);
            this.pockets.delete(pocket.id);
        });
        if (announce) this.toast("success", "Pocket opened", `${pocket.members.length} nodes restored.`);
        return true;
    }

    unfoldByNode(node) {
        return this.unfoldPocket(this.pocketForNode(node));
    }

    unfoldAll() {
        const pockets = [...this.pockets.values()];
        if (!pockets.length) return false;
        for (const pocket of pockets) this.syncPocket(pocket);
        this.withChange(() => {
            for (const pocket of pockets) {
                for (const node of pocket.members) this.restoreNode(node, true);
            }
            this.pockets.clear();
            this.pendingUnfolds.clear();
            this.pendingRenames.clear();
        });
        this.toast("success", "All pockets opened", `${pockets.length} pocket${pockets.length === 1 ? "" : "s"} restored.`);
        return true;
    }

    async askForLabel(current) {
        const prompt = this.app?.extensionManager?.dialog?.prompt;
        if (typeof prompt === "function") {
            try {
                return await prompt.call(this.app.extensionManager.dialog, {
                    title: "Rename Node Pocket",
                    message: "Choose a short label for this pocket.",
                    defaultValue: current,
                });
            } catch {
                // Browser prompt remains a compatibility fallback for older frontends.
            }
        }
        if (typeof globalThis.prompt === "function") {
            return globalThis.prompt("Rename Node Pocket", current);
        }
        return null;
    }

    async renamePocket(pocket) {
        if (!pocket) return false;
        const request = Symbol(pocket.id);
        this.pendingRenames.set(pocket.id, request);
        const value = await this.askForLabel(pocket.label);
        if (this.pendingRenames.get(pocket.id) !== request) return false;
        this.pendingRenames.delete(pocket.id);
        if (value === null || value === undefined) return false;
        if (!this.isActive() || pocket.graph !== this.currentGraph()
            || this.pockets.get(pocket.id) !== pocket) {
            return false;
        }
        const label = cleanLabel(value);
        this.withChange(() => {
            pocket.label = label;
            for (const node of pocket.members) {
                const meta = normalizeMeta(node);
                if (meta) meta.label = label;
            }
            this.applyPocket(pocket);
        });
        return true;
    }

    renameByNode(node) {
        return this.renamePocket(this.pocketForNode(node));
    }

    cycleTone(pocket) {
        if (!pocket) return false;
        const index = Math.max(0, TONES.findIndex((tone) => tone.id === pocket.tone));
        const tone = TONES[(index + 1) % TONES.length].id;
        this.withChange(() => {
            pocket.tone = tone;
            for (const node of pocket.members) {
                const meta = normalizeMeta(node);
                if (meta) meta.tone = tone;
            }
            this.applyPocket(pocket);
        });
        return true;
    }

    cycleToneByNode(node) {
        return this.cycleTone(this.pocketForNode(node));
    }

    copyPocket(pocket) {
        const canvas = this.currentCanvas();
        if (!pocket || typeof canvas?.copyToClipboard !== "function") {
            this.toast("warn", "Pocket copy unavailable", "This ComfyUI frontend does not expose pocket-safe copy.");
            return false;
        }
        if (pocket.members.some((node) => node?.clonable === false)) {
            this.toast(
                "warn",
                "Pocket copy blocked",
                "One or more contained nodes do not allow cloning. Unfold the pocket before copying them.",
            );
            return false;
        }
        this.syncPocket(pocket);
        const copyId = randomId();
        const previousIds = [];
        const memberSet = new Set(pocket.members);
        const copyOrder = graphNodes(pocket.graph).filter((node) => memberSet.has(node));
        const copyItems = copyOrder.length === pocket.members.length ? copyOrder : pocket.members;
        const storage = globalThis.localStorage;
        let previousClipboard = null;
        let canRestoreClipboard = false;
        let restoreSelection = null;
        const restorePreviousClipboard = () => {
            try {
                if (!canRestoreClipboard || typeof storage?.setItem !== "function") return;
                if (previousClipboard === null && typeof storage?.removeItem === "function") {
                    storage.removeItem(LITEGRAPH_CLIPBOARD_KEY);
                } else if (previousClipboard !== null) {
                    storage.setItem(LITEGRAPH_CLIPBOARD_KEY, previousClipboard);
                }
            } catch {
                // The caller still reports a blocked copy when browser storage is locked.
            }
        };
        try {
            if (typeof storage?.getItem === "function") {
                previousClipboard = storage.getItem(LITEGRAPH_CLIPBOARD_KEY);
                canRestoreClipboard = true;
            }
        } catch {
            // Copy still works in privacy modes where localStorage cannot be read here.
        }
        try {
            for (const node of pocket.members) {
                const meta = normalizeMeta(node);
                previousIds.push(meta?.pocketId || null);
                if (meta) meta.pocketId = copyId;
            }
            // Preserve graph draw order so the anchor remains the front card after paste.
            // Current ComfyUI serializes canvas.selectedItems when called without arguments.
            // Staging the complete Pocket also supports wrappers that ignore an explicit item list.
            restoreSelection = stageCanvasSelection(canvas, copyItems);
            let copied = null;
            const document = globalThis.document;
            if (restoreSelection && typeof document?.execCommand === "function") {
                // ComfyUI's document-level copy handler mirrors LiteGraph's payload into the
                // operating-system clipboard. A direct canvas copy updates localStorage only,
                // so Ctrl+V could otherwise paste an older system clipboard payload.
                document.execCommand("copy");
            } else {
                copied = restoreSelection
                    ? canvas.copyToClipboard()
                    : canvas.copyToClipboard(copyItems);
            }
            let payload = null;
            if (canRestoreClipboard) {
                try {
                    payload = parseClipboardPayload(storage.getItem(LITEGRAPH_CLIPBOARD_KEY));
                } catch {
                    // Fall back to the native return value below.
                }
            }
            if (!payload) payload = parseClipboardPayload(copied);
            if (!isCompletePocketClipboard(payload, copyId, pocket.members.length)) {
                restorePreviousClipboard();
                this.toast(
                    "warn",
                    "Pocket copy blocked",
                    "The complete Pocket could not be verified, so a partial or stale clipboard was not accepted.",
                );
                return false;
            }
            this.toast("success", "Pocket copied", `${pocket.members.length} nodes copied as an independent pocket.`);
            return true;
        } catch (error) {
            restorePreviousClipboard();
            this.toast("error", "Pocket copy failed", String(error?.message || error || "Unknown error"));
            return false;
        } finally {
            restoreSelection?.();
            pocket.members.forEach((node, index) => {
                const meta = normalizeMeta(node);
                if (meta && previousIds[index]) meta.pocketId = previousIds[index];
            });
        }
    }

    copyByNode(node) {
        return this.copyPocket(this.pocketForNode(node));
    }

    openMember(pocket, node) {
        if (!pocket || !node) return;
        this.unfoldPocket(pocket, false);
        this.selectOnly(node);
    }

    prepareSerializedNode(node, data) {
        const meta = normalizeMeta(node);
        if (!meta || !data || typeof data !== "object") return;
        const pocket = this.pockets.get(meta.pocketId);
        if (pocket) this.syncPocket(pocket);
        const currentMeta = normalizeMeta(node);
        if (!currentMeta) return;
        const original = currentMeta.original;
        data.pos = [...original.pos];
        data.size = [...original.size];
        data.title = original.title;
        data.flags = clone(original.flags);
        setSerializedOwn(data, "color", original.color);
        setSerializedOwn(data, "bgcolor", original.bgcolor);
        setSerializedOwn(data, "_collapsed_width", original.collapsedWidth);
        setSerializedOwn(data, "resizable", original.resizable);
        if (!data.properties || typeof data.properties !== "object") {
            data.properties = clone(node.properties || {});
        }
        data.properties[META_KEY] = clone(currentMeta);
    }

    captureExpandedState(node, meta) {
        const previousPos = pair(meta.original.pos);
        const configuredOriginal = captureOriginal(node);
        const delta = [
            configuredOriginal.pos[0] - previousPos[0],
            configuredOriginal.pos[1] - previousPos[1],
        ];
        meta.original = configuredOriginal;
        meta.pocketPos[0] += delta[0];
        meta.pocketPos[1] += delta[1];
    }

    handleConfiguredNode(node, configuredData = null) {
        installNodeHooks(node);
        const meta = normalizeMeta(node);
        if (!meta) return;
        const knownPocket = this.pockets.get(meta.pocketId);
        const knownRuntimeMember = knownPocket?.members.includes(node);
        const carriesPocketMetadata = Boolean(configuredData?.properties?.[META_KEY]);
        if (carriesPocketMetadata || !knownRuntimeMember) {
            this.captureExpandedState(node, meta);
        }
        if (!this.restoringGraph) this.scheduleReconcile();
    }

    handleLoadedNode(node) {
        installNodeHooks(node);
        if (!this.restoringGraph) this.scheduleReconcile();
    }

    handleBeforeRemoved(node) {
        const meta = normalizeMeta(node);
        if (!meta) return;
        let pocket = this.pockets.get(meta.pocketId);
        if (pocket && (pocket.graph !== node?.graph || !pocket.members.includes(node))) {
            pocket = null;
        }
        if (!pocket) {
            const siblings = graphNodes(node?.graph).filter(
                (candidate) => normalizeMeta(candidate)?.pocketId === meta.pocketId,
            );
            for (const sibling of siblings.length ? siblings : [node]) {
                this.restoreNode(sibling, true);
            }
            return;
        }
        this.syncPocket(pocket);
        this.pendingUnfolds.delete(pocket.id);
        this.pendingRenames.delete(pocket.id);
        for (const member of pocket.members) this.restoreNode(member, true);
        this.pockets.delete(pocket.id);
        this.markDirty(pocket.members);
    }

    handleNodeRemoved(node) {
        if (metaFor(node)) this.handleBeforeRemoved(node);
    }

    scheduleReconcile() {
        if (this.reconcileQueued) return;
        this.reconcileQueued = true;
        queueMicrotask(() => {
            requestFrame(() => {
                this.reconcileQueued = false;
                if (!this.isActive()) return;
                if (this.restoringGraph) return;
                this.reconcileGraph(this.currentGraph());
            });
        });
    }

    partitionGroup(nodes) {
        const byPosition = new Map();
        for (const node of nodes) {
            const meta = normalizeMeta(node);
            if (!meta) continue;
            const x = Math.round(meta.pocketPos[0] * 1000) / 1000;
            const y = Math.round(meta.pocketPos[1] * 1000) / 1000;
            const key = `${x}:${y}:${meta.count}`;
            const list = byPosition.get(key) || [];
            list.push(node);
            byPosition.set(key, list);
        }

        const instances = [];
        for (const cluster of byPosition.values()) {
            const buckets = [];
            for (const node of cluster) {
                const meta = normalizeMeta(node);
                let bucket = buckets.find((candidate) => (
                    candidate.length < meta.count
                    && !candidate.some((member) => normalizeMeta(member)?.index === meta.index)
                ));
                if (!bucket) {
                    bucket = [];
                    buckets.push(bucket);
                }
                bucket.push(node);
            }
            instances.push(...buckets);
        }
        return instances;
    }

    validInstance(nodes) {
        if (!nodes.length) return false;
        const first = normalizeMeta(nodes[0]);
        if (!first || nodes.length !== first.count) return false;
        const indexes = new Set(nodes.map((node) => normalizeMeta(node)?.index));
        if (indexes.size !== first.count) return false;
        for (let index = 0; index < first.count; index += 1) {
            if (!indexes.has(index)) return false;
        }
        return true;
    }

    reconcileGraph(graph) {
        if (!graph) return;
        const knownRuntimeMembers = new Set(
            [...this.pockets.values()].flatMap((pocket) => pocket.members),
        );
        if (graph === this.activeGraph) {
            for (const pocket of this.pockets.values()) this.syncPocket(pocket);
        }
        this.attachGraph(graph);
        this.pockets.clear();

        const grouped = new Map();
        const invalid = [];
        for (const node of graphNodes(graph)) {
            installNodeHooks(node);
            const raw = metaFor(node);
            if (!raw) continue;
            const meta = normalizeMeta(node);
            if (!meta) {
                invalid.push(node);
                continue;
            }
            // Clipboard paste applies its offset after node.configure/onConfigure.
            // Re-read the expanded node here, after that offset, before folding it.
            if (!knownRuntimeMembers.has(node) && node[RUNTIME_KEY] !== meta.pocketId) {
                this.captureExpandedState(node, meta);
            }
            const members = grouped.get(meta.pocketId) || [];
            members.push(node);
            grouped.set(meta.pocketId, members);
        }

        for (const node of invalid) this.restoreNode(node, true);

        const claimedIds = new Set();
        for (const [sourceId, candidates] of grouped) {
            const instances = this.partitionGroup(candidates);
            for (const instance of instances) {
                if (!this.validInstance(instance)) {
                    for (const node of instance) this.restoreNode(node, true);
                    continue;
                }
                instance.sort((left, right) => normalizeMeta(left).index - normalizeMeta(right).index);
                let pocketId = sourceId;
                if (claimedIds.has(pocketId)) {
                    pocketId = randomId();
                    for (const node of instance) normalizeMeta(node).pocketId = pocketId;
                }
                claimedIds.add(pocketId);
                const anchor = instance[0];
                const anchorMeta = normalizeMeta(anchor);
                const pocket = {
                    id: pocketId,
                    graph,
                    members: instance,
                    anchor,
                    label: anchorMeta.label,
                    tone: anchorMeta.tone,
                };
                this.pockets.set(pocketId, pocket);
                this.applyPocket(pocket);
            }
        }
        this.markDirty();
    }

    beforeConfigureGraph() {
        if (this.activeGraph) {
            for (const pocket of this.pockets.values()) this.syncPocket(pocket);
        }
        this.restoringGraph = true;
        const epoch = ++this.restoreEpoch;
        if (this.restoreWatchdog !== null) globalThis.clearTimeout?.(this.restoreWatchdog);
        this.restoreWatchdog = globalThis.setTimeout?.(() => {
            if (!this.isActive() || !this.restoringGraph || this.restoreEpoch !== epoch) return;
            this.restoringGraph = false;
            this.restoreWatchdog = null;
            this.scheduleReconcile();
        }, 2000) ?? null;
    }

    afterConfigureGraph() {
        this.restoreEpoch += 1;
        if (this.restoreWatchdog !== null) {
            globalThis.clearTimeout?.(this.restoreWatchdog);
            this.restoreWatchdog = null;
        }
        this.restoringGraph = false;
        this.reconcileGraph(this.currentGraph());
    }

    handleNodeCreated(node) {
        installNodeHooks(node);
        if (!this.restoringGraph && metaFor(node)) this.scheduleReconcile();
    }

    // Compatibility no-ops for development-time upgrades from the early build
    // that registered execution listeners. A full browser reload removes those
    // old listeners; until then they must not throw or mutate a different tab.
    handleExecutionStart() {}
    handleExecuting() {}
    handleExecutionError() {}
    handleExecutionEnd() {}

    menuForNode(node) {
        const pocket = this.pocketForNode(node);
        if (!pocket) {
            if (!this.foldableSelection()) return [];
            return [
                null,
                { content: "Pocket selected nodes", callback: () => this.foldSelection() },
            ];
        }
        const contentOptions = pocket.members.slice(0, 12).map((member) => ({
            content: normalizeMeta(member)?.original?.title || member.type || "Node",
            callback: () => this.openMember(pocket, member),
        }));
        if (pocket.members.length > 12) {
            contentOptions.push({ content: `…and ${pocket.members.length - 12} more`, disabled: true });
        }
        return [
            null,
            { content: "Unfold Node Pocket", callback: () => this.unfoldPocket(pocket) },
            { content: "Rename Node Pocket", callback: () => this.renamePocket(pocket) },
            { content: "Copy Node Pocket", callback: () => this.copyPocket(pocket) },
            { content: "Cycle pocket accent", callback: () => this.cycleTone(pocket) },
            { content: "Pocket contents", submenu: { options: contentOptions } },
        ];
    }

    canvasMenu() {
        if (!this.pockets.size) return [];
        return [
            null,
            {
                content: "Node Pocket",
                submenu: {
                    options: [
                        { content: `Unfold all pockets (${this.pockets.size})`, callback: () => this.unfoldAll() },
                    ],
                },
            },
        ];
    }

    selectionCommands(selectedItem) {
        const selected = this.selectedNodes();
        const metadata = selected.map((node) => normalizeMeta(node));
        if ((metaFor(selectedItem) || metadata.some(Boolean))
            && metadata.length > 0
            && metadata.every((meta) => meta && meta.pocketId === metadata[0].pocketId)) {
            return [COMMANDS.unfold, COMMANDS.rename, COMMANDS.copy, COMMANDS.tone];
        }
        return this.foldableSelection() ? [COMMANDS.fold] : [];
    }
}


function installKeyboardShortcuts() {
    if (globalThis[KEY_EVENTS_KEY] || !globalThis.document?.addEventListener) return;
    const handler = (event) => {
        if (!(event?.ctrlKey || event?.metaKey) || event?.altKey
            || String(event?.key || "").toLowerCase() !== "c") return;
        const target = event.target;
        const tagName = String(target?.tagName || "").toLowerCase();
        if (target?.isContentEditable || tagName === "input"
            || tagName === "textarea" || tagName === "select") return;
        const active = controller();
        const selected = active?.selectedNodes() || [];
        if (!selected.some((node) => metaFor(node))) return;
        event.preventDefault?.();
        event.stopImmediatePropagation?.();
        const pocket = active.pocketForSelection();
        if (pocket) active.copyPocket(pocket);
        else active.toast("warn", "Node Pocket", "Copy one complete pocket at a time.");
    };
    globalThis.document.addEventListener("keydown", handler, true);
    globalThis[KEY_EVENTS_KEY] = handler;
}


function installPointerSync() {
    if (globalThis[POINTER_EVENTS_KEY] || !globalThis.document?.addEventListener) return;
    const handler = (event) => {
        if ((Number(event?.buttons) & 1) !== 1) return;
        const active = controller();
        const selected = active?.selectedNodes() || [];
        const pocket = active?.pocketForSelection();
        if (pocket) active.schedulePocketSync(selected[0] || pocket.anchor);
    };
    // Bubble phase runs after LiteGraph updates the dragged card position.
    globalThis.document.addEventListener("pointermove", handler);
    globalThis.document.addEventListener("mousemove", handler);
    globalThis[POINTER_EVENTS_KEY] = handler;
}


function installUiSupport() {
    ensureStyleElement(BASE_STYLE_ID, BASE_STYLE);
    const document = globalThis.document;
    if (!document?.addEventListener) return;
    const previous = globalThis[UI_EVENTS_KEY];
    if (previous) {
        document.removeEventListener?.("pointerover", previous.hoverHandler, true);
        const oldDoubleClickTargets = previous.doubleClickTargets || [document];
        for (const target of oldDoubleClickTargets) {
            target?.removeEventListener?.("dblclick", previous.doubleClickHandler, true);
            target?.removeEventListener?.("selectstart", previous.selectStartHandler, true);
            target?.removeEventListener?.("litegraph:canvas", previous.canvasDoubleClickHandler, true);
        }
        previous.observer?.disconnect?.();
    }

    const hoverHandler = (event) => {
        const action = toolbarAction(event?.target);
        if (!action) return;
        action.button.title = action.label;
        action.button.setAttribute?.("aria-label", action.label);
    };
    const doubleClickHandler = (event) => {
        const active = controller();
        const node = pocketNodeFromEvent(active, event);
        if (node) active.queuePocketUnfold(node, event);
    };
    const selectStartHandler = (event) => {
        const active = controller();
        if (pocketNodeFromEvent(active, event)) consumeEvent(event);
    };
    const canvasDoubleClickHandler = (event) => {
        const detail = event?.detail;
        if (detail?.subType !== "node-double-click") return;
        const active = controller();
        const node = detail.node || detail.target || event?.node || event?.target;
        if (!active?.pocketForNode(node)) return;
        consumeEvent(event);
        consumeEvent(detail.originalEvent);
        active.queuePocketUnfold(node, detail.originalEvent || event);
    };
    const doubleClickTargets = [];
    for (const target of [globalThis.window, document]) {
        if (!target?.addEventListener || doubleClickTargets.includes(target)) continue;
        doubleClickTargets.push(target);
    }
    const observer = typeof globalThis.MutationObserver === "function"
        ? new globalThis.MutationObserver((records) => {
            for (const record of records) {
                for (const added of record.addedNodes || []) decorateToolbar(added);
            }
            controller()?.schedulePocketDomRefresh();
        })
        : null;

    document.addEventListener("pointerover", hoverHandler, true);
    for (const target of doubleClickTargets) {
        target.addEventListener("dblclick", doubleClickHandler, true);
        target.addEventListener("selectstart", selectStartHandler, true);
        target.addEventListener("litegraph:canvas", canvasDoubleClickHandler, true);
    }
    decorateToolbar(document);
    observer?.observe?.(document.body || document.documentElement, { childList: true, subtree: true });
    globalThis[UI_EVENTS_KEY] = {
        hoverHandler,
        doubleClickHandler,
        selectStartHandler,
        canvasDoubleClickHandler,
        doubleClickTargets,
        observer,
    };
}


const existingController = globalThis[SINGLETON_KEY];
if (existingController && typeof existingController === "object") {
    // Keep graph listeners and DOM style baselines alive across development-time
    // module re-evaluation; the already registered hooks resolve this singleton.
    Object.setPrototypeOf(existingController, NodePocketController.prototype);
    existingController.app = app;
    existingController.disposed = false;
    existingController.restoreEpoch = Number(existingController.restoreEpoch) || 0;
    existingController.restoreWatchdog ??= null;
    existingController.pendingUnfolds ??= new Set();
    existingController.pendingRenames ??= new Map();
    existingController.domRefreshQueued = false;
    existingController.internalCollapseDepth = 0;
    existingController.widgetStyleState ??= new WeakMap();
    existingController.widgetHiddenState ??= new WeakMap();
    globalThis[SINGLETON_KEY] = existingController;
} else {
    globalThis[SINGLETON_KEY] = new NodePocketController(app);
}
installKeyboardShortcuts();
installPointerSync();
installUiSupport();


const extensionDefinition = {
    name: EXTENSION_NAME,

    commands: [
        {
            id: COMMANDS.fold,
            label: "Pocket selected nodes",
            tooltip: "Pocket selected nodes",
            icon: "pi pi-box awiw-pocket-action-icon awiw-pocket-fold-icon",
            function: () => controller()?.foldSelection(),
        },
        {
            id: COMMANDS.unfold,
            label: "Unfold Node Pocket",
            tooltip: "Unfold Node Pocket",
            icon: "pi pi-expand awiw-pocket-action-icon awiw-pocket-unfold-icon",
            function: () => {
                const active = controller();
                const pocket = active?.pocketForSelection();
                if (pocket) active.unfoldPocket(pocket);
            },
        },
        {
            id: COMMANDS.rename,
            label: "Rename Node Pocket",
            tooltip: "Rename Node Pocket",
            icon: "pi pi-pencil awiw-pocket-action-icon awiw-pocket-rename-icon",
            function: () => {
                const active = controller();
                const pocket = active?.pocketForSelection();
                if (pocket) active.renamePocket(pocket);
            },
        },
        {
            id: COMMANDS.copy,
            label: "Copy Node Pocket",
            tooltip: "Copy Node Pocket",
            icon: "pi pi-copy awiw-pocket-action-icon awiw-pocket-copy-icon",
            function: () => {
                const active = controller();
                const pocket = active?.pocketForSelection();
                if (pocket) active.copyPocket(pocket);
            },
        },
        {
            id: COMMANDS.tone,
            label: "Cycle pocket accent",
            tooltip: "Cycle pocket accent",
            icon: "pi pi-palette awiw-pocket-action-icon awiw-pocket-tone-icon",
            function: () => {
                const active = controller();
                const pocket = active?.pocketForSelection();
                if (pocket) active.cycleTone(pocket);
            },
        },
    ],

    getSelectionToolboxCommands(selectedItem) {
        return controller()?.selectionCommands(selectedItem) || [];
    },

    getNodeMenuItems(node) {
        return controller()?.menuForNode(node) || [];
    },

    getCanvasMenuItems() {
        return controller()?.canvasMenu() || [];
    },

    init() {
        controller()?.attachGraph(controller()?.currentGraph());
    },

    setup() {
        const active = controller();
        active?.attachGraph(active.currentGraph());
        active?.reconcileGraph(active.currentGraph());
    },

    beforeConfigureGraph() {
        controller()?.beforeConfigureGraph();
    },

    afterConfigureGraph() {
        controller()?.afterConfigureGraph();
    },

    nodeCreated(node) {
        controller()?.handleNodeCreated(node);
    },

    loadedGraphNode(node) {
        controller()?.handleLoadedNode(node);
    },
};

try {
    app.registerExtension(extensionDefinition);
} catch (error) {
    const message = String(error?.message || error || "");
    if (!/already|duplicate|registered/i.test(message)) throw error;
}

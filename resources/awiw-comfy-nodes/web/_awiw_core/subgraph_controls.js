import { ensureNativeWidgetOptions } from "./dom.js";


export const SUBGRAPH_CONTROL_MARKER_KEY = "_awiwSubgraphControl";


function hasOwn(target, key) {
    return Object.prototype.hasOwnProperty.call(target, key);
}


function preserveNativeContract(marker, widget) {
    if (!hasOwn(marker, "originalType")) marker.originalType = widget.type;
    if (!hasOwn(marker, "originalDraw")) marker.originalDraw = widget.draw;
    if (!hasOwn(marker, "originalComputeSize")) {
        marker.originalComputeSize = widget.computeSize;
    }
    if (!hasOwn(marker, "originalComputeLayoutSize")) {
        marker.originalComputeLayoutSize = widget.computeLayoutSize;
    }
}


function restoreNativeContract(marker, widget) {
    widget.type = marker.originalType;
    widget.draw = marker.originalDraw;
    widget.computeSize = marker.originalComputeSize;
    widget.computeLayoutSize = marker.originalComputeLayoutSize;
    // The source node keeps its compact DOM replacement. ComfyUI's promoted
    // widget view receives the preserved native contract and the bridge makes
    // only that view visible on the host subgraph.
    widget.hidden = true;
    ensureNativeWidgetOptions(widget).hidden = true;
}


function createMarker(widget) {
    const marker = {};
    preserveNativeContract(marker, widget);
    marker.controller = null;
    marker.notifyHandler = null;
    marker.notify = function (value, ...args) {
        const handler = this.notifyHandler;
        if (typeof handler !== "function") return undefined;
        return handler.call(this, value, this.controller, ...args);
    };
    return marker;
}


// Register one hidden native widget as a supported ComfyUI subgraph control.
// This helper intentionally does not promote anything itself. It preserves the
// native renderer/options for Show Input, while AWIWSubgraphBridge reconciles
// the promoted view and forwards edits back through marker.notify().
export function exposeSubgraphControl(widget, {
    name = widget?.name,
    controller = null,
    notify = null,
} = {}) {
    if (!widget) return null;
    ensureNativeWidgetOptions(widget);

    const existing = widget[SUBGRAPH_CONTROL_MARKER_KEY];
    const marker = existing && typeof existing === "object"
        ? existing
        : createMarker(widget);
    preserveNativeContract(marker, widget);

    // Always install the shared dispatcher. Re-registering after a controller
    // remount must use the newest controller and callback rather than a closure
    // captured by the controller that originally created the widget.
    marker.notify = function (value, ...args) {
        const handler = this.notifyHandler;
        if (typeof handler !== "function") return undefined;
        return handler.call(this, value, this.controller, ...args);
    };
    marker.name = name;
    marker.controller = controller;
    marker.notifyHandler = notify;

    Object.defineProperty(widget, SUBGRAPH_CONTROL_MARKER_KEY, {
        configurable: true,
        enumerable: false,
        writable: false,
        value: marker,
    });
    restoreNativeContract(marker, widget);
    globalThis.__AWIWSubgraphBridge?.scheduleSweep?.();
    return marker;
}

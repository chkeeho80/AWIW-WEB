export function element(tagName, className, text) {
    const item = document.createElement(tagName);
    if (className) item.className = className;
    if (text !== undefined) item.textContent = text;
    return item;
}


export function installStyleOnce(styleId, cssText) {
    if (typeof document === "undefined" || document.getElementById(styleId)) return;
    const style = document.createElement("style");
    style.id = styleId;
    style.textContent = cssText;
    document.head.appendChild(style);
}


const hiddenWidgetDraw = () => {};
const hiddenWidgetSize = () => [0, -4];
const hiddenWidgetLayout = () => ({ minHeight: 0, maxHeight: 0, minWidth: 0 });
const nativeWidgetHiddenStates = new WeakMap();


function captureOwnProperty(target, name) {
    if (!target || (typeof target !== "object" && typeof target !== "function")) {
        return { hadOwn: false, descriptor: null };
    }
    return {
        hadOwn: Object.prototype.hasOwnProperty.call(target, name),
        descriptor: Object.getOwnPropertyDescriptor(target, name) ?? null,
    };
}


function restoreOwnProperty(target, name, snapshot) {
    if (!target || !snapshot) return;
    try {
        if (snapshot.hadOwn && snapshot.descriptor) {
            Object.defineProperty(target, name, snapshot.descriptor);
        } else {
            delete target[name];
        }
    } catch {
        if (snapshot.hadOwn && snapshot.descriptor && "value" in snapshot.descriptor) {
            try { target[name] = snapshot.descriptor.value; } catch { /* host property is immutable */ }
        }
    }
}


function nativeWidgetState(widget, nativeTypeKey, create = false) {
    let states = nativeWidgetHiddenStates.get(widget);
    if (!states && create) {
        states = new Map();
        nativeWidgetHiddenStates.set(widget, states);
    }
    if (!states) return null;
    let state = states.get(nativeTypeKey);
    if (!state && create) {
        const originalOptions = widget.options && typeof widget.options === "object"
            ? widget.options
            : null;
        state = {
            properties: new Map(
                ["type", "hidden", "draw", "computeSize", "computeLayoutSize", nativeTypeKey]
                    .map((name) => [name, captureOwnProperty(widget, name)]),
            ),
            optionsHidden: captureOwnProperty(originalOptions, "hidden"),
        };
        states.set(nativeTypeKey, state);
    }
    return state ?? null;
}


export function ensureNativeWidgetOptions(widget) {
    if (!widget) return {};
    if (!widget.options || typeof widget.options !== "object") widget.options = {};
    return widget.options;
}


export function hideNativeWidget(widget, nativeTypeKey = "_awiwNativeWidgetType") {
    if (!widget) return widget;
    nativeWidgetState(widget, nativeTypeKey, true);
    const options = ensureNativeWidgetOptions(widget);
    // Never change a native widget to the synthetic `hidden` type.  ComfyUI's
    // subgraph promotion and tab restore paths keep references to the native
    // widget and may read type-specific options such as `step2` later.
    if (widget[nativeTypeKey] === undefined) widget[nativeTypeKey] = widget.type;
    else widget.type = widget[nativeTypeKey];
    widget.hidden = true;
    // Nodes 2.0 uses the option contract and intentionally ignores the legacy
    // top-level `hidden` marker.  Keep both so the same controller works in
    // Classic LiteGraph and Nodes 2.0.
    options.hidden = true;
    widget.draw = hiddenWidgetDraw;
    widget.computeSize = hiddenWidgetSize;
    widget.computeLayoutSize = hiddenWidgetLayout;
    return widget;
}


export function restoreNativeWidget(widget, nativeTypeKey = "_awiwNativeWidgetType") {
    if (!widget) return widget;
    const states = nativeWidgetHiddenStates.get(widget);
    const state = states?.get(nativeTypeKey);
    if (!state) return widget;

    for (const [name, snapshot] of state.properties) {
        restoreOwnProperty(widget, name, snapshot);
    }
    const options = ensureNativeWidgetOptions(widget);
    restoreOwnProperty(options, "hidden", state.optionsHidden);

    states.delete(nativeTypeKey);
    if (!states.size) nativeWidgetHiddenStates.delete(widget);
    return widget;
}


export function setNativeWidgetValue(
    widget,
    value,
    { node = null, canvas = null, invokeCallback = true } = {},
) {
    if (!widget) return false;
    ensureNativeWidgetOptions(widget);
    const changed = !Object.is(widget.value, value);
    widget.value = value;
    if (changed && invokeCallback) widget.callback?.call(widget, value, canvas, node);
    return changed;
}

export function element(tagName, className, text) {
    const item = document.createElement(tagName);
    if (className) item.className = className;
    if (text !== undefined) item.textContent = text;
    return item;
}


export function booleanValue(value) {
    if (value === true || value === 1) return true;
    if (typeof value !== "string") return false;
    const normalized = value.trim().toLowerCase();
    return normalized === "true" || normalized === "1";
}


export function installStyleOnce(styleId, cssText) {
    if (typeof document === "undefined" || document.getElementById(styleId)) return;
    const style = document.createElement("style");
    style.id = styleId;
    style.textContent = cssText;
    document.head.appendChild(style);
}


// Updating the data of an existing text node avoids a childList mutation.
// This matters for fast clocks inside a body-wide MutationObserver: replacing
// `element.textContent` every frame would wake unrelated menu observers.
export function setElementText(target, value) {
    if (!target) return target;
    const text = String(value ?? "");
    const first = target.firstChild;
    const onlyTextChild = first?.nodeType === 3
        && (!target.childNodes || target.childNodes.length === 1);
    if (onlyTextChild) {
        if (first.nodeValue !== text) first.nodeValue = text;
    } else if (target.textContent !== text) {
        target.textContent = text;
    }
    return target;
}


// Shared, opt-in header chrome for DOM-backed nodes.  The helper only creates
// DOM and installs scoped CSS; it deliberately owns no ComfyUI node hooks,
// observers, timers, or sizing callbacks.  Panel lifecycle and height remain
// under each node controller's existing contract.
export const DOM_PANEL_HEADER_STYLE_ID = "awiw-dom-panel-header-style";
export const DOM_PANEL_HEADER_ICON_SIZE = 28;
export const DOM_PANEL_HEADER_ACCENT_PROPERTY = "--awiw-panel-header-accent";
export const DOM_PANEL_HEADER_CSS = `
    .awiw-dom-panel-header {
        --awiw-panel-header-accent: var(--awiw-accent, #78d8d2);
        --awiw-panel-header-title: var(--awiw-text, #f1f5f5);
        --awiw-panel-header-muted: var(--awiw-muted, #929da0);
        box-sizing: border-box;
        display: flex;
        align-items: center;
        width: 100%;
        min-width: 0;
        min-height: ${DOM_PANEL_HEADER_ICON_SIZE}px;
        margin: 0 0 7px;
        gap: 8px;
        color: var(--awiw-panel-header-title);
        font-family: inherit;
        line-height: 1;
    }
    .awiw-dom-panel-header *,
    .awiw-dom-panel-header *::before,
    .awiw-dom-panel-header *::after { box-sizing: border-box; }
    .awiw-dom-panel-header__brand {
        display: flex;
        flex: 1 1 auto;
        align-items: center;
        min-width: 0;
        gap: 8px;
    }
    .awiw-dom-panel-header__icon {
        display: grid;
        place-items: center;
        width: ${DOM_PANEL_HEADER_ICON_SIZE}px;
        height: ${DOM_PANEL_HEADER_ICON_SIZE}px;
        flex: 0 0 ${DOM_PANEL_HEADER_ICON_SIZE}px;
        overflow: visible;
        border: 0;
        border-radius: 0;
        color: var(--awiw-panel-header-accent);
        background: transparent;
        isolation: isolate;
    }
    .awiw-dom-panel-header__icon > * {
        display: block;
        max-width: 100%;
        max-height: 100%;
        color: inherit;
        object-fit: contain;
        filter: drop-shadow(0 1px 0 var(--awiw-panel-header-accent));
        filter:
            drop-shadow(0 1px 0 color-mix(in srgb, var(--awiw-panel-header-accent) 54%, #050708))
            drop-shadow(0 0 5px color-mix(in srgb, var(--awiw-panel-header-accent) 30%, transparent));
    }
    .awiw-dom-panel-header__icon > :is(svg, img, picture, canvas) {
        width: 100%;
        height: 100%;
    }
    .awiw-dom-panel-header__copy {
        display: grid;
        flex: 1 1 auto;
        align-content: center;
        min-width: 0;
        gap: 2px;
    }
    .awiw-dom-panel-header__title,
    .awiw-dom-panel-header__subtitle {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .awiw-dom-panel-header__title {
        color: var(--awiw-panel-header-title);
        font-size: 13px;
        font-weight: 760;
        line-height: 1.05;
        letter-spacing: -.015em;
    }
    .awiw-dom-panel-header__subtitle {
        color: var(--awiw-panel-header-muted);
        font-size: 8.5px;
        font-weight: 500;
        line-height: 1.1;
        letter-spacing: .005em;
    }
    .awiw-dom-panel-header__subtitle:empty { display: none; }
    .awiw-dom-panel-header__aside {
        display: flex;
        flex: 0 0 auto;
        align-items: center;
        justify-content: flex-end;
        min-width: 0;
        max-width: 48%;
        margin-left: auto;
        gap: 5px;
    }
    .awiw-dom-panel-header__aside:empty,
    .awiw-dom-panel-header__status:empty,
    .awiw-dom-panel-header__actions:empty { display: none; }
    .awiw-dom-panel-header__status,
    .awiw-dom-panel-header__actions {
        display: flex;
        align-items: center;
        min-width: 0;
    }
    .awiw-dom-panel-header__status {
        min-height: 22px;
        max-width: 100%;
        padding: 0 8px;
        overflow: hidden;
        border: 1px solid var(--awiw-panel-header-accent);
        border-color: color-mix(in srgb, var(--awiw-panel-header-accent) 27%, transparent);
        border-radius: 999px;
        color: var(--awiw-panel-header-accent);
        background: transparent;
        background: color-mix(in srgb, var(--awiw-panel-header-accent) 10%, transparent);
        font-size: 8px;
        font-weight: 780;
        letter-spacing: .08em;
        line-height: 1;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .awiw-dom-panel-header__actions { gap: 4px; }
    .awiw-dom-panel-header__actions > :is(button, [role="button"]) {
        min-height: 22px;
        padding: 0 8px;
        border: 1px solid color-mix(in srgb, var(--awiw-panel-header-accent) 24%, transparent);
        border-radius: 999px;
        color: var(--awiw-panel-header-accent);
        background: color-mix(in srgb, var(--awiw-panel-header-accent) 8%, transparent);
        font: inherit;
        font-size: 8px;
        font-weight: 760;
        letter-spacing: .06em;
        cursor: pointer;
    }
    .awiw-dom-panel-header__actions > :is(button, [role="button"]):focus-visible {
        outline: 1px solid var(--awiw-panel-header-accent);
        outline-offset: 2px;
    }
`;


const domPanelHeaderIconFactories = new Map();
const CSS_CUSTOM_PROPERTY_NAME = /^--[A-Za-z_][A-Za-z0-9_-]*$/;


function domPanelHeaderIconKey(value) {
    const key = String(value ?? "").trim();
    if (!key) throw new TypeError("DOM panel header icon keys must not be empty");
    return key;
}


function materializeDOMPanelHeaderIcon(source, key) {
    return typeof source === "function" ? source(key) : source;
}


function resolvedDOMPanelHeaderIcon(icon, iconResolver) {
    if (icon === null || icon === undefined) return { key: null, node: null };
    if (typeof icon !== "string") {
        return { key: null, node: materializeDOMPanelHeaderIcon(icon) };
    }

    const key = domPanelHeaderIconKey(icon);
    const registered = domPanelHeaderIconFactories.get(key);
    const source = iconResolver ? iconResolver(key) : registered;
    const node = materializeDOMPanelHeaderIcon(source, key);
    if (!node) {
        throw new RangeError(`No DOM panel header icon is registered for ${JSON.stringify(key)}`);
    }
    return { key, node };
}


function slotContentItems(content) {
    if (content === null || content === undefined || content === false) return [];
    if (Array.isArray(content)) return content;
    if (typeof content !== "string" && typeof content?.[Symbol.iterator] === "function") {
        return [...content];
    }
    return [content];
}


function replaceSlotContent(target, content) {
    const items = slotContentItems(content);
    if (typeof target?.replaceChildren === "function") {
        target.replaceChildren(...items);
        return target;
    }

    // ComfyUI runs in a modern browser, but a few embedded/subgraph hosts and
    // our lightweight frontend harness only expose the older DOM primitives.
    // Keep the header usable there without making every node own a fallback.
    while (target?.firstChild && typeof target.removeChild === "function") {
        target.removeChild(target.firstChild);
    }
    if (Array.isArray(target?.children)) target.children.length = 0;
    if (target) target.textContent = "";
    if (typeof target?.append === "function") target.append(...items);
    else if (typeof target?.appendChild === "function") {
        for (const item of items) target.appendChild(item);
    }
    return target;
}


function setStyleCustomProperty(target, name, value) {
    if (!target?.style) return;
    if (value === null || value === undefined || value === "") {
        if (typeof target.style.removeProperty === "function") target.style.removeProperty(name);
        else delete target.style[name];
        return;
    }
    if (typeof target.style.setProperty === "function") target.style.setProperty(name, value);
    else target.style[name] = value;
}


// Register factories rather than shared nodes so every header receives its own
// icon instance.  This keeps the core independent from any particular icon
// package while allowing a host icon library to be wired in by key.
export function registerDOMPanelHeaderIcon(key, iconFactory) {
    const normalizedKey = domPanelHeaderIconKey(key);
    if (typeof iconFactory !== "function") {
        throw new TypeError("DOM panel header icons must be registered with a factory function");
    }
    domPanelHeaderIconFactories.set(normalizedKey, iconFactory);
    return () => {
        if (domPanelHeaderIconFactories.get(normalizedKey) === iconFactory) {
            domPanelHeaderIconFactories.delete(normalizedKey);
        }
    };
}


export function setDOMPanelHeaderAccent(header, accentVariable) {
    const root = header?.root ?? header;
    if (accentVariable === null || accentVariable === undefined || accentVariable === "") {
        setStyleCustomProperty(root, DOM_PANEL_HEADER_ACCENT_PROPERTY, null);
        return root;
    }
    const variable = String(accentVariable).trim();
    if (!CSS_CUSTOM_PROPERTY_NAME.test(variable)) {
        throw new TypeError("DOM panel header accents must name a CSS custom property");
    }
    setStyleCustomProperty(root, DOM_PANEL_HEADER_ACCENT_PROPERTY, `var(${variable})`);
    return root;
}


export function createDOMPanelHeader({
    title = "",
    subtitle = "",
    icon = null,
    iconResolver = null,
    status = null,
    actions = null,
    accentVariable = null,
    className = "",
    actionsLabel = "Header actions",
} = {}) {
    installStyleOnce(DOM_PANEL_HEADER_STYLE_ID, DOM_PANEL_HEADER_CSS);

    const extraClass = String(className ?? "").trim();
    const root = element(
        "header",
        `awiw-dom-panel-header${extraClass ? ` ${extraClass}` : ""}`,
    );
    const brand = element("div", "awiw-dom-panel-header__brand");
    const iconSlot = element("span", "awiw-dom-panel-header__icon");
    iconSlot.setAttribute("aria-hidden", "true");
    const copy = element("div", "awiw-dom-panel-header__copy");
    const titleElement = element("div", "awiw-dom-panel-header__title");
    const subtitleElement = element("div", "awiw-dom-panel-header__subtitle");
    const aside = element("div", "awiw-dom-panel-header__aside");
    const statusSlot = element("div", "awiw-dom-panel-header__status");
    statusSlot.setAttribute("role", "status");
    const actionsSlot = element("div", "awiw-dom-panel-header__actions");
    actionsSlot.setAttribute("role", "group");
    actionsSlot.setAttribute("aria-label", String(actionsLabel || "Header actions"));

    copy.append(titleElement, subtitleElement);
    brand.append(iconSlot, copy);
    aside.append(statusSlot, actionsSlot);
    root.append(brand, aside);

    const setIcon = (nextIcon, resolver = iconResolver) => {
        const resolved = resolvedDOMPanelHeaderIcon(nextIcon, resolver);
        replaceSlotContent(iconSlot, resolved.node);
        if (resolved.key) iconSlot.dataset.iconKey = resolved.key;
        else delete iconSlot.dataset.iconKey;
        return resolved.node;
    };
    const setTitle = (value) => setElementText(titleElement, value);
    const setSubtitle = (value) => setElementText(subtitleElement, value);
    const setStatus = (value) => replaceSlotContent(statusSlot, value);
    const setActions = (value) => replaceSlotContent(actionsSlot, value);

    setIcon(icon);
    setTitle(title);
    setSubtitle(subtitle);
    setStatus(status);
    setActions(actions);
    setDOMPanelHeaderAccent(root, accentVariable);

    return {
        root,
        brand,
        iconSlot,
        copy,
        titleElement,
        subtitleElement,
        aside,
        statusSlot,
        actionsSlot,
        setIcon,
        setTitle,
        setSubtitle,
        setStatus,
        setActions,
        setAccentVariable: (value) => setDOMPanelHeaderAccent(root, value),
    };
}


// All Anythingwhatiwant DOM panels use the same outer inset.  ComfyUI's
// DOMWidget subtracts `margin * 2` from the rendered element box, while the
// legacy LiteGraph arranger adds four pixels to computeSize().  Keeping those
// two contracts explicit prevents panels from being clipped or acquiring a
// different bottom gutter when switching renderers or workflow tabs.
export const DOM_PANEL_GUTTER = 8;
export const LEGACY_WIDGET_SPACING = 4;
export const SOCKETLESS_WIDGET_START_INSET = 2;
export const DOM_SLOT_ROW_HEIGHT = 20;
export const DOM_SLOT_PANEL_GAP = 6;
export const DOM_SLOT_CENTER_BIAS = 0.7;


function finiteNonNegative(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : fallback;
}


function panelHeightFrom(valueOrGetter) {
    const value = typeof valueOrGetter === "function"
        ? valueOrGetter()
        : valueOrGetter;
    return finiteNonNegative(value);
}


export function domSlotCenterY(row, slotStartY = 0) {
    const normalizedRow = finiteNonNegative(row);
    return finiteNonNegative(slotStartY)
        + (normalizedRow + DOM_SLOT_CENTER_BIAS) * DOM_SLOT_ROW_HEIGHT;
}


export function domPanelWidgetStartY(rowCount, slotStartY = 0) {
    return finiteNonNegative(slotStartY)
        + finiteNonNegative(rowCount) * DOM_SLOT_ROW_HEIGHT
        + DOM_SLOT_PANEL_GAP;
}


export function createDOMPanelOptions(panelHeight, overrides = {}) {
    const getPanelHeight = () => panelHeightFrom(panelHeight);
    return {
        serialize: false,
        hideOnZoom: false,
        margin: DOM_PANEL_GUTTER,
        getMinHeight: getPanelHeight,
        getMaxHeight: getPanelHeight,
        getHeight: getPanelHeight,
        ...overrides,
    };
}


export function domPanelLegacyWidgetHeight(panelHeight) {
    return panelHeightFrom(panelHeight)
        + DOM_PANEL_GUTTER * 2
        - LEGACY_WIDGET_SPACING;
}


export function domPanelLayoutWidgetHeight(panelHeight) {
    return panelHeightFrom(panelHeight) + DOM_PANEL_GUTTER * 2;
}


// ComfyUI's DOM overlay prefers `widget.width` over the live node width:
//
//     (widget.width ?? node.width) - margin * 2
//
// Some layout refreshes (notably selecting/editing a node while the workflow
// sidebar is open) assign an explicit width to the widget. That value survives
// later sidebar changes, so the fixed overlay becomes wider than its canvas
// node until the graph tab is rebuilt. `DomWidgets.vue` prefers `widget.width`
// and otherwise falls back to `node.width`; the latter is the field polluted
// by that sidebar projection. LiteGraph's canonical canvas width is
// `node.size[0]`, so always expose that live value and ignore layout writes.
function canonicalDOMPanelWidgetWidth(widget) {
    const width = Number(widget?.node?.size?.[0]);
    return Number.isFinite(width) && width > 0 ? width : undefined;
}


function bindDOMPanelWidgetWidthToNode(widget) {
    const descriptor = Object.getOwnPropertyDescriptor(widget, "width");
    if (descriptor?.configurable === false) {
        // Defensive fallback for an unexpected host widget implementation.
        // Current Comfy widgets expose a configurable/plain property.
        try {
            widget.width = canonicalDOMPanelWidgetWidth(widget);
        } catch {
            // A non-configurable read-only host property cannot be normalized.
        }
        return widget;
    }

    Object.defineProperty(widget, "width", {
        configurable: true,
        enumerable: false,
        get() {
            return canonicalDOMPanelWidgetWidth(widget);
        },
        set(_value) {
            // Intentionally ignored. The overlay follows `node.size[0]`.
        },
    });
    return widget;
}


export const DOM_PANEL_NODES2_STYLE_ID = "awiw-dom-panel-nodes2-layout";
export const DOM_PANEL_NODES2_CSS = `
    /*
     * Nodes 2.0 owns the DOM-widget wrapper geometry. AWIW keeps an inline
     * pixel height on the child so legacy and modern renderers share one live
     * panel size, but it must not turn that allocated height into intrinsic
     * content while a disclosure is being measured.
     */
    [data-awiw-dom-panel-layout="modern"] {
        height: 100% !important;
        min-height: var(--awiw-dom-panel-min-height, 0px);
    }

    /*
     * Configure sections are measured outside the currently allocated widget
     * box. These selectors intentionally beat each node's flex/overflow rules
     * only for the three-frame measurement transaction.
     */
    [data-awiw-dom-panel-layout="modern"][data-awiw-dom-panel-measuring="true"],
    [data-awiw-dom-panel-measuring="true"] {
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        overflow: visible !important;
    }

    [data-awiw-dom-panel-measuring="true"] details[open],
    [data-awiw-dom-panel-measuring="true"] details[open] > :not(summary) {
        display: block !important;
        flex: none !important;
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        overflow: visible !important;
    }

    [data-awiw-dom-panel-measuring="true"] details[open] > :not(summary) * {
        max-height: none !important;
        overflow: visible !important;
    }
`;


function nativeDOMPanelLayoutSupported(widget) {
    if (Object.prototype.hasOwnProperty.call(widget, "_awiwNativeDOMPanelLayout")) {
        return widget._awiwNativeDOMPanelLayout === true;
    }
    const supported = typeof widget?.computeLayoutSize === "function";
    Object.defineProperty(widget, "_awiwNativeDOMPanelLayout", {
        configurable: true,
        enumerable: false,
        writable: false,
        value: supported,
    });
    return supported;
}


function markDOMPanelRoot(widget, minimumHeight, { modernLayout = false } = {}) {
    const root = widget?.element;
    if (!root) return;
    if (typeof document !== "undefined") {
        installStyleOnce(DOM_PANEL_NODES2_STYLE_ID, DOM_PANEL_NODES2_CSS);
    }
    if (typeof root.setAttribute === "function") {
        root.setAttribute("data-awiw-dom-panel-root", "true");
        root.setAttribute(
            "data-awiw-dom-panel-layout",
            modernLayout ? "modern" : "legacy",
        );
    } else {
        root.dataset ??= {};
        root.dataset.awiwDomPanelRoot = "true";
        root.dataset.awiwDomPanelLayout = modernLayout ? "modern" : "legacy";
    }
    if (!root.style) return;
    const value = `${panelHeightFrom(minimumHeight)}px`;
    if (typeof root.style.setProperty === "function") {
        root.style.setProperty("--awiw-dom-panel-min-height", value);
    } else {
        root.style["--awiw-dom-panel-min-height"] = value;
    }
}


const DOM_PANEL_DISCLOSURE_SETTLE_FRAMES = 3;
const DOM_PANEL_DISCLOSURE_CLEARANCE = 2;
const DOM_PANEL_DISCLOSURE_SERIALIZE_GUARD = Symbol(
    "awiwDOMPanelDisclosureSerializeGuard",
);
const domPanelDisclosureStateByNode = new WeakMap();


function numericDOMPanelHeight(value, fallback = 0) {
    const number = Number.parseFloat(String(value ?? ""));
    return Number.isFinite(number) && number > 0 ? number : fallback;
}


function DOMPanelDetails(root) {
    const details = [];
    const visit = (parent) => {
        for (const child of Array.from(parent?.children ?? [])) {
            if (String(child?.tagName ?? "").toLowerCase() === "details") {
                details.push(child);
            }
            visit(child);
        }
    };
    visit(root);
    return details;
}


function setDOMPanelMeasurementMode(root, enabled) {
    if (!root) return;
    if (typeof root.setAttribute === "function") {
        root.setAttribute("data-awiw-dom-panel-measuring", enabled ? "true" : "false");
    } else {
        root.dataset ??= {};
        root.dataset.awiwDomPanelMeasuring = enabled ? "true" : "false";
    }
}


function invalidateDOMPanelDisclosureChannel(state, channel) {
    if (!state) return 0;
    state.channelGenerations ??= new Map();
    const generations = state.channelGenerations;
    const generation = (generations.get(channel) ?? 0) + 1;
    generations.set(channel, generation);
    return generation;
}


function invalidateDOMPanelDisclosureLifecycle(state) {
    if (!state) return 0;
    state.lifecycleGeneration = (state.lifecycleGeneration ?? 0) + 1;
    state.channelGenerations ??= new Map();
    state.channelGenerations.clear();
    return state.lifecycleGeneration;
}


function scheduleDOMPanelDisclosureSettle(state, channel, callback) {
    // Keep the original generic disclosure helper contract usable while the
    // controller-owned policy names independent settle channels explicitly.
    if (typeof channel === "function") {
        callback = channel;
        channel = "default";
    }
    if (!state || typeof callback !== "function") return null;
    state.lifecycleGeneration ??= 0;
    state.channelGenerations ??= new Map();
    const lifecycleGeneration = state.lifecycleGeneration;
    const generation = invalidateDOMPanelDisclosureChannel(state, channel);
    const current = () => (
        lifecycleGeneration === state.lifecycleGeneration
        && generation === state.channelGenerations.get(channel)
        && state.isCurrentOwner?.() !== false
    );
    const requestFrame = globalThis.requestAnimationFrame;
    if (typeof requestFrame === "function") {
        let remaining = DOM_PANEL_DISCLOSURE_SETTLE_FRAMES;
        const advance = () => {
            if (!current()) return;
            remaining -= 1;
            if (remaining > 0) requestFrame(advance);
            else callback(generation);
        };
        requestFrame(advance);
        return generation;
    }

    const enqueue = typeof globalThis.queueMicrotask === "function"
        ? globalThis.queueMicrotask.bind(globalThis)
        : (next) => Promise.resolve().then(next);
    let remaining = DOM_PANEL_DISCLOSURE_SETTLE_FRAMES;
    const advance = () => {
        if (!current()) return;
        remaining -= 1;
        if (remaining > 0) enqueue(advance);
        else callback(generation);
    };
    enqueue(advance);
    return generation;
}


function DOMPanelChildIndexPath(root, element) {
    if (!root || !element) return null;
    if (root === element) return [];
    const path = [];
    let current = element;
    while (current && current !== root) {
        const parent = current.parentElement ?? current.parentNode ?? null;
        if (!parent) return null;
        const siblings = Array.from(parent.children ?? []);
        const index = siblings.indexOf(current);
        if (index < 0) return null;
        path.unshift(index);
        current = parent;
    }
    return current === root ? path : null;
}


function DOMPanelElementAtChildIndexPath(root, path) {
    if (!root || !Array.isArray(path)) return null;
    let current = root;
    for (const index of path) {
        current = Array.from(current?.children ?? [])[index] ?? null;
        if (!current) return null;
    }
    return current;
}


export function correspondingDOMPanelCloneElements(
    sourceRoot,
    clonedRoot,
    sourceElements = [],
) {
    return Array.from(sourceElements ?? [])
        .map((element) => DOMPanelChildIndexPath(sourceRoot, element))
        .map((path) => DOMPanelElementAtChildIndexPath(clonedRoot, path))
        .filter(Boolean);
}


export function replacedDOMPanelOverflowHeight(baseHeight, overflowElements = []) {
    const normalizedBaseHeight = Math.ceil(Number(baseHeight));
    if (!Number.isFinite(normalizedBaseHeight) || normalizedBaseHeight <= 0) return 0;
    return Array.from(overflowElements ?? []).reduce(
        (largest, element) => {
            const scrollHeight = Math.ceil(Number(element?.scrollHeight));
            const clientHeight = Math.ceil(Number(element?.clientHeight));
            if (!Number.isFinite(scrollHeight) || scrollHeight <= 0) return largest;
            if (!Number.isFinite(clientHeight) || clientHeight <= 0) return largest;
            return Math.max(
                largest,
                Math.max(0, normalizedBaseHeight - clientHeight + scrollHeight),
            );
        },
        0,
    );
}


function intrinsicDOMPanelHeight(root, fallback = 0, overflowElements = []) {
    if (!root) return panelHeightFrom(fallback);
    const ownerDocument = root.ownerDocument
        ?? (typeof document !== "undefined" ? document : null);
    const body = ownerDocument?.body;
    if (
        typeof root.cloneNode === "function"
        && body
        && typeof body.appendChild === "function"
    ) {
        let clone = null;
        try {
            clone = root.cloneNode(true);
            const rectWidth = Number(root.getBoundingClientRect?.().width);
            const offsetWidth = Number(root.offsetWidth);
            const clientWidth = Number(root.clientWidth);
            // offset/client widths are logical layout pixels. The bounding
            // rectangle includes Comfy's canvas transform and would make the
            // detached clone wider or narrower every time the user zooms.
            const measuredWidth = Number.isFinite(offsetWidth) && offsetWidth > 0
                ? offsetWidth
                : Number.isFinite(clientWidth) && clientWidth > 0
                    ? clientWidth
                    : rectWidth;
            setDOMPanelMeasurementMode(clone, true);
            clone.setAttribute?.("aria-hidden", "true");
            if (clone.style) {
                Object.assign(clone.style, {
                    position: "fixed",
                    left: "-100000px",
                    top: "0",
                    width: Number.isFinite(measuredWidth) && measuredWidth > 0
                        ? `${Math.ceil(measuredWidth)}px`
                        : (root.style?.width || "auto"),
                    height: "auto",
                    minHeight: "0",
                    maxHeight: "none",
                    overflow: "visible",
                    visibility: "hidden",
                    pointerEvents: "none",
                    contain: "none",
                    zIndex: "-1",
                });
            }
            body.appendChild(clone);
            const scrollHeight = Math.ceil(Number(clone.scrollHeight));
            const rectHeight = Math.ceil(Number(
                clone.getBoundingClientRect?.().height,
            ));
            let measured = Math.max(
                Number.isFinite(scrollHeight) ? scrollHeight : 0,
                Number.isFinite(rectHeight) ? rectHeight : 0,
            );
            const clonedOverflowElements = correspondingDOMPanelCloneElements(
                root,
                clone,
                overflowElements,
            );
            const rootReportsOverflow = (
                Number.isFinite(scrollHeight)
                && scrollHeight > 0
                && (
                    !Number.isFinite(rectHeight)
                    || rectHeight <= 0
                    || scrollHeight > rectHeight + 1
                )
            );
            const replacementHeight = replacedDOMPanelOverflowHeight(
                Number.isFinite(rectHeight) && rectHeight > 0 ? rectHeight : measured,
                clonedOverflowElements,
            );
            if (replacementHeight > 0 && !rootReportsOverflow) {
                measured = replacementHeight;
            }
            if (measured > 0) return measured;
        } catch {
            // A host-owned DOM implementation may reject detached cloning.
            // Fall through to the live-tree compatibility measurement.
        } finally {
            if (clone) {
                if (typeof clone.remove === "function") clone.remove();
                else {
                    try { body.removeChild?.(clone); } catch { /* already removed */ }
                }
            }
        }
    }

    // Legacy/fake DOM fallback. Nodes 2.0 normally takes the detached path
    // above so its fixed widget wrapper cannot clip the intrinsic disclosure.
    const previousHeight = root.style?.height;
    setDOMPanelMeasurementMode(root, true);
    if (root.style) root.style.height = "auto";
    let measured = Math.ceil(Number(root.scrollHeight));
    if (root.style) root.style.height = previousHeight ?? "";
    setDOMPanelMeasurementMode(root, false);

    // Some Nodes 2.0 panels keep the disclosure body as a constrained flex
    // child. In that layout the root's live scrollHeight can remain equal to
    // the allocated viewport even after measurement mode clears the root
    // height. Account for the largest nested overflow delta once; summing
    // nested containers would double-count the same hidden content.
    const priorFixedHeight = numericDOMPanelHeight(previousHeight, 0);
    // The overflow viewport is the flexible part of the allocated panel.
    // Replace that allocation with its current intrinsic content height.
    // Unlike a positive-only overflow delta, this is deliberately able to
    // shrink after a long mode/tab switches to a short one while Nodes 2.0
    // still reports the old fixed root height.
    const replacementHeight = replacedDOMPanelOverflowHeight(
        priorFixedHeight,
        overflowElements,
    );
    if (
        replacementHeight > 0
        && priorFixedHeight > 0
        && (!Number.isFinite(measured) || measured <= priorFixedHeight + 1)
    ) {
        measured = replacementHeight;
    }
    return Number.isFinite(measured) && measured > 0
        ? measured
        : panelHeightFrom(fallback);
}


export function measureDOMPanelIntrinsicHeight(
    root,
    { fallback = 0, overflowElements = [] } = {},
) {
    return intrinsicDOMPanelHeight(root, fallback, overflowElements);
}


function normalizedLiveDOMPanelHeight(root, liveHeight) {
    const current = panelHeightFrom(liveHeight);
    if (current > 0) return current;
    return numericDOMPanelHeight(root?.style?.height, current);
}


function safeDOMPanelDisclosureCall(callback, ...args) {
    if (typeof callback !== "function") return undefined;
    try {
        return callback(...args);
    } catch {
        // Layout callbacks are controller conveniences, not lifecycle
        // authority. One controller callback must never strand the common
        // disclosure transaction or break another mounted policy.
        return undefined;
    }
}


function serializedDOMPanelCompactSize(node, activeState = null) {
    const mappedState = domPanelDisclosureStateByNode.get(node);
    const disclosureState = mappedState?.isCurrentOwner?.() !== false
        ? (mappedState ?? activeState)
        : activeState;
    if (!disclosureState
        || disclosureState.isCurrentOwner?.() === false
        || disclosureState.serializeCompactWhileOpen === false) {
        return null;
    }
    return normalizedDOMPanelNodeSize(
        disclosureState.session?.compactSize
        ?? disclosureState.session?.nodeSize,
    );
}


function installDOMPanelDisclosureSerializeGuard(node, state) {
    if (!node || !state) return;
    const existing = node[DOM_PANEL_DISCLOSURE_SERIALIZE_GUARD];
    if (existing?.wrapper && existing?.setHandler) {
        existing.setState?.(state);
        return existing;
    }

    const ownDescriptor = Object.getOwnPropertyDescriptor(node, "onSerialize");
    const record = {
        wrapper: null,
        activeState: state,
        setHandler(value) {
            // Hook installers commonly retain the current callback before
            // assigning their wrapper. Keep that retained guard immutable so
            // the new wrapper can call it without cycling back into itself.
            if (value !== record.wrapper) record.wrapper = wrapHandler(value);
        },
        setState(value) {
            record.activeState = value;
        },
    };
    function wrapHandler(handler) {
        return function awiwDOMPanelDisclosureOnSerialize(
            serializedNode,
            ...args
        ) {
            const compactBefore = serializedDOMPanelCompactSize(
                this,
                record.activeState,
            );
            if (compactBefore && serializedNode) {
                serializedNode.size = [...compactBefore];
            }
            try {
                return typeof handler === "function"
                    ? handler.call(this, serializedNode, ...args)
                    : undefined;
            } finally {
                // A node-specific serializer may replace or mutate size.
                // Compact disclosure geometry is a workflow invariant, so
                // enforce it before the handler observes the payload and
                // again after it returns.
                const compactAfter = serializedDOMPanelCompactSize(
                    this,
                    record.activeState,
                );
                if (compactAfter && serializedNode) {
                    serializedNode.size = [...compactAfter];
                }
            }
        };
    }
    record.wrapper = wrapHandler(node.onSerialize);

    try {
        Object.defineProperty(node, DOM_PANEL_DISCLOSURE_SERIALIZE_GUARD, {
            configurable: true,
            enumerable: false,
            writable: false,
            value: record,
        });
        Object.defineProperty(node, "onSerialize", {
            configurable: true,
            enumerable: ownDescriptor?.enumerable ?? false,
            get() { return record.wrapper; },
            set(value) { record.setHandler(value); },
        });
    } catch {
        // Unexpected non-configurable host objects still receive the best
        // possible guard. Modern LiteGraph nodes take the accessor path.
        try {
            node.onSerialize = record.wrapper;
        } catch {
            return null;
        }
    }
    return record;
}


// Shared disclosure lifecycle for every resizable DOM-backed AWIW node.
//
// Controllers provide only their compact snapshot and panel-height setter.
// This policy owns the invariants that previously drifted between nodes:
//   compact -> open -> content reflow (grow or shrink) -> exact compact restore.
// It deliberately keeps the existing controller-facing method names usable so
// nodes can migrate without duplicating any geometry calculations.
export function createDOMPanelDisclosureResizePolicy({
    node,
    root,
    details = null,
    overflowElements = [],
    minimumHeight = 0,
    maximumHeight = Number.MAX_SAFE_INTEGER,
    clearance = DOM_PANEL_DISCLOSURE_CLEARANCE,
    closedFallback = 0,
    openFallback = 0,
    getPanelHeight = null,
    setPanelHeight = null,
    getCompactSnapshot = null,
    onSessionChange = null,
    onOpenChange = null,
    onRestoreGuard = null,
    onCompactRestored = null,
    isDisposed = null,
    serializeCompactWhileOpen = true,
} = {}) {
    const minimumPanelHeight = panelHeightFrom(minimumHeight);
    const maximumPanelHeight = Math.max(
        minimumPanelHeight,
        panelHeightFrom(maximumHeight),
    );
    const panelClearance = finiteNonNegative(clearance);
    const disclosure = details ?? DOMPanelDetails(root)[0] ?? null;
    const ownerToken = Symbol("awiwDOMPanelDisclosureOwner");
    let terminallyDisposed = false;
    let ownerRevoked = false;
    let bound = false;
    let policy = null;
    const state = {
        ownerToken,
        lifecycleGeneration: 0,
        channelGenerations: new Map(),
        session: null,
        serializeCompactWhileOpen,
        isCurrentOwner: null,
        revokeOwner: null,
    };
    const previousOwner = node ? domPanelDisclosureStateByNode.get(node) : null;

    const externallyDisposed = () => {
        try {
            return typeof isDisposed === "function" && Boolean(isDisposed());
        } catch {
            return false;
        }
    };
    const ownsNode = () => (
        !terminallyDisposed
        && !ownerRevoked
        && !externallyDisposed()
        && (!node || domPanelDisclosureStateByNode.get(node) === state)
    );
    state.isCurrentOwner = ownsNode;
    const isOpen = () => Boolean(disclosure?.open);
    const publishSession = (session) => {
        state.session = session;
        safeDOMPanelDisclosureCall(onSessionChange, session);
        return session;
    };
    let lastNotifiedOpen = null;
    const notifyOpen = (open) => {
        const normalized = Boolean(open);
        if (lastNotifiedOpen === normalized) return false;
        lastNotifiedOpen = normalized;
        safeDOMPanelDisclosureCall(onOpenChange, normalized);
        return true;
    };
    const currentPanelHeight = () => {
        const value = safeDOMPanelDisclosureCall(getPanelHeight);
        return normalizedLiveDOMPanelHeight(root, value);
    };
    const normalizedSnapshot = () => {
        const candidate = safeDOMPanelDisclosureCall(getCompactSnapshot);
        const compactSize = normalizedDOMPanelNodeSize(
            candidate?.compactSize
            ?? candidate?.nodeSize
            ?? candidate?.size
            ?? node?.size,
        );
        if (!compactSize) return null;
        const compactPanelHeight = Number(
            candidate?.compactPanelHeight
            ?? candidate?.panelHeight
            ?? currentPanelHeight(),
        );
        return {
            compactSize: [...compactSize],
            compactPanelHeight: Number.isFinite(compactPanelHeight)
                && compactPanelHeight > 0
                ? compactPanelHeight
                : currentPanelHeight(),
        };
    };
    const capture = () => {
        if (!ownsNode()) return null;
        if (state.session) return state.session;
        const compact = normalizedSnapshot();
        if (!compact) return null;
        const session = {
            ...compact,
            expandedSize: null,
            expandedPanelHeight: null,
            closing: false,
            ownerToken,
            lifecycleGeneration: state.lifecycleGeneration,
        };
        holdDOMPanelResizeFeedback(node, session.compactSize);
        return publishSession(session);
    };
    const applyPanelAndNodeSize = (panelHeight, size) => {
        if (!ownsNode() || !Number.isFinite(Number(panelHeight)) || !size) {
            return false;
        }
        const normalizedPanelHeight = Number(panelHeight);
        const normalizedSize = normalizedDOMPanelNodeSize(size);
        if (!normalizedSize) return false;
        const liveSize = normalizedDOMPanelNodeSize(node?.size);
        const panelChanged = Math.abs(
            currentPanelHeight() - normalizedPanelHeight,
        ) > DOM_PANEL_RESIZE_EPSILON;
        const sizeChanged = !liveSize
            || !sameDOMPanelNodeSize(liveSize, normalizedSize);
        if (!panelChanged && !sizeChanged) return false;

        if (panelChanged) {
            safeDOMPanelDisclosureCall(setPanelHeight, normalizedPanelHeight);
            try {
                applyDOMPanelBox(root, normalizedPanelHeight, node);
            } catch {
                // A detached/remounting host element can reject style writes.
            }
        }
        if (sizeChanged) {
            holdDOMPanelResizeFeedback(node, normalizedSize);
            try {
                setDOMPanelNodeSize(node, normalizedSize);
            } catch {
                // Keep the panel lifecycle recoverable even if a stale host
                // node rejects a size write during a tab remount.
            }
        }
        safeDOMPanelDisclosureCall(node?.graph?.setDirtyCanvas?.bind(node.graph), true, true);
        return true;
    };
    const apply = () => {
        if (!ownsNode()) return false;
        const session = state.session;
        if (!session) return false;
        const expanded = isOpen() && !session.closing;
        return applyPanelAndNodeSize(
            expanded ? session.expandedPanelHeight : session.compactPanelHeight,
            expanded ? session.expandedSize : session.compactSize,
        );
    };
    const measure = ({ useFallback = true } = {}) => {
        if (!ownsNode()) return null;
        const fallback = isOpen()
            ? (openFallback || currentPanelHeight())
            : (closedFallback || currentPanelHeight());
        const measured = intrinsicDOMPanelHeight(
            root,
            useFallback ? fallback : 0,
            overflowElements,
        );
        return Number.isFinite(measured) && measured > 0 ? measured : null;
    };
    const reflow = () => {
        if (!ownsNode() || !isOpen()) return false;
        invalidateDOMPanelDisclosureChannel(state, "restore");
        notifyOpen(true);
        const session = capture();
        if (!session) return false;
        session.closing = false;
        const measured = measure() ?? openFallback ?? session.compactPanelHeight;
        const lowerBound = minimumPanelHeight;
        const upperBound = Math.max(lowerBound, maximumPanelHeight);
        const targetPanelHeight = Math.min(
            upperBound,
            Math.max(lowerBound, measured + panelClearance),
        );
        session.expandedPanelHeight = targetPanelHeight;
        session.expandedSize = [
            session.compactSize[0],
            session.compactSize[1]
                + targetPanelHeight
                - session.compactPanelHeight,
        ];
        publishSession(session);
        apply();
        scheduleDOMPanelDisclosureSettle(state, "feedback", () => {
            if (ownsNode() && isOpen()) releaseDOMPanelResizeFeedback(node);
        });
        return true;
    };
    const scheduleReflow = () => {
        if (!state.session || !ownsNode()) return null;
        return scheduleDOMPanelDisclosureSettle(state, "reflow", () => {
            if (ownsNode() && isOpen()) reflow();
        });
    };
    const restore = () => {
        if (!ownsNode()) return false;
        invalidateDOMPanelDisclosureChannel(state, "reflow");
        invalidateDOMPanelDisclosureChannel(state, "feedback");
        const session = state.session;
        notifyOpen(false);
        if (!session) return false;
        session.closing = true;
        const guard = {
            compactSize: [...session.compactSize],
            compactPanelHeight: session.compactPanelHeight,
            expandedSize: normalizedDOMPanelNodeSize(session.expandedSize),
            expandedPanelHeight: session.expandedPanelHeight,
            ownerToken,
            lifecycleGeneration: session.lifecycleGeneration,
        };
        safeDOMPanelDisclosureCall(onRestoreGuard, guard);
        publishSession(session);
        apply();
        safeDOMPanelDisclosureCall(onCompactRestored, {
            size: [...session.compactSize],
            panelHeight: session.compactPanelHeight,
        });
        scheduleDOMPanelDisclosureSettle(state, "restore", () => {
            if (!ownsNode()) return;
            if (isOpen()) {
                reflow();
                return;
            }
            applyPanelAndNodeSize(
                session.compactPanelHeight,
                session.compactSize,
            );
            if (state.session === session) publishSession(null);
            releaseDOMPanelResizeFeedback(node);
        });
        return true;
    };
    const handleToggle = () => {
        if (!ownsNode()) return false;
        const open = isOpen();
        notifyOpen(open);
        if (open) {
            capture();
            reflow();
            scheduleReflow();
        } else {
            restore();
        }
        return true;
    };
    const contentChanged = () => {
        if (!ownsNode() || !isOpen()) return false;
        reflow();
        scheduleReflow();
        return true;
    };
    const reset = () => {
        if (terminallyDisposed || ownerRevoked) return false;
        invalidateDOMPanelDisclosureLifecycle(state);
        publishSession(null);
        releaseDOMPanelResizeFeedback(node);
        lastNotifiedOpen = null;
        return true;
    };
    const preToggleCapture = () => {
        if (ownsNode() && !isOpen() && !state.session) capture();
    };
    const bind = () => {
        if (!ownsNode() || bound || !disclosure?.addEventListener) return policy;
        disclosure.addEventListener("pointerdown", preToggleCapture, true);
        disclosure.addEventListener("keydown", preToggleCapture, true);
        disclosure.addEventListener("click", preToggleCapture, true);
        disclosure.addEventListener("toggle", handleToggle);
        bound = true;
        return policy;
    };
    const unbind = () => {
        if (!bound || !disclosure?.removeEventListener) {
            bound = false;
            return policy;
        }
        disclosure.removeEventListener("pointerdown", preToggleCapture, true);
        disclosure.removeEventListener("keydown", preToggleCapture, true);
        disclosure.removeEventListener("click", preToggleCapture, true);
        disclosure.removeEventListener("toggle", handleToggle);
        bound = false;
        return policy;
    };
    const revokeOwner = () => {
        if (ownerRevoked || terminallyDisposed) return false;
        ownerRevoked = true;
        invalidateDOMPanelDisclosureLifecycle(state);
        unbind();
        publishSession(null);
        releaseDOMPanelResizeFeedback(node);
        return true;
    };
    state.revokeOwner = revokeOwner;
    const dispose = () => {
        if (terminallyDisposed) return false;
        terminallyDisposed = true;
        invalidateDOMPanelDisclosureLifecycle(state);
        unbind();
        publishSession(null);
        releaseDOMPanelResizeFeedback(node);
        if (node && domPanelDisclosureStateByNode.get(node) === state) {
            domPanelDisclosureStateByNode.delete(node);
        }
        return true;
    };

    policy = {
        state,
        ownerToken,
        capture,
        captureBeforeToggle: preToggleCapture,
        apply,
        measure,
        reflow,
        scheduleReflow,
        restore,
        handleToggle,
        contentChanged,
        reset,
        bind,
        unbind,
        dispose,
        get session() { return state.session; },
        get open() { return isOpen(); },
        get bound() { return bound; },
        get disposed() { return terminallyDisposed; },
        get ownsNode() { return ownsNode(); },
    };
    if (previousOwner && previousOwner !== state) {
        safeDOMPanelDisclosureCall(previousOwner.revokeOwner);
    }
    if (node) {
        domPanelDisclosureStateByNode.set(node, state);
        installDOMPanelDisclosureSerializeGuard(node, state);
    }
    return policy;
}


function configureDOMPanelDisclosures(widget, {
    node = null,
    liveHeight,
    setLiveHeight,
    minimumHeight,
    maximumHeight,
    serializeCompactWhileOpen = true,
} = {}) {
    const root = widget?.element;
    const ownerNode = node ?? widget?.node;
    const details = DOMPanelDetails(root);
    if (!root || !ownerNode || details.length === 0) return;

    const state = {
        generation: 0,
        session: null,
        serializeCompactWhileOpen,
    };
    Object.defineProperty(widget, "_awiwDOMPanelDisclosureState", {
        configurable: true,
        enumerable: false,
        writable: false,
        value: state,
    });
    installDOMPanelDisclosureSerializeGuard(ownerNode, state);

    const anyOpen = () => details.some((entry) => Boolean(entry.open));
    const snapshot = () => {
        const size = normalizedDOMPanelNodeSize(ownerNode.size);
        if (!size) return null;
        return {
            nodeSize: [...size],
            panelHeight: normalizedLiveDOMPanelHeight(root, liveHeight),
        };
    };
    const captureCompactSession = () => {
        if (state.session) return state.session;
        const session = snapshot();
        if (!session) return null;
        state.session = session;
        holdDOMPanelResizeFeedback(ownerNode, session.nodeSize);
        return session;
    };
    const applyPanelAndNodeSize = (panelHeight, nodeSize) => {
        setLiveHeight?.(panelHeight);
        applyDOMPanelBox(root, panelHeight, ownerNode);
        holdDOMPanelResizeFeedback(ownerNode, nodeSize);
        setDOMPanelNodeSize(ownerNode, nodeSize);
        ownerNode.graph?.setDirtyCanvas?.(true, true);
    };
    const expand = () => {
        if (!anyOpen()) return;
        const session = captureCompactSession();
        if (!session) return;
        const measured = intrinsicDOMPanelHeight(root, session.panelHeight);
        const targetPanelHeight = Math.min(
            maximumHeight,
            Math.max(
                minimumHeight,
                session.panelHeight,
                measured + DOM_PANEL_DISCLOSURE_CLEARANCE,
            ),
        );
        applyPanelAndNodeSize(targetPanelHeight, [
            session.nodeSize[0],
            session.nodeSize[1] + targetPanelHeight - session.panelHeight,
        ]);
        // Hold only while the renderer acknowledges the programmed expansion.
        // Keeping the hold for the full disclosure lifetime blocks genuine
        // user resizes and was the reason Configure could appear permanently
        // clipped after a manual node resize.
        scheduleDOMPanelDisclosureSettle(state, () => {
            if (anyOpen()) releaseDOMPanelResizeFeedback(ownerNode);
        });
    };
    const restore = () => {
        if (anyOpen()) {
            expand();
            return;
        }
        const session = state.session;
        if (!session) return;
        applyPanelAndNodeSize(session.panelHeight, session.nodeSize);
        // Keep the compact snapshot and resize-feedback hold alive until Nodes
        // 2.0 has acknowledged the restored size. Its layout store can replay
        // the previous expanded size a few frames after the native toggle.
        scheduleDOMPanelDisclosureSettle(state, () => {
            if (anyOpen()) {
                expand();
                return;
            }
            if (state.session === session) state.session = null;
            releaseDOMPanelResizeFeedback(ownerNode);
        });
    };
    const settleToggle = () => {
        if (anyOpen()) captureCompactSession();
        scheduleDOMPanelDisclosureSettle(state, () => {
            if (anyOpen()) expand();
            else restore();
        });
    };
    const beginDisclosureSession = (event) => {
        if (event?.type === "keydown"
            && event.key !== "Enter"
            && event.key !== " ") {
            return;
        }
        if (anyOpen()) return;
        // Browser toggle events are queued after the DOM `open` state changes.
        // Capture the exact compact size before the default summary action so a
        // Nodes 2.0 ResizeObserver cannot replace it with an expanded size.
        captureCompactSession();
    };
    state.beginSession = captureCompactSession;

    for (const entry of details) {
        entry.addEventListener?.("pointerdown", beginDisclosureSession, true);
        entry.addEventListener?.("click", beginDisclosureSession, true);
        entry.addEventListener?.("keydown", beginDisclosureSession, true);
        entry.addEventListener?.("toggle", settleToggle);
    }
}


export function configureDOMPanelWidget(widget, { panelHeight, minWidth = 0 } = {}) {
    if (!widget) return widget;
    const modernLayout = nativeDOMPanelLayoutSupported(widget);
    const getPanelHeight = () => panelHeightFrom(panelHeight);
    const minimumWidth = finiteNonNegative(minWidth);
    const options = ensureNativeWidgetOptions(widget);
    widget.serialize = false;
    options.serialize = false;
    options.margin = DOM_PANEL_GUTTER;
    options.getMinHeight ??= getPanelHeight;
    options.getMaxHeight ??= getPanelHeight;
    options.getHeight ??= getPanelHeight;
    widget._awiwDOMPanel = true;
    bindDOMPanelWidgetWidthToNode(widget);
    // Official Nodes 2.0's arranger checks computeSize before
    // computeLayoutSize. Shadow an inherited legacy computeSize so the modern
    // growable/fixed layout contract can actually run. Older renderers keep the
    // compact computeSize fallback.
    widget.computeSize = modernLayout
        ? undefined
        : (width) => [
            width,
            domPanelLegacyWidgetHeight(getPanelHeight),
        ];
    widget.computeLayoutSize = () => {
        const height = domPanelLayoutWidgetHeight(getPanelHeight);
        return {
            minHeight: height,
            maxHeight: height,
            minWidth: minimumWidth,
        };
    };
    markDOMPanelRoot(widget, getPanelHeight, { modernLayout });
    return widget;
}


// Resizable DOM panels need two different height contracts:
//
// - the live DOM/layout height follows the user's current node size;
// - legacy LiteGraph computeSize() must keep returning the compact floor.
//
// Feeding the live expanded height back through computeSize() makes the legacy
// arranger add its widget spacing again. Its resulting node height then flows
// through onResize(), grows the panel, and repeats forever. Keep that renderer
// compatibility rule in one place so new resizable panels do not reintroduce
// the same vertical-growth feedback loop.
export function configureResizableDOMPanelWidget(widget, {
    node = null,
    panelHeight,
    setPanelHeight = null,
    serializeCompactWhileOpen = true,
    manageDisclosures = true,
    minPanelHeight = 0,
    maxPanelHeight = Number.MAX_SAFE_INTEGER,
    minWidth = 0,
} = {}) {
    if (!widget) return widget;
    if (node && !widget.node) widget.node = node;
    const minimumHeight = panelHeightFrom(minPanelHeight);
    const maximumHeight = Math.max(
        minimumHeight,
        panelHeightFrom(maxPanelHeight),
    );
    const minimumWidth = finiteNonNegative(minWidth);
    const liveHeight = () => Math.min(
        maximumHeight,
        Math.max(minimumHeight, panelHeightFrom(panelHeight)),
    );
    const options = ensureNativeWidgetOptions(widget);

    configureDOMPanelWidget(widget, {
        panelHeight: () => minimumHeight,
        minWidth: minimumWidth,
    });
    options.getMinHeight = () => minimumHeight;
    options.getMaxHeight = () => maximumHeight;
    options.getHeight = liveHeight;
    widget.computeLayoutSize = () => ({
        minHeight: domPanelLayoutWidgetHeight(minimumHeight),
        maxHeight: domPanelLayoutWidgetHeight(maximumHeight),
        minWidth: minimumWidth,
    });
    markDOMPanelRoot(widget, minimumHeight, {
        modernLayout: nativeDOMPanelLayoutSupported(widget),
    });
    if (manageDisclosures) {
        configureDOMPanelDisclosures(widget, {
            node: node ?? widget.node,
            liveHeight,
            setLiveHeight: setPanelHeight,
            minimumHeight,
            maximumHeight,
            serializeCompactWhileOpen,
        });
    }
    return widget;
}


// Nodes 2.0 may acknowledge a programmatic node.setSize() on a later layout
// pass instead of during the call itself. Controllers traditionally guard
// setSize() with a synchronous boolean, so that delayed acknowledgement can be
// mistaken for a fresh user resize. A particularly visible failure is:
//
//   open configure -> close configure -> delayed "open" resize arrives
//
// The stale expanded height then becomes the persisted compact height and
// leaves a blank tail below the panel. Keep programmatic targets only while the
// renderer is settling them. A numeric history with a long timeout is unsafe:
// a user can deliberately drag back to the same size and that real resize would
// be swallowed as feedback. Two animation frames cover the ResizeObserver /
// layout-store echo while keeping the guard shorter than a human resize gesture.
export const DOM_PANEL_RESIZE_FEEDBACK_SETTLE_FRAMES = 2;
const DOM_PANEL_RESIZE_FEEDBACK_LIMIT = 12;
const DOM_PANEL_RESIZE_EPSILON = 0.5;
const domPanelResizeFeedback = new WeakMap();


function normalizedDOMPanelNodeSize(size) {
    if (
        size === null
        || size === undefined
        || (typeof size !== "object" && typeof size !== "function")
        || !Number.isFinite(Number(size.length))
        || Number(size.length) < 2
    ) return null;
    const width = Number(size[0]);
    const height = Number(size[1]);
    if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
    return [width, height];
}


function sameDOMPanelNodeSize(left, right) {
    return Math.abs(left[0] - right[0]) <= DOM_PANEL_RESIZE_EPSILON
        && Math.abs(left[1] - right[1]) <= DOM_PANEL_RESIZE_EPSILON;
}


function scheduleDOMPanelResizeFeedbackSettle(node, state) {
    const generation = state.generation;
    const clearCurrent = () => {
        const current = domPanelResizeFeedback.get(node);
        if (current?.generation === generation && !current.held) {
            domPanelResizeFeedback.delete(node);
        }
    };
    const requestFrame = globalThis.requestAnimationFrame;
    if (typeof requestFrame === "function") {
        let frames = DOM_PANEL_RESIZE_FEEDBACK_SETTLE_FRAMES;
        const advance = () => {
            const current = domPanelResizeFeedback.get(node);
            if (current?.generation !== generation) return;
            frames -= 1;
            if (frames > 0) {
                requestFrame(advance);
            } else {
                clearCurrent();
            }
        };
        requestFrame(advance);
        return;
    }

    // Unit-test/non-browser runtimes have no animation clock. A double
    // microtask preserves the asynchronous contract without leaving timers
    // alive, while production ComfyUI always uses the animation-frame path.
    const enqueue = typeof globalThis.queueMicrotask === "function"
        ? globalThis.queueMicrotask.bind(globalThis)
        : (callback) => Promise.resolve().then(callback);
    enqueue(() => enqueue(clearCurrent));
}


export function rememberDOMPanelNodeSize(node, size) {
    const normalized = normalizedDOMPanelNodeSize(size);
    if (!node || !normalized) return normalized;
    const previous = domPanelResizeFeedback.get(node);
    const state = previous ?? {
        generation: 0,
        latest: null,
        records: [],
        restoring: false,
        held: false,
    };
    state.generation += 1;
    state.latest = [...normalized];
    if (!state.records.some((record) => sameDOMPanelNodeSize(record, normalized))) {
        state.records.push([...normalized]);
    }
    if (state.records.length > DOM_PANEL_RESIZE_FEEDBACK_LIMIT) {
        state.records.splice(0, state.records.length - DOM_PANEL_RESIZE_FEEDBACK_LIMIT);
    }
    domPanelResizeFeedback.set(node, state);
    scheduleDOMPanelResizeFeedbackSettle(node, state);
    return normalized;
}


function holdDOMPanelResizeFeedback(node, size) {
    const normalized = rememberDOMPanelNodeSize(node, size);
    const state = node ? domPanelResizeFeedback.get(node) : null;
    if (state) state.held = true;
    return normalized;
}


function releaseDOMPanelResizeFeedback(node) {
    const state = node ? domPanelResizeFeedback.get(node) : null;
    if (!state) return;
    state.held = false;
    state.generation += 1;
    scheduleDOMPanelResizeFeedbackSettle(node, state);
}


export function setDOMPanelNodeSize(node, size) {
    const normalized = rememberDOMPanelNodeSize(node, size);
    if (!node || !normalized) return normalized;
    node.setSize?.([...normalized]);
    return normalized;
}


export function isDOMPanelResizeFeedback(node, size) {
    const normalized = normalizedDOMPanelNodeSize(size);
    if (!node || !normalized) return false;
    const state = domPanelResizeFeedback.get(node);
    if (state?.restoring) return true;
    let matched = Boolean(
        state?.records.some((record) => sameDOMPanelNodeSize(record, normalized)),
    );
    if (!matched && state?.held) {
        // Nodes 2.0 can emit an allocated intermediate height between the
        // compact and expanded targets while its DOM widget is being arranged.
        // During the short disclosure transition that value is renderer
        // feedback, not a user's resize. Width changes remain authoritative.
        const knownWidths = [
            normalizedDOMPanelNodeSize(state.latest),
            ...(state.records ?? []).map(normalizedDOMPanelNodeSize),
        ]
            .filter(Boolean)
            .map((entry) => entry[0]);
        matched = knownWidths.some(
            (width) => Math.abs(width - normalized[0]) <= DOM_PANEL_RESIZE_EPSILON,
        );
    }
    if (!matched) {
        // Any different resize is authoritative user/renderer input. Forget
        // older programmatic targets immediately so a user who deliberately
        // drags to a new size is never rewritten by delayed feedback state.
        domPanelResizeFeedback.delete(node);
        return false;
    }

    // LGraphNode.setSize assigns `node.size` before calling onResize, and the
    // Nodes 2.0 ResizeObserver/layout-store bridge can replay an older size the
    // same way. Restore through the official setSize path so Nodes 2.0's
    // separate layout store is updated too; `restoring` prevents recursion.
    const latest = normalizedDOMPanelNodeSize(state.latest);
    const current = normalizedDOMPanelNodeSize(node.size);
    if (latest && (!current || !sameDOMPanelNodeSize(current, latest))) {
        state.restoring = true;
        try {
            if (typeof node.setSize === "function") {
                node.setSize([...latest]);
            } else {
                node.size = [...latest];
            }
        } finally {
            state.restoring = false;
        }
        node.graph?.setDirtyCanvas?.(true, true);
    }
    return true;
}


export function clearDOMPanelResizeFeedback(node) {
    if (node) domPanelResizeFeedback.delete(node);
}


// Nodes 2.0 renders its resize handles in the document-level node shell while
// DOM widgets can be teleported elsewhere.  Listening from every panel root is
// therefore both incomplete and wasteful.  Keep one capture listener set per
// document and fan a real handle gesture out to the policy registered for the
// matching data-node-id.
const DOM_PANEL_RESIZE_HANDLE_CURSOR = /(?:^|\s)cursor-(?:n|ne|e|se|s|sw|w|nw)-resize(?:\s|$)/;
const DOM_PANEL_RESIZE_HANDLE_DIRECTION = /(?:^|\s)cursor-(n|ne|e|se|s|sw|w|nw)-resize(?:\s|$)/;
const domPanelPointerTrackersByDocument = new WeakMap();


function DOMPanelPointerEventPath(event) {
    const composed = event?.composedPath?.();
    if (Array.isArray(composed) && composed.length > 0) return composed;
    return event?.target ? [event.target] : [];
}


function DOMPanelPointerClassName(target) {
    const direct = typeof target?.className === "string"
        ? target.className
        : target?.className?.baseVal;
    if (typeof direct === "string") return direct;
    const attribute = target?.getAttribute?.("class");
    return typeof attribute === "string" ? attribute : "";
}


function DOMPanelPointerResizeAxes(path) {
    for (const target of path) {
        const direction = DOMPanelPointerClassName(target)
            .match(DOM_PANEL_RESIZE_HANDLE_DIRECTION)?.[1];
        if (!direction) continue;
        return {
            horizontal: /[ew]/u.test(direction),
            vertical: /[ns]/u.test(direction),
        };
    }
    return { horizontal: false, vertical: false };
}


function DOMPanelPointerNodeId(path) {
    for (const target of path) {
        const value = target?.dataset?.nodeId
            ?? target?.getAttribute?.("data-node-id");
        if (value !== undefined && value !== null && String(value) !== "") {
            return String(value);
        }
        const nodeElement = target?.closest?.("[data-node-id]");
        const closestValue = nodeElement?.dataset?.nodeId
            ?? nodeElement?.getAttribute?.("data-node-id");
        if (
            closestValue !== undefined
            && closestValue !== null
            && String(closestValue) !== ""
        ) {
            return String(closestValue);
        }
    }
    return null;
}


function DOMPanelPointerKey(event) {
    return event?.pointerId ?? "awiw-primary-pointer";
}


function scheduleDOMPanelPointerSettle(registration) {
    registration.settleGeneration += 1;
    const generation = registration.settleGeneration;
    registration.settling = true;
    const finish = () => {
        if (!registration.mounted
            || registration.settleGeneration !== generation
            || registration.activePointers.size > 0) {
            return;
        }
        try {
            const settledSize = normalizedDOMPanelNodeSize(
                registration.node?.size,
            );
            if (
                settledSize
                && typeof registration.onManualResizeSettled === "function"
            ) {
                registration.onManualResizeSettled([...settledSize]);
            }
        } catch {
            // A controller callback must never strand the shared tracker in its
            // settling state or break resize handling for unrelated nodes.
        } finally {
            registration.settling = false;
        }
    };
    const requestFrame = globalThis.requestAnimationFrame;
    if (typeof requestFrame === "function") {
        let frames = DOM_PANEL_RESIZE_FEEDBACK_SETTLE_FRAMES;
        const advance = () => {
            if (!registration.mounted
                || registration.settleGeneration !== generation) {
                return;
            }
            frames -= 1;
            if (frames > 0) requestFrame(advance);
            else finish();
        };
        requestFrame(advance);
        return;
    }
    const enqueue = typeof globalThis.queueMicrotask === "function"
        ? globalThis.queueMicrotask.bind(globalThis)
        : (callback) => Promise.resolve().then(callback);
    enqueue(() => enqueue(finish));
}


function createDOMPanelPointerTracker(documentRef) {
    const registrations = new Set();
    const activeByPointer = new Map();
    const pointerDown = (event) => {
        if (event?.button !== undefined && event.button !== 0) return;
        const path = DOMPanelPointerEventPath(event);
        if (!path.some((target) => (
            DOM_PANEL_RESIZE_HANDLE_CURSOR.test(DOMPanelPointerClassName(target))
        ))) {
            return;
        }
        const nodeId = DOMPanelPointerNodeId(path);
        const matches = nodeId === null
            ? []
            : [...registrations].filter((registration) => {
                const currentNodeId = registration?.node?.id;
                return registration.mounted
                    && currentNodeId !== undefined
                    && currentNodeId !== null
                    && String(currentNodeId) === nodeId;
            });
        if (!matches.length) return;
        const pointerKey = DOMPanelPointerKey(event);
        const axes = DOMPanelPointerResizeAxes(path);
        const active = new Set(matches);
        activeByPointer.set(pointerKey, active);
        for (const registration of active) {
            registration.settleGeneration += 1;
            registration.settling = false;
            registration.activePointers.add(pointerKey);
            registration.activeAxes ??= new Map();
            registration.activeAxes.set(pointerKey, axes);
            try {
                registration.onManualResizeStarted?.({
                    axes: { ...axes },
                    node: registration.node,
                    pointerKey,
                });
            } catch {
                // Detection callbacks never own the document-level tracker.
            }
        }
    };
    const finishPointer = (event) => {
        const pointerKey = DOMPanelPointerKey(event);
        const active = activeByPointer.get(pointerKey);
        if (!active) return;
        activeByPointer.delete(pointerKey);
        for (const registration of active) {
            const axes = registration.activeAxes?.get(pointerKey)
                ?? { horizontal: false, vertical: false };
            registration.activeAxes?.delete(pointerKey);
            registration.activePointers.delete(pointerKey);
            if (registration.activePointers.size === 0) {
                if (typeof registration.onManualResizeEnded === "function") {
                    registration.settling = false;
                    try {
                        registration.onManualResizeEnded({
                            axes: { ...axes },
                            node: registration.node,
                            pointerKey,
                            size: normalizedDOMPanelNodeSize(registration.node?.size),
                        });
                    } catch {
                        // Detection callbacks never own the document-level tracker.
                    }
                } else {
                    scheduleDOMPanelPointerSettle(registration);
                }
            }
        }
    };
    documentRef.addEventListener("pointerdown", pointerDown, true);
    documentRef.addEventListener("pointerup", finishPointer, true);
    documentRef.addEventListener("pointercancel", finishPointer, true);

    return {
        registrations,
        activeByPointer,
        register(registration) {
            registrations.add(registration);
        },
        unregister(registration) {
            registrations.delete(registration);
            registration.mounted = false;
            registration.settleGeneration += 1;
            registration.settling = false;
            registration.activePointers.clear();
            registration.activeAxes?.clear();
            for (const [pointerKey, active] of activeByPointer) {
                active.delete(registration);
                if (active.size === 0) activeByPointer.delete(pointerKey);
            }
        },
        dispose() {
            documentRef.removeEventListener("pointerdown", pointerDown, true);
            documentRef.removeEventListener("pointerup", finishPointer, true);
            documentRef.removeEventListener("pointercancel", finishPointer, true);
            registrations.clear();
            activeByPointer.clear();
            domPanelPointerTrackersByDocument.delete(documentRef);
        },
    };
}


function DOMPanelPointerTracker(documentRef) {
    if ((!documentRef || typeof documentRef !== "object")
        && typeof documentRef !== "function") {
        return null;
    }
    if (typeof documentRef.addEventListener !== "function"
        || typeof documentRef.removeEventListener !== "function") {
        return null;
    }
    let tracker = domPanelPointerTrackersByDocument.get(documentRef);
    if (!tracker) {
        tracker = createDOMPanelPointerTracker(documentRef);
        domPanelPointerTrackersByDocument.set(documentRef, tracker);
    }
    return tracker;
}


// Pointer/canvas resize detection without any layout authority. New layout
// owners can reuse the one-listener-per-document tracker without also adopting
// the legacy compact-size policy or its size-write/restore behavior.
export function createDOMPanelManualResizeTracker({
    node,
    documentRef = globalThis.document ?? null,
    isCanvasResizeActive = null,
    onManualResizeStarted = null,
    onManualResizeEnded = null,
    onManualResizeSettled = null,
} = {}) {
    let tracker = null;
    let registration = null;
    let mounted = false;

    const api = {
        mount() {
            if (mounted) return api;
            mounted = true;
            tracker = DOMPanelPointerTracker(documentRef);
            if (tracker) {
                registration = {
                    node,
                    activePointers: new Set(),
                    activeAxes: new Map(),
                    settleGeneration: 0,
                    settling: false,
                    mounted: true,
                    onManualResizeStarted,
                    onManualResizeEnded,
                    onManualResizeSettled,
                };
                tracker.register(registration);
            }
            return api;
        },
        dispose() {
            if (!mounted) return;
            if (tracker && registration) {
                tracker.unregister(registration);
                if (tracker.registrations.size === 0) tracker.dispose();
            }
            tracker = null;
            registration = null;
            mounted = false;
        },
        isActive() {
            let canvasResize = false;
            if (typeof isCanvasResizeActive === "function") {
                try {
                    canvasResize = Boolean(isCanvasResizeActive(node));
                } catch {
                    canvasResize = false;
                }
            }
            return canvasResize || Boolean(
                registration?.activePointers.size > 0
                || registration?.settling,
            );
        },
        activeAxes() {
            if (!registration?.activeAxes?.size) return null;
            const axes = { horizontal: false, vertical: false };
            for (const current of registration.activeAxes.values()) {
                axes.horizontal ||= current?.horizontal === true;
                axes.vertical ||= current?.vertical === true;
            }
            return axes;
        },
        get mounted() {
            return mounted;
        },
    };
    return api;
}


// Low-level compact-layout authority shared by DOM-backed node controllers.
//
// This policy intentionally does not own <details> disclosure sessions or infer
// panel chrome. A controller records the exact compact node/panel pair, calls
// restore() only while its disclosure is closed, and continues to own its own
// panel-height calculation. In return, the policy distinguishes actual canvas
// or Nodes 2.0 handle gestures from passive layout-store replays and restores
// the last authoritative compact size after a tab remount.
export function createDOMPanelCompactResizePolicy({
    node,
    root = null,
    documentRef = root?.ownerDocument ?? globalThis.document ?? null,
    isCanvasResizeActive = null,
    onManualResizeSettled = null,
} = {}) {
    let tracker = null;
    let registration = null;
    let mounted = false;
    let compactSize = null;
    let compactPanelHeight = null;
    let compactEstablished = false;

    const policy = {
        mount() {
            if (mounted) return policy;
            mounted = true;
            tracker = DOMPanelPointerTracker(documentRef);
            if (tracker) {
                registration = {
                    node,
                    activePointers: new Set(),
                    settleGeneration: 0,
                    settling: false,
                    mounted: true,
                    onManualResizeSettled,
                };
                tracker.register(registration);
            }
            return policy;
        },
        dispose() {
            if (tracker && registration) {
                tracker.unregister(registration);
                if (tracker.registrations.size === 0) tracker.dispose();
            }
            tracker = null;
            registration = null;
            mounted = false;
            clearDOMPanelResizeFeedback(node);
        },
        record(size, panelHeight, { established = true } = {}) {
            const normalized = normalizedDOMPanelNodeSize(size);
            const normalizedPanelHeight = Number(panelHeight);
            if (!normalized
                || !Number.isFinite(normalizedPanelHeight)
                || normalizedPanelHeight < 0) {
                return null;
            }
            compactSize = [...normalized];
            compactPanelHeight = normalizedPanelHeight;
            compactEstablished = Boolean(established);
            return {
                size: [...compactSize],
                panelHeight: compactPanelHeight,
                established: compactEstablished,
            };
        },
        restore(candidate, { applyPanelHeight = null } = {}) {
            const normalized = normalizedDOMPanelNodeSize(candidate);
            if (!node || !normalized || !compactEstablished || !compactSize) {
                return false;
            }
            if (policy.isManualResizeInProgress()) return false;
            if (typeof applyPanelHeight === "function"
                && compactPanelHeight !== null) {
                applyPanelHeight(compactPanelHeight);
            }
            if (!sameDOMPanelNodeSize(normalized, compactSize)) {
                setDOMPanelNodeSize(node, compactSize);
                if (typeof node.setDirtyCanvas === "function") {
                    node.setDirtyCanvas(true, true);
                } else {
                    node.graph?.setDirtyCanvas?.(true, true);
                }
            }
            return true;
        },
        isManualResizeInProgress() {
            let canvasResize = false;
            if (typeof isCanvasResizeActive === "function") {
                try {
                    canvasResize = Boolean(isCanvasResizeActive(node));
                } catch {
                    canvasResize = false;
                }
            }
            return canvasResize || Boolean(
                registration?.activePointers.size > 0
                || registration?.settling,
            );
        },
        clear() {
            compactSize = null;
            compactPanelHeight = null;
            compactEstablished = false;
            clearDOMPanelResizeFeedback(node);
        },
        get compactSize() {
            return compactSize ? [...compactSize] : null;
        },
        get compactPanelHeight() {
            return compactPanelHeight;
        },
        get established() {
            return compactEstablished;
        },
    };
    return policy;
}


export function applyDOMPanelBox(root, panelHeight, _nodeOrWidth = null) {
    if (!root?.style) return;
    root.style.height = `${panelHeightFrom(panelHeight)}px`;
    // Comfy owns the DOM-widget wrapper geometry. Its width can change when the
    // graph zoom, viewport, or right sidebar changes. Pinning the child to the
    // node's serialized pixel width leaves that stale width behind and makes
    // every panel protrude from its canvas node. Always follow the live wrapper.
    root.style.width = "100%";
    root.style.maxWidth = "100%";
    root.style.minWidth = "0";
    root.style.boxSizing = "border-box";
}


export function domPanelNodeHeight(panelHeight, chromeHeight = 0) {
    return panelHeightFrom(panelHeight) + finiteNonNegative(chromeHeight);
}


export function positionedDOMPanelNodeHeight(panelHeight, widgetStartY = 0) {
    // DOMWidget places the visible root one margin below the widget's y.
    // Adding a second margin after the root gives dynamic-slot nodes the same
    // exact bottom gutter as their left and right edges.
    return panelHeightFrom(panelHeight)
        + finiteNonNegative(widgetStartY)
        + DOM_PANEL_GUTTER * 2;
}


export function socketlessDOMPanelNodeHeight(
    panelHeight,
    widgetStartInset = SOCKETLESS_WIDGET_START_INSET,
) {
    return domPanelNodeHeight(
        panelHeight,
        DOM_PANEL_GUTTER * 2 + finiteNonNegative(widgetStartInset),
    );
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


function normalizedNativeWidgets(widgets) {
    if (!widgets) return [];
    const values = Array.isArray(widgets)
        ? widgets
        : typeof widgets[Symbol.iterator] === "function"
            ? [...widgets]
            : typeof widgets === "object"
                ? Object.values(widgets)
                : [];
    return values.filter(Boolean);
}


export function createDOMPanelNativeWidgetBridge({
    nativeWidgets = [],
    nativeTypeKey = "_awiwNativeWidgetType",
} = {}) {
    let active = false;
    let domWidget = null;
    let root = null;
    let widgets = new Set(normalizedNativeWidgets(nativeWidgets));

    const restoreAll = (collection = widgets) => {
        for (const widget of collection) restoreNativeWidget(widget, nativeTypeKey);
    };
    const hideAll = () => {
        for (const widget of widgets) hideNativeWidget(widget, nativeTypeKey);
    };

    const bridge = {
        get active() { return active; },
        get domWidget() { return domWidget; },

        replace(nextWidgets = []) {
            const next = new Set(normalizedNativeWidgets(nextWidgets));
            for (const widget of widgets) {
                if (!next.has(widget)) restoreNativeWidget(widget, nativeTypeKey);
            }
            widgets = next;
            if (active) hideAll();
            else restoreAll();
            return bridge;
        },

        mount(candidate, expectedRoot = null, nextWidgets = null) {
            if (nextWidgets !== null) bridge.replace(nextWidgets);
            const candidateRoot = candidate?.element ?? null;
            const valid = Boolean(
                candidate
                && candidate._awiwDOMPanel === true
                && candidateRoot
                && (!expectedRoot || candidateRoot === expectedRoot),
            );
            if (!valid) {
                bridge.teardown();
                return false;
            }
            domWidget = candidate;
            root = expectedRoot ?? candidateRoot;
            active = true;
            hideAll();
            return true;
        },

        teardown() {
            active = false;
            domWidget = null;
            root = null;
            restoreAll();
            return bridge;
        },
    };
    return bridge;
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

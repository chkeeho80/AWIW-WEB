import {
    DOM_PANEL_GUTTER,
    applyDOMPanelBox,
    configureResizableDOMPanelWidget,
    createDOMPanelManualResizeTracker,
    measureDOMPanelIntrinsicHeight,
    positionedDOMPanelNodeHeight,
} from "./dom.js";


export const CONTENT_FIT_LAYOUT_VERSION = 1;
export const CONTENT_FIT_LAYOUT_PROPERTY = "awiw_content_fit_layout";
export const CONTENT_FIT_PANEL_MIN_HEIGHT = 1;
export const CONTENT_FIT_PANEL_MAX_HEIGHT = 4096;
export const CONTENT_FIT_BOTTOM_PADDING = 8;
export const CONTENT_FIT_SIZE_EPSILON = 0.5;
// Match ComfyUI 1.47.12's Nodes 2.0 resize-handle floor. Preferred AUTO width
// is a starting size, not a lower bound for an explicit user gesture.
export const CONTENT_FIT_MINIMUM_WIDTH = 225;
export const CONTENT_FIT_WIDTHS = Object.freeze({
    compact: 330,
    standard: 410,
    wide: 520,
});


const contentFitOwnerByNode = new WeakMap();


function finiteNumber(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}


function bounded(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, finiteNumber(value, minimum)));
}


function normalizedSize(size) {
    if (
        size === null
        || size === undefined
        || (typeof size !== "object" && typeof size !== "function")
        || !Number.isFinite(Number(size.length))
        || Number(size.length) < 2
    ) return null;
    const width = Number(size[0]);
    const height = Number(size[1]);
    if (!Number.isFinite(width) || width <= 0) return null;
    if (!Number.isFinite(height) || height < 0) return null;
    return [width, height];
}


function sameSize(left, right, epsilon = CONTENT_FIT_SIZE_EPSILON) {
    const a = normalizedSize(left);
    const b = normalizedSize(right);
    return Boolean(
        a
        && b
        && Math.abs(a[0] - b[0]) <= epsilon
        && Math.abs(a[1] - b[1]) <= epsilon
    );
}


function stageNodes2DOMSize(root, node, size, referenceSize = null) {
    const targetSize = normalizedSize(size);
    const liveSize = normalizedSize(node?.size);
    if (!targetSize || !liveSize) return "none";
    const referenceSizes = [normalizedSize(referenceSize), liveSize]
        .filter(Boolean);

    let nodeElement = null;
    try {
        nodeElement = root?.closest?.("[data-node-id]") ?? null;
    } catch {
        return "none";
    }
    if (!nodeElement || nodeElement.isConnected === false) return "none";

    const elementNodeId = nodeElement.dataset?.nodeId
        ?? nodeElement.getAttribute?.("data-node-id");
    if (
        elementNodeId !== null
        && elementNodeId !== undefined
        && node?.id !== null
        && node?.id !== undefined
        && String(elementNodeId) !== String(node.id)
    ) return "none";

    const style = nodeElement.style;
    if (typeof style?.setProperty !== "function") return "none";

    const collapsed = (
        nodeElement.dataset?.collapsed !== undefined
        || nodeElement.hasAttribute?.("data-collapsed")
    );
    if (collapsed) {
        // Comfy preserves expanded geometry in the `-x` variables while a node
        // is collapsed. Its layout-store watcher deliberately returns early in
        // that state, so a store-only setSize would leave the old width there
        // and restore it on expand. Keep the preserved DOM geometry authoritative
        // before synchronously updating LiteGraph below; a collapsed node has no
        // visible outer-size observation to await.
        const currentExpandedHeight = Number.parseFloat(
            style.getPropertyValue?.("--node-height-x") ?? "",
        );
        const titleHeight = referenceSizes
            .map((candidate) => currentExpandedHeight - candidate[1])
            .find((candidate) => (
                Number.isFinite(candidate)
                && candidate >= 0
                && candidate <= 128
            )) ?? null;
        style.setProperty("--node-width-x", `${targetSize[0]}px`);
        if (Number.isFinite(titleHeight)) {
            style.setProperty(
                "--node-height-x",
                `${targetSize[1] + titleHeight}px`,
            );
        }
        return "collapsed";
    }

    let nodeRect = null;
    try {
        nodeRect = nodeElement.getBoundingClientRect?.() ?? null;
    } catch {
        nodeRect = null;
    }
    if (nodeRect && (nodeRect.width <= 0 || nodeRect.height <= 0)) return "none";

    // Nodes 2.0's own pointer-resize path changes these DOM variables first and
    // lets its shared ResizeObserver publish the new layout and remeasure slot
    // offsets.  Calling node.setSize() first reverses that order: the layout
    // store can already equal the later DOM measurement, so its outer-node RO
    // takes the equality fast path while a workflow-tab replay leaves the old
    // slot/link endpoint cached.  Stage the real DOM geometry before the public
    // LiteGraph size write so Comfy receives the same signal/order as a handle
    // resize. Legacy canvas nodes and detached Vue nodes simply use the existing
    // node.setSize() fallback below; collapsed Vue nodes are handled above.
    const currentDOMWidth = Number.parseFloat(
        style.getPropertyValue?.("--node-width") ?? "",
    );
    if (
        !Number.isFinite(currentDOMWidth)
        || Math.abs(currentDOMWidth - targetSize[0]) > CONTENT_FIT_SIZE_EPSILON
    ) {
        style.setProperty("--node-width", `${targetSize[0]}px`);
    }

    const currentDOMHeight = Number.parseFloat(
        style.getPropertyValue?.("--node-height") ?? "",
    );
    const titleHeight = referenceSizes
        .map((candidate) => currentDOMHeight - candidate[1])
        .find((candidate) => (
            Number.isFinite(candidate)
            && candidate >= 0
            && candidate <= 128
        )) ?? null;
    if (Number.isFinite(titleHeight)) {
        const targetDOMHeight = targetSize[1] + titleHeight;
        if (
            !Number.isFinite(currentDOMHeight)
            || Math.abs(currentDOMHeight - targetDOMHeight)
                > CONTENT_FIT_SIZE_EPSILON
        ) {
            style.setProperty("--node-height", `${targetDOMHeight}px`);
        }
    }
    // Return active even when the variables already match. A prior staged write
    // may still be waiting for Nodes 2.0's ResizeObserver/layout-store bridge;
    // forcing an immediate store-first write here would recreate the stale-slot
    // equality race this staging is designed to avoid.
    return "active";
}


function widthForClass(widthClass) {
    if (Number.isFinite(Number(widthClass))) {
        return Math.max(0, Number(widthClass));
    }
    return CONTENT_FIT_WIDTHS[String(widthClass ?? "standard")]
        ?? CONTENT_FIT_WIDTHS.standard;
}


function normalizedViewRelations(relations) {
    const result = new Map();
    const entries = relations instanceof Map
        ? relations.entries()
        : Object.entries(relations ?? {});
    for (const [rawView, rawRelation] of entries) {
        const view = String(rawView ?? "").trim();
        const relation = typeof rawRelation === "string"
            ? { base: rawRelation, mode: "append" }
            : (rawRelation ?? {});
        const base = String(relation.base ?? relation.parent ?? "").trim();
        const mode = String(relation.mode ?? "append").trim().toLowerCase();
        if (!view || !base || view === base || mode !== "append") continue;
        result.set(view, { base, mode });
    }
    return result;
}


function defaultRequestFrame(callback) {
    if (typeof globalThis.requestAnimationFrame === "function") {
        return globalThis.requestAnimationFrame(callback);
    }
    const enqueue = typeof globalThis.queueMicrotask === "function"
        ? globalThis.queueMicrotask.bind(globalThis)
        : (task) => Promise.resolve().then(task);
    enqueue(callback);
    return null;
}


function defaultCancelFrame(frameId) {
    if (frameId !== null && typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(frameId);
    }
}


function defaultMeasureContentHeight(content, { root = null } = {}) {
    if (content === root) {
        return measureDOMPanelIntrinsicHeight(root);
    }
    const scrollHeight = Math.ceil(finiteNumber(content?.scrollHeight));
    const offsetHeight = Math.ceil(finiteNumber(content?.offsetHeight));
    const clientHeight = Math.ceil(finiteNumber(content?.clientHeight));
    // getBoundingClientRect() includes the canvas CSS transform. Treating that
    // visual height as intrinsic layout geometry makes every zoom-in enlarge
    // the node and leave an empty tail below otherwise unchanged content.
    // scroll/offset/client metrics stay in the element's logical CSS pixels.
    return Math.max(0, scrollHeight, offsetHeight, clientHeight);
}


function captureProperties(target, names) {
    const captured = new Map();
    if (!target || (typeof target !== "object" && typeof target !== "function")) {
        return captured;
    }
    for (const name of names) {
        captured.set(name, {
            descriptor: Object.getOwnPropertyDescriptor(target, name) ?? null,
            hadOwn: Object.prototype.hasOwnProperty.call(target, name),
        });
    }
    return captured;
}


function restoreProperties(target, captured) {
    if (!target || !captured) return;
    for (const [name, snapshot] of captured) {
        try {
            if (snapshot.hadOwn && snapshot.descriptor) {
                Object.defineProperty(target, name, snapshot.descriptor);
            } else {
                delete target[name];
            }
        } catch {
            // A host may replace a configurable property with an immutable one.
        }
    }
}


function safeCall(callback, ...args) {
    if (typeof callback !== "function") return undefined;
    try {
        return callback(...args);
    } catch {
        return undefined;
    }
}


function storedLayoutState(node, propertyName, minimum, maximum, minimumWidth) {
    const stored = node?.properties?.[propertyName];
    if (!stored || stored.version !== CONTENT_FIT_LAYOUT_VERSION) {
        return { manualWidth: null, views: new Map() };
    }
    const storedWidth = Number(stored.manualWidth);
    const manualWidth = Number.isFinite(storedWidth) && storedWidth > 0
        ? Math.max(minimumWidth, storedWidth)
        : null;
    const views = stored.views;
    if (!views || typeof views !== "object" || Array.isArray(views)) {
        return { manualWidth, views: new Map() };
    }
    const result = new Map();
    for (const [key, value] of Object.entries(views)) {
        const height = Number(value?.manualPanelHeight);
        const nodeHeight = Number(value?.manualNodeHeight);
        if (
            !key
            || (!Number.isFinite(height) && !Number.isFinite(nodeHeight))
        ) continue;
        result.set(key, {
            manualPanelHeight: Number.isFinite(height)
                ? bounded(height, minimum, maximum)
                : null,
            manualNodeHeight: Number.isFinite(nodeHeight) && nodeHeight > 0
                ? nodeHeight
                : null,
            naturalPanelHeight: null,
        });
    }
    return { manualWidth, views: result };
}


function persistLayoutState(node, propertyName, manualWidth, viewStates) {
    if (!node) return;
    const views = {};
    for (const [key, state] of viewStates) {
        const hasPanelHeight = Number.isFinite(state?.manualPanelHeight);
        const hasNodeHeight = Number.isFinite(state?.manualNodeHeight)
            && state.manualNodeHeight > 0;
        if (!hasPanelHeight && !hasNodeHeight) continue;
        views[key] = {
            ...(hasPanelHeight ? { manualPanelHeight: state.manualPanelHeight } : {}),
            ...(hasNodeHeight ? { manualNodeHeight: state.manualNodeHeight } : {}),
        };
    }
    node.properties ??= {};
    const hasManualWidth = Number.isFinite(manualWidth) && manualWidth > 0;
    if (!hasManualWidth && Object.keys(views).length === 0) {
        delete node.properties[propertyName];
        return;
    }
    node.properties[propertyName] = {
        version: CONTENT_FIT_LAYOUT_VERSION,
        ...(hasManualWidth ? { manualWidth } : {}),
        views,
    };
}


function layoutStateSignature(node, propertyName) {
    try {
        return JSON.stringify(node?.properties?.[propertyName] ?? null);
    } catch {
        return "invalid";
    }
}


export function createContentFitLayoutOwner({
    node,
    root,
    content = root,
    widget = null,
    initialView = "main",
    widgetStartY = () => finiteNumber(node?.widgets_start_y),
    nodeHeightForPanel = null,
    panelHeightFromNodeSize = null,
    widthClass = "standard",
    preferredWidth = widthForClass(widthClass),
    minimumWidth = CONTENT_FIT_MINIMUM_WIDTH,
    minPanelHeight = CONTENT_FIT_PANEL_MIN_HEIGHT,
    maxPanelHeight = CONTENT_FIT_PANEL_MAX_HEIGHT,
    bottomPadding = CONTENT_FIT_BOTTOM_PADDING,
    propertyName = CONTENT_FIT_LAYOUT_PROPERTY,
    measureContentHeight = defaultMeasureContentHeight,
    requestFrame = defaultRequestFrame,
    cancelFrame = defaultCancelFrame,
    ResizeObserverClass = globalThis.ResizeObserver,
    documentRef = root?.ownerDocument ?? globalThis.document ?? null,
    isManualResizeActive = null,
    viewRelations = null,
    onCommit = null,
} = {}) {
    if (!node || typeof node !== "object") {
        throw new TypeError("Content-Fit layout requires a node");
    }
    if (!root || typeof root !== "object") {
        throw new TypeError("Content-Fit layout requires a panel root");
    }

    const minimumPanelHeight = Math.max(0, finiteNumber(minPanelHeight, 1));
    const maximumPanelHeight = Math.max(
        minimumPanelHeight,
        finiteNumber(maxPanelHeight, CONTENT_FIT_PANEL_MAX_HEIGHT),
    );
    const sharedBottomPadding = Math.max(0, finiteNumber(bottomPadding));
    const sharedMinimumWidth = Math.max(0, finiteNumber(minimumWidth));
    const sharedPreferredWidth = Math.max(
        sharedMinimumWidth,
        finiteNumber(preferredWidth, sharedMinimumWidth),
    );
    const normalizedRelations = normalizedViewRelations(viewRelations);
    const viewStates = new Map();
    let hydratedLayoutState = null;
    let manualWidth = null;
    let currentView = String(initialView ?? "main") || "main";
    let panelHeight = minimumPanelHeight;
    let phase = "mounting";
    let mounted = false;
    let disposed = false;
    let writing = false;
    let scheduledFrame = null;
    let schedulePending = false;
    let scheduleEpoch = 0;
    let scheduleFramesRemaining = 0;
    let nodes2SizeFrame = null;
    let nodes2SizeEpoch = 0;
    let nodes2SizeTarget = null;
    let layoutFrameSerial = 0;
    let pendingScheduleReason = "content";
    let pendingManualSettle = null;
    let manualGesture = null;
    let expectedSize = null;
    let resizeObserver = null;
    let manualTracker = null;
    let previousOnResize = null;
    let resizeWrapper = null;
    let widgetSnapshot = null;
    let additiveViewSession = null;
    const programmaticTargets = [];
    const disclosureBindings = new Map();

    const hydrateLayoutState = (force = false) => {
        const signature = layoutStateSignature(node, propertyName);
        if (!force && signature === hydratedLayoutState) return false;
        const restored = storedLayoutState(
            node,
            propertyName,
            minimumPanelHeight,
            maximumPanelHeight,
            sharedMinimumWidth,
        );
        manualWidth = restored.manualWidth;
        for (const state of viewStates.values()) {
            state.manualPanelHeight = null;
            state.manualNodeHeight = null;
        }
        for (const [key, restoredState] of restored.views) {
            const state = viewStates.get(key) ?? {
                manualPanelHeight: null,
                manualNodeHeight: null,
                naturalPanelHeight: null,
            };
            state.manualNodeHeight = restoredState.manualNodeHeight;
            state.manualPanelHeight = Number.isFinite(state.manualNodeHeight)
                ? resolvedPanelHeight([
                    manualWidth ?? sharedPreferredWidth,
                    state.manualNodeHeight,
                ])
                : restoredState.manualPanelHeight;
            viewStates.set(key, state);
        }
        hydratedLayoutState = signature;
        return true;
    };

    const persistViewStates = () => {
        const previousSignature = layoutStateSignature(node, propertyName);
        persistLayoutState(node, propertyName, manualWidth, viewStates);
        hydratedLayoutState = layoutStateSignature(node, propertyName);
        if (hydratedLayoutState !== previousSignature) node.graph?.change?.();
    };

    const viewState = (key = currentView) => {
        const normalizedKey = String(key ?? "main") || "main";
        let state = viewStates.get(normalizedKey);
        if (!state) {
            state = {
                manualPanelHeight: null,
                manualNodeHeight: null,
                naturalPanelHeight: null,
            };
            viewStates.set(normalizedKey, state);
        }
        return state;
    };

    const additiveRelation = (key = currentView) => (
        normalizedRelations.get(String(key ?? "")) ?? null
    );

    const captureAdditiveViewBase = (nextView) => {
        const normalizedNextView = String(nextView ?? "") || "main";
        const relation = additiveRelation(normalizedNextView);
        if (!relation || relation.base !== currentView) return null;
        hydrateLayoutState();
        const baseState = viewState(currentView);
        // A staged Nodes 2.0 DOM resize intentionally reaches node.size only
        // after ResizeObserver. During that window the pending/expected target,
        // not the stale layout-store value, is the base view's live geometry.
        const liveNodeSize = normalizedSize(
            nodes2SizeTarget ?? expectedSize ?? node.size,
        );
        const basePanelHeight = Number.isFinite(baseState.manualPanelHeight)
            ? baseState.manualPanelHeight
            : bounded(
                baseState.naturalPanelHeight ?? panelHeight,
                minimumPanelHeight,
                maximumPanelHeight,
            );
        const liveGeometryMatchesBase = Math.abs(panelHeight - basePanelHeight)
            <= CONTENT_FIT_SIZE_EPSILON;
        const baseNodeSize = liveNodeSize
            ? [
                resolvedNodeWidth(),
                Number.isFinite(baseState.manualNodeHeight)
                    ? baseState.manualNodeHeight
                    : liveGeometryMatchesBase
                        ? liveNodeSize[1]
                        : resolvedNodeHeight(basePanelHeight),
            ]
            : null;
        additiveViewSession = {
            baseNaturalHeight: Number.isFinite(baseState.naturalPanelHeight)
                ? baseState.naturalPanelHeight
                : basePanelHeight,
            baseNodeSize: baseNodeSize ? [...baseNodeSize] : null,
            basePanelHeight,
            baseView: currentView,
            expandedView: normalizedNextView,
        };
        return additiveViewSession;
    };

    const activeAdditiveViewSession = () => (
        additiveViewSession?.expandedView === currentView
            ? additiveViewSession
            : null
    );

    const ownsNode = () => contentFitOwnerByNode.get(node) === owner;

    const currentWidgetStartY = () => Math.max(0, finiteNumber(
        typeof widgetStartY === "function" ? widgetStartY() : widgetStartY,
    ));

    // Width classes describe the node's outer AUTO width.  Comfy's Nodes 2.0
    // arranger may replay a larger computeSize() result while mounting a
    // workflow tab; that renderer geometry is not user resize intent.  Only a
    // resize-handle gesture is allowed to replace the canonical AUTO width.
    const resolvedNodeWidth = () => (
        Number.isFinite(manualWidth) && manualWidth > 0
            ? Math.max(sharedMinimumWidth, manualWidth)
            : sharedPreferredWidth
    );

    const resolvedNodeHeight = (height) => {
        if (typeof nodeHeightForPanel === "function") {
            const resolved = Number(nodeHeightForPanel(height, node));
            if (Number.isFinite(resolved) && resolved >= 0) return resolved;
        }
        return positionedDOMPanelNodeHeight(height, currentWidgetStartY());
    };

    const resolvedPanelHeight = (size) => {
        if (typeof panelHeightFromNodeSize === "function") {
            const resolved = Number(panelHeightFromNodeSize(size, node));
            if (Number.isFinite(resolved)) {
                return bounded(resolved, minimumPanelHeight, maximumPanelHeight);
            }
        }
        return bounded(
            size[1] - currentWidgetStartY() - DOM_PANEL_GUTTER * 2,
            minimumPanelHeight,
            maximumPanelHeight,
        );
    };

    const measuredNaturalHeight = () => {
        let measured;
        try {
            measured = measureContentHeight(content, {
                node,
                root,
                view: currentView,
            });
        } catch {
            return null;
        }
        const numericHeight = Number(measured);
        if (!Number.isFinite(numericHeight) || numericHeight <= 0) return null;
        const raw = Math.max(minimumPanelHeight, numericHeight + sharedBottomPadding);
        return {
            raw,
            target: bounded(raw, minimumPanelHeight, maximumPanelHeight),
        };
    };

    const resolvedMeasuredTarget = (state, measurement) => {
        let targetHeight = Number.isFinite(state?.manualPanelHeight)
            ? state.manualPanelHeight
            : measurement?.target;
        let exactNodeHeight = state?.manualNodeHeight ?? null;
        const session = activeAdditiveViewSession();
        if (!session || !measurement) {
            return { exactNodeHeight, targetHeight };
        }

        // An expanded disclosure is not an alternate compact layout. Preserve
        // every pixel allocated to the compact panel (including user-resized
        // flexible regions) and append only the disclosure's intrinsic delta.
        const expansion = Math.max(
            0,
            measurement.raw - session.baseNaturalHeight,
        );
        const additiveFloor = bounded(
            session.basePanelHeight + expansion,
            minimumPanelHeight,
            maximumPanelHeight,
        );
        if (!Number.isFinite(targetHeight) || targetHeight < additiveFloor) {
            targetHeight = additiveFloor;
            exactNodeHeight = session.baseNodeSize
                ? session.baseNodeSize[1] + targetHeight - session.basePanelHeight
                : null;
        }
        return { exactNodeHeight, targetHeight };
    };

    const publishRootState = (state, naturalHeight = null) => {
        root.dataset ??= {};
        root.dataset.awiwContentFitPhase = state;
        root.dataset.awiwContentFitView = currentView;
        if (!root.style) return;
        const needsScroll = Number.isFinite(naturalHeight)
            && naturalHeight > panelHeight + CONTENT_FIT_SIZE_EPSILON;
        root.style.overflowY = needsScroll ? "auto" : "hidden";
        root.style.visibility = "visible";
    };

    const pruneProgrammaticTargets = () => {
        while (
            programmaticTargets.length
            && programmaticTargets[0].expiresAfterFrame <= layoutFrameSerial
        ) {
            programmaticTargets.shift();
        }
    };

    const rememberProgrammaticTarget = (size) => {
        programmaticTargets.push({
            expiresAfterFrame: layoutFrameSerial + 2,
            size: [...size],
        });
        if (programmaticTargets.length > 6) programmaticTargets.shift();
        schedule("programmatic-ack", 2);
    };

    const acknowledgeProgrammaticTarget = (size) => {
        pruneProgrammaticTargets();
        const index = programmaticTargets.findIndex((entry) => sameSize(entry.size, size));
        if (index < 0) return false;
        programmaticTargets.splice(index, 1);
        return true;
    };

    const cancelNodes2SizeWrite = () => {
        nodes2SizeEpoch += 1;
        if (nodes2SizeFrame !== null) safeCall(cancelFrame, nodes2SizeFrame);
        nodes2SizeFrame = null;
        nodes2SizeTarget = null;
    };

    const writeNodeSizeNow = (targetSize) => {
        writing = true;
        try {
            if (typeof node.setSize === "function") {
                node.setSize([...targetSize]);
            } else {
                node.size = [...targetSize];
            }
        } finally {
            writing = false;
        }
    };

    const deferNodes2SizeWrite = (targetSize) => {
        if (sameSize(nodes2SizeTarget, targetSize)) return true;
        cancelNodes2SizeWrite();
        nodes2SizeTarget = [...targetSize];
        const epoch = nodes2SizeEpoch;
        const advance = (framesRemaining) => {
            if (
                epoch !== nodes2SizeEpoch
                || disposed
                || !mounted
                || !ownsNode()
            ) return;
            if (framesRemaining > 1) {
                nodes2SizeFrame = requestFrame(() => advance(framesRemaining - 1));
                return;
            }
            nodes2SizeFrame = null;
            nodes2SizeTarget = null;
            if (sameSize(node.size, targetSize)) {
                acknowledgeProgrammaticTarget(targetSize);
                return;
            }
            writeNodeSizeNow(targetSize);
        };
        // The first animation frame gives the browser a rendering opportunity;
        // the second is only a fallback if Comfy's shared ResizeObserver did not
        // publish the staged DOM geometry into LiteGraph/layoutStore.
        nodes2SizeFrame = requestFrame(() => advance(2));
        return true;
    };

    const commit = (nextPanelHeight, reason, naturalHeight = null, {
        exactNodeHeight = null,
        nodeSize = null,
        writeNode = true,
    } = {}) => {
        if (!mounted || disposed || !ownsNode()) return false;
        const boundedPanelHeight = bounded(
            nextPanelHeight,
            minimumPanelHeight,
            maximumPanelHeight,
        );
        const currentSize = normalizedSize(nodeSize ?? node.size)
            ?? [resolvedNodeWidth(), resolvedNodeHeight(boundedPanelHeight)];
        const authoritativeNodeHeight = Number(exactNodeHeight);
        const targetSize = [
            resolvedNodeWidth(),
            Number.isFinite(authoritativeNodeHeight) && authoritativeNodeHeight > 0
                ? authoritativeNodeHeight
                : resolvedNodeHeight(boundedPanelHeight),
        ];
        const panelChanged = Math.abs(panelHeight - boundedPanelHeight)
            > CONTENT_FIT_SIZE_EPSILON;
        const sizeChanged = !sameSize(node.size, targetSize);

        panelHeight = boundedPanelHeight;
        applyDOMPanelBox(root, panelHeight);
        publishRootState(phase, naturalHeight);
        const priorExpectedSize = expectedSize;
        expectedSize = [...targetSize];

        // While a real Nodes 2.0 handle gesture (or its two-frame settle) owns
        // geometry, Comfy's official DOM -> ResizeObserver -> layoutStore path
        // is authoritative. An AUTO/content reconcile may update panel state,
        // but it must not stage the outer CSS variables or write node.size back
        // into the live pointer stream.
        const hostManualSizeActive = Boolean(manualGesture || pendingManualSettle);
        const shouldWriteNode = writeNode && !hostManualSizeActive;
        if (shouldWriteNode && sizeChanged) {
            if (!sameSize(nodes2SizeTarget, targetSize)) {
                const hadPendingNodes2Write = Boolean(nodes2SizeTarget);
                rememberProgrammaticTarget(targetSize);
                const nodes2Stage = stageNodes2DOMSize(
                    root,
                    node,
                    targetSize,
                    nodes2SizeTarget ?? priorExpectedSize,
                );
                if (
                    nodes2Stage === "active"
                    || (nodes2Stage === "none" && hadPendingNodes2Write)
                ) {
                    deferNodes2SizeWrite(targetSize);
                } else {
                    cancelNodes2SizeWrite();
                    writeNodeSizeNow(targetSize);
                }
            }
        } else if (nodes2SizeTarget) {
            if (sameSize(node.size, nodes2SizeTarget)) {
                acknowledgeProgrammaticTarget(nodes2SizeTarget);
            }
            cancelNodes2SizeWrite();
        }
        if (panelChanged || sizeChanged) {
            if (typeof node.setDirtyCanvas === "function") {
                node.setDirtyCanvas(true, true);
            } else {
                node.graph?.setDirtyCanvas?.(true, true);
            }
            safeCall(onCommit, {
                node,
                panelHeight,
                size: [...targetSize],
                view: currentView,
                phase,
                reason,
            });
            return true;
        }
        return false;
    };

    const reconcile = (reason = "content") => {
        if (!mounted || disposed || !ownsNode()) return false;
        hydrateLayoutState();
        const state = viewState();
        const measurement = measuredNaturalHeight();
        if (!measurement) {
            if (!expectedSize && !Number.isFinite(state.manualPanelHeight)) {
                const currentSize = normalizedSize(node.size);
                if (currentSize) {
                    panelHeight = resolvedPanelHeight(currentSize);
                }
            }
            // A detached workflow tab can be unmeasurable while Comfy replays
            // its own computeSize() width.  Preserve the serialized height, but
            // still reject that passive width as AUTO authority.
            const changed = commit(
                Number.isFinite(state.manualPanelHeight)
                    ? state.manualPanelHeight
                    : panelHeight,
                `${reason}-unmeasurable`,
                state.naturalPanelHeight,
                { exactNodeHeight: state.manualNodeHeight },
            );
            phase = Number.isFinite(state.manualPanelHeight) ? "manual" : "settling";
            publishRootState(phase, state.naturalPanelHeight);
            return changed;
        }
        const naturalHeight = measurement.raw;
        state.naturalPanelHeight = naturalHeight;
        const {
            exactNodeHeight,
            targetHeight,
        } = resolvedMeasuredTarget(state, measurement);
        const priorHeight = panelHeight;
        if (targetHeight > priorHeight + CONTENT_FIT_SIZE_EPSILON) {
            phase = "opening";
        } else if (targetHeight < priorHeight - CONTENT_FIT_SIZE_EPSILON) {
            phase = "closing";
        } else {
            phase = Number.isFinite(state.manualPanelHeight) ? "manual" : "auto";
        }
        const changed = commit(targetHeight, reason, naturalHeight, {
            exactNodeHeight,
        });
        phase = Number.isFinite(state.manualPanelHeight) ? "manual" : "auto";
        publishRootState(phase, naturalHeight);
        return changed;
    };

    const runScheduled = (epoch) => {
        if (epoch !== scheduleEpoch) return;
        layoutFrameSerial += 1;
        pruneProgrammaticTargets();
        if (scheduleFramesRemaining > 1) {
            scheduleFramesRemaining -= 1;
            scheduledFrame = requestFrame(() => runScheduled(epoch));
            return;
        }
        scheduledFrame = null;
        schedulePending = false;
        scheduleFramesRemaining = 0;
        if (disposed || !mounted || !ownsNode()) return;
        const settle = pendingManualSettle;
        pendingManualSettle = null;
        if (settle && settle.view === currentView) {
            adoptManualSize(normalizedSize(node.size) ?? settle.size, {
                horizontalIntent: settle.axes?.horizontal ?? null,
                verticalIntent: settle.axes?.vertical ?? null,
            });
            return;
        }
        reconcile(pendingScheduleReason);
    };

    const schedule = (reason = "content", frames = 1) => {
        if (disposed || !mounted || !ownsNode()) return false;
        pendingScheduleReason = reason;
        scheduleFramesRemaining = Math.max(
            scheduleFramesRemaining,
            Math.max(1, Math.round(finiteNumber(frames, 1))),
        );
        if (schedulePending) return true;
        scheduleEpoch += 1;
        const epoch = scheduleEpoch;
        schedulePending = true;
        scheduledFrame = requestFrame(() => runScheduled(epoch));
        return true;
    };

    const manualResizeAuthority = () => {
        if (manualTracker?.isActive()) {
            const axes = manualTracker.activeAxes();
            return {
                active: true,
                horizontal: axes?.horizontal ?? null,
                vertical: axes?.vertical ?? null,
            };
        }
        return {
            active: Boolean(safeCall(isManualResizeActive, node)),
            horizontal: null,
            vertical: null,
        };
    };

    const adoptManualSize = (candidate, {
        horizontalIntent = null,
        verticalIntent = null,
    } = {}) => {
        if (!mounted || disposed || !ownsNode()) return false;
        hydrateLayoutState();
        const size = normalizedSize(candidate ?? node.size);
        if (!size) return false;
        const state = viewState();
        const measurement = measuredNaturalHeight();
        const naturalHeight = measurement?.raw ?? state.naturalPanelHeight;
        const nextPanelHeight = resolvedPanelHeight(size);
        const verticalChanged = Math.abs(nextPanelHeight - panelHeight)
            > CONTENT_FIT_SIZE_EPSILON;
        const ownsHeight = verticalChanged && verticalIntent !== false;
        let widthChanged = false;
        if (horizontalIntent !== false) {
            const nextManualWidth = Math.max(sharedMinimumWidth, size[0]);
            widthChanged = !Number.isFinite(manualWidth)
                || Math.abs(manualWidth - nextManualWidth) > CONTENT_FIT_SIZE_EPSILON;
            manualWidth = nextManualWidth;
        }
        if (!ownsHeight) {
            state.naturalPanelHeight = naturalHeight;
            if (widthChanged) persistViewStates();
            const targetHeight = Number.isFinite(state.manualPanelHeight)
                ? state.manualPanelHeight
                : panelHeight;
            const targetSize = [
                resolvedNodeWidth(),
                resolvedNodeHeight(targetHeight),
            ];
            commit(targetHeight, "horizontal-resize", naturalHeight, {
                exactNodeHeight: state.manualNodeHeight,
                nodeSize: targetSize,
                // The host has already published this handle geometry through
                // its DOM/RO bridge. Persist it without writing into that path.
                writeNode: false,
            });
            expectedSize = [...targetSize];
            if (!Number.isFinite(state.manualPanelHeight)) {
                schedule("horizontal-reflow");
            }
            return true;
        }
        state.manualPanelHeight = nextPanelHeight;
        state.manualNodeHeight = size[1];
        state.naturalPanelHeight = naturalHeight;
        persistViewStates();
        phase = "manual";
        const targetSize = [
            resolvedNodeWidth(),
            resolvedNodeHeight(nextPanelHeight),
        ];
        commit(nextPanelHeight, "manual-resize", naturalHeight, {
            exactNodeHeight: state.manualNodeHeight,
            nodeSize: targetSize,
            writeNode: false,
        });
        expectedSize = [...targetSize];
        return true;
    };

    const handleResize = (candidate) => {
        if (!mounted || disposed || !ownsNode()) return false;
        const size = normalizedSize(candidate ?? node.size);
        if (!size) return false;
        hydrateLayoutState();
        if (writing) {
            acknowledgeProgrammaticTarget(size);
            return false;
        }
        if (sameSize(size, expectedSize)) {
            acknowledgeProgrammaticTarget(size);
            return false;
        }
        if (acknowledgeProgrammaticTarget(size)) {
            const state = viewState();
            const measurement = measuredNaturalHeight();
            if (measurement) state.naturalPanelHeight = measurement.raw;
            const resolved = resolvedMeasuredTarget(
                state,
                measurement ?? {
                    raw: state.naturalPanelHeight ?? panelHeight,
                    target: bounded(
                        state.naturalPanelHeight ?? panelHeight,
                        minimumPanelHeight,
                        maximumPanelHeight,
                    ),
                },
            );
            commit(resolved.targetHeight, "delayed-programmatic-ack", state.naturalPanelHeight, {
                exactNodeHeight: resolved.exactNodeHeight,
                nodeSize: expectedSize ?? node.size,
            });
            return true;
        }
        if (pendingManualSettle && pendingManualSettle.view === currentView) {
            pendingManualSettle.size = [...size];
            return true;
        }
        const manualAuthority = manualResizeAuthority();
        if (manualAuthority.active) {
            return adoptManualSize(size, {
                horizontalIntent: manualAuthority.horizontal,
                verticalIntent: manualAuthority.vertical,
            });
        }
        // Nodes 2.0 can replay stale geometry after a workflow-tab remount or
        // delayed layout pass. A replay is not user intent and cannot become a
        // new per-view manual height.
        const state = viewState();
        const measurement = measuredNaturalHeight();
        if (measurement) state.naturalPanelHeight = measurement.raw;
        const fallbackMeasurement = measurement ?? {
            raw: state.naturalPanelHeight ?? panelHeight,
            target: bounded(
                state.naturalPanelHeight ?? panelHeight,
                minimumPanelHeight,
                maximumPanelHeight,
            ),
        };
        const resolved = resolvedMeasuredTarget(state, fallbackMeasurement);
        phase = "settling";
        commit(resolved.targetHeight, "renderer-replay", state.naturalPanelHeight, {
            exactNodeHeight: resolved.exactNodeHeight,
            nodeSize: expectedSize ?? node.size,
        });
        phase = Number.isFinite(state.manualPanelHeight) ? "manual" : "auto";
        publishRootState(phase, state.naturalPanelHeight);
        return true;
    };

    const owner = {
        mount() {
            if (disposed || mounted) return owner;
            const previousOwner = contentFitOwnerByNode.get(node);
            if (previousOwner && previousOwner !== owner) previousOwner.dispose();
            contentFitOwnerByNode.set(node, owner);
            mounted = true;
            phase = "mounting";
            if (root.style) {
                root.style.visibility = "hidden";
                root.style.overflowY = "hidden";
            }
            applyDOMPanelBox(root, minimumPanelHeight);
            if (widget) {
                const originalOptions = widget.options;
                widgetSnapshot = {
                    hadOptions: Boolean(originalOptions),
                    options: originalOptions ?? null,
                    optionProperties: captureProperties(
                        originalOptions,
                        ["serialize", "margin", "getMinHeight", "getMaxHeight", "getHeight"],
                    ),
                    widgetProperties: captureProperties(
                        widget,
                        [
                            "serialize",
                            "computeSize",
                            "computeLayoutSize",
                            "width",
                            "_awiwDOMPanel",
                            "_awiwNativeDOMPanelLayout",
                            "_awiwContentFitLayoutOwner",
                        ],
                    ),
                };
                configureResizableDOMPanelWidget(widget, {
                    node,
                    panelHeight: () => panelHeight,
                    minPanelHeight: minimumPanelHeight,
                    maxPanelHeight: maximumPanelHeight,
                    // computeLayoutSize().minWidth is a widget-content width in
                    // Comfy, not a node width.  LGraphNode.computeSize() adds
                    // the BaseWidget chrome around it, so passing the outer
                    // width class here double-counts that chrome (410 -> 514,
                    // then 520 after grid snapping).  The owner already enforces
                    // the node's canonical AUTO/manual width itself.
                    minWidth: 0,
                    manageDisclosures: false,
                });
                Object.defineProperty(widget, "_awiwContentFitLayoutOwner", {
                    configurable: true,
                    enumerable: false,
                    writable: true,
                    value: owner,
                });
            }

            previousOnResize = node.onResize;
            resizeWrapper = function (size, ...args) {
                const result = previousOnResize?.call(this, size, ...args);
                handleResize(size ?? this?.size);
                return result;
            };
            node.onResize = resizeWrapper;

            manualTracker = createDOMPanelManualResizeTracker({
                node,
                documentRef,
                isCanvasResizeActive: isManualResizeActive,
                onManualResizeStarted: ({ axes }) => {
                    cancelNodes2SizeWrite();
                    manualGesture = {
                        axes,
                        view: currentView,
                    };
                },
                onManualResizeEnded: ({ axes, size }) => {
                    const gesture = manualGesture;
                    manualGesture = null;
                    pendingManualSettle = {
                        axes: gesture?.axes ?? axes,
                        size,
                        view: gesture?.view ?? currentView,
                    };
                    schedule("manual-settle", 2);
                },
            }).mount();

            if (typeof ResizeObserverClass === "function") {
                try {
                    resizeObserver = new ResizeObserverClass(() => schedule("observer"));
                    resizeObserver.observe?.(content);
                } catch {
                    resizeObserver = null;
                }
            }
            for (const details of root.querySelectorAll?.("details") ?? []) {
                owner.bindDisclosure(details);
            }
            schedule("mount");
            return owner;
        },
        invalidate(reason = "content") {
            return schedule(reason);
        },
        fitNow(reason = "content") {
            if (disposed || !mounted || !ownsNode()) return false;
            scheduleEpoch += 1;
            if (schedulePending && scheduledFrame !== null) {
                safeCall(cancelFrame, scheduledFrame);
            }
            scheduledFrame = null;
            schedulePending = false;
            scheduleFramesRemaining = 0;
            pendingManualSettle = null;
            return reconcile(reason);
        },
        prepareView(key) {
            if (disposed || !mounted || !ownsNode()) return false;
            const nextView = String(key ?? "") || "main";
            return Boolean(captureAdditiveViewBase(nextView));
        },
        setView(key) {
            if (disposed || !mounted || !ownsNode()) return false;
            const nextView = String(key ?? "") || "main";
            if (nextView === currentView) return schedule("view-content");
            // A two-frame Nodes 2.0 fallback belongs to the view that produced
            // it. Cancel it before capturing/reconciling a different view so the
            // previous target cannot flash through the store for one frame.
            cancelNodes2SizeWrite();
            const relation = additiveRelation(nextView);
            if (relation?.base === currentView) {
                if (
                    additiveViewSession?.expandedView !== nextView
                    || additiveViewSession?.baseView !== currentView
                ) {
                    captureAdditiveViewBase(nextView);
                }
            } else if (additiveViewSession?.expandedView !== nextView) {
                additiveViewSession = null;
            }
            pendingManualSettle = null;
            manualGesture = null;
            programmaticTargets.length = 0;
            currentView = nextView;
            phase = "settling";
            publishRootState(phase);
            return schedule("view-change");
        },
        resetManualHeight(key = currentView) {
            if (disposed || !mounted || !ownsNode()) return false;
            const state = viewState(key);
            if (!Number.isFinite(state.manualPanelHeight)) return false;
            state.manualPanelHeight = null;
            state.manualNodeHeight = null;
            persistViewStates();
            if (String(key) === currentView) schedule("reset-manual");
            return true;
        },
        restoreFromProperties() {
            if (disposed || !mounted || !ownsNode()) return false;
            const changed = hydrateLayoutState(true);
            if (changed) schedule("properties-restored");
            return changed;
        },
        bindDisclosure(details) {
            if (!details || disclosureBindings.has(details) || disposed) return false;
            const handleToggle = () => schedule("disclosure");
            details.addEventListener?.("toggle", handleToggle);
            disclosureBindings.set(details, handleToggle);
            return true;
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            mounted = false;
            phase = "disposed";
            scheduleEpoch += 1;
            if (schedulePending && scheduledFrame !== null) {
                safeCall(cancelFrame, scheduledFrame);
            }
            scheduledFrame = null;
            schedulePending = false;
            scheduleFramesRemaining = 0;
            cancelNodes2SizeWrite();
            pendingManualSettle = null;
            manualGesture = null;
            additiveViewSession = null;
            resizeObserver?.disconnect?.();
            resizeObserver = null;
            manualTracker?.dispose?.();
            manualTracker = null;
            for (const [details, listener] of disclosureBindings) {
                details.removeEventListener?.("toggle", listener);
            }
            disclosureBindings.clear();
            if (node.onResize === resizeWrapper) node.onResize = previousOnResize;
            resizeWrapper = null;
            previousOnResize = null;
            if (widgetSnapshot && widget?._awiwContentFitLayoutOwner === owner) {
                restoreProperties(widget, widgetSnapshot.widgetProperties);
                const currentOptions = widget.options;
                restoreProperties(currentOptions, widgetSnapshot.optionProperties);
                if (!widgetSnapshot.hadOptions
                    && currentOptions
                    && Object.keys(currentOptions).length === 0) {
                    try { delete widget.options; } catch { /* host owns options */ }
                }
            }
            widgetSnapshot = null;
            if (contentFitOwnerByNode.get(node) === owner) {
                contentFitOwnerByNode.delete(node);
            }
            root.dataset ??= {};
            root.dataset.awiwContentFitPhase = "disposed";
        },
        get phase() {
            return phase;
        },
        get currentView() {
            return currentView;
        },
        get panelHeight() {
            return panelHeight;
        },
        get manualWidth() {
            hydrateLayoutState();
            return manualWidth;
        },
        get ownsNode() {
            return ownsNode();
        },
        get disposed() {
            return disposed;
        },
        get mounted() {
            return mounted;
        },
        getViewState(key = currentView) {
            hydrateLayoutState();
            const state = viewState(key);
            return {
                manualPanelHeight: state.manualPanelHeight,
                manualNodeHeight: state.manualNodeHeight,
                naturalPanelHeight: state.naturalPanelHeight,
            };
        },
    };
    return owner;
}

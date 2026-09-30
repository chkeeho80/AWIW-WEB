import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { element, installStyleOnce, setElementText } from "../_awiw_core/dom.js";
import { ensureComfyNodeBadge } from "../_awiw_core/frontend_node_badge.js";
import {
    mountV3Panel,
    refreshV3PanelLifecycle,
} from "../_awiw_core/v3_panel.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";
import {
    WORKFLOW_TIMER_ENGINE as TIMER_ENGINE,
    clampDuration,
    clockText,
    installWorkflowTimerEvents,
    parseClockString,
} from "../_awiw_core/workflow_timer.js";


const NODE_ID = "Anythingwhatiwant_WorkflowTimer";
const NODE_TITLE = "Workflow Timer";
const NODE_CATEGORY = "Anythingwhatiwant/Utility";
const NODE_DESCRIPTION = "Legacy timer kept for existing workflows. Use the execution monitor in AWIW's Comfy Workspace for new workflows.";
const NODE_PYTHON_MODULE = "custom_nodes.Anythingwhatiwant";
const EXTENSION_NAME = "Anythingwhatiwant.WorkflowTimer";
const STYLE_ID = "anythingwhatiwant-workflow-timer-style";
const ELAPSED_PROPERTY = "elapsed_time_str";
const TIMER_DEFAULT_WIDTH = 280;
let registeredNodeClass = null;


registerV3PanelThemeExtension(app);


const PRESENTATION = Object.freeze({
    ready: Object.freeze({ badge: "READY", eyebrow: "NEXT RUN", detail: "Waiting for a workflow" }),
    saved: Object.freeze({ badge: "LAST RUN", eyebrow: "RESTORED", detail: "Saved with this workflow" }),
    running: Object.freeze({ badge: "RUNNING", eyebrow: "IN PROGRESS", detail: "Timing the whole workflow" }),
    success: Object.freeze({ badge: "COMPLETE", eyebrow: "FINISHED", detail: "Workflow completed" }),
    error: Object.freeze({ badge: "ERROR", eyebrow: "FINISHED", detail: "Workflow ended with an error" }),
    interrupted: Object.freeze({ badge: "STOPPED", eyebrow: "FINISHED", detail: "Workflow was interrupted" }),
});


function isTimerNode(node) {
    return node?.comfyClass === NODE_ID || node?.type === NODE_ID;
}


function liteGraph() {
    return globalThis.LiteGraph ?? {};
}


function valuesOf(candidate) {
    if (!candidate) return [];
    if (Array.isArray(candidate)) return candidate;
    if (candidate instanceof Map || candidate instanceof Set) return [...candidate.values()];
    if (typeof candidate.values === "function") {
        try {
            return [...candidate.values()];
        } catch {
            return [];
        }
    }
    return typeof candidate === "object" ? Object.values(candidate) : [];
}


function graphNodes(graph) {
    const seen = new Set();
    const nodes = [];
    for (const candidate of [graph?.nodes, graph?._nodes, graph?._nodes_by_id]) {
        for (const node of valuesOf(candidate)) {
            if (!node || seen.has(node)) continue;
            seen.add(node);
            nodes.push(node);
        }
    }
    return nodes;
}


function readSavedDuration(node) {
    return parseClockString(node?.properties?.[ELAPSED_PROPERTY]);
}


function installStyles() {
    installStyleOnce(STYLE_ID, `
        .awiw-v3-panel.awiw-workflow-timer-v3-panel .awiw-v3-panel__content {
            padding: 6px;
            gap: 5px;
        }
        .awiw-v3-panel.awiw-workflow-timer-v3-panel .awiw-dom-panel-header {
            min-height: 24px;
            margin: 0;
            padding: 0 1px 2px;
            gap: 6px;
        }
        .awiw-v3-panel.awiw-workflow-timer-v3-panel .awiw-dom-panel-header__brand { gap: 6px; }
        .awiw-v3-panel.awiw-workflow-timer-v3-panel .awiw-dom-panel-header__icon {
            width: 22px;
            height: 22px;
            flex-basis: 22px;
        }
        .awiw-v3-panel.awiw-workflow-timer-v3-panel .awiw-dom-panel-header__copy { gap: 1px; }
        .awiw-v3-panel.awiw-workflow-timer-v3-panel .awiw-dom-panel-header__title { font-size: 11.5px; }
        .awiw-v3-panel.awiw-workflow-timer-v3-panel .awiw-dom-panel-header__subtitle { font-size: 7.5px; }
        .awiw-v3-panel.awiw-workflow-timer-v3-panel .awiw-dom-panel-header__status {
            min-height: 19px;
            padding: 0 6px;
            font-size: 7px;
        }
        .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card {
            box-sizing: border-box; display: flex; min-width: 0; min-height: 78px;
            flex-direction: column; gap: 4px; padding: 6px; overflow: hidden;
            border: 1px solid color-mix(in srgb, var(--awiw-v3-accent) 24%, var(--awiw-v3-border-subtle));
            border-radius: 8px;
            background: linear-gradient(145deg,
                color-mix(in srgb, var(--awiw-v3-accent) 7%, var(--awiw-v3-surface-raised)),
                var(--awiw-v3-surface));
            color: var(--awiw-v3-text); pointer-events: none; user-select: none;
        }
        .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card *,
        .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card *::before,
        .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card *::after { box-sizing: border-box; }
        .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card__face {
            position: relative; display: grid; min-width: 0; min-height: 43px;
            flex: 1 1 auto; align-content: center; padding: 4px 8px 5px; overflow: hidden;
            border: 1px solid color-mix(in srgb, var(--awiw-v3-accent) 17%, var(--awiw-v3-border-subtle));
            border-radius: 7px;
            background: color-mix(in srgb, var(--awiw-v3-accent) 4%, var(--awiw-v3-surface-recessed));
        }
        .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card__time {
            position: relative; z-index: 1; overflow: hidden; color: var(--awiw-v3-text);
            font-family: "SFMono-Regular", Consolas, "Liberation Mono", ui-monospace, monospace;
            font-size: clamp(20px, 7.5cqw, 25px); font-weight: 650;
            font-variant-numeric: tabular-nums; font-feature-settings: "tnum" 1, "zero" 1;
            letter-spacing: -0.045em; line-height: 1.05; text-align: center; white-space: nowrap;
        }
        .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card__unit {
            position: relative; z-index: 1; margin-top: 1px; color: var(--awiw-v3-faint);
            font-size: 5.5px; font-weight: 760; letter-spacing: 0.14em; text-align: center;
        }
        .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card__sweep {
            position: absolute; right: 8px; bottom: 3px; left: 8px; height: 1px;
            overflow: hidden; border-radius: 999px;
            background: color-mix(in srgb, var(--awiw-v3-muted) 13%, transparent);
        }
        .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card__sweep::after {
            display: block; width: 30%; height: 100%; border-radius: inherit;
            background: linear-gradient(90deg, transparent, var(--awiw-v3-accent), transparent);
            content: ""; opacity: 0; transform: translateX(-120%);
        }
        .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card[data-state="running"]
        .awiw-workflow-timer-card__time { color: var(--awiw-v3-accent); }
        .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card[data-state="running"]
        .awiw-workflow-timer-card__sweep::after {
            animation: awiw-workflow-timer-v3-sweep 1.5s linear infinite; opacity: 0.88;
        }
        .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card__footer {
            display: flex; min-width: 0; flex: 0 0 auto; align-items: flex-end;
            justify-content: space-between; gap: 7px; padding: 0 1px;
        }
        .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card__message { min-width: 0; }
        .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card__eyebrow,
        .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card__last-label {
            margin-bottom: 0; color: var(--awiw-v3-accent); font-size: 6.5px;
            font-weight: 800; letter-spacing: 0.11em;
        }
        .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card__detail {
            overflow: hidden; color: var(--awiw-v3-muted); font-size: 7.5px;
            white-space: nowrap; text-overflow: ellipsis;
        }
        .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card__last {
            display: flex; flex: 0 0 auto; align-items: flex-end; flex-direction: column;
        }
        .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card__last-value {
            color: var(--awiw-v3-muted);
            font-family: "SFMono-Regular", Consolas, ui-monospace, monospace;
            font-size: 7.5px; font-variant-numeric: tabular-nums;
        }
        @keyframes awiw-workflow-timer-v3-sweep {
            from { transform: translateX(-120%); } to { transform: translateX(440%); }
        }
        @media (prefers-reduced-motion: reduce) {
            .awiw-workflow-timer-v3-panel .awiw-workflow-timer-card__sweep::after {
                animation: none !important;
            }
        }
    `);
}


function createTimerCard() {
    const root = element("section", "awiw-workflow-timer-card");
    root.dataset.state = "ready";
    root.setAttribute("role", "timer");
    root.setAttribute("aria-label", "Workflow Timer: READY");

    const face = element("div", "awiw-workflow-timer-card__face");
    const time = element("div", "awiw-workflow-timer-card__time", clockText(0));
    time.setAttribute("aria-live", "off");
    face.append(
        time,
        element("div", "awiw-workflow-timer-card__unit", "MINUTES · SECONDS · MILLISECONDS"),
        element("div", "awiw-workflow-timer-card__sweep"),
    );

    const footer = element("div", "awiw-workflow-timer-card__footer");
    const message = element("div", "awiw-workflow-timer-card__message");
    const eyebrow = element("div", "awiw-workflow-timer-card__eyebrow", "NEXT RUN");
    const detail = element("div", "awiw-workflow-timer-card__detail", "Waiting for a workflow");
    message.append(eyebrow, detail);
    const last = element("div", "awiw-workflow-timer-card__last");
    last.append(element("div", "awiw-workflow-timer-card__last-label", "LAST RUN"));
    const lastValue = element("div", "awiw-workflow-timer-card__last-value", "—");
    last.append(lastValue);
    footer.append(message, last);
    root.append(face, footer);
    return { root, detail, eyebrow, lastValue, time };
}


class WorkflowTimerController {
    constructor(node) {
        this.node = node;
        this.durationMs = 0;
        this.lastDurationMs = null;
        this.state = "ready";
        this.detachTimer = null;
        this.panel = null;
        this.ui = createTimerCard();
        this.mount();
        this.restoreFromNode();
        this.attachTimer();
    }

    mount() {
        installStyles();
        const panel = mountV3Panel({
            node: this.node,
            canvas: app.canvas,
            title: NODE_TITLE,
            subtitle: "Time every run. Keep the last.",
            identity: "timer",
            widthClass: TIMER_DEFAULT_WIDTH,
            status: () => (PRESENTATION[this.state] ?? PRESENTATION.ready).badge,
            compactBlocks: [{ root: this.ui.root, flex: { grow: 1 } }],
            footer: "Anythingwhatiwant",
        });
        if (!panel) return null;
        panel.root.classList.add("awiw-workflow-timer-v3-panel");
        panel.details.hidden = true;
        panel.addDisposeHook(() => {
            if (this.panel === panel) this.panel = null;
            this.detachTimer?.();
            this.detachTimer = null;
        });
        this.panel = panel;
        panel.sync();
        panel.layout?.invalidate?.("timer-no-config");
        return panel;
    }

    activate() {
        if (!this.panel || this.panel.disposed) this.mount();
        else this.panel = refreshV3PanelLifecycle(this.panel) ?? this.panel;
        this.attachTimer();
        this.restoreFromNode();
        this.panel?.sync();
        return this;
    }

    restoreFromNode() {
        if (TIMER_ENGINE.snapshot().running) return;
        const savedDuration = readSavedDuration(this.node);
        if (savedDuration === null) {
            this.lastDurationMs = null;
            this.present("ready", 0);
            return;
        }
        this.lastDurationMs = savedDuration;
        this.present("saved", savedDuration);
    }

    attachTimer() {
        if (this.detachTimer) return false;
        this.detachTimer = TIMER_ENGINE.subscribe(
            (snapshot, eventName) => this.onTimerSnapshot(snapshot, eventName),
        );
        return true;
    }

    updateLastRun() {
        this.ui.lastValue.textContent = this.lastDurationMs === null
            ? "—"
            : clockText(this.lastDurationMs);
    }

    present(state, durationMs) {
        const previousState = this.state;
        const presentation = PRESENTATION[state] ?? PRESENTATION.ready;
        this.state = state;
        this.durationMs = clampDuration(durationMs) ?? 0;
        this.ui.root.dataset.state = state;
        if (this.panel?.root?.dataset) this.panel.root.dataset.state = state;
        this.ui.eyebrow.textContent = presentation.eyebrow;
        this.ui.detail.textContent = presentation.detail;
        setElementText(this.ui.time, clockText(this.durationMs));
        this.updateLastRun();
        this.ui.root.setAttribute(
            "aria-label",
            presentation.badge + ": " + this.ui.time.textContent,
        );
        if (state !== previousState) this.panel?.sync();
    }

    onTimerSnapshot(snapshot, eventName) {
        if (eventName === "attach") {
            if (snapshot.running) this.start(snapshot.startedAt, snapshot.durationMs);
            return;
        }
        if (eventName === "start") {
            this.start(snapshot.startedAt, snapshot.durationMs);
        } else if (eventName === "tick") {
            this.tick(snapshot.durationMs);
        } else if (eventName === "finish") {
            this.finish(snapshot.state, snapshot.durationMs);
        }
    }

    start(startedAt, durationMs = 0) {
        this.startedAt = startedAt;
        this.present("running", durationMs);
    }

    tick(durationMs) {
        if (this.state !== "running") return;
        this.durationMs = clampDuration(durationMs) ?? this.durationMs;
        setElementText(this.ui.time, clockText(this.durationMs));
    }

    finish(outcome, durationMs) {
        this.lastDurationMs = clampDuration(durationMs) ?? 0;
        this.present(outcome, this.lastDurationMs);
        this.save(this.lastDurationMs);
    }

    save(durationMs) {
        const duration = clampDuration(durationMs);
        if (duration === null) return false;
        this.node.properties ??= {};
        this.node.properties[ELAPSED_PROPERTY] = clockText(duration);
        this.node.graph?.change?.();
        this.node.setDirtyCanvas?.(true, true);
        return true;
    }

    serialize(serializedNode) {
        if (!serializedNode || typeof serializedNode !== "object") return;
        const duration = readSavedDuration(this.node);
        if (duration === null) {
            if (serializedNode.properties && typeof serializedNode.properties === "object") {
                delete serializedNode.properties[ELAPSED_PROPERTY];
            }
            return;
        }
        serializedNode.properties ??= {};
        serializedNode.properties[ELAPSED_PROPERTY] = clockText(duration);
    }

    configure(serializedNode) {
        const configuredDuration = parseClockString(
            serializedNode?.properties?.[ELAPSED_PROPERTY],
        );
        this.node.properties ??= {};
        if (configuredDuration === null) delete this.node.properties[ELAPSED_PROPERTY];
        else this.node.properties[ELAPSED_PROPERTY] = clockText(configuredDuration);
        this.restoreFromNode();
    }

    destroy() {
        this.detachTimer?.();
        this.detachTimer = null;
        this.panel?.dispose?.();
        this.panel = null;
    }
}


function ensureController(node) {
    if (!isTimerNode(node)) return null;
    if (typeof globalThis.document?.createElement !== "function") return null;
    if (typeof node.addDOMWidget !== "function") return null;
    const existing = node._awiwWorkflowTimerController;
    if (existing?.panel && !existing.panel.disposed) {
        const widget = existing.panel.domWidget;
        if (!Array.isArray(node.widgets) || node.widgets.includes(widget)) return existing;
    }
    existing?.destroy?.();
    const controller = new WorkflowTimerController(node);
    node._awiwWorkflowTimerController = controller;
    return controller;
}


function registerTimerNode() {
    if (registeredNodeClass) return registeredNodeClass;
    const LiteGraph = liteGraph();
    const BaseNode = globalThis.LGraphNode ?? LiteGraph.LGraphNode;
    if (typeof BaseNode !== "function") {
        throw new Error("Workflow Timer requires LiteGraph's LGraphNode class");
    }

    class WorkflowTimerNode extends BaseNode {
        static title = NODE_TITLE;
        static type = NODE_ID;
        static category = NODE_CATEGORY;
        static description = NODE_DESCRIPTION;
        // Keep the serialized type registered while omitting it from native
        // LiteGraph Add Node menus. Existing workflows still instantiate it.
        static skip_list = true;

        constructor(title = NODE_TITLE) {
            super(title);
            this.title = title;
            this.type = NODE_ID;
            this.comfyClass = NODE_ID;
            this.category = NODE_CATEGORY;
            this.isVirtualNode = true;
            this.serialize_widgets = false;
            this.properties ??= {};
            ensureController(this)?.activate();
        }

        onAdded() {
            ensureComfyNodeBadge(this, app);
            ensureController(this)?.activate();
        }

        onRemoved() {
            this._awiwWorkflowTimerController?.destroy();
        }

        onSerialize(serializedNode) {
            ensureController(this)?.serialize(serializedNode);
        }

        onConfigure(serializedNode) {
            ensureController(this)?.configure(serializedNode);
        }
    }

    WorkflowTimerNode.prototype.comfyClass = NODE_ID;
    LiteGraph.registerNodeType(NODE_ID, WorkflowTimerNode);
    WorkflowTimerNode.category = NODE_CATEGORY;
    registeredNodeClass = WorkflowTimerNode;
    return WorkflowTimerNode;
}


app.registerExtension({
    name: EXTENSION_NAME,
    init() { installStyles(); },
    registerCustomNodes() { registerTimerNode(); },
    beforeRegisterVueAppNodeDefs(nodeDefs) {
        if (!Array.isArray(nodeDefs)) return;
        let nodeDef = nodeDefs.find((candidate) => candidate?.name === NODE_ID);
        if (!nodeDef) {
            // Comfy omits skip_list frontend nodes when synthesizing Vue
            // definitions. Retain their metadata for old workflow rendering;
            // the supported deprecated flag hides them from normal search.
            nodeDef = {
                name: NODE_ID,
                input: { required: {}, optional: {} },
                output: [], output_name: [], output_is_list: [],
                output_node: false,
            };
            nodeDefs.push(nodeDef);
        }
        nodeDef.display_name = NODE_TITLE;
        nodeDef.category = NODE_CATEGORY;
        nodeDef.description = NODE_DESCRIPTION;
        nodeDef.python_module = NODE_PYTHON_MODULE;
        nodeDef.deprecated = true;
    },
    nodeCreated(node) { ensureController(node); },
    loadedGraphNode(node) {
        const controller = ensureController(node);
        if (!controller) return;
        ensureComfyNodeBadge(node, app);
        controller.activate();
    },
    afterConfigureGraph() {
        const graph = app.canvas?.getCurrentGraph?.() ?? app.canvas?.graph ?? app.graph;
        for (const node of graphNodes(graph)) {
            const controller = ensureController(node);
            if (!controller) continue;
            ensureComfyNodeBadge(node, app);
            controller.activate();
        }
    },
    setup() { installWorkflowTimerEvents(api); },
});


export {
    ELAPSED_PROPERTY,
    NODE_CATEGORY,
    NODE_DESCRIPTION,
    NODE_ID,
    NODE_TITLE,
    WorkflowTimerController,
    registerTimerNode,
};

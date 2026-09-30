import { indexLiveGraph } from "../_awiw_core/live_graph.js";
import { transferError } from "./prompt_handoff.js";

export const TEXT_NODE_ID = "Anythingwhatiwant_MultilineText";
export const ENCODER_NODE_ID = "Anythingwhatiwant_PromptEncoder";
export const MAX_PROMPT_LENGTH = 262_144;
const text = (value) => value === null || value === undefined ? "" : String(value);
const token = () => globalThis.crypto?.randomUUID?.()
    ?? `prompt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const kindFor = (node) => text(node?.comfyClass ?? node?.type) === ENCODER_NODE_ID ? "encoder" : "text";
const widgetFor = (node) => node?.widgets?.find((widget) => widget.name === (kindFor(node) === "encoder" ? "positive_prompt" : "text"));
const sourceWidgetFor = (node) => kindFor(node) === "encoder" ? node?.widgets?.find((widget) => widget.name === "generator_enabled") : null;
const autoSourceEnabled = (value) => ![false, 0, "0", "false"].includes(value);
const linkedInput = (node) => node?.inputs?.find((input) => input.name === (kindFor(node) === "encoder" ? "positive_in" : "text_in"))?.link;
const canonical = (node) => [TEXT_NODE_ID, ENCODER_NODE_ID].includes(text(node?.comfyClass ?? node?.type));

function textPreview(value) {
    const characters = [];
    for (const character of value) {
        if (characters.length === 180) break;
        characters.push(character);
    }
    return characters.join("");
}

function createdPosition(app, node, root) {
    const canvas = app?.canvas;
    const size = [Number(node.size?.[0]) || 410, Number(node.size?.[1]) || 300];
    const point = (value) => value && Number.isFinite(Number(value[0])) && Number.isFinite(Number(value[1]));
    if (canvas?.graph === root) {
        let center;
        try {
            const rect = canvas.canvas?.getBoundingClientRect?.();
            if (rect?.width > 0 && rect?.height > 0) {
                center = canvas.convertEventToCanvasOffset?.({ clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 });
                if (!point(center)) center = canvas.convertCanvasToOffset?.([rect.width / 2, rect.height / 2]);
            }
        } catch { /* Older canvas implementations only expose visible_area. */ }
        if (!point(center)) {
            const area = canvas.visible_area ?? canvas.ds?.visible_area;
            if (point(area) && Number(area[2]) > 0 && Number(area[3]) > 0) center = [Number(area[0]) + Number(area[2]) / 2, Number(area[1]) + Number(area[3]) / 2];
        }
        if (point(center)) return [Number(center[0]) - size[0] / 2, Number(center[1]) - size[1] / 2];
    }
    const neighbors = (root?._nodes ?? root?.nodes ?? []).filter((item) => item !== node && point(item?.pos));
    return neighbors.length ? [
        Math.max(...neighbors.map((item) => Number(item.pos[0]) + Math.max(0, Number(item.size?.[0]) || 0))) + 48,
        Math.min(...neighbors.map((item) => Number(item.pos[1]))),
    ] : [100, 100];
}

function beginMutation(app, graph) {
    const canvas = app?.canvas;
    let finished = false;
    const once = (finish) => () => {
        if (finished) return;
        finished = true;
        finish();
    };
    // These canvas events are the frontend ChangeTracker's Undo boundary.
    if (typeof canvas?.emitBeforeChange === "function" && typeof canvas?.emitAfterChange === "function") {
        canvas.emitBeforeChange();
        return once(() => canvas.emitAfterChange());
    }
    graph.beforeChange?.();
    return once(() => {
        try { graph.afterChange?.(); } finally { graph.change?.(); }
    });
}

/** Explicit text delivery to native authoring widgets, with one Undo boundary. */
export function createPromptTransfer({ app, createNode = (id) => globalThis.LiteGraph?.createNode?.(id), refresh = () => {} }) {
    const targetStates = new WeakMap();
    let context = null;
    let revision = 0;
    let configuring = false;

    function currentContext() {
        if (configuring) throw transferError("workflow-loading", "Wait for the current workflow to finish loading.");
        const root = app?.canvas?.graph?.rootGraph ?? app?.rootGraph
            ?? app?.graph?.rootGraph ?? app?.graph ?? app?.canvas?.graph;
        if (!root) throw transferError("no-workflow", "Open a ComfyUI workflow first.");
        const workflow = app?.extensionManager?.workflow?.activeWorkflow ?? app?.workflowManager?.activeWorkflow ?? null;
        const identity = [workflow?.id, workflow?.tabId, workflow?.tab_id, workflow?.path].map(text).join("\n");
        if (!context || context.root !== root || context.workflow !== workflow || context.identity !== identity || context.revision !== revision) {
            context = { root, workflow, identity, revision, token: token() };
        }
        return context;
    }

    function records(current) {
        const nodes = indexLiveGraph(current.root).filter(({ node }) => canonical(node));
        const counts = new Map();
        for (const { node } of nodes) counts.set(node, (counts.get(node) ?? 0) + 1);
        // Shared subgraph definitions have several logical instances but one
        // writable object: never offer that ambiguous object as one target.
        return nodes.filter(({ node }) => counts.get(node) === 1).map((record) => {
            const { node, locator } = record;
            const widget = widgetFor(node);
            const kind = kindFor(node);
            const sourceWidget = sourceWidgetFor(node);
            const sourceValue = sourceWidget?.value;
            // A change to the saved positive source also invalidates a pending
            // choice even though it stays dormant after choosing local input.
            const sourceSelection = kind === "encoder" ? JSON.stringify(node.properties?.awiw_wireless_sources?.positive_in ?? null) : "";
            const value = text(widget?.value);
            const link = linkedInput(node) ?? null;
            let state = targetStates.get(node);
            if (!state) { state = { targetId: token() }; targetStates.set(node, state); }
            if (state.value !== value || state.link !== link || state.locator !== locator || state.widget !== widget || state.sourceWidget !== sourceWidget || !Object.is(state.sourceValue, sourceValue) || state.sourceSelection !== sourceSelection) {
                Object.assign(state, { value, link, locator, widget, sourceWidget, sourceValue, sourceSelection, textRevision: token() });
            }
            return { ...record, kind, widget, sourceWidget, sourceValue, value, link, targetId: state.targetId, textRevision: state.textRevision };
        });
    }

    function discover() {
        const current = currentContext();
        return {
            workflowToken: current.token,
            workflowName: text(current.workflow?.name || current.workflow?.title || current.root.title || current.root.name || "Current workflow"),
            targets: records(current).map(({ node, kind, targetId, scope, value, textRevision, widget, sourceWidget, sourceValue, link }) => ({
                targetId, kind, nodeId: node.id, title: text(node.title || (kind === "encoder" ? "Prompt Encoder" : "Multiline Text")), scope: scope || "root",
                hasText: value.length > 0, textPreview: textPreview(value), textRevision,
                sourceOverrideNeeded: kind === "encoder" && autoSourceEnabled(sourceValue),
                editable: Boolean(widget) && (kind !== "encoder" || Boolean(sourceWidget)) && link === null,
                ...(link !== null ? { reason: "linked-input" } : !widget || (kind === "encoder" && !sourceWidget) ? { reason: "unavailable-target" } : {}),
            })),
        };
    }

    function apply(request, { isCurrent = () => true } = {}) {
        const current = currentContext();
        if (!isCurrent() || request.workflowToken !== current.token) throw transferError("stale-workflow", "The workflow changed. Choose a target again.");
        if (typeof request.text !== "string" || !request.text.trim() || request.text.length > MAX_PROMPT_LENGTH) throw transferError("invalid-text", "Choose a nonempty prompt of at most 262144 characters.");
        if (!["replace", "append"].includes(request.mode)) throw transferError("invalid-mode", "Choose whether to replace or append the prompt.");
        const create = request.create === true;
        let record;
        if (create) {
            if (request.targetId !== undefined || request.textRevision !== undefined) throw transferError("invalid-target", "Choose a text node or create one node.");
            if (typeof current.root.add !== "function" || typeof current.root.remove !== "function") throw transferError("create-unavailable", "ComfyUI cannot create a text node here.");
        } else {
            if (typeof request.targetId !== "string" || !request.targetId || request.targetId.length > 200) throw transferError("invalid-target", "Choose an exact prompt target.");
            record = records(current).find(({ targetId }) => targetId === request.targetId);
            if (!record) throw transferError("stale-target", "The selected text node is no longer in this workflow.");
            if (record.link !== null) throw transferError("linked-input", "The selected node receives text through a connected input.");
            if (!record.widget || (record.kind === "encoder" && !record.sourceWidget)) throw transferError("unavailable-target", "The selected prompt node cannot be edited.");
            if (record.textRevision !== request.textRevision) throw transferError("stale-text", "The node text changed. Choose a target again.");
        }
        const previous = record?.value ?? "";
        const next = request.mode === "append" && previous.length ? `${previous}\n\n${request.text}` : request.text;
        if (next.length > MAX_PROMPT_LENGTH) throw transferError("text-too-long", "The combined text would exceed 262144 characters.");
        const sourceOverrideNeeded = record?.kind === "encoder" && autoSourceEnabled(record.sourceValue);
        if (!create && previous === next && !sourceOverrideNeeded) return { workflowToken: current.token, targetId: record.targetId, created: false, mode: request.mode, status: "unchanged" };

        const node = create ? createNode(TEXT_NODE_ID) : record.node;
        if (!node || !canonical(node) || !widgetFor(node)) throw transferError("create-unavailable", "Multiline Text is not registered in this ComfyUI frame.");
        if (!isCurrent() || currentContext() !== current) throw transferError("stale-workflow", "The workflow changed. Choose a target again.");
        const widget = widgetFor(node);
        const previousValue = widget.value;
        const sourceWidget = sourceWidgetFor(node);
        const previousSourceValue = sourceWidget?.value;
        const previousLastId = current.root.last_node_id;
        const finish = beginMutation(app, current.root);
        try {
            if (create) {
                current.root.add(node);
                record = records(current).find((candidate) => candidate.node === node);
                if (!record) throw transferError("create-failed", "The text node could not be added to the workflow.");
            }
            widget.value = next;
            widget.callback?.call(widget, next, app?.canvas, node);
            node.onWidgetChanged?.(widget.name, next, previousValue, widget);
            // Choosing the encoder means its own positive editor is
            // authoritative. Do not remove real wires or saved source choices.
            if (sourceWidget && autoSourceEnabled(sourceWidget.value)) {
                sourceWidget.value = false;
                sourceWidget.callback?.call(sourceWidget, false, app?.canvas, node);
                node.onWidgetChanged?.("generator_enabled", false, previousSourceValue, sourceWidget);
            }
            refresh(node, next);
            if (text(widget.value) !== next || (sourceWidget && autoSourceEnabled(sourceWidget.value))) throw transferError("apply-failed", "ComfyUI did not retain the transferred prompt and source.");
            if (create) node.pos = createdPosition(app, node, current.root);
            node.setDirtyCanvas?.(true, true);
            // A failed Undo boundary must fail the transfer and restore its
            // values, rather than acknowledge a write the user cannot undo.
            finish();
        } catch (error) {
            widget.value = previousValue;
            if (sourceWidget) sourceWidget.value = previousSourceValue;
            try { node.onWidgetChanged?.(widget.name, previousValue, next, widget); } catch { /* Native values are already restored. */ }
            if (sourceWidget) {
                try { node.onWidgetChanged?.("generator_enabled", previousSourceValue, false, sourceWidget); } catch { /* Refresh below remains best effort. */ }
            }
            try { refresh(node, text(previousValue)); } catch { /* Native value is already restored. */ }
            if (create && node.graph === current.root) {
                current.root.remove(node);
                if (previousLastId !== undefined) current.root.last_node_id = previousLastId;
            }
            throw error;
        } finally { finish(); }
        return { workflowToken: current.token, targetId: record.targetId, created: create, mode: request.mode, status: "applied" };
    }

    return {
        discover, apply,
        beforeConfigureGraph() { revision += 1; configuring = true; },
        afterConfigureGraph() { configuring = false; },
    };
}

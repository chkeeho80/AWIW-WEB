import { indexLiveGraph, subscribeLiveGraphChanges } from "./live_graph.js";
import { resolvedModelSource, sortedModelSources } from "./model_source_picker.js";
import { PRESETS_CHANGE_EVENT } from "./preset_shelf.js";
import { NODE_IDS, resolveGraphInputOrigin } from "./wireless_autolink.js";
import { WIRELESS_SELECTION_CHANGE_EVENT } from "./wireless_selection.js";

// Which nodes stand after a Model Studio, by wire or without one. A preset is chosen there and fills all of them.

const MODEL_INPUTS = ["model", "model_in", "base_model", "unet", "diffusion_model"];
export const typeOf = (node) => String(node?.comfyClass ?? node?.type ?? "").trim();
export const widgetOf = (node, name) => node?.widgets?.find((widget) => widget.name === name) ?? null;
const valueOf = (node, ...names) => names.map((name) => widgetOf(node, name)?.value).find((value) => typeof value === "string" && value) ?? "";


/** The node a model input takes its model from: the wire first, then the link AWIW makes when it is queued. */
export function modelOrigin(node, app) {
    for (const name of [...MODEL_INPUTS, ...(typeOf(node) === "Reroute" ? [""] : [])]) {
        const wired = resolveGraphInputOrigin(node, name);
        if (wired) return { node: wired.node, output: wired.output };
    }
    if (![NODE_IDS.loraStudio, NODE_IDS.samplerStudio].includes(typeOf(node))) return null;
    // Another LoRA Studio is never taken without a wire.
    const sources = sortedModelSources(node, app)
        .filter((record) => typeOf(node) !== NODE_IDS.loraStudio || typeOf(record.node) !== NODE_IDS.loraStudio);
    const { record } = resolvedModelSource(node, sources, app);
    return record ? { node: record.node, output: Number(record.outputIndex) || 0 } : null;
}


/** Every node between this one and the loader its model comes from, the loader last. */
export function modelPath(node, app) {
    const path = [];
    for (let at = modelOrigin(node, app); at && !path.some((step) => step.node === at.node) && path.length < 32; at = modelOrigin(at.node, app)) path.push(at);
    return path;
}


/** The model file a node's model comes from, when the loader names it. */
export function modelFile(node, app) {
    const loader = modelPath(node, app).at(-1);
    if (!loader) return "";
    if (typeOf(loader.node) === NODE_IDS.modelStudio) {
        if (loader.output === 3) return valueOf(loader.node, "secondary_diffusion_name");
        return valueOf(loader.node, widgetOf(loader.node, "source_kind")?.value === "checkpoint" ? "checkpoint_name" : "diffusion_name");
    }
    return valueOf(loader.node, "ckpt_name", "checkpoint_name", "unet_name", "diffusion_model_name");
}


/** The LoRA Studios and Sampler Studios whose model comes from this Model Studio's first output, nearest first. */
export function nodesAfter(modelStudio, app) {
    const root = modelStudio.graph?.rootGraph ?? modelStudio.graph;
    const loras = [], samplers = [];
    for (const { node } of root ? indexLiveGraph(root) : []) {
        const list = { [NODE_IDS.loraStudio]: loras, [NODE_IDS.samplerStudio]: samplers }[typeOf(node)];
        if (!list) continue;
        const path = modelPath(node, app), last = path.at(-1);
        if (last?.node === modelStudio && last.output === 0) list.push({ node, after: path.filter((step) => typeOf(step.node) === NODE_IDS.loraStudio).length });
    }
    const nearest = (rows) => rows.sort((a, b) => a.after - b.after).map((row) => row.node);
    return { loras: nearest(loras), samplers: nearest(samplers) };
}


/** Runs `work` as one step for undo, however much it changes, and tells the nodes around. */
export function changeGraph(app, graph, work) {
    const { canvas } = app;
    canvas?.emitBeforeChange?.();
    try { return work(); } finally { canvas?.emitAfterChange?.(); graph?.change?.(); }
}


/** Calls `refresh` once after anything that can change what stands before or after `node`, or a value on it. */
export function watchFlow(node, refresh) {
    let queued = false, off = false, subscribed = [];
    const later = () => {
        if (queued || off) return;
        queued = true;
        queueMicrotask(() => { queued = false; if (!off) { subscribe(); refresh(); } });
    };
    const subscribe = () => {
        const graphs = [...new Set([node.graph, node.graph?.rootGraph].filter(Boolean))];
        if (graphs.length === subscribed.length && graphs.every((graph, index) => subscribed[index].graph === graph)) return;
        subscribed.forEach((row) => row.stop());
        subscribed = graphs.map((graph) => ({ graph, stop: subscribeLiveGraphChanges(graph, later) }));
    };
    const events = [PRESETS_CHANGE_EVENT, WIRELESS_SELECTION_CHANGE_EVENT];
    events.forEach((name) => globalThis.addEventListener(name, later));
    const { onAdded, onConnectionsChange, onConfigure, onRemoved } = node;
    node.onAdded = function (...args) {
        off = false;
        events.forEach((name) => globalThis.addEventListener(name, later));
        later();
        return onAdded?.apply(this, args);
    };
    node.onConnectionsChange = function (...args) { const result = onConnectionsChange?.apply(this, args); node.graph?.change?.(); later(); return result; };
    node.onConfigure = function (...args) { const result = onConfigure?.apply(this, args); later(); return result; };
    node.onRemoved = function (...args) {
        off = true;
        subscribed.forEach((row) => row.stop());
        subscribed = [];
        events.forEach((name) => globalThis.removeEventListener(name, later));
        return onRemoved?.apply(this, args);
    };
    later();
    return later;
}


/** Tells the graph when a person changes one of these widgets, so the nodes around it can follow. */
export function reportChanges(node, widgets) {
    for (const widget of widgets) {
        if (!widget) continue;
        const { callback } = widget;
        widget.callback = function (...args) { const result = callback?.apply(this, args); node.graph?.change?.(); return result; };
    }
}

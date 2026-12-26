import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { element, setNativeWidgetValue } from "../_awiw_core/dom.js";
import { labelInputs } from "../_awiw_core/input_sources.js";
import { addRow, addSegments, fitHeight, setAdvanced, showWidget } from "../_awiw_core/native_look.js";
import { changeGraph, reportChanges, typeOf, watchFlow, widgetOf } from "../_awiw_core/preset_flow.js";
import { UPSCALE_RESELECT_VALUE } from "../_awiw_core/upscale_migration.js";
import { firstExecutionValue } from "../_awiw_core/v3_execution.js";
import { resolveV3SeedSource } from "../_awiw_core/v3_seed.js";
import { NODE_IDS } from "../_awiw_core/wireless_autolink.js";


const STATES = new Map();
const LINE = 19;
const SEEDVR = { core_model: "model", core_vae: "vae" };
const SEEDVR_MORE = { steps: "steps", cfg: "cfg", sampler_name: "sampler", scheduler: "scheduler", color_correction: "color correction", tile_size: "vae tile size (0 auto)" };
const get = (node, name) => widgetOf(node, name)?.value;
const settings = (node) => JSON.stringify(node.widgets.filter((widget) => widget.serialize !== false).map((widget) => widget.value));
const wired = (node, name) => node.inputs?.some((input) => input.name === name && input.link != null) === true;
let prompt = "";


/** What a person has to know before the next run. */
function says(state) {
    const { node } = state, rtx = get(node, "engine") === "rtx-vsr";
    if (rtx && !globalThis.LiteGraph?.registered_node_types?.RTXVideoSuperResolution) return "RTX needs the official Nvidia VFX nodes for ComfyUI. They are not installed here.";
    if (!rtx && Object.keys(SEEDVR).some((name) => get(node, name) === UPSCALE_RESELECT_VALUE)) return "This workflow used an upscaler that is gone. Choose a model and a VAE.";
    return "";
}


function made({ node, done }) {
    if (!done || done.settings !== settings(node)) return "";
    const { input_size: from, target_size: to, effective_scale: scale, requested_scale: wanted } = done.status;
    return `${from} → ${to}${scale < wanted ? `, ${Number(scale)}× to stay within the longest edge` : ""}`.replaceAll(" x ", " × ");
}


function draw(state) {
    const { node, foot } = state, w = (name) => widgetOf(node, name), rtx = get(node, "engine") === "rtx-vsr";
    state.engine.draw();
    state.scale.draw();
    for (const [name, label] of Object.entries(SEEDVR)) showWidget(w(name), !rtx, label);
    showWidget(w("custom_scale"), get(node, "scale_mode") === "custom", "times");
    showWidget(w("max_edge"), true, "longest edge (0 any)");
    for (const [name, label] of Object.entries(SEEDVR_MORE)) showWidget(w(name), !rtx, label);
    showWidget(w("tile_overlap"), !rtx && Number(get(node, "tile_size")) > 0, "tile overlap");
    showWidget(w("seed_value"), !rtx && !resolveV3SeedSource(node, NODE_IDS.upscaleStudio, app).external, "seed");
    showWidget(w("video_chunk_frames"), !rtx && wired(node, "video"), "frames at once (0 all)");
    for (const name of [...Object.keys(SEEDVR_MORE), "tile_overlap", "seed_value", "video_chunk_frames"]) setAdvanced(w(name), true);
    showWidget(w("rtx_quality"), rtx, "quality");
    showWidget(w("rtx_strength"), rtx, "strength");

    const trouble = says(state), text = trouble || made(state), note = element("p", trouble ? "awiw-note two" : "awiw-note two plain", text);
    note.title = text;
    foot.root.replaceChildren(note);
    state.height = LINE * (text.length > 40 ? 2 : 1);
    showWidget(foot.widget, Boolean(text));
    labelInputs(node, app);
    fitHeight(node);
}


export function install(node) {
    if (typeOf(node) !== NODE_IDS.upscaleStudio || STATES.has(node) || typeof node.addDOMWidget !== "function") return STATES.get(node) ?? null;
    const state = { node, ran: null, done: null, height: LINE };
    STATES.set(node, state);
    const native = [...node.widgets];
    const write = (name) => (value) => changeGraph(app, node.graph, () => setNativeWidgetValue(widgetOf(node, name), value, { node, canvas: app.canvas }));
    state.engine = addSegments(node, widgetOf(node, "engine"), { seedvr2: "SeedVR2", "rtx-vsr": "RTX" }, write("engine"), widgetOf(node, "core_model"));
    state.scale = addSegments(node, widgetOf(node, "scale_mode"), { "2x": "2×", "4x": "4×", custom: "Custom" }, write("scale_mode"));
    state.foot = addRow(node, "awiw_upscale_foot", { height: () => state.height });
    reportChanges(node, native);
    const { onExecuted, onRemoved, onAdded } = node;
    node.onExecuted = function (output, ...args) {
        const result = onExecuted?.call(this, output, ...args);
        const status = firstExecutionValue(output?.ui ?? output, "upscale_studio_status");
        // This is said before the enlarging itself has run, so it counts only once the whole run is through.
        if (status) Object.assign(state, { ran: { status, prompt, settings: settings(node) }, done: null });
        return result;
    };
    node.onRemoved = function (...args) { STATES.delete(node); return onRemoved?.apply(this, args); };
    node.onAdded = function (...args) { STATES.set(node, state); return onAdded?.apply(this, args); };
    watchFlow(node, () => draw(state));
    draw(state);
    return state;
}


api.addEventListener("execution_start", (event) => { prompt = String(event.detail?.prompt_id ?? ""); });
for (const name of ["execution_success", "execution_error", "execution_interrupted"]) api.addEventListener(name, (event) => {
    for (const state of STATES.values()) {
        if (!state.ran || state.ran.prompt !== String(event.detail?.prompt_id ?? "")) continue;
        Object.assign(state, { done: name === "execution_success" ? state.ran : null, ran: null });
        draw(state);
    }
});
app.registerExtension({ name: "Anythingwhatiwant.UpscaleStudio", nodeCreated: install });

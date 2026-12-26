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
const NAMES = { "2x": "2×", "4k": "4K", "4x": "4×", custom: "Custom" };
const get = (node, name) => widgetOf(node, name)?.value;
const settings = (node) => JSON.stringify(node.widgets.filter((widget) => widget.serialize !== false).map((widget) => widget.value));
const wired = (node, name) => node.inputs?.some((input) => input.name === name && input.link != null) === true;
let prompt = "";

/* Each engine names the rows it uses and, under `more`, those behind "Show advanced inputs". */
const IMAGE = {
    size: "scale_mode", before: "core_model",
    engines: {
        seedvr2: { name: "SeedVR2", rows: { ...SEEDVR, max_edge: "longest edge (0 any)" },
            more: { steps: "steps", cfg: "cfg", sampler_name: "sampler", scheduler: "scheduler", color_correction: "color correction", tile_size: "vae tile size (0 auto)", tile_overlap: "tile overlap", seed_value: "seed" } },
        "upscale-model": { name: "Model", rows: { upscale_model: "model", max_edge: "longest edge (0 any)" } },
        "rtx-vsr": { name: "RTX", rows: { rtx_quality: "quality", rtx_strength: "strength", max_edge: "longest edge (0 any)" } },
    },
    custom: { custom_scale: "times" },
};
const VIDEO = {
    size: "size", before: "width",
    engines: {
        relayvsr: { name: "RelayVSR", sizes: ["2x", "4k", "4x"], rows: { detail: "detail" } },
        "rtx-vsr": { name: "RTX", sizes: ["2x", "4k", "custom"], rows: { quality: "quality", strength: "strength" } },
        seedvr2: { name: "SeedVR2", sizes: ["2x"], rows: SEEDVR,
            more: { color_correction: "color correction", tile_size: "vae tile size (0 auto)", video_chunk_frames: "frames at once (0 all)", seed_value: "seed" } },
    },
    custom: { width: "width", height: "height" },
};
const KINDS = { [NODE_IDS.upscaleStudio]: IMAGE, [NODE_IDS.videoUpscale]: VIDEO };


/** What a person has to know before the next run. */
function says({ node, kind }) {
    const engine = get(node, "engine"), size = get(node, kind.size);
    if (kind === IMAGE && wired(node, "video")) return "This node is for pictures. Connect the video to Upscale Video.";
    if (engine === "rtx-vsr" && !globalThis.LiteGraph?.registered_node_types?.RTXVideoSuperResolution) return "RTX needs the official Nvidia VFX nodes for ComfyUI. They are not installed here.";
    if (engine === "seedvr2" && Object.keys(SEEDVR).some((name) => get(node, name) === UPSCALE_RESELECT_VALUE)) return "This workflow used an upscaler that is gone. Choose a model and a VAE.";
    if (engine === "relayvsr") {
        // The 4× model makes the smaller sizes too; the 2× model reaches 4K only from a video of half that size.
        const has = widgetOf(node, "engine").options?.relay_factors ?? [2, 4];
        if (!has.length || size === "4x" && !has.includes(4)) return `RelayVSR ${size === "2x" ? 2 : 4}× is not installed. Get it from AWIW's Model Hub.`;
    }
    return "";
}


function made({ node, done }) {
    if (!done || done.settings !== settings(node)) return "";
    const { input_size: from, target_size: to, effective_scale: scale = 1, requested_scale: wanted = 1 } = done.status;
    return `${from} → ${to}${scale < wanted ? `, ${Number(scale)}× to stay within the longest edge` : ""}`.replaceAll(" x ", " × ");
}


function draw(state) {
    const { node, foot, kind } = state, engine = kind.engines[get(node, "engine")] ?? Object.values(kind.engines)[0], size = get(node, kind.size);
    state.engine.draw();
    state.size.draw(engine.sizes);
    const all = Object.assign({}, kind.custom, ...Object.values(kind.engines).map(({ rows, more }) => ({ ...rows, ...more })));
    const used = { ...(size === "custom" ? kind.custom : {}), ...engine.rows, ...engine.more };
    if (!(Number(get(node, "tile_size")) > 0)) delete used.tile_overlap;
    if (kind === IMAGE && resolveV3SeedSource(node, NODE_IDS.upscaleStudio, app).external) delete used.seed_value;
    for (const name of Object.keys(all)) {
        showWidget(widgetOf(node, name), name in used, all[name]);
        setAdvanced(widgetOf(node, name), Boolean(engine.more?.[name]));
    }

    const trouble = says(state), text = trouble || made(state), note = element("p", trouble ? "awiw-note two" : "awiw-note two plain", text);
    note.title = text;
    foot.root.replaceChildren(note);
    state.height = LINE * (text.length > 40 ? 2 : 1);
    showWidget(foot.widget, Boolean(text));
    labelInputs(node, app);
    fitHeight(node);
}


export function install(node) {
    const kind = KINDS[typeOf(node)];
    if (!kind || STATES.has(node) || typeof node.addDOMWidget !== "function") return STATES.get(node) ?? null;
    const state = { node, kind, ran: null, done: null, height: LINE };
    STATES.set(node, state);
    const native = [...node.widgets];
    const write = (name, value) => setNativeWidgetValue(widgetOf(node, name), value, { node, canvas: app.canvas });
    const choose = (name) => (value) => changeGraph(app, node.graph, () => {
        write(name, value);
        const sizes = kind.engines[get(node, "engine")]?.sizes;
        if (sizes && !sizes.includes(get(node, kind.size))) write(kind.size, sizes[0]);
    });
    const names = (list) => Object.fromEntries(list.map((value) => [value, NAMES[value]]));
    state.engine = addSegments(node, widgetOf(node, "engine"), Object.fromEntries(Object.entries(kind.engines).map(([id, { name }]) => [id, name])), choose("engine"), widgetOf(node, kind.before));
    state.size = addSegments(node, widgetOf(node, kind.size), names(kind === IMAGE ? ["2x", "4x", "custom"] : ["2x", "4k", "4x", "custom"]), choose(kind.size), widgetOf(node, kind.before));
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

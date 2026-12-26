import { app } from "/scripts/app.js";
import { element, setNativeWidgetValue } from "../_awiw_core/dom.js";
import { labelInputs } from "../_awiw_core/input_sources.js";
import { addRow, button, fitHeight, icon, setAdvanced, showWidget } from "../_awiw_core/native_look.js";
import { changeGraph, modelPath, reportChanges, typeOf, watchFlow, widgetOf } from "../_awiw_core/preset_flow.js";
import { mountPresetRow } from "../_awiw_core/preset_row.js";
import { findPreset, loadShelf, presetValues } from "../_awiw_core/preset_shelf.js";
import { readV3LastSeed, resolveV3SeedSource, storeV3LastSeed, V3_SEED_SOURCE_CHANGE_EVENT } from "../_awiw_core/v3_seed.js";
import { NODE_IDS } from "../_awiw_core/wireless_autolink.js";


export const NODE_ID = NODE_IDS.samplerStudio;
const VALUES = { steps: "steps", cfg: "cfg", sampler: "sampler_name", scheduler: "scheduler" };
// What the official workflow of a model does beside its steps, told where its schedule is chosen (IDEOGRAM4_SCHEDULES in the node).
const WAYS = Object.fromEntries(["ideogram4", "ideogram4_quality", "ideogram4_turbo"].map((name) => [name, "Last 30% at CFG 3, negative text not used."]));
const STATES = new WeakMap();
const get = (node, name) => widgetOf(node, name)?.value;
const first = (output, name) => [(output?.ui ?? output)?.[name]].flat()[0];


/** The native "control after generate" of the seed, whatever this ComfyUI calls it. */
function seedControl(node) {
    const after = node.widgets.slice(node.widgets.indexOf(widgetOf(node, "seed_value")) + 1);
    return after.find((widget) => widget.name === "control_after_generate")
        ?? after.find((widget) => ["fixed", "increment", "decrement", "randomize"].every((value) => widget.options?.values?.includes?.(value))) ?? null;
}


function write(node, values) {
    changeGraph(app, node.graph, () => {
        for (const [name, value] of values) if (value !== undefined && value !== "") setNativeWidgetValue(name === "control" ? seedControl(node) : widgetOf(node, name), value, { node, canvas: app.canvas });
    });
}


function choose(state, preset) {
    const { node } = state;
    if (!preset) return;
    const values = presetValues(preset);
    write(node, [...Object.entries(VALUES).map(([key, name]) => [name, values[key]]), ["mode", "custom"], ["preset", preset.id], ["preset_name", preset.name]]);
}


function draw(state) {
    const { node, row, foot } = state, w = (name) => widgetOf(node, name);
    // Behind a Model Studio the preset is chosen there, for all of them at once.
    const path = modelPath(node, app), last = path.at(-1);
    const follows = last && typeOf(last.node) === NODE_IDS.modelStudio && last.output === 0;
    const auto = get(node, "mode") === "auto", seed = resolveV3SeedSource(node, NODE_ID, app), local = seed.kind === "local";
    const control = seedControl(node), wired = node.inputs?.some((slot) => slot.name === "sigmas" && slot.link != null);

    showWidget(row.widget, !follows && !auto);
    row.draw();
    // "auto" is only on nodes made before presets filled these fields; a new one is always custom.
    if (w("mode")?.options) w("mode").options.values = ["custom", "auto"];
    showWidget(w("mode"), auto, "values");
    // The steps of a scheduler node take the place of the ones here.
    for (const name of [...Object.values(VALUES), "denoise"]) showWidget(w(name), !auto && !(wired && ["steps", "scheduler", "denoise"].includes(name)), name);
    showWidget(w("seed_value"), local, "seed");
    showWidget(control, local);
    showWidget(w("preset"), false);
    showWidget(w("preset_name"), false);
    showWidget(w("preview_enabled"), true, "preview while sampling");
    setAdvanced(w("mode"), false);
    setAdvanced(w("preview_enabled"), true);

    const was = local && control?.value !== "fixed" ? readV3LastSeed(node) : null, usable = was && was.source === "local";
    // Model Studio sets a family's shift by itself; behind another loader ComfyUI's own node has to.
    const chosen = follows || auto ? null : findPreset(get(node, "preset")), shift = chosen ? presetValues(chosen).shift : 0;
    const way = auto || wired ? "" : WAYS[get(node, "scheduler")]
        ?? (shift && !path.some((step) => typeOf(step.node).startsWith("ModelSampling")) ? `Put ModelSamplingAuraFlow before it, shift ${shift}.` : "");
    foot.root.replaceChildren(...(usable ? [state.last] : []), ...(way ? [element("p", "awiw-note plain", way)] : []));
    if (usable) state.last.querySelector(".v").textContent = String(was.value);
    for (const note of foot.root.querySelectorAll("p")) note.style.margin = "0";
    state.height = (usable ? 24 : 0) + (way ? 22 : 0);
    showWidget(foot.widget, state.height > 0);
    labelInputs(node, app);
    fitHeight(node);
}


export function install(node) {
    if (typeOf(node) !== NODE_ID || STATES.has(node) || typeof node.addDOMWidget !== "function") return STATES.get(node) ?? null;
    const state = { node, height: 0, ran: null };
    STATES.set(node, state);
    state.row = mountPresetRow(node, app, {
        chosen: () => get(node, "preset"), choose: (preset) => choose(state, preset),
        now: () => Object.fromEntries(Object.entries(VALUES).map(([key, name]) => [key, get(node, name)])),
    });
    state.foot = addRow(node, "awiw_sampler_foot", { height: () => state.height });
    state.last = button("awiw-field awiw-line", element("span", "l", "last seed"), "Use this seed again", () => {
        const was = readV3LastSeed(node);
        if (was) write(node, [["seed_value", was.value], ["control", "fixed"]]);
    });
    state.last.append(element("span", "v"), icon("back"));
    reportChanges(node, node.widgets.filter((widget) => ![state.row.widget, state.foot.widget].includes(widget)));

    const { onExecuted } = node;
    node.onExecuted = function (output, ...args) {
        const result = onExecuted?.call(this, output, ...args);
        state.ran = first(output, "sampler_studio_effective") ?? null;
        storeV3LastSeed(node, first(output, "sampler_studio_seed"), { source: first(output, "sampler_studio_seed_source") });
        draw(state);
        return result;
    };
    // Generation Archive writes down what was sampled with. On auto only the run itself knows.
    node._samplerStudioController = { effectivePresentation: () => ({ settings: get(node, "mode") === "auto" ? state.ran : null }) };
    const refresh = () => draw(state), later = watchFlow(node, refresh);
    globalThis.addEventListener(V3_SEED_SOURCE_CHANGE_EVENT, later);
    const { onRemoved } = node;
    node.onRemoved = function (...args) { globalThis.removeEventListener(V3_SEED_SOURCE_CHANGE_EVENT, later); return onRemoved?.apply(this, args); };
    draw(state);
    loadShelf().catch((error) => console.warn("[AWIW] presets", error));
    return state;
}


app.registerExtension({ name: "Anythingwhatiwant.SamplerStudio", nodeCreated: install });

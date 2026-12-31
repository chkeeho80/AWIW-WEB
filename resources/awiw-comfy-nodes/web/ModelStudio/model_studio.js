import { app } from "/scripts/app.js";
import { setNativeWidgetValue } from "../_awiw_core/dom.js";
import { indexLiveGraph } from "../_awiw_core/live_graph.js";
import { fitHeight, lightRows, say, setAdvanced, showWidget } from "../_awiw_core/native_look.js";
import { changeGraph, nodesAfter, reportChanges, watchFlow, widgetOf } from "../_awiw_core/preset_flow.js";
import { mountPresetRow } from "../_awiw_core/preset_row.js";
import { loadShelf, presetValues, wayOf } from "../_awiw_core/preset_shelf.js";


export const NODE_ID = "Anythingwhatiwant_ModelStudio";
const EMBEDDED = "embedded";
const FILE_LISTS = { checkpoint: "checkpoint_name", diffusion: "diffusion_name", clip: "clip_name1", vae: "vae_name" };
const STATES = new WeakMap();
const nothingHere = (value) => String(value).startsWith("__awiw_no_");
const fileLabel = (value) => !value ? "none" : value === EMBEDDED ? "in the checkpoint" : String(value).replace(/\.(safetensors|ckpt|pt|pth|bin|gguf)$/i, "");
const get = (node, name) => widgetOf(node, name)?.value ?? "";


/** What the nodes hold now, in the shape of a preset. A part that no node after this one takes is null. */
function standing(node) {
    const { loras, samplers } = nodesAfter(node, app), sampler = samplers[0], mode = get(node, "clip_mode");
    const checkpoint = get(node, "source_kind") === "checkpoint";
    const of = (name) => sampler ? widgetOf(sampler, name)?.value ?? null : null;
    return {
        source: checkpoint ? "checkpoint" : "diffusion",
        primary: get(node, checkpoint ? "checkpoint_name" : "diffusion_name"),
        second: checkpoint ? "" : get(node, "secondary_diffusion_name"),
        clips: mode === EMBEDDED ? [] : [get(node, "clip_name1"), ...(mode === "dual" ? [get(node, "clip_name2")] : [])],
        clipType: mode === EMBEDDED ? "" : get(node, "clip_type"),
        vae: get(node, "vae_mode") === EMBEDDED ? "" : get(node, "vae_name"),
        steps: of("steps"), cfg: of("cfg"), sampler: of("sampler_name"), scheduler: of("scheduler"),
        loras: loras.length ? loras.flatMap((lora) => lora.awiwLoras?.read() ?? []) : null,
    };
}


function filesOf(values) {
    const checkpoint = values.source === "checkpoint", { clips, vae } = values;
    return {
        source_kind: values.source, checkpoint_name: checkpoint ? values.primary : "", diffusion_name: checkpoint ? "" : values.primary,
        secondary_diffusion_name: values.second,
        clip_mode: clips.length > 1 ? "dual" : clips.length ? "single" : EMBEDDED, clip_name1: clips[0] ?? "", clip_name2: clips[1] ?? "",
        ...(values.clipType ? { clip_type: values.clipType } : {}), shift: values.shift,
        vae_mode: vae ? "external" : EMBEDDED, vae_name: vae,
    };
}


function write(node, values) {
    const changed = Object.keys(values).filter((name) => {
        const widget = widgetOf(node, name);
        return widget && values[name] !== undefined && widget.value !== values[name] && setNativeWidgetValue(widget, values[name], { node, canvas: app.canvas });
    });
    lightRows(node, changed);
}


function together(state, work) {
    if (state.filling) return;
    changeGraph(app, state.node.graph, () => {
        state.filling = true;
        try { work(); } finally { state.filling = false; }
        arrange(state);
    });
}


/** Puts a preset's values on this node and on the ones after it. */
function fill(state, values) {
    const { node } = state, { loras, samplers } = nodesAfter(node, app);
    write(node, filesOf(values));
    for (const sampler of samplers) write(sampler, {
        mode: "custom", steps: values.steps, cfg: values.cfg, sampler_name: values.sampler || undefined, scheduler: values.scheduler || undefined,
    });
    loras.forEach((lora, index) => lora.awiwLoras?.write(index ? [] : values.loras));
    if (values.loras.length && !loras.length) say(app, "warn", `This preset has ${values.loras.length} LoRA. Add a LoRA Studio to use it.`);
}


function choose(state, preset) {
    if (!preset) return;
    together(state, () => {
        fill(state, presetValues(preset));
        write(state.node, { preset_id: preset.id, preset_name: preset.name });
    });
}


/** What a new preset is kept with: the values standing here, and the maker's way its model is made with. */
function body(state, preset) {
    const now = standing(state.node), way = wayOf(now.primary);
    const recipeId = way?.id ?? (preset?.profile === undefined ? preset?.recipeId : preset?.id) ?? "";
    return {
        ...now, recipeId, steps: now.steps ?? preset?.steps ?? way?.steps ?? 20, cfg: now.cfg ?? preset?.cfg ?? way?.cfg ?? 1,
        sampler: now.sampler ?? "", scheduler: now.scheduler ?? "", loras: now.loras ?? [],
    };
}


/** The list of either kind of model holds both, so choosing a file is enough to say which loader it needs. */
function chooseModel(state, file) {
    const { node, lists } = state, was = get(node, "source_kind");
    const own = lists[was]?.includes(file) ?? false, kind = own ? was : lists.checkpoint.includes(file) ? "checkpoint" : "diffusion";
    const way = wayOf(file), files = way?.settings && kind === "diffusion"
        ? { clips: way.settings.encoder_names, clipType: way.settings.clip_type, vae: way.settings.vae_name } : { clips: [], clipType: "", vae: "" };
    together(state, () => {
        // While a new preset is being made a model brings the files and values of its family. Otherwise only the model changes,
        // unless it is of the other kind: then the text encoder and VAE of the one before cannot stay.
        if (state.row.naming && way) {
            const now = standing(node), sameFamily = wayOf(state.primary) === way;
            fill(state, { ...now, ...files, source: kind, primary: file, second: way.settings?.secondary_diffusion_name ?? "", shift: way.shift ?? 0, steps: way.steps, cfg: way.cfg,
                sampler: way.sampler, scheduler: way.scheduler, loras: sameFamily ? now.loras ?? [] : [] });
        } else if (kind !== was) {
            write(node, filesOf({ ...files, source: kind, primary: file, second: "", shift: way?.shift ?? 0 }));
        } else if (way !== wayOf(state.primary)) {
            // The shift and the second model are the family's own: the ones before would spoil another family's pictures.
            write(node, { shift: way?.shift ?? 0, secondary_diffusion_name: way?.settings?.secondary_diffusion_name ?? "" });
        }
    });
}


function chooseClip(state, file) {
    const { node } = state;
    together(state, () => {
        if (file === EMBEDDED) return write(node, { clip_mode: EMBEDDED, clip_name1: "", clip_name2: "" });
        const type = get(node, "clip_name1") ? undefined : wayOf(standing(node).primary)?.settings?.clip_type;
        write(node, { clip_mode: get(node, "clip_name2") ? "dual" : "single", clip_name1: file, clip_type: type });
    });
}


const chooseSecondClip = (state, file) => together(state, () => write(state.node, { clip_mode: file ? "dual" : "single" }));
const chooseVae = (state, file) => together(state, () => write(state.node, file === EMBEDDED
    ? { vae_mode: EMBEDDED, vae_name: "" } : { vae_mode: "external", vae_name: file }));


/** Reads the files ComfyUI offers. Run again after its own refresh, which puts the plain lists back. */
function readLists(state) {
    const plain = (name) => {
        const values = widgetOf(state.node, name)?.options?.values;
        return (Array.isArray(values) ? values : []).filter((value) => value && !nothingHere(value) && value !== EMBEDDED);
    };
    state.lists = Object.fromEntries(Object.entries(FILE_LISTS).map(([kind, name]) => [kind, plain(name)]));
}


/** Shows one row for the model, the text encoder and the VAE, whichever native field holds it now. */
function arrange(state) {
    const { node, lists } = state, w = (name) => widgetOf(node, name);
    const checkpoint = get(node, "source_kind") === "checkpoint", clip = get(node, "clip_mode"), vae = get(node, "vae_mode");
    const offer = (name, values) => { const widget = w(name); if (widget) (widget.options ??= {}).values = values; };
    const inside = checkpoint ? [EMBEDDED] : [];
    for (const name of Object.values(FILE_LISTS).concat("clip_name2")) if (nothingHere(get(node, name))) w(name).value = "";
    if (clip !== "dual" && get(node, "clip_name2")) w("clip_name2").value = "";

    offer("checkpoint_name", [...new Set([...lists.checkpoint, ...lists.diffusion])]);
    offer("diffusion_name", [...new Set([...lists.diffusion, ...lists.checkpoint])]);
    offer("clip_mode", [EMBEDDED, ...lists.clip]);
    offer("clip_name1", [...inside, ...lists.clip]);
    offer("clip_name2", ["", ...lists.clip]);
    offer("vae_mode", [EMBEDDED, ...lists.vae]);
    offer("vae_name", [...inside, ...lists.vae]);

    for (const name of ["preset_id", "preset_name", "source_kind"]) showWidget(w(name), false);
    showWidget(w("checkpoint_name"), checkpoint, "model");
    showWidget(w("diffusion_name"), !checkpoint, "model");
    showWidget(w("clip_mode"), clip === EMBEDDED, "clip");
    showWidget(w("clip_name1"), clip !== EMBEDDED, "clip");
    showWidget(w("clip_name2"), clip !== EMBEDDED, "clip 2");
    showWidget(w("vae_mode"), vae === EMBEDDED, "vae");
    showWidget(w("vae_name"), vae !== EMBEDDED, "vae");
    showWidget(w("secondary_diffusion_name"), !checkpoint, "second model");
    setAdvanced(w("clip_name2"), clip !== "dual");
    setAdvanced(w("secondary_diffusion_name"), !get(node, "secondary_diffusion_name"));
    showWidget(w("shift"), true, "shift");
    setAdvanced(w("shift"), !get(node, "shift"));
    showWidget(w("weight_dtype"), !checkpoint, "weight_dtype");
    showWidget(w("clip_type"), clip !== EMBEDDED, "clip_type");
    showWidget(w("clip_device"), clip !== EMBEDDED, "clip_device");
    showWidget(w("context_channel"), true, "channel");
    showWidget(w("custom_channel"), get(node, "context_channel") === "custom", "channel name");
    state.primary = standing(node).primary;
    fitHeight(node);
}


export function install(node) {
    if ((node.comfyClass ?? node.type) !== NODE_ID || STATES.has(node) || typeof node.addDOMWidget !== "function") return STATES.get(node) ?? null;
    const state = { node, lists: {}, filling: false, primary: "" };
    STATES.set(node, state);
    state.row = mountPresetRow(node, app, {
        chosen: () => get(node, "preset_id"), now: () => standing(node), choose: (preset) => choose(state, preset), body: (preset) => body(state, preset),
    });
    readLists(state);
    for (const name of ["checkpoint_name", "diffusion_name", "clip_mode", "clip_name1", "clip_name2", "vae_mode", "vae_name", "secondary_diffusion_name"]) {
        const widget = widgetOf(node, name);
        if (widget) (widget.options ??= {}).getOptionLabel = fileLabel;
    }
    // These two rows list files, but what they hold is a way of loading: whoever fills the node from outside asks for that.
    for (const [name, ways] of [["clip_mode", [EMBEDDED, "single", "dual"]], ["vae_mode", [EMBEDDED, "external"]]]) {
        const widget = widgetOf(node, name);
        if (widget) widget.awiwChoices = ways;
    }
    const on = (name, act) => {
        const widget = widgetOf(node, name);
        if (!widget) return;
        const { callback } = widget;
        widget.callback = function (value, ...args) { const result = callback?.call(this, value, ...args); if (!state.filling) act(state, widget.value); return result; };
    };
    on("checkpoint_name", chooseModel);
    on("diffusion_name", chooseModel);
    on("clip_mode", chooseClip);
    on("clip_name1", chooseClip);
    on("clip_name2", chooseSecondClip);
    on("vae_mode", chooseVae);
    on("vae_name", chooseVae);
    on("context_channel", arrange);
    on("secondary_diffusion_name", arrange);
    on("shift", arrange);
    reportChanges(node, node.widgets.filter((widget) => widget !== state.row.widget));
    const { onConfigure } = node;
    node.onConfigure = function (...args) { const result = onConfigure?.apply(this, args); arrange(state); return result; };
    watchFlow(node, state.row.draw);
    arrange(state);
    loadShelf().catch((error) => console.warn("[AWIW] presets", error));
    return state;
}


app.registerExtension({
    name: "Anythingwhatiwant.ModelStudio",
    nodeCreated: install,
    refreshComboInNodes() {
        const graph = app.rootGraph ?? app.graph;
        for (const { node } of graph ? indexLiveGraph(graph) : []) { const state = STATES.get(node); if (state) { readLists(state); arrange(state); } }
        return loadShelf().catch(() => {});
    },
});


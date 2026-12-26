import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { element, setNativeWidgetValue } from "../_awiw_core/dom.js";
import { labelInputs, originOf } from "../_awiw_core/input_sources.js";
import { download, fileAddress, giveBack } from "../_awiw_core/kept_outputs.js";
import { addRow, addSegments, button, fitHeight, icon, openMenu, option, setAdvanced, showWidget } from "../_awiw_core/native_look.js";
import { changeGraph, reportChanges, typeOf, watchFlow, widgetOf } from "../_awiw_core/preset_flow.js";
import { firstExecutionValue } from "../_awiw_core/v3_execution.js";
import { NODE_IDS } from "../_awiw_core/wireless_autolink.js";
import { samplerStages } from "./sampler_stages.js";


const STATES = new WeakMap();
const NOTE = 36;
const get = (node, name) => widgetOf(node, name)?.value;
const write = (node, name, value) => changeGraph(app, node.graph, () => setNativeWidgetValue(widgetOf(node, name), value, { node, canvas: app.canvas }));


function readRecord(value) {
    try { return typeof value === "string" ? JSON.parse(value) : value; } catch { return null; }
}


function accept(state, output) {
    const source = output?.ui ?? output ?? {}, first = (name) => firstExecutionValue(source, `generation_archive_${name}`);
    if (first("status") === undefined && !source.generation_archive_files) return;
    const seen = JSON.stringify([source.generation_archive_files, first("record")]);
    if (state.seen === seen) return;
    const files = (source.generation_archive_files ?? []).filter((file) => file?.filename);
    // What went wrong is said on the node; that everything was saved is seen from the file name.
    const notes = first("status") === "idle" ? ["Nothing was saved: no picture arrived."]
        : [...(first("metadata_disabled") ? ["ComfyUI was started without metadata: only the picture was saved."] : []), ...(readRecord(first("record"))?.warnings ?? [])];
    Object.assign(state, { seen, files, notes, at: Math.max(0, files.length - 1) });
    draw(state);
}


function drawStage(state) {
    const { node, stage } = state, chosen = String(get(node, "primary_sampler_id") || "auto");
    state.stages = samplerStages(originOf(node, "images", app), app);
    const found = state.stages.find((row) => row.id === chosen);
    // With one sampler there is nothing to choose.
    showWidget(stage.widget, state.stages.length > 1 || (chosen !== "auto" && !found));
    state.pick.querySelector(".v").replaceChildren(found ? found.detail || found.name
        : element("em", "", chosen === "auto" ? `choose one of ${state.stages.length}` : "the chosen sampler is gone"));
}


function draw(state) {
    const { node, saved } = state, w = (name) => widgetOf(node, name), format = get(node, "image_format");
    state.format.draw();
    showWidget(w("primary_sampler_id"), false);
    showWidget(w("filename_prefix"), true, "filename");
    showWidget(w("save_workflow"), true, "save workflow");
    showWidget(w("save_parameters"), true, "save Civitai info");
    showWidget(w("png_compress_level"), format === "png", "png compression");
    showWidget(w("jpeg_quality"), format === "jpeg", "jpeg quality");
    showWidget(w("webp_lossless"), format === "webp", "lossless");
    showWidget(w("webp_quality"), format === "webp", get(node, "webp_lossless") === true ? "webp effort" : "webp quality");
    showWidget(w("keep_lora_tags"), get(node, "save_parameters") !== false, "keep LoRA tags");
    showWidget(w("show_lora_strengths"), get(node, "save_parameters") !== false, "list LoRA strengths");
    for (const name of ["png_compress_level", "jpeg_quality", "webp_lossless", "webp_quality", "keep_lora_tags", "show_lora_strengths"]) setAdvanced(w(name), true);
    drawStage(state);

    const file = state.files[state.at];
    if (file) {
        state.file.querySelector(".v").textContent = file.filename;
        state.file.disabled = state.files.length < 2;
        state.file.querySelector(".l").textContent = state.files.length > 1 ? `saved ${state.files.length}` : "saved";
    }
    const note = element("p", "awiw-note two", state.notes.join(" "));
    note.title = state.notes.join("\n");
    saved.root.replaceChildren(...(file ? [state.line] : []), ...(state.notes.length ? [note] : []));
    state.height = (file ? 24 : 0) + (state.notes.length ? NOTE : 0);
    showWidget(saved.widget, state.height > 0);
    labelInputs(node, app);
    fitHeight(node);
}


export function install(node) {
    if (typeOf(node) !== NODE_IDS.generationArchive || STATES.has(node) || typeof node.addDOMWidget !== "function") return STATES.get(node) ?? null;
    const state = { node, files: [], notes: [], stages: [], at: 0, seen: "", height: 0 };
    STATES.set(node, state);
    const native = [...node.widgets];
    state.format = addSegments(node, widgetOf(node, "image_format"), { png: "PNG", jpeg: "JPEG", webp: "WebP" }, (value) => write(node, "image_format", value), widgetOf(node, "png_compress_level"));

    state.stage = addRow(node, "awiw_archive_sampler");
    state.pick = button("awiw-field awiw-line", element("span", "l", "info from"), "The sampler whose settings are saved with the picture", () => openMenu(state.pick, (menu, close) => {
        const now = String(get(node, "primary_sampler_id") || "auto");
        menu.append(...state.stages.map((row, index) => option(row.detail || row.name, index ? `${row.name}, earlier` : `${row.name}, last`, row.id === now,
            () => { close(); write(node, "primary_sampler_id", row.id); })));
    }));
    state.pick.append(element("span", "v"), icon("down"));
    state.stage.root.append(state.pick);

    state.saved = addRow(node, "awiw_archive_saved", { height: () => state.height });
    state.line = element("div", "awiw-line");
    const address = () => fileAddress(api, state.files[state.at]);
    state.file = button("awiw-field", element("span", "l", "saved"), "The files of the last run", () => openMenu(state.file, (menu, close) => {
        menu.append(...state.files.map((file, index) => option(file.filename, "", index === state.at, () => { close(); state.at = index; draw(state); })));
    }));
    state.file.append(element("span", "v"), icon("down"));
    state.line.append(state.file, button("awiw-tool", icon("open"), "Open the saved file", () => window.open(address(), "_blank", "noopener")),
        button("awiw-tool", icon("get"), "Download the saved file", () => download(address(), state.files[state.at].filename)));
    reportChanges(node, native);

    const { onExecuted } = node;
    node.onExecuted = function (output, ...args) {
        const result = onExecuted?.call(this, output, ...args);
        accept(state, output);
        return result;
    };
    watchFlow(node, () => draw(state));
    draw(state);
    return state;
}


app.registerExtension({
    name: "Anythingwhatiwant.GenerationArchive",
    nodeCreated: install,
    onNodeOutputsUpdated: (outputs) => giveBack(app, NODE_IDS.generationArchive, outputs, (node, output) => { const state = install(node); if (state) accept(state, output); }),
});

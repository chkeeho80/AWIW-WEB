import { app } from "/scripts/app.js";
import { element, installStyleOnce, setNativeWidgetValue } from "../_awiw_core/dom.js";
import { addRow, addSegments, button, fitHeight, icon, lightRows, openMenu, option, showWidget } from "../_awiw_core/native_look.js";
import { changeGraph, reportChanges, typeOf, watchFlow, widgetOf } from "../_awiw_core/preset_flow.js";
import { mountPresetRow } from "../_awiw_core/preset_row.js";
import { NODE_IDS } from "../_awiw_core/wireless_autolink.js";
import { SIZE_SHELF } from "./size_shelf.js";


const STATES = new WeakMap();
const TIMES = { base: 1, "2x": 2, "3x": 3, "4x": 4 };
const MOST = 65536, PAPER = 148, SHEET = 112;
const RATIOS = {
    square_1_1: [1, 1], portrait_1_2: [1, 2], portrait_2_3: [2, 3], portrait_3_4: [3, 4], portrait_4_5: [4, 5], portrait_5_7: [5, 7], portrait_9_16: [9, 16],
    landscape_3_2: [3, 2], landscape_4_3: [4, 3], landscape_5_4: [5, 4], landscape_7_5: [7, 5], wide_2_1: [2, 1], wide_16_9: [16, 9], ultrawide_21_9: [21, 9],
};
const CSS = `
.awiw-paper{position:relative;display:grid;place-items:center;height:${PAPER}px;border-radius:6px;background:var(--field);cursor:nwse-resize;touch-action:none}
.awiw-paper .sheet{position:relative;border-radius:3px;background:#ffffff1f;transition:width .28s cubic-bezier(.3,1,.3,1),height .28s cubic-bezier(.3,1,.3,1),background .2s}
.awiw-paper:hover .sheet,.awiw-paper[data-drag] .sheet{background:#ffffff2e}
.awiw-paper[data-drag] .sheet{transition:background .2s}
.awiw-paper .sheet::after{content:"";position:absolute;right:4px;bottom:4px;width:7px;height:7px;border:solid #ffffff80;border-width:0 1.5px 1.5px 0;border-radius:0 0 2px}
.awiw-row .awiw-paper .say{position:absolute;left:4px;bottom:4px;padding:3px 8px;border-radius:5px;text-align:left}
.awiw-row .awiw-paper button:hover{background:var(--field-hover);color:var(--ink)}
.awiw-paper .say b{display:block;font-weight:400;color:var(--ink)}
.awiw-row .awiw-paper .swap{position:absolute;top:4px;right:4px;width:24px;height:24px;border-radius:5px;display:grid;place-items:center}
`;
const get = (node, name) => widgetOf(node, name)?.value;
const divisor = (a, b) => b ? divisor(b, a % b) : a;
const within = (value) => Math.min(MOST, Math.max(1, Math.round(value)));
const grid = (node) => Number(get(node, "alignment")) || 0;
const size = (node) => ({ width: Number(get(node, "custom_width")), height: Number(get(node, "custom_height")) });
const fits = (value, step) => step ? Math.max(step, Math.round(value / step) * step) : within(value);
const ratioOf = ({ width, height }) => Object.keys(RATIOS).find((name) => width * RATIOS[name][1] === height * RATIOS[name][0]);


function write(node, values) {
    const now = size(node), next = { width: values.custom_width ?? now.width, height: values.custom_height ?? now.height };
    changeGraph(app, node.graph, () => {
        for (const [name, value] of Object.entries({ ...values, aspect_ratio: ratioOf(next) ?? get(node, "aspect_ratio") })) {
            setNativeWidgetValue(widgetOf(node, name), value, { node, canvas: app.canvas });
        }
    });
}


/** Saved with its sides changed over: the same size, written the way the rows show it. */
function straighten(node) {
    const swapped = widgetOf(node, "swapped");
    if (swapped?.value !== true) return;
    const { width, height } = size(node);
    widgetOf(node, "custom_width").value = height;
    widgetOf(node, "custom_height").value = width;
    swapped.value = false;
}


/** The size of a ratio with about the area there is now, both sides on the grid. */
function shapeOf(node, [w, h]) {
    const { width, height } = size(node), step = grid(node);
    // The whole ratio lands on the grid when both sides are the same multiple of it.
    const unit = step ? Math.max(step / divisor(step, w), step / divisor(step, h)) : 1;
    const times = Math.max(1, Math.round(Math.sqrt(width * height / (w * h)) / unit)) * unit;
    return { custom_width: within(w * times), custom_height: within(h * times) };
}


function drawPaper(state) {
    const { node, sheet, say } = state, { width, height } = size(node), times = TIMES[get(node, "output_scale")] ?? 1;
    const scale = SHEET / Math.max(width, height), by = divisor(width, height), [a, b] = [width / by, height / by];
    Object.assign(sheet.style, { width: `${Math.max(14, width * scale)}px`, height: `${Math.max(14, height * scale)}px` });
    say.replaceChildren(element("b", "", a < 40 && b < 40 ? `${a}:${b}` : (width / height).toFixed(2)),
        times > 1 ? `${width * times} × ${height * times}` : `${(width * height / 1048576).toFixed(1)} MP`);
}


function draw(state) {
    const { node, row, scale } = state, w = (name) => widgetOf(node, name);
    straighten(node);
    row.draw();
    scale.draw();
    drawPaper(state);
    for (const name of ["mode", "preset", "swapped", "aspect_ratio", "draft_name"]) showWidget(w(name), false);
    // The names on the shelf now, not those of when ComfyUI started.
    if (w("preset")?.options) w("preset").options.values = [...new Set([...SIZE_SHELF.names(), get(node, "preset")])];
    const step = grid(node) || 1;
    for (const name of ["width", "height"]) {
        const side = w(`custom_${name}`);
        showWidget(side, true, name);
        // ComfyUI rounds what is typed to these, counted from the least.
        Object.assign(side.options ??= {}, { step2: step, step: step * 10, min: step });
    }
    showWidget(w("alignment"), true, "round to");
    const image = node.inputs?.some((input) => input.name === "image" && input.link != null);
    showWidget(w("resize_policy"), image, "resize");
    showWidget(w("resize_fit"), image, "fit");
    fitHeight(node);
}


function drag(state, paper, start) {
    if (start.button || start.target.closest("button")) return;
    const { node } = state, from = size(node), step = Math.max(8, grid(node)), zoom = paper.getBoundingClientRect().height / PAPER;
    const speed = Math.max(from.width, from.height) / SHEET / zoom;
    paper.setPointerCapture(start.pointerId);
    app.canvas?.emitBeforeChange?.();
    const move = (event) => {
        paper.dataset.drag = "";
        write(node, { mode: "custom", custom_width: Math.min(MOST, fits(from.width + (event.clientX - start.clientX) * speed, step)),
            custom_height: Math.min(MOST, fits(from.height + (event.clientY - start.clientY) * speed, step)) });
    };
    const end = () => {
        paper.removeEventListener("pointermove", move);
        for (const type of ["pointerup", "pointercancel"]) paper.removeEventListener(type, end);
        delete paper.dataset.drag;
        app.canvas?.emitAfterChange?.();
    };
    paper.addEventListener("pointermove", move);
    for (const type of ["pointerup", "pointercancel"]) paper.addEventListener(type, end);
}


export function install(node) {
    if (typeOf(node) !== NODE_IDS.resolutionStudio || STATES.has(node) || typeof node.addDOMWidget !== "function") return STATES.get(node) ?? null;
    const state = { node };
    STATES.set(node, state);
    installStyleOnce("awiw-size-paper", CSS);
    const native = [...node.widgets], w = (name) => widgetOf(node, name);
    state.row = mountPresetRow(node, app, {
        shelf: SIZE_SHELF, chosen: () => get(node, "preset"), now: () => ({ ...size(node), alignment: grid(node) }),
        body: () => ({ ...size(node), alignment: grid(node) }),
        choose(preset) {
            if (!preset) return;
            write(node, { mode: "preset", preset: preset.name, custom_width: preset.width, custom_height: preset.height, alignment: String(preset.alignment || "off"), draft_name: preset.name });
            lightRows(node, ["custom_width", "custom_height"]);
            SIZE_SHELF.recent(preset.name);
        },
    });
    const paper = element("div", "awiw-paper");
    state.sheet = element("div", "sheet");
    state.say = button("say", "", "Choose a ratio", () => openMenu(state.say, (menu, close) => {
        const now = ratioOf(size(node));
        menu.append(...Object.entries(RATIOS).map(([name, ratio]) => {
            const next = shapeOf(node, ratio);
            return option(ratio.join(":"), `${next.custom_width} × ${next.custom_height}`, name === now, () => { close(); write(node, { mode: "custom", ...next }); });
        }));
    }));
    paper.append(state.sheet, state.say, button("swap", icon("swap"), "Swap width and height", () => {
        const { width, height } = size(node);
        write(node, { mode: "custom", custom_width: height, custom_height: width });
    }));
    paper.addEventListener("pointerdown", (event) => drag(state, paper, event));
    addRow(node, "awiw_paper", { height: () => PAPER, before: w("custom_width") }).root.append(paper);
    state.scale = addSegments(node, w("output_scale"), { base: "1×", "2x": "2×", "3x": "3×", "4x": "4×" }, (value) => write(node, { output_scale: value }));
    reportChanges(node, native);
    watchFlow(node, () => draw(state));
    draw(state);
    SIZE_SHELF.load().catch((error) => console.warn("[AWIW] sizes", error));
    return state;
}


app.registerExtension({ name: "Anythingwhatiwant.ResolutionStudio", nodeCreated: install });

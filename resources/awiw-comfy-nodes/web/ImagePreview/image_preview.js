import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { element, installStyleOnce } from "../_awiw_core/dom.js";
import { labelInputs } from "../_awiw_core/input_sources.js";
import { download, fileAddress, giveBack } from "../_awiw_core/kept_outputs.js";
import { addRow, button, fitHeight, icon } from "../_awiw_core/native_look.js";
import { typeOf, watchFlow } from "../_awiw_core/preset_flow.js";
import { firstExecutionValue } from "../_awiw_core/v3_execution.js";
import { NODE_IDS } from "../_awiw_core/wireless_autolink.js";


const STATES = new WeakMap();
const LEAST = 220, FACTS = 38;
const CSS = `
.awiw-row.awiw-view{display:flex;flex-direction:column;height:100%}
.awiw-view .stage{position:relative;flex:1;min-height:0;border-radius:6px;overflow:hidden;background:var(--field);outline:none}
.awiw-view .stage>img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.awiw-view .empty{position:absolute;inset:0;display:grid;place-items:center;padding:16px;text-align:center}
.awiw-view .many{position:absolute;inset:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(140px,42%),1fr));grid-auto-rows:minmax(90px,1fr);gap:3px;overflow:auto;scrollbar-width:thin}
.awiw-view .many button{position:relative;min-width:0;overflow:hidden}
.awiw-view .many img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;transition:opacity .15s}
.awiw-view .many button:hover img{opacity:.8}
.awiw-view .tools{position:absolute;right:6px;top:6px;display:flex;gap:4px;opacity:0;transition:opacity .18s}
.awiw-view .stage:hover .tools,.awiw-view .stage:focus-within .tools{opacity:1}
.awiw-view .turn{position:absolute;left:50%;bottom:6px;transform:translateX(-50%);display:flex;align-items:center;gap:4px;padding:0 2px;border-radius:6px;background:#1c1d1fcc;color:#fff}
.awiw-view .turn button{width:24px;height:24px;display:grid;place-items:center}
.awiw-row.awiw-view .tools .awiw-tool{background:#1c1d1fcc;color:#fff}
.awiw-view .facts{flex:none;max-height:${FACTS}px;display:flex;flex-wrap:wrap;gap:0 10px;padding:4px 2px 0;line-height:17px;white-space:nowrap;overflow:hidden}
.awiw-view .facts:empty{display:none}
.awiw-view .facts em{font-style:normal;color:var(--ink)}
`;


function facts(meta) {
    const said = (value) => value !== null && value !== undefined && value !== "";
    const part = (before, value, after = "") => {
        const made = element("span", "", before);
        made.append(element("em", "", typeof value === "number" ? String(Number(value.toFixed(6))) : String(value)), after);
        return made;
    };
    return [
        said(meta.steps) && part("", meta.steps, " steps"), said(meta.cfg) && part("cfg ", meta.cfg),
        said(meta.sampler) && part("", [meta.sampler, meta.scheduler].filter(said).join(", ")),
        (meta.resolution || meta.width) && part("", meta.resolution ?? `${meta.width} × ${meta.height}`), said(meta.seed) && part("seed ", meta.seed),
    ].filter(Boolean);
}


function draw(state) {
    const { stage, line, images, at } = state, image = images[at];
    if (!images.length) stage.replaceChildren(element("div", "empty", "The picture shows here after a run."));
    else if (at === null) {
        const many = element("div", "many");
        many.append(...images.map((row, index) => {
            const tile = element("img");
            Object.assign(tile, { src: fileAddress(api, row, { preview: "webp;75" }), alt: "", draggable: false });
            return button("", tile, `Picture ${index + 1} of ${images.length}`, () => show(state, index));
        }));
        many.addEventListener("wheel", (event) => event.stopPropagation());
        stage.replaceChildren(many);
    } else {
        const picture = element("img");
        Object.assign(picture, { src: fileAddress(api, image), alt: `Picture ${at + 1}`, draggable: false });
        picture.addEventListener("error", () => stage.replaceChildren(element("div", "empty", "This picture is not there any more. Run the workflow again.")));
        const tools = element("div", "tools"), turn = element("div", "turn");
        if (images.length > 1) {
            tools.append(button("awiw-tool", icon("grid"), "All pictures", () => show(state, null)));
            turn.append(button("", icon("left"), "Previous picture", () => step(state, -1)), element("span", "", `${at + 1} / ${images.length}`),
                button("", icon("right"), "Next picture", () => step(state, 1)));
        }
        tools.append(button("awiw-tool", icon("get"), "Download the picture", () => download(fileAddress(api, image), image.filename)));
        stage.replaceChildren(picture, tools, ...(images.length > 1 ? [turn] : []));
    }
    line.replaceChildren(...facts(state.meta ?? {}));
    line.title = state.meta?.reason ?? "";
}


function show(state, at) {
    state.at = at;
    draw(state);
    state.stage.focus({ preventScroll: true });
}
const step = (state, by) => show(state, (state.at + by + state.images.length) % state.images.length);


function accept(state, output) {
    const source = output?.ui ?? output ?? {}, images = source.image_preview_images ?? source.images;
    if (!Array.isArray(images)) return;
    const seen = JSON.stringify(images);
    if (state.seen === seen) return;
    Object.assign(state, { seen, images: images.filter((image) => image?.filename), meta: firstExecutionValue(source, "image_preview_metadata") ?? null });
    state.at = state.images.length > 1 ? null : 0;
    draw(state);
}


export function install(node) {
    if (typeOf(node) !== NODE_IDS.imagePreview || STATES.has(node) || typeof node.addDOMWidget !== "function") return STATES.get(node) ?? null;
    const state = { node, images: [], meta: null, at: 0, seen: "" };
    STATES.set(node, state);
    installStyleOnce("awiw-image-view", CSS);
    const row = addRow(node, "awiw_view", { height: () => LEAST + FACTS, grows: true });
    row.root.classList.add("awiw-view");
    state.stage = element("div", "stage");
    state.stage.tabIndex = 0;
    state.stage.addEventListener("keydown", (event) => {
        const { images, at } = state;
        if (images.length < 2 || at === null) return;
        const turn = { ArrowLeft: () => step(state, -1), ArrowRight: () => step(state, 1), Home: () => show(state, 0), End: () => show(state, images.length - 1), Escape: () => show(state, null) }[event.key];
        if (!turn) return;
        event.preventDefault();
        turn();
    });
    state.line = element("div", "facts");
    row.root.append(state.stage, state.line);
    if (node.size[0] < 320) node.setSize?.([320, 400]);
    const { onExecuted } = node;
    node.onExecuted = function (output, ...args) {
        const result = onExecuted?.call(this, output, ...args);
        accept(state, output);
        return result;
    };
    const follow = () => { labelInputs(node, app); fitHeight(node, { grows: true }); };
    watchFlow(node, follow);
    follow();
    draw(state);
    return state;
}


app.registerExtension({
    name: "Anythingwhatiwant.ImagePreview",
    nodeCreated: install,
    onNodeOutputsUpdated: (outputs) => giveBack(app, NODE_IDS.imagePreview, outputs, (node, output) => { const state = install(node); if (state) accept(state, output); }),
});

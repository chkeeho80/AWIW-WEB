import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { element, installStyleOnce, setNativeWidgetValue } from "../_awiw_core/dom.js";
import { labelInputs } from "../_awiw_core/input_sources.js";
import { addRow, button, fitHeight, icon, openMenu, option, setAdvanced, showWidget } from "../_awiw_core/native_look.js";
import { changeGraph, modelFile, reportChanges, watchFlow, widgetOf } from "../_awiw_core/preset_flow.js";
import { wayOf } from "../_awiw_core/preset_shelf.js";
import { installLoRAHandoffBridge } from "./lora_handoff.js";
import {
    assetNameKeys, assetWords, basename, clampStrength, familyFromAsset, MAX_ROWS, nameKey, NO_LORA, NODE_ID, normalizeRows, normalizeSelected, normalizeWords,
    objectInfoCatalog, parseRows, serializeRows, updateTriggerText, usableName,
} from "./lora_rows.js";
import { apply, discover, workflowOpened, workflowOpening } from "./lora_transfer.js";


const STATES = new WeakMap();
const MENU_BATCH = 120;
const CSS = `
.awiw-loras{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;max-height:420px;overflow:auto;scrollbar-width:thin;scrollbar-color:#55565e transparent}
.awiw-lora{display:grid;grid-template-columns:minmax(0,1fr);gap:4px}
.awiw-lora .line{display:flex;align-items:center;height:24px;gap:4px;color:var(--ink);transition:opacity .2s}
.awiw-lora.off .line{opacity:.45}
.awiw-lora .dot{width:20px;height:24px;flex:none;display:grid;place-items:center}
.awiw-lora .dot::before{content:"";width:8px;height:8px;border-radius:50%;border:1.5px solid var(--quiet);transition:background .2s,border-color .2s}
.awiw-lora:not(.off) .dot::before{background:var(--ink);border-color:var(--ink)}
.awiw-lora .name{flex:1;min-width:0;height:24px;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.awiw-lora .name.lost{color:#d9a57c}
.awiw-row .awiw-lora input.s{width:48px;height:22px;flex:none;border-radius:5px;text-align:right;padding:0 7px 2px;cursor:ew-resize;font-variant-numeric:tabular-nums;touch-action:none;color:var(--ink)}
.awiw-row .awiw-lora input.s:hover,.awiw-row .awiw-lora input.s:focus{background:var(--field-hover)}
.awiw-row .awiw-lora input.s:focus{cursor:text}
.awiw-lora .x{width:20px;height:24px;flex:none;display:grid;place-items:center;color:var(--quiet)}.awiw-lora .x:hover{color:var(--ink)}
.awiw-lora .more{display:grid;gap:4px;padding:0 0 6px 24px}
.awiw-lora .words{display:flex;flex-wrap:wrap;gap:4px}
.awiw-lora .words button{height:22px;max-width:100%;padding:0 9px;border-radius:11px;background:var(--field);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.awiw-lora .words button[aria-pressed=true]{color:var(--ink);background:#ffffff2b}
.awiw-lora .more .awiw-line>span{align-self:center}
`;


/* ---- the LoRA files and what is known of them ---- */
const known = { families: new Map(), words: new Map(), at: 0, asking: null };

async function readJson(path) {
    const response = await api.fetchApi(path, { cache: "no-store" });
    if (!response.ok) throw new Error(`ComfyUI answered ${response.status}`);
    return response.json();
}

function readKnown() {
    if (known.asking || Date.now() - known.at < 300_000) return known.asking ?? Promise.resolve();
    known.asking = readJson("/anythingwhatiwant/lora-assets").then(({ items = [] }) => {
        for (const asset of items) for (const key of assetNameKeys(asset)) {
            known.families.set(key, familyFromAsset(asset));
            known.words.set(key, assetWords(asset));
        }
        known.at = Date.now();
    }).finally(() => { known.asking = null; });
    return known.asking;
}

const readCatalog = async () => objectInfoCatalog(await readJson(`/object_info/${encodeURIComponent(NODE_ID)}`));
const filesOf = (state) => (widgetOf(state.node, "lora_name")?.options?.values ?? []).filter((name) => usableName(name));


/* ---- the rows of one node ---- */
function set(state, name, value) { return setNativeWidgetValue(widgetOf(state.node, name), value, { node: state.node, canvas: app.canvas }); }

/** Writes the rows down. The single native LoRA fields hold the first one that is on, as older workflows read them. */
function store(state) {
    state.rows = normalizeRows(state.rows);
    state.saved = serializeRows(state.rows);
    const first = state.rows.find((row) => row.enabled);
    set(state, "lora_stack_json", state.saved);
    set(state, "lora_name", first?.name ?? NO_LORA);
    set(state, "strength_model", first?.strength_model ?? 0);
    set(state, "strength_clip", first?.strength_clip ?? 0);
}

function change(state, work) {
    changeGraph(app, state.node.graph, () => { work(); store(state); draw(state); });
}

function read(state) {
    const saved = String(widgetOf(state.node, "lora_stack_json")?.value ?? "");
    if (saved === state.saved) return;
    const parsed = parseRows(saved), name = usableName(widgetOf(state.node, "lora_name")?.value);
    state.rows = parsed.kind === "valid" ? parsed.rows : parsed.kind !== "oversized" && name ? normalizeRows([{
        name, enabled: true, strength_model: widgetOf(state.node, "strength_model")?.value, strength_clip: widgetOf(state.node, "strength_clip")?.value,
    }]) : [];
    store(state);
}

function newRow(state, name, { strengthModel = 1, strengthClip = strengthModel, words } = {}) {
    const file = filesOf(state).find((candidate) => nameKey(candidate) === nameKey(name)) ?? name;
    const triggers = words ?? known.words.get(nameKey(name)) ?? [];
    return normalizeRows([{ name: file, enabled: true, strength_model: strengthModel, strength_clip: strengthClip, trigger_text: normalizeWords(triggers).join(", ") }])[0];
}

/** The words a LoRA file brings are read once; a row added before that gets them when they arrive. */
function bringWords(state) {
    if (known.at) return;
    readKnown().then(() => {
        const empty = state.rows.filter((row) => !row.trigger_text && known.words.get(nameKey(row.name))?.length);
        if (empty.length) change(state, () => empty.forEach((row) => updateTriggerText(row, known.words.get(nameKey(row.name)))));
    }, () => {});
}

function add(state, name, options) {
    const row = newRow(state, name, options);
    change(state, () => state.rows.push(row));
    bringWords(state);
    return row.id;
}


/* ---- what is shown ---- */
/** A number a person drags sideways, or types after a click. */
function weight(value, label, commit) {
    const input = element("input", "s");
    Object.assign(input, { value: value.toFixed(2), title: `${label}. Drag to change, click to type`, inputMode: "decimal" });
    input.setAttribute("aria-label", label);
    const finish = () => { const next = clampStrength(input.value.trim() === "" ? NaN : input.value.replace(",", "."), value); input.value = next.toFixed(2); if (next !== value) commit(next); };
    input.addEventListener("pointerdown", (event) => {
        if (event.button || document.activeElement === input) return;
        event.preventDefault();
        input.setPointerCapture(event.pointerId);
        let moved = false;
        const move = (now) => {
            const steps = Math.round((now.clientX - event.clientX) / 8);
            if (!moved && !steps) return;
            moved = true;
            input.value = clampStrength(value + steps * (now.shiftKey ? 0.01 : 0.05)).toFixed(2);
        };
        const up = (now) => {
            input.removeEventListener("pointermove", move);
            if (now.type === "pointercancel") input.value = value.toFixed(2);
            else if (moved) finish();
            else { input.focus({ preventScroll: true }); input.select(); }
        };
        input.addEventListener("pointermove", move);
        for (const type of ["pointerup", "pointercancel"]) input.addEventListener(type, up, { once: true });
    });
    input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") input.blur();
        if (event.key === "Escape") { input.value = value.toFixed(2); input.blur(); }
        if (["ArrowUp", "ArrowDown"].includes(event.key)) {
            event.preventDefault();
            input.value = clampStrength(Number(input.value) + (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 0.01 : 0.05)).toFixed(2);
        }
    });
    input.addEventListener("blur", finish);
    return input;
}


/** A press on a word chooses which words go into the prompt; from then on the node sends only the chosen ones. */
function pressWord(state, row, word, on) {
    change(state, () => {
        const mode = widgetOf(state.node, "trigger_mode")?.value;
        if (mode !== "selected") for (const other of state.rows) other.selected_triggers = mode === "none" ? [] : normalizeWords(other.trigger_text);
        const chosen = new Set(row.selected_triggers);
        chosen[on ? "delete" : "add"](word);
        row.selected_triggers = normalizeSelected([...chosen], row.trigger_text);
        set(state, "trigger_mode", "selected");
    });
}


function more(state, row, at) {
    const box = element("div", "more"), words = normalizeWords(row.trigger_text), mode = widgetOf(state.node, "trigger_mode")?.value;
    if (words.length) {
        const list = element("div", "words");
        list.append(...words.map((word) => {
            const on = mode === "all" || (mode === "selected" && row.selected_triggers.includes(word));
            const press = button("", word, `${on ? "Leave out of" : "Put in"} the prompt: ${word}`, () => pressWord(state, row, word, on));
            press.setAttribute("aria-pressed", String(on));
            return press;
        }));
        box.append(list);
    }
    const typed = element("input", "awiw-field");
    Object.assign(typed, { value: row.trigger_text, placeholder: "Trigger words, separated by commas", spellcheck: false });
    typed.setAttribute("aria-label", "Trigger words");
    typed.style.boxShadow = "none";
    typed.addEventListener("change", () => change(state, () => updateTriggerText(row, typed.value)));
    typed.addEventListener("keydown", (event) => { if (event.key === "Enter") typed.blur(); });
    const line = element("div", "awiw-line"), space = element("span");
    space.style.flex = "1";
    const move = (by) => change(state, () => state.rows.splice(at + by, 0, state.rows.splice(at, 1)[0]));
    const other = button("awiw-tool word", "Change file", "Use another LoRA file here", () => pick(state, other, (name) => change(state, () => {
        const next = newRow(state, name, { strengthModel: row.strength_model, strengthClip: row.strength_clip });
        state.rows[at] = { ...next, id: row.id, enabled: row.enabled };
        bringWords(state);
    })));
    line.append(element("span", "", "clip"), weight(row.strength_clip, "Text encoder weight", (value) => change(state, () => { row.strength_clip = value; })), space, other,
        ...(at ? [button("awiw-tool", icon("up"), "Move up", () => move(-1))] : []),
        ...(at < state.rows.length - 1 ? [button("awiw-tool", icon("down"), "Move down", () => move(1))] : []));
    box.append(typed, line);
    return box;
}


function pick(state, anchor, chosen) {
    const used = new Set(state.rows.map((row) => nameKey(row.name)));
    const files = filesOf(state).filter((name) => !used.has(nameKey(name))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
    openMenu(anchor, (menu, close) => {
        const search = element("input"), list = element("div");
        Object.assign(search, { type: "search", placeholder: "Search LoRAs" });
        search.setAttribute("aria-label", "Search LoRAs");
        let waiting = [];
        const show = () => {
            let head = list.lastFamily;
            for (const { name, family } of waiting.splice(0, MENU_BATCH)) {
                if (family !== head) { list.append(element("b", "", family)); head = family; }
                const row = option(basename(name).replace(/\.\w+$/, ""), "", false, () => { close(); chosen(name); });
                row.title = name;
                list.append(row);
            }
            list.lastFamily = head;
        };
        const fill = () => {
            // The LoRAs made for the model that is chosen come first.
            const mine = wayOf(modelFile(state.node, app))?.folders ?? [], asked = search.value.trim().toLowerCase().split(/\s+/);
            const rows = files.map((name) => {
                const family = known.families.get(nameKey(name));
                return { name, family: !family || family.key === "other" ? "Other" : family.label, first: mine.includes(family?.code) };
            }).filter(({ name, family }) => asked.every((word) => `${name} ${family}`.toLowerCase().includes(word)));
            waiting = rows.sort((a, b) => b.first - a.first || (a.family === "Other") - (b.family === "Other") || a.family.localeCompare(b.family));
            list.replaceChildren(...(rows.length ? [] : [element("b", "", files.length ? "No LoRA has that name." : "There is no other LoRA here.")]));
            list.lastFamily = "";
            show();
        };
        search.addEventListener("input", fill);
        menu.addEventListener("scroll", () => { if (waiting.length && menu.scrollTop + menu.clientHeight > menu.scrollHeight - 80) show(); });
        menu.append(search, list);
        fill();
        if (!known.at) readKnown().then(fill, () => {});
    }, { minWidth: 300 });
}


function draw(state) {
    const { node, list, foot } = state, files = new Set(filesOf(state).map(nameKey)), scrolled = list.scrollTop;
    list.replaceChildren(...state.rows.map((row, at) => {
        const box = element("div", `awiw-lora${row.enabled ? "" : " off"}`), line = element("div", "line"), short = basename(row.name).replace(/\.\w+$/, "");
        const lost = files.size > 0 && !files.has(nameKey(row.name));
        const dot = button("dot", "", row.enabled ? `Turn ${short} off` : `Turn ${short} on`, () => change(state, () => { row.enabled = !row.enabled; }));
        dot.setAttribute("aria-pressed", String(row.enabled));
        const name = button(`name${lost ? " lost" : ""}`, short, lost ? `${row.name} is not in ComfyUI's LoRA folders` : row.name, () => { state.open = state.open === row.id ? "" : row.id; draw(state); });
        name.setAttribute("aria-expanded", String(state.open === row.id));
        line.append(dot, name, weight(row.strength_model, `Weight of ${short}`, (value) => change(state, () => { row.strength_model = value; row.strength_clip = value; })),
            button("x", icon("x"), `Remove ${short}`, () => change(state, () => { state.rows.splice(at, 1); })));
        box.append(line, ...(state.open === row.id ? [more(state, row, at)] : []));
        return box;
    }));
    list.scrollTop = scrolled;
    const on = state.rows.some((row) => row.enabled);
    state.all.replaceChildren(on ? "All off" : "All on");
    state.all.classList.toggle("off", state.rows.length < 2);
    state.add.classList.toggle("off", state.rows.length >= MAX_ROWS);
    list.hidden = !state.rows.length;
    foot.style.marginTop = state.rows.length ? "4px" : "0";
    if (!state.measured) state.height = state.rows.length * 28 + 24;
    showWidget(widgetOf(node, "trigger_mode"), state.rows.some((row) => row.enabled && row.trigger_text), "trigger words");
    labelInputs(node, app);
    fitHeight(node);
}


export function install(node) {
    if ((node.comfyClass ?? node.type) !== NODE_ID || STATES.has(node) || typeof node.addDOMWidget !== "function") return STATES.get(node) ?? null;
    installStyleOnce("awiw-lora-studio", CSS);
    const state = { node, rows: [], saved: null, open: "", height: 24, measured: false };
    STATES.set(node, state);
    const { root, widget } = addRow(node, "awiw_loras", { height: () => state.height });
    const inside = element("div");
    state.list = element("div", "awiw-loras");
    state.foot = element("div", "awiw-line");
    state.add = button("awiw-tool word", "Add LoRA", "Add a LoRA", () => pick(state, state.add, (name) => add(state, name)));
    state.add.style.flex = "1";
    state.all = button("awiw-tool word", "All off", "Turn every LoRA on or off", () => change(state, () => { const on = !state.rows.some((row) => row.enabled); for (const row of state.rows) row.enabled = on; }));
    state.foot.append(state.add, state.all);
    inside.append(state.list, state.foot);
    root.append(inside);
    new ResizeObserver(() => {
        const height = inside.offsetHeight;
        if (!height || height === state.height) return;
        state.measured = true;
        state.height = height;
        fitHeight(node);
    }).observe(inside);
    for (const name of ["lora_name", "strength_model", "strength_clip", "lora_stack_json"]) showWidget(widgetOf(node, name), false);
    setAdvanced(widgetOf(node, "lora_stack_json"), false);
    reportChanges(node, node.widgets.filter((item) => item !== widget));
    // How a preset reads and sets the LoRAs of this node.
    node.awiwLoras = {
        read: () => { read(state); return state.rows.filter((row) => row.enabled).map((row) => ({
            name: row.name, strengthModel: row.strength_model, ...(row.strength_clip === row.strength_model ? {} : { strengthClip: row.strength_clip }),
        })); },
        write: (rows) => {
            state.rows = rows.map((row) => newRow(state, row.name, row));
            store(state);
            draw(state);
            bringWords(state);
        },
    };
    watchFlow(node, () => { read(state); if (!root.contains(document.activeElement)) draw(state); else labelInputs(node, app); });
    read(state);
    draw(state);
    return state;
}


const studioOf = (node) => {
    const state = install(node);
    if (!state) return null;
    read(state);
    return { rows: state.rows, add: (name, lora) => add(state, name, { ...lora, words: lora.words }) };
};
let bridge = null;
const connect = () => {
    if (bridge?.scope === window) return;
    bridge?.dispose();
    bridge = installLoRAHandoffBridge({
        scope: window, discover: () => discover(app), apply: (request, options) => apply(app, request, options, { studioOf, readCatalog }),
    });
};


app.registerExtension({
    name: "Anythingwhatiwant.LoRAStudio",
    init: connect,
    setup: connect,
    beforeConfigureGraph: workflowOpening,
    afterConfigureGraph: workflowOpened,
    nodeCreated: install,
    refreshComboInNodes() { known.at = 0; },
});

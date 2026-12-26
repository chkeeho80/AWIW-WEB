import { app } from "/scripts/app.js";
import { element, installStyleOnce, setNativeWidgetValue } from "../_awiw_core/dom.js";
import { labelInputs, originOf } from "../_awiw_core/input_sources.js";
import { addRow, addSwitch, button, fitHeight, icon, setAdvanced, showWidget } from "../_awiw_core/native_look.js";
import { changeGraph, reportChanges, typeOf, watchFlow, widgetOf } from "../_awiw_core/preset_flow.js";
import { handoffId, MAX_PROMPT_HANDOFF_LENGTH, PromptHandoffReceiver } from "../_awiw_core/prompt_handoff.js";
import { firstExecutionValue } from "../_awiw_core/v3_execution.js";
import { NODE_IDS } from "../_awiw_core/wireless_autolink.js";
import { parseRows, triggerEntries, triggerEntryActive } from "../LoRAStudio/lora_rows.js";


const STATES = new Map();
const LINE = 16, MOST_LINES = 8;
const CSS = `
.awiw-row .awiw-prompt{margin:0;height:100%;padding:8px 10px;border-radius:6px;background:var(--field);color:var(--ink);opacity:.75;white-space:pre-wrap;overflow:auto;scrollbar-width:thin;scrollbar-color:#55565e transparent;cursor:text;user-select:text}
.awiw-adds{display:flex;gap:6px;align-items:flex-start;padding:2px 2px 0}
.awiw-adds .words{flex:1;min-width:0;height:32px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2}
.awiw-adds em{font-style:normal;color:var(--ink)}
`;
const text = (node, name) => String(widgetOf(node, name)?.value ?? "");


/** The words the LoRA Studio in front adds to the prompt, as they are lit there now. */
function loraWords(node) {
    const source = originOf(node, "lora_prompt", app);
    if (typeOf(source) !== NODE_IDS.loraStudio) return { source, words: [] };
    const entries = triggerEntries(parseRows(widgetOf(source, "lora_stack_json")?.value).rows), mode = widgetOf(source, "trigger_mode")?.value;
    return { source, words: [...new Set(entries.filter((entry) => triggerEntryActive(entry, mode)).map((entry) => entry.word))] };
}


/** The prompt another node writes instead of this one, as far as it is known before the next run. */
function writtenBy(source, ran) {
    const live = source._multilineTextController?.effectiveText?.();
    if (live?.known) return String(live.text);
    const last = source._promptGeneratorController?.lastExecution;
    return last ? String(last.value ?? last.preview ?? "") : ran;
}


function draw(state) {
    const { node, lead, tail } = state, w = (name) => widgetOf(node, name);
    const writer = originOf(node, "positive_in", app), { source, words } = loraWords(node);
    showWidget(w("positive_prompt"), !writer, "positive");
    showWidget(w("negative_prompt"), node.inputs?.find((input) => input.name === "negative_in")?.link == null, "negative");
    showWidget(w("generator_enabled"), true, "take a prompt from nodes");
    showWidget(w("lora_prompt_enabled"), true, "add LoRA words");
    for (const name of ["generator_enabled", "lora_prompt_enabled"]) setAdvanced(w(name), true);
    for (const side of ["positive", "negative"]) {
        const box = w(`${side}_prompt`)?.element;
        if (box) box.placeholder = side;
    }
    state.zero.draw();

    const written = writer ? writtenBy(writer, state.ran?.positive_body) : null;
    lead.root.replaceChildren(...(writer ? [element("p", "awiw-prompt", written || "Known after the next run.")] : []));
    state.leadHeight = writer ? LINE * MOST_LINES + 16 : 0;
    showWidget(lead.widget, Boolean(writer));

    const added = source && widgetOf(node, "lora_prompt_enabled")?.value !== false ? words.join(", ") : "";
    tail.root.replaceChildren(...(added ? [state.adds] : []));
    if (added) {
        state.adds.querySelector(".words").replaceChildren(`${source.title || "LoRA Studio"} adds `, element("em", "", added));
        state.adds.title = added;
    }
    state.tailHeight = added ? LINE * 2 + 4 : 0;
    showWidget(tail.widget, Boolean(added));
    labelInputs(node, app);
    fitHeight(node, { grows: true });
}


export function install(node) {
    if (typeOf(node) !== NODE_IDS.promptEncoder || STATES.has(node) || typeof node.addDOMWidget !== "function") return STATES.get(node) ?? null;
    const state = { node, id: handoffId(`prompt-encoder-${node.id ?? "node"}`), ran: null, leadHeight: 0, tailHeight: 0 };
    STATES.set(node, state);
    installStyleOnce("awiw-prompt-encoder", CSS);
    const native = [...node.widgets], negative = widgetOf(node, "negative_prompt");
    state.lead = addRow(node, "awiw_prompt_written", { height: () => state.leadHeight, before: negative });
    state.tail = addRow(node, "awiw_prompt_added", { height: () => state.tailHeight, before: negative });
    state.adds = element("div", "awiw-adds");
    state.adds.append(element("span", "words"), button("awiw-tool", icon("copy"), "Copy the whole positive prompt", () => {
        const writer = originOf(node, "positive_in", app), { words } = loraWords(node);
        const own = writer ? writtenBy(writer, state.ran?.positive_body) ?? "" : text(node, "positive_prompt");
        navigator.clipboard?.writeText([own.trim(), words.join(", ")].filter(Boolean).join(", ")).catch(() => {});
    }));
    state.zero = addSwitch(node, widgetOf(node, "negative_mode"), "zero out negative", "zero_out", "normal", (value) => {
        changeGraph(app, node.graph, () => setNativeWidgetValue(widgetOf(node, "negative_mode"), value, { node, canvas: app.canvas }));
    });
    reportChanges(node, native);
    const { onExecuted, onRemoved, onAdded } = node;
    node.onExecuted = function (output, ...args) {
        const result = onExecuted?.call(this, output, ...args);
        state.ran = firstExecutionValue(output?.ui ?? output, "prompt_encoder_effective") ?? null;
        draw(state);
        return result;
    };
    node.onRemoved = function (...args) { STATES.delete(node); return onRemoved?.apply(this, args); };
    node.onAdded = function (...args) { STATES.set(node, state); return onAdded?.apply(this, args); };
    watchFlow(node, () => draw(state));
    draw(state);
    return state;
}


// A Multiline Text in another ComfyUI tab can send its text here.
function target(state) {
    const { node } = state, writer = originOf(node, "positive_in", app);
    const place = [node.title || "Prompt Encoder", document.title, `node ${node.id}`].filter((part) => part && part.toLowerCase() !== "comfyui");
    return { id: state.id, label: place.join(" · "), ready: !writer, reason: writer ? `${writer.title || "Another node"} writes the positive prompt` : "" };
}

function receive({ targetId, positivePrompt } = {}) {
    const state = [...STATES.values()].find((row) => row.id === targetId && row.node.graph);
    if (!state) return { accepted: false, message: "This Prompt Encoder is not open any more." };
    const { ready, reason, label } = target(state), prompt = String(positivePrompt ?? "");
    if (!ready) return { accepted: false, message: reason };
    if (!prompt.trim()) return { accepted: false, message: "The text is empty." };
    if (prompt.length > MAX_PROMPT_HANDOFF_LENGTH) return { accepted: false, message: "The text is too long." };
    changeGraph(app, state.node.graph, () => setNativeWidgetValue(widgetOf(state.node, "positive_prompt"), prompt, { node: state.node, canvas: app.canvas }));
    return { accepted: true, message: `Sent to ${label}.` };
}


const rootOf = (graph) => graph?.rootGraph ?? graph ?? null;
const shown = (state) => state.node.graph && rootOf(state.node.graph) === rootOf(app.canvas?.graph ?? app.graph);
app.registerExtension({
    name: "Anythingwhatiwant.PromptEncoder",
    setup() {
        new PromptHandoffReceiver({
            describeTargets: () => [...STATES.values()].filter(shown).map(target),
            ownsTarget: (id) => [...STATES.values()].some((state) => state.id === id && state.node.graph),
            applyPrompt: receive,
        }).start();
    },
    nodeCreated: install,
});

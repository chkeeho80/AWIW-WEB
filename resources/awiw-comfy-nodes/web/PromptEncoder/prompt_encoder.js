import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { element, installStyleOnce } from "../_awiw_core/dom.js";
import {
    createV3PanelNotice,
    createV3PanelSection,
    mountV3Panel,
    V3_PANEL_UTILITY_ACTION_CLASS,
} from "../_awiw_core/v3_panel.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";
import {
    AWIW_WIRELESS_RULES,
    resolveGraphInputOrigin,
} from "../_awiw_core/wireless_autolink.js";
import {
    currentWirelessSelections,
    setWirelessSelections,
    WIRELESS_SELECTION_CHANGE_EVENT,
    wirelessProviderChoices,
} from "../_awiw_core/wireless_selection.js";
import {
    indexLiveGraph,
    locateLiveNode,
    locatorLeaf,
    subscribeLiveGraphChanges,
} from "../_awiw_core/live_graph.js";
import { uniquelyMatchedExecutionItem } from "../_awiw_core/v3_execution.js";
import {
    MAX_PROMPT_HANDOFF_LENGTH,
    PromptHandoffReceiver,
    handoffId,
} from "../_awiw_core/prompt_handoff.js";


const NODE_ID = "Anythingwhatiwant_PromptEncoder";
const EXTENSION_NAME = "Anythingwhatiwant.PromptEncoder";
const STYLE_ID = "anythingwhatiwant-prompt-encoder-style";
const NODE_STATES = new WeakMap();
const ACTIVE_STATES = new Set();
const SETTING_NAMES = new Set([
    "positive_prompt",
    "negative_prompt",
    "negative_mode",
    "generator_enabled",
    "lora_prompt_enabled",
]);
const GENERATOR_TYPES = new Set([
    "Anythingwhatiwant_PromptGenerator",
]);
const MULTILINE_TYPES = new Set([
    "Anythingwhatiwant_MultilineText",
]);
const LORA_TYPES = new Set([
    "Anythingwhatiwant_LoRAStudio",
]);
const MODEL_TYPES = new Set([
    "Anythingwhatiwant_ModelStudio",
]);
const SOURCE_METADATA = Object.freeze({
    positive_in: Object.freeze({
        label: "Positive prompt source",
    }),
    clip: Object.freeze({
        label: "CLIP source",
    }),
    lora_prompt: Object.freeze({
        label: "LoRA trigger source",
    }),
});
const PROVIDER_OUTPUTS = new WeakMap();
const EXECUTION_CONTEXTS = new Map();
const PENDING_QUEUE_CONTEXTS = [];
const QUEUE_PATCH_FLAG = Symbol.for("anythingwhatiwant.prompt-encoder.queue-context");
const DELETE_ITEM_PATCH_FLAG = Symbol.for("anythingwhatiwant.prompt-encoder.delete-item-context");
const CLEAR_ITEMS_PATCH_FLAG = Symbol.for("anythingwhatiwant.prompt-encoder.clear-items-context");
const CANCEL_JOB_PATCH_FLAG = Symbol.for("anythingwhatiwant.prompt-encoder.cancel-job-context");
const CANCEL_JOBS_PATCH_FLAG = Symbol.for("anythingwhatiwant.prompt-encoder.cancel-jobs-context");
const QUEUE_SNAPSHOT_PAGE_LIMIT = 200;
let latestExecutionContextKey = null;
let anonymousExecutionSequence = 0;
let executionContextGeneration = 0;
let promptlessExecutionStartPending = false;
let promptHandoffReceiver = null;


registerV3PanelThemeExtension(app);


function isCanonicalNode(node) {
    return nodeType(node) === NODE_ID;
}


function nodeType(node) {
    return String(node?.comfyClass ?? node?.type ?? "").trim();
}


function textValue(value) {
    return String(value ?? "");
}


function booleanValue(value, fallback = true) {
    if (typeof value === "boolean") return value;
    if (value === 0 || value === "0" || value === "false") return false;
    if (value === 1 || value === "1" || value === "true") return true;
    return Boolean(fallback);
}


function negativeMode(value) {
    return String(value ?? "").trim().toLowerCase() === "zero_out"
        ? "zero_out"
        : "normal";
}


function characterCount(value) {
    return Array.from(textValue(value)).length;
}


function widgetValue(node, name) {
    return (Array.isArray(node?.widgets) ? node.widgets : [])
        .find((widget) => widget?.name === name)?.value;
}


function inputHasLink(node, name) {
    const input = (Array.isArray(node?.inputs) ? node.inputs : [])
        .find((candidate) => candidate?.name === name);
    return input?.link !== null && input?.link !== undefined;
}


function firstOutputValue(output, name) {
    const source = output?.ui && typeof output.ui === "object" ? output.ui : output;
    const value = source?.[name];
    return Array.isArray(value) ? value[0] : value;
}


function sourceRecords(node, inputName) {
    const rules = AWIW_WIRELESS_RULES[NODE_ID]?.[inputName] ?? [];
    return wirelessProviderChoices(node, rules, app);
}


function sameSelection(selection, record) {
    if (!selection || !record?.node) return false;
    const locator = String(selection.source_locator ?? "");
    if (locator) {
        return locator === String(record.locator)
            && (!selection.source_type || String(selection.source_type) === nodeType(record.node));
    }
    return String(selection.source_id ?? "") === String(record.node.id)
        && (!selection.source_type || String(selection.source_type) === nodeType(record.node));
}


function selectedRecord(node, inputName, records) {
    const selection = currentWirelessSelections(node, app)?.[inputName];
    return records.find((record) => sameSelection(selection, record)) ?? null;
}


function normalizedSourceTitle(node, fallback) {
    const title = String(node?.title ?? "").trim();
    return title || fallback;
}


function sourceRecordLabel(record, fallback = "Source") {
    if (!record?.node) return fallback;
    return `${normalizedSourceTitle(record.node, fallback)} · #${String(record.locator ?? record.node.id ?? "?")}`;
}


function linkedRecord(node, inputName) {
    const origin = resolveGraphInputOrigin(node, inputName);
    if (!origin?.node) return null;
    return {
        locator: String(locateLiveNode(origin.node, app)?.locator ?? origin.node.id ?? "?"),
        node: origin.node,
        output: origin.output,
        outputName: String(origin.outputSlot?.name ?? ""),
    };
}


function roleFor(inputName, record) {
    const type = nodeType(record?.node);
    if (inputName === "positive_in") {
        if (GENERATOR_TYPES.has(type)) return "generator";
        if (MULTILINE_TYPES.has(type)) return "multiline";
    }
    if (inputName === "clip") {
        if (LORA_TYPES.has(type)) return "lora";
        if (MODEL_TYPES.has(type)) return "model";
    }
    if (inputName === "lora_prompt" && LORA_TYPES.has(type)) return "lora";
    return "source";
}


function roleOrder(inputName) {
    if (inputName === "positive_in") return ["generator", "multiline"];
    if (inputName === "clip") return ["lora", "model"];
    if (inputName === "lora_prompt") return ["lora"];
    return ["source"];
}


function automaticSource(inputName, records) {
    if (!records.length) return { kind: "missing", candidates: [], record: null, role: "" };
    const tiers = [...new Set(records.map((record) => Number(record?.tier ?? 0)))]
        .sort((left, right) => left - right);
    for (const tier of tiers) {
        const tierRecords = records.filter((record) => Number(record?.tier ?? 0) === tier);
        for (const role of roleOrder(inputName)) {
            const candidates = tierRecords.filter((record) => roleFor(inputName, record) === role);
            if (candidates.length === 1) {
                return { kind: "auto", candidates, record: candidates[0], role };
            }
            if (candidates.length > 1) {
                return { kind: "ambiguous", candidates, record: null, role };
            }
        }
    }
    return { kind: "missing", candidates: [], record: null, role: "" };
}


function roleLabel(role) {
    return ({
        generator: "PROMPT GENERATOR",
        multiline: "MULTILINE TEXT",
        lora: "LORA STUDIO",
        model: "MODEL STUDIO",
        source: "SOURCE",
    })[role] ?? "SOURCE";
}


function roleName(role) {
    return ({
        generator: "Prompt Generator",
        multiline: "Multiline Text",
        lora: "LoRA Studio",
        model: "Model Studio",
        source: "Source",
    })[role] ?? "Source";
}


function sourceModeLabel(source, inputName = "") {
    if (source?.kind === "missing") {
        if (inputName === "clip") return "MISSING";
        if (inputName === "lora_prompt") return "OPTIONAL";
        return "LOCAL";
    }
    return ({
        linked: "WIRED",
        selected: "SELECTED",
        auto: "AUTO",
        ambiguous: "CHOOSE",
        local: "LOCAL",
        excluded: "OFF",
    })[source?.kind] ?? "LOCAL";
}


function sourceIdentity(inputName, source) {
    if (source?.kind === "excluded") return "LoRA words and tags excluded";
    if (source?.record) {
        return sourceRecordLabel(source.record, roleName(source.role));
    }
    if (source?.kind === "ambiguous") {
        return `${source.candidates.length} ${roleName(source.role)} sources`;
    }
    if (inputName === "positive_in") return "Local positive prompt";
    if (inputName === "clip") return "No CLIP source";
    return "No LoRA prompt · optional";
}


function automaticOptionLabel(inputName, source) {
    const suffix = source?.kind === "ambiguous" ? " · choose one" : "";
    return `Auto · ${sourceIdentity(inputName, source)}${suffix}`;
}


function inputSourceState(node, inputName, values = null) {
    const records = sourceRecords(node, inputName);
    if (inputName === "lora_prompt"
        && !booleanValue(values?.lora_prompt_enabled ?? widgetValue(node, "lora_prompt_enabled"))) {
        return { kind: "excluded", candidates: [], record: null, records, role: "",
            text: "LoRA words and tags excluded" };
    }
    if (inputHasLink(node, inputName)) {
        const record = linkedRecord(node, inputName);
        const role = roleFor(inputName, record);
        return {
            kind: "linked",
            candidates: record ? [record] : [],
            record,
            records,
            role,
            text: record
                ? sourceRecordLabel(record, roleName(role))
                : "Linked input",
        };
    }
    if (
        inputName === "positive_in"
        && !booleanValue(values?.generator_enabled ?? widgetValue(node, "generator_enabled"))
    ) {
        return {
            kind: "local",
            candidates: [],
            record: null,
            records,
            role: "local",
            text: "Local positive prompt",
        };
    }
    const selected = selectedRecord(node, inputName, records);
    if (selected) {
        const role = roleFor(inputName, selected);
        return {
            kind: "selected",
            candidates: [selected],
            record: selected,
            records,
            role,
            text: sourceRecordLabel(selected, roleName(role)),
        };
    }
    const automatic = automaticSource(inputName, records);
    if (automatic.kind === "auto") {
        return {
            ...automatic,
            records,
            text: sourceRecordLabel(automatic.record, roleName(automatic.role)),
        };
    }
    if (automatic.kind === "ambiguous") {
        return {
            ...automatic,
            records,
            text: `${automatic.candidates.length} ${roleName(automatic.role)} sources`,
        };
    }
    return {
        ...automatic,
        records,
        text: sourceIdentity(inputName, automatic),
    };
}


function sourceStates(node, values = null) {
    return {
        positive_in: inputSourceState(node, "positive_in", values),
        clip: inputSourceState(node, "clip", values),
        lora_prompt: inputSourceState(node, "lora_prompt", values),
    };
}


function sourceBlocksQueue(source) {
    return source?.kind === "missing" || source?.kind === "ambiguous";
}


function promptSourceBlocksQueue(source) {
    return source?.kind === "ambiguous";
}


function sourceSummary(inputName, source) {
    const label = inputName === "positive_in"
        ? "Positive"
        : inputName === "clip" ? "CLIP" : "LoRA prompt";
    return `${label}: ${sourceIdentity(inputName, source)} · ${sourceModeLabel(source, inputName)}`;
}


function linkedTextPreview(node, inputName) {
    const origin = resolveGraphInputOrigin(node, inputName);
    if (!origin?.node) return null;
    const source = origin.node;
    const type = nodeType(source);
    if (!MULTILINE_TYPES.has(type)) return null;
    return multilineProviderPreview({
        node: source,
        locator: locateLiveNode(source, app)?.locator ?? source.id,
    });
}


function multilineProviderPreview(record) {
    const source = record?.node;
    if (!source) return null;
    const controller = source?._multilineTextController;
    if (controller && typeof controller.effectiveText === "function") {
        const effective = controller.effectiveText();
        if (effective?.known) {
            return {
                text: textValue(effective.text),
                source: `${sourceRecordLabel(record, "Multiline Text")} · live text`,
            };
        }
    }
    if (controller || inputHasLink(source, "text_in")) return null;
    const widget = source?.widgets?.find((candidate) => (
        candidate?.name === "text" && typeof candidate.value === "string"
    ));
    return widget
        ? {
            text: textValue(widget.value),
            source: `${sourceRecordLabel(record, "Multiline Text")} · live text`,
        }
        : null;
}


function promptGeneratorOutput(output) {
    for (const name of ["prompt_generator_value", "prompt", "generated_text"]) {
        const value = firstOutputValue(output, name);
        if (value !== undefined && value !== null) return textValue(value);
    }
    return null;
}


function generatorProviderPreview(record) {
    const source = record?.node;
    if (!source) return null;
    // The Encoder's prompt-scoped cache is authoritative for cross-tab runs.
    // Prompt Generator owns its own UI state, but an older/unscoped direct
    // callback can otherwise make that UI state point at the currently visible
    // tab while this Encoder belongs to the graph captured at queue time.
    const cached = PROVIDER_OUTPUTS.get(source);
    if (cached !== undefined) {
        return {
            text: textValue(cached),
            source: `${sourceRecordLabel(record, "Prompt Generator")} · last output`,
        };
    }
    const execution = source?._promptGeneratorController?.lastExecution;
    if (execution && (execution.value !== undefined || execution.preview !== undefined)) {
        return {
            text: textValue(execution.value ?? execution.preview),
            source: `${sourceRecordLabel(record, "Prompt Generator")} · last output`,
        };
    }
    return null;
}


function settingsSignature(values) {
    return [
        textValue(values.positive_prompt),
        textValue(values.negative_prompt),
        negativeMode(values.negative_mode),
        String(booleanValue(values.generator_enabled)),
        String(booleanValue(values.lora_prompt_enabled)),
    ].join("\u0000");
}


function sourceStateSignature(source) {
    const record = source?.record;
    const selected = record
        ? `${String(record.locator ?? record.node?.id ?? "")}:${nodeType(record.node)}`
        : "";
    const candidates = (Array.isArray(source?.candidates) ? source.candidates : [])
        .map((candidate) => `${String(candidate?.locator ?? candidate?.node?.id ?? "")}:${nodeType(candidate?.node)}`)
        .sort()
        .join(",");
    return [source?.kind ?? "missing", source?.role ?? "", selected, candidates].join(":");
}


function executionSignatureFromSources(node, values, sources) {
    const negative = linkedRecord(node, "negative_in");
    return [
        settingsSignature(values),
        sourceStateSignature(sources.positive_in),
        sourceStateSignature(sources.clip),
        sourceStateSignature(sources.lora_prompt),
        inputHasLink(node, "negative_in")
            ? `linked:${String(negative?.locator ?? "")}:${nodeType(negative?.node)}`
            : "local",
    ].join("\u0001");
}


function executionSignature(node, values) {
    return executionSignatureFromSources(node, values, sourceStates(node, values));
}


function parseExecution(output, signature = "") {
    const payload = firstOutputValue(output, "prompt_encoder_effective");
    if (!payload || typeof payload !== "object") return null;
    if (!Object.hasOwn(payload, "positive_text") || !Object.hasOwn(payload, "negative_text")) {
        return null;
    }
    return {
        signature,
        positiveText: textValue(payload.positive_text),
        positiveBody: textValue(payload.positive_body ?? payload.positive_text),
        loraPrompt: textValue(payload.lora_prompt),
        negativeText: textValue(payload.negative_text),
        generatorEnabled: booleanValue(payload.generator_enabled),
    };
}


function syncSnapshot(state, node, values) {
    if (state.syncSnapshot?.values === values) return state.syncSnapshot;
    const sources = sourceStates(node, values);
    state.syncSnapshot = {
        values,
        sources,
        signature: executionSignatureFromSources(node, values, sources),
    };
    return state.syncSnapshot;
}


function executionFor(state, node, values) {
    return state.lastExecution?.signature === syncSnapshot(state, node, values).signature
        ? state.lastExecution
        : null;
}


function copyText(value) {
    const clipboard = globalThis.navigator?.clipboard;
    if (typeof clipboard?.writeText !== "function") return false;
    try {
        Promise.resolve(clipboard.writeText(textValue(value))).catch(() => {});
        return true;
    } catch {
        return false;
    }
}


function createEditor(label, placeholder, { zero = false } = {}) {
    const wrapper = element("section", "awiw-pe-v3-editor");
    const head = element("div", "awiw-pe-v3-editor__head");
    const identity = element("div", "awiw-pe-v3-editor__identity");
    const labelElement = element("span", "awiw-pe-v3-editor__label", label);
    const state = element("span", "awiw-pe-v3-editor__state", "LOCAL");
    const zeroBadge = zero ? element("span", "awiw-pe-v3-editor__zero", "ZERO") : null;
    if (zeroBadge) zeroBadge.hidden = true;
    identity.append(labelElement, state);
    if (zeroBadge) identity.append(zeroBadge);
    const actions = element("div", "awiw-pe-v3-editor__actions");
    const copy = element(
        "button",
        `awiw-pe-v3-editor__button ${V3_PANEL_UTILITY_ACTION_CLASS}`,
        "COPY",
    );
    const clear = element(
        "button",
        `awiw-pe-v3-editor__button ${V3_PANEL_UTILITY_ACTION_CLASS}`,
        "CLEAR",
    );
    copy.type = "button";
    clear.type = "button";
    copy.title = `Copy the effective ${label.toLowerCase()} text`;
    clear.title = `Clear the local ${label.toLowerCase()} text`;
    actions.append(copy, clear);
    head.append(identity, actions);
    const textarea = element("textarea", "awiw-pe-v3-editor__textarea");
    textarea.placeholder = placeholder;
    textarea.spellcheck = false;
    textarea.setAttribute?.("aria-label", label);
    const meta = element("div", "awiw-pe-v3-editor__meta");
    const chars = element("span", "", "0 chars");
    const source = element("span", "awiw-pe-v3-editor__source", "local fallback");
    meta.append(chars, source);
    wrapper.append(head, textarea, meta);
    for (const eventName of ["wheel", "pointerdown", "mousedown", "dblclick", "contextmenu", "keydown"]) {
        textarea.addEventListener(eventName, (event) => event.stopPropagation());
    }
    return {
        wrapper,
        textarea,
        copy,
        clear,
        state,
        source,
        chars,
        zero: zeroBadge,
        editable: true,
        effective: { known: true, text: "", source: "local fallback" },
    };
}


function installStyles() {
    installStyleOnce(STYLE_ID, `
        .awiw-pe-v3-editors {
            display:grid; grid-template-columns:minmax(0,1fr);
            grid-template-rows:repeat(2,minmax(94px,1fr));
            gap:var(--awiw-v3-content-gap); min-width:0; min-height:0;
        }
        .awiw-pe-v3-editor {
            display:flex; flex-direction:column; min-width:0; min-height:94px;
            container-type:inline-size;
            padding:var(--awiw-v3-content-padding);
            border:1px solid var(--awiw-v3-border-subtle); border-radius:10px;
            color:var(--awiw-v3-text); background:var(--awiw-v3-surface-raised);
            box-shadow:var(--awiw-v3-card-shadow);
        }
        .awiw-pe-v3-editor[data-external="true"] {
            border-color:var(--awiw-v3-info-border); background:var(--awiw-v3-readonly-surface);
        }
        .awiw-pe-v3-editor__head,.awiw-pe-v3-editor__identity,.awiw-pe-v3-editor__actions,.awiw-pe-v3-editor__meta {
            display:flex; align-items:center; min-width:0;
        }
        .awiw-pe-v3-editor__head {
            justify-content:space-between; gap:var(--awiw-v3-field-gap);
            margin-bottom:var(--awiw-v3-field-gap);
        }
        .awiw-pe-v3-editor__identity { flex:1 1 auto; flex-wrap:wrap; gap:4px; }
        .awiw-pe-v3-editor__label {
            color:var(--awiw-v3-accent); font-size:var(--awiw-v3-font-label);
            font-weight:850; letter-spacing:.08em;
        }
        .awiw-pe-v3-editor__state,.awiw-pe-v3-editor__zero {
            border:1px solid var(--awiw-v3-border-subtle); border-radius:999px; padding:2px 6px;
            color:var(--awiw-v3-muted); background:var(--awiw-v3-surface-recessed);
            font-size:var(--awiw-v3-font-meta); font-weight:800; letter-spacing:.04em;
        }
        .awiw-pe-v3-editor__state[data-state="linked"],
        .awiw-pe-v3-editor__state[data-state="selected"],
        .awiw-pe-v3-editor__state[data-state="auto"] {
            color:var(--awiw-v3-info); border-color:var(--awiw-v3-info-border); background:var(--awiw-v3-info-surface);
        }
        .awiw-pe-v3-editor__state[data-state="ambiguous"] {
            color:var(--awiw-v3-warning); border-color:var(--awiw-v3-warning-border); background:var(--awiw-v3-warning-surface);
        }
        .awiw-pe-v3-editor__zero {
            color:var(--awiw-v3-warning); border-color:var(--awiw-v3-warning-border); background:var(--awiw-v3-warning-surface);
        }
        .awiw-pe-v3-editor__actions { flex:0 0 auto; gap:4px; }
        .awiw-pe-v3-editor__button {
            appearance:none; border:1px solid var(--awiw-v3-border-control); border-radius:7px;
            min-height:var(--awiw-v3-control-height-utility); padding:0 8px;
            color:var(--awiw-v3-muted); background:var(--awiw-v3-control);
            font-family:inherit; font-size:var(--awiw-v3-font-action); font-weight:750; cursor:pointer;
        }
        .awiw-pe-v3-editor__button:hover:not(:disabled) { color:var(--awiw-v3-text); background:var(--awiw-v3-control-hover); }
        .awiw-pe-v3-editor__button:disabled { color:var(--awiw-v3-disabled-text); border-color:var(--awiw-v3-disabled-border); background:var(--awiw-v3-disabled-surface); cursor:not-allowed; }
        .awiw-pe-v3-editor__textarea {
            display:block; flex:1 1 auto; width:100%; min-height:64px; resize:none;
            border:1px solid var(--awiw-v3-border-control); border-radius:8px; outline:none;
            color:var(--awiw-v3-text); background:var(--awiw-v3-control);
            font-family:ui-monospace,SFMono-Regular,Consolas,monospace;
            font-size:var(--awiw-v3-font-control); line-height:1.45; user-select:text;
        }
        .awiw-pe-v3-editor__textarea:focus { border-color:var(--awiw-v3-accent); }
        .awiw-pe-v3-editor__textarea:read-only { color:var(--awiw-v3-readonly-text); background:var(--awiw-v3-readonly-surface); cursor:text; }
        .awiw-pe-v3-editor__meta {
            justify-content:space-between; gap:var(--awiw-v3-field-gap); margin-top:6px;
            color:var(--awiw-v3-faint); font-size:var(--awiw-v3-font-meta);
        }
        .awiw-pe-v3-editor__source { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; text-align:right; }
        .awiw-pe-v3-panel .awiw-v3-panel__overview-head > .awiw-v3-panel__eyebrow {
            flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
        }
        .awiw-pe-v3-panel .awiw-v3-panel__overview-head > .awiw-v3-panel__badge {
            flex:0 0 auto; max-width:none; overflow:visible; text-overflow:clip; white-space:nowrap;
        }
        @container (max-width:330px) {
            .awiw-pe-v3-editor__head { align-items:flex-start; flex-wrap:wrap; }
            .awiw-pe-v3-editor__identity { flex:1 1 100%; }
            .awiw-pe-v3-editor__actions { margin-left:auto; }
        }
    `);
}


function stateFor(node) {
    let state = NODE_STATES.get(node);
    if (state) return state;
    state = {
        connectionInstalled: false,
        editors: null,
        executionInstalled: false,
        handoffTargetId: handoffId(`prompt-encoder-v3-${node?.id ?? "node"}`),
        lastExecution: null,
        node,
        panel: null,
        panelDisposeOwner: null,
        sourceUI: null,
        syncSnapshot: null,
        widgetInstalled: false,
    };
    NODE_STATES.set(node, state);
    return state;
}


function executionEventReferences(event) {
    const detail = event?.detail;
    const references = [detail?.display_node, detail?.node];
    if (["string", "number"].includes(typeof detail)) references.push(detail);
    return references.filter((value) => value !== null && value !== undefined);
}


function activeGeneratorRecords() {
    const records = [];
    const seen = new Set();
    for (const state of ACTIVE_STATES) {
        if (!stateIsVisible(state)) continue;
        const node = stateNode(state);
        const values = state.panel?.values?.() ?? {};
        const source = inputSourceState(node, "positive_in", values);
        if (!source.record || source.role !== "generator") continue;
        if (seen.has(source.record.node)) continue;
        seen.add(source.record.node);
        records.push(source.record);
    }
    return records;
}


function executionPromptId(event) {
    const detail = event?.detail;
    if (!detail || typeof detail !== "object") return null;
    const value = detail.prompt_id ?? detail.promptId ?? detail.prompt?.id;
    return value === null || value === undefined ? null : String(value);
}


function executionContextKey(promptId) {
    return promptId === null ? null : `prompt:${promptId}`;
}


function stateValues(state) {
    const node = stateNode(state);
    return state?.panel?.values?.() ?? Object.fromEntries(
        [...SETTING_NAMES].map((name) => [name, widgetValue(node, name)]),
    );
}


function rebuildLeafIndex(items) {
    const byLeaf = new Map();
    for (const [locator, item] of items) {
        const leaf = locatorLeaf(locator);
        const matches = byLeaf.get(leaf) ?? [];
        if (!matches.includes(item)) matches.push(item);
        byLeaf.set(leaf, matches);
    }
    return byLeaf;
}


function buildExecutionContext(graph = app.graph ?? null, includedLocators = null) {
    const rootGraph = graph?.rootGraph ?? graph;
    const states = new Map();
    for (const record of indexLiveGraph(rootGraph)) {
        const state = NODE_STATES.get(record.node);
        if (
            !state
            || !state.panel
            || state.panel.disposed
            || !ACTIVE_STATES.has(state)
        ) continue;
        const locator = String(record.locator ?? record.node?.id ?? "");
        if (locator) states.set(locator, state);
    }
    if (!states.size) {
        for (const state of ACTIVE_STATES) {
            if (!state.panel || state.panel.disposed) continue;
            const node = stateNode(state);
            if (graph && node?.graph !== graph) continue;
            const locator = String(node?.id ?? "");
            if (locator) states.set(locator, state);
        }
    }
    if (includedLocators instanceof Set) {
        for (const locator of [...states.keys()]) {
            if (!includedLocators.has(locator)) states.delete(locator);
        }
    }

    const signatures = new Map();
    const providers = new Map();
    const providerConsumers = new Map();
    for (const state of new Set(states.values())) {
        const node = stateNode(state);
        const values = stateValues(state);
        const sources = sourceStates(node, values);
        signatures.set(state, executionSignatureFromSources(node, values, sources));
        const source = sources.positive_in;
        if (!source?.record?.node || source.role !== "generator") continue;
        const providerNode = source.record.node;
        const locator = String(
            source.record.locator
            ?? locateLiveNode(providerNode, app)?.locator
            ?? providerNode.id
            ?? "",
        );
        if (!locator) continue;
        const provider = providers.get(locator) ?? {
            locator,
            node: providerNode,
        };
        providers.set(locator, provider);
        const consumers = providerConsumers.get(providerNode) ?? new Set();
        consumers.add(state);
        providerConsumers.set(providerNode, consumers);
    }

    return {
        graph,
        rootGraph,
        states,
        statesByLeaf: rebuildLeafIndex(states),
        signatures,
        providers,
        providersByLeaf: rebuildLeafIndex(providers),
        providerConsumers,
        promptId: null,
        key: null,
        started: false,
    };
}


function includedPromptEncoderLocators(queueArgs) {
    const prompt = queueArgs.find((candidate) => (
        candidate && typeof candidate === "object" && Object.hasOwn(candidate, "output")
    ));
    if (!prompt || !prompt.output || typeof prompt.output !== "object") return null;
    const locators = new Set();
    for (const [locator, apiNode] of Object.entries(prompt.output)) {
        if (String(apiNode?.class_type ?? apiNode?.type ?? "") === NODE_ID) {
            locators.add(String(locator));
        }
    }
    return locators;
}


function bindExecutionContext(context, promptId) {
    const key = executionContextKey(promptId) ?? `anonymous:${++anonymousExecutionSequence}`;
    if (context.key && context.key !== key) EXECUTION_CONTEXTS.delete(context.key);
    context.key = key;
    context.promptId = promptId;
    EXECUTION_CONTEXTS.set(key, context);
    latestExecutionContextKey = key;
    return context;
}


function clearExecutionContexts() {
    executionContextGeneration += 1;
    EXECUTION_CONTEXTS.clear();
    PENDING_QUEUE_CONTEXTS.length = 0;
    latestExecutionContextKey = null;
    promptlessExecutionStartPending = false;
}


function removePendingContext(context) {
    const index = PENDING_QUEUE_CONTEXTS.indexOf(context);
    if (index >= 0) PENDING_QUEUE_CONTEXTS.splice(index, 1);
}


function removeExecutionContext(context) {
    if (!context?.key || !EXECUTION_CONTEXTS.has(context.key)) return false;
    const key = context.key;
    EXECUTION_CONTEXTS.delete(key);
    if (latestExecutionContextKey === key) {
        latestExecutionContextKey = [...EXECUTION_CONTEXTS.keys()].at(-1) ?? null;
    }
    return true;
}


function queueJobPromptId(job) {
    const candidate = Array.isArray(job)
        ? job[1]
        : (job?.id ?? job?.prompt_id ?? job?.promptId);
    return candidate === null || candidate === undefined ? null : String(candidate);
}


function queuedPromptIds(snapshot) {
    if (!snapshot || typeof snapshot !== "object") return null;
    const running = snapshot.Running ?? snapshot.running ?? snapshot.queue_running;
    const pending = snapshot.Pending ?? snapshot.pending ?? snapshot.queue_pending;
    if (!Array.isArray(running) || !Array.isArray(pending)) return null;
    const jobs = [...running, ...pending];
    const ids = new Set();
    for (const job of jobs) {
        const promptId = queueJobPromptId(job);
        if (promptId !== null) ids.add(promptId);
    }
    return {
        ids,
        // The installed queue endpoint is capped at 200 entries and exposes
        // no pagination metadata.  At that boundary absence is inconclusive.
        complete: jobs.length < QUEUE_SNAPSHOT_PAGE_LIMIT,
    };
}


async function reconcileQueuedExecutionContexts(receiver) {
    const queueApi = receiver && typeof receiver.getQueue === "function" ? receiver : api;
    if (typeof queueApi?.getQueue !== "function") return false;
    let snapshot;
    try {
        snapshot = await queueApi.getQueue({ throwOnError: true });
    } catch {
        return false;
    }
    const queued = queuedPromptIds(snapshot);
    if (!queued?.complete) return false;
    for (const context of [...EXECUTION_CONTEXTS.values()]) {
        if (context.started || context.promptId === null || queued.ids.has(String(context.promptId))) {
            continue;
        }
        removeExecutionContext(context);
    }
    return true;
}


function installQueueMutationCapture(methodName, patchFlag, shouldReconcile = () => true) {
    if (api?.[patchFlag] || typeof api?.[methodName] !== "function") return false;
    const previous = api[methodName];
    api[methodName] = async function (...args) {
        const result = await previous.apply(this, args);
        if (shouldReconcile(args)) await reconcileQueuedExecutionContexts(this);
        return result;
    };
    Object.defineProperty(api, patchFlag, { value: true });
    return true;
}


function installQueueCancellationCapture() {
    const queueCollection = (args) => String(args[0] ?? "").toLowerCase() === "queue";
    installQueueMutationCapture("deleteItem", DELETE_ITEM_PATCH_FLAG, queueCollection);
    installQueueMutationCapture("clearItems", CLEAR_ITEMS_PATCH_FLAG, queueCollection);
    installQueueMutationCapture("cancelJob", CANCEL_JOB_PATCH_FLAG);
    installQueueMutationCapture("cancelJobs", CANCEL_JOBS_PATCH_FLAG);
}


function installQueueContextCapture() {
    if (api?.[QUEUE_PATCH_FLAG] || typeof api?.queuePrompt !== "function") return false;
    const previous = api.queuePrompt;
    api.queuePrompt = async function (...args) {
        const includedLocators = includedPromptEncoderLocators(args);
        if (includedLocators instanceof Set && !includedLocators.size) {
            return previous.apply(this, args);
        }
        const context = buildExecutionContext(app.graph ?? null, includedLocators);
        // A queue call that contains no Prompt Encoder must not create a
        // prompt-scoped marker capable of suppressing unrelated direct events.
        if (!context.states.size) return previous.apply(this, args);
        const contextGeneration = executionContextGeneration;
        PENDING_QUEUE_CONTEXTS.push(context);
        try {
            const result = await previous.apply(this, args);
            const value = result?.prompt_id ?? result?.promptId ?? null;
            const promptId = value === null || value === undefined ? null : String(value);
            if (
                contextGeneration === executionContextGeneration
                && promptId !== null
                && context.promptId !== promptId
            ) {
                bindExecutionContext(context, promptId);
            }
            return result;
        } finally {
            removePendingContext(context);
        }
    };
    Object.defineProperty(api, QUEUE_PATCH_FLAG, { value: true });
    return true;
}


function captureExecutionContext(event) {
    const promptId = executionPromptId(event);
    const existing = promptId !== null
        ? EXECUTION_CONTEXTS.get(executionContextKey(promptId))
        : null;
    const pending = existing ? null : (PENDING_QUEUE_CONTEXTS.shift() ?? null);
    const unstarted = promptId === null
        ? [...EXECUTION_CONTEXTS.values()].filter((context) => !context.started)
        : [];
    const context = existing
        ?? pending
        ?? (unstarted.length === 1 ? unstarted[0] : null)
        ?? (promptId !== null || unstarted.length === 0
            ? buildExecutionContext(app.graph ?? null)
            : null);
    if (!context) {
        // A promptless start with several bound queue contexts is ambiguous.
        // The first later prompt-scoped event promotes only its exact context.
        promptlessExecutionStartPending = true;
        return;
    }
    if (!context.states.size) return;
    if (!context.key) bindExecutionContext(context, promptId);
    context.started = true;
    promptlessExecutionStartPending = false;
    latestExecutionContextKey = context.key;
}


function startedExecutionContexts() {
    return [...EXECUTION_CONTEXTS.values()].filter((context) => context.started === true);
}


function executionContextForEvent(event) {
    const promptId = executionPromptId(event);
    if (promptId !== null) {
        const exact = EXECUTION_CONTEXTS.get(executionContextKey(promptId)) ?? null;
        if (exact) {
            if (promptlessExecutionStartPending && !exact.started) {
                exact.started = true;
                promptlessExecutionStartPending = false;
                latestExecutionContextKey = exact.key;
            }
            return exact;
        }
        const anonymous = startedExecutionContexts().filter((context) => context.promptId === null);
        if (anonymous.length !== 1) return null;
        promptlessExecutionStartPending = false;
        return bindExecutionContext(anonymous[0], promptId);
    }
    const started = startedExecutionContexts();
    return started.length === 1 ? started[0] : null;
}


function executionIsScoped(event, context = executionContextForEvent(event)) {
    return Boolean(context)
        || executionPromptId(event) !== null
        || startedExecutionContexts().length > 0
        || PENDING_QUEUE_CONTEXTS.length > 0
        || promptlessExecutionStartPending;
}


function contextItemForExecutionEvent(event, items, itemsByLeaf, nodeFor) {
    const references = executionEventReferences(event);
    // Inspect every reference for object identity first.  Object identity is
    // authoritative even for a root node whose locator has no scope prefix.
    for (const reference of references) {
        if (reference && typeof reference === "object") {
            const exact = [...(items?.values?.() ?? [])]
                .find((item) => nodeFor(item) === reference);
            if (exact) return exact;
        }
    }
    // A scoped locator is unambiguous.  Resolve every scoped reference before
    // considering any bare value: `display_node: 10` may be only a leaf hint,
    // while a later `node: "30:10"` identifies the real target exactly.
    for (const reference of references) {
        const locator = String(reference && typeof reference === "object" ? reference.id : reference);
        if (!locator.includes(":")) continue;
        const direct = items?.get?.(locator);
        if (direct) return direct;
    }
    // Bare root locators and nested leaf ids are indistinguishable on the
    // wire, so both intentionally share the same unique-leaf fallback.
    for (const reference of references) {
        const locator = String(reference && typeof reference === "object" ? reference.id : reference);
        const leafMatches = itemsByLeaf?.get?.(locatorLeaf(locator)) ?? [];
        if (leafMatches.length === 1) return leafMatches[0];
    }
    return null;
}


function stateForExecutionEvent(event) {
    const context = executionContextForEvent(event);
    const contextual = contextItemForExecutionEvent(
        event,
        context?.states,
        context?.statesByLeaf,
        (state) => stateNode(state),
    );
    if (contextual) return contextual;
    if (executionIsScoped(event, context)) return null;
    return uniquelyMatchedExecutionItem(
        event,
        [...ACTIVE_STATES].filter((state) => state.panel && !state.panel.disposed),
        app,
        stateNode,
    );
}


function providerForExecutionEvent(event) {
    const context = executionContextForEvent(event);
    const contextual = contextItemForExecutionEvent(
        event,
        context?.providers,
        context?.providersByLeaf,
        (record) => record.node,
    );
    if (contextual) return { context, record: contextual };
    if (executionIsScoped(event, context)) return { context, record: null };
    return {
        context: null,
        record: uniquelyMatchedExecutionItem(
            event,
            activeGeneratorRecords(),
            app,
            (record) => record.node,
        ),
    };
}


function acceptEncoderExecution(state, output, signature = null) {
    if (!state?.panel || state.panel.disposed || !ACTIVE_STATES.has(state)) return false;
    const node = stateNode(state);
    const resolvedSignature = signature ?? executionSignature(node, stateValues(state));
    const execution = parseExecution(output, resolvedSignature);
    if (!execution) return false;
    state.lastExecution = execution;
    state.panel.sync();
    return true;
}


function acceptProviderExecution(event, output) {
    const generated = promptGeneratorOutput(output);
    if (generated === null) return false;
    const { context, record } = providerForExecutionEvent(event);
    if (!record?.node) return false;
    PROVIDER_OUTPUTS.set(record.node, generated);
    const consumers = context?.providerConsumers?.get(record.node)
        ?? new Set([...ACTIVE_STATES].filter((state) => {
            if (!state.panel || state.panel.disposed) return false;
            const node = stateNode(state);
            const source = inputSourceState(node, "positive_in", stateValues(state));
            return source.record?.node === record.node;
        }));
    for (const state of consumers) {
        if (!state.panel || state.panel.disposed || !ACTIVE_STATES.has(state)) continue;
        state.lastExecution = null;
        state.syncSnapshot = null;
        state.panel.sync();
    }
    return true;
}


function acceptExecutedEvent(event) {
    const output = event?.detail?.output ?? {};
    acceptProviderExecution(event, output);
    const state = stateForExecutionEvent(event);
    if (!state) return;
    const context = executionContextForEvent(event);
    acceptEncoderExecution(state, output, context?.signatures?.get(state) ?? null);
}


function directExecutionStateAllowed(state) {
    if (startedExecutionContexts().length || PENDING_QUEUE_CONTEXTS.length || promptlessExecutionStartPending) {
        return false;
    }
    const node = stateNode(state);
    if (!node) return false;
    const leaf = locatorLeaf(String(node.id ?? ""));
    const matches = [...ACTIVE_STATES].filter((candidate) => (
        candidate.panel
        && !candidate.panel.disposed
        && locatorLeaf(String(stateNode(candidate)?.id ?? "")) === leaf
    ));
    return matches.length === 1 && matches[0] === state;
}


function finishExecutionContext(event) {
    const context = executionContextForEvent(event);
    if (!context?.key) {
        if (executionPromptId(event) === null) promptlessExecutionStartPending = false;
        return;
    }
    removeExecutionContext(context);
    promptlessExecutionStartPending = false;
}


installQueueContextCapture();
installQueueCancellationCapture();


api.addEventListener("execution_start", captureExecutionContext);
api.addEventListener("executed", acceptExecutedEvent);
for (const eventName of ["execution_error", "execution_interrupted", "execution_success"]) {
    api.addEventListener(eventName, finishExecutionContext);
}
for (const eventName of ["reconnecting", "reconnected"]) {
    api.addEventListener(eventName, clearExecutionContexts);
}


function installNodeHooks(node, state) {
    if (!state.executionInstalled) {
        const previous = node.onExecuted;
        state.executionWrapper = function (output, ...args) {
            const result = previous?.call(this, output, ...args);
            // During a queued run Comfy may dispatch this bare node callback
            // against the tab visible at event time.  Only the prompt-scoped
            // global event is allowed to choose the captured Encoder state.
            if (directExecutionStateAllowed(state)) {
                acceptEncoderExecution(state, output ?? {});
            }
            return result;
        };
        node.onExecuted = state.executionWrapper;
        state.executionInstalled = true;
    }
    if (!state.connectionInstalled) {
        const previous = node.onConnectionsChange;
        state.connectionWrapper = function (...args) {
            const result = previous?.apply(this, args);
            state.lastExecution = null;
            state.panel?.sync();
            return result;
        };
        node.onConnectionsChange = state.connectionWrapper;
        state.connectionInstalled = true;
    }
    if (!state.widgetInstalled) {
        const previous = node.onWidgetChanged;
        state.widgetWrapper = function (name, value, previousValue, ...args) {
            const result = previous?.call(this, name, value, previousValue, ...args);
            if (SETTING_NAMES.has(String(name)) && !Object.is(value, previousValue)) {
                state.lastExecution = null;
                state.syncSnapshot = null;
                const editor = name === "positive_prompt" ? state.editors?.positive : name === "negative_prompt" ? state.editors?.negative : null;
                // A native widget edit (including a transfer from AWIW) is
                // authoritative even if this iframe retained textarea focus.
                // Avoid assigning unchanged text during ordinary typing.
                if (editor && editor.textarea.value !== textValue(value)) editor.textarea.value = textValue(value);
            }
            return result;
        };
        node.onWidgetChanged = state.widgetWrapper;
        state.widgetInstalled = true;
    }
}


function positiveEffective(state, node, values, sources) {
    const source = sources.positive_in;
    const lora = sources.lora_prompt;
    const execution = executionFor(state, node, values);
    const localPositive = source.kind === "local" || source.kind === "missing";
    if (localPositive) {
        if (execution && (
            inputHasLink(node, "lora_prompt")
            || lora.kind === "selected"
            || lora.kind === "auto"
            || execution.loraPrompt
        )) {
            return {
                known: true,
                text: execution.positiveText,
                displayText: textValue(values.positive_prompt),
                source: "local fallback · COPY includes last-run LoRA",
            };
        }
        return { known: true, text: textValue(values.positive_prompt), source: "local fallback" };
    }
    const resolvedSource = sourceIdentity("positive_in", source);
    if (source.kind === "linked") {
        if (source.role === "generator") {
            const generated = generatorProviderPreview(source.record);
            if (generated) return { known: true, ...generated };
        }
        const preview = linkedTextPreview(node, "positive_in");
        if (preview) return { known: true, ...preview };
    }
    if ((source.kind === "selected" || source.kind === "auto") && source.role === "multiline") {
        const preview = multilineProviderPreview(source.record);
        if (preview) return { known: true, ...preview };
    }
    if ((source.kind === "selected" || source.kind === "auto") && source.role === "generator") {
        const generated = generatorProviderPreview(source.record);
        if (generated) return { known: true, ...generated };
    }
    if (execution) {
        return {
            known: true,
            text: execution.positiveBody,
            source: `${resolvedSource} · last input`,
        };
    }
    if (
        source.kind === "linked"
        || ((source.kind === "selected" || source.kind === "auto")
            && (source.role === "multiline" || source.role === "generator"))
    ) {
        return { known: false, text: "", source: `${resolvedSource} · waiting for run` };
    }
    if (source.kind === "ambiguous") {
        return { known: false, text: "", source: `${resolvedSource} · choose one` };
    }
    return { known: true, text: textValue(values.positive_prompt), source: "local fallback" };
}


function negativeEffective(state, node, values) {
    const execution = executionFor(state, node, values);
    if (inputHasLink(node, "negative_in")) {
        const preview = linkedTextPreview(node, "negative_in");
        if (preview) return { known: true, ...preview };
        if (execution) return { known: true, text: execution.negativeText, source: "last run" };
        return { known: false, text: "", source: "linked input · waiting for run" };
    }
    return { known: true, text: textValue(values.negative_prompt), source: "local fallback" };
}


function renderEditor(field, effective, { editable, state, stateKind, unknown }) {
    const known = Boolean(effective.known);
    const value = known ? textValue(effective.displayText ?? effective.text) : "";
    field.editable = Boolean(editable);
    field.effective = {
        known,
        text: known ? textValue(effective.text) : "",
        source: effective.source,
    };
    field.wrapper.dataset.external = String(!editable);
    field.state.textContent = state;
    field.state.dataset.state = stateKind;
    field.textarea.disabled = false;
    field.textarea.readOnly = !editable;
    field.textarea.placeholder = known ? "" : unknown;
    if (globalThis.document?.activeElement !== field.textarea || !editable) {
        field.textarea.value = value;
    }
    field.chars.textContent = known ? `${characterCount(value)} chars` : "length —";
    field.source.textContent = effective.source;
    field.copy.disabled = !known;
    field.clear.disabled = !editable;
}


function syncEditors(state, node, values) {
    if (!state.editors) return;
    const sources = syncSnapshot(state, node, values).sources;
    const positive = sources.positive_in;
    const positiveExternal = positive.kind === "linked"
        || positive.kind === "selected"
        || positive.kind === "auto"
        || positive.kind === "ambiguous";
    const positiveState = sourceModeLabel(positive);
    const positiveUnknown = positive.kind === "ambiguous"
        ? `${sourceIdentity("positive_in", positive)} · choose one in Configure`
        : `${sourceIdentity("positive_in", positive)} · value appears after the next run`;
    renderEditor(state.editors.positive, positiveEffective(state, node, values, sources), {
        editable: !positiveExternal,
        state: positiveState,
        stateKind: positive.kind,
        unknown: positiveUnknown,
    });
    const negativeLinked = inputHasLink(node, "negative_in");
    renderEditor(state.editors.negative, negativeEffective(state, node, values), {
        editable: !negativeLinked,
        state: negativeLinked ? "EXTERNAL" : "LOCAL",
        stateKind: negativeLinked ? "linked" : "local",
        unknown: "Connected input · value appears after the next run",
    });
    if (state.editors.negative.zero) {
        state.editors.negative.zero.hidden = negativeMode(values.negative_mode) !== "zero_out";
    }
}


function createSourceField(inputName) {
    const metadata = SOURCE_METADATA[inputName];
    const wrapper = element("label", "awiw-v3-panel__field awiw-v3-panel__field--wide");
    const labelRow = element("span", "awiw-v3-panel__label-row");
    labelRow.append(element("span", "awiw-v3-panel__label", metadata.label));
    const select = element("select");
    select.setAttribute?.("aria-label", metadata.label);
    wrapper.append(labelRow, select);
    return { inputName, metadata, select, wrapper };
}


function installSourceUI(node, panel, state) {
    if (state.sourceUI?.panel === panel) return state.sourceUI;
    const section = createV3PanelSection({
        title: "Wireless sources",
        note: "Explicit input wires always win",
        columns: 1,
        noteLayout: "stacked",
    });
    const fields = new Map([
        ["positive_in", createSourceField("positive_in")],
        ["clip", createSourceField("clip")],
        ["lora_prompt", createSourceField("lora_prompt")],
    ]);
    const notice = createV3PanelNotice();
    for (const field of fields.values()) section.body.append(field.wrapper);
    section.body.append(notice.root);
    panel.appendConfigure(section.root);

    const sync = (values = panel.values()) => {
        const sources = syncSnapshot(state, node, values).sources;
        for (const [inputName, field] of fields) {
            const source = sources[inputName];
            const selected = selectedRecord(node, inputName, source.records);
            const automaticSourceState = inputName === "positive_in"
                && !booleanValue(values.generator_enabled)
                ? { kind: "local", candidates: [], record: null, role: "local" }
                : inputName === "lora_prompt" && !booleanValue(values.lora_prompt_enabled)
                    ? { kind: "excluded", candidates: [], record: null, role: "" }
                : automaticSource(inputName, source.records);
            field.records = source.records;
            field.select.replaceChildren();
            const automaticLabel = source.kind === "linked"
                ? `Wired · ${sourceIdentity(inputName, source)}`
                : source.kind === "local"
                    ? "Local · Local positive prompt"
                    : automaticOptionLabel(inputName, automaticSourceState);
            const automatic = element("option", "", automaticLabel);
            automatic.value = "";
            field.select.append(automatic);
            for (const record of source.records) {
                const option = element(
                    "option",
                    "",
                    `${roleLabel(roleFor(inputName, record))} · ${sourceRecordLabel(record)}`,
                );
                option.value = String(record.locator);
                field.select.append(option);
            }
            field.select.value = selected ? String(selected.locator) : "";
            field.select.disabled = source.kind === "linked"
                || (inputName === "positive_in" && !booleanValue(values.generator_enabled))
                || (inputName === "lora_prompt" && !booleanValue(values.lora_prompt_enabled));
        }
        const clipBlocked = sourceBlocksQueue(sources.clip);
        const promptBlocked = promptSourceBlocksQueue(sources.positive_in);
        const loraBlocked = sources.lora_prompt.kind === "ambiguous";
        const warnings = [];
        if (promptBlocked) warnings.push(`${sourceIdentity("positive_in", sources.positive_in)} · choose one`);
        if (clipBlocked) {
            warnings.push(sources.clip.kind === "ambiguous"
                ? `${sourceIdentity("clip", sources.clip)} · choose one`
                : "No CLIP source");
        }
        if (loraBlocked) warnings.push(`${sourceIdentity("lora_prompt", sources.lora_prompt)} · choose one`);
        if (warnings.length) notice.set(warnings.join(" · "), "warning");
        else notice.clear();
    };

    for (const [inputName, field] of fields) {
        field.select.addEventListener("change", () => {
            const record = field.records?.find(
                (candidate) => String(candidate.locator) === field.select.value,
            ) ?? null;
            setWirelessSelections(node, { [inputName]: record }, app);
            state.lastExecution = null;
            panel.sync();
        });
    }

    const removeSync = panel.addSyncHook(sync);
    const selectionHandler = (event) => {
        if (event?.detail?.node !== node) return;
        state.lastExecution = null;
        panel.sync();
    };
    globalThis.addEventListener?.(WIRELESS_SELECTION_CHANGE_EVENT, selectionHandler);
    panel.addDisposeHook(() => {
        removeSync();
        globalThis.removeEventListener?.(WIRELESS_SELECTION_CHANGE_EVENT, selectionHandler);
        if (state.sourceUI?.panel === panel) state.sourceUI = null;
    });
    state.sourceUI = { fields, notice, panel, section, sync };
    return state.sourceUI;
}


function installEditorListeners(node, panel, state) {
    const pairs = [
        ["positive_prompt", state.editors.positive],
        ["negative_prompt", state.editors.negative],
    ];
    for (const [name, field] of pairs) {
        field.textarea.addEventListener("input", () => {
            if (!field.editable) return;
            panel.writeWidget(name, field.textarea.value);
        });
        field.copy.addEventListener("click", () => {
            if (field.effective?.known) copyText(field.effective.text);
        });
        field.clear.addEventListener("click", () => {
            if (!field.editable) return;
            panel.writeWidget(name, "");
        });
    }
}


function installPreviewPanel(node) {
    if (!isCanonicalNode(node)) return null;
    if (typeof globalThis.document?.createElement !== "function") return null;
    if (typeof node.addDOMWidget !== "function") return null;
    installStyles();
    const state = stateFor(node);
    if (
        state.panel
        && !state.panel.disposed
        && (!Array.isArray(node.widgets) || node.widgets.includes(state.panel.domWidget))
    ) {
        state.panel.layout?.restoreFromProperties?.();
        state.panel.sync();
        state.panel.layout?.invalidate?.("lifecycle-refresh");
        return state.panel;
    }
    installNodeHooks(node, state);
    const positive = createEditor("POSITIVE", "Write the positive prompt here.");
    const negative = createEditor("NEGATIVE", "Write the negative prompt here.", { zero: true });
    const editorRoot = element("div", "awiw-pe-v3-editors");
    editorRoot.append(positive.wrapper, negative.wrapper);
    state.editors = { positive, negative };

    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "Prompt Encoder",
        subtitle: "Write once. Encode both sides.",
        identity: "prompt",
        widthClass: "wide",
        configurePresentation: "integrated",
        status: (values) => {
            if (executionFor(state, node, values)) return "ENCODED";
            const sources = syncSnapshot(state, node, values).sources;
            if (
                sourceBlocksQueue(sources.clip)
                || promptSourceBlocksQueue(sources.positive_in)
                || sources.lora_prompt.kind === "ambiguous"
            ) return "PENDING";
            return "READY";
        },
        overview: (values) => {
            const sources = syncSnapshot(state, node, values).sources;
            const execution = executionFor(state, node, values);
            const mode = negativeMode(values.negative_mode);
            return {
                eyebrow: execution ? "LAST RUN · POSITIVE INPUT" : "POSITIVE PROMPT SOURCE",
                badge: sourceModeLabel(sources.positive_in),
                title: sourceIdentity("positive_in", sources.positive_in),
                meta: [
                    sourceSummary("clip", sources.clip),
                    sourceSummary("lora_prompt", sources.lora_prompt),
                    mode === "zero_out" ? "Negative: zero conditioning" : "Negative: normal conditioning",
                ],
            };
        },
        compactBlocks: [{
            root: editorRoot,
            flex: { grow: 1 },
            sync(values) { syncEditors(state, node, values); },
        }],
        configureLabel: (values) => (
            `Configure · ${booleanValue(values.generator_enabled) ? "prompt auto" : "local only"} · ${negativeMode(values.negative_mode) === "zero_out" ? "zero negative" : "normal negative"}`
        ),
        sections: [
            {
                title: "Prompt source",
                note: "Prompt Generator first; Multiline Text when no generator exists",
                columns: 1,
                noteLayout: "stacked",
                fields: [{
                    name: "generator_enabled",
                    label: "Prompt source",
                    kind: "segmented",
                    values: [true, false],
                    optionLabel: { true: "AUTO ON", false: "LOCAL ONLY" },
                }],
            },
            {
                title: "LoRA prompt",
                note: "Weights still apply when words and tags are excluded",
                columns: 1,
                noteLayout: "stacked",
                fields: [{
                    name: "lora_prompt_enabled",
                    label: "Include LoRA prompt",
                    kind: "segmented",
                    values: [true, false],
                    optionLabel: { true: "INCLUDE WORDS + TAGS", false: "KEEP PROMPT TEXT" },
                }],
            },
            {
                title: "Negative conditioning",
                note: "ZERO OUT keeps the negative text metadata while zeroing conditioning",
                columns: 1,
                noteLayout: "stacked",
                fields: [{
                    name: "negative_mode",
                    label: "Negative conditioning",
                    kind: "segmented",
                    optionLabel: { normal: "NORMAL", zero_out: "ZERO OUT" },
                }],
            },
        ],
        footer: "Anythingwhatiwant",
    });
    if (!panel) return null;
    panel.root.classList.add("awiw-pe-v3-panel");
    state.panel = panel;
    ACTIVE_STATES.add(state);
    installEditorListeners(node, panel, state);
    installSourceUI(node, panel, state);
    if (state.panelDisposeOwner !== panel) {
        state.panelDisposeOwner = panel;
        panel.addDisposeHook(() => {
            if (state.panel === panel) {
                state.panel = null;
                ACTIVE_STATES.delete(state);
            }
            if (state.panelDisposeOwner === panel) state.panelDisposeOwner = null;
        });
    }
    installGraphRefresh(node, panel, state);
    panel.sync();
    return panel;
}


function visibleGraphRoot() {
    const graph = app?.canvas?.graph ?? app?.graph ?? null;
    return graph?.rootGraph ?? graph;
}


function stateIsVisible(state) {
    const targetNode = stateNode(state);
    if (!targetNode || state.panel?.disposed) return false;
    const root = visibleGraphRoot();
    if (!root) return true;
    return indexLiveGraph(root).some((record) => record.node === targetNode);
}


function stateNode(state) {
    return state?.node ?? state?.panel?.domWidget?.node ?? null;
}


function handoffAvailability(state) {
    const node = stateNode(state);
    if (!node || !state?.panel || state.panel.disposed) {
        return { ready: false, reason: "This Prompt Encoder is no longer active." };
    }
    if (!stateIsVisible(state)) {
        return { ready: false, reason: "Its workflow is not the active ComfyUI tab." };
    }
    if (inputHasLink(node, "positive_in")) {
        return { ready: false, reason: "positive_in is connected" };
    }
    const source = inputSourceState(node, "positive_in", state.panel.values());
    if (["selected", "auto", "ambiguous"].includes(source.kind)) {
        return {
            ready: false,
            reason: source.role === "multiline"
                ? "Multiline Text controls the positive prompt"
                : "Prompt Generator controls the positive prompt",
        };
    }
    return { ready: true, reason: "" };
}


function handoffDescriptor(state) {
    const node = stateNode(state);
    const availability = handoffAvailability(state);
    const located = locateLiveNode(node, app);
    const locator = String(located?.locator ?? "").trim();
    const title = String(node?.title ?? "").trim() || "Prompt Encoder";
    const workflow = String(
        located?.rootGraph?.extra?.title
        ?? located?.rootGraph?.name
        ?? node?.graph?.extra?.title
        ?? node?.graph?.name
        ?? "",
    ).trim();
    const browserTab = String(globalThis.document?.title ?? "").trim();
    const contexts = [workflow, browserTab].filter((value, index, values) => (
        value
        && !/^comfyui$/iu.test(value)
        && values.findIndex((candidate) => candidate.toLocaleLowerCase() === value.toLocaleLowerCase()) === index
    ));
    const location = locator && locator !== String(node?.id)
        ? `path ${locator}`
        : `node ${String(node?.id ?? "?")}`;
    return {
        id: state.handoffTargetId,
        label: [title, ...contexts, location].filter(Boolean).join(" · "),
        ready: availability.ready,
        reason: availability.reason,
    };
}


function promptHandoffTargets() {
    return [...ACTIVE_STATES]
        .filter((state) => stateIsVisible(state))
        .map(handoffDescriptor);
}


function ownedHandoffState(targetId) {
    const exactId = String(targetId ?? "");
    return [...ACTIVE_STATES].find((state) => (
        state.handoffTargetId === exactId
        && state.panel
        && !state.panel.disposed
    )) ?? null;
}


function applyPromptHandoff({ targetId, positivePrompt } = {}) {
    const state = ownedHandoffState(targetId);
    if (!state) return { accepted: false, message: "The exact Prompt Encoder target is not active." };
    const availability = handoffAvailability(state);
    if (!availability.ready) return { accepted: false, message: availability.reason };
    const text = textValue(positivePrompt);
    if (!text.trim()) return { accepted: false, message: "The incoming positive prompt is empty." };
    if (text.length > MAX_PROMPT_HANDOFF_LENGTH) {
        return { accepted: false, message: "The incoming positive prompt is too large." };
    }
    const node = stateNode(state);
    const graph = node?.graph;
    const canvas = app?.canvas;
    let owner = "";
    if (typeof canvas?.emitBeforeChange === "function" && typeof canvas?.emitAfterChange === "function") {
        try { canvas.emitBeforeChange(); owner = "canvas"; } catch { owner = ""; }
    }
    if (!owner && typeof graph?.beforeChange === "function") {
        try { graph.beforeChange(); owner = "graph"; } catch { owner = ""; }
    }
    try {
        state.panel.writeWidget("positive_prompt", text);
        state.lastExecution = null;
        state.panel.sync();
    } finally {
        node?.setDirtyCanvas?.(true, true);
        if (owner === "canvas") {
            try { canvas.emitAfterChange(); } catch { graph?.change?.(); }
        } else {
            if (owner === "graph") {
                try { graph?.afterChange?.(); } catch { /* graph already owns the mutation */ }
            }
            graph?.change?.();
        }
    }
    return {
        accepted: true,
        message: `Positive prompt sent to ${handoffDescriptor(state).label}.`,
    };
}


function ensurePromptHandoffReceiver() {
    if (promptHandoffReceiver) return promptHandoffReceiver;
    promptHandoffReceiver = new PromptHandoffReceiver({
        describeTargets: promptHandoffTargets,
        ownsTarget(targetId) {
            return Boolean(ownedHandoffState(targetId));
        },
        applyPrompt: applyPromptHandoff,
    });
    promptHandoffReceiver.start();
    return promptHandoffReceiver;
}


function refreshActivePanels({ invalidate = false } = {}) {
    for (const state of ACTIVE_STATES) {
        if (invalidate) state.lastExecution = null;
        state.syncSnapshot = null;
        state.panel?.sync();
    }
}


function installGraphRefresh(node, panel, state) {
    const graphs = new Set([
        node?.graph,
        node?.graph?.rootGraph,
        app?.graph,
        app?.canvas?.graph,
    ].filter(Boolean));
    const refresh = () => {
        if (state.panel !== panel || panel.disposed) return;
        state.syncSnapshot = null;
        panel.sync();
    };
    const unsubscribers = [...graphs].map((graph) => subscribeLiveGraphChanges(graph, refresh));
    panel.addDisposeHook(() => {
        for (const unsubscribe of unsubscribers) unsubscribe();
    });
}


app.registerExtension({
    name: EXTENSION_NAME,

    init() {
        ensurePromptHandoffReceiver();
    },

    setup() {
        ensurePromptHandoffReceiver();
    },

    nodeCreated(node) {
        installPreviewPanel(node);
        refreshActivePanels({ invalidate: false });
    },

    loadedGraphNode(node) {
        installPreviewPanel(node);
        refreshActivePanels({ invalidate: false });
    },
});


export {
    EXTENSION_NAME,
    NODE_ID,
    applyPromptHandoff,
    executionSignature,
    inputSourceState,
    installPreviewPanel,
    parseExecution,
    promptHandoffTargets,
    sourceStates,
    stateFor as getPromptEncoderV3State,
};

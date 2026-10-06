import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { installStyleOnce, setNativeWidgetValue } from "../_awiw_core/dom.js";
import {
    createV3PanelActions,
    createV3PanelNotice,
    createV3PanelSection,
    mountV3Panel,
    V3_PANEL_UTILITY_ACTION_CLASS,
} from "../_awiw_core/v3_panel.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";
import { AWIW_WIRELESS_RULES } from "../_awiw_core/wireless_autolink.js";
import {
    currentWirelessSelections,
    WIRELESS_SELECTION_CHANGE_EVENT,
    wirelessProviderChoices,
} from "../_awiw_core/wireless_selection.js";
import {
    modelSourceName,
    resolvedModelSource,
    sortedModelSources,
} from "../_awiw_core/model_source_picker.js";
import { indexLiveGraph, locatorLeaf } from "../_awiw_core/live_graph.js";
import { uniquelyMatchedExecutionItem } from "../_awiw_core/v3_execution.js";
import {
    parseV3Seed,
    readV3LastSeed,
    storeV3LastSeed,
    V3_SEED_SOURCE_CHANGE_EVENT,
    V3_MAX_SEED,
} from "../_awiw_core/v3_seed.js";


const NODE_ID = "Anythingwhatiwant_SamplerStudio";
const EXTENSION_NAME = "Anythingwhatiwant.SamplerStudio";
const API_BASE = "/anythingwhatiwant/sampler-presets";
const PRESET_WIDGET_NAME = "preset";
const PRESET_NAME_WIDGET_NAME = "preset_name";
const EDITOR_PROPERTY = "awiw_sampler_v3_editor";
const STYLE_ID = "anythingwhatiwant-sampler-studio-style";
const MODE_AUTO = "auto";
const MODE_PRESET = "preset";
const MODE_CUSTOM = "custom";
const SEED_MODE_FIXED = "fixed";
const SEED_MODE_RANDOM = "randomize";
const LOCAL_SEED_MAX = V3_MAX_SEED;
const MODES = Object.freeze([MODE_AUTO, MODE_PRESET, MODE_CUSTOM]);
const SETTING_WIDGET_NAMES = Object.freeze([
    "steps",
    "cfg",
    "sampler_name",
    "scheduler",
    "denoise",
]);
const NODE_STATES = new WeakMap();
const ACTIVE_STATES = new Set();
const CONFIGURE_WRAPPED_NODE_TYPES = new WeakSet();
const EXECUTION_CONTEXTS = new Map();
const PENDING_QUEUE_CONTEXTS = [];
const QUEUE_PATCH_FLAG = Symbol.for("anythingwhatiwant.sampler-v3.queue-context");
const DELETE_ITEM_PATCH_FLAG = Symbol.for("anythingwhatiwant.sampler-v3.delete-item-context");
const CLEAR_ITEMS_PATCH_FLAG = Symbol.for("anythingwhatiwant.sampler-v3.clear-items-context");
const CANCEL_JOB_PATCH_FLAG = Symbol.for("anythingwhatiwant.sampler-v3.cancel-job-context");
const CANCEL_JOBS_PATCH_FLAG = Symbol.for("anythingwhatiwant.sampler-v3.cancel-jobs-context");
const QUEUE_SNAPSHOT_PAGE_LIMIT = 200;
let latestExecutionContextKey = null;
let anonymousExecutionSequence = 0;
let executionContextGeneration = 0;
let promptlessExecutionStartPending = false;


registerV3PanelThemeExtension(app);


function installStyles() {
    installStyleOnce(STYLE_ID, `
        .awiw-sampler-v3-panel {
            font-size:11px;
            line-height:1.35;
        }
        .awiw-sampler-v3-panel > .awiw-v3-panel__content {
            gap:7px;
            padding:9px;
        }
        .awiw-sampler-v3-panel .awiw-dom-panel-header__aside {
            gap:5px;
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-preview {
            min-width:74px;
            min-height:22px;
            padding:0 7px;
            border:1px solid var(--awiw-v3-border-subtle);
            border-radius:999px;
            color:var(--awiw-v3-muted);
            background:color-mix(in srgb,var(--awiw-v3-surface-raised) 72%,transparent);
            font-family:inherit;
            font-size:8px;
            font-weight:750;
            line-height:1;
            letter-spacing:.045em;
            cursor:pointer;
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-preview.is-active {
            border-color:color-mix(in srgb,var(--awiw-v3-accent) 62%,var(--awiw-v3-border-subtle));
            color:var(--awiw-v3-accent);
            background:color-mix(in srgb,var(--awiw-v3-accent) 12%,var(--awiw-v3-surface-raised));
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-preview:disabled {
            opacity:.45;
            cursor:default;
        }
        .awiw-sampler-v3-panel .awiw-v3-panel__primary-fields {
            gap:5px;
        }
        .awiw-sampler-v3-panel .awiw-v3-panel__primary .awiw-v3-panel__field {
            gap:0;
        }
        .awiw-sampler-v3-panel .awiw-v3-panel__segments button {
            min-height:29px;
            padding:0 7px;
            font-size:8.5px;
        }
        .awiw-sampler-v3-panel .awiw-v3-panel__primary select {
            height:29px;
            padding:0 7px;
            font-size:9.5px;
        }
        .awiw-sampler-v3-panel .awiw-v3-panel__overview {
            gap:3px;
            padding:8px 9px;
        }
        .awiw-sampler-v3-panel .awiw-v3-panel__eyebrow,
        .awiw-sampler-v3-panel .awiw-v3-panel__badge {
            font-size:8px;
        }
        .awiw-sampler-v3-panel .awiw-v3-panel__overview-title {
            font-size:13px;
            font-weight:740;
            letter-spacing:-.02em;
        }
        .awiw-sampler-v3-panel .awiw-v3-panel__overview-meta {
            gap:5px;
            font-size:8px;
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed {
            display:grid;
            grid-template-columns:repeat(auto-fit,minmax(150px,1fr));
            gap:7px;
            min-width:0;
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed.is-external {
            grid-template-columns:minmax(0,1fr);
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__status,
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__editor {
            min-width:0;
            padding:7px 8px;
            border:1px solid var(--awiw-v3-border-subtle);
            border-radius:8px;
            background:color-mix(in srgb,var(--awiw-v3-surface-recessed) 66%,transparent);
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__head,
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__summary {
            display:flex;
            align-items:center;
            min-width:0;
            gap:6px;
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__head {
            justify-content:space-between;
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__state,
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__label {
            color:var(--awiw-v3-accent);
            font-size:8px;
            font-weight:790;
            letter-spacing:.075em;
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__copy {
            color:var(--awiw-v3-muted);
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__copy:disabled {
            opacity:.4;
            cursor:default;
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__summary {
            margin-top:3px;
            justify-content:space-between;
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__value {
            min-width:0;
            overflow:hidden;
            color:var(--awiw-v3-text);
            font:720 12px/1.2 "Cascadia Mono","SFMono-Regular",Consolas,monospace;
            text-overflow:ellipsis;
            white-space:nowrap;
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__source {
            min-width:0;
            overflow:hidden;
            color:var(--awiw-v3-muted);
            font-size:8px;
            text-align:right;
            text-overflow:ellipsis;
            white-space:nowrap;
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__editor {
            display:grid;
            grid-template-columns:minmax(0,1fr) auto;
            align-items:end;
            gap:5px;
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__field {
            display:grid;
            min-width:0;
            gap:3px;
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__input {
            width:100%;
            min-width:0;
            height:27px;
            padding:0 7px;
            font:650 9px/1 "Cascadia Mono","SFMono-Regular",Consolas,monospace;
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__modes {
            display:grid;
            grid-template-columns:repeat(2,31px);
            gap:3px;
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__modes button {
            min-width:0;
            min-height:27px;
            padding:0;
            border:1px solid var(--awiw-v3-border-subtle);
            border-radius:6px;
            color:var(--awiw-v3-muted);
            background:color-mix(in srgb,var(--awiw-v3-surface-raised) 68%,transparent);
            font-family:inherit;
            font-size:8px;
            font-weight:760;
            line-height:1;
            cursor:pointer;
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__modes button.is-active {
            border-color:color-mix(in srgb,var(--awiw-v3-accent) 62%,var(--awiw-v3-border-subtle));
            color:var(--awiw-v3-accent);
            background:color-mix(in srgb,var(--awiw-v3-accent) 12%,var(--awiw-v3-surface-raised));
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-seed__modes button:disabled {
            opacity:.4;
            cursor:default;
        }
        .awiw-sampler-v3-panel .awiw-sampler-v3-library-section textarea {
            height:48px;
            resize:none;
        }
    `);
}


function element(tagName, className = "", text = "") {
    const node = globalThis.document.createElement(tagName);
    if (className) node.className = className;
    if (text !== "") node.textContent = String(text);
    return node;
}


function normalizedSeedMode(value) {
    return String(value ?? "").toLowerCase() === SEED_MODE_RANDOM
        ? SEED_MODE_RANDOM
        : SEED_MODE_FIXED;
}


function normalizedLocalSeed(value, fallback = 0) {
    return parseV3Seed(value) ?? fallback;
}


function displaySeed(value, fallback = "—") {
    const seed = parseV3Seed(value);
    return seed === null ? fallback : String(seed);
}


function isSeedControlWidget(widget) {
    if (String(widget?.name ?? "") === "control_after_generate") return true;
    const values = widget?.options?.values;
    return widget?.options?.canvasOnly === true
        && Array.isArray(values)
        && ["fixed", "increment", "decrement", "randomize"].every((value) => values.includes(value));
}


function seedControlWidget(node) {
    const widgets = Array.isArray(node?.widgets) ? node.widgets : [];
    const seedIndex = widgets.findIndex((widget) => widget?.name === "seed_value");
    if (seedIndex < 0) return null;
    for (let index = seedIndex + 1; index < widgets.length; index += 1) {
        const candidate = widgets[index];
        if (candidate?.name === "awiw_v3_panel") break;
        if (isSeedControlWidget(candidate)) return candidate;
    }
    return null;
}


function sameWirelessSelection(selection, record) {
    if (!selection || !record?.node) return false;
    const locator = String(selection.source_locator ?? "");
    if (locator) return locator === String(record.locator ?? record.node.id);
    return String(selection.source_id ?? "") === String(record.node.id);
}


function seedConnection(node) {
    const wired = originForInput(node, ["seed"]);
    if (wired) return { kind: "linked", count: 1, record: wired };
    try {
        const rules = AWIW_WIRELESS_RULES[NODE_ID]?.seed ?? [];
        const records = wirelessProviderChoices(node, rules, app);
        const selection = currentWirelessSelections(node, app)?.seed;
        const selected = records.find((record) => sameWirelessSelection(selection, record)) ?? null;
        if (selected) return { kind: "selected", count: 1, record: selected };
        if (selection) return { kind: "missing-selection", count: 0, record: null };
        if (!records.length) return { kind: "local", count: 0, record: null };
        const bestTier = Math.min(...records.map((record) => Number(record?.tier ?? 0)));
        const candidates = records.filter((record) => Number(record?.tier ?? 0) === bestTier);
        if (candidates.length === 1) return { kind: "wireless", count: 1, record: candidates[0] };
        return { kind: "ambiguous", count: candidates.length, record: null };
    } catch {
        return { kind: "local", count: 0, record: null };
    }
}


function seedSourceLabel(connection) {
    const sourceNode = connection?.record?.node;
    if (!sourceNode) return "Seed Memory";
    return String(sourceNode.title ?? sourceNode.constructor?.title ?? "Seed Memory")
        .replace(/\s+V3\s+Preview$/iu, "")
        .trim() || "Seed Memory";
}


function seedSourceValue(connection) {
    const sourceNode = connection?.record?.node;
    if (!sourceNode) return "";
    const sourceMode = String(nativeWidget(sourceNode, "mode")?.value ?? "").trim().toUpperCase();
    if (sourceMode.includes("RANDOM")) return "";
    for (const name of ["seed", "seed_value"]) {
        const value = nativeWidget(sourceNode, name)?.value;
        const normalized = normalizedLocalSeed(value, -1);
        if (normalized >= 0) return String(normalized);
    }
    return "";
}


function seedConnectionSignature(connection, localSeed, localMode) {
    const record = connection?.record;
    const sourceNode = record?.node;
    const locator = String(record?.locator ?? sourceNode?.id ?? "");
    const sourceMode = String(nativeWidget(sourceNode, "mode")?.value ?? "");
    return JSON.stringify([
        connection?.kind ?? "local",
        Number(connection?.count ?? 0),
        locator,
        sourceMode,
        seedSourceValue(connection),
        connection?.kind === "local" ? normalizedLocalSeed(localSeed, null) : null,
        connection?.kind === "local" ? normalizedSeedMode(localMode) : null,
    ]);
}


async function copyText(value) {
    const copyValue = displaySeed(value, "");
    if (!copyValue) return false;
    let textarea = null;
    try {
        if (typeof globalThis.navigator?.clipboard?.writeText === "function") {
            await globalThis.navigator.clipboard.writeText(copyValue);
            return true;
        }
        textarea = globalThis.document?.createElement?.("textarea");
        if (!textarea || !globalThis.document?.body || typeof globalThis.document.execCommand !== "function") {
            return false;
        }
        textarea.value = copyValue;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        globalThis.document.body.appendChild(textarea);
        textarea.focus?.();
        textarea.select?.();
        return globalThis.document.execCommand("copy") === true;
    } catch {
        return false;
    } finally {
        textarea?.remove?.();
    }
}


function createSamplerSeedView(node, state) {
    const root = element("section", "awiw-sampler-v3-seed");
    const status = element("div", "awiw-sampler-v3-seed__status");
    const head = element("div", "awiw-sampler-v3-seed__head");
    const stateLabel = element("span", "awiw-sampler-v3-seed__state", "LAST SEED");
    const copy = element(
        "button",
        `awiw-sampler-v3-seed__copy ${V3_PANEL_UTILITY_ACTION_CLASS}`,
        "COPY",
    );
    copy.type = "button";
    copy.disabled = true;
    head.append(stateLabel, copy);
    const summary = element("div", "awiw-sampler-v3-seed__summary");
    const value = element("strong", "awiw-sampler-v3-seed__value", "—");
    const source = element("span", "awiw-sampler-v3-seed__source", "Local · fixed");
    summary.append(value, source);
    status.append(head, summary);

    const editor = element("div", "awiw-sampler-v3-seed__editor");
    const field = element("label", "awiw-sampler-v3-seed__field");
    field.append(element("span", "awiw-sampler-v3-seed__label", "SEED"));
    const input = element("input", "awiw-sampler-v3-seed__input");
    input.type = "number";
    input.min = "0";
    input.max = String(LOCAL_SEED_MAX);
    input.step = "1";
    input.title = "Exact seed from 0 to 9007199254740991. Larger native seeds cannot be edited exactly in this number-based browser control.";
    input.setAttribute?.("aria-label", "Local sampler seed");
    field.append(input);
    const modes = element("div", "awiw-sampler-v3-seed__modes");
    const fixed = element("button", "", "FIX");
    const random = element("button", "", "RND");
    fixed.type = random.type = "button";
    fixed.title = "Keep this seed fixed";
    random.title = "Choose a new seed for every queued run";
    modes.append(fixed, random);
    editor.append(field, modes);
    root.append(status, editor);

    const commitSeed = () => {
        if (input.disabled) return;
        const next = parseV3Seed(String(input.value ?? "").trim());
        if (next === null) {
            input.setCustomValidity?.("Enter a whole seed from 0 to 9007199254740991.");
            return;
        }
        input.setCustomValidity?.("");
        state.panel?.writeWidget("seed_value", next);
        input.value = String(next);
    };
    input.addEventListener("change", commitSeed);
    input.addEventListener("blur", commitSeed);
    input.addEventListener("input", () => input.setCustomValidity?.(""));
    input.addEventListener("wheel", (event) => event.stopPropagation());
    const setMode = (mode) => {
        if (fixed.disabled || random.disabled) return;
        const control = seedControlWidget(node);
        if (!control) return;
        const previous = control.value;
        const next = normalizedSeedMode(mode);
        if (setNativeWidgetValue(control, next, { node, canvas: app.canvas })) {
            node.onWidgetChanged?.(control.name || "control_after_generate", next, previous, control);
            node.graph?.change?.();
            node.setDirtyCanvas?.(true, true);
        }
        state.panel?.sync();
    };
    fixed.addEventListener("click", () => setMode(SEED_MODE_FIXED));
    random.addEventListener("click", () => setMode(SEED_MODE_RANDOM));
    copy.addEventListener("click", async () => {
        if (copy.disabled) return;
        const previous = copy.textContent;
        copy.textContent = await copyText(state.seedView?.displayed) ? "COPIED" : "FAILED";
        globalThis.setTimeout?.(() => {
            if (copy.textContent === "COPIED" || copy.textContent === "FAILED") copy.textContent = previous;
        }, 900)?.unref?.();
    });
    return { root, stateLabel, copy, value, source, editor, input, fixed, random, displayed: "" };
}


function syncSamplerSeedView(node, state) {
    const view = state.seedView;
    if (!view) return;
    const connection = seedConnection(node);
    const external = connection.kind !== "local";
    const localSeed = normalizedLocalSeed(
        state.panel?.readWidget("seed_value") ?? nativeWidget(node, "seed_value")?.value,
        null,
    );
    const localMode = normalizedSeedMode(seedControlWidget(node)?.value);
    const signature = seedConnectionSignature(connection, localSeed, localMode);
    if (
        state.lastExecution
        && state.seedExecutionSignature
        && state.seedExecutionSignature !== signature
    ) {
        state.lastExecution = null;
        state.seedExecutionSignature = "";
    }
    const storedSeed = readV3LastSeed(node, signature);
    const executionSeed = displaySeed(state.lastExecution?.seed ?? storedSeed?.value, "");
    const displayed = executionSeed;
    view.displayed = displayed;
    view.stateLabel.textContent = connection.kind === "ambiguous"
            ? "CHOOSE SOURCE"
            : connection.kind === "missing-selection" ? "SOURCE MISSING" : "LAST SEED";
    view.value.textContent = displayed || "—";
    if (connection.kind === "linked") view.source.textContent = `WIRED · ${seedSourceLabel(connection)}`;
    else if (connection.kind === "selected") view.source.textContent = `SELECTED · ${seedSourceLabel(connection)}`;
    else if (connection.kind === "wireless") view.source.textContent = `AUTO · ${seedSourceLabel(connection)}`;
    else if (connection.kind === "ambiguous") view.source.textContent = `${connection.count} Seed sources · choose one`;
    else if (connection.kind === "missing-selection") view.source.textContent = "Saved Seed Memory source is unavailable";
    else view.source.textContent = `Local · ${localMode === SEED_MODE_RANDOM ? "random each run" : "fixed"}`;
    view.copy.disabled = !displayed;
    view.root.classList.toggle("is-external", external);
    view.editor.hidden = external;
    if (globalThis.document?.activeElement !== view.input) view.input.value = localSeed === null ? "" : String(localSeed);
    view.input.disabled = external || state.busy;
    const hasControl = Boolean(seedControlWidget(node));
    view.fixed.disabled = external || state.busy || !hasControl;
    view.random.disabled = external || state.busy || !hasControl;
    view.fixed.classList.toggle("is-active", !external && localMode === SEED_MODE_FIXED);
    view.random.classList.toggle("is-active", !external && localMode === SEED_MODE_RANDOM);
    view.fixed.setAttribute?.("aria-pressed", String(!external && localMode === SEED_MODE_FIXED));
    view.random.setAttribute?.("aria-pressed", String(!external && localMode === SEED_MODE_RANDOM));
    rootDataset(view.root, "source", connection.kind);
}


function rootDataset(root, name, value) {
    if (!root?.dataset) return;
    root.dataset[name] = String(value ?? "");
}


function finiteNumber(value, fallback, minimum, maximum, integer = false) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    const normalized = integer ? Math.round(parsed) : parsed;
    return Math.min(maximum, Math.max(minimum, normalized));
}


function normalizeSettings(value, fallback = {}) {
    const source = value && typeof value === "object" ? value : {};
    return {
        steps: finiteNumber(source.steps, finiteNumber(fallback.steps, 20, 1, 10_000, true), 1, 10_000, true),
        cfg: finiteNumber(source.cfg, finiteNumber(fallback.cfg, 8, 0, 100), 0, 100),
        sampler_name: String(source.sampler_name ?? fallback.sampler_name ?? "euler"),
        scheduler: String(source.scheduler ?? fallback.scheduler ?? "normal"),
        denoise: finiteNumber(source.denoise, finiteNumber(fallback.denoise, 1, 0, 1), 0, 1),
    };
}


function settingsFromNode(node) {
    const widgets = new Map(
        (Array.isArray(node?.widgets) ? node.widgets : [])
            .filter((widget) => widget?.name)
            .map((widget) => [widget.name, widget]),
    );
    return normalizeSettings(Object.fromEntries(
        SETTING_WIDGET_NAMES.map((name) => [name, widgets.get(name)?.value]),
    ));
}


function normalizedMode(value) {
    const mode = String(value ?? MODE_AUTO).toLowerCase();
    return MODES.includes(mode) ? mode : MODE_AUTO;
}


function cloned(value, fallback = null) {
    try { return JSON.parse(JSON.stringify(value)); } catch { return fallback; }
}


function sameSettings(left, right) {
    return JSON.stringify(normalizeSettings(left)) === JSON.stringify(normalizeSettings(right));
}


function normalizedSource(value) {
    return String(value ?? "").trim().replaceAll("\\", "/");
}


function basename(value) {
    return normalizedSource(value).split("/").filter(Boolean).at(-1) ?? "";
}


function isCanonicalNode(node) {
    return node?.comfyClass === NODE_ID || node?.type === NODE_ID;
}


function presetRecordsFromNodeDefinition(node) {
    const nodeData = node?.constructor?.nodeData;
    const spec = nodeData?.inputs?.[PRESET_WIDGET_NAME]
        ?? nodeData?.input?.required?.[PRESET_WIDGET_NAME]?.[1]
        ?? nodeData?.input?.optional?.[PRESET_WIDGET_NAME]?.[1];
    return Array.isArray(spec?.awiw_sampler_preset_options)
        ? spec.awiw_sampler_preset_options
        : [];
}


function normalizedPresetRecords(records) {
    const normalized = [];
    const seen = new Set();
    for (const record of Array.isArray(records) ? records : []) {
        if (!record || typeof record !== "object") continue;
        const id = String(record.id ?? "").trim();
        const name = String(record.name ?? id).trim();
        const settings = record.settings;
        if (!id || !name || seen.has(id) || !settings || typeof settings !== "object") {
            continue;
        }
        const steps = Math.round(Number(settings.steps));
        const cfg = Number(settings.cfg);
        const samplerName = String(settings.sampler_name ?? "").trim();
        const scheduler = String(settings.scheduler ?? "").trim();
        const denoise = Number(settings.denoise);
        if (
            !Number.isInteger(steps)
            || steps < 1
            || !Number.isFinite(cfg)
            || !samplerName
            || !scheduler
            || !Number.isFinite(denoise)
        ) continue;
        seen.add(id);
        normalized.push({
            id,
            name,
            description: String(record.description ?? ""),
            settings: {
                steps,
                cfg,
                sampler_name: samplerName,
                scheduler,
                denoise,
            },
            match: record.match && typeof record.match === "object"
                ? cloned(record.match, {})
                : {},
            builtin: Boolean(record.builtin ?? id.startsWith("builtin:")),
            overridden: Boolean(record.overridden ?? record.override_active),
            overrideActive: Boolean(record.override_active),
            overrideSettings: record.override_settings && typeof record.override_settings === "object"
                ? normalizeSettings(record.override_settings)
                : null,
            overrideDescription: record.override_description == null
                ? null
                : String(record.override_description),
            overrideUnavailableReason: String(record.override_unavailable_reason ?? ""),
        });
    }
    return normalized;
}


function editorProperty(node, create = false) {
    if (!node.properties || typeof node.properties !== "object") {
        if (!create) return null;
        node.properties = {};
    }
    let stored = node.properties[EDITOR_PROPERTY];
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
        if (!create) return null;
        stored = { version: 1 };
        node.properties[EDITOR_PROPERTY] = stored;
    }
    return stored;
}


function persistCustomDraft(node, state) {
    const stored = editorProperty(node, true);
    stored.version = 1;
    stored.custom = {
        settings: normalizeSettings(state.customDraft.settings),
        name: String(state.customDraft.name ?? ""),
        description: String(state.customDraft.description ?? ""),
        explicit: Boolean(state.customDraft.explicit),
    };
    node.graph?.change?.();
    node.setDirtyCanvas?.(true, false);
}


function restoredCustomDraft(node, fallback, initialMode) {
    const custom = editorProperty(node, false)?.custom;
    if (!custom || typeof custom !== "object") {
        return {
            settings: normalizeSettings(fallback),
            name: "",
            description: "",
            explicit: initialMode === MODE_CUSTOM,
        };
    }
    return {
        settings: normalizeSettings(custom.settings, fallback),
        name: String(custom.name ?? ""),
        description: String(custom.description ?? ""),
        explicit: Boolean(custom.explicit),
    };
}


function stateForNode(node) {
    let state = NODE_STATES.get(node);
    if (state) return state;
    const presetWidget = (Array.isArray(node?.widgets) ? node.widgets : [])
        .find((widget) => widget?.name === PRESET_WIDGET_NAME);
    const modeWidget = (Array.isArray(node?.widgets) ? node.widgets : [])
        .find((widget) => widget?.name === "mode");
    const initialSettings = settingsFromNode(node);
    const initialMode = normalizedMode(modeWidget?.value);
    state = {
        node,
        acceptedId: String(presetWidget?.value ?? ""),
        applying: false,
        bindOnSave: false,
        busy: false,
        customDraft: restoredCustomDraft(node, initialSettings, initialMode),
        disposed: false,
        hydrateGeneration: 0,
        lastExecution: null,
        lastMode: initialMode,
        libraryHydrated: false,
        mutationGeneration: 0,
        notice: null,
        panel: null,
        pendingDelete: false,
        presetDrafts: new Map(),
        records: new Map(),
        revision: null,
        seedExecutionSignature: "",
        bindings: {},
        unavailableRecords: [],
        wrappedWidgets: new WeakSet(),
        getOptionLabel(value) {
            const id = value == null ? "" : String(value);
            return state.records.get(id)?.name
                ?? (id === state.acceptedId
                    ? String(state.panel?.readWidget(PRESET_NAME_WIDGET_NAME) ?? id)
                    : id);
        },
    };
    NODE_STATES.set(node, state);
    return state;
}


function nodeType(node) {
    return String(node?.comfyClass ?? node?.type ?? "").trim();
}


function widgetValue(node, names) {
    for (const name of names) {
        const value = (node?.widgets ?? []).find(
            (widget) => String(widget?.name ?? "").toLowerCase() === name.toLowerCase(),
        )?.value;
        if (value !== undefined && value !== null && String(value).trim()) {
            return String(value).trim();
        }
    }
    return "";
}


function graphLink(graph, linkId) {
    if (linkId === null || linkId === undefined) return null;
    if (graph?.links instanceof Map) return graph.links.get(linkId) ?? graph.links.get(String(linkId)) ?? null;
    return graph?.links?.[linkId] ?? graph?.links?.[String(linkId)] ?? null;
}


function graphNode(graph, nodeId) {
    if (nodeId === null || nodeId === undefined) return null;
    return graph?.getNodeById?.(nodeId)
        ?? graph?.getNodeById?.(String(nodeId))
        ?? graph?._nodes_by_id?.[nodeId]
        ?? graph?._nodes_by_id?.[String(nodeId)]
        ?? (graph?._nodes ?? graph?.nodes ?? []).find((node) => String(node?.id) === String(nodeId))
        ?? null;
}


function originForInput(node, inputNames) {
    const wanted = new Set(inputNames.map((name) => name.toLowerCase()));
    const input = (node?.inputs ?? []).find((candidate) => (
        wanted.has(String(candidate?.name ?? "").toLowerCase())
        && candidate?.link !== null
        && candidate?.link !== undefined
    ));
    if (!input) return null;
    const link = graphLink(node.graph, input.link);
    if (!link) return null;
    const originId = Array.isArray(link) ? link[1] : link.origin_id;
    const outputIndex = Number(Array.isArray(link) ? link[2] : link.origin_slot) || 0;
    const origin = graphNode(node.graph, originId);
    return origin ? { node: origin, outputIndex } : null;
}


function fileDescriptor(kind, source, label = "") {
    const cleanSource = normalizedSource(source);
    if (!cleanSource) return null;
    const namespace = kind === "checkpoint" ? "checkpoint" : "diffusion_model";
    return {
        status: "detected",
        source: cleanSource,
        sourceKey: `${namespace}:${cleanSource.toLowerCase()}`,
        label: label || basename(cleanSource),
    };
}


function traceModelRecord(record, visited = new Set(), depth = 0) {
    const sourceNode = record?.node;
    if (!sourceNode || visited.has(sourceNode) || depth > 16) return null;
    visited.add(sourceNode);
    const type = nodeType(sourceNode).toLowerCase();
    const sourceKind = widgetValue(sourceNode, ["source_kind"]);
    if (sourceKind) {
        const outputIndex = Number(record?.outputIndex) || 0;
        const secondary = outputIndex === 3
            ? widgetValue(sourceNode, ["secondary_diffusion_name"])
            : "";
        const primary = sourceKind === "checkpoint"
            ? widgetValue(sourceNode, ["checkpoint_name", "ckpt_name"])
            : widgetValue(sourceNode, ["diffusion_name", "unet_name", "diffusion_model_name"]);
        const descriptor = fileDescriptor(
            secondary ? "diffusion" : sourceKind,
            secondary || primary,
            modelSourceName(record),
        );
        if (descriptor) return descriptor;
    }
    const checkpoint = widgetValue(sourceNode, ["ckpt_name", "checkpoint_name"]);
    if (checkpoint) {
        const descriptor = fileDescriptor("checkpoint", checkpoint, modelSourceName(record));
        if (descriptor) return descriptor;
    }
    const diffusion = widgetValue(sourceNode, ["unet_name", "diffusion_model_name"]);
    if (diffusion) {
        const descriptor = fileDescriptor("diffusion", diffusion, modelSourceName(record));
        if (descriptor) return descriptor;
    }
    const wired = originForInput(sourceNode, ["model", "model_in", "base_model", "unet", "diffusion_model"]);
    if (wired) {
        const descriptor = traceModelRecord(wired, visited, depth + 1);
        if (descriptor) return descriptor;
    }
    if (type.includes("lora")) {
        try {
            const sources = sortedModelSources(sourceNode, app);
            const resolution = resolvedModelSource(sourceNode, sources, app);
            if (resolution.record) {
                const descriptor = traceModelRecord(resolution.record, visited, depth + 1);
                if (descriptor) return descriptor;
            }
        } catch {
            // The graph may be between subgraph mounts; runtime AUTO remains authoritative.
        }
    }
    return null;
}


function resolveModelDescriptor(node) {
    const wired = originForInput(node, ["model"]);
    if (wired) {
        return traceModelRecord(wired) ?? {
            status: "pending",
            source: "",
            sourceKey: "",
            label: "Explicit MODEL wire",
        };
    }
    try {
        const sources = sortedModelSources(node, app);
        const resolution = resolvedModelSource(node, sources, app);
        if (resolution.record) {
            return traceModelRecord(resolution.record) ?? {
                status: "pending",
                source: "",
                sourceKey: "",
                label: modelSourceName(resolution.record),
            };
        }
        if (resolution.status === "ambiguous") {
            return {
                status: "ambiguous",
                source: "",
                sourceKey: "",
                label: `${resolution.candidates.length} model sources`,
            };
        }
        if (resolution.status === "missing-selection") {
            return { status: "pending", source: "", sourceKey: "", label: "Saved model source is missing" };
        }
    } catch {
        // A detached preview node has no live graph locator yet.
    }
    return { status: "missing", source: "", sourceKey: "", label: "" };
}


function bindingKeys(descriptor) {
    const sourceKey = String(descriptor?.sourceKey ?? "").trim().toLowerCase();
    if (!sourceKey) return [];
    const [namespace] = sourceKey.split(":", 1);
    const legacy = `${namespace}:${basename(descriptor.source).toLowerCase()}`;
    return legacy && legacy !== sourceKey ? [sourceKey, legacy] : [sourceKey];
}


function resolveAutoRecord(state, descriptor) {
    const records = [...state.records.values()];
    const byName = (name) => records.find(
        (record) => record.name.toLowerCase() === String(name ?? "").toLowerCase(),
    ) ?? null;
    for (const key of bindingKeys(descriptor)) {
        const boundName = Object.entries(state.bindings).find(
            ([candidate]) => String(candidate).toLowerCase() === key,
        )?.[1];
        const record = byName(boundName);
        if (record) return { record, reason: `AUTO model assignment matched ${descriptor.source}` };
    }
    const sourceCandidates = new Set([
        normalizedSource(descriptor?.source).toLowerCase(),
        basename(descriptor?.source).toLowerCase(),
        ...bindingKeys(descriptor),
    ].filter(Boolean));
    const ordered = [
        ...records.filter((record) => !record.builtin),
        ...records.filter((record) => record.builtin),
    ];
    for (const record of ordered) {
        const exact = Array.isArray(record.match?.exact_sources)
            ? record.match.exact_sources
            : [];
        if (exact.some((value) => sourceCandidates.has(normalizedSource(value).toLowerCase()))) {
            return { record, reason: `AUTO exact model matched ${descriptor.source}` };
        }
    }
    return null;
}


function preserveComboValue(widget, value) {
    if (!widget?.options || !Array.isArray(widget.options.values)) return;
    if (!widget.options.values.includes(value)) {
        widget.options.values = [...widget.options.values, value];
    }
}


function nativeWidget(node, name) {
    return (Array.isArray(node?.widgets) ? node.widgets : [])
        .find((widget) => widget?.name === name) ?? null;
}


function writeNative(node, name, value, { invokeCallback = true } = {}) {
    const widget = nativeWidget(node, name);
    if (!widget) return false;
    preserveComboValue(widget, value);
    const previous = widget.value;
    const changed = setNativeWidgetValue(widget, value, {
        node,
        canvas: app.canvas,
        invokeCallback,
    });
    if (changed) node.onWidgetChanged?.(name, value, previous, widget);
    return changed;
}


function applySettings(node, settings, state = stateForNode(node)) {
    const normalized = normalizeSettings(settings, settingsFromNode(node));
    state.applying = true;
    try {
        for (const name of SETTING_WIDGET_NAMES) {
            writeNative(node, name, normalized[name]);
        }
    } finally {
        state.applying = false;
    }
    node.setDirtyCanvas?.(true, true);
    return normalized;
}


function selectedRecord(state, node) {
    const id = String(nativeWidget(node, PRESET_WIDGET_NAME)?.value ?? state.acceptedId ?? "");
    return state.records.get(id) ?? null;
}


function presetDraft(state, record, fallback = null) {
    if (!record) return null;
    let draft = state.presetDrafts.get(record.id);
    if (!draft) {
        const inactiveOverride = record.builtin
            && record.overridden
            && !record.overrideActive
            && record.overrideSettings;
        draft = {
            settings: normalizeSettings(
                fallback ?? inactiveOverride ?? record.settings,
                record.settings,
            ),
            description: inactiveOverride
                ? String(record.overrideDescription ?? record.description)
                : record.description,
            dirty: false,
        };
        state.presetDrafts.set(record.id, draft);
    }
    return draft;
}


function recalculatePresetDirty(draft, record) {
    if (!draft || !record) return false;
    const baselineSettings = record.builtin
        && record.overridden
        && !record.overrideActive
        && record.overrideSettings
        ? record.overrideSettings
        : record.settings;
    const baselineDescription = record.builtin
        && record.overridden
        && !record.overrideActive
        && record.overrideDescription != null
        ? record.overrideDescription
        : record.description;
    draft.dirty = !sameSettings(draft.settings, baselineSettings)
        || String(draft.description) !== String(baselineDescription ?? "");
    return draft.dirty;
}


function captureActiveDraft(node, state) {
    const settings = settingsFromNode(node);
    if (state.lastMode === MODE_CUSTOM || state.lastMode === MODE_AUTO) {
        state.customDraft.settings = settings;
        if (state.lastMode === MODE_CUSTOM) state.customDraft.explicit = true;
        persistCustomDraft(node, state);
        return;
    }
    if (state.lastMode === MODE_PRESET) {
        const record = state.records.get(state.acceptedId) ?? selectedRecord(state, node);
        if (!record) return;
        const draft = presetDraft(state, record, settings);
        draft.settings = settings;
        recalculatePresetDirty(draft, record);
    }
}


function currentAutoPresentation(node, state, values = null) {
    const nativeValues = values ?? Object.fromEntries(
        (node.widgets ?? []).filter((widget) => widget?.name).map((widget) => [widget.name, widget.value]),
    );
    const descriptor = resolveModelDescriptor(node);
    const execution = state.lastExecution?.mode === MODE_AUTO ? state.lastExecution : null;
    const descriptorSourceKey = String(descriptor.sourceKey ?? "").trim().toLowerCase();
    const executionSourceKey = String(execution?.source_key ?? "").trim().toLowerCase();
    const executionMatchesSource = Boolean(execution) && (
        (descriptorSourceKey && executionSourceKey === descriptorSourceKey)
        || (!descriptorSourceKey && !executionSourceKey)
    );
    if (executionMatchesSource) {
        return {
            state: "EFFECTIVE",
            profile: String(execution.profile ?? execution.preset_name ?? "AUTO"),
            reason: String(execution.reason ?? "Resolved during execution"),
            settings: normalizeSettings(execution, nativeValues),
            descriptor,
        };
    }
    const expected = resolveAutoRecord(state, descriptor);
    if (expected) {
        return {
            state: "EXPECTED",
            profile: expected.record.name,
            reason: expected.reason,
            settings: normalizeSettings(expected.record.settings, nativeValues),
            descriptor,
        };
    }
    if (descriptor.status === "ambiguous" || descriptor.status === "pending") {
        return {
            state: "PENDING",
            profile: descriptor.label || "Model resolves when queued",
            reason: "AUTO will confirm the active model during execution",
            settings: null,
            descriptor,
        };
    }
    return {
        state: descriptor.source ? "FALLBACK" : "WAITING",
        profile: descriptor.source || "Connect a model",
        reason: descriptor.source
            ? "No reliable preset match; using the CUSTOM fallback"
            : "AUTO needs a MODEL source",
        settings: normalizeSettings(state.customDraft.settings, nativeValues),
        descriptor,
    };
}


function presentationForNode(node, state, values = null) {
    const mode = normalizedMode(values?.mode ?? nativeWidget(node, "mode")?.value);
    if (mode === MODE_AUTO) return { mode, ...currentAutoPresentation(node, state, values) };
    const settings = normalizeSettings(values ?? settingsFromNode(node));
    if (mode === MODE_CUSTOM) {
        const execution = state.lastExecution?.mode === MODE_CUSTOM ? state.lastExecution : null;
        return {
            mode,
            state: execution ? "EFFECTIVE" : "CUSTOM",
            profile: String(execution?.profile ?? "Custom settings"),
            reason: String(execution?.reason ?? "Node recipe"),
            settings: execution ? normalizeSettings(execution, settings) : settings,
            descriptor: resolveModelDescriptor(node),
        };
    }
    const record = selectedRecord(state, node);
    const draft = record ? presetDraft(state, record) : null;
    const execution = state.lastExecution?.mode === MODE_PRESET ? state.lastExecution : null;
    return {
        mode,
        state: execution ? "EFFECTIVE" : (draft?.dirty ? "EDITING" : "PRESET"),
        profile: String(execution?.profile ?? record?.name ?? nativeWidget(node, PRESET_NAME_WIDGET_NAME)?.value ?? "Stored preset"),
        reason: String(execution?.reason ?? (draft?.dirty ? "Update selected to save changes" : record?.description ?? "Stored recipe")),
        settings: execution ? normalizeSettings(execution, settings) : settings,
        descriptor: resolveModelDescriptor(node),
    };
}


function switchMode(node, state, nextMode) {
    const next = normalizedMode(nextMode);
    const previous = state.lastMode;
    if (state.applying || previous === next) return;
    captureActiveDraft(node, state);
    if (next === MODE_CUSTOM) {
        if (!state.customDraft.explicit) {
            const visible = currentAutoPresentation(node, state);
            if (visible.settings) state.customDraft.settings = normalizeSettings(visible.settings);
            state.customDraft.explicit = true;
            persistCustomDraft(node, state);
        }
        applySettings(node, state.customDraft.settings, state);
    } else if (next === MODE_PRESET) {
        const record = selectedRecord(state, node);
        if (record) {
            const draft = presetDraft(state, record);
            applySettings(node, draft.settings, state);
            writeNative(node, PRESET_NAME_WIDGET_NAME, record.name);
        }
    } else {
        applySettings(node, state.customDraft.settings, state);
    }
    state.lastMode = next;
    state.lastExecution = null;
    state.seedExecutionSignature = "";
    node.graph?.incrementVersion?.();
    state.pendingDelete = false;
    state.notice = null;
    state.panel?.sync();
}


function applyPresetRecord(node, record) {
    if (!record) return false;
    const state = stateForNode(node);
    const draft = presetDraft(state, record);
    state.applying = true;
    let changed = false;
    try {
        changed = writeNative(node, "mode", MODE_PRESET) || changed;
        changed = writeNative(node, PRESET_NAME_WIDGET_NAME, record.name) || changed;
        const before = settingsFromNode(node);
        applySettings(node, draft.settings, state);
        changed = !sameSettings(before, draft.settings) || changed;
    } finally {
        state.applying = false;
    }
    state.lastMode = MODE_PRESET;
    state.lastExecution = null;
    state.seedExecutionSignature = "";
    if (changed) {
        node.graph?.incrementVersion?.();
        node.setDirtyCanvas?.(true, true);
    }
    return changed;
}


function installPreviewPresetBridge(node) {
    if (!isCanonicalNode(node)) return false;
    const presetWidget = (Array.isArray(node.widgets) ? node.widgets : [])
        .find((widget) => widget?.name === PRESET_WIDGET_NAME);
    if (!presetWidget) return false;

    const state = stateForNode(node);

    const records = normalizedPresetRecords(presetRecordsFromNodeDefinition(node));
    if (!state.libraryHydrated) {
        state.records = new Map(records.map((record) => [record.id, record]));
    } else {
        for (const record of records) {
            if (!state.records.has(record.id)) state.records.set(record.id, record);
        }
    }
    presetWidget.options ??= {};
    presetWidget.options.getOptionLabel = state.getOptionLabel;
    const ids = [...state.records.keys()];
    const currentId = String(presetWidget.value ?? "");
    if (currentId && !ids.includes(currentId)) ids.push(currentId);
    presetWidget.options.values = ids;
    state.acceptedId = currentId;

    if (!state.wrappedWidgets.has(presetWidget)) {
        const previousCallback = presetWidget.callback;
        presetWidget.callback = function (value, ...args) {
            const requestedId = String(value ?? "");
            const record = state.records.get(requestedId);
            if (!record) {
                presetWidget.value = state.acceptedId;
                node.setDirtyCanvas?.(true, false);
                return undefined;
            }
            if (state.lastMode === MODE_PRESET) captureActiveDraft(node, state);
            const result = previousCallback?.call(this, value, ...args);
            state.acceptedId = requestedId;
            applyPresetRecord(node, record);
            state.pendingDelete = false;
            state.notice = null;
            state.panel?.sync();
            return result;
        };
        state.wrappedWidgets.add(presetWidget);
    }

    const modeWidget = nativeWidget(node, "mode");
    if (modeWidget && !state.wrappedWidgets.has(modeWidget)) {
        const previousCallback = modeWidget.callback;
        modeWidget.callback = function (value, ...args) {
            const result = previousCallback?.call(this, value, ...args);
            switchMode(node, state, value);
            return result;
        };
        state.wrappedWidgets.add(modeWidget);
    }

    for (const name of SETTING_WIDGET_NAMES) {
        const widget = nativeWidget(node, name);
        if (!widget || state.wrappedWidgets.has(widget)) continue;
        const previousCallback = widget.callback;
        widget.callback = function (value, ...args) {
            const result = previousCallback?.call(this, value, ...args);
            if (state.applying) return result;
            const mode = normalizedMode(nativeWidget(node, "mode")?.value);
            const settings = settingsFromNode(node);
            if (mode === MODE_CUSTOM || mode === MODE_AUTO) {
                state.customDraft.settings = settings;
                if (mode === MODE_CUSTOM) state.customDraft.explicit = true;
                persistCustomDraft(node, state);
            } else {
                const record = selectedRecord(state, node);
                if (record) {
                    const draft = presetDraft(state, record, settings);
                    draft.settings = settings;
                    recalculatePresetDirty(draft, record);
                }
            }
            state.pendingDelete = false;
            state.lastExecution = null;
            state.seedExecutionSignature = "";
            state.notice = null;
            state.panel?.sync();
            return result;
        };
        state.wrappedWidgets.add(widget);
    }
    node.setDirtyCanvas?.(true, false);
    return true;
}


class SamplerPresetApiError extends Error {
    constructor(message, status, payload = {}) {
        super(message);
        this.name = "SamplerPresetApiError";
        this.status = status;
        this.code = payload.code;
        this.currentRevision = payload.current_revision;
        this.preset = payload.preset ?? payload.name;
    }
}


async function requestJson(path, options = {}, fetchImpl = null) {
    let transport = fetchImpl;
    if (typeof transport !== "function") {
        try {
            const { api } = await import("/scripts/api.js");
            if (typeof api?.fetchApi === "function") transport = api.fetchApi.bind(api);
        } catch { /* The frontend test harness uses the browser fetch fallback. */ }
    }
    if (typeof transport !== "function") transport = globalThis.fetch?.bind(globalThis);
    if (typeof transport !== "function") {
        throw new SamplerPresetApiError("Browser fetch API is unavailable.", 0);
    }
    const requestOptions = { cache: "no-store", ...options };
    if (requestOptions.body && !requestOptions.headers) {
        requestOptions.headers = { "Content-Type": "application/json" };
    }
    const response = await transport(path, requestOptions);
    let payload = {};
    try { payload = await response.json(); } catch { payload = {}; }
    if (!response.ok) {
        throw new SamplerPresetApiError(
            payload.error || `Sampler preset request failed with HTTP ${response.status}.`,
            response.status,
            payload,
        );
    }
    return payload;
}


function currentConcretePlaceholder(node, state) {
    const id = String(nativeWidget(node, PRESET_WIDGET_NAME)?.value ?? "").trim();
    if (!id || state.records.has(id)) return null;
    return {
        id,
        name: String(nativeWidget(node, PRESET_NAME_WIDGET_NAME)?.value ?? id),
        description: "Stored workflow snapshot",
        settings: settingsFromNode(node),
        match: {},
        builtin: id.startsWith("builtin:"),
        overridden: false,
        overrideActive: false,
        overrideSettings: null,
        overrideDescription: null,
        overrideUnavailableReason: "",
        missing: true,
    };
}


function applyLibrarySnapshot(node, state, snapshot) {
    const records = normalizedPresetRecords(snapshot?.presets);
    const next = new Map(records.map((record) => [record.id, record]));
    const placeholder = currentConcretePlaceholder(node, { ...state, records: next });
    if (placeholder) next.set(placeholder.id, placeholder);
    state.records = next;
    state.libraryHydrated = true;
    state.unavailableRecords = normalizedPresetRecords(snapshot?.unavailable_presets);
    state.bindings = snapshot?.bindings && typeof snapshot.bindings === "object"
        ? { ...snapshot.bindings }
        : {};
    if (typeof snapshot?.revision === "string") state.revision = snapshot.revision;
    const presetWidget = nativeWidget(node, PRESET_WIDGET_NAME);
    if (presetWidget) {
        presetWidget.options ??= {};
        presetWidget.options.values = [...state.records.keys()];
        presetWidget.options.getOptionLabel = state.getOptionLabel;
        const currentId = String(presetWidget.value ?? "");
        if (currentId && !presetWidget.options.values.includes(currentId)) {
            presetWidget.options.values.push(currentId);
        }
        state.acceptedId = currentId;
    }
    for (const [id, draft] of [...state.presetDrafts]) {
        const record = state.records.get(id);
        if (!record) continue;
        if (!draft.dirty) {
            state.presetDrafts.delete(id);
            presetDraft(state, record);
        } else {
            recalculatePresetDirty(draft, record);
        }
    }
    state.panel?.sync();
    return records;
}


async function hydrateLibrary(node, state, { preserveNotice = false } = {}) {
    const generation = ++state.hydrateGeneration;
    try {
        const snapshot = await requestJson(API_BASE);
        if (generation !== state.hydrateGeneration) return false;
        applyLibrarySnapshot(node, state, snapshot);
        if (!preserveNotice) state.notice = null;
        state.panel?.sync();
        return true;
    } catch (error) {
        if (generation !== state.hydrateGeneration) return false;
        state.notice = {
            text: error.message || "Could not load sampler presets.",
            tone: "error",
        };
        state.panel?.sync();
        return false;
    }
}


function setSelectedRecord(node, state, record) {
    if (!record) return false;
    const presetWidget = nativeWidget(node, PRESET_WIDGET_NAME);
    if (presetWidget) {
        preserveComboValue(presetWidget, record.id);
        const previous = presetWidget.value;
        setNativeWidgetValue(presetWidget, record.id, {
            node,
            canvas: app.canvas,
            invokeCallback: false,
        });
        if (!Object.is(previous, record.id)) {
            node.onWidgetChanged?.(PRESET_WIDGET_NAME, record.id, previous, presetWidget);
        }
    }
    state.acceptedId = record.id;
    applyPresetRecord(node, record);
    return true;
}


function selectedAfterMutation(state, result, fallback = null) {
    const recordId = String(result?.record?.id ?? "");
    if (recordId && state.records.has(recordId)) return state.records.get(recordId);
    const selected = String(result?.selected ?? "");
    if (selected) {
        const byId = state.records.get(selected);
        if (byId) return byId;
        const byName = [...state.records.values()].find((record) => record.name === selected);
        if (byName) return byName;
    }
    return fallback ?? [...state.records.values()][0] ?? null;
}


async function handleMutationError(node, state, error, verb) {
    if (error?.code === "stale_revision") {
        state.notice = { text: "Preset library changed. Refreshing…", tone: "warning" };
        state.panel?.sync();
        if (await hydrateLibrary(node, state, { preserveNotice: true })) {
            state.notice = { text: `Library refreshed. Try ${verb} again.`, tone: "error" };
        }
    } else if (error?.code === "preset_exists") {
        state.notice = {
            text: `“${error.preset || state.customDraft.name}” already exists.`,
            tone: "error",
        };
    } else {
        state.notice = { text: error?.message || `Could not ${verb} preset.`, tone: "error" };
    }
}


async function savePreset(node, state, overwrite) {
    if (state.busy) return false;
    const mode = normalizedMode(nativeWidget(node, "mode")?.value);
    const record = selectedRecord(state, node);
    if (overwrite && (mode !== MODE_PRESET || !record)) return false;
    if (!overwrite && mode !== MODE_CUSTOM) return false;
    const name = overwrite ? record.name : String(state.customDraft.name ?? "").trim();
    if (!name) {
        state.notice = { text: "Enter a preset name first.", tone: "error" };
        state.panel?.sync();
        return false;
    }
    const draft = overwrite ? presetDraft(state, record) : null;
    const settings = overwrite
        ? normalizeSettings(draft.settings, record.settings)
        : normalizeSettings(state.customDraft.settings, settingsFromNode(node));
    const description = overwrite ? draft.description : state.customDraft.description;
    const descriptor = resolveModelDescriptor(node);
    const bindSource = state.bindOnSave && descriptor.sourceKey ? descriptor.sourceKey : null;
    const generation = ++state.mutationGeneration;
    state.hydrateGeneration += 1;
    state.busy = true;
    state.pendingDelete = false;
    state.notice = null;
    state.panel?.sync();
    try {
        const result = await requestJson(API_BASE, {
            method: "POST",
            body: JSON.stringify({
                name,
                preset_id: overwrite ? record.id : null,
                description: String(description ?? "").trim(),
                settings,
                match: overwrite ? (record.match ?? {}) : {},
                overwrite,
                expected_revision: state.revision,
                bind_source: bindSource,
            }),
        });
        if (generation !== state.mutationGeneration) return false;
        applyLibrarySnapshot(node, state, result);
        const saved = selectedAfterMutation(state, result);
        if (saved) {
            state.presetDrafts.delete(saved.id);
            setSelectedRecord(node, state, saved);
        }
        state.bindOnSave = false;
        state.notice = {
            text: bindSource
                ? `${overwrite ? "Updated" : "Saved"} preset and assigned it to ${descriptor.source}.`
                : (overwrite ? "Updated selected preset." : "Saved new preset."),
            tone: "success",
        };
        return true;
    } catch (error) {
        if (generation !== state.mutationGeneration) return false;
        await handleMutationError(node, state, error, "saving");
        return false;
    } finally {
        if (generation === state.mutationGeneration) {
            state.busy = false;
            state.panel?.sync();
        }
    }
}


function revertSelectedPresetDraft(node, state = stateForNode(node)) {
    if (state.busy || normalizedMode(nativeWidget(node, "mode")?.value) !== MODE_PRESET) {
        return false;
    }
    const record = selectedRecord(state, node);
    const draft = record ? presetDraft(state, record) : null;
    if (!record || !draft || !recalculatePresetDirty(draft, record)) return false;
    const inactiveOverride = record.builtin
        && record.overridden
        && !record.overrideActive
        && record.overrideSettings;
    const savedDraft = {
        settings: normalizeSettings(inactiveOverride ?? record.settings, record.settings),
        description: inactiveOverride
            ? String(record.overrideDescription ?? record.description ?? "")
            : String(record.description ?? ""),
        dirty: false,
    };
    state.presetDrafts.set(record.id, savedDraft);
    applySettings(node, savedDraft.settings, state);
    if (state.editor?.descriptionInput) {
        state.editor.descriptionInput.value = savedDraft.description;
    }
    state.pendingDelete = false;
    state.lastExecution = null;
    state.seedExecutionSignature = "";
    state.notice = { text: "Reverted unsaved changes.", tone: "success" };
    node.graph?.incrementVersion?.();
    state.panel?.sync();
    return true;
}


async function deleteSelectedPreset(node, state) {
    if (state.busy) return false;
    const record = selectedRecord(state, node);
    const canDeleteOrReset = normalizedMode(nativeWidget(node, "mode")?.value) === MODE_PRESET
        && record
        && (!record.builtin || record.overridden);
    if (!canDeleteOrReset) return false;
    if (!state.pendingDelete) {
        state.pendingDelete = true;
        state.notice = {
            text: record.builtin
                ? `Press Reset again to restore “${record.name}” defaults.`
                : `Press Delete again to remove “${record.name}”.`,
            tone: "warning",
        };
        state.panel?.sync();
        return false;
    }
    const generation = ++state.mutationGeneration;
    state.hydrateGeneration += 1;
    state.busy = true;
    state.panel?.sync();
    try {
        const result = await requestJson(API_BASE, {
            method: "DELETE",
            body: JSON.stringify({
                name: record.name,
                preset_id: record.id,
                expected_revision: state.revision,
            }),
        });
        if (generation !== state.mutationGeneration) return false;
        state.pendingDelete = false;
        state.presetDrafts.delete(record.id);
        applyLibrarySnapshot(node, state, result);
        if (result.reset) {
            const resetRecord = normalizedPresetRecords([result.record])[0]
                ?? state.records.get(record.id)
                ?? null;
            if (resetRecord) {
                state.records.set(resetRecord.id, resetRecord);
                state.presetDrafts.set(resetRecord.id, {
                    settings: normalizeSettings(resetRecord.settings),
                    description: String(resetRecord.description ?? ""),
                    dirty: false,
                });
                setSelectedRecord(node, state, resetRecord);
            }
        } else {
            const next = selectedAfterMutation(state, result, state.records.get(record.id));
            if (next) {
                state.presetDrafts.set(next.id, {
                    settings: normalizeSettings(next.settings),
                    description: String(next.description ?? ""),
                    dirty: false,
                });
                setSelectedRecord(node, state, next);
            }
        }
        state.notice = {
            text: result.reset
                ? `Restored ${result.reset} defaults.`
                : `Deleted ${result.deleted || record.name}.`,
            tone: "success",
        };
        return true;
    } catch (error) {
        if (generation !== state.mutationGeneration) return false;
        state.pendingDelete = false;
        await handleMutationError(node, state, error, "deleting");
        return false;
    } finally {
        if (generation === state.mutationGeneration) {
            state.busy = false;
            state.panel?.sync();
        }
    }
}


function executionPayload(output) {
    if (!output || typeof output !== "object" || Array.isArray(output)) return {};
    const ui = output.ui;
    return ui && typeof ui === "object" && !Array.isArray(ui) ? ui : output;
}


function firstOutputValue(output, name) {
    const value = executionPayload(output)?.[name];
    return Array.isArray(value) ? value[0] : value;
}


function acceptExecution(state, output) {
    if (!state?.panel || state.panel.disposed || state.disposed || !ACTIVE_STATES.has(state)) {
        return false;
    }
    const effective = firstOutputValue(output, "sampler_studio_effective");
    if (!effective || typeof effective !== "object" || Array.isArray(effective)) return false;
    const clonedEffective = cloned(effective, null);
    if (!clonedEffective || typeof clonedEffective !== "object") return false;
    const reportedSeed = firstOutputValue(output, "sampler_studio_seed");
    const reportedSource = firstOutputValue(output, "sampler_studio_seed_source");
    clonedEffective.seed = parseV3Seed(reportedSeed ?? clonedEffective.seed ?? clonedEffective.actual_seed);
    if (reportedSource !== null && reportedSource !== undefined && reportedSource !== "") {
        clonedEffective.seed_source = String(reportedSource);
    }
    state.lastExecution = clonedEffective;
    const connection = seedConnection(state.node);
    const localSeed = normalizedLocalSeed(nativeWidget(state.node, "seed_value")?.value, null);
    const localMode = normalizedSeedMode(seedControlWidget(state.node)?.value);
    state.seedExecutionSignature = seedConnectionSignature(connection, localSeed, localMode);
    storeV3LastSeed(state.node, clonedEffective.seed, {
        signature: state.seedExecutionSignature,
        source: clonedEffective.seed_source,
    });
    state.panel?.sync();
    return true;
}


function installExecutionHook(node, state) {
    if (!state.executionInstalled) {
        const previous = node.onExecuted;
        state.executionWrapper = function (output, ...args) {
            const result = previous?.call(this, output, ...args);
            // Current Comfy dispatch may resolve a bare leaf id against the tab
            // visible at event time.  During a queued run only the state captured
            // for that prompt may accept this unscoped direct callback.
            if (directExecutionStateAllowed(state)) acceptExecution(state, output);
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
            state.seedExecutionSignature = "";
            state.panel?.sync();
            return result;
        };
        node.onConnectionsChange = state.connectionWrapper;
        state.connectionInstalled = true;
    }
}


function appendEditorField(parent, labelText, control) {
    const field = element("label", "awiw-v3-panel__field awiw-v3-panel__field--wide");
    const label = element("span", "awiw-v3-panel__label-row");
    label.append(element("span", "awiw-v3-panel__label", labelText));
    field.append(label, control);
    parent.append(field);
    return field;
}


function installSamplerFeatureUI(node, panel) {
    const state = stateForNode(node);
    if (state.featurePanel === panel) return state;
    state.panel = panel;
    state.disposed = false;
    ACTIVE_STATES.add(state);
    installExecutionHook(node, state);

    const section = createV3PanelSection({
        title: "Preset library",
        note: "AUTO reads · PRESET updates · CUSTOM saves new",
        className: "awiw-sampler-v3-library-section",
        columns: 1,
    });
    const nameInput = element("input");
    nameInput.type = "text";
    nameInput.maxLength = 80;
    nameInput.placeholder = "e.g. My balanced recipe";
    const descriptionInput = element("textarea");
    descriptionInput.maxLength = 400;
    descriptionInput.placeholder = "Optional notes about this recipe";
    const nameField = appendEditorField(section.body, "Preset name", nameInput);
    appendEditorField(section.body, "Description", descriptionInput);

    const bindingField = element("label", "awiw-v3-panel__field awiw-v3-panel__field--wide");
    const bindingLabel = element("span", "awiw-v3-panel__label-row");
    bindingLabel.append(element("span", "awiw-v3-panel__label", "AUTO model match"));
    const bindingToggle = element("span", "awiw-v3-panel__toggle");
    const bindingCopy = element("span", "", "Assign this preset to the detected model when saved");
    const bindingInput = element("input");
    bindingInput.type = "checkbox";
    bindingToggle.append(bindingCopy, bindingInput);
    bindingField.append(bindingLabel, bindingToggle);
    section.body.append(bindingField);

    const notice = createV3PanelNotice();
    const actions = createV3PanelActions();
    const deleteButton = actions.add("delete", "Delete", () => deleteSelectedPreset(node, state), {
        emphasis: "danger",
    });
    const revertButton = actions.add("revert", "Revert changes", () => revertSelectedPresetDraft(node, state));
    const updateButton = actions.add("update", "Update selected", () => savePreset(node, state, true), {
        emphasis: "primary",
    });
    const saveButton = actions.add("save", "Save new", () => savePreset(node, state, false), {
        emphasis: "primary",
    });
    section.root.append(notice.root, actions.root);
    panel.appendConfigure(section.root);

    nameInput.addEventListener("input", () => {
        if (nameInput.disabled) return;
        state.customDraft.name = String(nameInput.value ?? "");
        persistCustomDraft(node, state);
        state.notice = null;
        panel.sync();
    });
    descriptionInput.addEventListener("input", () => {
        if (descriptionInput.disabled) return;
        const mode = normalizedMode(panel.readWidget("mode"));
        if (mode === MODE_PRESET) {
            const record = selectedRecord(state, node);
            if (record) {
                const draft = presetDraft(state, record);
                draft.description = String(descriptionInput.value ?? "");
                recalculatePresetDirty(draft, record);
            }
        } else {
            state.customDraft.description = String(descriptionInput.value ?? "");
            persistCustomDraft(node, state);
        }
        state.pendingDelete = false;
        state.notice = null;
        panel.sync();
    });
    bindingInput.addEventListener("change", () => {
        if (bindingInput.disabled) return;
        state.bindOnSave = Boolean(bindingInput.checked);
        panel.sync();
    });

    panel.addSyncHook((values) => {
        const mode = normalizedMode(values.mode);
        const record = selectedRecord(state, node);
        const draft = mode === MODE_PRESET && record ? presetDraft(state, record) : null;
        const desiredName = mode === MODE_PRESET ? (record?.name ?? "") : state.customDraft.name;
        const desiredDescription = mode === MODE_PRESET
            ? (draft?.description ?? record?.description ?? "")
            : state.customDraft.description;
        if (globalThis.document.activeElement !== nameInput) nameInput.value = desiredName;
        if (globalThis.document.activeElement !== descriptionInput) {
            descriptionInput.value = desiredDescription;
        }
        nameInput.disabled = state.busy || mode !== MODE_CUSTOM;
        nameField.dataset.readonly = String(mode !== MODE_CUSTOM);
        descriptionInput.disabled = state.busy
            || mode === MODE_AUTO
            || (mode === MODE_PRESET && !record);

        const presentation = presentationForNode(node, state, values);
        const descriptor = presentation.descriptor;
        bindingInput.checked = state.bindOnSave;
        bindingField.hidden = mode !== MODE_CUSTOM;
        bindingInput.disabled = state.busy || mode !== MODE_CUSTOM || !descriptor.sourceKey;
        bindingField.dataset.readonly = String(mode !== MODE_CUSTOM || !descriptor.sourceKey);
        bindingCopy.textContent = descriptor.sourceKey
            ? `Assign on save to ${descriptor.source}`
            : "Run or connect an exact model before assigning";

        const canUpdate = mode === MODE_PRESET && record && draft?.dirty;
        const canDeleteOrReset = mode === MODE_PRESET
            && record
            && (!record.builtin || record.overridden);
        updateButton.hidden = mode !== MODE_PRESET;
        updateButton.disabled = state.busy || !canUpdate;
        revertButton.hidden = mode !== MODE_PRESET;
        revertButton.disabled = state.busy || !canUpdate;
        deleteButton.hidden = mode !== MODE_PRESET;
        deleteButton.disabled = state.busy || !canDeleteOrReset;
        deleteButton.textContent = record?.builtin
            ? (state.pendingDelete ? "Reset now" : "Reset defaults")
            : (state.pendingDelete ? "Delete now" : "Delete");
        saveButton.hidden = mode !== MODE_CUSTOM;
        saveButton.disabled = state.busy || !String(state.customDraft.name ?? "").trim();

        if (state.notice) notice.set(state.notice.text, state.notice.tone);
        else if (mode === MODE_PRESET && record?.builtin) {
            notice.set(
                record.overridden
                    ? "Built-in customization is active · Reset defaults restores the official recipe."
                    : "Built-in recipe · edit values, then choose Update selected.",
                "info",
            );
        } else notice.clear();
    });
    const selectionHandler = (event) => {
        if (event?.detail?.node !== node) return;
        state.lastExecution = null;
        state.seedExecutionSignature = "";
        panel.sync();
    };
    const seedSourceChangeHandler = () => panel.sync();
    globalThis.addEventListener?.(WIRELESS_SELECTION_CHANGE_EVENT, selectionHandler);
    globalThis.addEventListener?.(V3_SEED_SOURCE_CHANGE_EVENT, seedSourceChangeHandler);
    panel.addDisposeHook(() => {
        globalThis.removeEventListener?.(WIRELESS_SELECTION_CHANGE_EVENT, selectionHandler);
        globalThis.removeEventListener?.(V3_SEED_SOURCE_CHANGE_EVENT, seedSourceChangeHandler);
        ACTIVE_STATES.delete(state);
        if (state.panel === panel) state.panel = null;
        state.disposed = true;
    });
    state.featurePanel = panel;
    state.editor = {
        actions,
        bindingField,
        bindingInput,
        deleteButton,
        descriptionInput,
        nameInput,
        notice,
        revertButton,
        saveButton,
        section,
        updateButton,
    };
    hydrateLibrary(node, state);
    return state;
}


function installPreviewPanel(node) {
    if (!isCanonicalNode(node)) return null;
    if (typeof globalThis.document?.createElement !== "function") return null;
    if (typeof node.addDOMWidget !== "function") return null;
    installStyles();
    const state = stateForNode(node);
    const existingPanel = state.panel;
    if (
        existingPanel
        && !existingPanel.disposed
        && state.featurePanel === existingPanel
        && Array.isArray(node.widgets)
        && node.widgets.includes(existingPanel.domWidget)
    ) {
        // Comfy calls both nodeCreated and loadedGraphNode for restored nodes.
        // Reusing the mounted panel must happen before creating compact DOM;
        // otherwise state.seedView points at a detached second view while the
        // first view remains visible and LAST SEED appears frozen.
        node._samplerStudioController = {
            effectivePresentation: () => presentationForNode(node, state),
            panel: existingPanel,
        };
        existingPanel.sync();
        return existingPanel;
    }
    const seedView = createSamplerSeedView(node, state);
    state.seedView = seedView;
    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "Sampler Studio",
        subtitle: "One recipe. Predictable sampling.",
        identity: "sampler",
        configurePresentation: "integrated",
        status: (values) => presentationForNode(node, state, values).state,
        primaryFields: [
            {
                name: "mode",
                label: "Mode",
                kind: "segmented",
                hideLabel: true,
                optionLabel: (value) => String(value ?? "").toUpperCase(),
                disabled: () => state.busy,
            },
            {
                name: PRESET_WIDGET_NAME,
                label: "Preset library",
                hideLabel: true,
                visible: (values) => normalizedMode(values.mode) === MODE_PRESET,
                disabled: () => state.busy,
                values: () => [...state.records.keys()],
                optionLabel: (value) => state.getOptionLabel(value),
            },
        ],
        overview: (values) => {
            const presentation = presentationForNode(node, state, values);
            const settings = presentation.settings;
            return {
            eyebrow: `${String(values.mode || "sampling").toUpperCase()} · ${presentation.state}`,
            badge: values.preview_enabled ? "PREVIEW" : "OUTPUT",
            title: settings
                ? `${settings.steps ?? "—"} steps · CFG ${settings.cfg ?? "—"}`
                : presentation.profile,
            meta: [
                settings
                    ? `${settings.sampler_name || "sampler"} · ${settings.scheduler || "scheduler"}`
                    : presentation.reason,
                settings ? `DENOISE ${settings.denoise ?? "—"}` : "",
                presentation.profile,
            ],
        };},
        compactBlocks: [
            { root: seedView.root, sync: () => syncSamplerSeedView(node, state) },
        ],
        configureLabel: (values) => {
            const presentation = presentationForNode(node, state, values);
            return `configure · ${values.mode || "auto"} · ${presentation.state.toLowerCase()}`;
        },
        sections: [
            {
                title: "Sampling",
                note: "AUTO is read-only; PRESET and CUSTOM edit the serialized native recipe",
                className: "awiw-sampler-v3-sampling-section",
                columns: 6,
                fields: [
                    {
                        name: "steps", label: "Steps", wide: false, span: 2,
                        readonly: (values) => normalizedMode(values.mode) === MODE_AUTO || state.busy,
                    },
                    {
                        name: "cfg", label: "CFG", wide: false, span: 2,
                        readonly: (values) => normalizedMode(values.mode) === MODE_AUTO || state.busy,
                    },
                    {
                        name: "denoise", label: "Denoise", wide: false, span: 2,
                        readonly: (values) => normalizedMode(values.mode) === MODE_AUTO || state.busy,
                    },
                    {
                        name: "sampler_name", label: "Sampler", wide: false, span: 3,
                        readonly: (values) => normalizedMode(values.mode) === MODE_AUTO || state.busy,
                    },
                    {
                        name: "scheduler", label: "Scheduler", wide: false, span: 3,
                        readonly: (values) => normalizedMode(values.mode) === MODE_AUTO || state.busy,
                    },
                ],
            },
        ],
    });
    if (panel) {
        node._samplerStudioController = {
            effectivePresentation: () => presentationForNode(node, state),
            panel,
        };
        panel.addDisposeHook(() => {
            if (node._samplerStudioController?.panel === panel) {
                delete node._samplerStudioController;
            }
        });
        panel.root.classList.add("awiw-sampler-v3-panel");
        const previewButton = element("button", "awiw-sampler-v3-preview", "PREVIEW ON");
        previewButton.type = "button";
        previewButton.title = "Show intermediate latent frames without changing the sampling result";
        previewButton.addEventListener("click", () => {
            if (previewButton.disabled) return;
            panel.writeWidget("preview_enabled", !Boolean(panel.readWidget("preview_enabled")));
        });
        panel.header.setActions(previewButton);
        panel.addSyncHook((values) => {
            const enabled = Boolean(values.preview_enabled);
            previewButton.textContent = enabled ? "PREVIEW ON" : "PREVIEW OFF";
            previewButton.disabled = state.busy;
            previewButton.classList.toggle("is-active", enabled);
            previewButton.setAttribute?.("aria-pressed", String(enabled));
        });
        state.previewButton = previewButton;
        installSamplerFeatureUI(node, panel);
        panel.sync();
    }
    return panel;
}


function restoreSerializedPresetId(node, serializedNode) {
    if (!isCanonicalNode(node) || !Array.isArray(serializedNode?.widgets_values)) {
        return false;
    }
    const presetIndex = (Array.isArray(node.widgets) ? node.widgets : [])
        .findIndex((widget) => widget?.name === PRESET_WIDGET_NAME);
    if (presetIndex < 0) return false;
    const savedId = serializedNode.widgets_values[presetIndex];
    if (typeof savedId !== "string" || !savedId) return false;
    const presetWidget = node.widgets[presetIndex];
    presetWidget.options ??= {};
    preserveComboValue(presetWidget, savedId);
    presetWidget.value = savedId;
    installPreviewPresetBridge(node);
    return true;
}


function installConfigureRestore(nodeType, nodeData) {
    if (nodeData?.name !== NODE_ID || !nodeType?.prototype) return false;
    if (CONFIGURE_WRAPPED_NODE_TYPES.has(nodeType)) return true;
    const previous = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function (serializedNode, ...args) {
        const result = previous?.call(this, serializedNode, ...args);
        restoreSerializedPresetId(this, serializedNode);
        const state = stateForNode(this);
        const settings = settingsFromNode(this);
        state.lastMode = normalizedMode(nativeWidget(this, "mode")?.value);
        state.customDraft = restoredCustomDraft(this, settings, state.lastMode);
        if (state.lastMode === MODE_PRESET) {
            const record = selectedRecord(state, this);
            if (record) {
                const draft = presetDraft(state, record, settings);
                draft.settings = settings;
                recalculatePresetDirty(draft, record);
            }
        }
        state.panel?.sync();
        return result;
    };
    CONFIGURE_WRAPPED_NODE_TYPES.add(nodeType);
    return true;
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


function buildExecutionContext(graph = app.graph ?? null, includedLocators = null) {
    const rootGraph = graph?.rootGraph ?? graph;
    const states = new Map();
    const statesByLeaf = new Map();
    for (const record of indexLiveGraph(rootGraph)) {
        const state = NODE_STATES.get(record.node);
        if (!state || !state.panel || state.panel.disposed || state.disposed || !ACTIVE_STATES.has(state)) {
            continue;
        }
        const locator = String(record.locator ?? record.node?.id ?? "");
        if (!locator) continue;
        states.set(locator, state);
        const leaf = locatorLeaf(locator);
        const matches = statesByLeaf.get(leaf) ?? [];
        if (!matches.includes(state)) matches.push(state);
        statesByLeaf.set(leaf, matches);
    }
    if (!states.size) {
        for (const state of ACTIVE_STATES) {
            if (!state.panel || state.panel.disposed || state.disposed) continue;
            if (graph && state.node?.graph !== graph) continue;
            const locator = String(state.node?.id ?? "");
            if (!locator) continue;
            states.set(locator, state);
            statesByLeaf.set(locatorLeaf(locator), [state]);
        }
    }
    if (includedLocators instanceof Set) {
        for (const locator of [...states.keys()]) {
            if (!includedLocators.has(locator)) states.delete(locator);
        }
        statesByLeaf.clear();
        for (const [locator, state] of states) {
            const leaf = locatorLeaf(locator);
            const matches = statesByLeaf.get(leaf) ?? [];
            if (!matches.includes(state)) matches.push(state);
            statesByLeaf.set(leaf, matches);
        }
    }
    return {
        graph,
        rootGraph,
        states,
        statesByLeaf,
        promptId: null,
        key: null,
        started: false,
    };
}


function includedSamplerLocators(queueArgs) {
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
    const ids = new Set();
    const jobs = [...running, ...pending];
    for (const job of jobs) {
        const promptId = queueJobPromptId(job);
        if (promptId !== null) ids.add(promptId);
    }
    return {
        ids,
        // Comfy's installed getQueue endpoint returns at most 200 entries and
        // drops pagination metadata.  At the boundary, absence cannot prove
        // cancellation because the desired job may live on the next page.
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
        const includedLocators = includedSamplerLocators(args);
        if (includedLocators instanceof Set && !includedLocators.size) {
            return previous.apply(this, args);
        }
        const context = buildExecutionContext(app.graph ?? null, includedLocators);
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
        // Older Comfy event streams may omit prompt_id on execution_start.
        // With multiple queue-time contexts, guessing would bind the run to
        // the wrong workflow tab.  The first later prompt-scoped lifecycle
        // event promotes its exact bound context instead.
        promptlessExecutionStartPending = true;
        return;
    }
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


function stateForExecutionEvent(event) {
    const detail = event?.detail;
    const references = [detail?.display_node, detail?.node];
    if (["string", "number"].includes(typeof detail)) references.push(detail);
    const promptId = executionPromptId(event);
    const context = executionContextForEvent(event);
    const executionIsScoped = Boolean(context)
        || promptId !== null
        || startedExecutionContexts().length > 0
        || PENDING_QUEUE_CONTEXTS.length > 0
        || promptlessExecutionStartPending;

    // Resolve exact object identities and full subgraph locators across every
    // reference before considering any leaf-id fallback.  Comfy may emit both
    // `display_node: 10` and `node: "10:20"`; resolving the first reference's
    // leaf immediately can steal the event from the later authoritative
    // locator when another subgraph happens to contain leaf 10.
    for (const reference of references) {
        if (reference === null || reference === undefined) continue;
        if (reference && typeof reference === "object") {
            const exact = [...(context?.states?.values?.() ?? [])]
                .find((state) => state.node === reference);
            if (exact) return exact;
            if (!context) {
                const activeExact = [...ACTIVE_STATES].filter((state) => (
                    state.panel
                    && !state.panel.disposed
                    && !state.disposed
                    && state.node === reference
                ));
                if (activeExact.length === 1) return activeExact[0];
            }
        }
        const locator = String(reference && typeof reference === "object" ? reference.id : reference);
        const direct = context?.states?.get(locator);
        if (direct) return direct;
    }
    for (const reference of references) {
        if (reference === null || reference === undefined) continue;
        const locator = String(reference && typeof reference === "object" ? reference.id : reference);
        const leafMatches = context?.statesByLeaf?.get(locatorLeaf(locator)) ?? [];
        if (leafMatches.length === 1) return leafMatches[0];
    }
    // A captured run belongs to the graph that was active when it was queued.
    // Never fall through to another workflow tab that reuses the same numeric id.
    if (executionIsScoped) return null;
    return uniquelyMatchedExecutionItem(
        event,
        [...ACTIVE_STATES].filter((candidate) => candidate.panel && !candidate.disposed),
        app,
        (candidate) => candidate.node,
    );
}


function directExecutionStateAllowed(state) {
    const started = startedExecutionContexts();
    if (started.length || PENDING_QUEUE_CONTEXTS.length || promptlessExecutionStartPending) {
        return false;
    }
    if (!state?.node) return false;
    const leaf = locatorLeaf(String(state.node.id ?? ""));
    const matches = [...ACTIVE_STATES].filter((candidate) => (
        candidate.panel
        && !candidate.panel.disposed
        && !candidate.disposed
        && locatorLeaf(String(candidate.node?.id ?? "")) === leaf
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


api.addEventListener("executed", (event) => {
    const state = stateForExecutionEvent(event);
    if (state) acceptExecution(state, event?.detail?.output ?? {});
});


for (const eventName of ["execution_error", "execution_interrupted", "execution_success"]) {
    api.addEventListener(eventName, finishExecutionContext);
}


for (const eventName of ["reconnecting", "reconnected"]) {
    api.addEventListener(eventName, clearExecutionContexts);
}


app.registerExtension({
    name: EXTENSION_NAME,

    beforeRegisterNodeDef(nodeType, nodeData) {
        installConfigureRestore(nodeType, nodeData);
    },

    nodeCreated(node) {
        installPreviewPresetBridge(node);
        installPreviewPanel(node);
    },

    loadedGraphNode(node) {
        installPreviewPresetBridge(node);
        installPreviewPanel(node);
    },
});


export {
    API_BASE,
    EDITOR_PROPERTY,
    NODE_ID,
    PRESET_NAME_WIDGET_NAME,
    PRESET_WIDGET_NAME,
    SETTING_WIDGET_NAMES,
    applyPresetRecord,
    applyLibrarySnapshot,
    deleteSelectedPreset,
    hydrateLibrary,
    installConfigureRestore,
    installPreviewPanel,
    installPreviewPresetBridge,
    installSamplerFeatureUI,
    normalizeSettings,
    normalizedPresetRecords,
    presetRecordsFromNodeDefinition,
    presentationForNode,
    requestJson,
    revertSelectedPresetDraft,
    restoreSerializedPresetId,
    savePreset,
    stateForNode,
};

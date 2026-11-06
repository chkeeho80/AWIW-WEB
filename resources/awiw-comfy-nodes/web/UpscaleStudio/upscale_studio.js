import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { element, installStyleOnce } from "../_awiw_core/dom.js";
import {
    mountV3Panel,
    refreshV3PanelLifecycle,
} from "../_awiw_core/v3_panel.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";
import {
    createV3ImageSourcePicker,
    prioritizedImageAuto,
    v3ImageSourcePresentation,
} from "../_awiw_core/v3_image_source.js";
import {
    IMAGE_REFINER_NODE_IDS,
    VAE_DECODE_NODE_IDS,
} from "../_awiw_core/wireless_autolink.js";
import { WIRELESS_SELECTION_CHANGE_EVENT } from "../_awiw_core/wireless_selection.js";
import { uniquelyMatchedExecutionItem } from "../_awiw_core/v3_execution.js";
import { exposeSubgraphControl } from "../_awiw_core/subgraph_controls.js";
import {
    createV3SeedStatusView,
    normalizedV3Seed,
    readV3LastSeed,
    resolveV3SeedSource,
    storeV3LastSeed,
    syncV3SeedStatusView,
    V3_SEED_SOURCE_CHANGE_EVENT,
    v3SeedSourceLabel,
    v3SeedSourceMode,
    v3SeedSourceSignature,
} from "../_awiw_core/v3_seed.js";


const NODE_ID = "Anythingwhatiwant_UpscaleStudio";
const EXTENSION_NAME = "Anythingwhatiwant.UpscaleStudio";
const STYLE_ID = "anythingwhatiwant-upscale-studio-style";
const RESELECT_REQUIRED_PROPERTY = "awiw_upscale_studio_reselect_required";
const REMOVED_EXTERNAL_MODEL = "External SeedVR2 removed - select a native model and VAE";
const RESELECT_MESSAGE = "External SeedVR2 support was removed. Select an installed native diffusion model and VAE before running this workflow.";
const SETTING_NAMES = new Set([
    "core_model", "core_vae",
    "scale_mode", "custom_scale", "max_edge", "steps", "cfg",
    "sampler_name", "scheduler", "color_correction", "tile_size",
    "tile_overlap", "seed_value", "video_chunk_frames", "engine", "rtx_quality", "rtx_strength",
]);
const AUTO_IMAGE_SOURCE = prioritizedImageAuto([
    IMAGE_REFINER_NODE_IDS,
    VAE_DECODE_NODE_IDS,
]);
const SUBGRAPH_CONTROL_NAMES = Object.freeze(["scale_mode"]);
const NODE_STATES = new WeakMap();
const ACTIVE_STATES = new Set();
let activePromptId = "";


registerV3PanelThemeExtension(app);


function isCanonicalNode(node) {
    return String(node?.comfyClass ?? node?.type ?? "") === NODE_ID;
}


function reselectRequired(node, values) {
    if (isRTX(values, node)) return false;
    return Boolean(node.properties?.[RESELECT_REQUIRED_PROPERTY])
        || values.core_model === REMOVED_EXTERNAL_MODEL
        || values.core_vae === REMOVED_EXTERNAL_MODEL;
}


function isRTX(values = {}, node = null) {
    return String(values.engine ?? (node?.widgets ?? []).find(widget => widget?.name === "engine")?.value ?? "seedvr2") === "rtx-vsr";
}


function checkRTXAvailability(state) {
    if (state.rtxAvailability !== "unchecked") return;
    state.rtxAvailability = "checking";
    if (typeof api.fetchApi !== "function") { state.rtxAvailability = "unknown"; return; }
    Promise.resolve().then(() => api.fetchApi("/object_info/RTXVideoSuperResolution"))
        .then(response => { if (!response.ok) throw new Error("RTX node unavailable"); return response.json(); })
        .then(result => { state.rtxAvailability = result?.RTXVideoSuperResolution ? "available" : "missing"; })
        .catch(() => { state.rtxAvailability = "missing"; })
        .finally(() => { if (!state.panel?.disposed) state.panel?.sync(); });
}


function validNativeModelSelection(node, name) {
    const widget = (node.widgets ?? []).find((candidate) => candidate?.name === name);
    const value = String(widget?.value ?? "").trim();
    if (!value || value === REMOVED_EXTERNAL_MODEL || value.startsWith("No native SeedVR2")) return false;
    let choices = widget?.options?.values;
    if (typeof choices === "function") {
        try { choices = choices(widget); } catch { return false; }
    }
    return Array.isArray(choices) && choices.includes(widget.value);
}


function modelValues(node) {
    return Object.fromEntries((node.widgets ?? [])
        .filter((widget) => widget?.name === "core_model" || widget?.name === "core_vae")
        .map((widget) => [widget.name, widget.value]));
}


function writeNativeModelSelection(state, name, value, panel) {
    const required = reselectRequired(state.node, modelValues(state.node));
    state.writingModel = name;
    let changed;
    try { changed = panel.writeWidget(name, value); }
    finally { state.writingModel = null; }
    if (!changed && !required) return false;
    if (validNativeModelSelection(state.node, name)) state.reselectedModels.add(name);
    else state.reselectedModels.delete(name);
    if (state.reselectedModels.size === 2
        && validNativeModelSelection(state.node, "core_model")
        && validNativeModelSelection(state.node, "core_vae")) {
        const hadMarker = Boolean(state.node.properties?.[RESELECT_REQUIRED_PROPERTY]);
        delete state.node.properties?.[RESELECT_REQUIRED_PROPERTY];
        state.reselectedModels.clear();
        if (hadMarker) state.node.graph?.change?.();
    }
    return true;
}


function nativeModelControl(state, name, label) {
    return {
        name,
        label,
        disabled: values => isRTX(values, state.node),
        readValue: (_values, node, widget) => reselectRequired(node, modelValues(node))
            && !state.reselectedModels.has(name) ? REMOVED_EXTERNAL_MODEL : widget.value,
        writeValue: (value, _values, panel) => writeNativeModelSelection(state, name, value, panel),
    };
}


function installModelSerializationGuards(node, state) {
    for (const widget of node.widgets ?? []) {
        if (!["core_model", "core_vae"].includes(widget?.name)
            || state.serializationWidgets.has(widget)) continue;
        const previous = widget.serializeValue;
        widget.serializeValue = function (...args) {
            if (reselectRequired(node, modelValues(node))) return REMOVED_EXTERNAL_MODEL;
            return typeof previous === "function" ? previous.apply(this, args) : this.value;
        };
        state.serializationWidgets.add(widget);
    }
}


function scaleMode(value) {
    const normalized = String(value ?? "").trim().toLowerCase();
    return ["2x", "4x", "custom"].includes(normalized) ? normalized : "4x";
}


function requestedScale(values) {
    const selected = scaleMode(values.scale_mode);
    if (selected === "2x") return 2;
    if (selected === "4x") return 4;
    const custom = Number(values.custom_scale);
    return Number.isFinite(custom) ? Math.max(1, Math.min(8, custom)) : 4;
}


function installStyles() {
    installStyleOnce(STYLE_ID, `
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] > .awiw-v3-panel__content {
            gap:7px;
        }
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] > .awiw-v3-panel__content > .awiw-dom-panel-header { order:0; }
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] .awiw-upscale-v3-source-host { order:1; }
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] > .awiw-v3-panel__content > .awiw-v3-panel__primary { order:2; }
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] .awiw-upscale-v3-scale-rail { order:3; }
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] > .awiw-v3-panel__content > .awiw-v3-panel__overview { order:4; }
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] > .awiw-v3-panel__content > .awiw-v3-panel__configure { order:5; }
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] > .awiw-v3-panel__content > .awiw-v3-panel__footer { order:6; }

        .awiw-upscale-v3-source-host .awiw-v3-image-source {
            padding:7px 8px; border-radius:8px; gap:5px;
            background:color-mix(in srgb,var(--awiw-v3-surface-recessed) 76%,transparent);
        }
        .awiw-upscale-v3-source-host .awiw-v3-panel__section-title,
        .awiw-upscale-v3-source-host .awiw-v3-panel__section-note {
            font-size:7px; font-weight:800; letter-spacing:.07em;
        }
        .awiw-upscale-v3-source-host .awiw-v3-panel__field { gap:0; }
        .awiw-upscale-v3-source-host select { height:27px; padding:0 8px; font-size:9px; }
        .awiw-upscale-v3-source-host .awiw-v3-image-source .awiw-v3-panel__notice { display:none; }

        .awiw-v3-panel[data-awiw-v3-identity="upscale"] .awiw-v3-panel__primary-fields {
            grid-template-columns:minmax(0,1fr);
        }

        .awiw-upscale-v3-scale-rail {
            display:grid; grid-template-columns:minmax(0,3fr) minmax(86px,1fr);
            align-items:center; min-width:0; gap:6px;
        }
        .awiw-upscale-v3-scale-rail[data-custom="true"] {
            grid-template-columns:minmax(0,3fr) minmax(72px,.78fr) minmax(86px,1fr);
        }
        .awiw-upscale-v3-scale-buttons {
            display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); min-width:0; gap:5px;
        }
        .awiw-upscale-v3-scale-buttons button {
            height:27px; min-height:27px; min-width:0; padding:0 5px;
            color:var(--awiw-v3-muted); cursor:pointer; font-size:7.5px;
            font-weight:790; letter-spacing:.04em; white-space:nowrap;
        }
        .awiw-upscale-v3-scale-buttons button.is-active {
            color:var(--awiw-v3-text);
            border-color:color-mix(in srgb,var(--awiw-v3-accent) 58%,var(--awiw-v3-border-control));
            background:var(--awiw-v3-accent-soft);
            box-shadow:inset 0 -1px 0 color-mix(in srgb,var(--awiw-v3-accent) 45%,transparent);
        }
        .awiw-upscale-v3-number {
            display:block; min-width:0;
        }
        .awiw-upscale-v3-number-control {
            display:flex; align-items:center; width:100%; height:27px; min-width:0;
            overflow:hidden; border:1px solid var(--awiw-v3-border-control);
            border-radius:7px; background:var(--awiw-v3-control);
        }
        .awiw-upscale-v3-number-control:focus-within {
            border-color:color-mix(in srgb,var(--awiw-v3-accent) 68%,var(--awiw-v3-border-control));
            box-shadow:0 0 0 1px color-mix(in srgb,var(--awiw-v3-accent) 20%,transparent);
        }
        .awiw-upscale-v3-number input {
            flex:1 1 auto; width:0; height:25px; min-width:0; padding:0 3px 0 8px;
            border:0; border-radius:0; outline:0; background:transparent; font-size:9px;
        }
        .awiw-upscale-v3-number-suffix {
            flex:0 0 auto; padding:0 7px 0 3px; color:var(--awiw-v3-muted);
            font-size:7px; font-weight:820; letter-spacing:.055em;
        }

        .awiw-v3-panel[data-awiw-v3-identity="upscale"] .awiw-v3-panel__overview {
            min-height:57px; padding:8px 9px; border-radius:9px;
        }
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] .awiw-v3-panel__overview-title {
            margin-top:3px; font-size:11px; line-height:1.25;
        }
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] .awiw-v3-panel__overview-meta {
            margin-top:3px; font-size:8px;
        }
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] .awiw-v3-panel__overview > .awiw-v3-seed-status {
            min-height:0; margin-top:5px; padding:5px 0 0;
            grid-template-columns:auto auto minmax(0,1fr); gap:6px;
            border:0; border-top:1px solid var(--awiw-v3-border-subtle);
            border-radius:0; background:transparent;
        }
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] .awiw-v3-panel__overview .awiw-v3-seed-status__state {
            grid-column:1; grid-row:1; font-size:6.8px;
        }
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] .awiw-v3-panel__overview .awiw-v3-seed-status__value {
            grid-column:2; grid-row:1; font-size:9px; text-align:left;
        }
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] .awiw-v3-panel__overview .awiw-v3-seed-status__source {
            grid-column:3; grid-row:1; min-width:0; overflow:hidden;
            font-size:7px; text-align:right; text-overflow:ellipsis; white-space:nowrap;
        }

        .awiw-v3-panel[data-awiw-v3-identity="upscale"] .awiw-upscale-v3-section .awiw-v3-panel__fields {
            grid-template-columns:repeat(6,minmax(0,1fr)); gap:7px;
        }
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] .awiw-upscale-v3-span-2 { grid-column:span 2; }
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] .awiw-upscale-v3-span-3 { grid-column:span 3; }
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] .awiw-upscale-v3-span-6 { grid-column:1 / -1; }
    `);
}


function createScaleRail(state) {
    const root = element("div", "awiw-upscale-v3-scale-rail");
    const buttonsRoot = element("div", "awiw-upscale-v3-scale-buttons");
    const buttons = new Map();
    for (const [value, label] of [["2x", "2×"], ["4x", "4×"], ["custom", "CUSTOM"]]) {
        const button = element("button", "", label);
        button.type = "button";
        button.addEventListener("click", () => {
            if (!state.panel || state.panel.disposed) return;
            state.panel.writeWidget("scale_mode", value);
        });
        buttons.set(value, button);
        buttonsRoot.append(button);
    }

    const numberField = (name, label, suffix, title) => {
        const field = element("label", "awiw-upscale-v3-number");
        const control = element("span", "awiw-upscale-v3-number-control");
        const input = element("input");
        const suffixElement = element("span", "awiw-upscale-v3-number-suffix", suffix);
        input.type = "number";
        input.setAttribute?.("aria-label", label);
        input.title = title;
        input.addEventListener("change", () => {
            const panel = state.panel;
            const widget = panel?.widgets?.get?.(name);
            if (!panel || !widget) return;
            let value = Number(input.value);
            if (!Number.isFinite(value)) {
                input.value = String(widget.value ?? "");
                return;
            }
            const minimum = Number(widget.options?.min);
            const maximum = Number(widget.options?.max);
            if (Number.isFinite(minimum)) value = Math.max(minimum, value);
            if (Number.isFinite(maximum)) value = Math.min(maximum, value);
            panel.writeWidget(name, value);
        });
        control.append(input, suffixElement);
        field.append(control);
        return { control, field, input, suffix: suffixElement };
    };

    const custom = numberField(
        "custom_scale",
        "Custom scale",
        "×",
        "Custom upscale multiplier",
    );
    const maximum = numberField(
        "max_edge",
        "Maximum long edge",
        "PX",
        "Maximum output long edge in pixels. Use 0 for unlimited.",
    );
    root.append(buttonsRoot, custom.field, maximum.field);
    return {
        root,
        buttons,
        customInput: custom.input,
        customField: custom.field,
        customSuffix: custom.suffix,
        maxEdgeInput: maximum.input,
        maxEdgeField: maximum.field,
        maxEdgeSuffix: maximum.suffix,
        sync(values) {
            const selected = scaleMode(values.scale_mode);
            root.dataset.custom = String(selected === "custom");
            custom.field.hidden = selected !== "custom";
            custom.input.value = String(values.custom_scale ?? "");
            maximum.input.value = String(values.max_edge ?? "");
            const customWidget = state.panel?.widgets?.get?.("custom_scale");
            const maximumWidget = state.panel?.widgets?.get?.("max_edge");
            for (const [input, widget] of [[custom.input, customWidget], [maximum.input, maximumWidget]]) {
                for (const key of ["min", "max", "step"]) {
                    const value = Number(widget?.options?.[key]);
                    if (Number.isFinite(value)) input[key] = String(value);
                }
            }
            for (const [value, button] of buttons) {
                const active = value === selected;
                button.classList.toggle("is-active", active);
                button.setAttribute?.("aria-pressed", String(active));
            }
        },
    };
}


function firstValue(output, name, fallback = null) {
    const source = output?.ui && typeof output.ui === "object" ? output.ui : output;
    const value = source?.[name];
    if (Array.isArray(value)) return value.length ? value[0] : fallback;
    return value ?? fallback;
}


function parseExecution(output) {
    const raw = firstValue(output, "upscale_studio_status", null);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    if (raw.backend && !["core", "rtx-vsr"].includes(String(raw.backend).trim().toLowerCase())) return null;
    return {
        status: String(raw.status ?? "complete"),
        backend: String(raw.backend ?? "core"),
        quality: String(raw.quality ?? ""),
        model: String(raw.model ?? ""),
        vae: String(raw.vae ?? ""),
        vaeMode: ["auto", "tiled"].includes(raw.vae_mode) ? raw.vae_mode : "",
        attention: String(raw.attention ?? ""),
        scaleMode: String(raw.scale_mode ?? ""),
        requestedScale: Number(raw.requested_scale),
        effectiveScale: Number(raw.effective_scale),
        maxEdge: Number(raw.max_edge),
        inputSize: String(raw.input_size ?? ""),
        targetSize: String(raw.target_size ?? ""),
        message: String(raw.message ?? ""),
        actualSeed: normalizedV3Seed(raw.actual_seed ?? raw.seed, null),
        seedSource: String(raw.seed_source ?? "local").trim().toLowerCase() === "linked"
            ? "linked"
            : "local",
    };
}


function stateFor(node) {
    let state = NODE_STATES.get(node);
    if (state) return state;
    state = {
        node,
        panel: null,
        source: null,
        lastExecution: null,
        pendingExecution: null,
        executionPromptId: "",
        executionFailure: "",
        running: false,
        executionInstalled: false,
        connectionInstalled: false,
        widgetInstalled: false,
        seedView: null,
        scaleRail: null,
        seedExecutionSignature: "",
        reselectedModels: new Set(),
        writingModel: null,
        serializationInstalled: false,
        serializationWidgets: new WeakSet(),
        rtxAvailability: "unchecked",
    };
    NODE_STATES.set(node, state);
    return state;
}


function seedContext(state, values = null) {
    const source = resolveV3SeedSource(state.node, NODE_ID, app);
    const local = normalizedV3Seed(
        values?.seed_value
            ?? state.panel?.readWidget?.("seed_value")
            ?? (state.node?.widgets ?? []).find((widget) => widget?.name === "seed_value")?.value,
        null,
    );
    const signature = v3SeedSourceSignature(source, local);
    if (
        state.lastExecution
        && state.seedExecutionSignature
        && state.seedExecutionSignature !== signature
    ) {
        state.lastExecution = null;
        state.seedExecutionSignature = "";
    }
    state.seedSource = source;
    return { local, signature, source };
}


function seedPresentation(state, values) {
    const context = seedContext(state, values);
    const { source } = context;
    const mode = v3SeedSourceMode(source);
    const label = v3SeedSourceLabel(source);
    const storedSeed = readV3LastSeed(state.node, context.signature);
    if (source.kind === "ambiguous") {
        return {
            state: "CHOOSE SOURCE",
            value: "—",
            source: label,
            tone: "blocked",
        };
    }
    if (source.kind === "missing-selection" || source.kind === "missing-wire") {
        return {
            state: "SOURCE MISSING",
            value: "—",
            source: `${mode} · ${label}`,
            tone: "blocked",
        };
    }
    const executionSeed = Number.isFinite(state.lastExecution?.actualSeed)
        ? state.lastExecution.actualSeed
        : storedSeed?.value;
    const executionSeedSource = state.lastExecution?.seedSource ?? storedSeed?.source;
    if (Number.isFinite(executionSeed)) {
        const executionSource = executionSeedSource === "linked"
            ? (source.external && !source.blocked
                ? `${mode} · ${label}`
                : "WIRED · Linked execution seed")
            : "LOCAL · Local fixed seed";
        return {
            state: "LAST SEED",
            value: executionSeed,
            source: executionSource,
        };
    }
    return {
        state: "LAST SEED",
        value: "—",
        source: `${mode} · ${label}`,
    };
}


function promptIdFrom(event) {
    return String(event?.detail?.prompt_id ?? "").trim();
}


function executionMatches(promptId) {
    return !promptId || !activePromptId || promptId === activePromptId;
}


function acceptExecution(state, output, promptId = activePromptId) {
    if (!state?.panel || state.panel.disposed || !ACTIVE_STATES.has(state)) return false;
    if (reselectRequired(state.node, state.panel.values())) return false;
    if (!executionMatches(promptId)) return false;
    const execution = parseExecution(output ?? {});
    if (!execution) return false;
    const context = seedContext(state);
    // Expanded nodes publish their UI before the generated graph has run.
    // Commit the result only after this prompt reports execution_success.
    state.running = true;
    state.executionPromptId = promptId;
    state.executionFailure = "";
    state.lastExecution = null;
    state.pendingExecution = execution;
    state.seedExecutionSignature = context.signature;
    state.panel.sync();
    return true;
}


function beginExecution(state, promptId = activePromptId) {
    if (!state?.panel || state.panel.disposed || !ACTIVE_STATES.has(state)) return false;
    if (reselectRequired(state.node, state.panel.values())) return false;
    if (!executionMatches(promptId)) return false;
    if (!state.running || state.executionPromptId !== promptId) {
        state.lastExecution = null;
        state.pendingExecution = null;
        state.seedExecutionSignature = "";
    }
    state.running = true;
    state.executionPromptId = promptId;
    state.executionFailure = "";
    state.panel.sync();
    return true;
}


function finishExecution(state, event, outcome) {
    if (!state?.running) return false;
    if (promptIdFrom(event) !== state.executionPromptId) return false;
    state.running = false;
    if (outcome === "success" && state.pendingExecution) {
        state.lastExecution = { ...state.pendingExecution, status: "complete" };
        if (state.lastExecution.backend !== "rtx-vsr") {
            storeV3LastSeed(state.node, state.lastExecution.actualSeed, {
                signature: state.seedExecutionSignature,
                source: state.lastExecution.seedSource,
            });
        }
    } else if (outcome !== "success") {
        state.lastExecution = null;
        state.seedExecutionSignature = "";
        state.executionFailure = outcome;
    }
    state.pendingExecution = null;
    state.panel?.sync();
    return true;
}


function invalidateExecution(state) {
    state.running = false;
    state.lastExecution = null;
    state.pendingExecution = null;
    state.executionPromptId = "";
    state.executionFailure = "";
    state.seedExecutionSignature = "";
}


function installNodeHooks(node, state) {
    installModelSerializationGuards(node, state);
    if (!state.serializationInstalled) {
        const previousSerialize = node.onSerialize;
        node.onSerialize = function (info, ...args) {
            const result = previousSerialize?.call(this, info, ...args);
            if (info && reselectRequired(node, modelValues(node))) {
                info.properties ??= {};
                info.properties[RESELECT_REQUIRED_PROPERTY] = true;
                if (!Array.isArray(info.widgets_values)) {
                    const widgets = new Map((node.widgets ?? []).map((widget) => [widget.name, widget.value]));
                    info.widgets_values = [...SETTING_NAMES].map((name) => widgets.get(name));
                }
                info.widgets_values[0] = REMOVED_EXTERNAL_MODEL;
                info.widgets_values[1] = REMOVED_EXTERNAL_MODEL;
            }
            return result;
        };
        const previousConfigure = node.onConfigure;
        node.onConfigure = function (info, ...args) {
            const result = previousConfigure?.call(this, info, ...args);
            if (info?.properties?.[RESELECT_REQUIRED_PROPERTY]
                || reselectRequired(node, modelValues(node))) {
                node.properties ??= {};
                node.properties[RESELECT_REQUIRED_PROPERTY] = true;
                for (const widget of node.widgets ?? []) {
                    if (widget?.name === "core_model" || widget?.name === "core_vae") widget.value = REMOVED_EXTERNAL_MODEL;
                }
                state.reselectedModels.clear();
                invalidateExecution(state);
                state.panel?.sync();
            }
            installModelSerializationGuards(node, state);
            return result;
        };
        state.serializationInstalled = true;
    }
    if (!state.executionInstalled) {
        const previous = node.onExecuted;
        state.executionWrapper = function (output, ...args) {
            const result = previous?.call(this, output, ...args);
            acceptExecution(state, output);
            return result;
        };
        node.onExecuted = state.executionWrapper;
        state.executionInstalled = true;
    }
    if (!state.connectionInstalled) {
        const previous = node.onConnectionsChange;
        state.connectionWrapper = function (...args) {
            const result = previous?.apply(this, args);
            invalidateExecution(state);
            state.panel?.sync();
            return result;
        };
        node.onConnectionsChange = state.connectionWrapper;
        state.connectionInstalled = true;
    }
    if (!state.widgetInstalled) {
        const previous = node.onWidgetChanged;
        state.widgetWrapper = function (name, value, prior, ...args) {
            const result = previous?.call(this, name, value, prior, ...args);
            if (SETTING_NAMES.has(String(name)) && !Object.is(value, prior)) {
                if ((name === "core_model" || name === "core_vae") && state.writingModel !== name) {
                    state.reselectedModels.delete(name);
                }
                invalidateExecution(state);
                state.panel?.sync();
            }
            return result;
        };
        node.onWidgetChanged = state.widgetWrapper;
        state.widgetInstalled = true;
    }
}


function exposePreviewSubgraphControls(node, state) {
    for (const name of SUBGRAPH_CONTROL_NAMES) {
        const widget = (node?.widgets ?? []).find((candidate) => candidate?.name === name);
        exposeSubgraphControl(widget, {
            name,
            controller: state,
            notify(_value, active) {
                if (!active || active.panel?.disposed) return;
                invalidateExecution(active);
                active.panel?.sync();
                active.panel?.layout?.invalidate?.("subgraph-control");
            },
        });
    }
}


function basename(value, fallback = "—") {
    const normalized = String(value ?? "").replaceAll("\\", "/").trim();
    return normalized.split("/").at(-1) || fallback;
}


function sourceBlocked(state) {
    if (videoSourceActive(state)) return false;
    return ["missing", "missing-selection", "ambiguous"].includes(
        state.source?.resolve?.()?.status ?? "missing",
    );
}


function videoSourceActive(state) {
    return (state.node?.inputs ?? []).some((input) => input?.name === "video" && input.link != null);
}


function vaeModeLabel(mode) {
    if (mode === "auto") return "VAE Auto · ComfyUI memory handling";
    if (mode === "tiled") return "VAE manual tiles";
    return "";
}


function installPreviewPanel(node) {
    if (!isCanonicalNode(node)) return null;
    if (typeof globalThis.document?.createElement !== "function") return null;
    if (typeof node.addDOMWidget !== "function") return null;
    installStyles();
    const state = stateFor(node);
    if (state.panel && !state.panel.disposed) {
        return refreshV3PanelLifecycle(state.panel);
    }
    installNodeHooks(node, state);
    exposePreviewSubgraphControls(node, state);
    const sourceHost = element("div", "awiw-upscale-v3-source-host");
    const videoNotice = element("p", "awiw-v3-panel__notice awiw-upscale-v3-video-notice", "For video, connect the VIDEO input and use the VIDEO output. Source FPS and audio are kept.");
    videoNotice.dataset.visible = "true";
    const seedView = createV3SeedStatusView();
    state.seedView = seedView;
    const scaleRail = createScaleRail(state);
    state.scaleRail = scaleRail;
    const migrationNotice = element("p", "awiw-v3-panel__notice", RESELECT_MESSAGE);
    migrationNotice.dataset.tone = "error";
    migrationNotice.setAttribute?.("role", "alert");
    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "Upscale Studio",
        subtitle: "Upscale with SeedVR2 or optional NVIDIA RTX VSR.",
        identity: "upscale",
        minimumWidth: 300,
        configurePresentation: "integrated",
        primaryFields: [
            { name: "engine", label: "Engine" },
            nativeModelControl(state, "core_model", "Diffusion model"),
            nativeModelControl(state, "core_vae", "VAE"),
        ],
        status: (values) => {
            const seed = seedContext(state, values);
            if (reselectRequired(node, values)) return "RESELECT MODELS";
            if (isRTX(values, node) && !state.running && !state.lastExecution && state.rtxAvailability !== "available")
                return state.rtxAvailability === "checking" ? "CHECKING RTX" : "CHECK RTX";
            if (state.running) return "UPSCALING";
            if (state.executionFailure) return state.executionFailure === "interrupted" ? "CANCELLED" : "FAILED";
            if (state.lastExecution) return "DONE";
            return sourceBlocked(state) || seed.source.blocked ? "PENDING" : "READY";
        },
        overview: (values) => {
            seedContext(state, values);
            const source = videoSourceActive(state) ? { badge: "VIDEO", label: "Wired VIDEO · source FPS and audio preserved", tone: "success" } : v3ImageSourcePresentation(
                state.source?.resolve?.(),
                { empty: "No Image Refiner or VAE Decode image" },
            );
            if (isRTX(values, node)) {
                return {
                    eyebrow: "UPSCALE · NVIDIA RTX VSR",
                    badge: state.executionFailure ? "FAILED" : state.running ? "WORKING" : state.lastExecution ? "DONE" : state.rtxAvailability === "available" ? "RTX VSR" : "CHECK RTX",
                    title: state.executionFailure ? "No completed RTX result was confirmed" : state.lastExecution?.targetSize || `${requestedScale(values)}× · ${String(values.rtx_quality ?? "ULTRA")}`,
                    meta: [state.rtxAvailability === "missing"
                        ? "Install the official ComfyUI Nvidia VFX Nodes and runtime in this Comfy environment."
                        : state.rtxAvailability === "available" ? "Uses the installed official RTX Video Super Resolution node · 8-bit RGB."
                            : "Checking the official RTX node in this Comfy environment; hardware/runtime readiness is not yet confirmed.",
                        `STRENGTH ${Number(values.rtx_strength ?? 1)} · output dimensions must be divisible by 8`,
                        "SeedVR2 model, VAE, seed and temporal chunk settings are not used.", source.label],
                };
            }
            const scale = requestedScale(values);
            const edge = Number(values.max_edge) || 0;
            const policy = "COMFY CORE · native SeedVR2";
            if (reselectRequired(node, values)) {
                return {
                    eyebrow: "UPSCALE · REQUIRES NATIVE MODELS",
                    badge: "RESELECT MODELS",
                    title: "Choose a native diffusion model and VAE",
                    meta: [RESELECT_MESSAGE, source.label],
                };
            }
            if (state.running) {
                return {
                    eyebrow: "UPSCALE · RUNNING",
                    badge: "WORKING",
                    title: `Restoring detail at ${scale.toFixed(scale % 1 ? 2 : 0)}×`,
                    meta: [
                        policy,
                        vaeModeLabel(Number(values.tile_size) === 0 ? "auto" : "tiled"),
                        edge ? `MAX EDGE ${edge}px` : "MAX EDGE unlimited",
                        source.label,
                    ],
                };
            }
            if (state.executionFailure) {
                const interrupted = state.executionFailure === "interrupted";
                return {
                    eyebrow: "UPSCALE · WORKFLOW STOPPED",
                    badge: interrupted ? "CANCELLED" : "FAILED",
                    title: interrupted ? "Upscale interrupted" : "Workflow did not complete",
                    meta: ["No completed upscale result was confirmed. Check the ComfyUI execution log.", source.label],
                };
            }
            const execution = state.lastExecution;
            if (execution) {
                const limited = Number.isFinite(execution.requestedScale)
                    && Number.isFinite(execution.effectiveScale)
                    && execution.effectiveScale < execution.requestedScale - 1e-9;
                return {
                    eyebrow: "UPSCALED · COMFY CORE",
                    badge: limited ? "EDGE LIMITED" : "DONE",
                    title: execution.targetSize || "Upscale complete",
                    meta: [
                        `${execution.inputSize || "input"} → ${execution.targetSize || "target"}`,
                        Number.isFinite(execution.requestedScale)
                            ? `REQUESTED ${execution.requestedScale}× · EFFECTIVE ${Number.isFinite(execution.effectiveScale) ? `${execution.effectiveScale}×` : "—"}`
                            : "",
                        basename(execution.model),
                        `VAE ${basename(execution.vae)}`,
                        vaeModeLabel(execution.vaeMode),
                        execution.attention
                            ? `ATTENTION ${execution.attention}`
                            : "",
                        execution.message,
                        source.label,
                    ].filter(Boolean),
                };
            }
            return {
                eyebrow: "UPSCALE · COMFY CORE",
                badge: sourceBlocked(state) ? source.badge : "COMFY CORE",
                title: `${scale.toFixed(scale % 1 ? 2 : 0)}× · ${edge ? `maximum long edge ${edge} px` : "unlimited long edge"}`,
                meta: [
                    policy,
                    `${basename(values.core_model, "No Core model")} · VAE ${basename(values.core_vae)}`,
                    vaeModeLabel(Number(values.tile_size) === 0 ? "auto" : "tiled"),
                    "ATTENTION ComfyUI global setting",
                    source.label,
                ].filter(Boolean),
            };
        },
        compactBlocks: [
            { root: sourceHost },
            {
                root: scaleRail.root,
                sync(values) { scaleRail.sync(values); },
            },
        ],
        configureLabel: (values) => isRTX(values, node) ? `Configure · RTX VSR · ${String(values.rtx_quality ?? "ULTRA")}` : `Configure · Comfy Core · ${requestedScale(values)}× · ${String(values.color_correction ?? "lab")}`,
        sections: [
            {
                title: "NVIDIA RTX VSR",
                note: "Optional official extension. ULTRA is the general mode; HIGHBITRATE_ULTRA is intended for clean sources. Requires supported NVIDIA RTX hardware and its installed runtime.",
                noteLayout: "stacked",
                fields: [
                    { name: "rtx_quality", label: "RTX quality", disabled: values => !isRTX(values, node) },
                    { name: "rtx_strength", label: "RTX strength", disabled: values => !isRTX(values, node) },
                ],
            },
            {
                title: "Core one-pass recipe",
                note: "SeedVR2 distilled default: 1 step · CFG 1. Sampler and scheduler remain explicit.",
                noteLayout: "stacked",
                className: "awiw-upscale-v3-section awiw-upscale-v3-section--core-recipe",
                fields: [
                    { name: "steps", label: "Steps", wide: false, className: "awiw-upscale-v3-span-3" },
                    { name: "cfg", label: "CFG", wide: false, className: "awiw-upscale-v3-span-3" },
                    { name: "sampler_name", label: "Sampler", wide: false, className: "awiw-upscale-v3-span-3" },
                    { name: "scheduler", label: "Scheduler", wide: false, className: "awiw-upscale-v3-span-3" },
                ],
            },
            {
                title: "Color & VAE tiles",
                note: "0 = Auto lets ComfyUI handle VAE memory. Set 64 or more to use manual tiles.",
                noteLayout: "stacked",
                className: "awiw-upscale-v3-section awiw-upscale-v3-section--processing",
                fields: [
                    { name: "color_correction", label: "Color correction", wide: false, className: "awiw-upscale-v3-span-2" },
                    { name: "tile_size", label: "VAE tile size", hint: "0 = Auto", wide: false, className: "awiw-upscale-v3-span-2",
                        writeValue: (value, _values, panel) => Number.isFinite(Number(value))
                            && panel.writeWidget("tile_size", Number(value) <= 0 ? 0 : Math.max(64, Number(value))) },
                    { name: "tile_overlap", label: "Overlap", wide: false, className: "awiw-upscale-v3-span-2",
                        disabled: (values) => Number(values.tile_size) === 0,
                        hint: (values) => Number(values.tile_size) === 0 ? "Ignored in Auto" : "Manual tiles only" },
                ],
            },
            {
                title: "Video temporal context",
                note: "0 keeps the whole clip together. Optional manual chunks use less sampling memory. Video starting point: VAE tile 512, overlap 128, color correction None; existing settings are kept.",
                noteLayout: "stacked",
                className: "awiw-upscale-v3-section",
                fields: [{ name: "video_chunk_frames", label: "Video chunk frames", wide: true,
                    disabled: values => !videoSourceActive(state) || isRTX(values, node),
                    hint: "0 = Whole clip · optional 5, 9, 13, … frames" }],
            },
            {
                title: "Seed fallback",
                note: "Locked whenever a WIRED, AUTO, or SELECTED Seed source is active",
                noteLayout: "stacked",
                className: "awiw-upscale-v3-section awiw-upscale-v3-section--seed",
                fields: [{
                    name: "seed_value",
                    label: "Local seed",
                    className: "awiw-upscale-v3-span-6",
                    disabled: () => resolveV3SeedSource(state.node, NODE_ID, app).external,
                    hint: () => resolveV3SeedSource(state.node, NODE_ID, app).external
                        ? "Overridden by the active linked Seed source"
                        : "Used for the next run",
                }],
            },
        ],
        footer: "Anythingwhatiwant",
    });
    if (!panel) return null;
    state.panel = panel;
    ACTIVE_STATES.add(state);
    panel.primary.append(migrationNotice);
    panel.overviewRoot.append(seedView.root);
    panel.addSyncHook((values) => {
        const required = reselectRequired(node, values);
        migrationNotice.hidden = !required;
        migrationNotice.dataset.visible = String(required);
        syncV3SeedStatusView(seedView, seedPresentation(state, values));
        const rtx = isRTX(values, node);
        seedView.root.hidden = rtx;
        for (const name of ["steps", "cfg", "sampler_name", "scheduler", "color_correction", "tile_size", "tile_overlap", "seed_value"]) {
            const control = panel.controls?.get(name)?.control;
            if (rtx && control) control.disabled = true;
        }
        if (rtx) checkRTXAvailability(state);
    });
    state.source = createV3ImageSourcePicker({
        node,
        panel,
        appObject: app,
        inputName: "image",
        label: "Image source",
        automatic: AUTO_IMAGE_SOURCE,
        empty: "No Image Refiner or VAE Decode image",
        onChange() { invalidateExecution(state); },
    });
    sourceHost.replaceChildren(state.source.root, videoNotice);
    panel.addSyncHook(() => {
        const video = videoSourceActive(state);
        state.source.root.hidden = video;
        videoNotice.textContent = video
            ? "Wired VIDEO · use the VIDEO output to keep source FPS and audio. IMAGE output exposes the restored frames."
            : "For video, connect the VIDEO input instead of image. The VIDEO output keeps source FPS and audio.";
    });
    panel.layout.invalidate("source-picker-mounted");
    panel.addDisposeHook(() => {
        if (state.panel === panel) state.panel = null;
        if (state.seedView === seedView) state.seedView = null;
        if (state.scaleRail === scaleRail) state.scaleRail = null;
        ACTIVE_STATES.delete(state);
    });
    panel.sync();
    return panel;
}


api.addEventListener("executed", (event) => {
    const state = uniquelyMatchedExecutionItem(
        event,
        [...ACTIVE_STATES].filter((candidate) => candidate.panel && !candidate.panel.disposed),
        app,
        (candidate) => candidate.node,
    );
    if (state) acceptExecution(state, event?.detail?.output ?? {}, promptIdFrom(event));
});


api.addEventListener("executing", (event) => {
    const state = uniquelyMatchedExecutionItem(
        event,
        [...ACTIVE_STATES].filter((candidate) => candidate.panel && !candidate.panel.disposed),
        app,
        (candidate) => candidate.node,
    );
    if (state) beginExecution(state, promptIdFrom(event));
});


api.addEventListener("execution_start", (event) => {
    activePromptId = promptIdFrom(event);
    for (const state of ACTIVE_STATES) {
        if (!state.running) continue;
        invalidateExecution(state);
        state.panel?.sync();
    }
});


for (const [eventName, outcome] of [["execution_error", "error"], ["execution_interrupted", "interrupted"], ["execution_success", "success"]]) {
    api.addEventListener(eventName, (event) => {
        for (const state of ACTIVE_STATES) finishExecution(state, event, outcome);
    });
}


globalThis.addEventListener?.(WIRELESS_SELECTION_CHANGE_EVENT, (event) => {
    for (const state of ACTIVE_STATES) {
        if (event?.detail?.node !== state.node) continue;
        invalidateExecution(state);
        state.panel?.sync();
    }
});


globalThis.addEventListener?.(V3_SEED_SOURCE_CHANGE_EVENT, () => {
    for (const state of ACTIVE_STATES) state.panel?.sync();
});


function refreshActivePanels() {
    for (const state of ACTIVE_STATES) state.panel?.sync();
}


app.registerExtension({
    name: EXTENSION_NAME,
    nodeCreated(node) {
        installPreviewPanel(node);
        refreshActivePanels();
    },
    loadedGraphNode(node) {
        installPreviewPanel(node);
        refreshActivePanels();
    },
});


export {
    EXTENSION_NAME,
    NODE_ID,
    installPreviewPanel,
    parseExecution,
    requestedScale,
    seedPresentation,
    stateFor as getUpscaleStudioV3State,
};

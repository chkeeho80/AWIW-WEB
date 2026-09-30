import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { element, installStyleOnce } from "../_awiw_core/dom.js";
import {
    mountV3Panel,
    refreshV3PanelLifecycle,
    V3_PANEL_CONFIGURE_OPEN_PROPERTY,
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
const SETTING_NAMES = new Set([
    "backend", "core_model", "core_vae", "external_model", "external_vae",
    "scale_mode", "custom_scale", "max_edge", "steps", "cfg",
    "sampler_name", "scheduler", "color_correction", "tile_size",
    "tile_overlap", "external_device", "external_offload_device",
    "cache_model", "blocks_to_swap", "attention_mode", "seed_value",
]);
const AUTO_IMAGE_SOURCE = prioritizedImageAuto([
    IMAGE_REFINER_NODE_IDS,
    VAE_DECODE_NODE_IDS,
]);
const SUBGRAPH_CONTROL_NAMES = Object.freeze(["backend", "scale_mode"]);
const NODE_STATES = new WeakMap();
const ACTIVE_STATES = new Set();


registerV3PanelThemeExtension(app);


function isCanonicalNode(node) {
    return String(node?.comfyClass ?? node?.type ?? "") === NODE_ID;
}


function backend(value) {
    const normalized = String(value ?? "").trim().toLowerCase();
    return ["auto", "core", "external"].includes(normalized) ? normalized : "auto";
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


function externalConfigurationIssue(values) {
    const device = String(values.external_device ?? "");
    const offload = String(values.external_offload_device ?? "none");
    if (Boolean(values.cache_model) && offload === "none") {
        return "Cache model needs a real offload device";
    }
    if (Number(values.blocks_to_swap) > 0 && (offload === "none" || offload === device)) {
        return "BlockSwap needs an offload device different from the inference device";
    }
    return "";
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
        .awiw-upscale-v3-source-host .awiw-v3-panel__notice { display:none; }

        .awiw-v3-panel[data-awiw-v3-identity="upscale"] .awiw-v3-panel__primary-fields {
            grid-template-columns:minmax(0,1fr);
        }
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] .awiw-v3-panel__primary .awiw-v3-panel__segments {
            grid-template-columns:repeat(3,minmax(0,1fr)); gap:5px;
        }
        .awiw-v3-panel[data-awiw-v3-identity="upscale"] .awiw-v3-panel__primary .awiw-v3-panel__segments button {
            height:27px; min-height:27px; min-width:0; padding:0 5px;
            overflow:visible; font-size:7.5px; font-weight:790; letter-spacing:.035em;
            text-overflow:clip; white-space:nowrap;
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
    return {
        status: String(raw.status ?? "complete"),
        backend: String(raw.backend ?? ""),
        model: String(raw.model ?? ""),
        vae: String(raw.vae ?? ""),
        attention: String(raw.attention ?? ""),
        scaleMode: String(raw.scale_mode ?? ""),
        requestedScale: Number(raw.requested_scale),
        effectiveScale: Number(raw.effective_scale),
        maxEdge: Number(raw.max_edge),
        inputSize: String(raw.input_size ?? ""),
        targetSize: String(raw.target_size ?? ""),
        message: String(raw.message ?? ""),
        actualSeed: Number.isFinite(Number(raw.actual_seed ?? raw.seed))
            ? normalizedV3Seed(raw.actual_seed ?? raw.seed)
            : null,
        backendSeed: Number.isFinite(Number(raw.backend_seed))
            ? normalizedV3Seed(raw.backend_seed)
            : null,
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
        running: false,
        executionInstalled: false,
        connectionInstalled: false,
        widgetInstalled: false,
        seedView: null,
        scaleRail: null,
        seedExecutionSignature: "",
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
    const backendSeed = Number.isFinite(state.lastExecution?.backendSeed)
        ? state.lastExecution.backendSeed
        : storedSeed?.backendValue;
    if (Number.isFinite(executionSeed)) {
        let executionSource = executionSeedSource === "linked"
            ? (source.external && !source.blocked
                ? `${mode} · ${label}`
                : "WIRED · Linked execution seed")
            : "LOCAL · Local fixed seed";
        if (
            Number.isFinite(backendSeed)
            && backendSeed !== executionSeed
        ) {
            executionSource += ` · External backend seed ${backendSeed}`;
        }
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


function acceptExecution(state, output) {
    if (!state?.panel || state.panel.disposed || !ACTIVE_STATES.has(state)) return false;
    const execution = parseExecution(output ?? {});
    if (!execution) return false;
    const context = seedContext(state);
    state.running = false;
    state.lastExecution = execution;
    state.seedExecutionSignature = context.signature;
    storeV3LastSeed(state.node, execution.actualSeed, {
        signature: context.signature,
        source: execution.seedSource,
        backendValue: execution.backendSeed,
    });
    state.panel.sync();
    return true;
}


function beginExecution(state) {
    if (!state?.panel || state.panel.disposed || !ACTIVE_STATES.has(state)) return false;
    state.running = true;
    state.panel.sync();
    return true;
}


function finishExecution(state) {
    if (!state?.running) return false;
    state.running = false;
    state.panel?.sync();
    return true;
}


function invalidateExecution(state) {
    state.running = false;
    state.lastExecution = null;
    state.seedExecutionSignature = "";
}


function installNodeHooks(node, state) {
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
    return ["missing", "missing-selection", "ambiguous"].includes(
        state.source?.resolve?.()?.status ?? "missing",
    );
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
    const seedView = createV3SeedStatusView();
    state.seedView = seedView;
    const scaleRail = createScaleRail(state);
    state.scaleRail = scaleRail;
    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "Upscale Studio",
        subtitle: "Restore detail. Scale with the engine you choose.",
        identity: "upscale",
        minimumWidth: 300,
        configurePresentation: "integrated",
        primaryFields: [
            {
                name: "backend",
                label: "Backend",
                hideLabel: true,
                kind: "segmented",
                optionLabel: { auto: "AUTO", core: "COMFY CORE", external: "EXTERNAL" },
            },
        ],
        status: (values) => {
            const seed = seedContext(state, values);
            if (state.running) return "UPSCALING";
            if (state.lastExecution) return "DONE";
            if (backend(values.backend) === "external" && externalConfigurationIssue(values)) {
                return "CHECK SETTINGS";
            }
            return sourceBlocked(state) || seed.source.blocked ? "PENDING" : "READY";
        },
        overview: (values) => {
            seedContext(state, values);
            const source = v3ImageSourcePresentation(
                state.source?.resolve?.(),
                { empty: "No Image Refiner or VAE Decode image" },
            );
            const selectedBackend = backend(values.backend);
            const scale = requestedScale(values);
            const edge = Number(values.max_edge) || 0;
            const policy = selectedBackend === "auto"
                ? "AUTO · Core preferred · compatible External fallback"
                : selectedBackend === "core"
                    ? "COMFY CORE · native SeedVR2"
                    : "EXTERNAL · optional SeedVR2 node pack";
            const externalIssue = externalConfigurationIssue(values);
            if (state.running) {
                return {
                    eyebrow: "UPSCALE · RUNNING",
                    badge: "WORKING",
                    title: `Restoring detail at ${scale.toFixed(scale % 1 ? 2 : 0)}×`,
                    meta: [
                        policy,
                        edge ? `MAX EDGE ${edge}px` : "MAX EDGE unlimited",
                        source.label,
                    ],
                };
            }
            const execution = state.lastExecution;
            if (execution) {
                const limited = Number.isFinite(execution.requestedScale)
                    && Number.isFinite(execution.effectiveScale)
                    && execution.effectiveScale < execution.requestedScale - 1e-9;
                return {
                    eyebrow: `UPSCALED · ${execution.backend.toUpperCase()}`,
                    badge: limited ? "EDGE LIMITED" : "DONE",
                    title: execution.targetSize || "Upscale complete",
                    meta: [
                        `${execution.inputSize || "input"} → ${execution.targetSize || "target"}`,
                        Number.isFinite(execution.requestedScale)
                            ? `REQUESTED ${execution.requestedScale}× · EFFECTIVE ${Number.isFinite(execution.effectiveScale) ? `${execution.effectiveScale}×` : "—"}`
                            : "",
                        basename(execution.model),
                        `VAE ${basename(execution.vae)}`,
                        execution.attention
                            ? `${execution.backend === "external" ? "ATTENTION REQUEST" : "ATTENTION"} ${execution.attention}`
                            : "",
                        execution.message,
                        source.label,
                    ].filter(Boolean),
                };
            }
            const backendDetail = selectedBackend === "auto"
                ? "Choose Comfy Core or External to edit that engine's saved recipe"
                : selectedBackend === "core"
                    ? `${basename(values.core_model, "No Core model")} · VAE ${basename(values.core_vae)}`
                    : `${basename(values.external_model, "No External model")} · VAE ${basename(values.external_vae)}`;
            const attention = selectedBackend === "external"
                ? `ATTENTION ${values.attention_mode} · external request`
                : selectedBackend === "core"
                    ? "ATTENTION ComfyUI global setting"
                    : "";
            return {
                eyebrow: `UPSCALE · ${selectedBackend.toUpperCase()}`,
                badge: selectedBackend === "external" && externalIssue
                    ? "CHECK SETTINGS"
                    : sourceBlocked(state)
                        ? source.badge
                        : selectedBackend.toUpperCase(),
                title: `${scale.toFixed(scale % 1 ? 2 : 0)}× · ${edge ? `maximum long edge ${edge} px` : "unlimited long edge"}`,
                meta: [
                    policy,
                    backendDetail,
                    attention,
                    selectedBackend !== "core" ? externalIssue : "",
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
        configureLabel: (values) => {
            const selected = backend(values.backend);
            const label = selected === "core" ? "Comfy Core" : "External";
            return `Configure · ${label} · ${requestedScale(values)}× · ${String(values.color_correction ?? "lab")}`;
        },
        sections: [
            {
                title: "ComfyUI Core engine",
                note: "Native SeedVR2. Attention follows ComfyUI's process-wide startup setting.",
                noteLayout: "stacked",
                className: "awiw-upscale-v3-section awiw-upscale-v3-section--core",
                visible: (values) => backend(values.backend) === "core",
                fields: [
                    { name: "core_model", label: "Diffusion model", wide: false, className: "awiw-upscale-v3-span-3" },
                    { name: "core_vae", label: "VAE", wide: false, className: "awiw-upscale-v3-span-3" },
                ],
            },
            {
                title: "External engine",
                note: "Optional SeedVR2 node pack. Requested attention may fall back inside the extension.",
                noteLayout: "stacked",
                className: "awiw-upscale-v3-section awiw-upscale-v3-section--external-engine",
                visible: (values) => backend(values.backend) === "external",
                fields: [
                    { name: "external_model", label: "DiT / GGUF model", wide: false, className: "awiw-upscale-v3-span-3" },
                    { name: "external_vae", label: "VAE", wide: false, className: "awiw-upscale-v3-span-3" },
                ],
            },
            {
                title: "Core one-pass recipe",
                note: "SeedVR2 distilled default: 1 step · CFG 1. Sampler and scheduler remain explicit.",
                noteLayout: "stacked",
                className: "awiw-upscale-v3-section awiw-upscale-v3-section--core-recipe",
                visible: (values) => backend(values.backend) === "core",
                fields: [
                    { name: "sampler_name", label: "Sampler", wide: false, className: "awiw-upscale-v3-span-3" },
                    { name: "scheduler", label: "Scheduler", wide: false, className: "awiw-upscale-v3-span-3" },
                ],
            },
            {
                title: "Color & VAE tiles",
                note: "1024 / 128 is the fast default. Use 512 only when VRAM is tight.",
                noteLayout: "stacked",
                className: "awiw-upscale-v3-section awiw-upscale-v3-section--processing",
                visible: (values) => backend(values.backend) !== "auto",
                fields: [
                    { name: "color_correction", label: "Color correction", wide: false, className: "awiw-upscale-v3-span-2" },
                    { name: "tile_size", label: "Tile size", wide: false, className: "awiw-upscale-v3-span-2" },
                    { name: "tile_overlap", label: "Overlap", wide: false, className: "awiw-upscale-v3-span-2" },
                ],
            },
            {
                title: "External tuning",
                note: "Device, offload, cache and attention apply only to the optional External backend.",
                noteLayout: "stacked",
                className: "awiw-upscale-v3-section awiw-upscale-v3-section--external-tuning",
                visible: (values) => backend(values.backend) === "external",
                fields: [
                    { name: "external_device", label: "Device", wide: false, className: "awiw-upscale-v3-span-2" },
                    { name: "external_offload_device", label: "Offload", wide: false, className: "awiw-upscale-v3-span-2" },
                    { name: "attention_mode", label: "Attention", wide: false, className: "awiw-upscale-v3-span-2" },
                    {
                        name: "blocks_to_swap",
                        label: "Blocks to swap",
                        wide: false,
                        className: "awiw-upscale-v3-span-3",
                        hint: (values) => Number(values.blocks_to_swap) > 0
                            && (String(values.external_offload_device) === "none"
                                || String(values.external_offload_device) === String(values.external_device))
                            ? "NEEDS DISTINCT OFFLOAD"
                            : "",
                    },
                    {
                        name: "cache_model",
                        label: "Cache model",
                        kind: "toggle",
                        wide: false,
                        className: "awiw-upscale-v3-span-3",
                        hint: (values) => Boolean(values.cache_model)
                            && String(values.external_offload_device) === "none"
                            ? "NEEDS OFFLOAD"
                            : "",
                    },
                ],
            },
            {
                title: "Seed fallback",
                note: "Locked whenever a WIRED, AUTO, or SELECTED Seed source is active",
                noteLayout: "stacked",
                className: "awiw-upscale-v3-section awiw-upscale-v3-section--seed",
                visible: (values) => backend(values.backend) !== "auto",
                fields: [{
                    name: "seed_value",
                    label: "Local seed",
                    className: "awiw-upscale-v3-span-6",
                    disabled: () => resolveV3SeedSource(state.node, NODE_ID, app).external,
                    hint: () => resolveV3SeedSource(state.node, NODE_ID, app).external
                        ? "Overridden by the active external Seed source"
                        : "Used for the next run",
                }],
            },
        ],
        footer: "Anythingwhatiwant",
    });
    if (!panel) return null;
    state.panel = panel;
    ACTIVE_STATES.add(state);
    panel.overviewRoot.append(seedView.root);
    panel.addSyncHook((values) => {
        const autoMode = backend(values.backend) === "auto";
        const visibilityChanged = panel.details.hidden !== autoMode;
        panel.details.hidden = autoMode;
        if (autoMode && panel.details.open) {
            panel.details.open = false;
            node.properties ??= {};
            node.properties[V3_PANEL_CONFIGURE_OPEN_PROPERTY] = false;
            panel.layout.setView("compact");
        }
        if (visibilityChanged) panel.layout.invalidate("backend-configure-mode");
        syncV3SeedStatusView(seedView, seedPresentation(state, values));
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
    sourceHost.replaceChildren(state.source.root);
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
    if (state) acceptExecution(state, event?.detail?.output ?? {});
});


api.addEventListener("executing", (event) => {
    const state = uniquelyMatchedExecutionItem(
        event,
        [...ACTIVE_STATES].filter((candidate) => candidate.panel && !candidate.panel.disposed),
        app,
        (candidate) => candidate.node,
    );
    if (state) beginExecution(state);
});


for (const eventName of ["execution_error", "execution_interrupted", "execution_success"]) {
    api.addEventListener(eventName, () => {
        for (const state of ACTIVE_STATES) finishExecution(state);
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

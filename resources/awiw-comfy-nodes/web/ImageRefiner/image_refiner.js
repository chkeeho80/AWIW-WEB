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
} from "../_awiw_core/v3_image_source.js";
import { VAE_DECODE_NODE_IDS } from "../_awiw_core/wireless_autolink.js";
import { WIRELESS_SELECTION_CHANGE_EVENT } from "../_awiw_core/wireless_selection.js";
import { uniquelyMatchedExecutionItem } from "../_awiw_core/v3_execution.js";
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


const NODE_ID = "Anythingwhatiwant_ImageRefiner";
const EXTENSION_NAME = "Anythingwhatiwant.ImageRefiner";
const STYLE_ID = "anythingwhatiwant-image-refiner-style";
const SETTING_NAMES = new Set([
    "targets_json", "custom_target", "detail_mode", "sam3_checkpoint",
    "threshold", "refine_iterations", "max_regions", "steps", "cfg",
    "sampler_name", "scheduler", "denoise", "guide_size", "max_size",
    "crop_padding", "mask_grow", "feather", "refine_model_source",
    "refine_checkpoint", "refine_diffusion_model", "refine_weight_dtype",
    "enhance_preview", "sampling_source", "lotus_model", "lotus_vae",
    "depth_controlnet", "control_strength", "control_start", "control_end",
    "polish_strength", "refine_strength", "structure_lock",
]);
const MODE_LABELS = Object.freeze({
    polish: "POLISH",
    guided_refine: "REFINE",
    object_fix: "OBJECT FIX",
});
const TARGETS = Object.freeze(["ALL", "FACE", "EYES", "HANDS", "PERSON", "CUSTOM"]);
const MODE_PRESETS = Object.freeze({
    polish: Object.freeze({
        natural: Object.freeze({ polish_strength: 0.35 }),
        visible: Object.freeze({ polish_strength: 0.65 }),
        strong: Object.freeze({ polish_strength: 1.0 }),
    }),
    guided_refine: Object.freeze({
        natural: Object.freeze({ denoise: 0.18, refine_strength: 0.45, structure_lock: 0.92 }),
        visible: Object.freeze({ denoise: 0.28, refine_strength: 0.9, structure_lock: 0.8 }),
        strong: Object.freeze({ denoise: 0.38, refine_strength: 1.15, structure_lock: 0.7 }),
    }),
    object_fix: Object.freeze({
        natural: Object.freeze({ denoise: 0.25, control_strength: 0.9 }),
        visible: Object.freeze({ denoise: 0.35, control_strength: 0.8 }),
        strong: Object.freeze({ denoise: 0.45, control_strength: 0.7 }),
    }),
});
const AUTO_IMAGE_SOURCE = prioritizedImageAuto([VAE_DECODE_NODE_IDS]);
const NODE_STATES = new WeakMap();
const ACTIVE_STATES = new Set();


registerV3PanelThemeExtension(app);


function isCanonicalNode(node) {
    return String(node?.comfyClass ?? node?.type ?? "") === NODE_ID;
}


function mode(value) {
    const normalized = String(value ?? "").trim();
    return Object.hasOwn(MODE_LABELS, normalized) ? normalized : "polish";
}


function normalizedTargets(value) {
    let candidates = value;
    if (typeof candidates === "string") {
        try {
            candidates = JSON.parse(candidates);
        } catch {
            candidates = candidates.split(/[,+|]/gu);
        }
    }
    if (!Array.isArray(candidates)) candidates = [];
    const selected = [];
    for (const candidate of candidates) {
        const target = String(candidate ?? "").trim().toUpperCase();
        if (!TARGETS.includes(target) || selected.includes(target)) continue;
        selected.push(target);
    }
    if (!selected.length) return ["FACE"];
    if (selected.includes("ALL")) return ["ALL"];
    return TARGETS.filter((target) => selected.includes(target));
}


function targetsJSON(value) {
    return JSON.stringify(normalizedTargets(value));
}


function firstValue(output, name, fallback = null) {
    const source = output?.ui && typeof output.ui === "object" ? output.ui : output;
    const value = source?.[name];
    if (Array.isArray(value)) return value.length ? value[0] : fallback;
    return value ?? fallback;
}


function parseExecution(output) {
    const raw = firstValue(output, "image_refiner_status", null);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const numeric = (name) => {
        const value = Number(raw[name]);
        return Number.isFinite(value) ? value : null;
    };
    return {
        status: String(raw.status ?? "complete").trim().toLowerCase(),
        mode: mode(raw.mode),
        message: String(raw.message ?? ""),
        regionCount: Math.max(0, Math.round(numeric("region_count") ?? 0)),
        processed: Math.max(0, Math.round(numeric("processed") ?? 0)),
        skipped: Math.max(0, Math.round(numeric("skipped") ?? 0)),
        targets: Array.isArray(raw.targets) ? raw.targets.map(String) : [],
        checkpoint: String(raw.checkpoint ?? ""),
        samplingProfile: String(raw.sampling_profile ?? ""),
        samplingReason: String(raw.sampling_reason ?? ""),
        samplingSource: String(raw.sampling_source ?? ""),
        samplingStatus: String(raw.sampling_status ?? ""),
        samplingSettings: raw.sampling_settings && typeof raw.sampling_settings === "object"
            ? { ...raw.sampling_settings }
            : {},
        effectMean8bit: numeric("effect_mean_8bit"),
        effectChangedPercent: numeric("effect_changed_percent"),
        actualSeed: Number.isFinite(Number(raw.actual_seed ?? raw.seed))
            ? normalizedV3Seed(raw.actual_seed ?? raw.seed)
            : null,
        seedSource: String(raw.seed_source ?? "local").trim().toLowerCase() === "linked"
            ? "linked"
            : "local",
    };
}


function executionBadge(execution) {
    const status = execution?.status ?? "";
    if (/fallback/u.test(status)) return "FALLBACK";
    if (/low_effect/u.test(status)) return "SUBTLE";
    if (/disabled/u.test(status)) return "NO EFFECT";
    if (/no_detection/u.test(status)) return "NO MATCH";
    if (/failed|error|missing|unavailable/u.test(status)) return "ATTENTION";
    return "DONE";
}


function effectSummary(execution) {
    const parts = [];
    if (Number.isFinite(execution?.effectMean8bit)) {
        parts.push(`Δ mean ${execution.effectMean8bit.toFixed(execution.effectMean8bit < 1 ? 3 : 2)}/255`);
    }
    if (Number.isFinite(execution?.effectChangedPercent)) {
        parts.push(`${execution.effectChangedPercent.toFixed(1)}% pixels changed`);
    }
    if (execution?.mode === "object_fix") {
        parts.push(`${execution.processed} repaired · ${execution.regionCount} detected`);
    }
    return parts.join(" · ");
}


function depthGuidancePresentation(value) {
    const raw = String(value ?? "").trim();
    if (!raw) return null;
    const normalized = raw.toLowerCase();
    if (normalized.includes("failed")) return "Depth lock failed · source-latent fallback used";
    if (normalized.includes("incompatible")) return "Depth lock skipped · model incompatible";
    if (
        normalized.includes("disabled")
        || normalized.includes("unavailable")
        || normalized.includes("not installed")
        || normalized.includes("nodes unavailable")
        || normalized.includes("unknown")
        || normalized.includes("not used")
    ) return "Depth lock skipped · unavailable";
    if (normalized.includes("enabled")) {
        const family = raw.match(/compatible\s+(.+?)\s+lotus\s+depth\s+lock\s+enabled/iu)?.[1];
        return family ? `Depth lock enabled · ${family}` : "Depth lock enabled";
    }
    if (normalized.includes("source-latent")) return "Depth lock skipped · source-latent repair used";
    return `Depth lock · ${raw}`;
}


function samplingSummary(execution) {
    if (!execution || execution.mode === "polish") return "";
    const settings = execution.samplingSettings ?? {};
    const sampler = settings.sampler_name ?? settings.sampler;
    const parts = [];
    if (settings.steps !== undefined) parts.push(`${settings.steps} steps`);
    if (settings.cfg !== undefined) parts.push(`CFG ${settings.cfg}`);
    if (sampler || settings.scheduler) parts.push([sampler, settings.scheduler].filter(Boolean).join(" / "));
    if (settings.denoise !== undefined) parts.push(`change ${settings.denoise}`);
    return parts.join(" · ");
}


function modeDescription(values) {
    const currentMode = mode(values.detail_mode);
    if (currentMode === "polish") {
        return "Source-preserving detail · deterministic · no generated pixels";
    }
    if (currentMode === "guided_refine") {
        return "Full-frame generative detail transfer · source structure/color locked";
    }
    return "SAM3 merged mask · compatible depth lock when available · one local repair pass";
}


function activePreset(values) {
    const valuesForMode = MODE_PRESETS[mode(values.detail_mode)] ?? {};
    for (const [name, preset] of Object.entries(valuesForMode)) {
        if (Object.entries(preset).every(([key, value]) => Math.abs(Number(values[key]) - value) < 1e-9)) {
            return name;
        }
    }
    return "";
}


function createPresetRail(state) {
    const root = element("div", "awiw-refiner-v3-presets");
    const buttons = new Map();
    for (const [name, label] of [["natural", "NATURAL"], ["visible", "VISIBLE"], ["strong", "STRONG"]]) {
        const button = element("button", "", label);
        button.type = "button";
        button.addEventListener("click", () => {
            const panel = state.panel;
            if (!panel) return;
            const preset = MODE_PRESETS[mode(panel.readWidget("detail_mode"))]?.[name] ?? {};
            for (const [key, value] of Object.entries(preset)) panel.writeWidget(key, value);
            state.lastExecution = null;
            panel.sync();
        });
        buttons.set(name, button);
        root.append(button);
    }
    return {
        root,
        sync(values) {
            const selected = activePreset(values);
            for (const [name, button] of buttons) {
                button.className = name === selected ? "is-active" : "";
                button.setAttribute?.("aria-pressed", String(name === selected));
            }
        },
    };
}


function createModeNote() {
    const root = element("div", "awiw-refiner-v3-mode-note");
    return {
        root,
        sync(values) { root.textContent = modeDescription(values); },
    };
}


function createTargetRail(state) {
    const root = element("div", "awiw-refiner-v3-targets");
    const buttons = new Map();
    for (const target of TARGETS) {
        const button = element("button", "", target);
        button.type = "button";
        button.title = target === "ALL"
            ? "Use the curated face, eyes, hands and person target set."
            : (target === "CUSTOM"
                ? "Also detect the custom text target in Configure."
                : `Detect ${target.toLowerCase()} regions.`);
        button.addEventListener("click", () => {
            const panel = state.panel;
            if (!panel) return;
            const current = normalizedTargets(panel.readWidget("targets_json"));
            let next;
            if (target === "ALL") {
                next = ["ALL"];
            } else {
                const selected = new Set(current.filter((value) => value !== "ALL"));
                if (selected.has(target)) selected.delete(target);
                else selected.add(target);
                next = selected.size
                    ? TARGETS.filter((value) => selected.has(value))
                    : ["FACE"];
            }
            panel.writeWidget("targets_json", targetsJSON(next));
            invalidateExecution(state);
            panel.sync();
        });
        buttons.set(target, button);
        root.append(button);
    }
    return {
        root,
        sync(values) {
            const active = normalizedTargets(values.targets_json);
            root.hidden = mode(values.detail_mode) !== "object_fix";
            for (const [target, button] of buttons) {
                const selected = active.includes(target);
                button.className = selected ? "is-active" : "";
                button.setAttribute?.("aria-pressed", String(selected));
            }
        },
    };
}


function createPreviewButton(state) {
    const button = element("button", "awiw-refiner-v3-preview", "PREVIEW OFF");
    button.type = "button";
    button.title = "Show intermediate diffusion previews. The final image does not change.";
    button.addEventListener("click", () => {
        const panel = state.panel;
        if (!panel || button.hidden) return;
        panel.writeWidget("enhance_preview", !Boolean(panel.readWidget("enhance_preview")));
        invalidateExecution(state);
        panel.sync();
    });
    return {
        button,
        sync(values) {
            const visible = mode(values.detail_mode) !== "polish";
            const active = Boolean(values.enhance_preview);
            button.hidden = !visible;
            button.textContent = active ? "PREVIEW ON" : "PREVIEW OFF";
            button.classList.toggle("is-active", active);
            button.setAttribute?.("aria-pressed", String(active));
        },
    };
}


function installStyles() {
    installStyleOnce(STYLE_ID, `
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] {
            container-name:awiw-refiner-v3;
            container-type:inline-size;
        }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] > .awiw-v3-panel__content {
            gap:var(--awiw-v3-field-gap);
        }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] > .awiw-v3-panel__content > .awiw-dom-panel-header { order:0; }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] .awiw-refiner-v3-source-host { order:1; }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] > .awiw-v3-panel__content > .awiw-v3-panel__primary { order:2; }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] .awiw-refiner-v3-mode-note { order:3; }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] .awiw-refiner-v3-presets { order:4; }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] .awiw-refiner-v3-targets { order:5; }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] > .awiw-v3-panel__content > .awiw-v3-panel__overview { order:6; }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] > .awiw-v3-panel__content > .awiw-v3-panel__configure { order:7; }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] > .awiw-v3-panel__content > .awiw-v3-panel__footer { order:8; }
        .awiw-refiner-v3-source-host .awiw-v3-image-source {
            padding:7px 8px; border-radius:8px; gap:5px;
            background:color-mix(in srgb,var(--awiw-v3-surface-recessed) 76%,transparent);
        }
        .awiw-refiner-v3-source-host .awiw-v3-panel__section-title,
        .awiw-refiner-v3-source-host .awiw-v3-panel__section-note {
            font-weight:800; letter-spacing:.07em;
        }
        .awiw-refiner-v3-source-host .awiw-v3-panel__section-title { font-size:var(--awiw-v3-font-label); }
        .awiw-refiner-v3-source-host .awiw-v3-panel__section-note { font-size:var(--awiw-v3-font-meta); }
        .awiw-refiner-v3-source-host .awiw-v3-panel__field { gap:0; }
        .awiw-refiner-v3-source-host select {
            height:var(--awiw-v3-control-height-compact);
            padding:0 8px;
            font-size:var(--awiw-v3-font-control);
        }
        .awiw-refiner-v3-source-host .awiw-v3-panel__notice { display:none; }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] .awiw-v3-panel__primary-fields {
            grid-template-columns:minmax(0,1fr);
        }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] .awiw-v3-panel__segments {
            grid-template-columns:repeat(3,minmax(0,1fr)); gap:5px;
        }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] .awiw-v3-panel__primary .awiw-v3-panel__segments button {
            height:auto; min-height:var(--awiw-v3-control-height-compact); padding:4px 5px;
            overflow:visible; font-size:var(--awiw-v3-font-action); font-weight:790;
            letter-spacing:.04em; line-height:1.15; overflow-wrap:anywhere;
            text-overflow:clip; white-space:normal;
        }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] .awiw-v3-panel__primary .awiw-v3-panel__segments button:nth-child(1).is-active {
            color:color-mix(in srgb,#72dfbd 82%,var(--awiw-v3-text));
            border-color:color-mix(in srgb,#72dfbd 48%,var(--awiw-v3-border-control));
            background:color-mix(in srgb,#379a7e 17%,var(--awiw-v3-selected));
        }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] .awiw-v3-panel__primary .awiw-v3-panel__segments button:nth-child(2).is-active {
            color:color-mix(in srgb,#be97ff 82%,var(--awiw-v3-text));
            border-color:color-mix(in srgb,#be97ff 48%,var(--awiw-v3-border-control));
            background:color-mix(in srgb,#7e52b8 18%,var(--awiw-v3-selected));
        }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] .awiw-v3-panel__primary .awiw-v3-panel__segments button:nth-child(3).is-active {
            color:color-mix(in srgb,#ffbe6a 82%,var(--awiw-v3-text));
            border-color:color-mix(in srgb,#ffbe6a 48%,var(--awiw-v3-border-control));
            background:color-mix(in srgb,#c98030 17%,var(--awiw-v3-selected));
        }
        .awiw-refiner-v3-mode-note {
            min-width:0; margin:-1px 1px 0; overflow:visible; color:var(--awiw-v3-muted);
            font-size:var(--awiw-v3-font-meta); line-height:1.35; overflow-wrap:anywhere;
            text-overflow:clip; white-space:normal;
        }
        .awiw-refiner-v3-presets {
            display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:4px;
        }
        .awiw-refiner-v3-presets button {
            height:auto; min-height:var(--awiw-v3-control-height-utility); padding:3px 4px;
            border-radius:999px; overflow:visible; color:var(--awiw-v3-muted); cursor:pointer;
            font-size:var(--awiw-v3-font-action); font-weight:760; letter-spacing:.06em;
            line-height:1.15; overflow-wrap:anywhere; text-overflow:clip; white-space:normal;
        }
        .awiw-refiner-v3-presets button.is-active {
            border-color:color-mix(in srgb,var(--awiw-v3-accent) 60%,var(--awiw-v3-border-base));
            color:var(--awiw-v3-text); background:var(--awiw-v3-accent-soft);
            box-shadow:inset 0 -1px 0 color-mix(in srgb,var(--awiw-v3-accent) 42%,transparent);
        }
        .awiw-refiner-v3-targets {
            display:grid; grid-template-columns:repeat(6,minmax(0,1fr)); gap:4px;
        }
        .awiw-refiner-v3-targets button {
            height:auto; min-height:var(--awiw-v3-control-height-utility); min-width:0; padding:3px;
            overflow:visible; color:var(--awiw-v3-muted); cursor:pointer;
            font-size:var(--awiw-v3-font-action); font-weight:780; letter-spacing:.035em;
            line-height:1.15; overflow-wrap:anywhere; text-overflow:clip; white-space:normal;
        }
        .awiw-refiner-v3-targets button.is-active {
            color:color-mix(in srgb,#ffbe6a 82%,var(--awiw-v3-text));
            border-color:color-mix(in srgb,#ffbe6a 48%,var(--awiw-v3-border-control));
            background:color-mix(in srgb,#c98030 17%,var(--awiw-v3-selected));
        }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] .awiw-v3-panel__overview {
            min-height:57px; padding:8px 9px; border-radius:9px;
        }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] .awiw-v3-panel__overview-title {
            margin-top:3px; line-height:1.25;
        }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] .awiw-v3-panel__overview-meta {
            margin-top:3px;
        }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] .awiw-v3-panel__overview > .awiw-v3-seed-status {
            min-height:0; margin-top:5px; padding:5px 0 0; grid-template-columns:auto auto minmax(0,1fr);
            gap:6px; border:0; border-top:1px solid var(--awiw-v3-border-subtle);
            border-radius:0; background:transparent;
        }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] .awiw-v3-panel__overview .awiw-v3-seed-status__state {
            grid-column:1; grid-row:1; font-size:var(--awiw-v3-font-meta);
        }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] .awiw-v3-panel__overview .awiw-v3-seed-status__value {
            grid-column:2; grid-row:1; font-size:var(--awiw-v3-font-control); text-align:left;
        }
        .awiw-v3-panel[data-awiw-v3-identity="refiner"] .awiw-v3-panel__overview .awiw-v3-seed-status__source {
            grid-column:3; grid-row:1; font-size:var(--awiw-v3-font-meta); text-align:right;
        }
        .awiw-refiner-v3-preview {
            height:auto; min-height:var(--awiw-v3-control-height-utility); padding:3px 8px;
            border-radius:999px; overflow:visible; color:var(--awiw-v3-muted); cursor:pointer;
            font-size:var(--awiw-v3-font-action); font-weight:800; letter-spacing:.04em;
            line-height:1.15; overflow-wrap:anywhere; text-overflow:clip; white-space:normal;
        }
        .awiw-refiner-v3-preview.is-active {
            color:var(--awiw-v3-text); border-color:color-mix(in srgb,var(--awiw-v3-accent) 55%,var(--awiw-v3-border-control));
            background:var(--awiw-v3-accent-soft);
        }
        @container awiw-refiner-v3 (max-width:360px) {
            .awiw-v3-panel[data-awiw-v3-identity="refiner"] .awiw-v3-panel__overview-title {
                overflow:visible; overflow-wrap:anywhere; text-overflow:clip; white-space:normal;
            }
            .awiw-refiner-v3-targets { grid-template-columns:repeat(3,minmax(0,1fr)); }
            .awiw-refiner-v3-section--model .awiw-v3-panel__fields,
            .awiw-refiner-v3-section--sampling .awiw-v3-panel__fields {
                grid-template-columns:repeat(2,minmax(0,1fr));
            }
            .awiw-refiner-v3-section--model
                .awiw-v3-panel__field[data-awiw-v3-field="refine_checkpoint"],
            .awiw-refiner-v3-section--model
                .awiw-v3-panel__field[data-awiw-v3-field="refine_diffusion_model"],
            .awiw-refiner-v3-section--sampling
                .awiw-v3-panel__field[data-awiw-v3-field="sampling_source"],
            .awiw-refiner-v3-section--sampling
                .awiw-v3-panel__field[data-awiw-v3-field="denoise"] {
                grid-column:1 / -1;
            }
            .awiw-refiner-v3-section--sampling
                .awiw-v3-panel__field[data-awiw-v3-field="steps"],
            .awiw-refiner-v3-section--sampling
                .awiw-v3-panel__field[data-awiw-v3-field="cfg"],
            .awiw-refiner-v3-section--sampling
                .awiw-v3-panel__field[data-awiw-v3-field="sampler_name"],
            .awiw-refiner-v3-section--sampling
                .awiw-v3-panel__field[data-awiw-v3-field="scheduler"] {
                grid-column:span 1;
            }
        }
        @container awiw-refiner-v3 (max-width:330px) {
            .awiw-refiner-v3-section--depth .awiw-v3-panel__fields,
            .awiw-refiner-v3-section--detection .awiw-v3-panel__fields,
            .awiw-refiner-v3-section--region .awiw-v3-panel__fields {
                grid-template-columns:repeat(2,minmax(0,1fr));
            }
            .awiw-refiner-v3-section--depth .awiw-v3-panel__field,
            .awiw-refiner-v3-section--detection .awiw-v3-panel__field,
            .awiw-refiner-v3-section--region .awiw-v3-panel__field {
                grid-column:span 1;
            }
            .awiw-refiner-v3-section--depth
                .awiw-v3-panel__field[data-awiw-v3-column-span="6"],
            .awiw-refiner-v3-section--detection
                .awiw-v3-panel__field[data-awiw-v3-column-span="6"],
            .awiw-refiner-v3-section--region
                .awiw-v3-panel__field[data-awiw-v3-column-span="6"] {
                grid-column:1 / -1;
            }
        }
        @container awiw-refiner-v3 (max-width:290px) {
            .awiw-refiner-v3-section .awiw-v3-panel__fields {
                grid-template-columns:minmax(0,1fr);
            }
            .awiw-refiner-v3-section .awiw-v3-panel__field {
                grid-column:1 / -1;
            }
        }
    `);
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
        layoutDetailMode: null,
        seedView: null,
        seedExecutionSignature: "",
    };
    NODE_STATES.set(node, state);
    return state;
}


function seedContext(state, values = null) {
    const source = resolveV3SeedSource(state.node, NODE_ID, app);
    const signature = v3SeedSourceSignature(source, 0);
    const currentMode = mode(
        values?.detail_mode
            ?? state.panel?.readWidget?.("detail_mode")
            ?? (state.node?.widgets ?? []).find((widget) => widget?.name === "detail_mode")?.value,
    );
    if (
        currentMode !== "polish"
        && state.lastExecution
        && state.seedExecutionSignature
        && state.seedExecutionSignature !== signature
    ) {
        state.lastExecution = null;
        state.seedExecutionSignature = "";
    }
    state.seedSource = source;
    return { signature, source, currentMode };
}


function seedPresentation(state, values) {
    const context = seedContext(state, values);
    const { source, currentMode } = context;
    const sourceMode = v3SeedSourceMode(source);
    const label = v3SeedSourceLabel(source, { local: "Implicit fixed seed" });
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
            source: `${sourceMode} · ${label}`,
            tone: "blocked",
        };
    }
    if (currentMode === "polish") {
        return {
            state: "SEED NOT USED",
            value: "—",
            source: "Polish is deterministic",
            tone: "unused",
        };
    }
    const executionSeed = Number.isFinite(state.lastExecution?.actualSeed)
        ? state.lastExecution.actualSeed
        : storedSeed?.value;
    const executionSeedSource = state.lastExecution?.seedSource ?? storedSeed?.source;
    if (Number.isFinite(executionSeed)) {
        const executionSource = executionSeedSource === "linked"
            ? (source.external
                ? `${sourceMode} · ${label}`
                : "WIRED · Linked execution seed")
            : "LOCAL · Implicit fixed seed";
        return {
            state: "LAST SEED",
            value: executionSeed,
            source: executionSource,
        };
    }
    return {
        state: "LAST SEED",
        value: "—",
        source: `${sourceMode} · ${label}`,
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


function sourceReady(state) {
    const status = state.source?.resolve?.()?.status ?? "missing";
    return !["missing", "missing-selection", "ambiguous"].includes(status);
}


function installPreviewPanel(node) {
    if (!isCanonicalNode(node)) return null;
    if (typeof globalThis.document?.createElement !== "function") return null;
    if (typeof node.addDOMWidget !== "function") return null;
    installStyles();
    const state = stateFor(node);
    if (state.panel && !state.panel.disposed) {
        state.layoutDetailMode = mode(
            (node.widgets ?? []).find((widget) => widget?.name === "detail_mode")?.value,
        );
        return refreshV3PanelLifecycle(state.panel);
    }
    installNodeHooks(node, state);
    const sourceHost = element("div", "awiw-refiner-v3-source-host");
    const seedView = createV3SeedStatusView();
    state.seedView = seedView;
    const presetRail = createPresetRail(state);
    const modeNote = createModeNote();
    const targetRail = createTargetRail(state);
    const previewAction = createPreviewButton(state);
    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "Image Refiner",
        subtitle: "Polish, refine, or repair only when chosen.",
        identity: "refiner",
        minimumWidth: 280,
        configurePresentation: "integrated",
        primaryFields: [{
            name: "detail_mode",
            label: "Mode",
            hideLabel: true,
            kind: "segmented",
            optionLabel: MODE_LABELS,
        }],
        status: (values) => {
            const seed = seedContext(state, values);
            const currentMode = mode(values.detail_mode);
            if (state.running) {
                return currentMode === "polish" ? "POLISHING" : (currentMode === "guided_refine" ? "REFINING" : "REPAIRING");
            }
            if (state.lastExecution) return executionBadge(state.lastExecution);
            const seedReady = currentMode === "polish" || !seed.source.blocked;
            return sourceReady(state) && seedReady ? "READY" : "PENDING";
        },
        overview: (values) => {
            seedContext(state, values);
            const execution = state.lastExecution;
            const currentMode = mode(values.detail_mode);
            if (state.running) {
                return {
                    eyebrow: `${MODE_LABELS[currentMode]} · RUNNING`,
                    badge: "WORKING",
                    title: currentMode === "polish"
                        ? "Applying deterministic source-preserving detail"
                        : currentMode === "guided_refine"
                            ? "Generating and transferring full-frame detail"
                            : "Detecting targets, merging masks, and repairing once",
                    meta: [currentMode === "polish"
                        ? `Strength ${values.polish_strength} · no sampler`
                        : currentMode === "guided_refine"
                            ? `Change ${values.denoise} · detail ${values.refine_strength} · lock ${values.structure_lock}`
                            : `${normalizedTargets(values.targets_json).join(" + ")} · one merged repair mask`],
                };
            }
            if (execution) {
                const depth = execution.mode === "object_fix"
                    ? depthGuidancePresentation(execution.samplingSettings?.depth_guidance)
                    : "";
                return {
                    eyebrow: `${MODE_LABELS[execution.mode]} · LAST RUN`,
                    badge: executionBadge(execution),
                    title: execution.message || "Refinement finished",
                    meta: [
                        effectSummary(execution),
                        samplingSummary(execution) || execution.samplingProfile || execution.samplingReason,
                        depth,
                    ].filter(Boolean),
                };
            }
            const modeSummary = currentMode === "polish"
                ? `Strength ${values.polish_strength} · deterministic · no sampler`
                : currentMode === "guided_refine"
                    ? `Change ${values.denoise} · detail ${values.refine_strength} · lock ${values.structure_lock}`
                    : `${normalizedTargets(values.targets_json).join(" + ")} · one merged repair mask`;
            return {
                eyebrow: `${MODE_LABELS[currentMode]} · READY`,
                badge: "NO RUN YET",
                title: currentMode === "polish"
                    ? "Ready for deterministic source-preserving polish"
                    : currentMode === "guided_refine"
                        ? "Ready for full-frame generative detail transfer"
                        : "Ready for one merged-mask object repair",
                meta: [modeSummary],
            };
        },
        compactBlocks: [
            { root: sourceHost },
            { root: modeNote.root, sync: (values) => modeNote.sync(values) },
            { root: presetRail.root, sync: (values) => presetRail.sync(values) },
            { root: targetRail.root, sync: (values) => targetRail.sync(values) },
        ],
        configureLabel: (values) => {
            const currentMode = mode(values.detail_mode);
            if (currentMode === "polish") return `Configure · polish · strength ${values.polish_strength}`;
            if (currentMode === "guided_refine") {
                return `Configure · refine · detail ${values.refine_strength} · lock ${values.structure_lock}`;
            }
            const targets = normalizedTargets(values.targets_json);
            return `Configure · object fix · ${targets.length === 1 ? targets[0].toLowerCase() : `${targets.length} targets`}`;
        },
        sections: [
            {
                title: "Source-safe polish",
                note: "A deterministic multi-scale detail and local-contrast pass. It never invokes diffusion.",
                noteLayout: "stacked",
                className: "awiw-refiner-v3-section awiw-refiner-v3-section--polish",
                columns: 1,
                visible: (values) => mode(values.detail_mode) === "polish",
                fields: [{ name: "polish_strength", label: "Polish strength" }],
            },
            {
                title: "Generative detail transfer",
                note: "Transfers generated detail across the full frame while locking source structure and color.",
                noteLayout: "stacked",
                className: "awiw-refiner-v3-section awiw-refiner-v3-section--transfer",
                columns: 2,
                visible: (values) => mode(values.detail_mode) === "guided_refine",
                fields: [
                    { name: "refine_strength", label: "Detail amount", wide: false },
                    { name: "structure_lock", label: "Structure lock", wide: false },
                ],
            },
            {
                title: "Refine model",
                note: "SOURCE uses the upstream model. Local overrides use the visible manual recipe as AUTO fallback.",
                noteLayout: "stacked",
                className: "awiw-refiner-v3-section awiw-refiner-v3-section--model",
                columns: 2,
                visible: (values) => mode(values.detail_mode) !== "polish",
                fields: [
                    {
                        name: "refine_model_source",
                        label: "Source",
                        kind: "select",
                        wide: false,
                    },
                    {
                        name: "refine_weight_dtype",
                        label: "Weight dtype",
                        wide: false,
                        disabled: (values) => String(values.refine_model_source) !== "diffusion",
                    },
                    {
                        name: "refine_checkpoint",
                        label: "Refinement checkpoint",
                        wide: false,
                        span: 2,
                        visible: (values) => String(values.refine_model_source) === "checkpoint",
                    },
                    {
                        name: "refine_diffusion_model",
                        label: "Refinement diffusion model",
                        wide: false,
                        span: 2,
                        visible: (values) => String(values.refine_model_source) === "diffusion",
                    },
                ],
            },
            {
                title: "Structure guide",
                note: "Compatible Lotus-D and Depth ControlNet add a depth lock; otherwise source-latent repair is used.",
                noteLayout: "stacked",
                className: "awiw-refiner-v3-section awiw-refiner-v3-section--depth",
                columns: 6,
                visible: (values) => mode(values.detail_mode) === "object_fix",
                fields: [
                    { name: "lotus_model", label: "Lotus-D model", wide: false, span: 3 },
                    { name: "lotus_vae", label: "Lotus VAE", wide: false, span: 3 },
                    { name: "depth_controlnet", label: "Depth ControlNet", wide: false, span: 6 },
                    { name: "control_strength", label: "Depth lock", wide: false, span: 2 },
                    { name: "control_start", label: "Start", wide: false, span: 2 },
                    { name: "control_end", label: "End", wide: false, span: 2 },
                ],
            },
            {
                title: "Detection",
                note: "Single images honor Max regions. Batches keep one frame-aligned union mask per image.",
                noteLayout: "stacked",
                className: "awiw-refiner-v3-section awiw-refiner-v3-section--detection",
                columns: 6,
                visible: (values) => mode(values.detail_mode) === "object_fix",
                fields: [
                    { name: "sam3_checkpoint", label: "SAM3 checkpoint", wide: false, span: 3 },
                    {
                        name: "custom_target",
                        label: "Custom target",
                        wide: false,
                        span: 3,
                        visible: (values) => normalizedTargets(values.targets_json).includes("CUSTOM"),
                    },
                    { name: "threshold", label: "Threshold", wide: false, span: 2 },
                    { name: "refine_iterations", label: "Mask refine", wide: false, span: 2 },
                    { name: "max_regions", label: "Max regions", wide: false, span: 2 },
                ],
            },
            {
                title: "Sampling",
                note: "AUTO inherits Sampler Studio only with SOURCE. Change amount always stays local.",
                noteLayout: "stacked",
                className: "awiw-refiner-v3-section awiw-refiner-v3-section--sampling",
                columns: 6,
                visible: (values) => mode(values.detail_mode) !== "polish",
                fields: [
                    {
                        name: "sampling_source",
                        label: "Sampling recipe",
                        kind: "segmented",
                        wide: false,
                        span: 6,
                        hint: (values) => values.sampling_source === "auto"
                            ? (values.refine_model_source === "source" ? "UPSTREAM AUTO" : "LOCAL MANUAL FALLBACK")
                            : "VISIBLE VALUES",
                        optionLabel: { auto: "AUTO", manual: "MANUAL" },
                    },
                    {
                        name: "steps", label: "Steps", wide: false, span: 2,
                        disabled: (values) => values.sampling_source === "auto" && values.refine_model_source === "source",
                    },
                    {
                        name: "cfg", label: "CFG", wide: false, span: 2,
                        disabled: (values) => values.sampling_source === "auto" && values.refine_model_source === "source",
                    },
                    {
                        name: "denoise",
                        label: (values) => mode(values.detail_mode) === "guided_refine" ? "Change amount" : "Denoise",
                        wide: false,
                        span: 2,
                    },
                    {
                        name: "sampler_name", label: "Sampler", wide: false, span: 3,
                        disabled: (values) => values.sampling_source === "auto" && values.refine_model_source === "source",
                    },
                    {
                        name: "scheduler", label: "Scheduler", wide: false, span: 3,
                        disabled: (values) => values.sampling_source === "auto" && values.refine_model_source === "source",
                    },
                ],
            },
            {
                title: "Region crop + blend",
                note: "OBJECT FIX crops once around the merged mask and composites with a feathered edge.",
                noteLayout: "stacked",
                className: "awiw-refiner-v3-section awiw-refiner-v3-section--region",
                columns: 6,
                visible: (values) => mode(values.detail_mode) === "object_fix",
                fields: [
                    { name: "guide_size", label: "Guide size", wide: false, span: 3 },
                    { name: "max_size", label: "Max size", wide: false, span: 3 },
                    { name: "crop_padding", label: "Padding", wide: false, span: 2 },
                    { name: "mask_grow", label: "Mask grow", wide: false, span: 2 },
                    { name: "feather", label: "Feather", wide: false, span: 2 },
                ],
            },
        ],
        footer: "Anythingwhatiwant",
    });
    if (!panel) return null;
    state.panel = panel;
    ACTIVE_STATES.add(state);
    panel.header.setActions(previewAction.button);
    panel.overviewRoot.append(seedView.root);
    state.layoutDetailMode = mode(panel.readWidget("detail_mode"));
    panel.addSyncHook((values) => {
        const currentDetailMode = mode(values.detail_mode);
        if (currentDetailMode !== state.layoutDetailMode) {
            state.layoutDetailMode = currentDetailMode;
            panel.layout.resetManualHeight("configure");
        }
        previewAction.sync(values);
        syncV3SeedStatusView(seedView, seedPresentation(state, values));
    });
    state.source = createV3ImageSourcePicker({
        node,
        panel,
        appObject: app,
        inputName: "image",
        label: "Image source",
        automatic: AUTO_IMAGE_SOURCE,
        empty: "No VAE Decode image",
        onChange() { invalidateExecution(state); },
    });
    sourceHost.replaceChildren(state.source.root);
    panel.layout.invalidate("source-picker-mounted");
    panel.addDisposeHook(() => {
        if (state.panel === panel) state.panel = null;
        if (state.seedView === seedView) state.seedView = null;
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
    MODE_PRESETS,
    NODE_ID,
    activePreset,
    installPreviewPanel,
    normalizedTargets,
    parseExecution,
    seedPresentation,
    stateFor as getImageRefinerV3State,
};

import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { element, installStyleOnce } from "../_awiw_core/dom.js";
import {
    mountV3Panel,
    refreshV3PanelLifecycle,
} from "../_awiw_core/v3_panel.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";
import {
    firstExecutionValue,
    uniquelyMatchedExecutionItem,
} from "../_awiw_core/v3_execution.js";


const NODE_ID = "Anythingwhatiwant_NumberSlider";
const EXTENSION_NAME = "Anythingwhatiwant.NumberSlider";
const STYLE_ID = "anythingwhatiwant-number-slider-style";
const MAX_ABS_VALUE = 1e9;
const MAX_PRECISION = 4;
const MAX_STEP = 1e6;
const SETTING_NAMES = Object.freeze([
    "is_int",
    "randomize",
    "value",
    "min_value",
    "max_value",
    "precision",
    "step",
]);
const ACTIVE_STATES = new Set();
const NODE_STATES = new WeakMap();


registerV3PanelThemeExtension(app);


installStyleOnce(STYLE_ID, `
    .awiw-number-v3-panel { font-size:11px; line-height:1.35; }
    .awiw-number-v3-panel .awiw-v3-panel__content { gap:7px; padding:9px; }
    .awiw-number-v3-control { display:grid; min-width:0; gap:4px; }
    .awiw-number-v3-value-card {
        display:grid; min-width:0; padding:7px 10px 5px;
        border:1px solid color-mix(in srgb,var(--awiw-v3-accent) 22%,var(--awiw-v3-border-base));
        border-radius:10px;
        background:
            radial-gradient(circle at 100% 0%,color-mix(in srgb,var(--awiw-v3-accent) 10%,transparent),transparent 48%),
            linear-gradient(145deg,var(--awiw-v3-surface-raised),color-mix(in srgb,var(--awiw-v3-surface-recessed) 38%,var(--awiw-v3-surface-raised)));
        box-shadow:inset 2px 0 var(--awiw-v3-accent),var(--awiw-v3-card-shadow); gap:1px;
    }
    .awiw-number-v3-value-card[data-tone="error"] {
        border-color:var(--awiw-v3-warning-border); box-shadow:inset 2px 0 var(--awiw-v3-warning);
    }
    .awiw-number-v3-value-head { display:flex; min-width:0; align-items:center;
        justify-content:space-between; gap:8px; }
    .awiw-number-v3-value-head > span { color:var(--awiw-v3-accent); font-size:8px;
        font-weight:820; letter-spacing:.085em; text-transform:uppercase; }
    .awiw-number-v3-value-head .awiw-number-v3-value-type { flex:0 0 auto; font-size:7.5px; }
    .awiw-number-v3-value-card[data-tone="error"] .awiw-number-v3-value-head > span {
        color:var(--awiw-v3-warning);
    }
    .awiw-number-v3-value-card input {
        height:auto !important; min-height:25px; padding:0 !important; border:0 !important;
        color:var(--awiw-v3-text); background:transparent !important;
        font-family:"SFMono-Regular",Consolas,"Liberation Mono",monospace;
        font-size:20px; font-variant-numeric:tabular-nums; font-weight:720;
        letter-spacing:-.025em; line-height:1.1;
    }
    .awiw-number-v3-slider { height:18px !important; padding:0 !important; border:0 !important;
        accent-color:var(--awiw-v3-accent); background:transparent !important; cursor:pointer; }
    .awiw-number-v3-slider:disabled { cursor:default; opacity:.5; }
    .awiw-number-v3-meta { display:flex; justify-content:space-between; min-width:0; gap:9px;
        color:var(--awiw-v3-muted); font-size:8px; font-variant-numeric:tabular-nums; }
    .awiw-number-v3-meta span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .awiw-number-v3-meta [data-tone="error"] { color:var(--awiw-v3-error); }

`);


function isCanonicalNode(node) {
    return String(node?.comfyClass ?? node?.type ?? "") === NODE_ID;
}


function finiteNumber(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}


function roundHalfUp(value) {
    const number = finiteNumber(value, 0);
    return number >= 0 ? Math.floor(number + 0.5) : Math.ceil(number - 0.5);
}


function precisionValue(value) {
    return Math.max(0, Math.min(MAX_PRECISION, roundHalfUp(finiteNumber(value, 2))));
}


function rangeState(values) {
    const minimum = finiteNumber(values.min_value, 0);
    const maximum = finiteNumber(values.max_value, 1);
    if (minimum > maximum) return { valid: false, message: "Min must not exceed max" };
    if (Boolean(values.is_int)) {
        const low = Math.ceil(minimum);
        const high = Math.floor(maximum);
        return low <= high
            ? { valid: true, low, high }
            : { valid: false, message: "Range contains no integer" };
    }
    const scale = 10 ** precisionValue(values.precision);
    const lowTick = Math.ceil(minimum * scale - Number.EPSILON);
    const highTick = Math.floor(maximum * scale + Number.EPSILON);
    return lowTick <= highTick
        ? { valid: true, low: lowTick / scale, high: highTick / scale, scale }
        : { valid: false, message: "No value fits this precision" };
}


function normalizedValue(value, values) {
    const range = rangeState(values);
    if (!range.valid) return finiteNumber(values.value, 0);
    if (Boolean(values.is_int)) {
        return Math.min(range.high, Math.max(range.low, roundHalfUp(value)));
    }
    const scale = range.scale ?? 10 ** precisionValue(values.precision);
    const tick = roundHalfUp(finiteNumber(value, values.value) * scale);
    return Math.min(range.high, Math.max(range.low, tick / scale));
}


function normalizedSetting(name, rawValue, fallback) {
    const number = finiteNumber(rawValue, fallback);
    if (name === "precision") return Math.max(0, Math.min(MAX_PRECISION, roundHalfUp(number)));
    if (name === "step") return Math.max(.0001, Math.min(MAX_STEP, number));
    return Math.max(-MAX_ABS_VALUE, Math.min(MAX_ABS_VALUE, number));
}


function writeTypeValue(value, values, controller, state = null) {
    const isInt = Boolean(value);
    if (state) state.lastExecution = null;
    controller.writeWidget("is_int", isInt);
    const next = { ...values, is_int: isInt };
    controller.writeWidget("value", normalizedValue(values.value, next));
    return true;
}


function writeRangeValue(name, rawValue, values, controller, state = null) {
    const nextValue = normalizedSetting(name, rawValue, values[name]);
    if (state) state.lastExecution = null;
    controller.writeWidget(name, nextValue);
    const next = { ...values, [name]: nextValue };
    if (rangeState(next).valid) {
        controller.writeWidget("value", normalizedValue(values.value, next));
    }
    return true;
}


function formatValue(value, values) {
    if (!Number.isFinite(Number(value))) return "—";
    return Boolean(values.is_int)
        ? String(roundHalfUp(value))
        : Number(value).toFixed(precisionValue(values.precision));
}


function settingsSignature(values) {
    return SETTING_NAMES.map((name) => String(values[name] ?? "")).join("\u0000");
}


function payload(output) {
    return output?.ui && typeof output.ui === "object" ? output.ui : (output ?? {});
}


function parseExecution(output, signature) {
    const source = payload(output);
    const value = Number(firstExecutionValue(source, "number_slider_value"));
    const type = String(firstExecutionValue(source, "number_slider_type", ""));
    const random = Boolean(firstExecutionValue(source, "number_slider_random", false));
    if (!Number.isFinite(value) || !["FLOAT", "INT"].includes(type)) return null;
    return { random, signature, type, value };
}


function typeAllows(type, wanted) {
    if (typeof type !== "string") return true;
    const types = type.split(",").map((item) => item.trim());
    return types.includes("*") || types.includes(wanted);
}


function applyOutputType(state, values, { disconnect = false } = {}) {
    const type = Boolean(values.is_int) ? "INT" : "FLOAT";
    const output = state.node?.outputs?.[0];
    if (!output) return type;
    if (disconnect && Array.isArray(output.links)) {
        for (const linkId of [...output.links]) {
            const link = state.node.graph?.links?.[linkId] ?? app.graph?.links?.[linkId];
            const target = state.node.graph?.getNodeById?.(link?.target_id)
                ?? app.graph?.getNodeById?.(link?.target_id);
            const targetType = target?.inputs?.[link?.target_slot]?.type;
            if (targetType !== undefined && !typeAllows(targetType, type)) {
                (state.node.graph ?? app.graph)?.removeLink?.(linkId);
            }
        }
    }
    output.type = type;
    output.name = "number";
    return type;
}


function stateFor(node) {
    let state = NODE_STATES.get(node);
    if (state) return state;
    state = {
        executionInstalled: false,
        lastExecution: null,
        lastOutputType: null,
        node,
        panel: null,
        panelDisposeOwner: null,
        ui: null,
    };
    NODE_STATES.set(node, state);
    return state;
}


function valuesFor(state) {
    return state.panel?.values?.() ?? Object.fromEntries(
        (state.node?.widgets ?? [])
            .filter((widget) => SETTING_NAMES.includes(String(widget?.name)))
            .map((widget) => [widget.name, widget.value]),
    );
}


function executionFor(state, values = valuesFor(state)) {
    if (!Boolean(values.randomize)) return null;
    return state.lastExecution?.random === true
        && state.lastExecution.signature === settingsSignature(values)
        ? state.lastExecution
        : null;
}


function acceptExecution(state, output) {
    if (!state?.panel || state.panel.disposed || !ACTIVE_STATES.has(state)) return false;
    const values = valuesFor(state);
    const execution = parseExecution(output, settingsSignature(values));
    if (!execution) return false;
    const expectedType = Boolean(values.is_int) ? "INT" : "FLOAT";
    if (execution.type !== expectedType || execution.random !== Boolean(values.randomize)) {
        return false;
    }
    state.lastExecution = execution.random ? execution : null;
    const slot = state.node.outputs?.[0];
    if (slot) {
        slot.type = execution.type;
        slot.name = "number";
    }
    state.panel?.sync();
    return true;
}


function installExecutionHook(state) {
    if (state.executionInstalled) return;
    const previous = state.node.onExecuted;
    state.node.onExecuted = function (output, ...args) {
        const result = previous?.call(this, output, ...args);
        acceptExecution(state, output);
        return result;
    };
    state.executionInstalled = true;
}


function createNumberControl(state) {
    const root = element("section", "awiw-number-v3-control");
    const card = element("div", "awiw-number-v3-value-card");
    const head = element("div", "awiw-number-v3-value-head");
    const label = element("span", "", "Fixed output");
    const type = element("span", "awiw-number-v3-value-type", "FLOAT");
    head.append(label, type);
    const input = element("input");
    input.type = "text";
    input.inputMode = "decimal";
    input.setAttribute("aria-label", "Number value");
    card.append(head, input);
    const slider = element("input", "awiw-number-v3-slider");
    slider.type = "range";
    slider.setAttribute("aria-label", "Number slider");
    const meta = element("div", "awiw-number-v3-meta");
    const status = element("span", "", "Fixed value is ready");
    const bounds = element("span", "", "0 — 1");
    meta.append(status, bounds);
    root.append(card, slider, meta);

    const commit = (raw) => {
        const values = valuesFor(state);
        if (Boolean(values.randomize)) return state.panel?.sync();
        const number = Number(raw);
        if (!Number.isFinite(number)) return state.panel?.sync();
        const normalized = normalizedValue(number, values);
        state.lastExecution = null;
        state.panel?.writeWidget("value", normalized);
    };
    input.addEventListener("change", () => commit(input.value.trim()));
    input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            event.preventDefault();
            commit(input.value.trim());
            input.blur?.();
        } else if (event.key === "Escape") {
            event.preventDefault();
            state.panel?.sync();
            input.blur?.();
        }
    });
    const wheel = (event) => {
        event.preventDefault();
        event.stopPropagation();
        const values = valuesFor(state);
        if (Boolean(values.randomize) || !event.deltaY) return;
        const movement = Boolean(values.is_int) ? 1 : Math.max(.0001, finiteNumber(values.step, .01));
        commit(finiteNumber(values.value, .5) + (event.deltaY < 0 ? movement : -movement));
    };
    input.addEventListener("wheel", wheel);
    slider.addEventListener("wheel", wheel);
    slider.addEventListener("input", () => commit(slider.value));

    return {
        root,
        input,
        slider,
        status,
        bounds,
        card,
        label,
        type,
        sync(values) {
            const random = Boolean(values.randomize);
            const range = rangeState(values);
            const execution = executionFor(state, values);
            label.textContent = !range.valid
                ? "Check range"
                : random
                    ? (execution ? "Last random result" : "Next random value")
                    : "Fixed output";
            type.textContent = Boolean(values.is_int) ? "INT" : "FLOAT";
            card.dataset.tone = !range.valid ? "error" : (execution ? "result" : (random ? "random" : "fixed"));
            const visible = random ? execution?.value : normalizedValue(values.value, values);
            if (globalThis.document?.activeElement !== input || random) {
                input.value = visible === undefined ? "—" : formatValue(visible, values);
            }
            input.readOnly = random;
            slider.disabled = random || !range.valid;
            if (range.valid) {
                slider.min = String(range.low);
                slider.max = String(range.high);
                slider.step = String(Boolean(values.is_int) ? 1 : Math.max(.0001, finiteNumber(values.step, .01)));
                slider.value = String(Math.min(range.high, Math.max(range.low, finiteNumber(values.value, .5))));
                bounds.textContent = `${formatValue(range.low, values)} — ${formatValue(range.high, values)}`;
                status.dataset.tone = random ? "random" : "default";
                status.textContent = random
                    ? (execution ? "Next run draws again" : "Backend draws at execution")
                    : `Wheel / slider step · ${formatValue(Boolean(values.is_int) ? 1 : values.step, values)}`;
            } else {
                bounds.textContent = "Invalid range";
                status.dataset.tone = "error";
                status.textContent = range.message;
            }
        },
    };
}


function installPreviewPanel(node) {
    if (!isCanonicalNode(node)) return null;
    if (typeof globalThis.document?.createElement !== "function") return null;
    if (typeof node.addDOMWidget !== "function") return null;
    const state = stateFor(node);
    installExecutionHook(state);
    if (state.panel && !state.panel.disposed) {
        return refreshV3PanelLifecycle(state.panel);
    }
    let control = state.ui?.control ?? null;
    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "Number Slider",
        subtitle: "One control, exactly the number you need.",
        identity: "number",
        configurePresentation: "integrated",
        compactBlocks: [{
            create() {
                control = createNumberControl(state);
                return control;
            },
        }],
        status: (values) => {
            const type = Boolean(values.is_int) ? "INT" : "FLOAT";
            const range = rangeState(values);
            if (!range.valid) return "CHECK";
            const stateLabel = executionFor(state, values)
                ? "RESULT"
                : (Boolean(values.randomize) ? "RANDOM" : "FIXED");
            return `${type} · ${stateLabel}`;
        },
        configureLabel: (values) => {
            if (!rangeState(values).valid) return "Configure · Check range";
            const type = Boolean(values.is_int) ? "INT" : "FLOAT";
            return `Configure · ${type} · ${Boolean(values.randomize) ? "Random" : "Fixed"}`;
        },
        sections: [{
            title: "Number settings",
            note: "Range and precision constrain output; step controls fixed edits",
            className: "awiw-number-v3-settings-section",
            columns: 4,
            fields: [
                {
                    name: "is_int",
                    label: "Number type",
                    kind: "segmented",
                    values: [false, true],
                    optionLabel: { false: "FLOAT", true: "INT" },
                    writeValue: (value, values, controller) => (
                        writeTypeValue(value, values, controller, state)
                    ),
                    wide: false,
                    span: 2,
                },
                {
                    name: "randomize",
                    label: "Value mode",
                    kind: "segmented",
                    values: [false, true],
                    optionLabel: { false: "FIXED", true: "RANDOM" },
                    writeValue: (value, _values, controller) => {
                        state.lastExecution = null;
                        controller.writeWidget("randomize", Boolean(value));
                        return true;
                    },
                    wide: false,
                    span: 2,
                },
                {
                    name: "min_value",
                    label: "Minimum",
                    wide: false,
                    writeValue: (value, values, controller) => (
                        writeRangeValue("min_value", value, values, controller, state)
                    ),
                },
                {
                    name: "max_value",
                    label: "Maximum",
                    wide: false,
                    writeValue: (value, values, controller) => (
                        writeRangeValue("max_value", value, values, controller, state)
                    ),
                },
                {
                    name: "precision",
                    label: "Decimal precision",
                    wide: false,
                    disabled: (values) => Boolean(values.is_int),
                    writeValue: (value, values, controller) => (
                        writeRangeValue("precision", value, values, controller, state)
                    ),
                },
                {
                    name: "step",
                    label: "Wheel / slider step",
                    wide: false,
                    disabled: (values) => Boolean(values.is_int),
                    writeValue: (value, values, controller) => (
                        writeRangeValue("step", value, values, controller, state)
                    ),
                },
            ],
        }],
        footer: "Anythingwhatiwant",
    });
    if (!panel) return null;
    panel.root.classList.add("awiw-number-v3-panel");
    state.panel = panel;
    ACTIVE_STATES.add(state);
    if (state.ui?.panel !== panel) {
        state.ui = { control, panel };
        panel.addSyncHook((values) => {
            const nextType = Boolean(values.is_int) ? "INT" : "FLOAT";
            const disconnect = state.lastOutputType !== null && state.lastOutputType !== nextType;
            applyOutputType(state, values, { disconnect });
            state.lastOutputType = nextType;
        });
    }
    if (state.panelDisposeOwner !== panel) {
        state.panelDisposeOwner = panel;
        panel.addDisposeHook(() => {
            ACTIVE_STATES.delete(state);
            if (state.panel === panel) state.panel = null;
            if (state.panelDisposeOwner === panel) state.panelDisposeOwner = null;
        });
    }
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


app.registerExtension({
    name: EXTENSION_NAME,
    nodeCreated(node) { installPreviewPanel(node); },
    loadedGraphNode(node) { installPreviewPanel(node); },
});


export {
    EXTENSION_NAME,
    MAX_ABS_VALUE,
    MAX_PRECISION,
    MAX_STEP,
    NODE_ID,
    applyOutputType,
    formatValue,
    installPreviewPanel,
    normalizedValue,
    normalizedSetting,
    parseExecution,
    rangeState,
    stateFor as getNumberSliderV3State,
};

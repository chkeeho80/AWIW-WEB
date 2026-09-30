import { app } from "/scripts/app.js";
import {
    element,
    installStyleOnce,
    setNativeWidgetValue,
} from "../_awiw_core/dom.js";
import {
    createV3PanelActions,
    createV3PanelNotice,
    createV3PanelSection,
    mountV3Panel,
} from "../_awiw_core/v3_panel.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";


const NODE_ID = "Anythingwhatiwant_ResolutionStudio";
const EXTENSION_NAME = "Anythingwhatiwant.ResolutionStudio";
const PRESET_WIDGET_NAME = "preset";
const API_BASE = "/anythingwhatiwant/resolution-presets";
const PRESET_SAVE_API = `${API_BASE}/save`;
const PRESET_DELETE_API = `${API_BASE}/delete`;
const PRESET_RECENT_API = `${API_BASE}/recent`;
const RESOLUTION_CHANGE_EVENT = "anythingwhatiwant:resolution-change";
const STYLE_ID = "anythingwhatiwant-resolution-studio-style";
const NODE_STATES = new WeakMap();
const LIVE_NODE_STATES = new Set();
const CONFIGURE_WRAPPED_NODE_TYPES = new WeakSet();
const DIMENSION_WIDGET_NAMES = Object.freeze([
    "custom_width",
    "custom_height",
    "swapped",
    "output_scale",
]);
const OUTPUT_SCALE_MULTIPLIERS = Object.freeze({ base: 1, "2x": 2, "3x": 3, "4x": 4 });
const OUTPUT_SCALE_ORDER = Object.freeze(["base", "2x", "3x", "4x"]);
const MIN_DIMENSION = 1;
const MAX_OUTPUT_AXIS = 65536;
const ASPECT_RATIOS = Object.freeze([
    { value: "square_1_1", width: 1, height: 1 },
    { value: "portrait_1_2", width: 1, height: 2 },
    { value: "portrait_2_3", width: 2, height: 3 },
    { value: "portrait_3_4", width: 3, height: 4 },
    { value: "portrait_4_5", width: 4, height: 5 },
    { value: "portrait_5_7", width: 5, height: 7 },
    { value: "portrait_9_16", width: 9, height: 16 },
    { value: "landscape_3_2", width: 3, height: 2 },
    { value: "landscape_4_3", width: 4, height: 3 },
    { value: "landscape_5_4", width: 5, height: 4 },
    { value: "landscape_7_5", width: 7, height: 5 },
    { value: "wide_2_1", width: 2, height: 1 },
    { value: "wide_16_9", width: 16, height: 9 },
    { value: "ultrawide_21_9", width: 21, height: 9 },
]);
const ASPECT_RATIO_MAP = new Map(ASPECT_RATIOS.map((ratio) => [ratio.value, ratio]));
const ASPECT_RATIO_BY_PAIR = new Map([
    ["1:1", "square_1_1"],
    ["2:3", "portrait_2_3"],
    ["3:4", "portrait_3_4"],
    ["4:5", "portrait_4_5"],
    ["9:16", "portrait_9_16"],
    ["3:2", "landscape_3_2"],
    ["4:3", "landscape_4_3"],
    ["5:4", "landscape_5_4"],
    ["16:9", "wide_16_9"],
    ["1:2", "portrait_1_2"],
    ["5:7", "portrait_5_7"],
    ["7:5", "landscape_7_5"],
    ["2:1", "wide_2_1"],
    ["21:9", "ultrawide_21_9"],
]);
const MODE_LABELS = Object.freeze({
    preset: "Preset",
    custom: "Custom",
});
const ASPECT_RATIO_LABELS = Object.freeze({
    square_1_1: "Square · 1:1",
    portrait_1_2: "Portrait · 1:2",
    portrait_2_3: "Portrait · 2:3",
    portrait_3_4: "Portrait · 3:4",
    portrait_4_5: "Portrait · 4:5",
    portrait_5_7: "Portrait · 5:7",
    portrait_9_16: "Portrait · 9:16",
    landscape_3_2: "Landscape · 3:2",
    landscape_4_3: "Landscape · 4:3",
    landscape_5_4: "Landscape · 5:4",
    landscape_7_5: "Landscape · 7:5",
    wide_2_1: "Wide · 2:1",
    wide_16_9: "Wide · 16:9",
    ultrawide_21_9: "Ultrawide · 21:9",
});
const ALIGNMENT_LABELS = Object.freeze({
    off: "Off",
    8: "8",
    16: "16",
    32: "32",
    64: "64",
});
const OUTPUT_SCALE_LABELS = Object.freeze({
    base: "Base",
    "2x": "2x",
    "3x": "3x",
    "4x": "4x",
});
const RESIZE_POLICY_LABELS = Object.freeze({
    downscale_only: "Downscale",
    allow_enlarge: "Allow enlarge",
});
const RESIZE_FIT_LABELS = Object.freeze({
    center_crop: "Center crop",
    stretch: "Stretch",
});


registerV3PanelThemeExtension(app);


function installStyles() {
    installStyleOnce(STYLE_ID, `
        .awiw-resolution-v3-panel {
            font-size:11px;
            line-height:1.35;
        }
        .awiw-resolution-v3-panel > .awiw-v3-panel__content {
            gap:7px;
            padding:9px;
        }
        .awiw-resolution-v3-panel .awiw-v3-panel__primary-actions button {
            width:34px;
            height:29px;
        }
        .awiw-resolution-v3-panel .awiw-v3-panel__overview-title {
            font-family:"Cascadia Mono","SFMono-Regular",Consolas,monospace;
            font-size:16px;
            font-weight:740;
            letter-spacing:-.035em;
        }
        .awiw-resolution-v3-panel .awiw-v3-panel__overview-meta {
            font-size:8px;
        }
        .awiw-resolution-v3-panel .awiw-v3-panel__projection-rail {
            gap:4px;
        }
        .awiw-resolution-v3-panel .awiw-v3-panel__projection-rail button {
            min-height:31px;
            padding:3px 4px;
        }
        .awiw-resolution-v3-panel .awiw-v3-panel__projection-label {
            font-size:8px;
        }
        .awiw-resolution-v3-panel .awiw-v3-panel__projection-value {
            font-family:"Cascadia Mono","SFMono-Regular",Consolas,monospace;
            font-size:7.5px;
        }
    `);
}


function isCanonicalNode(node) {
    return node?.comfyClass === NODE_ID || node?.type === NODE_ID;
}


function presetRecordsFromNodeDefinition(node) {
    const nodeData = node?.constructor?.nodeData;
    const spec = nodeData?.inputs?.[PRESET_WIDGET_NAME]
        ?? nodeData?.input?.required?.[PRESET_WIDGET_NAME]?.[1]
        ?? nodeData?.input?.optional?.[PRESET_WIDGET_NAME]?.[1];
    return Array.isArray(spec?.awiw_resolution_preset_options)
        ? spec.awiw_resolution_preset_options
        : [];
}


function normalizedPresetRecords(records) {
    const normalized = [];
    const seen = new Set();
    for (const record of Array.isArray(records) ? records : []) {
        if (!record || typeof record !== "object") continue;
        const name = String(record.name ?? "").trim();
        const width = Math.round(Number(record.width));
        const height = Math.round(Number(record.height));
        const alignment = Math.round(Number(record.alignment));
        if (
            !name
            || seen.has(name)
            || !Number.isInteger(width)
            || !Number.isInteger(height)
            || width < 1
            || height < 1
            || ![0, 8, 16, 32, 64].includes(alignment)
        ) continue;
        seen.add(name);
        normalized.push({ name, width, height, alignment });
    }
    return normalized;
}


function presetLabel(record) {
    return record ? `${record.name} · ${record.width} × ${record.height}` : "";
}


function stateFor(node) {
    let state = NODE_STATES.get(node);
    if (state) return state;
    state = {
        acceptedName: "",
        applyingPreset: false,
        busy: false,
        canvas: null,
        controller: null,
        editor: null,
        editorDraft: null,
        editorMode: null,
        editorNameAutomatic: true,
        lastEditedAxis: "width",
        hydrated: false,
        hydrateGeneration: 0,
        hydrationStarted: false,
        mutationGeneration: 0,
        notice: null,
        pendingDelete: false,
        records: new Map(),
        request: apiRequest,
        revision: null,
        wrappedWidgets: new WeakSet(),
        removalWrapped: false,
        getOptionLabel(value) {
            const name = value == null ? "" : String(value);
            return presetLabel(state.records.get(name)) || name;
        },
    };
    state.liveEntry = { node, state };
    NODE_STATES.set(node, state);
    LIVE_NODE_STATES.add(state.liveEntry);
    return state;
}


async function apiRequest(path, options = {}) {
    let comfyApi = null;
    try {
        ({ api: comfyApi } = await import("/scripts/api.js"));
    } catch { /* Frontend tests use the fetch fallback. */ }
    const response = comfyApi?.fetchApi
        ? await comfyApi.fetchApi(path, options)
        : await globalThis.fetch(path, options);
    let payload = {};
    try { payload = await response.json(); } catch { payload = {}; }
    if (!response.ok) {
        const error = new Error(
            payload.error || `Resolution Studio request failed with HTTP ${response.status}.`,
        );
        error.code = payload.code;
        error.currentRevision = payload.current_revision;
        throw error;
    }
    return payload;
}


function widgetMap(node) {
    return new Map(
        (Array.isArray(node?.widgets) ? node.widgets : [])
            .filter((widget) => widget?.name)
            .map((widget) => [widget.name, widget]),
    );
}


function selectedRecord(node, state = stateFor(node)) {
    const name = String(widgetMap(node).get(PRESET_WIDGET_NAME)?.value ?? "");
    return state.records.get(name) ?? null;
}


function updatePresetWidgetOptions(node, state) {
    const presetWidget = widgetMap(node).get(PRESET_WIDGET_NAME);
    if (!presetWidget) return false;
    presetWidget.options ??= {};
    presetWidget.options.getOptionLabel = state.getOptionLabel;
    const names = [...state.records.keys()];
    const current = String(presetWidget.value ?? "");
    if (current && !names.includes(current)) names.push(current);
    presetWidget.options.values = names;
    return true;
}


function replaceLibrarySnapshot(node, state, payload) {
    if (Array.isArray(payload?.presets)) {
        const records = normalizedPresetRecords(payload.presets);
        state.records = new Map(records.map((record) => [record.name, record]));
    }
    state.revision = payload?.revision ?? state.revision;
    state.hydrated = true;
    updatePresetWidgetOptions(node, state);
    state.controller?.sync();
    return state.records;
}


function broadcastLibrarySnapshot(originNode, payload) {
    for (const entry of [...LIVE_NODE_STATES]) {
        if (!entry?.node || !entry?.state || entry.state.controller?.disposed) {
            LIVE_NODE_STATES.delete(entry);
            continue;
        }
        if (entry.node === originNode) continue;
        replaceLibrarySnapshot(entry.node, entry.state, payload);
    }
}


function preserveComboValue(widget, value) {
    if (!widget?.options || !Array.isArray(widget.options.values)) return;
    if (!widget.options.values.includes(value)) {
        widget.options.values = [...widget.options.values, value];
    }
}


function greatestCommonDivisor(left, right) {
    let a = Math.abs(left);
    let b = Math.abs(right);
    while (b) [a, b] = [b, a % b];
    return a || 1;
}


function leastCommonMultiple(left, right) {
    return Math.abs(left * right) / greatestCommonDivisor(left, right);
}


function clampDimension(value, fallback = 1024) {
    const number = Math.round(Number(value));
    if (!Number.isFinite(number)) return fallback;
    return Math.min(MAX_OUTPUT_AXIS, Math.max(MIN_DIMENSION, number));
}


function normalizedAlignment(value) {
    const text = String(value ?? "off");
    return ["off", "8", "16", "32", "64"].includes(text) ? text : "off";
}


function alignmentNumber(value) {
    const normalized = normalizedAlignment(value);
    return normalized === "off" ? 0 : Number(normalized);
}


function ratioDimensionsNearAxis(ratioValue, axis, rawTarget, alignment) {
    const ratio = typeof ratioValue === "string"
        ? ASPECT_RATIO_MAP.get(ratioValue)
        : ratioValue;
    if (!ratio) return null;
    const target = clampDimension(rawTarget);
    const widthUnit = ratio.width;
    const heightUnit = ratio.height;
    const axisUnit = axis === "height" ? heightUnit : widthUnit;
    const maxScale = Math.max(
        1,
        Math.floor(MAX_OUTPUT_AXIS / Math.max(widthUnit, heightUnit)),
    );
    const grid = alignmentNumber(alignment);
    let scaleStep = 1;
    if (grid) {
        const widthStep = grid / greatestCommonDivisor(grid, widthUnit);
        const heightStep = grid / greatestCommonDivisor(grid, heightUnit);
        scaleStep = leastCommonMultiple(widthStep, heightStep);
    }
    const maximumAlignedScale = Math.floor(maxScale / scaleStep) * scaleStep;
    let scale;
    if (maximumAlignedScale >= scaleStep) {
        scale = Math.round((target / axisUnit) / scaleStep) * scaleStep;
        scale = Math.min(maximumAlignedScale, Math.max(scaleStep, scale));
    } else {
        scale = Math.min(maxScale, Math.max(1, Math.round(target / axisUnit)));
    }
    return { width: widthUnit * scale, height: heightUnit * scale };
}


function booleanValue(value) {
    return value === true
        || value === 1
        || String(value ?? "").trim().toLowerCase() === "true";
}


function dimensionsFromValues(values, { scaled = true } = {}) {
    let width = Math.round(Number(values?.custom_width));
    let height = Math.round(Number(values?.custom_height));
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
        return null;
    }
    if (booleanValue(values?.swapped)) [width, height] = [height, width];
    if (scaled) {
        const multiplier = OUTPUT_SCALE_MULTIPLIERS[
            String(values?.output_scale ?? "base")
        ] ?? 1;
        width *= multiplier;
        height *= multiplier;
    }
    return { width, height };
}


function dimensionMetadata(dimensions) {
    if (!dimensions) return { orientation: "INVALID", ratio: "—" };
    const divisor = greatestCommonDivisor(dimensions.width, dimensions.height);
    const ratio = `${dimensions.width / divisor}:${dimensions.height / divisor}`;
    const orientation = dimensions.width === dimensions.height
        ? "SQUARE"
        : dimensions.width > dimensions.height
            ? "LANDSCAPE"
            : "PORTRAIT";
    return { orientation, ratio };
}


function aspectRatioForDimensions(width, height) {
    const divisor = greatestCommonDivisor(width, height);
    return ASPECT_RATIO_BY_PAIR.get(`${width / divisor}:${height / divisor}`) ?? null;
}


function automaticEditorName(mode, draft) {
    const prefix = mode === "preset"
        ? (ASPECT_RATIO_LABELS[draft.aspect_ratio] ?? "Preset")
        : "Custom";
    return `${prefix} · ${draft.custom_width} × ${draft.custom_height}`;
}


function draftFromNativeWidgets(node, mode = null) {
    const widgets = widgetMap(node);
    const width = clampDimension(widgets.get("custom_width")?.value);
    const height = clampDimension(widgets.get("custom_height")?.value, 1536);
    const nativeRatio = String(widgets.get("aspect_ratio")?.value ?? "");
    const aspectRatio = ASPECT_RATIO_MAP.has(nativeRatio)
        ? nativeRatio
        : aspectRatioForDimensions(width, height) ?? "portrait_2_3";
    return {
        mode: mode ?? (String(widgets.get("mode")?.value ?? "preset") === "custom"
            ? "custom"
            : "preset"),
        aspect_ratio: aspectRatio,
        custom_width: width,
        custom_height: height,
        alignment: normalizedAlignment(widgets.get("alignment")?.value),
        draft_name: String(widgets.get("draft_name")?.value ?? "").trim(),
    };
}


function draftFromPresetRecord(node, record) {
    const native = draftFromNativeWidgets(node, "preset");
    if (!record) return native;
    return {
        mode: "preset",
        aspect_ratio: aspectRatioForDimensions(record.width, record.height)
            ?? native.aspect_ratio,
        custom_width: record.width,
        custom_height: record.height,
        alignment: record.alignment === 0 ? "off" : String(record.alignment),
        draft_name: record.name,
    };
}


function resetResolutionEditor(node, state, {
    mode = null,
    freshCustom = false,
} = {}) {
    const native = draftFromNativeWidgets(node);
    const targetMode = mode ?? native.mode;
    if (targetMode === "preset") {
        state.editorMode = "preset";
        state.editorDraft = draftFromPresetRecord(node, selectedRecord(node, state));
        state.editorNameAutomatic = false;
    } else {
        const record = freshCustom ? selectedRecord(node, state) : null;
        const draft = record
            ? { ...draftFromPresetRecord(node, record), mode: "custom" }
            : { ...native, mode: "custom" };
        state.editorMode = "custom";
        if (freshCustom || !draft.draft_name) {
            draft.draft_name = automaticEditorName("custom", draft);
            state.editorNameAutomatic = true;
        } else {
            state.editorNameAutomatic = draft.draft_name === automaticEditorName("custom", draft);
        }
        state.editorDraft = draft;
    }
    state.lastEditedAxis = "width";
    return state.editorDraft;
}


function ensureResolutionEditor(node, state) {
    return state.editorDraft ?? resetResolutionEditor(node, state);
}


function readResolutionEditorValue(node, state, name) {
    const draft = ensureResolutionEditor(node, state);
    return name === "mode" ? state.editorMode : draft?.[name];
}


function applyNativeResolutionValues(node, values) {
    const state = NODE_STATES.get(node);
    const widgets = widgetMap(node);
    let changed = false;
    if (state) state.applyingPreset = true;
    try {
        for (const [name, value] of Object.entries(values ?? {})) {
            const widget = widgets.get(name);
            if (!widget) continue;
            preserveComboValue(widget, value);
            const previous = widget.value;
            if (!setNativeWidgetValue(widget, value, { node, canvas: app.canvas })) continue;
            changed = true;
            node.onWidgetChanged?.(name, value, previous, widget);
        }
    } finally {
        if (state) state.applyingPreset = false;
    }
    if (changed) {
        node.graph?.incrementVersion?.();
        node.setDirtyCanvas?.(true, true);
        publishResolutionChange(node);
    }
    return changed;
}


function commitCustomEditorDraft(node, state) {
    const draft = ensureResolutionEditor(node, state);
    return applyNativeResolutionValues(node, {
        mode: "custom",
        custom_width: draft.custom_width,
        custom_height: draft.custom_height,
        alignment: draft.alignment,
        aspect_ratio: draft.aspect_ratio,
        draft_name: draft.draft_name,
    });
}


function alignResolutionEditorDraft(state, axis, rawTarget = null) {
    const draft = state.editorDraft;
    if (!draft) return false;
    const target = rawTarget ?? draft[axis === "height" ? "custom_height" : "custom_width"];
    const aligned = ratioDimensionsNearAxis(
        draft.aspect_ratio,
        axis,
        target,
        draft.alignment,
    );
    if (!aligned) return false;
    draft.custom_width = aligned.width;
    draft.custom_height = aligned.height;
    if (state.editorNameAutomatic) {
        draft.draft_name = automaticEditorName(state.editorMode, draft);
    }
    return true;
}


function writeResolutionEditorValue(node, state, name, value) {
    ensureResolutionEditor(node, state);
    state.notice = null;
    state.pendingDelete = false;
    if (name === "mode") {
        const mode = String(value) === "custom" ? "custom" : "preset";
        if (mode === state.editorMode) return true;
        if (mode === "custom") {
            resetResolutionEditor(node, state, { mode, freshCustom: true });
            applyNativeResolutionValues(node, { swapped: false });
            commitCustomEditorDraft(node, state);
        } else {
            resetResolutionEditor(node, state, { mode });
            const record = selectedRecord(node, state);
            if (record) applyPresetRecord(node, record);
            else applyNativeResolutionValues(node, { mode: "preset", swapped: false });
        }
        return true;
    }

    const draft = state.editorDraft;
    if (name === "custom_width" || name === "custom_height") {
        const axis = name === "custom_height" ? "height" : "width";
        state.lastEditedAxis = axis;
        alignResolutionEditorDraft(state, axis, clampDimension(value, draft[name]));
    } else if (name === "aspect_ratio") {
        const ratio = String(value ?? "");
        if (!ASPECT_RATIO_MAP.has(ratio)) return false;
        draft.aspect_ratio = ratio;
        if (state.editorMode === "custom") state.editorNameAutomatic = true;
        alignResolutionEditorDraft(state, state.lastEditedAxis);
    } else if (name === "alignment") {
        draft.alignment = normalizedAlignment(value);
        alignResolutionEditorDraft(state, state.lastEditedAxis);
    } else if (name === "draft_name") {
        draft.draft_name = String(value ?? "");
        state.editorNameAutomatic = false;
    } else {
        return false;
    }

    if (state.editorMode === "custom") commitCustomEditorDraft(node, state);
    return true;
}


function publishResolutionChange(node, detail = {}) {
    if (
        typeof globalThis.dispatchEvent !== "function"
        || typeof globalThis.CustomEvent !== "function"
    ) return;
    globalThis.dispatchEvent(new globalThis.CustomEvent(
        RESOLUTION_CHANGE_EVENT,
        { detail: { node, ...detail } },
    ));
}


function previewOutputDimensions(node) {
    if (!isCanonicalNode(node)) return null;
    return dimensionsFromValues(Object.fromEntries(
        (Array.isArray(node?.widgets) ? node.widgets : [])
            .filter((widget) => widget?.name)
            .map((widget) => [widget.name, widget.value]),
    ));
}


function applyPresetRecord(node, record) {
    if (!record) return false;
    const state = NODE_STATES.get(node);
    const values = {
        mode: "preset",
        custom_width: record.width,
        custom_height: record.height,
        alignment: record.alignment === 0 ? "off" : String(record.alignment),
        swapped: false,
        draft_name: record.name,
    };
    const aspectRatio = aspectRatioForDimensions(record.width, record.height);
    if (aspectRatio) values.aspect_ratio = aspectRatio;
    const changed = applyNativeResolutionValues(node, values);
    if (state) resetResolutionEditor(node, state, { mode: "preset" });
    return changed;
}


function resolutionSnapshotStatus(node, values, state = stateFor(node)) {
    if (state.busy) return "SAVING";
    ensureResolutionEditor(node, state);
    if (state.editorMode === "custom") return "CUSTOM";
    const record = selectedRecord(node, state);
    if (!record) return "SNAPSHOT";
    if (presetSettingsDirty(state.editorDraft, record)) return "EDITED";
    return presetSettingsDirty(values, record) ? "SNAPSHOT" : "PRESET";
}


function presetMutationPayload(node, state, update) {
    const draft = ensureResolutionEditor(node, state);
    const selected = selectedRecord(node, state);
    const requestedName = update
        ? String(selected?.name ?? "").trim()
        : String(draft.draft_name ?? "").trim();
    const alignmentValue = String(draft.alignment ?? "off");
    return {
        name: requestedName,
        width: Math.round(Number(draft.custom_width)),
        height: Math.round(Number(draft.custom_height)),
        alignment: alignmentValue === "off" ? 0 : Math.round(Number(alignmentValue)),
        overwrite: Boolean(update),
        expected_revision: state.revision,
    };
}


function selectPreset(node, state, name, { apply = true } = {}) {
    const target = String(name ?? "");
    const record = state.records.get(target);
    if (!target || !record) return false;
    updatePresetWidgetOptions(node, state);
    const widget = widgetMap(node).get(PRESET_WIDGET_NAME);
    if (!widget) return false;
    if (state.controller && !Object.is(widget.value, target)) {
        return state.controller.writeWidget(PRESET_WIDGET_NAME, target);
    }
    const previous = widget.value;
    if (!Object.is(previous, target)) {
        setNativeWidgetValue(widget, target, {
            node,
            canvas: state.canvas,
            invokeCallback: false,
        });
        node.onWidgetChanged?.(PRESET_WIDGET_NAME, target, previous, widget);
    }
    state.acceptedName = target;
    if (apply) applyPresetRecord(node, record);
    state.controller?.sync();
    return true;
}


async function hydratePresetLibrary(node, { request = null } = {}) {
    const state = stateFor(node);
    if (typeof request === "function") state.request = request;
    const generation = ++state.hydrateGeneration;
    state.hydrationStarted = true;
    try {
        const payload = await state.request(API_BASE);
        if (generation !== state.hydrateGeneration) return false;
        replaceLibrarySnapshot(node, state, payload);
        return true;
    } catch (error) {
        if (generation !== state.hydrateGeneration) return false;
        state.hydrationStarted = false;
        state.notice = { tone: "error", text: String(error?.message ?? error) };
        state.controller?.sync();
        return false;
    }
}


function queueRecentPreset(node, name) {
    const state = stateFor(node);
    const selected = String(name ?? "").trim();
    if (!selected) return;
    void state.request(PRESET_RECENT_API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preset: selected }),
    }).catch(() => {});
}


async function saveResolutionPreset(node, update = false) {
    const state = stateFor(node);
    if (state.busy) return false;
    ensureResolutionEditor(node, state);
    if (update && state.editorMode !== "preset") return false;
    const record = selectedRecord(node, state);
    if (update && !record) return false;
    const requestPayload = presetMutationPayload(node, state, update);
    if (!requestPayload.name) {
        state.notice = { tone: "warning", text: "Enter a preset name." };
        state.controller?.sync();
        return false;
    }
    state.busy = true;
    state.pendingDelete = false;
    state.notice = null;
    state.controller?.sync();
    const generation = ++state.mutationGeneration;
    try {
        if (state.revision == null) {
            const hydrated = await hydratePresetLibrary(node);
            if (generation !== state.mutationGeneration) return false;
            if (!hydrated || state.revision == null) return false;
        }
        state.hydrateGeneration += 1;
        requestPayload.expected_revision = state.revision;
        const payload = await state.request(PRESET_SAVE_API, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(requestPayload),
        });
        if (generation !== state.mutationGeneration) return false;
        replaceLibrarySnapshot(node, state, payload);
        broadcastLibrarySnapshot(node, payload);
        const returned = normalizedPresetRecords([payload?.record])[0]
            ?? state.records.get(String(payload?.selected ?? requestPayload.name));
        if (returned) {
            state.records.set(returned.name, returned);
            updatePresetWidgetOptions(node, state);
            selectPreset(node, state, returned.name);
        }
        state.notice = {
            tone: "success",
            text: update ? "Preset updated." : "New preset saved.",
        };
        state.controller?.sync();
        return true;
    } catch (error) {
        if (generation !== state.mutationGeneration) return false;
        if (error?.code === "stale_revision") {
            const refreshed = await hydratePresetLibrary(node);
            state.notice = refreshed
                ? {
                    tone: "error",
                    text: "The preset library changed. Review the latest version and try again.",
                }
                : { tone: "error", text: String(error?.message ?? error) };
        } else {
            state.notice = { tone: "error", text: String(error?.message ?? error) };
        }
        state.controller?.sync();
        return false;
    } finally {
        if (generation === state.mutationGeneration) {
            state.busy = false;
            state.controller?.sync();
        }
    }
}


async function deleteResolutionPreset(node) {
    const state = stateFor(node);
    if (state.busy) return false;
    ensureResolutionEditor(node, state);
    if (state.editorMode !== "preset") return false;
    const record = selectedRecord(node, state);
    if (!record) return false;
    if (!state.pendingDelete) {
        state.pendingDelete = true;
        state.notice = { tone: "warning", text: "Select Delete again to confirm." };
        state.controller?.sync();
        return false;
    }
    state.busy = true;
    state.controller?.sync();
    const generation = ++state.mutationGeneration;
    try {
        if (state.revision == null) {
            const hydrated = await hydratePresetLibrary(node);
            if (generation !== state.mutationGeneration) return false;
            if (!hydrated || state.revision == null) return false;
        }
        state.hydrateGeneration += 1;
        const payload = await state.request(PRESET_DELETE_API, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                preset: record.name,
                expected_revision: state.revision,
            }),
        });
        if (generation !== state.mutationGeneration) return false;
        replaceLibrarySnapshot(node, state, payload);
        state.records.delete(record.name);
        updatePresetWidgetOptions(node, state);
        broadcastLibrarySnapshot(node, payload);
        state.acceptedName = record.name;
        state.pendingDelete = false;
        state.notice = {
            tone: "success",
            text: "Deleted from the library. This node keeps its saved snapshot.",
        };
        state.controller?.sync();
        return true;
    } catch (error) {
        if (generation !== state.mutationGeneration) return false;
        state.pendingDelete = false;
        if (error?.code === "stale_revision") {
            const refreshed = await hydratePresetLibrary(node);
            state.notice = refreshed
                ? {
                    tone: "error",
                    text: "The preset library changed. Review the preset before deleting.",
                }
                : { tone: "error", text: String(error?.message ?? error) };
        } else {
            state.notice = { tone: "error", text: String(error?.message ?? error) };
        }
        state.controller?.sync();
        return false;
    } finally {
        if (generation === state.mutationGeneration) {
            state.busy = false;
            state.controller?.sync();
        }
    }
}


function createResolutionProjectionRail(state) {
    const root = element("div", "awiw-v3-panel__projection-rail");
    root.dataset.role = "resolution-scale-rail";
    const entries = new Map();
    for (const scale of OUTPUT_SCALE_ORDER) {
        const button = element("button");
        button.type = "button";
        button.dataset.scale = scale;
        const label = element(
            "span",
            "awiw-v3-panel__projection-label",
            OUTPUT_SCALE_LABELS[scale],
        );
        const value = element("span", "awiw-v3-panel__projection-value", "—");
        button.append(label, value);
        button.addEventListener("click", () => {
            if (!button.disabled) state.controller?.writeWidget("output_scale", scale);
        });
        root.append(button);
        entries.set(scale, { button, value });
    }
    return {
        root,
        sync(values) {
            const base = dimensionsFromValues(
                { ...values, output_scale: "base" },
                { scaled: true },
            );
            for (const scale of OUTPUT_SCALE_ORDER) {
                const entry = entries.get(scale);
                const multiplier = OUTPUT_SCALE_MULTIPLIERS[scale];
                const width = base ? base.width * multiplier : null;
                const height = base ? base.height * multiplier : null;
                const invalid = !base
                    || width > MAX_OUTPUT_AXIS
                    || height > MAX_OUTPUT_AXIS;
                entry.button.disabled = state.busy || invalid;
                entry.button.classList.toggle(
                    "is-active",
                    String(values.output_scale ?? "base") === scale,
                );
                entry.button.setAttribute?.(
                    "aria-pressed",
                    String(String(values.output_scale ?? "base") === scale),
                );
                entry.button.setAttribute?.(
                    "aria-label",
                    `${OUTPUT_SCALE_LABELS[scale]}${base ? ` · ${width} × ${height}` : ""}`,
                );
                entry.value.textContent = base ? `${width}×${height}` : "—";
            }
        },
    };
}


function presetSettingsDirty(values, record) {
    if (!record) return false;
    const alignment = String(values?.alignment ?? "off") === "off"
        ? 0
        : Math.round(Number(values?.alignment));
    return Math.round(Number(values?.custom_width)) !== record.width
        || Math.round(Number(values?.custom_height)) !== record.height
        || alignment !== record.alignment;
}


function installPresetEditor(node, panel, state) {
    if (state.editor && state.controller === panel) return state.editor;
    const draftEntry = panel.controls.get("draft_name");
    let body = draftEntry?.wrapper?.parentElement ?? draftEntry?.wrapper?.parentNode ?? null;
    let fallbackSection = null;
    if (!body) {
        fallbackSection = createV3PanelSection({
            title: "Preset library",
            note: "Save the current base dimensions",
            columns: 1,
        });
        body = fallbackSection.body;
        panel.appendConfigure(fallbackSection.root);
    }
    const preview = element("div", "awiw-v3-panel__preset-preview");
    preview.className += " awiw-v3-panel__field--wide";
    const notice = createV3PanelNotice();
    notice.root.className += " awiw-v3-panel__field--wide";
    const actions = createV3PanelActions();
    actions.root.className += " awiw-v3-panel__field--wide";
    const deleteButton = actions.add(
        "delete",
        "Delete",
        () => { void deleteResolutionPreset(node); },
        { emphasis: "danger" },
    );
    const updateButton = actions.add(
        "update",
        "Update selected",
        () => { void saveResolutionPreset(node, true); },
    );
    const saveButton = actions.add(
        "save-new",
        "Save new",
        () => { void saveResolutionPreset(node, false); },
        { emphasis: "primary" },
    );
    body.append(preview, notice.root, actions.root);
    state.editor = {
        actions,
        deleteButton,
        notice,
        preview,
        saveButton,
        updateButton,
    };
    panel.addSyncHook((values) => {
        const record = selectedRecord(node, state);
        const draft = ensureResolutionEditor(node, state);
        const width = Math.round(Number(draft.custom_width));
        const height = Math.round(Number(draft.custom_height));
        const alignment = ALIGNMENT_LABELS[String(draft.alignment ?? "off")]
            ?? String(draft.alignment ?? "off");
        const metadata = dimensionMetadata({ width, height });
        preview.textContent = `${metadata.orientation} · ${metadata.ratio} · GRID ${String(alignment).toUpperCase()} · ${width} × ${height}`;
        const name = String(draft.draft_name ?? "").trim();
        const dirty = presetSettingsDirty(draft, record);
        saveButton.disabled = state.busy || !name;
        updateButton.disabled = state.busy
            || state.editorMode !== "preset"
            || !record
            || !dirty;
        deleteButton.disabled = state.busy || state.editorMode !== "preset" || !record;
        deleteButton.textContent = state.pendingDelete ? "Confirm delete" : "Delete";
        if (state.notice) {
            notice.set(state.notice.text, state.notice.tone);
        } else if (!record && state.editorMode === "preset") {
            notice.set(
                "This preset is no longer in the library. The node is using its saved snapshot.",
                "info",
            );
        } else {
            notice.clear();
        }
    });
    panel.addDisposeHook(() => {
        if (state.controller === panel) state.controller = null;
        state.editor = null;
    });
    panel.sync();
    return state.editor;
}


function installDimensionChangeBridge(node, state) {
    for (const name of DIMENSION_WIDGET_NAMES) {
        const widget = (Array.isArray(node.widgets) ? node.widgets : [])
            .find((candidate) => candidate?.name === name);
        if (!widget || state.wrappedWidgets.has(widget)) continue;
        const previousCallback = widget.callback;
        widget.callback = function (value, ...args) {
            const result = previousCallback?.call(this, value, ...args);
            if (!state.applyingPreset) publishResolutionChange(node);
            return result;
        };
        state.wrappedWidgets.add(widget);
    }
}


function installPreviewPresetBridge(node) {
    if (!isCanonicalNode(node)) return false;
    const presetWidget = (Array.isArray(node.widgets) ? node.widgets : [])
        .find((widget) => widget?.name === PRESET_WIDGET_NAME);
    if (!presetWidget) return false;

    const state = stateFor(node);
    state.canvas = app.canvas;
    if (!state.hydrated) {
        const records = normalizedPresetRecords(presetRecordsFromNodeDefinition(node));
        state.records = new Map(records.map((record) => [record.name, record]));
    }
    updatePresetWidgetOptions(node, state);
    const names = [...state.records.keys()];
    const currentName = String(presetWidget.value ?? "");
    if (currentName && !names.includes(currentName)) names.push(currentName);
    presetWidget.options.values = names;
    state.acceptedName = currentName;

    if (!state.wrappedWidgets.has(presetWidget)) {
        const previousCallback = presetWidget.callback;
        presetWidget.callback = function (value, ...args) {
            const requestedName = String(value ?? "");
            const record = state.records.get(requestedName);
            if (!record) {
                presetWidget.value = state.acceptedName;
                node.setDirtyCanvas?.(true, false);
                state.controller?.sync();
                return undefined;
            }
            state.notice = null;
            state.pendingDelete = false;
            const result = previousCallback?.call(this, value, ...args);
            applyPresetRecord(node, record);
            state.acceptedName = requestedName;
            queueRecentPreset(node, requestedName);
            state.controller?.sync();
            return result;
        };
        state.wrappedWidgets.add(presetWidget);
    }
    installDimensionChangeBridge(node, state);

    if (!state.removalWrapped) {
        const previousRemoved = node.onRemoved;
        node.onRemoved = function (...args) {
            publishResolutionChange(node, { removed: true });
            LIVE_NODE_STATES.delete(state.liveEntry);
            return previousRemoved?.apply(this, args);
        };
        state.removalWrapped = true;
    }
    node.setDirtyCanvas?.(true, false);
    return true;
}


function restoreSerializedPresetName(node, serializedNode) {
    if (!isCanonicalNode(node) || !Array.isArray(serializedNode?.widgets_values)) {
        return false;
    }
    const presetIndex = (Array.isArray(node.widgets) ? node.widgets : [])
        .findIndex((widget) => widget?.name === PRESET_WIDGET_NAME);
    if (presetIndex < 0) return false;
    const savedName = serializedNode.widgets_values[presetIndex];
    if (typeof savedName !== "string" || !savedName) return false;
    const presetWidget = node.widgets[presetIndex];
    presetWidget.options ??= {};
    preserveComboValue(presetWidget, savedName);
    presetWidget.value = savedName;
    installPreviewPresetBridge(node);
    return true;
}


function installPreviewPanel(node, { request = null } = {}) {
    if (!isCanonicalNode(node)) return null;
    if (typeof globalThis.document?.createElement !== "function") return null;
    if (typeof node.addDOMWidget !== "function") return null;
    installStyles();
    const state = stateFor(node);
    state.canvas = app.canvas;
    if (typeof request === "function") state.request = request;
    // A workflow-tab remount is a navigation boundary.  PRESET edits that were
    // not committed with Update are intentionally discarded here; CUSTOM keeps
    // its serialized exact dimensions because those are executable node state.
    resetResolutionEditor(node, state);
    const disabledWhileBusy = () => state.busy;
    const readEditor = (name) => () => readResolutionEditorValue(node, state, name);
    const writeEditor = (name) => (value) => writeResolutionEditorValue(
        node,
        state,
        name,
        value,
    );
    const projectionRail = createResolutionProjectionRail(state);
    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "Resolution Studio",
        subtitle: "Save once. Size anywhere.",
        identity: "resolution",
        configurePresentation: "integrated",
        status: (values) => resolutionSnapshotStatus(node, values, state),
        primaryFields: [
            {
                name: PRESET_WIDGET_NAME,
                label: "Preset",
                hideLabel: true,
                optionLabel: (value) => presetLabel(state?.records.get(String(value ?? ""))) || value,
                disabled: disabledWhileBusy,
            },
        ],
        primaryActions: [
            {
                name: "swap-orientation",
                label: "Swap width and height",
                title: (values) => booleanValue(values.swapped)
                    ? "Restore original width and height"
                    : "Swap width and height",
                icon: "swap",
                active: (values) => booleanValue(values.swapped),
                disabled: disabledWhileBusy,
                onClick: (_event, controller, _button, values) => {
                    controller.writeWidget("swapped", !booleanValue(values.swapped));
                },
            },
        ],
        compactBlocks: [projectionRail],
        overview: (values) => {
            const output = dimensionsFromValues(values);
            const base = dimensionsFromValues(values, { scaled: false });
            const metadata = dimensionMetadata(output);
            const scale = OUTPUT_SCALE_LABELS[String(values.output_scale ?? "base")]
                ?? String(values.output_scale ?? "base");
            const alignment = ALIGNMENT_LABELS[String(values.alignment ?? "off")]
                ?? String(values.alignment ?? "off");
            return {
                eyebrow: `OUTPUT · ${String(scale).toUpperCase()}`,
                badge: `${metadata.orientation} · ${metadata.ratio}`,
                title: output ? `${output.width} × ${output.height}` : "Invalid dimensions",
                meta: [
                    base
                        ? `BASE · ${base.width} × ${base.height}${booleanValue(values.swapped) ? " · SWAPPED" : ""}`
                        : "BASE · INVALID",
                    `GRID · ${String(alignment).toUpperCase()} · IMAGE · ${RESIZE_FIT_LABELS[values.resize_fit] ?? values.resize_fit}`,
                ],
            };
        },
        configureLabel: (values) => {
            const draft = ensureResolutionEditor(node, state);
            const mode = MODE_LABELS[state.editorMode] ?? state.editorMode;
            const metadata = dimensionMetadata({
                width: draft.custom_width,
                height: draft.custom_height,
            });
            return `Configure · ${mode} · ${metadata.ratio}`;
        },
        sections: [
            {
                title: "Resolution",
                note: "Preset template or exact saved dimensions",
                className: "awiw-resolution-v3-resolution-section",
                columns: 2,
                fields: [
                    {
                        name: "mode",
                        label: "Mode",
                        kind: "segmented",
                        optionLabel: MODE_LABELS,
                        readValue: readEditor("mode"),
                        writeValue: writeEditor("mode"),
                        disabled: disabledWhileBusy,
                    },
                    {
                        name: "aspect_ratio",
                        label: "Aspect ratio template",
                        hint: "Ratio + grid update both axes",
                        optionLabel: ASPECT_RATIO_LABELS,
                        readValue: readEditor("aspect_ratio"),
                        writeValue: writeEditor("aspect_ratio"),
                        disabled: disabledWhileBusy,
                    },
                    {
                        name: "custom_width",
                        label: "Width",
                        wide: false,
                        readValue: readEditor("custom_width"),
                        writeValue: writeEditor("custom_width"),
                        disabled: disabledWhileBusy,
                    },
                    {
                        name: "custom_height",
                        label: "Height",
                        wide: false,
                        readValue: readEditor("custom_height"),
                        writeValue: writeEditor("custom_height"),
                        disabled: disabledWhileBusy,
                    },
                    {
                        name: "alignment",
                        label: "Ratio grid alignment",
                        kind: "segmented",
                        optionLabel: ALIGNMENT_LABELS,
                        readValue: readEditor("alignment"),
                        writeValue: writeEditor("alignment"),
                        disabled: disabledWhileBusy,
                    },
                ],
            },
            {
                title: "Optional image resize",
                note: "Ordinary interpolation only; this is not AI upscaling",
                className: "awiw-resolution-v3-resize-section",
                columns: 2,
                fields: [
                    {
                        name: "resize_policy",
                        label: "Resize policy",
                        kind: "segmented",
                        wide: false,
                        optionLabel: RESIZE_POLICY_LABELS,
                        disabled: disabledWhileBusy,
                    },
                    {
                        name: "resize_fit",
                        label: "Aspect handling",
                        kind: "segmented",
                        wide: false,
                        optionLabel: RESIZE_FIT_LABELS,
                        disabled: disabledWhileBusy,
                    },
                ],
            },
            {
                title: "Compact controls",
                note: "Rendered by the always-visible controls above",
                visible: false,
                columns: 2,
                fields: [
                    {
                        name: "swapped",
                        label: "Orientation",
                        kind: "toggle",
                        toggleLabel: "Swap width / height",
                    },
                    {
                        name: "output_scale",
                        label: "Output scale",
                        kind: "segmented",
                        optionLabel: OUTPUT_SCALE_LABELS,
                    },
                ],
            },
            {
                title: "Preset library",
                note: "Save the current base dimensions",
                className: "awiw-resolution-v3-preset-section",
                columns: 1,
                fields: [
                    {
                        name: "draft_name",
                        label: "Preset name",
                        readValue: readEditor("draft_name"),
                        writeValue: writeEditor("draft_name"),
                        disabled: disabledWhileBusy,
                    },
                ],
            },
        ],
    });
    if (!panel) return null;
    panel.root.classList.add("awiw-resolution-v3-panel");
    state.controller = panel;
    installPresetEditor(node, panel, state);
    if (!state.hydrationStarted) void hydratePresetLibrary(node);
    return panel;
}


function installConfigureRestore(nodeType, nodeData) {
    if (nodeData?.name !== NODE_ID || !nodeType?.prototype) return false;
    if (CONFIGURE_WRAPPED_NODE_TYPES.has(nodeType)) return true;
    const previous = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function (serializedNode, ...args) {
        const result = previous?.call(this, serializedNode, ...args);
        restoreSerializedPresetName(this, serializedNode);
        return result;
    };
    CONFIGURE_WRAPPED_NODE_TYPES.add(nodeType);
    return true;
}


app.registerExtension({
    name: EXTENSION_NAME,

    beforeRegisterNodeDef(nodeType, nodeData) {
        installConfigureRestore(nodeType, nodeData);
    },

    nodeCreated(node) {
        installPreviewPresetBridge(node);
        if (installPreviewPanel(node)) publishResolutionChange(node, { available: true });
    },

    loadedGraphNode(node) {
        installPreviewPresetBridge(node);
        if (installPreviewPanel(node)) publishResolutionChange(node, { available: true });
    },
});


export {
    DIMENSION_WIDGET_NAMES,
    NODE_ID,
    PRESET_WIDGET_NAME,
    API_BASE,
    applyPresetRecord,
    createResolutionProjectionRail,
    deleteResolutionPreset,
    dimensionsFromValues,
    dimensionMetadata,
    hydratePresetLibrary,
    hydratePresetLibrary as hydrateResolutionPresetLibrary,
    installConfigureRestore,
    installPreviewPanel,
    installPreviewPresetBridge,
    normalizedPresetRecords,
    presetRecordsFromNodeDefinition,
    previewOutputDimensions,
    ratioDimensionsNearAxis,
    resolutionSnapshotStatus,
    restoreSerializedPresetName,
    saveResolutionPreset,
};

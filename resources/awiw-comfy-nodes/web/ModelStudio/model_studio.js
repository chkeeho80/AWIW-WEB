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
    refreshV3PanelLifecycle,
} from "../_awiw_core/v3_panel.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";


const NODE_ID = "Anythingwhatiwant_ModelStudio";
const EXTENSION_NAME = "Anythingwhatiwant.ModelStudio";
const MANUAL_PRESET_ID = "manual";
const PRESET_WIDGET_NAME = "preset_id";
const PRESET_NAME_WIDGET_NAME = "preset_name";
const API_BASE = "/anythingwhatiwant/model-studio";
const PRESET_API = `${API_BASE}/presets`;
const STYLE_ID = "anythingwhatiwant-model-studio-style";
const NODE_STATES = new WeakMap();
const CONFIGURE_WRAPPED_NODE_TYPES = new WeakSet();


registerV3PanelThemeExtension(app);

const CLIP_MODE_LABELS = Object.freeze({
    embedded: "Checkpoint embedded",
    single: "External 1",
    dual: "External 2",
});
const VAE_MODE_LABELS = Object.freeze({
    embedded: "Checkpoint embedded",
    external: "External VAE",
});
const SOURCE_KIND_LABELS = Object.freeze({
    checkpoint: "Checkpoint",
    diffusion: "Diffusion model",
});
const AUTO_RECOMMENDATION_LABEL = "Auto (Recommended Settings)";
const AUTO_DISPLAY_LABEL = "Auto";

const SETTING_WIDGET_NAMES = Object.freeze([
    "source_kind",
    "checkpoint_name",
    "diffusion_name",
    "clip_mode",
    "clip_name1",
    "clip_name2",
    "vae_mode",
    "vae_name",
    "weight_dtype",
    "clip_type",
    "clip_device",
    "context_channel",
    "custom_channel",
    "secondary_diffusion_name",
]);

const CLIP_RECOMMENDATION_NAMES = Object.freeze([
    "clip_mode",
    "clip_name1",
    "clip_name2",
    "clip_type",
    "clip_device",
]);
const VAE_RECOMMENDATION_NAMES = Object.freeze([
    "vae_mode",
    "vae_name",
]);
const ASSET_WIDGETS = Object.freeze({
    checkpoint_name: "checkpoints",
    diffusion_name: "diffusion_models",
    secondary_diffusion_name: "diffusion_models",
    clip_name1: "text_encoders",
    clip_name2: "text_encoders",
    vae_name: "vae",
});


function installStyles() {
    installStyleOnce(STYLE_ID, `
        .awiw-model-v3-panel {
            font-size:11px;
            line-height:1.35;
        }
        .awiw-model-v3-panel > .awiw-v3-panel__content {
            gap:7px;
            padding:9px;
        }
        .awiw-model-v3-panel .awiw-v3-panel__primary-actions button {
            width:auto;
            padding:0 8px;
        }
        .awiw-model-v3-catalog-notice {
            grid-column:1 / -1;
        }
        .awiw-model-v3-panel:not([data-awiw-model-clip-mode="dual"])
            .awiw-model-v3-field--clip-primary {
            grid-column:1 / -1;
        }
        .awiw-model-v3-panel .awiw-model-v3-automation-section > .awiw-v3-panel__fields {
            grid-template-columns:minmax(0,1fr) auto;
            align-items:center;
        }
        .awiw-model-v3-panel .awiw-model-v3-automation-section > .awiw-v3-panel__fields
            > .awiw-v3-panel__field--wide {
            grid-column:auto;
        }
        .awiw-model-v3-panel .awiw-model-v3-automation-section .awiw-v3-panel__actions button {
            min-width:145px;
        }
        .awiw-model-v3-panel .awiw-model-v3-preset-section textarea {
            height:48px;
            resize:none;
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
    return Array.isArray(spec?.awiw_preset_options)
        ? spec.awiw_preset_options
        : [];
}


function normalizedPresetRecords(records) {
    const normalized = [];
    const seen = new Set();
    const source = [
        {
            id: MANUAL_PRESET_ID,
            name: "Manual bundle",
            status: "manual",
        },
        ...(Array.isArray(records) ? records : []),
    ];
    for (const record of source) {
        if (!record || typeof record !== "object") continue;
        const id = String(record.id ?? "").trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const rawSettings = record.settings ?? record.suggested_settings ?? record.config;
        const settings = rawSettings
            && typeof rawSettings === "object"
            && !Array.isArray(rawSettings)
            ? { ...rawSettings }
            : null;
        const settingsSupported = !settings || ["embedded", "single", "dual"]
            .includes(String(settings.clip_mode ?? ""));
        const builtin = id !== MANUAL_PRESET_ID
            && Boolean(record.builtin ?? id.startsWith("builtin:"));
        normalized.push({
            id,
            name: String(record.name ?? id).trim() || id,
            description: String(record.description ?? ""),
            builtin,
            storedName: id === MANUAL_PRESET_ID
                ? "Custom bundle"
                : String(record.name ?? id).trim() || id,
            status: settingsSupported
                ? String(record.status ?? "ready").trim() || "ready"
                : "unsupported",
            settings: settingsSupported ? settings : null,
        });
    }
    return normalized;
}


function presetLabel(record) {
    if (!record) return "";
    if (["manual", "ready"].includes(record.status)) return record.name;
    return `${record.name} (${record.status === "unsupported_runtime" ? "update ComfyUI" : record.status})`;
}


function stateFor(node) {
    let state = NODE_STATES.get(node);
    if (state) return state;
    state = {
        acceptedId: MANUAL_PRESET_ID,
        busy: false,
        catalogNotice: null,
        canvas: null,
        controller: null,
        editor: null,
        editorBoundId: null,
        editorDescription: "",
        editorDirty: false,
        editorGeneration: 0,
        editorName: "",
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
        getOptionLabel(value) {
            const id = value == null ? "" : String(value);
            return presetLabel(state.records.get(id)) || id;
        },
    };
    NODE_STATES.set(node, state);
    return state;
}


function selectedRecord(node, state = stateFor(node)) {
    const id = String(
        (Array.isArray(node?.widgets) ? node.widgets : [])
            .find((widget) => widget?.name === PRESET_WIDGET_NAME)?.value
        ?? MANUAL_PRESET_ID,
    );
    return state.records.get(id) ?? null;
}


function preserveComboValue(widget, value) {
    if (!widget?.options || !Array.isArray(widget.options.values)) return;
    if (widget.options.values.includes(value)) return;
    widget.options.values = [...widget.options.values, value];
}


async function apiRequest(path, options = {}) {
    let comfyApi = null;
    try {
        ({ api: comfyApi } = await import("/scripts/api.js"));
    } catch { /* The frontend test harness uses the browser fetch fallback. */ }
    const response = comfyApi?.fetchApi
        ? await comfyApi.fetchApi(path, options)
        : await globalThis.fetch(path, options);
    let payload = {};
    try { payload = await response.json(); } catch { payload = {}; }
    if (!response.ok) {
        const error = new Error(
            payload.error || `Model Studio request failed with HTTP ${response.status}.`,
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


function settingsFromNode(node) {
    const widgets = widgetMap(node);
    return Object.fromEntries(
        SETTING_WIDGET_NAMES.map((name) => [name, widgets.get(name)?.value ?? ""]),
    );
}


function presetPayload(node, state, update) {
    const settings = settingsFromNode(node);
    const clipMode = String(settings.clip_mode ?? "embedded");
    const encoderCount = { embedded: 0, single: 1, dual: 2 }[clipMode] ?? 0;
    const record = selectedRecord(node, state);
    return {
        preset_id: update && record && !record.builtin ? record.id : undefined,
        name: String(state.editorName ?? "").trim(),
        description: String(state.editorDescription ?? "").trim(),
        config: { ...settings },
        settings: {
            ...settings,
            encoder_names: [
                String(settings.clip_name1 ?? ""),
                String(settings.clip_name2 ?? ""),
            ].slice(0, encoderCount),
        },
        overwrite: Boolean(update),
        expected_revision: state.revision,
    };
}


function settingValue(settings, name) {
    if (name === "clip_name1" || name === "clip_name2") {
        const direct = settings?.[name];
        if (typeof direct === "string") return direct;
        const index = name === "clip_name1" ? 0 : 1;
        return typeof settings?.encoder_names?.[index] === "string"
            ? settings.encoder_names[index]
            : "";
    }
    return settings?.[name] ?? "";
}


function settingsMatch(values, settings, names = SETTING_WIDGET_NAMES) {
    if (!settings) return false;
    return names.every((name) => String(values?.[name] ?? "")
        === String(settingValue(settings, name) ?? ""));
}


function clipModeLabel(value) {
    return CLIP_MODE_LABELS[String(value ?? "")] ?? String(value ?? "-");
}


function vaeModeLabel(value) {
    return VAE_MODE_LABELS[String(value ?? "")] ?? String(value ?? "-");
}


function sourceKindLabel(value) {
    return SOURCE_KIND_LABELS[String(value ?? "")] ?? String(value ?? "-");
}


function recordReadiness(record) {
    if (!record || record.id === MANUAL_PRESET_ID) return "custom";
    return record.status === "ready" && record.settings ? "ready" : record.status;
}


function updatePresetWidgetOptions(node, state) {
    const presetWidget = widgetMap(node).get(PRESET_WIDGET_NAME);
    if (!presetWidget) return false;
    presetWidget.options ??= {};
    presetWidget.options.getOptionLabel = state.getOptionLabel;
    const ids = [...state.records.keys()];
    const current = String(presetWidget.value ?? "");
    if (current && !ids.includes(current)) ids.push(current);
    presetWidget.options.values = ids;
    return true;
}


function snapshotRecords(payload) {
    return normalizedPresetRecords([
        ...(Array.isArray(payload?.profiles) ? payload.profiles : []),
        ...(Array.isArray(payload?.presets) ? payload.presets : []),
    ]);
}


function updateAssetWidgetOptions(node, assets) {
    const widgets = widgetMap(node);
    for (const [name, category] of Object.entries(ASSET_WIDGETS)) {
        const widget = widgets.get(name);
        if (!widget || !Array.isArray(assets?.[category])) continue;
        const values = assets[category].filter((value) => typeof value === "string");
        if (name === "secondary_diffusion_name") values.unshift("");
        // Refresh choices without losing a saved/manual value, even if its file
        // is no longer in the latest catalog. Only an explicit selection edits it.
        if (widget.value != null) values.push(widget.value);
        widget.options ??= {};
        widget.options.values = [...new Set(values)];
    }
}


function replaceLibrarySnapshot(node, state, payload, { resetEditor = true } = {}) {
    const records = snapshotRecords(payload);
    if (records.length > 1 || Array.isArray(payload?.presets) || Array.isArray(payload?.profiles)) {
        state.records = new Map(records.map((record) => [record.id, record]));
    }
    state.revision = payload?.revision ?? state.revision;
    state.hydrated = true;
    updatePresetWidgetOptions(node, state);
    updateAssetWidgetOptions(node, payload?.assets);
    if (resetEditor) state.editorBoundId = null;
    state.controller?.sync();
    return records;
}


function applyPresetSettings(node, record) {
    const settings = record?.settings;
    if (!record || (record.id !== MANUAL_PRESET_ID && !settings)) return false;
    const widgets = widgetMap(node);
    const canvas = stateFor(node).canvas;
    let changed = false;
    const names = record.id === MANUAL_PRESET_ID ? [] : SETTING_WIDGET_NAMES;
    const presetNameWidget = widgets.get(PRESET_NAME_WIDGET_NAME);
    if (presetNameWidget) {
        const previous = presetNameWidget.value;
        const value = record.storedName;
        if (setNativeWidgetValue(presetNameWidget, value, { node, canvas })) {
            changed = true;
            node.onWidgetChanged?.(
                PRESET_NAME_WIDGET_NAME,
                value,
                previous,
                presetNameWidget,
            );
        }
    }
    for (const name of names) {
        const widget = widgets.get(name);
        if (!widget) continue;
        const value = settingValue(settings, name);
        preserveComboValue(widget, value);
        const previous = widget.value;
        if (!setNativeWidgetValue(widget, value, { node, canvas })) continue;
        changed = true;
        node.onWidgetChanged?.(name, value, previous, widget);
    }
    if (changed) {
        node.graph?.incrementVersion?.();
        node.setDirtyCanvas?.(true, true);
    }
    return changed;
}


function installPreviewPresetBridge(node, { canvas = null } = {}) {
    if (!isCanonicalNode(node)) return false;
    const presetWidget = (Array.isArray(node.widgets) ? node.widgets : [])
        .find((widget) => widget?.name === PRESET_WIDGET_NAME);
    if (!presetWidget) return false;

    const state = stateFor(node);
    if (canvas) state.canvas = canvas;
    if (!state.hydrated) {
        const records = normalizedPresetRecords(presetRecordsFromNodeDefinition(node));
        state.records = new Map(records.map((record) => [record.id, record]));
    }
    updatePresetWidgetOptions(node, state);
    const ids = [...state.records.keys()];
    const currentId = String(presetWidget.value ?? "");
    if (currentId && !ids.includes(currentId)) ids.push(currentId);
    presetWidget.options.values = ids;
    state.acceptedId = currentId || MANUAL_PRESET_ID;

    if (!state.wrappedWidgets.has(presetWidget)) {
        const previousCallback = presetWidget.callback;
        presetWidget.callback = function (value, ...args) {
            const requestedId = String(value ?? "");
            const record = state.records.get(requestedId);
            const accepted = record && (
                requestedId === MANUAL_PRESET_ID
                || (record.status === "ready" && record.settings)
            );
            if (!accepted) {
                presetWidget.value = state.acceptedId;
                node.setDirtyCanvas?.(true, false);
                return undefined;
            }
            state.editorBoundId = null;
            state.notice = null;
            state.pendingDelete = false;
            const result = previousCallback?.call(this, value, ...args);
            applyPresetSettings(node, record);
            state.acceptedId = requestedId;
            state.controller?.sync();
            return result;
        };
        state.wrappedWidgets.add(presetWidget);
    }

    node.setDirtyCanvas?.(true, false);
    return true;
}


function editorIsDirty(node, state, values = state.controller?.values() ?? settingsFromNode(node)) {
    const record = selectedRecord(node, state);
    if (!record || record.id === MANUAL_PRESET_ID || record.builtin) return true;
    return state.editorName.trim() !== record.name
        || state.editorDescription.trim() !== record.description.trim()
        || !settingsMatch(values, record.settings);
}


function bindEditorToSelection(node, state) {
    const id = String(widgetMap(node).get(PRESET_WIDGET_NAME)?.value ?? MANUAL_PRESET_ID);
    if (state.editorBoundId === id) {
        if (state.editor) {
            state.editor.nameInput.value = state.editorName;
            state.editor.descriptionInput.value = state.editorDescription;
        }
        return false;
    }
    const record = state.records.get(id) ?? null;
    if (record?.builtin) {
        state.editorName = `${record.name} Copy`;
        state.editorDescription = record.description;
    } else if (record && id !== MANUAL_PRESET_ID) {
        state.editorName = record.name;
        state.editorDescription = record.description;
    } else {
        const storedName = String(widgetMap(node).get(PRESET_NAME_WIDGET_NAME)?.value ?? "").trim();
        state.editorName = storedName && storedName !== "Custom bundle"
            ? storedName
            : "My model stack";
        state.editorDescription = "";
    }
    state.editorBoundId = id;
    state.editorDirty = false;
    if (state.editor) {
        state.editor.nameInput.value = state.editorName;
        state.editor.descriptionInput.value = state.editorDescription;
    }
    return true;
}


function recommendationState(node, values, state = stateFor(node)) {
    const record = selectedRecord(node, state);
    const available = Boolean(
        record
        && record.id !== MANUAL_PRESET_ID
        && record.status === "ready"
        && record.settings,
    );
    return {
        available,
        bundle: available && settingsMatch(values, record.settings),
        clip: available && settingsMatch(values, record.settings, CLIP_RECOMMENDATION_NAMES),
        record,
        vae: available && settingsMatch(values, record.settings, VAE_RECOMMENDATION_NAMES),
    };
}


function applyPresetRecommendation(node) {
    const state = stateFor(node);
    const record = selectedRecord(node, state);
    if (!record || record.id === MANUAL_PRESET_ID || record.status !== "ready" || !record.settings) {
        state.notice = { tone: "warning", text: "No recommended preset settings are available." };
        state.controller?.sync();
        return false;
    }
    const changed = applyPresetSettings(node, record);
    state.pendingDelete = false;
    state.notice = {
        tone: "success",
        text: `${record.name} recommended settings have been restored.`,
    };
    state.controller?.sync();
    return changed;
}


function createEditorField(labelText, control) {
    const wrapper = element(
        "label",
        "awiw-v3-panel__field awiw-v3-panel__field--wide",
    );
    const row = element("span", "awiw-v3-panel__label-row");
    row.append(element("span", "awiw-v3-panel__label", labelText));
    wrapper.append(row, control);
    return wrapper;
}


function installPresetEditor(node, panel, state) {
    const catalogNotice = createV3PanelNotice();
    catalogNotice.root.classList.add("awiw-model-v3-catalog-notice");
    catalogNotice.root.setAttribute("role", "status");
    panel.primary.append(catalogNotice.root);
    const recommendation = createV3PanelSection({
        title: "Preset automation",
        note: "The concrete settings below are saved as execution values",
        className: "awiw-model-v3-automation-section",
        columns: 2,
    });
    const recommendationNotice = createV3PanelNotice();
    recommendationNotice.root.className += " awiw-v3-panel__field--wide";
    const recommendationActions = createV3PanelActions();
    recommendationActions.root.className += " awiw-v3-panel__field--wide";
    const applyButton = recommendationActions.add(
        "apply-recommendation",
        AUTO_RECOMMENDATION_LABEL,
        () => applyPresetRecommendation(node),
        { emphasis: "primary" },
    );
    recommendation.body.append(recommendationNotice.root, recommendationActions.root);

    const editor = createV3PanelSection({
        title: "Custom preset",
        note: "Save the current concrete settings",
        className: "awiw-model-v3-preset-section",
        columns: 2,
    });
    const nameInput = element("input");
    nameInput.type = "text";
    nameInput.maxLength = 80;
    nameInput.placeholder = "e.g. My Krea stack";
    const descriptionInput = element("textarea");
    descriptionInput.maxLength = 400;
    descriptionInput.placeholder = "Optional note about this model configuration";
    const editorNotice = createV3PanelNotice();
    editorNotice.root.className += " awiw-v3-panel__field--wide";
    const actions = createV3PanelActions();
    actions.root.className += " awiw-v3-panel__field--wide";
    const deleteButton = actions.add(
        "delete",
        "Delete",
        () => { void deleteModelStudioPreset(node); },
        { emphasis: "danger" },
    );
    const updateButton = actions.add(
        "update",
        "Update selected preset",
        () => { void saveModelStudioPreset(node, true); },
    );
    const saveButton = actions.add(
        "save-new",
        "Save new preset",
        () => { void saveModelStudioPreset(node, false); },
        { emphasis: "primary" },
    );
    editor.body.append(
        createEditorField("Preset name", nameInput),
        createEditorField("Description", descriptionInput),
        editorNotice.root,
        actions.root,
    );

    state.editor = {
        actions,
        applyButton,
        deleteButton,
        descriptionInput,
        editorNotice,
        nameInput,
        recommendationNotice,
        saveButton,
        updateButton,
    };
    nameInput.addEventListener("input", () => {
        state.editorName = String(nameInput.value ?? "");
        state.editorDirty = true;
        state.editorGeneration += 1;
        state.pendingDelete = false;
        state.notice = null;
        panel.writeWidget(PRESET_NAME_WIDGET_NAME, state.editorName.trim() || "Custom bundle");
        panel.sync();
    });
    descriptionInput.addEventListener("input", () => {
        state.editorDescription = String(descriptionInput.value ?? "");
        state.editorDirty = true;
        state.editorGeneration += 1;
        state.pendingDelete = false;
        state.notice = null;
        panel.sync();
    });

    panel.appendConfigure(recommendation.root, editor.root);
    panel.addSyncHook((values) => {
        if (state.catalogNotice) catalogNotice.set(state.catalogNotice.text, state.catalogNotice.tone);
        else catalogNotice.clear();
        bindEditorToSelection(node, state);
        const selected = selectedRecord(node, state);
        const recommendationStatus = recommendationState(node, values, state);
        if (!recommendationStatus.available) {
            recommendationNotice.set(
                selected && selected.id !== MANUAL_PRESET_ID
                    ? `${selected.name} preset is currently ${recordReadiness(selected)}.`
                    : "Select a preset to apply its recommended settings.",
                selected && selected.id !== MANUAL_PRESET_ID ? "warning" : "info",
            );
        } else if (recommendationStatus.bundle) {
            recommendationNotice.set(
                `${AUTO_RECOMMENDATION_LABEL} active · CLIP ${clipModeLabel(values.clip_mode)} · VAE ${vaeModeLabel(values.vae_mode)}`,
                "success",
            );
        } else {
            recommendationNotice.set(
                `These settings were edited manually. Select ${AUTO_RECOMMENDATION_LABEL} to restore ${selected.name}.`,
                "warning",
            );
        }
        applyButton.disabled = state.busy
            || !recommendationStatus.available
            || recommendationStatus.bundle;

        const custom = Boolean(
            selected
            && selected.id !== MANUAL_PRESET_ID
            && !selected.builtin,
        );
        const dirty = editorIsDirty(node, state, values);
        nameInput.disabled = state.busy;
        descriptionInput.disabled = state.busy;
        saveButton.disabled = state.busy || !state.editorName.trim();
        updateButton.disabled = state.busy || !custom || !dirty || !state.editorName.trim();
        deleteButton.disabled = state.busy || !custom;
        deleteButton.textContent = state.pendingDelete ? "Confirm delete" : "Delete";
        if (state.notice) editorNotice.set(state.notice.text, state.notice.tone);
        else if (selected?.builtin) {
            editorNotice.set("Built-in presets cannot be edited directly. Save as a new preset.");
        } else {
            editorNotice.clear();
        }
    });
    panel.addDisposeHook(() => {
        if (state.controller === panel) state.controller = null;
        state.editor = null;
        // A response owned by this panel must not select a preset or overwrite
        // inputs after removal, undo or remount. The server may still finish a
        // requested library mutation; the next mount reads its fresh snapshot.
        state.hydrateGeneration += 1;
        state.mutationGeneration += 1;
        state.hydrationStarted = false;
        state.busy = false;
        state.catalogNotice = null;
    });
    bindEditorToSelection(node, state);
    panel.sync();
    return state.editor;
}


async function hydratePresetLibrary(node, { request = null, resetEditor = true } = {}) {
    const state = stateFor(node);
    if (typeof request === "function") state.request = request;
    const generation = ++state.hydrateGeneration;
    const editorGeneration = state.editorGeneration;
    const selectedId = String(widgetMap(node).get(PRESET_WIDGET_NAME)?.value ?? MANUAL_PRESET_ID);
    state.hydrationStarted = true;
    try {
        const payload = await state.request(API_BASE, { cache: "no-store" });
        if (generation !== state.hydrateGeneration) return false;
        const currentSelectedId = String(
            widgetMap(node).get(PRESET_WIDGET_NAME)?.value ?? MANUAL_PRESET_ID,
        );
        replaceLibrarySnapshot(node, state, payload, {
            resetEditor: resetEditor
                && !state.editorDirty
                && editorGeneration === state.editorGeneration
                && selectedId === currentSelectedId,
        });
        return true;
    } catch (error) {
        if (generation !== state.hydrateGeneration) return false;
        state.hydrationStarted = false;
        state.notice = { tone: "error", text: String(error?.message ?? error) };
        state.controller?.sync();
        return false;
    }
}


async function refreshModelStudioCatalog(node) {
    const state = stateFor(node);
    if (state.busy) return false;
    const generation = ++state.mutationGeneration;
    state.busy = true;
    state.pendingDelete = false;
    state.notice = null;
    state.catalogNotice = { tone: "info", text: "Refreshing installed models…" };
    state.controller?.sync();
    try {
        const refreshed = await hydratePresetLibrary(node, { resetEditor: false });
        if (generation !== state.mutationGeneration) return false;
        state.catalogNotice = refreshed
            ? { tone: "success", text: "Models refreshed. Current settings were kept. Choose a preset or use Auto to apply it." }
            : { tone: "error", text: `Could not refresh models. ${state.notice?.text ?? "Try again."}` };
        return refreshed;
    } finally {
        if (generation === state.mutationGeneration) {
            state.busy = false;
            state.controller?.sync();
        }
    }
}


function mergeReturnedRecord(node, state, payload) {
    if (!payload?.record || typeof payload.record !== "object") return null;
    const record = normalizedPresetRecords([payload.record])
        .find((candidate) => candidate.id !== MANUAL_PRESET_ID) ?? null;
    if (!record) return null;
    state.records.set(record.id, record);
    updatePresetWidgetOptions(node, state);
    return record;
}


function selectPreset(node, state, id) {
    const target = String(id ?? "");
    if (!target || !state.records.has(target)) return false;
    updatePresetWidgetOptions(node, state);
    if (state.controller) return state.controller.writeWidget(PRESET_WIDGET_NAME, target);
    const widget = widgetMap(node).get(PRESET_WIDGET_NAME);
    if (!widget) return false;
    return setNativeWidgetValue(widget, target, { node, canvas: state.canvas });
}


async function saveModelStudioPreset(node, update = false) {
    const state = stateFor(node);
    if (state.busy) return false;
    const record = selectedRecord(node, state);
    if (update && (!record || record.id === MANUAL_PRESET_ID || record.builtin)) return false;
    if (!state.editorName.trim()) {
        state.notice = { tone: "warning", text: "Enter a preset name." };
        state.controller?.sync();
        return false;
    }
    const requestPayload = presetPayload(node, state, update);
    state.busy = true;
    state.pendingDelete = false;
    state.controller?.sync();
    const generation = ++state.mutationGeneration;
    try {
        if (state.revision == null) {
            const hydrated = await hydratePresetLibrary(node, { resetEditor: false });
            if (generation !== state.mutationGeneration) return false;
            if (!hydrated || state.revision == null) return false;
        }
        state.hydrateGeneration += 1;
        requestPayload.expected_revision = state.revision;
        const payload = await state.request(PRESET_API, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(requestPayload),
        });
        if (generation !== state.mutationGeneration) return false;
        const records = replaceLibrarySnapshot(node, state, payload);
        const returned = mergeReturnedRecord(node, state, payload);
        if (records.length <= 1 && !returned) {
            await hydratePresetLibrary(node);
            if (generation !== state.mutationGeneration) return false;
        }
        const selectedId = String(
            payload?.selected
            ?? payload?.preset_id
            ?? payload?.record?.id
            ?? returned?.id
            ?? [...state.records.values()].find(
                (candidate) => candidate.name.toLowerCase() === state.editorName.trim().toLowerCase(),
            )?.id
            ?? "",
        );
        if (selectedId) selectPreset(node, state, selectedId);
        state.notice = {
            tone: "success",
            text: update ? "Preset updated." : "New preset saved.",
        };
        state.editorBoundId = null;
        state.controller?.sync();
        return true;
    } catch (error) {
        if (generation !== state.mutationGeneration) return false;
        if (error?.code === "stale_revision") {
            const refreshed = await hydratePresetLibrary(node, { resetEditor: false });
            if (generation !== state.mutationGeneration) return false;
            if (refreshed) {
                state.notice = {
                    tone: "error",
                    text: "The preset library changed. Review the latest version and try again.",
                };
            } else {
                state.revision = null;
            }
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


async function deleteModelStudioPreset(node) {
    const state = stateFor(node);
    if (state.busy) return false;
    const record = selectedRecord(node, state);
    if (!record || record.id === MANUAL_PRESET_ID || record.builtin) return false;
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
            const hydrated = await hydratePresetLibrary(node, { resetEditor: false });
            if (generation !== state.mutationGeneration) return false;
            if (!hydrated || state.revision == null) return false;
        }
        state.hydrateGeneration += 1;
        const payload = await state.request(PRESET_API, {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                preset_id: record.id,
                expected_revision: state.revision,
            }),
        });
        if (generation !== state.mutationGeneration) return false;
        replaceLibrarySnapshot(node, state, payload);
        state.records.delete(record.id);
        updatePresetWidgetOptions(node, state);
        const selectedId = String(payload?.selected ?? payload?.recent ?? MANUAL_PRESET_ID);
        selectPreset(node, state, state.records.has(selectedId) ? selectedId : MANUAL_PRESET_ID);
        state.pendingDelete = false;
        state.notice = { tone: "success", text: "Preset deleted." };
        state.editorBoundId = null;
        state.controller?.sync();
        return true;
    } catch (error) {
        if (generation !== state.mutationGeneration) return false;
        state.pendingDelete = false;
        if (error?.code === "stale_revision") {
            const refreshed = await hydratePresetLibrary(node, { resetEditor: false });
            if (generation !== state.mutationGeneration) return false;
            if (refreshed) {
                state.notice = {
                    tone: "error",
                    text: "The preset library changed. Review the preset before deleting.",
                };
            } else {
                state.revision = null;
            }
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


function installPreviewPanel(node, { request = null } = {}) {
    if (!isCanonicalNode(node)) return null;
    installStyles();
    const state = stateFor(node);
    state.canvas = app.canvas;
    if (typeof request === "function") state.request = request;
    const existing = state.controller;
    if (existing && !existing.disposed
        && (!Array.isArray(node.widgets) || node.widgets.includes(existing.domWidget))) {
        // Lifecycle callbacks reuse the existing controller and its hooks.
        refreshV3PanelLifecycle(existing);
        existing.layout?.invalidate("model-lifecycle-refresh");
        return existing;
    }
    const disabledWhileBusy = () => state.busy;
    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "Model Studio",
        subtitle: "Load once. Share the stack.",
        identity: "model",
        configurePresentation: "integrated",
        status: (values) => {
            const recommendation = recommendationState(node, values, state);
            if (!recommendation.record || recommendation.record.id === MANUAL_PRESET_ID) {
                return "CUSTOM";
            }
            if (!recommendation.available) {
                return String(recordReadiness(recommendation.record) || "UNAVAILABLE").toUpperCase();
            }
            return recommendation.bundle ? "AUTO" : "EDITED";
        },
        primaryFields: [
            {
                name: PRESET_WIDGET_NAME,
                label: "Preset",
                hideLabel: true,
                optionLabel: (value) => presetLabel(state.records.get(String(value ?? ""))) || value,
                disabled: disabledWhileBusy,
            },
        ],
        primaryActions: [
            {
                name: "refresh-models",
                label: "Refresh models",
                showLabel: true,
                title: "Rescan installed models and preset readiness while keeping current settings",
                disabled: disabledWhileBusy,
                onClick: () => { void refreshModelStudioCatalog(node); },
            },
        ],
        overview: (values, { basename }) => {
            const recommendation = recommendationState(node, values, state);
            const source = values.source_kind === "checkpoint"
                ? values.checkpoint_name
                : values.diffusion_name;
            const clipName = values.clip_mode === "embedded"
                ? ""
                : basename(values.clip_name1) || "Not selected";
            const vaeName = values.vae_mode === "embedded"
                ? ""
                : basename(values.vae_name) || "Not selected";
            const clipPrefix = recommendation.clip
                ? `${AUTO_DISPLAY_LABEL} → `
                : "Manual → ";
            const vaePrefix = recommendation.vae
                ? `${AUTO_DISPLAY_LABEL} → `
                : "Manual → ";
            return {
                eyebrow: sourceKindLabel(values.source_kind),
                badge: recommendation.bundle ? "AUTO" : (recommendation.available ? "EDITED" : ""),
                title: basename(source) || "No model selected",
                meta: [
                    `CLIP · ${clipPrefix}${clipModeLabel(values.clip_mode)}${clipName ? ` · ${clipName}` : ""}`,
                    `VAE · ${vaePrefix}${vaeModeLabel(values.vae_mode)}${vaeName ? ` · ${vaeName}` : ""}`,
                ],
            };
        },
        configureLabel: (values) => {
            const recommendation = recommendationState(node, values, state);
            return `Configure · ${sourceKindLabel(values.source_kind)} · ${recommendation.bundle ? AUTO_DISPLAY_LABEL : "Manual"}`;
        },
        sections: [
            {
                title: "Model source",
                note: "Checkpoint or standalone diffusion model",
                className: "awiw-model-v3-source-section",
                columns: 2,
                fields: [
                    {
                        name: "source_kind",
                        label: "Source",
                        kind: "segmented",
                        optionLabel: SOURCE_KIND_LABELS,
                        disabled: disabledWhileBusy,
                    },
                    {
                        name: "checkpoint_name",
                        label: "Checkpoint",
                        visible: (values) => values.source_kind === "checkpoint",
                        disabled: disabledWhileBusy,
                    },
                    {
                        name: "diffusion_name",
                        label: "Diffusion model",
                        visible: (values) => values.source_kind !== "checkpoint",
                        disabled: disabledWhileBusy,
                    },
                    {
                        name: "secondary_diffusion_name",
                        label: "Secondary diffusion model · optional",
                        visible: (values) => values.source_kind !== "checkpoint",
                        disabled: disabledWhileBusy,
                    },
                ],
            },
            {
                title: "CLIP",
                note: "Embedded or external text encoder",
                className: "awiw-model-v3-clip-section",
                columns: 2,
                fields: [
                    {
                        name: "clip_mode",
                        label: "CLIP source",
                        kind: "segmented",
                        optionLabel: CLIP_MODE_LABELS,
                        disabled: disabledWhileBusy,
                    },
                    {
                        name: "clip_name1",
                        label: "CLIP / text encoder 1",
                        wide: false,
                        className: "awiw-model-v3-field--clip-primary",
                        visible: (values) => values.clip_mode !== "embedded",
                        disabled: disabledWhileBusy,
                    },
                    {
                        name: "clip_name2",
                        label: "CLIP / text encoder 2",
                        wide: false,
                        className: "awiw-model-v3-field--clip-secondary",
                        visible: (values) => values.clip_mode === "dual",
                        disabled: disabledWhileBusy,
                    },
                ],
            },
            {
                title: "VAE",
                note: "Checkpoint embedded or external VAE",
                className: "awiw-model-v3-vae-section",
                columns: 2,
                fields: [
                    {
                        name: "vae_mode",
                        label: "VAE source",
                        kind: "segmented",
                        optionLabel: VAE_MODE_LABELS,
                        disabled: disabledWhileBusy,
                    },
                    {
                        name: "vae_name",
                        label: "External VAE",
                        visible: (values) => values.vae_mode === "external",
                        disabled: disabledWhileBusy,
                    },
                ],
            },
            {
                title: "Advanced",
                note: "Auto uses ComfyUI's native loader policy. ComfyUI detects file quantization; FP8 fast is a manual runtime preference and is not always faster.",
                noteLayout: "stacked",
                className: "awiw-model-v3-advanced-section",
                visible: (values) => values.source_kind !== "checkpoint" || values.clip_mode !== "embedded",
                columns: 3,
                fields: [
                    {
                        name: "weight_dtype",
                        label: "Weight dtype",
                        optionLabel: { default: "Auto (ComfyUI)" },
                        wide: false,
                        visible: (values) => values.source_kind !== "checkpoint",
                        disabled: disabledWhileBusy,
                    },
                    {
                        name: "clip_type",
                        label: "CLIP type",
                        wide: false,
                        visible: (values) => values.clip_mode !== "embedded",
                        disabled: disabledWhileBusy,
                    },
                    {
                        name: "clip_device",
                        label: "CLIP device",
                        wide: false,
                        visible: (values) => values.clip_mode !== "embedded",
                        disabled: disabledWhileBusy,
                    },
                ],
            },
            {
                title: "Internal",
                visible: false,
                columns: 1,
                fields: [
                    { name: "context_channel" },
                    { name: "custom_channel" },
                    { name: PRESET_NAME_WIDGET_NAME },
                ],
            },
        ],
    });
    if (!panel) return null;
    panel.root.classList.add("awiw-model-v3-panel");
    panel.addSyncHook((values) => {
        panel.root.dataset.awiwModelClipMode = String(values.clip_mode ?? "embedded");
    });
    state.controller = panel;
    if (!state.editor) installPresetEditor(node, panel, state);
    panel.sync();
    if (
        !state.hydrationStarted
        && globalThis.window?.document === globalThis.document
    ) {
        void hydratePresetLibrary(node);
    }
    return panel;
}


function restoreSerializedPresetId(node, serializedNode) {
    if (!isCanonicalNode(node) || !Array.isArray(serializedNode?.widgets_values)) {
        return false;
    }
    const savedId = serializedNode.widgets_values[0];
    if (typeof savedId !== "string" || !savedId) return false;
    const presetWidget = (Array.isArray(node.widgets) ? node.widgets : [])
        .find((widget) => widget?.name === PRESET_WIDGET_NAME);
    if (!presetWidget) return false;
    presetWidget.options ??= {};
    if (Array.isArray(presetWidget.options.values)
        && !presetWidget.options.values.includes(savedId)) {
        presetWidget.options.values = [...presetWidget.options.values, savedId];
    }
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
        installPreviewPresetBridge(node, { canvas: app.canvas });
        installPreviewPanel(node);
    },

    loadedGraphNode(node) {
        installPreviewPresetBridge(node, { canvas: app.canvas });
        installPreviewPanel(node);
    },
});


export {
    AUTO_RECOMMENDATION_LABEL,
    CLIP_MODE_LABELS,
    MANUAL_PRESET_ID,
    NODE_ID,
    PRESET_NAME_WIDGET_NAME,
    PRESET_WIDGET_NAME,
    SETTING_WIDGET_NAMES,
    VAE_MODE_LABELS,
    applyPresetSettings,
    applyPresetRecommendation,
    deleteModelStudioPreset,
    hydratePresetLibrary,
    installConfigureRestore,
    installPreviewPanel,
    installPreviewPresetBridge,
    normalizedPresetRecords,
    presetRecordsFromNodeDefinition,
    recommendationState,
    refreshModelStudioCatalog,
    restoreSerializedPresetId,
    saveModelStudioPreset,
    stateFor as getModelStudioV3State,
};

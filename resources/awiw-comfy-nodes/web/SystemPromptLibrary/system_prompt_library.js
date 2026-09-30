import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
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
    V3_PANEL_UTILITY_ACTION_CLASS,
} from "../_awiw_core/v3_panel.js";
import { uniquelyMatchedExecutionItem } from "../_awiw_core/v3_execution.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";


const NODE_ID = "Anythingwhatiwant_SystemPromptLibrary";
const EXTENSION_NAME = "Anythingwhatiwant.SystemPromptLibrary";
const API_BASE = "/anythingwhatiwant/system-prompt-library";
const STYLE_ID = "anythingwhatiwant-system-prompt-library-style";
const EMPTY_PROMPT_OPTION = "(no prompt files found)";
const PROMPT_NAME_WIDGET = "prompt_name";
const PROMPT_CONTENT_WIDGET = "prompt_content";
const PROMPT_REVISION_WIDGET = "prompt_revision";
const LAST_EXECUTION_PROPERTY = "awiw_system_prompt_v3_last_execution";
const LIBRARY_WRITE_TIMEOUT_MS = 30_000;
const NODE_STATES = new WeakMap();
const ACTIVE_NODES = new Set();
const CONFIGURE_WRAPPED_NODE_TYPES = new WeakSet();
let libraryWriteQueue = Promise.resolve();
let libraryGeneration = 0;


registerV3PanelThemeExtension(app);


function isCanonicalNode(node) {
    return node?.comfyClass === NODE_ID || node?.type === NODE_ID;
}


function textValue(value) {
    return value === undefined || value === null ? "" : String(value);
}


function displayName(prompt) {
    return textValue(prompt).replace(/\.txt$/iu, "");
}


function promptPathFromName(name) {
    const trimmed = textValue(name).trim().replaceAll("\\", "/");
    return trimmed && !trimmed.toLowerCase().endsWith(".txt")
        ? `${trimmed}.txt`
        : trimmed;
}


function normalizedExecutionSnapshot(value) {
    if (!value || typeof value !== "object" || Number(value.version) !== 1) return null;
    const prompt = textValue(value.prompt);
    const revision = textValue(value.revision);
    if (!prompt || !revision) return null;
    return {
        prompt,
        revision,
        characters: Math.max(0, Math.round(Number(value.characters) || 0)),
    };
}


function readExecutionSnapshot(node) {
    return normalizedExecutionSnapshot(node?.properties?.[LAST_EXECUTION_PROPERTY]);
}


function storeExecutionSnapshot(node, execution) {
    const normalized = normalizedExecutionSnapshot({ version: 1, ...execution });
    if (!normalized) return null;
    node.properties ??= {};
    node.properties[LAST_EXECUTION_PROPERTY] = { version: 1, ...normalized };
    node.graph?.change?.();
    return normalized;
}


function executionMatchesSelection(state) {
    return Boolean(
        state?.selected
        && state.lastExecution?.prompt === state.selected
        && state.lastExecution?.revision === state.revision,
    );
}


function stateFor(node, { fetchApi } = {}) {
    let state = NODE_STATES.get(node);
    if (!state) {
        const widgets = promptWidgets(node);
        const serializedName = textValue(widgets.get(PROMPT_NAME_WIDGET)?.value);
        const selected = serializedName === EMPTY_PROMPT_OPTION ? "" : serializedName;
        const content = textValue(widgets.get(PROMPT_CONTENT_WIDGET)?.value);
        const revision = textValue(widgets.get(PROMPT_REVISION_WIDGET)?.value);
        state = {
            acceptedName: serializedName,
            busy: false,
            busyRequestToken: 0,
            draft: !selected,
            draftContent: selected ? content : "",
            draftName: displayName(selected),
            fetchApi,
            lastExecution: readExecutionSnapshot(node),
            libraryLoaded: false,
            notice: null,
            panel: null,
            pending: null,
            prompts: [],
            recent: null,
            recentGeneration: 0,
            requestToken: 0,
            revision,
            savedContent: selected ? content : "",
            savedName: displayName(selected),
            selected,
            ui: null,
            wrappedWidgets: new WeakSet(),
        };
        NODE_STATES.set(node, state);
    } else if (fetchApi) {
        state.fetchApi = fetchApi;
    }
    return state;
}


function adoptRecordState(state, record) {
    if (!state || !record) return;
    state.acceptedName = textValue(record.prompt);
    state.selected = textValue(record.prompt);
    state.revision = textValue(record.revision);
    state.savedName = displayName(record.prompt);
    state.savedContent = textValue(record.content);
    state.draftName = state.savedName;
    state.draftContent = state.savedContent;
    state.draft = false;
    state.pending = null;
    state.notice = null;
}


function promptWidgets(node) {
    return new Map(
        (Array.isArray(node?.widgets) ? node.widgets : [])
            .map((widget) => [widget?.name, widget]),
    );
}


function preserveComboValue(widget, value) {
    if (!widget) return;
    widget.options ??= {};
    if (!Array.isArray(widget.options.values)) return;
    if (widget.options.values.includes(value)) return;
    widget.options.values = [...widget.options.values, value];
}


async function fetchPromptRecord(
    promptName,
    fetchApi = (...args) => api.fetchApi(...args),
    { signal = undefined } = {},
) {
    const path = `${API_BASE}/prompt?prompt=${encodeURIComponent(promptName)}`;
    const response = await fetchApi(path, { cache: "no-store", signal });
    let payload = {};
    try {
        payload = await response.json();
    } catch {
        payload = {};
    }
    if (!response?.ok) {
        throw new Error(String(payload?.error || "Could not read the selected system prompt"));
    }
    if (
        !payload
        || typeof payload.prompt !== "string"
        || typeof payload.content !== "string"
        || typeof payload.revision !== "string"
        || !payload.revision
    ) {
        throw new Error("The System Prompt Library returned an invalid prompt record");
    }
    return payload;
}


function applyPromptRecord(
    node,
    record,
    { state, previousCallback = null, callbackThis = null, callbackArgs = [] } = {},
) {
    const widgets = promptWidgets(node);
    const nameWidget = widgets.get(PROMPT_NAME_WIDGET);
    const contentWidget = widgets.get(PROMPT_CONTENT_WIDGET);
    const revisionWidget = widgets.get(PROMPT_REVISION_WIDGET);
    if (!nameWidget || !contentWidget || !revisionWidget) return false;

    preserveComboValue(nameWidget, record.prompt);
    const updates = [
        [contentWidget, record.content],
        [revisionWidget, record.revision],
        [nameWidget, record.prompt],
    ];
    let changed = false;
    for (const [widget, value] of updates) {
        const previous = widget.value;
        if (!setNativeWidgetValue(widget, value, {
            node,
            canvas: app.canvas,
            invokeCallback: false,
        })) continue;
        changed = true;
        node.onWidgetChanged?.(widget.name, value, previous, widget);
    }

    if (state) adoptRecordState(state, record);
    previousCallback?.call(callbackThis ?? nameWidget, record.prompt, ...callbackArgs);
    if (changed) {
        node.graph?.incrementVersion?.();
        node.setDirtyCanvas?.(true, true);
    }
    state?.panel?.sync();
    return changed;
}


async function materializePromptSelection(
    node,
    promptName,
    {
        state,
        requestToken,
        previousCallback = null,
        callbackThis = null,
        callbackArgs = [],
        fetchApi,
    },
) {
    try {
        const record = await fetchPromptRecord(promptName, fetchApi);
        if (requestToken !== state.requestToken) return false;
        if (record.prompt !== promptName) {
            throw new Error("The System Prompt Library returned a different prompt");
        }
        applyPromptRecord(node, record, {
            state,
            previousCallback,
            callbackThis,
            callbackArgs,
        });
        if (state.panel) void rememberRecentSelection(state, promptName);
        return true;
    } catch (error) {
        if (requestToken === state.requestToken) {
            console.warn(
                `Anythingwhatiwant: could not materialize system prompt ${promptName}`,
                error,
            );
            node.setDirtyCanvas?.(true, false);
        }
        return false;
    }
}


function installPromptSnapshotBridge(node, { fetchApi } = {}) {
    if (!isCanonicalNode(node)) return false;
    const widgets = promptWidgets(node);
    const nameWidget = widgets.get(PROMPT_NAME_WIDGET);
    const contentWidget = widgets.get(PROMPT_CONTENT_WIDGET);
    const revisionWidget = widgets.get(PROMPT_REVISION_WIDGET);
    if (!nameWidget || !contentWidget || !revisionWidget) return false;

    const state = stateFor(node, { fetchApi });

    const currentName = String(nameWidget.value ?? "");
    if (currentName) {
        preserveComboValue(nameWidget, currentName);
        state.acceptedName = currentName;
    }

    if (!state.wrappedWidgets.has(nameWidget)) {
        const previousCallback = nameWidget.callback;
        nameWidget.callback = function (value, ...args) {
            const requestedName = String(value ?? "");
            const acceptedName = state.acceptedName;
            const requestToken = ++state.requestToken;

            // Comfy assigns the Combo value before invoking its callback. Keep
            // the last complete name/content/revision tuple until the read wins.
            nameWidget.value = acceptedName;
            node.setDirtyCanvas?.(true, false);
            if (!requestedName || requestedName === acceptedName) {
                return Promise.resolve(false);
            }
            if (
                state.panel
                && hasUnsavedChanges(state)
                && typeof globalThis.confirm === "function"
                && !globalThis.confirm("Discard the unsaved prompt edits and open another saved prompt?")
            ) {
                state.panel.sync();
                return Promise.resolve(false);
            }
            return materializePromptSelection(node, requestedName, {
                state,
                requestToken,
                previousCallback,
                callbackThis: this,
                callbackArgs: args,
                fetchApi: state.fetchApi,
            });
        };
        state.wrappedWidgets.add(nameWidget);
    }

    node.setDirtyCanvas?.(true, false);
    return true;
}


function restoreSerializedPromptName(node, serializedNode) {
    if (!isCanonicalNode(node) || !Array.isArray(serializedNode?.widgets_values)) {
        return false;
    }
    const savedName = serializedNode.widgets_values[0];
    if (typeof savedName !== "string" || !savedName) return false;
    const nameWidget = promptWidgets(node).get(PROMPT_NAME_WIDGET);
    if (!nameWidget) return false;

    preserveComboValue(nameWidget, savedName);
    nameWidget.value = savedName;
    const state = NODE_STATES.get(node);
    if (state) {
        const widgets = promptWidgets(node);
        const savedContent = textValue(widgets.get(PROMPT_CONTENT_WIDGET)?.value);
        const savedRevision = textValue(widgets.get(PROMPT_REVISION_WIDGET)?.value);
        const selectedName = savedName === EMPTY_PROMPT_OPTION ? "" : savedName;
        const sameSnapshot = (
            state.acceptedName === savedName
            && state.selected === selectedName
            && state.savedContent === savedContent
            && state.revision === savedRevision
        );

        // Comfy can replay onConfigure for the same live node while switching
        // workflow tabs.  Treat that replay as a true no-op: invalidating the
        // in-flight library read here used to strand `busy` and permanently
        // disable the visible preset selector.  It also discarded unsaved
        // editor text even though the serialized snapshot had not changed.
        if (!sameSnapshot) {
            state.requestToken += 1;
            if (state.busyRequestToken) {
                state.busyRequestToken = 0;
                state.busy = false;
            }
            if (savedName === EMPTY_PROMPT_OPTION) {
                state.acceptedName = savedName;
                state.selected = "";
                state.savedName = "";
                state.savedContent = "";
                state.revision = "";
                state.draft = true;
                state.draftName = "";
                state.draftContent = "";
            } else {
                adoptRecordState(state, {
                    prompt: savedName,
                    content: savedContent,
                    revision: savedRevision,
                });
            }
            state.panel?.sync();
        }
    }
    installPromptSnapshotBridge(node);
    return true;
}


function installConfigureRestore(nodeType, nodeData) {
    if (nodeData?.name !== NODE_ID || !nodeType?.prototype) return false;
    if (CONFIGURE_WRAPPED_NODE_TYPES.has(nodeType)) return true;
    const previous = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function (serializedNode, ...args) {
        const result = previous?.call(this, serializedNode, ...args);
        restoreSerializedPromptName(this, serializedNode);
        return result;
    };
    CONFIGURE_WRAPPED_NODE_TYPES.add(nodeType);
    return true;
}


class LibraryApiError extends Error {
    constructor(message, status = 0, payload = {}) {
        super(message);
        this.name = "LibraryApiError";
        this.status = status;
        this.code = textValue(payload?.code);
        this.payload = payload;
    }
}


async function fetchJson(path, options = {}, fetchApi = (...args) => api.fetchApi(...args)) {
    const requestOptions = { cache: "no-store", ...options };
    if (requestOptions.body && !requestOptions.headers) {
        requestOptions.headers = { "Content-Type": "application/json" };
    }
    const response = await fetchApi(path, requestOptions);
    let payload = {};
    try { payload = await response.json(); } catch { payload = {}; }
    if (!response?.ok) {
        throw new LibraryApiError(
            textValue(payload?.error) || `Prompt library request failed with HTTP ${response?.status ?? "?"}.`,
            Number(response?.status) || 0,
            payload,
        );
    }
    return payload;
}


function hasUnsavedChanges(state) {
    if (!state) return false;
    if (state.draft) return Boolean(state.draftName.trim() || state.draftContent);
    return state.draftName !== state.savedName || state.draftContent !== state.savedContent;
}


function setWidgetOptions(node, state) {
    const widget = promptWidgets(node).get(PROMPT_NAME_WIDGET);
    if (!widget) return;
    const options = state.recent && state.prompts.includes(state.recent)
        ? [state.recent, ...state.prompts.filter((prompt) => prompt !== state.recent)]
        : [...state.prompts];
    if (state.selected && !options.includes(state.selected)) options.push(state.selected);
    if (!options.length) options.push(EMPTY_PROMPT_OPTION);
    widget.options ??= {};
    widget.options.values = options;
}


function applyEmptySnapshot(node, state) {
    const widgets = promptWidgets(node);
    const updates = [
        [widgets.get(PROMPT_CONTENT_WIDGET), ""],
        [widgets.get(PROMPT_REVISION_WIDGET), ""],
        [widgets.get(PROMPT_NAME_WIDGET), EMPTY_PROMPT_OPTION],
    ];
    for (const [widget, value] of updates) {
        if (!widget) continue;
        const previous = widget.value;
        if (!setNativeWidgetValue(widget, value, { node, canvas: app.canvas, invokeCallback: false })) {
            continue;
        }
        node.onWidgetChanged?.(widget.name, value, previous, widget);
    }
    state.acceptedName = EMPTY_PROMPT_OPTION;
    state.selected = "";
    state.revision = "";
    state.savedName = "";
    state.savedContent = "";
    state.draftName = "";
    state.draftContent = "";
    state.draft = true;
    state.pending = null;
    node.graph?.incrementVersion?.();
    node.setDirtyCanvas?.(true, true);
}


async function fetchStableLibrary(state, requestToken, attempts = 3) {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
        const generation = libraryGeneration;
        const library = await fetchJson(API_BASE, {}, state.fetchApi);
        if (requestToken !== state.requestToken) return null;
        if (generation === libraryGeneration) return library;
    }
    throw new Error("The prompt library changed while refreshing · try again");
}


async function loadLibrary(node, state, { refreshSelection = false } = {}) {
    if (
        refreshSelection
        && hasUnsavedChanges(state)
        && typeof globalThis.confirm === "function"
        && !globalThis.confirm("Discard the unsaved prompt edits and refresh from disk?")
    ) {
        return false;
    }
    const token = ++state.requestToken;
    state.busy = true;
    state.busyRequestToken = token;
    state.notice = null;
    state.panel?.sync();
    try {
        const library = await fetchStableLibrary(state, token);
        if (!library || token !== state.requestToken) return false;
        state.prompts = Array.isArray(library.prompts)
            ? library.prompts.filter((value) => typeof value === "string" && value)
            : [];
        state.recent = typeof library.recent === "string" ? library.recent : null;
        state.libraryLoaded = true;
        setWidgetOptions(node, state);
        if (refreshSelection) {
            const target = state.prompts.includes(state.selected)
                ? state.selected
                : state.prompts.includes(state.recent)
                    ? state.recent
                    : (state.prompts[0] || "");
            if (target) {
                const record = await fetchPromptRecord(target, state.fetchApi);
                if (token !== state.requestToken) return false;
                applyPromptRecord(node, record, { state });
                state.notice = { text: "Prompt library refreshed", tone: "success" };
            } else {
                applyEmptySnapshot(node, state);
                state.notice = { text: "No saved system prompts", tone: "warning" };
            }
        }
        return true;
    } catch (error) {
        if (token === state.requestToken) {
            state.notice = {
                text: error?.message || "Could not refresh the prompt library",
                tone: "error",
            };
        }
        return false;
    } finally {
        if (state.busyRequestToken === token) {
            state.busyRequestToken = 0;
            state.busy = false;
            state.panel?.sync();
        }
    }
}


function broadcastLibraryState({ prompts = null, recent = null } = {}) {
    libraryGeneration += 1;
    for (const node of ACTIVE_NODES) {
        const state = NODE_STATES.get(node);
        if (!state) continue;
        if (Array.isArray(prompts)) state.prompts = [...prompts];
        state.recent = recent || null;
        setWidgetOptions(node, state);
        state.panel?.sync();
    }
}


function queueLibraryWrite(write) {
    const run = async () => {
        const controller = typeof globalThis.AbortController === "function"
            ? new globalThis.AbortController()
            : null;
        let timeoutId = null;
        const timeout = new Promise((_, reject) => {
            timeoutId = globalThis.setTimeout?.(() => {
                controller?.abort?.();
                reject(new Error("Prompt library write timed out"));
            }, LIBRARY_WRITE_TIMEOUT_MS);
        });
        try {
            return await Promise.race([
                Promise.resolve().then(() => write(controller?.signal)),
                timeout,
            ]);
        } finally {
            if (timeoutId !== null) globalThis.clearTimeout?.(timeoutId);
        }
    };
    const pending = libraryWriteQueue.then(run, run);
    libraryWriteQueue = pending.catch(() => undefined);
    return pending;
}


async function rememberRecentSelection(state, prompt) {
    const generation = ++state.recentGeneration;
    try {
        const writeRecent = (signal) => fetchJson(`${API_BASE}/recent`, {
            method: "POST",
            body: JSON.stringify({ prompt }),
            signal,
        }, state.fetchApi);
        const library = await queueLibraryWrite(writeRecent);
        if (generation !== state.recentGeneration) return false;
        state.prompts = Array.isArray(library.prompts) ? library.prompts : state.prompts;
        broadcastLibraryState({
            prompts: state.prompts,
            recent: typeof library.recent === "string" ? library.recent : prompt,
        });
        return true;
    } catch {
        return false;
    }
}


function startDraft(state) {
    if (hasUnsavedChanges(state) && typeof globalThis.confirm === "function") {
        if (!globalThis.confirm("Discard the current unsaved edits and start a new prompt?")) return;
    }
    state.draft = true;
    state.draftName = "";
    state.draftContent = "";
    state.pending = null;
    state.notice = null;
    state.panel?.sync();
    state.ui?.nameInput?.focus?.();
}


function resetDraft(state) {
    state.pending = null;
    state.notice = null;
    if (state.selected) {
        state.draft = false;
        state.draftName = state.savedName;
        state.draftContent = state.savedContent;
    } else {
        state.draft = true;
        state.draftName = "";
        state.draftContent = "";
    }
    state.panel?.sync();
}


async function saveDraft(node, state) {
    if (state.busy || state.pending?.type === "delete") return false;
    const candidate = promptPathFromName(state.draftName);
    if (!candidate) {
        state.notice = { text: "Give this prompt a name before saving", tone: "warning" };
        state.panel?.sync();
        return false;
    }
    const editingSelected = Boolean(!state.draft && state.selected && candidate === state.selected);
    const overwritingConflict = state.pending?.type === "overwrite";
    const overwrite = editingSelected || overwritingConflict;
    const expectedRevision = overwritingConflict
        ? state.pending.currentRevision
        : editingSelected ? state.revision : null;
    const token = ++state.requestToken;
    state.busy = true;
    state.busyRequestToken = token;
    state.notice = null;
    state.panel?.sync();
    try {
        const result = await queueLibraryWrite((signal) => fetchJson(`${API_BASE}/save`, {
            method: "POST",
            body: JSON.stringify({
                name: state.draftName,
                content: state.draftContent,
                overwrite,
                expected_revision: expectedRevision,
            }),
            signal,
        }, state.fetchApi));
        if (token !== state.requestToken) return false;
        state.prompts = Array.isArray(result.prompts) ? result.prompts : state.prompts;
        state.recent = typeof result.recent === "string" ? result.recent : result.selected;
        setWidgetOptions(node, state);
        applyPromptRecord(node, result.record, { state });
        state.notice = { text: "System prompt saved", tone: "success" };
        broadcastLibraryState({ prompts: state.prompts, recent: state.recent });
        return true;
    } catch (error) {
        if (token !== state.requestToken) return false;
        if (error?.code === "prompt_exists") {
            state.pending = {
                type: "overwrite",
                prompt: textValue(error.payload?.prompt) || candidate,
                currentRevision: textValue(error.payload?.current_revision),
            };
            state.notice = {
                text: `${displayName(state.pending.prompt)} already exists · confirm overwrite`,
                tone: "warning",
            };
        } else if (error?.code === "stale_revision") {
            state.pending = null;
            state.notice = {
                text: "This file changed on disk · refresh it before saving",
                tone: "error",
            };
        } else {
            state.pending = null;
            state.notice = {
                text: error?.message || "Could not save the system prompt",
                tone: "error",
            };
        }
        return false;
    } finally {
        if (state.busyRequestToken === token) {
            state.busyRequestToken = 0;
            state.busy = false;
            state.panel?.sync();
        }
    }
}


async function deleteSelected(node, state) {
    if (state.busy || !state.selected || state.draft) return false;
    if (state.pending?.type !== "delete") {
        if (
            hasUnsavedChanges(state)
            && typeof globalThis.confirm === "function"
            && !globalThis.confirm("Discard the unsaved edits before deleting the saved prompt?")
        ) {
            return false;
        }
        state.draft = false;
        state.draftName = state.savedName;
        state.draftContent = state.savedContent;
        state.pending = { type: "delete" };
        state.notice = {
            text: `Delete ${displayName(state.selected)}? Click Delete again to confirm.`,
            tone: "error",
        };
        state.panel?.sync();
        return false;
    }
    const deleted = state.selected;
    const token = ++state.requestToken;
    state.busy = true;
    state.busyRequestToken = token;
    state.panel?.sync();
    try {
        return await queueLibraryWrite(async (signal) => {
            const result = await fetchJson(`${API_BASE}/delete`, {
                method: "POST",
                body: JSON.stringify({
                    prompt: deleted,
                    expected_revision: state.revision,
                }),
                signal,
            }, state.fetchApi);
            if (token !== state.requestToken) return false;
            state.prompts = Array.isArray(result.prompts) ? result.prompts : [];
            state.recent = typeof result.recent === "string" ? result.recent : null;
            const target = result.selected && state.prompts.includes(result.selected)
                ? result.selected
                : (state.prompts[0] || "");
            const record = target
                ? await fetchPromptRecord(target, state.fetchApi, { signal })
                : null;
            if (token !== state.requestToken) return false;
            setWidgetOptions(node, state);
            if (record) applyPromptRecord(node, record, { state });
            else applyEmptySnapshot(node, state);
            state.notice = { text: `Deleted ${displayName(deleted)}`, tone: "success" };
            broadcastLibraryState({ prompts: state.prompts, recent: state.recent });
            return true;
        });
    } catch (error) {
        if (token === state.requestToken) {
            state.pending = null;
            state.notice = {
                text: error?.message || "Could not delete the system prompt",
                tone: "error",
            };
        }
        return false;
    } finally {
        if (state.busyRequestToken === token) {
            state.busyRequestToken = 0;
            state.busy = false;
            state.panel?.sync();
        }
    }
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


function compactStatusText(state) {
    if (state.busy) return "Updating the prompt library…";
    if (state.notice?.text && ["error", "warning"].includes(state.notice.tone)) {
        return state.notice.text;
    }
    if (state.pending?.type === "delete") return "Delete confirmation pending";
    if (state.pending?.type === "overwrite") return "Overwrite confirmation pending";
    if (state.draft) return state.selected
        ? `New draft · output still uses ${displayName(state.selected)}`
        : "New prompt · save before queueing";
    if (hasUnsavedChanges(state)) return "Unsaved edits · output still uses the saved snapshot";
    if (executionMatchesSelection(state)) return "Saved snapshot · used in last run";
    if (state.notice?.text) return state.notice.text;
    if (state.selected === state.recent) return "Saved · most recently used";
    if (state.selected) return `Saved · ${displayName(state.selected)}`;
    return "No saved system prompt";
}


function installStyles() {
    installStyleOnce(STYLE_ID, `
        .awiw-system-prompt-v3-preview {
            display:flex; flex-direction:column; min-width:0; min-height:112px; padding:10px;
            border:1px solid var(--awiw-v3-border-subtle); border-radius:10px;
            background:var(--awiw-v3-surface-raised); box-shadow:var(--awiw-v3-card-shadow); gap:7px;
        }
        .awiw-system-prompt-v3-preview__head,
        .awiw-system-prompt-v3-preview__meta,
        .awiw-system-prompt-v3-editor__actions { display:flex; align-items:center; min-width:0; gap:6px; }
        .awiw-system-prompt-v3-preview__head { justify-content:space-between; }
        .awiw-system-prompt-v3-preview__name {
            overflow:hidden; color:var(--awiw-v3-accent); font-size:var(--awiw-v3-font-label); font-weight:820;
            letter-spacing:.08em; text-overflow:ellipsis; text-transform:uppercase; white-space:nowrap;
        }
        .awiw-system-prompt-v3-preview textarea {
            flex:1 1 auto; width:100%; min-height:66px; resize:none; overflow:auto; user-select:text;
            font:10px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace;
        }
        .awiw-system-prompt-v3-preview__meta {
            flex:0 0 auto; justify-content:space-between; color:var(--awiw-v3-muted);
            font-size:var(--awiw-v3-font-meta);
        }
        .awiw-system-prompt-v3-preview__status {
            min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
        }
        .awiw-system-prompt-v3-preview__count { flex:0 0 auto; white-space:nowrap; }
        .awiw-system-prompt-v3-editor {
            display:flex; flex:1 1 auto; flex-direction:column; min-height:190px;
            container-type:inline-size;
        }
        .awiw-system-prompt-v3-editor > .awiw-v3-panel__fields {
            display:flex; flex:1 1 auto; flex-direction:column; min-height:0;
        }
        .awiw-system-prompt-v3-editor__content-field {
            display:flex; flex:1 1 auto; flex-direction:column; min-height:0;
        }
        .awiw-system-prompt-v3-editor__content-field textarea {
            flex:1 1 auto; min-height:96px; resize:none; overflow:auto;
        }
        .awiw-system-prompt-v3-editor__actions { justify-content:flex-end; flex-wrap:nowrap; }
        .awiw-system-prompt-v3-editor__actions .is-spacer { flex:1 1 auto; }
        @container (max-width:330px) {
            .awiw-system-prompt-v3-editor__actions { flex-wrap:wrap; }
            .awiw-system-prompt-v3-editor__actions .is-spacer { display:none; }
            .awiw-system-prompt-v3-editor__actions button {
                flex:1 1 calc(50% - 3px);
                min-width:0;
            }
        }
    `);
}


function field(label, control, { className = "" } = {}) {
    const wrapper = element(
        "label",
        `awiw-v3-panel__field awiw-v3-panel__field--wide${className ? ` ${className}` : ""}`,
    );
    const row = element("span", "awiw-v3-panel__label-row");
    row.append(element("span", "awiw-v3-panel__label", label));
    wrapper.append(row, control);
    return wrapper;
}


function createPreviewBlock(node, state) {
    const root = element("section", "awiw-system-prompt-v3-preview");
    const head = element("div", "awiw-system-prompt-v3-preview__head");
    const name = element("span", "awiw-system-prompt-v3-preview__name", "Output snapshot");
    const copy = element("button", V3_PANEL_UTILITY_ACTION_CLASS, "COPY");
    copy.type = "button";
    head.append(name, copy);
    const textarea = element("textarea");
    textarea.readOnly = true;
    textarea.setAttribute?.("aria-label", "Saved system prompt output snapshot");
    const meta = element("div", "awiw-system-prompt-v3-preview__meta");
    const status = element("span", "awiw-system-prompt-v3-preview__status");
    const count = element("span", "awiw-system-prompt-v3-preview__count", "0 characters");
    meta.append(status, count);
    root.append(head, textarea, meta);
    copy.addEventListener("click", () => {
        if (!copyText(state.savedContent)) {
            textarea.focus?.();
            textarea.select?.();
        }
    });
    for (const eventName of ["wheel", "pointerdown", "mousedown", "dblclick", "keydown"]) {
        textarea.addEventListener(eventName, (event) => event.stopPropagation());
    }
    return {
        root,
        name,
        copy,
        count,
        meta,
        textarea,
        status,
        sync() {
            name.textContent = state.selected
                ? `Output snapshot · ${displayName(state.selected)}`
                : "Output snapshot · none saved";
            if (textarea.value !== state.savedContent) textarea.value = state.savedContent;
            textarea.placeholder = state.selected
                ? "This saved prompt is empty"
                : "Save a system prompt before queueing";
            copy.disabled = !state.selected;
            status.textContent = compactStatusText(state);
            const characters = Array.from(state.savedContent).length;
            count.textContent = `${characters.toLocaleString()} ${characters === 1 ? "character" : "characters"}`;
        },
    };
}


function createEditor(node, state) {
    const section = createV3PanelSection({
        title: "Prompt editor",
        note: "Unsaved edits never change the queued snapshot",
        className: "awiw-system-prompt-v3-editor",
        columns: 1,
        noteLayout: "stacked",
    });
    const nameInput = element("input");
    nameInput.type = "text";
    nameInput.placeholder = "e.g. Cinematic translator";
    nameInput.spellcheck = false;
    const editor = element("textarea");
    editor.placeholder = "Write the system prompt you want to reuse…";
    editor.spellcheck = true;
    section.body.append(
        field("Prompt name", nameInput),
        field("System instructions", editor, {
            className: "awiw-system-prompt-v3-editor__content-field",
        }),
    );
    const notice = createV3PanelNotice();
    const actions = createV3PanelActions();
    const newButton = actions.add("new", "New", () => startDraft(state));
    const deleteButton = actions.add("delete", "Delete", () => deleteSelected(node, state), {
        emphasis: "danger",
    });
    const spacer = element("span", "is-spacer");
    actions.root.append(spacer);
    const resetButton = actions.add("reset", "Reset", () => {
        if (state.pending) {
            state.pending = null;
            state.notice = null;
            state.panel?.sync();
            return;
        }
        resetDraft(state);
    });
    const saveButton = actions.add("save", "Save", () => saveDraft(node, state), {
        emphasis: "primary",
    });
    actions.root.classList.add("awiw-system-prompt-v3-editor__actions");
    section.body.append(notice.root, actions.root);

    nameInput.addEventListener("input", () => {
        state.draftName = nameInput.value;
        state.pending = null;
        state.notice = null;
        state.panel?.sync();
    });
    editor.addEventListener("input", () => {
        state.draftContent = editor.value;
        state.pending = null;
        state.notice = null;
        state.panel?.sync();
    });
    for (const control of [nameInput, editor]) {
        for (const eventName of ["wheel", "pointerdown", "mousedown", "dblclick"]) {
            control.addEventListener(eventName, (event) => event.stopPropagation());
        }
        control.addEventListener("keydown", (event) => {
            if ((event.ctrlKey || event.metaKey) && String(event.key ?? "").toLowerCase() === "s") {
                event.preventDefault();
                void saveDraft(node, state);
            }
            event.stopPropagation();
        });
    }
    return {
        root: section.root,
        nameInput,
        editor,
        notice,
        newButton,
        deleteButton,
        resetButton,
        saveButton,
        sync() {
            if (globalThis.document?.activeElement !== nameInput && nameInput.value !== state.draftName) {
                nameInput.value = state.draftName;
            }
            if (globalThis.document?.activeElement !== editor && editor.value !== state.draftContent) {
                editor.value = state.draftContent;
            }
            const dirty = hasUnsavedChanges(state);
            notice.set(state.notice?.text, state.notice?.tone);
            newButton.disabled = state.busy;
            nameInput.disabled = state.busy;
            editor.disabled = state.busy;
            deleteButton.disabled = state.busy || !state.selected || state.draft;
            deleteButton.textContent = state.pending?.type === "delete" ? "Confirm delete" : "Delete";
            resetButton.disabled = state.busy || !dirty && !state.pending;
            resetButton.textContent = state.pending ? "Cancel" : "Reset";
            saveButton.disabled = state.busy
                || state.pending?.type === "delete"
                || !state.draftName.trim()
                || !dirty;
            saveButton.textContent = state.pending?.type === "overwrite"
                ? "Overwrite"
                : (!state.draft && promptPathFromName(state.draftName) === state.selected)
                    ? "Update"
                    : "Save new";
        },
    };
}


function parseExecution(output) {
    const payload = output?.system_prompt_snapshot;
    const value = Array.isArray(payload) ? payload[0] : payload;
    if (!value || typeof value !== "object") return null;
    return normalizedExecutionSnapshot({
        version: 1,
        prompt: textValue(value.prompt),
        revision: textValue(value.revision),
        characters: Math.max(0, Math.round(Number(value.characters) || 0)),
    });
}


function installExecutionHook(node, state) {
    if (state.executionInstalled) return;
    const previous = node.onExecuted;
    state.executionWrapper = function (output, ...args) {
        const result = previous?.call(this, output, ...args);
        const execution = parseExecution(output ?? {});
        if (execution) {
            state.lastExecution = storeExecutionSnapshot(node, execution);
            state.notice = null;
        }
        state.panel?.sync();
        return result;
    };
    node.onExecuted = state.executionWrapper;
    state.executionInstalled = true;
}


function installPreviewPanel(node) {
    if (!isCanonicalNode(node)) return null;
    if (typeof globalThis.document?.createElement !== "function") return null;
    if (typeof node.addDOMWidget !== "function") return null;
    installStyles();
    installPromptSnapshotBridge(node);
    const state = stateFor(node);
    installExecutionHook(node, state);
    if (state.panel && !state.panel.disposed) {
        ACTIVE_NODES.add(node);
        return refreshV3PanelLifecycle(state.panel);
    }
    const preview = createPreviewBlock(node, state);
    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "System Prompt Library",
        subtitle: "Save once. Reuse instructions.",
        status: () => {
            if (state.busy) return "WORKING";
            if (state.pending) return "CONFIRM";
            if (state.draft) return "DRAFT";
            if (hasUnsavedChanges(state)) return "UNSAVED";
            if (!state.selected) return "EMPTY";
            if (executionMatchesSelection(state)) return "USED";
            return state.selected === state.recent ? "RECENT" : "SAVED";
        },
        identity: "system-prompt",
        primaryFields: [{
            name: PROMPT_NAME_WIDGET,
            label: "System prompt",
            hideLabel: true,
            disabled: () => state.busy,
            optionLabel: (value) => {
                if (value === EMPTY_PROMPT_OPTION) return "No saved prompts";
                return `${value === state.recent ? "★ " : ""}${displayName(value)}`;
            },
        }],
        primaryActions: [{
            name: "refresh",
            label: "↻",
            showLabel: true,
            title: "Refresh prompt files from disk",
            disabled: () => state.busy,
            onClick: () => loadLibrary(node, state, { refreshSelection: true }),
        }],
        compactBlocks: [{ root: preview.root, flex: true, sync: preview.sync }],
        configurePresentation: "integrated",
        configureLabel: () => {
            if (state.pending?.type === "delete") return "Configure · confirm deletion";
            if (state.pending?.type === "overwrite") return "Configure · confirm overwrite";
            if (state.draft) return "Configure · new prompt";
            if (hasUnsavedChanges(state)) return "Configure · unsaved edits";
            return `Configure · ${state.selected ? displayName(state.selected) : "create prompt"}`;
        },
        footer: "Anythingwhatiwant",
    });
    if (!panel) return null;
    ACTIVE_NODES.add(node);
    panel.root.classList.add("awiw-system-prompt-v3-dome");
    state.panel = panel;
    state.ui = { preview };
    const editor = createEditor(node, state);
    state.ui = { preview, ...editor };
    panel.appendConfigure(editor.root);
    panel.addSyncHook(() => {
        preview.sync();
        editor.sync();
    });
    panel.addDisposeHook(() => {
        if (state.panel === panel) state.panel = null;
        ACTIVE_NODES.delete(node);
    });
    setWidgetOptions(node, state);
    panel.sync();
    void loadLibrary(node, state, { refreshSelection: false });
    return panel;
}


function acceptApiExecution(event) {
    const node = uniquelyMatchedExecutionItem(event, ACTIVE_NODES, app);
    if (!node) return;
    const state = stateFor(node);
    const execution = parseExecution(event?.detail?.output ?? {});
    if (execution) {
        state.lastExecution = storeExecutionSnapshot(node, execution);
        state.notice = null;
    }
    state.panel?.sync();
}


api.addEventListener?.("executed", acceptApiExecution);


app.registerExtension({
    name: EXTENSION_NAME,

    beforeRegisterNodeDef(nodeType, nodeData) {
        installConfigureRestore(nodeType, nodeData);
    },

    nodeCreated(node) {
        installPromptSnapshotBridge(node);
        installPreviewPanel(node);
    },

    loadedGraphNode(node) {
        installPromptSnapshotBridge(node);
        installPreviewPanel(node);
    },
});


export {
    API_BASE,
    LAST_EXECUTION_PROPERTY,
    NODE_ID,
    PROMPT_CONTENT_WIDGET,
    PROMPT_NAME_WIDGET,
    PROMPT_REVISION_WIDGET,
    applyPromptRecord,
    deleteSelected,
    fetchPromptRecord,
    getSystemPromptLibraryV3State,
    installConfigureRestore,
    installPreviewPanel,
    installPromptSnapshotBridge,
    loadLibrary,
    materializePromptSelection,
    parseExecution,
    preserveComboValue,
    restoreSerializedPromptName,
    saveDraft,
};


function getSystemPromptLibraryV3State(node) {
    return NODE_STATES.get(node) ?? null;
}

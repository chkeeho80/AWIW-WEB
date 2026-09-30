import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import {
    element,
    installStyleOnce,
} from "../_awiw_core/dom.js";
import {
    mountV3Panel,
    refreshV3PanelLifecycle,
    V3_PANEL_UTILITY_ACTION_CLASS,
} from "../_awiw_core/v3_panel.js";
import { uniquelyMatchedExecutionItem } from "../_awiw_core/v3_execution.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";
import { resolveGraphInputOrigin } from "../_awiw_core/wireless_autolink.js";
import { installPromptHandoffBridge } from "./prompt_handoff.js";
import { createPromptTransfer } from "./prompt_transfer.js";


const NODE_ID = "Anythingwhatiwant_MultilineText";
const EXTENSION_NAME = "Anythingwhatiwant.MultilineText";
const STYLE_ID = "anythingwhatiwant-multiline-text-style";
const LAST_EXECUTION_PROPERTY = "awiw_multiline_v3_last_execution";
const NODE_STATES = new WeakMap();
const ACTIVE_NODES = new Set();


registerV3PanelThemeExtension(app);


function isCanonicalNode(node) {
    return String(node?.comfyClass ?? node?.type ?? "") === NODE_ID;
}


function textValue(value) {
    return value === undefined || value === null ? "" : String(value);
}


function firstOutputValue(output, name) {
    const value = output?.[name];
    return Array.isArray(value) ? value[0] : value;
}


function inputIsLinked(node, name = "text_in") {
    const input = (Array.isArray(node?.inputs) ? node.inputs : [])
        .find((candidate) => candidate?.name === name);
    return input?.link !== null && input?.link !== undefined;
}


function connectionSignature(node) {
    const input = (Array.isArray(node?.inputs) ? node.inputs : [])
        .find((candidate) => candidate?.name === "text_in");
    return String(input?.link ?? "");
}


function sourceTitle(node) {
    const origin = resolveGraphInputOrigin(node, "text_in");
    const source = origin?.node;
    if (!source) return "Connected input";
    const raw = String(source.title ?? "").trim();
    const type = String(source.comfyClass ?? source.type ?? "");
    const fallback = type.includes("PromptGenerator")
        ? "Prompt Generator"
        : type.includes("SystemPrompt")
            ? "System Prompt Library"
            : type.includes("PromptCleanup")
                ? "Prompt Cleanup"
                : type.includes("PromptCombiner")
                    ? "Prompt Combiner"
                    : type.includes("Multiline")
                        ? "Multiline Text"
                        : "Text source";
    const title = raw || fallback;
    return `${title} · #${String(source.id ?? "?")}`;
}


function linkedProviderPreview(node) {
    const source = resolveGraphInputOrigin(node, "text_in")?.node;
    if (!source) return null;
    const controller = source?._multilineTextController;
    if (controller && typeof controller.effectiveText === "function") {
        const effective = controller.effectiveText();
        if (effective?.known) return textValue(effective.text);
    }
    const type = String(source.comfyClass ?? source.type ?? "");
    const names = type.includes("SystemPrompt")
        ? ["prompt_content", "prompt"]
        : type.includes("AnyValueToText")
            ? ["last_value"]
            : [];
    for (const name of names) {
        const widget = source.widgets?.find((candidate) => candidate?.name === name);
        if (typeof widget?.value === "string") return widget.value;
    }
    return null;
}


function parseExecution(output, signature) {
    const payload = firstOutputValue(output, "multiline_text_effective");
    if (!payload || typeof payload !== "object" || !Object.hasOwn(payload, "text")) {
        return null;
    }
    return {
        external: Boolean(payload.external),
        signature,
        text: textValue(payload.text),
    };
}


function normalizedExecutionSnapshot(value) {
    if (!value || typeof value !== "object" || Number(value.version) !== 1) return null;
    if (!Object.hasOwn(value, "text")) return null;
    return {
        external: true,
        signature: textValue(value.signature),
        text: textValue(value.text),
    };
}


function readExecutionSnapshot(node) {
    const snapshot = normalizedExecutionSnapshot(node?.properties?.[LAST_EXECUTION_PROPERTY]);
    if (!snapshot) return null;
    if (snapshot.signature !== connectionSignature(node)) {
        delete node.properties[LAST_EXECUTION_PROPERTY];
        return null;
    }
    return snapshot;
}


function storeExecutionSnapshot(node, execution) {
    if (!execution) return null;
    node.properties ??= {};
    const snapshot = {
        version: 1,
        signature: textValue(execution.signature),
        text: textValue(execution.text),
    };
    node.properties[LAST_EXECUTION_PROPERTY] = snapshot;
    node.graph?.change?.();
    return { ...execution };
}


function clearExecutionSnapshot(node) {
    if (node?.properties && Object.hasOwn(node.properties, LAST_EXECUTION_PROPERTY)) {
        delete node.properties[LAST_EXECUTION_PROPERTY];
        node.graph?.change?.();
    }
}


function stateFor(node) {
    let state = NODE_STATES.get(node);
    if (state) return state;
    state = {
        connectionInstalled: false,
        executionInstalled: false,
        lastExecution: readExecutionSnapshot(node),
        panel: null,
        ui: null,
    };
    NODE_STATES.set(node, state);
    return state;
}


function effectiveText(node, state) {
    if (!inputIsLinked(node)) {
        return {
            known: true,
            source: "Local editor",
            text: textValue(state.panel?.readWidget("text")),
        };
    }
    const live = linkedProviderPreview(node);
    if (live !== null) {
        return { known: true, source: sourceTitle(node), text: live };
    }
    if (state.lastExecution?.signature === connectionSignature(node)) {
        return {
            known: true,
            source: sourceTitle(node),
            text: state.lastExecution.text,
        };
    }
    return { known: false, source: sourceTitle(node), text: "" };
}


function installStyles() {
    installStyleOnce(STYLE_ID, `
        .awiw-multiline-v3-editor {
            display:flex; flex-direction:column; min-width:0; min-height:116px;
            padding:var(--awiw-v3-content-padding);
            container-type:inline-size;
            border:1px solid var(--awiw-v3-border-subtle); border-radius:10px;
            background:var(--awiw-v3-surface-raised); box-shadow:var(--awiw-v3-card-shadow);
            gap:var(--awiw-v3-field-gap);
        }
        .awiw-multiline-v3-editor__footer,
        .awiw-multiline-v3-editor__meta,
        .awiw-multiline-v3-editor__actions,
        .awiw-multiline-v3-editor__action-group { display:flex; align-items:center; min-width:0; }
        .awiw-multiline-v3-editor__footer {
            flex:0 0 auto; justify-content:space-between; gap:var(--awiw-v3-field-gap);
        }
        .awiw-multiline-v3-editor__meta {
            flex:1 1 auto; gap:var(--awiw-v3-field-gap); overflow:hidden;
        }
        .awiw-multiline-v3-editor__actions { flex:0 0 auto; gap:8px; }
        .awiw-multiline-v3-editor__action-group { flex:0 0 auto; gap:4px; }
        .awiw-multiline-v3-editor__actions button[data-state="done"] {
            border-color:color-mix(in srgb,var(--awiw-v3-accent) 62%,var(--awiw-v3-border-control));
            color:var(--awiw-v3-text);
        }
        .awiw-multiline-v3-editor textarea {
            flex:1 1 auto; width:100%; min-height:68px; resize:none; overflow:auto; user-select:text;
            font-family:ui-monospace,SFMono-Regular,Consolas,monospace;
            font-size:var(--awiw-v3-font-control); line-height:1.45;
        }
        .awiw-multiline-v3-editor textarea[data-external="true"] {
            color:var(--awiw-v3-readonly-text); background:var(--awiw-v3-readonly-surface);
        }
        .awiw-multiline-v3-editor__meta {
            color:var(--awiw-v3-muted); font-size:var(--awiw-v3-font-meta);
        }
        .awiw-multiline-v3-editor__count { flex:0 0 auto; white-space:nowrap; }
        .awiw-multiline-v3-editor__source { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        @container (max-width:360px) {
            .awiw-multiline-v3-editor__footer { flex-wrap:wrap; row-gap:var(--awiw-v3-field-gap); }
            .awiw-multiline-v3-editor__meta { flex:1 1 100%; }
            .awiw-multiline-v3-editor__actions {
                flex:1 1 100%;
                justify-content:flex-end;
            }
        }
        @container (max-width:300px) {
            .awiw-multiline-v3-editor__actions { flex-wrap:wrap; row-gap:4px; }
            .awiw-multiline-v3-editor__action-group { flex:1 1 100%; }
            .awiw-multiline-v3-editor__action-group--editor { justify-content:flex-end; }
        }
    `);
}


async function copyText(value) {
    const clipboard = globalThis.navigator?.clipboard;
    if (typeof clipboard?.writeText !== "function") return false;
    try {
        await clipboard.writeText(textValue(value));
        return true;
    } catch {
        return false;
    }
}


async function pasteText() {
    const clipboard = globalThis.navigator?.clipboard;
    if (typeof clipboard?.readText !== "function") return null;
    try { return textValue(await clipboard.readText()); } catch { return null; }
}


function replaceTextareaValueWithUndo(textarea, value) {
    const text = textValue(value);
    const previous = textValue(textarea?.value);
    textarea?.focus?.();
    if (typeof textarea?.setSelectionRange === "function") {
        textarea.setSelectionRange(0, previous.length, "none");
    } else {
        textarea?.select?.();
    }
    let inserted = false;
    try {
        inserted = typeof globalThis.document?.execCommand === "function"
            && globalThis.document.execCommand("insertText", false, text) === true;
    } catch {
        inserted = false;
    }
    if (!inserted || textValue(textarea?.value) !== text) {
        textarea.value = text;
        return false;
    }
    return true;
}


function createEditor(node, state) {
    const root = element("section", "awiw-multiline-v3-editor");
    const textarea = element("textarea");
    textarea.placeholder = "Write or paste reusable text here…";
    textarea.spellcheck = false;
    textarea.setAttribute?.("aria-label", "Reusable text");
    const footer = element("div", "awiw-multiline-v3-editor__footer");
    const meta = element("div", "awiw-multiline-v3-editor__meta");
    const count = element("span", "awiw-multiline-v3-editor__count", "0 characters · 1 line");
    const source = element("span", "awiw-multiline-v3-editor__source", "Local editor");
    const actions = element("div", "awiw-multiline-v3-editor__actions");
    const editorActions = element(
        "div",
        "awiw-multiline-v3-editor__action-group awiw-multiline-v3-editor__action-group--editor",
    );
    editorActions.setAttribute?.("role", "group");
    editorActions.setAttribute?.("aria-label", "Editor actions");
    const paste = element("button", V3_PANEL_UTILITY_ACTION_CLASS, "PASTE");
    const copy = element("button", V3_PANEL_UTILITY_ACTION_CLASS, "COPY");
    const clear = element("button", V3_PANEL_UTILITY_ACTION_CLASS, "CLEAR");
    for (const button of [paste, copy, clear]) {
        button.type = "button";
        button.dataset.defaultLabel = button.textContent;
    }
    meta.append(count, source);
    editorActions.append(paste, copy, clear);
    actions.append(editorActions);
    footer.append(meta, actions);
    root.append(textarea, footer);

    textarea.addEventListener("input", () => {
        if (inputIsLinked(node)) return;
        if (state.panel?.writeWidget("text", textarea.value)) node.graph?.change?.();
    });
    copy.addEventListener("click", async () => {
        const effective = effectiveText(node, state);
        if (!effective.known) return;
        if (!await copyText(effective.text)) {
            textarea.focus?.();
            textarea.select?.();
        }
    });
    paste.addEventListener("click", async () => {
        if (inputIsLinked(node)) return;
        const value = await pasteText();
        if (value === null) {
            textarea.focus?.();
            return;
        }
        replaceTextareaValueWithUndo(textarea, value);
        if (textValue(state.panel?.readWidget("text")) !== value) {
            if (state.panel?.writeWidget("text", value)) node.graph?.change?.();
        }
    });
    clear.addEventListener("click", () => {
        if (!inputIsLinked(node) && state.panel?.writeWidget("text", "")) {
            node.graph?.change?.();
        }
    });
    for (const eventName of ["wheel", "pointerdown", "mousedown", "dblclick", "keydown"]) {
        textarea.addEventListener(eventName, (event) => event.stopPropagation());
    }
    return {
        root,
        textarea,
        footer,
        meta,
        actions,
        editorActions,
        paste,
        copy,
        clear,
        count,
        source,
    };
}


function syncEditor(node, state) {
    const ui = state.ui;
    if (!ui) return;
    const linked = inputIsLinked(node);
    const effective = effectiveText(node, state);
    if (globalThis.document?.activeElement !== ui.textarea || linked) {
        ui.textarea.value = effective.known ? effective.text : "";
    }
    ui.textarea.readOnly = linked;
    ui.textarea.dataset.external = String(linked);
    ui.textarea.placeholder = linked && !effective.known
        ? "Connected input · text appears after the next run"
        : "Write or paste reusable text here…";
    ui.paste.disabled = linked;
    ui.clear.disabled = linked;
    ui.copy.disabled = !effective.known;
    const text = effective.known ? effective.text : "";
    const characters = Array.from(text).length;
    const lines = text === "" ? 1 : text.split(/\r\n|\r|\n/u).length;
    ui.count.textContent = `${characters.toLocaleString()} characters · ${lines.toLocaleString()} ${lines === 1 ? "line" : "lines"}`;
    ui.source.textContent = effective.known ? effective.source : `${effective.source} · waiting for run`;
}


function exposeMultilineController(node, state, panel) {
    node._multilineTextController = {
        effectiveText: () => effectiveText(node, state),
        panel,
    };
    return node._multilineTextController;
}


function installHooks(node, state) {
    if (!state.executionInstalled) {
        const previous = node.onExecuted;
        state.executionWrapper = function (output, ...args) {
            const result = previous?.call(this, output, ...args);
            const execution = parseExecution(output ?? {}, connectionSignature(node));
            if (execution) state.lastExecution = storeExecutionSnapshot(node, execution);
            state.panel?.sync();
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
            clearExecutionSnapshot(node);
            state.panel?.sync();
            return result;
        };
        node.onConnectionsChange = state.connectionWrapper;
        state.connectionInstalled = true;
    }
}


function installPreviewPanel(node) {
    if (!isCanonicalNode(node)) return null;
    if (typeof globalThis.document?.createElement !== "function") return null;
    if (typeof node.addDOMWidget !== "function") return null;
    installStyles();
    const state = stateFor(node);
    installHooks(node, state);
    if (state.panel && !state.panel.disposed) {
        ACTIVE_NODES.add(node);
        exposeMultilineController(node, state, state.panel);
        return refreshV3PanelLifecycle(state.panel);
    }
    const editor = createEditor(node, state);
    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "Multiline Text",
        subtitle: "A clean place for reusable text.",
        status: () => {
            const effective = effectiveText(node, state);
            if (inputIsLinked(node)) return effective.known ? "LINKED" : "WAITING";
            return effective.text ? "READY" : "EMPTY";
        },
        identity: "multiline",
        compactBlocks: [{ root: editor.root, flex: true, sync: () => syncEditor(node, state) }],
        footer: "Anythingwhatiwant",
    });
    if (!panel) return null;
    ACTIVE_NODES.add(node);
    state.panel = panel;
    state.ui = editor;
    exposeMultilineController(node, state, panel);
    panel.details.hidden = true;
    panel.addSyncHook(() => syncEditor(node, state));
    panel.addDisposeHook(() => {
        if (node._multilineTextController?.panel === panel) {
            delete node._multilineTextController;
        }
        if (state.panel === panel) state.panel = null;
        ACTIVE_NODES.delete(node);
    });
    panel.sync();
    panel.layout?.invalidate("hide-empty-configure");
    return panel;
}


function acceptApiExecution(event) {
    const node = uniquelyMatchedExecutionItem(event, ACTIVE_NODES, app);
    if (!node) return;
    const state = stateFor(node);
    const execution = parseExecution(
        event?.detail?.output ?? {},
        connectionSignature(node),
    );
    if (execution) state.lastExecution = storeExecutionSnapshot(node, execution);
    state.panel?.sync();
}


api.addEventListener?.("executed", acceptApiExecution);

const promptTransfer = createPromptTransfer({
    app,
    refresh(node, value) {
        const panel = installPreviewPanel(node);
        const state = NODE_STATES.get(node);
        // Explicit transfers also update an editor that retained focus.
        if (state?.ui) state.ui.textarea.value = value;
        panel?.sync();
    },
});
let promptBridge = null;
function ensurePromptTransferBridge() {
    const scope = globalThis.window;
    if (promptBridge?.scope === scope) return promptBridge;
    promptBridge?.dispose();
    promptBridge = installPromptHandoffBridge({ scope, discover: promptTransfer.discover, apply: promptTransfer.apply });
    return promptBridge;
}

app.registerExtension({
    name: EXTENSION_NAME,
    init() { ensurePromptTransferBridge(); },
    setup() { ensurePromptTransferBridge(); },
    beforeConfigureGraph() { promptTransfer.beforeConfigureGraph(); },
    afterConfigureGraph() { promptTransfer.afterConfigureGraph(); },
    nodeCreated(node) { installPreviewPanel(node); },
    loadedGraphNode(node) { installPreviewPanel(node); },
});


export {
    NODE_ID,
    LAST_EXECUTION_PROPERTY,
    effectiveText,
    getState as getMultilineTextV3State,
    installPreviewPanel,
    parseExecution,
    ensurePromptTransferBridge,
};


function getState(node) {
    return NODE_STATES.get(node) ?? null;
}

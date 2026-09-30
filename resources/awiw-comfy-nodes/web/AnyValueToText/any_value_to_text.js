import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { element, installStyleOnce } from "../_awiw_core/dom.js";
import {
    mountV3Panel,
    refreshV3PanelLifecycle,
    V3_PANEL_UTILITY_ACTION_CLASS,
} from "../_awiw_core/v3_panel.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";
import {
    firstExecutionValue,
    uniquelyMatchedExecutionItem,
} from "../_awiw_core/v3_execution.js";


const NODE_ID = "Anythingwhatiwant_AnyValueToText";
const EXTENSION_NAME = "Anythingwhatiwant.AnyValueToText";
const STYLE_ID = "anythingwhatiwant-any-value-to-text-style";
const MAX_STORED_CHARS = 262_144;
const META_PROPERTY = "awiw_any_value_to_text_meta";
const COPY_STATE_KEY = "awiw_any_value_to_text_state";
const SERIALIZE_WRAP_FLAG = "_awiwAnyValueToTextSerializeWrapped";
const CONFIGURE_WRAP_FLAG = "_awiwAnyValueToTextConfigureWrapped";
const ACTIVE_STATES = new Set();
const NODE_STATES = new WeakMap();


registerV3PanelThemeExtension(app);


installStyleOnce(STYLE_ID, `
    .awiw-any-value-to-text-panel > .awiw-v3-panel__content {
        gap:var(--awiw-v3-content-gap); padding:var(--awiw-v3-content-padding);
    }
    .awiw-any-value-to-text-viewer { display:flex; flex-direction:column; min-width:0; min-height:96px;
        padding:0; overflow:hidden; border:1px solid var(--awiw-v3-border-subtle); border-radius:9px;
        background:var(--awiw-v3-surface-recessed); }
    .awiw-any-value-to-text-viewer textarea { display:block; flex:1 1 auto; width:100%; min-height:66px;
        box-sizing:border-box; margin:0; padding:8px 9px; resize:none; overflow:auto; overscroll-behavior:contain;
        border:0; border-radius:0; outline:none; color:var(--awiw-v3-text); background:var(--awiw-v3-surface);
        font-family:ui-monospace,SFMono-Regular,Consolas,monospace;
        font-size:var(--awiw-v3-font-control); line-height:1.45; user-select:text;
        white-space:pre-wrap; overflow-wrap:anywhere; scrollbar-color:color-mix(in srgb,var(--awiw-v3-accent) 44%,transparent) transparent;
        scrollbar-width:thin; }
    .awiw-any-value-to-text-viewer textarea:focus { box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--awiw-v3-accent) 48%,transparent); }
    .awiw-any-value-to-text-footer { display:flex; flex:0 0 auto;
        min-height:calc(var(--awiw-v3-control-height-utility) + 4px); align-items:center;
        justify-content:space-between; min-width:0; padding:0 5px 0 8px; gap:8px;
        border-top:1px solid var(--awiw-v3-border-subtle); }
    .awiw-any-value-to-text-meta { flex:1 1 auto; min-width:0; overflow:hidden; color:var(--awiw-v3-muted);
        font-size:var(--awiw-v3-font-meta); text-overflow:ellipsis; white-space:nowrap; }
    .awiw-any-value-to-text-copy { color:var(--awiw-v3-accent); }
    .awiw-any-value-to-text-copy:disabled { cursor:default; opacity:.45; }
    .awiw-any-value-to-text-copy[data-state="done"] { border-color:var(--awiw-v3-accent); }
`);


function isCanonicalNode(node) {
    return String(node?.comfyClass ?? node?.type ?? "") === NODE_ID;
}


function textValue(value) {
    return String(value ?? "");
}


function boundedText(value) {
    const text = textValue(value);
    const characters = Array.from(text);
    if (characters.length <= MAX_STORED_CHARS) return text;
    const marker = `\n\n… [truncated ${(characters.length - MAX_STORED_CHARS).toLocaleString()} characters]`;
    const markerLength = Array.from(marker).length;
    return characters.slice(0, Math.max(0, MAX_STORED_CHARS - markerLength)).join("") + marker;
}


function payload(output) {
    return output?.ui && typeof output.ui === "object" ? output.ui : (output ?? {});
}


function parseExecution(output) {
    const source = payload(output);
    if (!Object.prototype.hasOwnProperty.call(source, "any_value_to_text_text")) return null;
    return {
        text: boundedText(firstExecutionValue(source, "any_value_to_text_text", "")),
        type: textValue(firstExecutionValue(source, "any_value_to_text_type", "value")) || "value",
        truncated: Boolean(firstExecutionValue(source, "any_value_to_text_truncated", false)),
    };
}


function widgetValue(node, name) {
    return (node?.widgets ?? []).find((widget) => widget?.name === name)?.value;
}


function sourceLinked(node) {
    const input = (node?.inputs ?? []).find((candidate) => candidate?.name === "source");
    return input?.link !== null && input?.link !== undefined;
}


function restoredMeta(node) {
    const value = node?.properties?.[META_PROPERTY];
    if (!value || typeof value !== "object") return null;
    return {
        hasValue: value.hasValue === true,
        type: textValue(value.type || "saved value"),
        truncated: Boolean(value.truncated),
    };
}


function stateFor(node) {
    let state = NODE_STATES.get(node);
    if (state) return state;
    const text = boundedText(widgetValue(node, "last_value"));
    const meta = restoredMeta(node);
    state = {
        executionInstalled: false,
        hasValue: text !== "" || meta?.hasValue === true,
        node,
        panel: null,
        panelDisposeOwner: null,
        sourceHookInstalled: false,
        storedType: meta?.type ?? "saved value",
        storedTruncated: meta?.truncated ?? false,
        ui: null,
    };
    NODE_STATES.set(node, state);
    return state;
}


function installStateHooks(nodeType, nodeData) {
    if (nodeData?.name !== NODE_ID || !nodeType?.prototype) return;
    const prototype = nodeType.prototype;
    if (!prototype[SERIALIZE_WRAP_FLAG]) {
        const previous = prototype.onSerialize;
        prototype.onSerialize = function (serializedNode, ...args) {
            const result = previous?.call(this, serializedNode, ...args);
            if (serializedNode && typeof serializedNode === "object") {
                const liveState = NODE_STATES.get(this);
                const text = boundedText(widgetValue(this, "last_value"));
                serializedNode[COPY_STATE_KEY] = {
                    version: 1,
                    values: { last_value: text },
                    has_value: liveState?.hasValue === true || text !== "",
                    value_type: liveState?.storedType ?? restoredMeta(this)?.type ?? "saved value",
                    truncated: liveState?.storedTruncated === true || restoredMeta(this)?.truncated === true,
                };
            }
            return result;
        };
        prototype[SERIALIZE_WRAP_FLAG] = true;
    }
    if (!prototype[CONFIGURE_WRAP_FLAG]) {
        const previous = prototype.onConfigure;
        prototype.onConfigure = function (serializedNode, ...args) {
            const result = previous?.call(this, serializedNode, ...args);
            const saved = serializedNode?.[COPY_STATE_KEY];
            if (saved?.version === 1) {
                const textWidget = (this.widgets ?? [])
                    .find((widget) => widget?.name === "last_value");
                if (textWidget && saved.values && Object.hasOwn(saved.values, "last_value")) {
                    textWidget.value = boundedText(saved.values.last_value);
                }
                this.properties ??= {};
                const restoredText = boundedText(textWidget?.value ?? "");
                const restoredHasValue = saved.has_value === true || restoredText !== "";
                this.properties[META_PROPERTY] = {
                    hasValue: restoredHasValue,
                    type: textValue(saved.value_type || "saved value"),
                    truncated: saved.truncated === true,
                };
                const liveState = NODE_STATES.get(this);
                if (liveState) {
                    liveState.hasValue = restoredHasValue;
                    liveState.storedType = textValue(saved.value_type || "saved value");
                    liveState.storedTruncated = saved.truncated === true;
                    liveState.panel?.sync();
                }
            }
            return result;
        };
        prototype[CONFIGURE_WRAP_FLAG] = true;
    }
}


function currentText(state) {
    return boundedText(widgetValue(state.node, "last_value"));
}


function saveMeta(state) {
    state.node.properties ??= {};
    state.node.properties[META_PROPERTY] = {
        hasValue: state.hasValue === true,
        type: state.storedType,
        truncated: state.storedTruncated,
    };
}


function acceptExecution(state, output) {
    if (!state.panel || state.panel.disposed) return false;
    const execution = parseExecution(output);
    if (!execution) return false;
    state.hasValue = true;
    state.storedType = execution.type;
    state.storedTruncated = execution.truncated;
    saveMeta(state);
    if (currentText(state) !== execution.text) {
        state.panel?.writeWidget("last_value", execution.text);
    }
    state.node.graph?.change?.();
    state.panel?.sync();
    return true;
}


function installNodeHooks(state) {
    if (!state.executionInstalled) {
        const previous = state.node.onExecuted;
        state.node.onExecuted = function (output, ...args) {
            const result = previous?.call(this, output, ...args);
            acceptExecution(state, output);
            return result;
        };
        state.executionInstalled = true;
    }
    if (!state.sourceHookInstalled) {
        const previous = state.node.onConnectionsChange;
        state.node.onConnectionsChange = function (...args) {
            const result = previous?.apply(this, args);
            state.panel?.sync();
            return result;
        };
        state.sourceHookInstalled = true;
    }
}


function createViewer(state) {
    const root = element("section", "awiw-any-value-to-text-viewer");
    const viewer = element("textarea");
    viewer.readOnly = true;
    viewer.placeholder = "The next executed value will appear here.";
    viewer.setAttribute("aria-label", "Last executed plain text value");
    const footer = element("div", "awiw-any-value-to-text-footer");
    const meta = element("span", "awiw-any-value-to-text-meta", "No saved value");
    const copy = element(
        "button",
        `awiw-any-value-to-text-copy ${V3_PANEL_UTILITY_ACTION_CLASS}`,
        "COPY",
    );
    copy.type = "button";
    copy.title = "Copy the complete saved text";
    footer.append(meta, copy);
    root.append(viewer, footer);

    // Text selection, keyboard copying, context menus, and wheel scrolling all
    // belong to the viewer.  Stop propagation without preventing the browser's
    // native textarea behavior so the canvas never steals those interactions.
    for (const eventName of [
        "pointerdown", "mousedown", "mouseup", "dblclick", "wheel", "keydown", "contextmenu",
    ]) {
        viewer.addEventListener(eventName, (event) => event.stopPropagation?.());
    }

    copy.addEventListener("click", async () => {
        const text = currentText(state);
        try {
            const clipboard = globalThis.navigator?.clipboard;
            if (typeof clipboard?.writeText !== "function") throw new Error("clipboard unavailable");
            await clipboard.writeText(text);
            copy.textContent = "COPIED";
        } catch {
            viewer.focus?.();
            viewer.select?.();
            copy.textContent = "SELECTED";
        }
        copy.dataset.state = "done";
        globalThis.setTimeout?.(() => {
            copy.textContent = "COPY";
            delete copy.dataset.state;
        }, 900);
    });

    return {
        root,
        flex: { grow: 1 },
        viewer,
        meta,
        copy,
        sync() {
            const text = currentText(state);
            const hasValue = state.hasValue || text !== "";
            const linked = sourceLinked(state.node);
            viewer.value = text;
            viewer.placeholder = linked
                ? "Run the connected source to inspect its value."
                : "Connect any output to inspect it as text.";
            root.dataset.state = hasValue ? "saved" : "waiting";
            copy.disabled = !hasValue;
            if (!hasValue) {
                meta.textContent = "No saved value";
                return;
            }
            const count = Array.from(text).length.toLocaleString();
            const suffix = state.storedTruncated ? " · LIMITED" : "";
            meta.textContent = `${state.storedType} · ${count} characters${suffix}`;
        },
    };
}


function installAnyValueToTextPanel(node) {
    if (!isCanonicalNode(node)) return null;
    if (typeof globalThis.document?.createElement !== "function") return null;
    if (typeof node.addDOMWidget !== "function") return null;
    const state = stateFor(node);
    installNodeHooks(state);
    if (state.panel && !state.panel.disposed) {
        return refreshV3PanelLifecycle(state.panel);
    }
    let viewer = state.ui?.viewer ?? null;
    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "Any Value to Text",
        subtitle: "Inspect now. Remember later.",
        identity: "value",
        compactBlocks: [{
            create() {
                viewer = createViewer(state);
                return viewer;
            },
        }],
        status: () => state.hasValue || currentText(state) ? "SAVED" : "WAITING",
        footer: "Anythingwhatiwant",
    });
    if (!panel) return null;
    panel.root.classList.add("awiw-any-value-to-text-panel");
    state.panel = panel;
    ACTIVE_STATES.add(state);
    if (state.ui?.panel !== panel) {
        state.ui = { panel, viewer };
        panel.details.hidden = true;
        panel.layout?.invalidate?.("viewer-only");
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
    beforeRegisterNodeDef(nodeType, nodeData) { installStateHooks(nodeType, nodeData); },
    nodeCreated(node) { installAnyValueToTextPanel(node); },
    loadedGraphNode(node) { installAnyValueToTextPanel(node); },
});


export {
    EXTENSION_NAME,
    COPY_STATE_KEY,
    MAX_STORED_CHARS,
    META_PROPERTY,
    NODE_ID,
    boundedText,
    installAnyValueToTextPanel,
    parseExecution,
    stateFor as getAnyValueToTextState,
};

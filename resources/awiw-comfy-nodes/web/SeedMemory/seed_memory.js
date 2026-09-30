import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { element, installStyleOnce } from "../_awiw_core/dom.js";
import {
    createV3PanelSection,
    mountV3Panel,
    refreshV3PanelLifecycle,
} from "../_awiw_core/v3_panel.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";
import {
    firstExecutionValue,
    uniquelyMatchedExecutionItem,
} from "../_awiw_core/v3_execution.js";
import {
    clearV3LastSeed,
    notifyV3SeedSourceChange,
    readV3LastSeed,
    storeV3LastSeed,
} from "../_awiw_core/v3_seed.js";
import { exposeSubgraphControl } from "../_awiw_core/subgraph_controls.js";


const NODE_ID = "Anythingwhatiwant_SeedMemory";
const EXTENSION_NAME = "Anythingwhatiwant.SeedMemory";
const MODE_FIXED = "FIXED";
const MODE_RANDOM = "RANDOM EACH RUN";
const MAX_SEED = 1_125_899_906_842_624;
const HISTORY_LIMIT = 5;
const HISTORY_PROPERTY = "awiw_seed_memory_v3_history";
const BACKEND_STATE_KEY = "awiw_seed_memory_state";
const SERIALIZE_WRAP_FLAG = "_awiwSeedMemoryV3SerializeWrapped";
const CONFIGURE_WRAP_FLAG = "_awiwSeedMemoryV3ConfigureWrapped";
const STYLE_ID = "anythingwhatiwant-seed-memory-style";
const SUBGRAPH_CONTROL_NAMES = ["mode", "seed"];
const ACTIVE_STATES = new Set();
const NODE_STATES = new WeakMap();


registerV3PanelThemeExtension(app);


installStyleOnce(STYLE_ID, `
    .awiw-seed-v3-controls { display:grid; min-width:0; gap:6px; }
    .awiw-seed-v3-row { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:7px; }
    .awiw-seed-v3-field { display:grid; min-width:0; gap:4px; }
    .awiw-seed-v3-field > span,
    .awiw-seed-v3-history-title { color:var(--awiw-v3-muted); font-size:7px; font-weight:760;
        letter-spacing:.06em; text-transform:uppercase; }
    .awiw-seed-v3-row button { min-width:78px; padding:0 10px; color:var(--awiw-v3-accent);
        font-size:8px; font-weight:780; letter-spacing:.035em; cursor:pointer; }
    .awiw-seed-v3-row input[readonly] { color:var(--awiw-v3-muted); }
    .awiw-seed-v3-history { display:grid; min-width:0; gap:6px; }
    .awiw-seed-v3-history-list { display:grid; grid-template-columns:minmax(0,1fr); gap:5px; }
    .awiw-seed-v3-history-list button { display:grid; grid-template-columns:20px minmax(0,1fr) auto;
        min-width:0; min-height:30px; padding:0 9px; align-items:center; gap:8px; overflow:hidden;
        color:var(--awiw-v3-text); cursor:pointer; text-align:left; }
    .awiw-seed-v3-history-list button:disabled { color:var(--awiw-v3-disabled-text); cursor:default; }
    .awiw-seed-v3-history-rank { color:var(--awiw-v3-muted); font-size:7px; font-weight:780;
        font-variant-numeric:tabular-nums; text-align:center; }
    .awiw-seed-v3-history-value { min-width:0; overflow:hidden; font-family:"SFMono-Regular",Consolas,
        "Liberation Mono",monospace; font-size:10px; font-variant-numeric:tabular-nums;
        letter-spacing:-.02em; text-overflow:ellipsis; white-space:nowrap; }
    .awiw-seed-v3-history-use { color:var(--awiw-v3-muted); font-size:7px; font-weight:760;
        letter-spacing:.055em; text-transform:uppercase; }
`);


function isCanonicalNode(node) {
    return String(node?.comfyClass ?? node?.type ?? "") === NODE_ID;
}


function normalizedSeed(value, fallback = 0) {
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number < 0 || number > MAX_SEED) return fallback;
    return number;
}


function widgetByName(node, name) {
    return (node?.widgets ?? []).find((widget) => widget?.name === name) ?? null;
}


function normalizedHistory(value) {
    if (!Array.isArray(value)) return [];
    return value
        .map((item) => normalizedSeed(item, -1))
        .filter((item) => item >= 0)
        .slice(0, HISTORY_LIMIT);
}


function appendHistory(history, seed) {
    const value = normalizedSeed(seed, -1);
    const current = normalizedHistory(history);
    if (value < 0 || current[0] === value) return current;
    return [value, ...current].slice(0, HISTORY_LIMIT);
}


function randomSeed(cryptoProvider = globalThis.crypto) {
    if (typeof cryptoProvider?.getRandomValues !== "function") {
        throw new Error("Seed Memory requires Web Crypto random values.");
    }
    const sampleSpace = 2 ** 53;
    const range = MAX_SEED + 1;
    const acceptedLimit = Math.floor(sampleSpace / range) * range;
    const words = new Uint32Array(2);
    while (true) {
        cryptoProvider.getRandomValues(words);
        const sample = (words[0] & 0x1fffff) * (2 ** 32) + words[1];
        if (sample < acceptedLimit) return sample % range;
    }
}


function settingsSignature(values) {
    return `${String(values.mode ?? MODE_FIXED)}\u0000${String(values.seed ?? 0)}`;
}


function payload(output) {
    return output?.ui && typeof output.ui === "object" ? output.ui : (output ?? {});
}


function parseExecution(output, signature) {
    const seed = Number(firstExecutionValue(payload(output), "seed_memory_value"));
    if (!Number.isSafeInteger(seed) || seed < 0 || seed > MAX_SEED) return null;
    return { seed, signature };
}


function stateFor(node) {
    let state = NODE_STATES.get(node);
    if (state) return state;
    state = {
        executionInstalled: false,
        history: normalizedHistory(node?.properties?.[HISTORY_PROPERTY]),
        lastExecution: null,
        node,
        panel: null,
        panelDisposeOwner: null,
        seedSourceBatchChanged: false,
        seedSourceBatching: false,
        ui: null,
        widgetInstalled: false,
    };
    NODE_STATES.set(node, state);
    return state;
}


function invalidateSeedSourceState(state) {
    state.lastExecution = null;
    clearV3LastSeed(state.node);
    notifyV3SeedSourceChange(state.node);
    state.panel?.sync();
}


function installSeedSourceHook(state) {
    if (state.widgetInstalled) return;
    const previous = state.node.onWidgetChanged;
    state.node.onWidgetChanged = function (name, value, prior, ...args) {
        const result = previous?.call(this, name, value, prior, ...args);
        if (["mode", "seed"].includes(String(name)) && !Object.is(value, prior)) {
            if (state.seedSourceBatching) state.seedSourceBatchChanged = true;
            else invalidateSeedSourceState(state);
        }
        return result;
    };
    state.widgetInstalled = true;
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
                const mode = String(widgetByName(this, "mode")?.value) === MODE_RANDOM
                    ? MODE_RANDOM
                    : MODE_FIXED;
                const rawSeed = Number(widgetByName(this, "seed")?.value);
                const seed = Number.isSafeInteger(rawSeed) && rawSeed >= -1 && rawSeed <= MAX_SEED
                    ? rawSeed
                    : 0;
                serializedNode[BACKEND_STATE_KEY] = {
                    version: 1,
                    mode,
                    seed,
                    history: normalizedHistory(
                        liveState?.history ?? this.properties?.[HISTORY_PROPERTY],
                    ),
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
            const saved = serializedNode?.[BACKEND_STATE_KEY];
            if (saved?.version === 1) {
                const history = normalizedHistory(saved.history);
                this.properties ??= {};
                this.properties[HISTORY_PROPERTY] = [...history];
                const liveState = NODE_STATES.get(this);
                if (liveState) {
                    liveState.history = history;
                    liveState.lastExecution = null;
                    liveState.panel?.sync();
                }
            }
            return result;
        };
        prototype[CONFIGURE_WRAP_FLAG] = true;
    }
}


function valuesFor(state) {
    return state.panel?.values?.() ?? Object.fromEntries(
        (state.node?.widgets ?? [])
            .filter((widget) => widget?.name === "mode" || widget?.name === "seed")
            .map((widget) => [widget.name, widget.value]),
    );
}


function executionFor(state, values = valuesFor(state)) {
    const signature = settingsSignature(values);
    if (state.lastExecution?.signature === signature) return state.lastExecution;
    const stored = readV3LastSeed(state.node, signature);
    return stored ? { seed: stored.value, signature } : null;
}


function saveHistory(state, history) {
    const next = normalizedHistory(history);
    const changed = next.length !== state.history.length
        || next.some((value, index) => value !== state.history[index]);
    state.history = next;
    state.node.properties ??= {};
    state.node.properties[HISTORY_PROPERTY] = [...next];
    if (changed) state.node.graph?.change?.();
}


function acceptExecution(state, output) {
    if (!state?.panel || state.panel.disposed || !ACTIVE_STATES.has(state)) return false;
    const execution = parseExecution(output, settingsSignature(valuesFor(state)));
    if (!execution) return false;
    state.lastExecution = execution;
    storeV3LastSeed(state.node, execution.seed, {
        signature: execution.signature,
        source: "local",
    });
    saveHistory(state, appendHistory(state.history, execution.seed));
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


function exposePreviewSubgraphControls(state) {
    for (const name of SUBGRAPH_CONTROL_NAMES) {
        const widget = widgetByName(state.node, name);
        exposeSubgraphControl(widget, {
            name,
            controller: state,
            notify(value, active) {
                if (!active?.panel || active.panel.disposed) return;
                const nextMode = name === "mode"
                    ? (String(value) === MODE_RANDOM ? MODE_RANDOM : MODE_FIXED)
                    : MODE_FIXED;
                const nextSeed = name === "seed" ? normalizedSeed(value, -1) : null;
                if (name === "seed" && nextSeed < 0) return active.panel.sync();
                const values = valuesFor(active);
                const currentMode = String(values.mode) === MODE_RANDOM ? MODE_RANDOM : MODE_FIXED;
                const currentSeed = normalizedSeed(values.seed, -1);
                const needsSeedRepair = name === "mode" && nextMode === MODE_FIXED && currentSeed < 0;
                const unchanged = name === "mode"
                    ? currentMode === nextMode && !needsSeedRepair
                    : currentMode === MODE_FIXED && currentSeed === nextSeed;
                if (unchanged) return active.panel.sync();

                active.seedSourceBatchChanged = false;
                active.seedSourceBatching = true;
                try {
                    if (name === "mode") {
                        active.panel.writeWidget("mode", nextMode);
                        if (needsSeedRepair) {
                            active.panel.writeWidget("seed", active.history[0] ?? 0);
                        }
                    } else {
                        active.panel.writeWidget("mode", MODE_FIXED);
                        active.panel.writeWidget("seed", nextSeed);
                    }
                } finally {
                    active.seedSourceBatching = false;
                }
                if (active.seedSourceBatchChanged) invalidateSeedSourceState(active);
                else active.panel.sync();
                active.panel?.layout?.invalidate?.("subgraph-control");
            },
        });
    }
}


function createSeedControls(state) {
    const root = element("section", "awiw-seed-v3-controls");
    const row = element("div", "awiw-seed-v3-row");
    const field = element("label", "awiw-seed-v3-field");
    const label = element("span", "", "Fixed seed");
    const input = element("input");
    input.type = "text";
    input.inputMode = "numeric";
    input.setAttribute("aria-label", "Fixed seed");
    const fresh = element("button", "", "NEW FIXED");
    fresh.type = "button";
    fresh.title = "Create a new fixed seed";
    field.append(label, input);
    row.append(field, fresh);
    root.append(row);

    const commit = () => {
        if (String(valuesFor(state).mode) === MODE_RANDOM) return state.panel?.sync();
        const seed = normalizedSeed(input.value.trim(), -1);
        if (seed < 0) return state.panel?.sync();
        state.lastExecution = null;
        clearV3LastSeed(state.node);
        state.panel?.writeWidget("seed", seed);
    };
    input.addEventListener("change", commit);
    input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            event.preventDefault();
            commit();
            input.blur?.();
        } else if (event.key === "Escape") {
            event.preventDefault();
            state.panel?.sync();
            input.blur?.();
        }
    });
    input.addEventListener("wheel", (event) => event.stopPropagation());
    fresh.addEventListener("click", () => {
        state.lastExecution = null;
        clearV3LastSeed(state.node);
        state.panel?.writeWidget("mode", MODE_FIXED);
        state.panel?.writeWidget("seed", randomSeed());
    });

    return {
        root,
        sync(values) {
            const random = String(values.mode) === MODE_RANDOM;
            label.textContent = random ? "Drawn by backend at execution" : "Fixed seed";
            input.readOnly = random;
            input.value = random ? "—" : String(normalizedSeed(values.seed, 0));
        },
        input,
        fresh,
    };
}


function installHistoryUI(state, panel) {
    const section = createV3PanelSection({
        title: "Recent seeds",
        note: "Latest effective execution values · click to reuse",
        columns: 1,
        noteLayout: "stacked",
    });
    const list = element("div", "awiw-seed-v3-history-list awiw-v3-panel__field--wide");
    const buttons = Array.from({ length: HISTORY_LIMIT }, (_, index) => {
        const button = element("button");
        button.type = "button";
        const rank = element("span", "awiw-seed-v3-history-rank", String(index + 1));
        const value = element("span", "awiw-seed-v3-history-value", "—");
        const use = element("span", "awiw-seed-v3-history-use", "EMPTY");
        button.append(rank, value, use);
        button._seedValueElement = value;
        button._seedUseElement = use;
        button.addEventListener("click", () => {
            const seed = state.history[index];
            if (seed === undefined) return;
            state.lastExecution = null;
            clearV3LastSeed(state.node);
            panel.writeWidget("mode", MODE_FIXED);
            panel.writeWidget("seed", seed);
        });
        list.append(button);
        return button;
    });
    section.body.append(list);
    panel.appendConfigure(section.root);
    const sync = () => {
        buttons.forEach((button, index) => {
            const seed = state.history[index];
            button.disabled = seed === undefined;
            button._seedValueElement.textContent = seed === undefined ? "—" : String(seed);
            button._seedUseElement.textContent = seed === undefined ? "EMPTY" : "USE";
            button.title = seed === undefined ? "No execution seed yet" : `Use fixed seed ${seed}`;
        });
    };
    panel.addSyncHook(sync);
    return { buttons, list, section, sync };
}


function installPreviewPanel(node) {
    if (!isCanonicalNode(node)) return null;
    if (typeof globalThis.document?.createElement !== "function") return null;
    if (typeof node.addDOMWidget !== "function") return null;
    const state = stateFor(node);
    installSeedSourceHook(state);
    installExecutionHook(state);
    exposePreviewSubgraphControls(state);
    if (state.panel && !state.panel.disposed) {
        return refreshV3PanelLifecycle(state.panel);
    }
    let controls = state.ui?.controls ?? null;
    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "Seed Memory",
        subtitle: "One effective seed shared by every consumer.",
        identity: "seed",
        primaryFields: [{
            name: "mode",
            label: "Mode",
            hideLabel: true,
            kind: "segmented",
            optionLabel: {
                [MODE_FIXED]: "FIXED",
                [MODE_RANDOM]: "RANDOM EACH RUN",
            },
            writeValue(value, values, controller) {
                const mode = String(value) === MODE_RANDOM ? MODE_RANDOM : MODE_FIXED;
                controller.writeWidget("mode", mode);
                if (mode === MODE_FIXED && normalizedSeed(values.seed, -1) < 0) {
                    controller.writeWidget("seed", state.history[0] ?? 0);
                }
                return true;
            },
        }],
        compactBlocks: [{
            create() {
                controls = createSeedControls(state);
                return controls;
            },
        }],
        configurePresentation: "integrated",
        status: (values) => executionFor(state, values)
            ? "EXECUTED"
            : (String(values.mode) === MODE_RANDOM ? "RANDOM" : "FIXED"),
        overview: (values) => {
            const random = String(values.mode) === MODE_RANDOM;
            const execution = executionFor(state, values);
            return {
                eyebrow: "EFFECTIVE SHARED SEED",
                badge: execution ? "LAST RUN" : "NO RUN YET",
                title: execution ? String(execution.seed) : "—",
                meta: [
                    random ? "RANDOM EACH RUN" : "FIXED",
                    execution ? "Shared execution value confirmed" : "Run once to confirm the effective seed",
                ],
            };
        },
        configureLabel: () => `Configure · recent ${state.history.length}`,
        footer: "Anythingwhatiwant",
    });
    if (!panel) return null;
    state.panel = panel;
    ACTIVE_STATES.add(state);
    if (state.ui?.panel !== panel) {
        const history = installHistoryUI(state, panel);
        state.ui = { controls, history, panel };
        panel.addSyncHook((values) => {
            const execution = executionFor(state, values);
            if (!execution && state.lastExecution) panel.root.dataset.awiwSeedExecutionStale = "true";
            else delete panel.root.dataset.awiwSeedExecutionStale;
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
    beforeRegisterNodeDef(nodeType, nodeData) { installStateHooks(nodeType, nodeData); },
    nodeCreated(node) { installPreviewPanel(node); },
    loadedGraphNode(node) { installPreviewPanel(node); },
});


export {
    EXTENSION_NAME,
    HISTORY_LIMIT,
    HISTORY_PROPERTY,
    BACKEND_STATE_KEY,
    MAX_SEED,
    MODE_FIXED,
    MODE_RANDOM,
    NODE_ID,
    appendHistory,
    installPreviewPanel,
    parseExecution,
    randomSeed,
    stateFor as getSeedMemoryV3State,
};

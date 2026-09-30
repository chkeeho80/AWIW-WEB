import { app } from "/scripts/app.js";
import { element } from "../_awiw_core/dom.js";
import {
    createV3PanelNotice,
    createV3PanelSection,
    mountV3Panel,
    V3_PANEL_CONFIGURE_PRESENTATIONS,
    V3_PANEL_CONFIGURE_OPEN_PROPERTY,
} from "../_awiw_core/v3_panel.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";
import {
    AWIW_WIRELESS_RULES,
    resolveGraphInputOrigin,
} from "../_awiw_core/wireless_autolink.js";
import {
    currentWirelessSelections,
    setWirelessSelections,
    WIRELESS_SELECTION_CHANGE_EVENT,
    wirelessProviderChoices,
} from "../_awiw_core/wireless_selection.js";


const NODE_ID = "Anythingwhatiwant_VAEDecodeStudio";
const EXTENSION_NAME = "Anythingwhatiwant.VAEDecodeStudio";
const MODE_AUTO = "auto";
const MODE_TILED = "tiled";
const NODE_STATES = new WeakMap();
const ACTIVE_STATES = new Set();
const SETTING_NAMES = new Set([
    "decode_mode",
    "tile_size",
    "overlap",
    "temporal_size",
    "temporal_overlap",
]);
const LIMITS = Object.freeze({
    tile_size: Object.freeze({ minimum: 64, maximum: 4096, fallback: 512 }),
    overlap: Object.freeze({ minimum: 0, maximum: 4096, fallback: 64 }),
    temporal_size: Object.freeze({ minimum: 8, maximum: 4096, fallback: 64 }),
    temporal_overlap: Object.freeze({ minimum: 4, maximum: 4096, fallback: 8 }),
});
const MODE_LABELS = Object.freeze({
    [MODE_AUTO]: "AUTO",
    [MODE_TILED]: "TILED",
});
const SOURCE_METADATA = Object.freeze({
    samples: Object.freeze({
        name: "LATENT",
        sectionLabel: "Latent source",
        provider: "Sampler Studio",
    }),
    vae: Object.freeze({
        name: "VAE",
        sectionLabel: "VAE source",
        provider: "Model Studio",
    }),
});
const SOURCE_PROVIDER_TYPES = new Set(
    Object.values(AWIW_WIRELESS_RULES[NODE_ID] ?? {})
        .flatMap((rules) => Array.isArray(rules) ? rules : [])
        .map((rule) => String(rule?.classType ?? ""))
        .filter(Boolean),
);
const PROVIDER_REFRESH_FLAG = "_awiwVAEDecodeV3SourceRefreshWrapped";


registerV3PanelThemeExtension(app);


function isCanonicalNode(node) {
    return String(node?.comfyClass ?? node?.type ?? "") === NODE_ID;
}


function nodeType(node) {
    return String(node?.comfyClass ?? node?.type ?? "").trim();
}


function decodeMode(value) {
    return String(value ?? "").trim().toLowerCase() === MODE_TILED
        ? MODE_TILED
        : MODE_AUTO;
}


function clampInteger(name, value) {
    const limits = LIMITS[name];
    const number = Math.round(Number(value));
    if (!limits || !Number.isFinite(number)) return limits?.fallback ?? 0;
    return Math.min(limits.maximum, Math.max(limits.minimum, number));
}


function firstOutputValue(output, name) {
    const source = output?.ui && typeof output.ui === "object" ? output.ui : output;
    const value = source?.[name];
    return Array.isArray(value) ? value[0] : value;
}


function widgetValue(node, name) {
    return (Array.isArray(node?.widgets) ? node.widgets : [])
        .find((widget) => widget?.name === name)?.value;
}


function inputHasLink(node, name) {
    const input = (Array.isArray(node?.inputs) ? node.inputs : [])
        .find((candidate) => candidate?.name === name);
    return input?.link !== null && input?.link !== undefined;
}


function sourceRecords(node, inputName) {
    const rules = AWIW_WIRELESS_RULES[NODE_ID]?.[inputName] ?? [];
    return wirelessProviderChoices(node, rules, app);
}


function sameSelection(selection, record) {
    if (!selection || !record?.node) return false;
    const locator = String(selection.source_locator ?? "");
    if (locator) {
        return locator === String(record.locator)
            && (!selection.source_type || String(selection.source_type) === nodeType(record.node));
    }
    return String(selection.source_id ?? "") === String(record.node.id)
        && (!selection.source_type || String(selection.source_type) === nodeType(record.node));
}


function selectedRecord(node, inputName, records) {
    const selection = currentWirelessSelections(node, app)?.[inputName];
    return records.find((record) => sameSelection(selection, record)) ?? null;
}


function automaticSource(records) {
    if (!records.length) return { kind: "missing", candidates: [], record: null };
    const nearestTier = Number(records[0]?.tier ?? 0);
    const candidates = records.filter(
        (record) => Number(record?.tier ?? 0) === nearestTier,
    );
    return candidates.length === 1
        ? { kind: "auto", candidates, record: candidates[0] }
        : { kind: "ambiguous", candidates, record: null };
}


function normalizedSourceTitle(node, fallback) {
    const title = String(node?.title ?? "").trim();
    return title || fallback;
}


function sourceRecordLabel(record, fallback) {
    if (!record?.node) return fallback;
    return `${normalizedSourceTitle(record.node, fallback)} · #${String(record.locator ?? record.node.id ?? "?")}`;
}


function linkedRecord(node, inputName) {
    const origin = resolveGraphInputOrigin(node, inputName);
    if (!origin?.node) return null;
    return {
        locator: String(origin.node.id ?? "?"),
        node: origin.node,
        output: origin.output,
        outputName: String(origin.outputSlot?.name ?? ""),
    };
}


function inputSourceState(node, inputName) {
    const metadata = SOURCE_METADATA[inputName];
    const records = sourceRecords(node, inputName);
    if (inputHasLink(node, inputName)) {
        const record = linkedRecord(node, inputName);
        return {
            kind: "linked",
            candidates: records,
            record,
            records,
            text: record
                ? `LINKED · ${sourceRecordLabel(record, metadata.provider)}`
                : "LINKED INPUT",
        };
    }
    const selected = selectedRecord(node, inputName, records);
    if (selected) {
        return {
            kind: "selected",
            candidates: [selected],
            record: selected,
            records,
            text: `WIRELESS SELECTED · ${sourceRecordLabel(selected, metadata.provider)}`,
        };
    }
    const automatic = automaticSource(records);
    if (automatic.kind === "auto") {
        return {
            ...automatic,
            records,
            text: `WIRELESS AUTO · ${sourceRecordLabel(automatic.record, metadata.provider)}`,
        };
    }
    if (automatic.kind === "ambiguous") {
        return {
            ...automatic,
            records,
            text: `${automatic.candidates.length} ${metadata.provider.toUpperCase()} SOURCES · CHOOSE`,
        };
    }
    return {
        ...automatic,
        records,
        text: `NO ${metadata.provider.toUpperCase()} SOURCE`,
    };
}


function sourceStates(node) {
    return {
        samples: inputSourceState(node, "samples"),
        vae: inputSourceState(node, "vae"),
    };
}


function sourceLine(name, source) {
    return `${SOURCE_METADATA[name].name} · ${source.text}`;
}


function sourcesBlocked(sources) {
    return [sources.samples, sources.vae].some(
        (source) => source.kind === "missing" || source.kind === "ambiguous",
    );
}


function settingsSignature(values) {
    return [
        decodeMode(values.decode_mode),
        clampInteger("tile_size", values.tile_size),
        clampInteger("overlap", values.overlap),
        clampInteger("temporal_size", values.temporal_size),
        clampInteger("temporal_overlap", values.temporal_overlap),
    ].join("\u0000");
}


function sourceStateSignature(source) {
    const recordLocator = String(source?.record?.locator ?? source?.record?.node?.id ?? "");
    const candidates = (Array.isArray(source?.candidates) ? source.candidates : [])
        .map((record) => String(record?.locator ?? record?.node?.id ?? ""))
        .sort()
        .join(",");
    return [String(source?.kind ?? "missing"), recordLocator, candidates].join(":");
}


function executionSignature(node, values) {
    const sources = sourceStates(node);
    return [
        settingsSignature(values),
        sourceStateSignature(sources.samples),
        sourceStateSignature(sources.vae),
    ].join("\u0001");
}


function parseExecution(output, signature = "") {
    const width = Number(firstOutputValue(output, "vae_decode_width"));
    const height = Number(firstOutputValue(output, "vae_decode_height"));
    if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
        return null;
    }
    const rawCount = Number(firstOutputValue(output, "vae_decode_count"));
    return {
        signature,
        mode: decodeMode(firstOutputValue(output, "vae_decode_mode")),
        width: Math.round(width),
        height: Math.round(height),
        count: Number.isFinite(rawCount) && rawCount > 0 ? Math.round(rawCount) : 1,
        tileSize: clampInteger(
            "tile_size",
            firstOutputValue(output, "vae_decode_tile_size"),
        ),
        overlap: clampInteger(
            "overlap",
            firstOutputValue(output, "vae_decode_overlap"),
        ),
        temporalSize: clampInteger(
            "temporal_size",
            firstOutputValue(output, "vae_decode_temporal_size"),
        ),
        temporalOverlap: clampInteger(
            "temporal_overlap",
            firstOutputValue(output, "vae_decode_temporal_overlap"),
        ),
    };
}


function stateFor(node) {
    let state = NODE_STATES.get(node);
    if (state) return state;
    state = {
        connectionInstalled: false,
        executionInstalled: false,
        lastExecution: null,
        panel: null,
        panelDisposeOwner: null,
        sourceUI: null,
        widgetInstalled: false,
    };
    NODE_STATES.set(node, state);
    return state;
}


function setConfigureOpen(node, state, open) {
    const panel = state.panel;
    if (!panel || panel.disposed || panel.details.open === Boolean(open)) return;
    panel.details.open = Boolean(open);
    node.properties ??= {};
    node.properties[V3_PANEL_CONFIGURE_OPEN_PROPERTY] = Boolean(open);
    panel.layout?.setView(Boolean(open) ? "configure" : "compact");
}


function installNodeHooks(node, state) {
    if (!state.executionInstalled) {
        const previous = node.onExecuted;
        state.executionWrapper = function (output, ...args) {
            const result = previous?.call(this, output, ...args);
            const values = state.panel?.values?.() ?? Object.fromEntries(
                [...SETTING_NAMES].map((name) => [name, widgetValue(node, name)]),
            );
            const execution = parseExecution(output ?? {}, executionSignature(node, values));
            if (execution) {
                state.lastExecution = execution;
                state.panel?.sync();
            }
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
            state.panel?.sync();
            return result;
        };
        node.onConnectionsChange = state.connectionWrapper;
        state.connectionInstalled = true;
    }
    if (!state.widgetInstalled) {
        const previous = node.onWidgetChanged;
        state.widgetWrapper = function (name, value, previousValue, ...args) {
            const result = previous?.call(this, name, value, previousValue, ...args);
            if (SETTING_NAMES.has(String(name)) && !Object.is(value, previousValue)) {
                state.lastExecution = null;
                if (String(name) === "decode_mode") {
                    setConfigureOpen(node, state, decodeMode(value) === MODE_TILED);
                }
            }
            return result;
        };
        node.onWidgetChanged = state.widgetWrapper;
        state.widgetInstalled = true;
    }
}


function executionFor(state, node, values) {
    return state.lastExecution?.signature === executionSignature(node, values)
        ? state.lastExecution
        : null;
}


function createSourceField(inputName) {
    const metadata = SOURCE_METADATA[inputName];
    const wrapper = element(
        "label",
        "awiw-v3-panel__field",
    );
    const labelRow = element("span", "awiw-v3-panel__label-row");
    labelRow.append(element("span", "awiw-v3-panel__label", metadata.sectionLabel));
    const select = element("select");
    select.setAttribute?.("aria-label", metadata.sectionLabel);
    wrapper.append(labelRow, select);
    return { inputName, metadata, select, wrapper };
}


function installSourceUI(node, panel, state) {
    if (state.sourceUI?.panel === panel) return state.sourceUI;
    const section = createV3PanelSection({
        title: "Wireless sources",
        note: "Explicit input wires always win",
        columns: 2,
        noteLayout: "stacked",
    });
    const fields = new Map([
        ["samples", createSourceField("samples")],
        ["vae", createSourceField("vae")],
    ]);
    const notice = createV3PanelNotice();
    notice.root.classList.add("awiw-v3-panel__field--wide");
    for (const field of fields.values()) section.body.append(field.wrapper);
    section.body.append(notice.root);
    panel.appendConfigure(section.root);

    const sync = () => {
        const sources = sourceStates(node);
        for (const [inputName, field] of fields) {
            const source = sources[inputName];
            const selected = selectedRecord(node, inputName, source.records);
            field.records = source.records;
            field.select.replaceChildren();
            const automatic = element(
                "option",
                "",
                `Auto · unique ${field.metadata.provider}`,
            );
            automatic.value = "";
            field.select.append(automatic);
            for (const record of source.records) {
                const option = element(
                    "option",
                    "",
                    sourceRecordLabel(record, field.metadata.provider),
                );
                option.value = String(record.locator);
                field.select.append(option);
            }
            field.select.value = selected ? String(selected.locator) : "";
            field.select.disabled = source.kind === "linked";
        }
        const blocking = sourcesBlocked(sources);
        notice.set(
            `${sourceLine("samples", sources.samples)} · ${sourceLine("vae", sources.vae)}`,
            blocking ? "warning" : "info",
        );
    };

    for (const [inputName, field] of fields) {
        field.select.addEventListener("change", () => {
            const record = field.records?.find(
                (candidate) => String(candidate.locator) === field.select.value,
            ) ?? null;
            setWirelessSelections(node, { [inputName]: record }, app);
            state.lastExecution = null;
            panel.sync();
        });
    }

    const removeSync = panel.addSyncHook(sync);
    const selectionHandler = (event) => {
        if (event?.detail?.node !== node) return;
        state.lastExecution = null;
        panel.sync();
    };
    globalThis.addEventListener?.(WIRELESS_SELECTION_CHANGE_EVENT, selectionHandler);
    panel.addDisposeHook(() => {
        removeSync();
        globalThis.removeEventListener?.(WIRELESS_SELECTION_CHANGE_EVENT, selectionHandler);
        if (state.sourceUI?.panel === panel) state.sourceUI = null;
    });
    state.sourceUI = { fields, notice, panel, section, sync };
    return state.sourceUI;
}


function installPreviewPanel(node) {
    if (!isCanonicalNode(node)) return null;
    if (typeof globalThis.document?.createElement !== "function") return null;
    if (typeof node.addDOMWidget !== "function") return null;
    const state = stateFor(node);
    installNodeHooks(node, state);
    const initialMode = decodeMode(widgetValue(node, "decode_mode"));
    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "VAE Decode Studio",
        subtitle: "Decode cleanly. Tile only when needed.",
        identity: "vae",
        configurePresentation: V3_PANEL_CONFIGURE_PRESENTATIONS.INTEGRATED,
        initialOpen: initialMode === MODE_TILED,
        primaryFields: [
            {
                name: "decode_mode",
                label: "Decode mode",
                hideLabel: true,
                kind: "segmented",
                optionLabel: MODE_LABELS,
            },
        ],
        status: (values) => {
            if (executionFor(state, node, values)) return "DECODED";
            if (sourcesBlocked(sourceStates(node))) return "PENDING";
            return decodeMode(values.decode_mode).toUpperCase();
        },
        overview: (values) => {
            const mode = decodeMode(values.decode_mode);
            const execution = executionFor(state, node, values);
            const sources = sourceStates(node);
            if (execution) {
                const imageLabel = `${execution.count} ${execution.count === 1 ? "IMAGE" : "IMAGES"}`;
                return {
                    eyebrow: `DECODED · ${execution.mode.toUpperCase()}`,
                    badge: imageLabel,
                    title: `${execution.width} × ${execution.height}`,
                    meta: [
                        execution.mode === MODE_TILED
                            ? `TILE ${execution.tileSize} · OVERLAP ${execution.overlap}`
                            : "NATIVE MEMORY-AWARE DECODE",
                        sourceLine("samples", sources.samples),
                        sourceLine("vae", sources.vae),
                    ],
                };
            }
            const blocked = sourcesBlocked(sources);
            return {
                eyebrow: mode === MODE_TILED
                    ? "PROACTIVE TILED DECODE"
                    : "FULL-FRAME FIRST · NATIVE FALLBACK",
                badge: blocked ? "SOURCE PENDING" : "READY",
                title: mode === MODE_TILED
                    ? `Tile ${clampInteger("tile_size", values.tile_size)} · overlap ${clampInteger("overlap", values.overlap)}`
                    : "Native decode · automatic OOM fallback",
                meta: [
                    sourceLine("samples", sources.samples),
                    sourceLine("vae", sources.vae),
                ],
            };
        },
        configureLabel: (values) => decodeMode(values.decode_mode) === MODE_TILED
            ? `Configure · tile ${clampInteger("tile_size", values.tile_size)} · overlap ${clampInteger("overlap", values.overlap)}`
            : "Configure · native auto",
        sections: [
            {
                title: "Tiled decode",
                note: "Starts tiled immediately instead of trying the full frame first",
                noteLayout: "stacked",
                columns: 2,
                visible: (values) => decodeMode(values.decode_mode) === MODE_TILED,
                fields: [
                    {
                        name: "tile_size",
                        label: "Tile size",
                        hint: "Pixels",
                        wide: false,
                    },
                    {
                        name: "overlap",
                        label: "Overlap",
                        hint: "Pixels",
                        wide: false,
                    },
                ],
            },
            {
                title: "Video · temporal tiles",
                note: "Video VAEs only; image VAEs ignore these values",
                noteLayout: "stacked",
                columns: 2,
                visible: (values) => decodeMode(values.decode_mode) === MODE_TILED,
                fields: [
                    {
                        name: "temporal_size",
                        label: "Temporal size",
                        hint: "Frames",
                        wide: false,
                    },
                    {
                        name: "temporal_overlap",
                        label: "Temporal overlap",
                        hint: "Frames",
                        wide: false,
                    },
                ],
            },
        ],
    });
    if (!panel) return null;
    state.panel = panel;
    ACTIVE_STATES.add(state);
    installSourceUI(node, panel, state);
    if (state.panelDisposeOwner !== panel) {
        state.panelDisposeOwner = panel;
        panel.addDisposeHook(() => {
            if (state.panel === panel) state.panel = null;
            if (state.panelDisposeOwner === panel) state.panelDisposeOwner = null;
            ACTIVE_STATES.delete(state);
        });
    }
    panel.sync();
    return panel;
}


function refreshActivePanels() {
    for (const state of ACTIVE_STATES) state.panel?.sync();
}


function installSourceProviderRefresh(node) {
    if (!SOURCE_PROVIDER_TYPES.has(nodeType(node))) return false;
    if (node?.[PROVIDER_REFRESH_FLAG]) return true;
    const previous = node.onRemoved;
    node.onRemoved = function (...args) {
        let result;
        try {
            result = previous?.apply(this, args);
        } finally {
            if (typeof globalThis.queueMicrotask === "function") {
                globalThis.queueMicrotask(refreshActivePanels);
            } else {
                globalThis.setTimeout?.(refreshActivePanels, 0);
            }
        }
        return result;
    };
    node[PROVIDER_REFRESH_FLAG] = true;
    return true;
}


app.registerExtension({
    name: EXTENSION_NAME,

    nodeCreated(node) {
        installSourceProviderRefresh(node);
        installPreviewPanel(node);
        refreshActivePanels();
    },

    loadedGraphNode(node) {
        installSourceProviderRefresh(node);
        installPreviewPanel(node);
        refreshActivePanels();
    },
});


export {
    EXTENSION_NAME,
    LIMITS,
    MODE_AUTO,
    MODE_LABELS,
    MODE_TILED,
    NODE_ID,
    decodeMode,
    executionSignature,
    inputSourceState,
    installPreviewPanel,
    parseExecution,
    sourceStates,
    stateFor as getVAEDecodeV3State,
};

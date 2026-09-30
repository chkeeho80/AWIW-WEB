import { app } from "/scripts/app.js";
import { element } from "../_awiw_core/dom.js";
import {
    createV3PanelNotice,
    createV3PanelSection,
    mountV3Panel,
    V3_PANEL_CONFIGURE_PRESENTATIONS,
} from "../_awiw_core/v3_panel.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";
import {
    AWIW_WIRELESS_RULES,
    NODE_IDS,
    resolveGraphInputOrigin,
} from "../_awiw_core/wireless_autolink.js";
import {
    currentWirelessSelections,
    setWirelessSelections,
    WIRELESS_SELECTION_CHANGE_EVENT,
    wirelessProviderChoices,
} from "../_awiw_core/wireless_selection.js";


const NODE_ID = "Anythingwhatiwant_EmptyLatentStudio";
const EXTENSION_NAME = "Anythingwhatiwant.EmptyLatentStudio";
const RESOLUTION_CHANGE_EVENT = "anythingwhatiwant:resolution-change";
const NODE_STATES = new WeakMap();
const MODE_SAMPLER_AUTO = "sampler_auto";
const MODE_MANUAL = "manual";
const MIN_DIMENSION = 16;
const MAX_DIMENSION = 16384;
const MAX_BATCH_SIZE = 4096;
const RESOLUTION_NODE_IDS = new Set([
    NODE_IDS.resolutionStudio,
]);
const SETTING_NAMES = new Set([
    "mode",
    "family",
    "manual_width",
    "manual_height",
    "batch_size",
]);


registerV3PanelThemeExtension(app);


const MODE_LABELS = Object.freeze({
    [MODE_SAMPLER_AUTO]: "Sampler Auto",
    [MODE_MANUAL]: "Manual Family",
});


const FAMILY_OPTIONS = Object.freeze([
    Object.freeze({
        value: "standard_sd",
        label: "Standard · SD 1 / 2 / XL",
        compact: "STANDARD SD",
        channels: 4,
        ratio: 8,
    }),
    Object.freeze({
        value: "sd3_flux1",
        label: "SD3 · Flux.1",
        compact: "SD3 · FLUX.1",
        channels: 16,
        ratio: 8,
    }),
    Object.freeze({
        value: "flux2",
        label: "Flux.2",
        compact: "FLUX.2",
        channels: 128,
        ratio: 16,
    }),
    Object.freeze({
        value: "krea2_qwen_wan_image",
        label: "Krea2 · Qwen · Wan Image",
        compact: "KREA2 · QWEN · WAN",
        channels: 16,
        ratio: 8,
        temporal: 1,
    }),
    Object.freeze({
        value: "qwen_image_21",
        label: "Qwen Image 2.1",
        compact: "QWEN IMAGE 2.1",
        channels: 64,
        ratio: 16,
    }),
    Object.freeze({
        value: "hunyuan_image",
        label: "Hunyuan Image 2.1",
        compact: "HUNYUAN IMAGE",
        channels: 64,
        ratio: 32,
    }),
    Object.freeze({
        value: "rgb_pixel_space",
        label: "RGB Pixel Space",
        compact: "RGB PIXEL SPACE",
        channels: 3,
        ratio: 1,
    }),
]);
const FAMILY_MAP = new Map(FAMILY_OPTIONS.map((option) => [option.value, option]));
const FAMILY_LABELS = Object.freeze(Object.fromEntries(
    FAMILY_OPTIONS.map((option) => [option.value, option.label]),
));


function isCanonicalNode(node) {
    return String(node?.comfyClass ?? node?.type ?? "") === NODE_ID;
}


function clampInteger(value, fallback, minimum, maximum) {
    const number = Math.round(Number(value));
    if (!Number.isFinite(number)) return fallback;
    return Math.min(maximum, Math.max(minimum, number));
}


function firstOutputValue(output, name) {
    const value = output?.[name];
    return Array.isArray(value) ? value[0] : value;
}


function nodeType(node) {
    return String(node?.comfyClass ?? node?.type ?? "").trim();
}


function inputHasLink(node, name) {
    const input = (Array.isArray(node?.inputs) ? node.inputs : [])
        .find((candidate) => candidate?.name === name);
    return input?.link !== null && input?.link !== undefined;
}


function widgetValue(node, name) {
    return (Array.isArray(node?.widgets) ? node.widgets : [])
        .find((widget) => widget?.name === name)?.value;
}


function asBoolean(value) {
    return value === true || value === 1 || value === "true";
}


function resolutionDimensions(source) {
    if (!source || !RESOLUTION_NODE_IDS.has(nodeType(source))) return null;
    if (nodeType(source) !== NODE_IDS.resolutionStudio) return null;
    let width = clampInteger(widgetValue(source, "custom_width"), 0, MIN_DIMENSION, MAX_DIMENSION);
    let height = clampInteger(widgetValue(source, "custom_height"), 0, MIN_DIMENSION, MAX_DIMENSION);
    if (!width || !height) return null;
    if (asBoolean(widgetValue(source, "swapped"))) [width, height] = [height, width];
    const multiplier = {
        base: 1,
        "2x": 2,
        "3x": 3,
        "4x": 4,
    }[String(widgetValue(source, "output_scale") ?? "base")] ?? 1;
    return { width: width * multiplier, height: height * multiplier };
}


function resolutionLabel(record) {
    const source = record?.node ?? null;
    if (!source) return "Resolution Studio";
    const rawTitle = String(source.title ?? "").trim();
    const title = rawTitle || "Resolution Studio";
    const locator = String(record?.locator ?? source.id ?? "?");
    return `${title} · #${locator}`;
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


function selectedResolutionRecords(node, records) {
    const selections = currentWirelessSelections(node, app);
    return {
        width: records.find((record) => sameSelection(selections.width, record)) ?? null,
        height: records.find((record) => sameSelection(selections.height, record)) ?? null,
    };
}


function resolutionRecords(node) {
    const rules = AWIW_WIRELESS_RULES[NODE_ID]?.width ?? [];
    return wirelessProviderChoices(node, rules, app);
}


function recordForOrigin(origin) {
    const source = origin?.node ?? null;
    if (!source || !RESOLUTION_NODE_IDS.has(nodeType(source))) return null;
    return {
        node: source,
        locator: String(source.id ?? "?"),
        type: nodeType(source),
    };
}


function automaticRecord(records) {
    if (!records.length) return { kind: "manual", record: null, candidates: [] };
    const nearestTier = Number(records[0]?.tier ?? 0);
    const nearest = records.filter((record) => Number(record?.tier ?? 0) === nearestTier);
    return nearest.length === 1
        ? { kind: "auto", record: nearest[0], candidates: nearest }
        : { kind: "ambiguous", record: null, candidates: nearest };
}


function axisResolutionState(node, name, records, selected, manualValue) {
    if (inputHasLink(node, name)) {
        const origin = resolveGraphInputOrigin(node, name);
        const record = recordForOrigin(origin);
        const dimensions = resolutionDimensions(record?.node);
        const outputName = String(origin?.outputSlot?.name ?? "").toLowerCase();
        const sourceAxis = outputName === "width" || outputName === "height"
            ? outputName
            : (origin?.output === 0 ? "width" : origin?.output === 1 ? "height" : name);
        return {
            kind: "linked",
            record,
            value: dimensions?.[sourceAxis] ?? null,
            label: record ? `LINKED · ${resolutionLabel(record)}` : "LINKED INPUT",
        };
    }
    if (selected) {
        return {
            kind: "selected",
            record: selected,
            value: resolutionDimensions(selected.node)?.[name] ?? null,
            label: `SELECTED · ${resolutionLabel(selected)}`,
        };
    }
    const automatic = automaticRecord(records);
    if (automatic.kind === "manual") {
        return {
            kind: "manual",
            record: null,
            value: manualValue,
            label: "MANUAL",
        };
    }
    if (automatic.kind === "auto") {
        return {
            kind: "auto",
            record: automatic.record,
            value: resolutionDimensions(automatic.record.node)?.[name] ?? null,
            label: `WIRELESS AUTO · ${resolutionLabel(automatic.record)}`,
        };
    }
    return {
        kind: "ambiguous",
        record: null,
        value: null,
        label: `${automatic.candidates.length} SOURCES · CHOOSE`,
    };
}


function sameRecord(left, right) {
    return Boolean(left?.node && right?.node)
        && String(left.locator) === String(right.locator)
        && nodeType(left.node) === nodeType(right.node);
}


function axisTitle(axis) {
    if (
        axis?.value !== null
        && axis?.value !== undefined
        && axis?.value !== ""
        && Number.isFinite(Number(axis.value))
    ) return String(Math.round(Number(axis.value)));
    if (axis?.kind === "ambiguous") return "PENDING";
    if (axis?.kind === "linked") return "LINKED";
    return "AUTO";
}


function resolutionState(node, values = {}) {
    const records = resolutionRecords(node);
    const selected = selectedResolutionRecords(node, records);
    const manual = manualDimensions(values);
    const width = axisResolutionState(node, "width", records, selected.width, manual.width);
    const height = axisResolutionState(node, "height", records, selected.height, manual.height);
    const sharedRecord = sameRecord(width.record, height.record);
    const sharedKind = width.kind === height.kind;
    let kind = sharedKind && (sharedRecord || !width.record && !height.record)
        ? width.kind
        : "mixed";
    let text;
    if (kind === "manual") text = "MANUAL DIMENSIONS";
    else if (kind === "ambiguous") {
        const count = automaticRecord(records).candidates.length;
        text = `${count} RESOLUTION STUDIOS · CHOOSE A SOURCE`;
    } else if (sharedKind && sharedRecord) {
        const prefix = {
            linked: "LINKED",
            selected: "SELECTED",
            auto: "WIRELESS AUTO",
        }[kind] ?? kind.toUpperCase();
        text = `${prefix} · ${resolutionLabel(width.record)}`;
    } else {
        kind = width.kind === "selected" && height.kind === "selected"
            ? "split-selected"
            : "mixed";
        text = `WIDTH · ${width.label} · HEIGHT · ${height.label}`;
    }
    const widthKnown = width.value !== null
        && width.value !== undefined
        && width.value !== ""
        && Number.isFinite(Number(width.value));
    const heightKnown = height.value !== null
        && height.value !== undefined
        && height.value !== ""
        && Number.isFinite(Number(height.value));
    const dimensions = widthKnown && heightKnown
        ? { width: Math.round(Number(width.value)), height: Math.round(Number(height.value)) }
        : null;
    return {
        kind,
        record: sharedRecord ? width.record : null,
        records,
        selected,
        dimensions,
        title: `${axisTitle(width)} × ${axisTitle(height)}`,
        text,
        width,
        height,
    };
}


function activeFamily(values) {
    if (String(values.mode) !== MODE_MANUAL) return FAMILY_OPTIONS[0];
    return FAMILY_MAP.get(String(values.family)) ?? FAMILY_OPTIONS[0];
}


function manualDimensions(values) {
    return {
        width: clampInteger(values.manual_width, 1024, MIN_DIMENSION, MAX_DIMENSION),
        height: clampInteger(values.manual_height, 1024, MIN_DIMENSION, MAX_DIMENSION),
    };
}


function settingsSignature(values) {
    return [
        String(values.mode ?? ""),
        String(values.family ?? ""),
        String(values.manual_width ?? ""),
        String(values.manual_height ?? ""),
        String(values.batch_size ?? ""),
    ].join("\u0000");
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


function parseExecution(output, signature) {
    const width = Number(firstOutputValue(output, "empty_latent_studio_width"));
    const height = Number(firstOutputValue(output, "empty_latent_studio_height"));
    if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
    return {
        signature,
        mode: String(firstOutputValue(output, "empty_latent_studio_mode") ?? ""),
        family: String(firstOutputValue(output, "empty_latent_studio_family") ?? ""),
        width: Math.round(width),
        height: Math.round(height),
        batch: clampInteger(
            firstOutputValue(output, "empty_latent_studio_batch_size"),
            1,
            1,
            MAX_BATCH_SIZE,
        ),
        shape: String(firstOutputValue(output, "empty_latent_studio_shape") ?? ""),
        resolutionMode: String(
            firstOutputValue(output, "empty_latent_studio_resolution_mode") ?? "",
        ),
        widthSource: String(
            firstOutputValue(output, "empty_latent_studio_width_source") ?? "",
        ),
        heightSource: String(
            firstOutputValue(output, "empty_latent_studio_height_source") ?? "",
        ),
    };
}


function installNodeHooks(node, state) {
    if (!state.executionInstalled) {
        const previous = node.onExecuted;
        state.executionWrapper = function (output, ...args) {
            const result = previous?.call(this, output, ...args);
            const values = state.panel?.values?.() ?? {};
            const execution = parseExecution(output ?? {}, settingsSignature(values));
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
            }
            return result;
        };
        node.onWidgetChanged = state.widgetWrapper;
        state.widgetInstalled = true;
    }
}


function executionFor(state, values) {
    return state.lastExecution?.signature === settingsSignature(values)
        ? state.lastExecution
        : null;
}


function executionSourceText(execution) {
    const mode = String(execution?.resolutionMode ?? "").toUpperCase();
    if (mode === "LINKED") return "LINKED INPUTS · EFFECTIVE";
    if (mode === "WIRELESS") return "WIRELESS · EFFECTIVE";
    if (mode === "MIXED") return "MIXED INPUTS · EFFECTIVE";
    return "MANUAL DIMENSIONS · EFFECTIVE";
}


function installResolutionSourceUI(node, panel, state) {
    if (state.sourceUI?.panel === panel) return state.sourceUI;
    const section = createV3PanelSection({
        title: "Resolution source",
        note: "Explicit width / height inputs win",
        columns: 1,
        noteLayout: "stacked",
    });
    const field = element("label", "awiw-v3-panel__field awiw-v3-panel__field--wide");
    const labelRow = element("span", "awiw-v3-panel__label-row");
    labelRow.append(element("span", "awiw-v3-panel__label", "Resolution Studio"));
    const select = element("select");
    field.append(labelRow, select);
    const notice = createV3PanelNotice();
    section.body.append(field, notice.root);
    panel.appendConfigure(section.root);

    let records = [];
    const sync = () => {
        const source = resolutionState(node, panel.values());
        records = source.records;
        const selected = selectedResolutionRecords(node, records);
        const pairedSelection = sameRecord(selected.width, selected.height)
            ? selected.width
            : null;
        const splitSelection = Boolean(selected.width || selected.height) && !pairedSelection;
        select.replaceChildren();
        const automatic = element("option", "", "Auto · unique Resolution Studio");
        automatic.value = "";
        select.append(automatic);
        if (splitSelection) {
            const mixed = element("option", "", "Mixed saved sources · choose one source below");
            mixed.value = "__mixed__";
            select.append(mixed);
        }
        for (const record of records) {
            const option = element("option", "", resolutionLabel(record));
            option.value = String(record.locator);
            select.append(option);
        }
        select.value = pairedSelection
            ? String(pairedSelection.locator)
            : (splitSelection ? "__mixed__" : "");
        const tone = source.kind === "ambiguous" ? "warning" : "info";
        const help = source.kind === "ambiguous"
            ? `${source.text}. Select one here or with the node's right-click menu.`
            : `${source.text}. Shared queue-time AUTO stays authoritative.`;
        notice.set(help, tone);
    };
    const onChange = () => {
        const selected = records.find((record) => String(record.locator) === select.value) ?? null;
        setWirelessSelections(node, { width: selected, height: selected }, app);
        state.lastExecution = null;
        panel.sync();
    };
    select.addEventListener("change", onChange);
    const removeSync = panel.addSyncHook(sync);

    const selectionHandler = (event) => {
        if (event?.detail?.node !== node) return;
        state.lastExecution = null;
        panel.sync();
    };
    const resolutionHandler = (event) => {
        if (!event?.detail?.available) state.lastExecution = null;
        panel.sync();
    };
    globalThis.addEventListener?.(WIRELESS_SELECTION_CHANGE_EVENT, selectionHandler);
    globalThis.addEventListener?.(RESOLUTION_CHANGE_EVENT, resolutionHandler);
    panel.addDisposeHook(() => {
        removeSync();
        globalThis.removeEventListener?.(WIRELESS_SELECTION_CHANGE_EVENT, selectionHandler);
        globalThis.removeEventListener?.(RESOLUTION_CHANGE_EVENT, resolutionHandler);
        if (state.sourceUI?.panel === panel) state.sourceUI = null;
    });
    state.sourceUI = { notice, panel, records, section, select, sync };
    return state.sourceUI;
}


function installPreviewPanel(node) {
    if (!isCanonicalNode(node)) return null;
    if (typeof globalThis.document?.createElement !== "function") return null;
    if (typeof node.addDOMWidget !== "function") return null;
    const state = stateFor(node);
    installNodeHooks(node, state);
    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "Empty Latent Studio",
        subtitle: "One source for image model families.",
        identity: "latent",
        configurePresentation: V3_PANEL_CONFIGURE_PRESENTATIONS.INTEGRATED,
        status: (values) => String(values.mode) === MODE_MANUAL ? "MANUAL" : "AUTO",
        overview: (values) => {
            const auto = String(values.mode) !== MODE_MANUAL;
            const family = activeFamily(values);
            const execution = executionFor(state, values);
            const source = resolutionState(node, values);
            const batch = execution?.batch
                ?? clampInteger(values.batch_size, 1, 1, MAX_BATCH_SIZE);
            const shape = execution?.shape
                || `${auto ? "GENERIC · " : ""}${family.channels}CH`
                    + `${family.temporal ? ` · T${family.temporal}` : ""} · /${family.ratio}`;
            return {
                eyebrow: auto
                    ? "CORE SAMPLER DECIDES FORMAT"
                    : `REQUESTED · ${family.compact}`,
                badge: `BATCH ${batch}`,
                title: execution
                    ? `${execution.width} × ${execution.height}`
                    : source.title,
                meta: [
                    execution ? executionSourceText(execution) : source.text,
                    shape,
                ],
            };
        },
        configureLabel: (values) => {
            const auto = String(values.mode) !== MODE_MANUAL;
            const family = activeFamily(values);
            const source = resolutionState(node, values);
            const sourceLabel = {
                auto: "wireless auto",
                selected: "wireless selected",
                ambiguous: "source pending",
                linked: "linked",
                mixed: "mixed",
                "split-selected": "mixed sources",
                manual: "manual dimensions",
            }[source.kind] ?? source.kind;
            return `Configure · ${auto ? "Sampler auto" : family.compact} · ${sourceLabel}`;
        },
        sections: [
            {
                title: "Latent mode",
                note: "AUTO lets the core sampler adapt the final model format",
                columns: 1,
                noteLayout: "stacked",
                fields: [
                    {
                        name: "mode",
                        label: "Mode",
                        kind: "segmented",
                        optionLabel: MODE_LABELS,
                    },
                    {
                        name: "family",
                        label: "Model family",
                        optionLabel: FAMILY_LABELS,
                        disabled: (values) => String(values.mode) !== MODE_MANUAL,
                    },
                ],
            },
            {
                title: "Dimensions & batch",
                note: "Fallback values stay editable when Resolution Studio is absent",
                columns: 3,
                noteLayout: "stacked",
                fields: [
                    {
                        name: "manual_width",
                        label: "Width",
                        wide: false,
                    },
                    {
                        name: "manual_height",
                        label: "Height",
                        wide: false,
                    },
                    {
                        name: "batch_size",
                        label: "Batch size",
                        wide: false,
                    },
                ],
            },
        ],
    });
    if (!panel) return null;
    state.panel = panel;
    installResolutionSourceUI(node, panel, state);
    if (state.panelDisposeOwner !== panel) {
        state.panelDisposeOwner = panel;
        panel.addDisposeHook(() => {
            if (state.panel === panel) state.panel = null;
            if (state.panelDisposeOwner === panel) state.panelDisposeOwner = null;
        });
    }
    panel.sync();
    return panel;
}


app.registerExtension({
    name: EXTENSION_NAME,

    nodeCreated(node) {
        installPreviewPanel(node);
    },

    loadedGraphNode(node) {
        installPreviewPanel(node);
    },
});


export {
    EXTENSION_NAME,
    FAMILY_LABELS,
    FAMILY_OPTIONS,
    MODE_LABELS,
    NODE_ID,
    activeFamily,
    installPreviewPanel,
    parseExecution,
    resolutionDimensions,
    resolutionState,
    stateFor as getEmptyLatentV3State,
};

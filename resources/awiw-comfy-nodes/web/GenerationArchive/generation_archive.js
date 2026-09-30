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
    createV3ImageSourcePicker,
    prioritizedImageAuto,
    resolveV3ImageSource,
    v3ImageSourcePresentation,
} from "../_awiw_core/v3_image_source.js";
import {
    indexLiveGraph,
    liveGraphNodes,
    locateLiveNode,
    providerRecordsForTarget,
} from "../_awiw_core/live_graph.js";
import { exposeSubgraphControl } from "../_awiw_core/subgraph_controls.js";
import { currentWirelessSelections } from "../_awiw_core/wireless_selection.js";
import {
    SAMPLER_STUDIO_NODE_IDS,
    IMAGE_REFINER_NODE_IDS,
    UPSCALE_STUDIO_NODE_IDS,
    VAE_DECODE_NODE_IDS,
    isImageRefinerNodeId,
    isImagePreviewNodeId,
    isUpscaleStudioNodeId,
    resolveGraphInputOrigin,
} from "../_awiw_core/wireless_autolink.js";


const NODE_ID = "Anythingwhatiwant_GenerationArchive";
const EXTENSION_NAME = "Anythingwhatiwant.GenerationArchive";
const STYLE_ID = "anythingwhatiwant-generation-archive-style";
const SAMPLER_PRESENTATION_CHANGE_EVENT = "anythingwhatiwant:sampler-presentation-change";
const SUBGRAPH_CONTROL_NAMES = new Set([
    "filename_prefix", "image_format", "save_workflow", "save_parameters",
]);
const AUTO_IMAGE_SOURCE = prioritizedImageAuto([
    UPSCALE_STUDIO_NODE_IDS,
    IMAGE_REFINER_NODE_IDS,
    VAE_DECODE_NODE_IDS,
]);
const REFINER_IMAGE_AUTO = prioritizedImageAuto([VAE_DECODE_NODE_IDS]);
const UPSCALE_IMAGE_AUTO = prioritizedImageAuto([
    IMAGE_REFINER_NODE_IDS,
    VAE_DECODE_NODE_IDS,
]);
const NODE_STATES = new WeakMap();
const ACTIVE_STATES = new Set();


registerV3PanelThemeExtension(app);


function isCanonicalNode(node) {
    return String(node?.comfyClass ?? node?.type ?? "") === NODE_ID;
}


function booleanValue(value) {
    if (typeof value === "string") {
        return !["", "0", "false", "off", "no"].includes(value.trim().toLowerCase());
    }
    return Boolean(value);
}


function imageFormat(value) {
    const normalized = String(value ?? "png").trim().toLowerCase();
    if (normalized === "jpg") return "jpeg";
    return ["png", "jpeg", "webp"].includes(normalized) ? normalized : "png";
}


function formatLabel(value) {
    const normalized = imageFormat(value);
    if (normalized === "jpeg") return "JPEG";
    if (normalized === "webp") return "WebP";
    return "PNG";
}


function firstValue(output, name, fallback = null) {
    const source = output?.ui && typeof output.ui === "object" ? output.ui : output;
    const value = source?.[name];
    if (Array.isArray(value)) return value.length ? value[0] : fallback;
    return value ?? fallback;
}


function parseRecord(value) {
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
    if (typeof value !== "string" || !value.trim()) return null;
    try {
        const parsed = JSON.parse(value);
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch {
        return null;
    }
}


function executionSignature(execution) {
    try {
        return JSON.stringify({
            status: execution.status,
            summary: execution.summary,
            record: execution.record,
            files: execution.files,
            parameters: execution.parameters,
            metadataDisabled: execution.metadataDisabled,
            imageFormat: execution.imageFormat,
        });
    } catch {
        return [
            execution.status,
            execution.summary,
            execution.files.map((file) => file?.filename ?? "").join("\u001e"),
            execution.imageFormat,
        ].join("\u001f");
    }
}


function parseExecution(output) {
    const statusValue = firstValue(output, "generation_archive_status", null);
    const summaryValue = firstValue(output, "generation_archive_summary", null);
    const record = parseRecord(firstValue(output, "generation_archive_record", null));
    const source = output?.ui && typeof output.ui === "object" ? output.ui : output;
    const files = Array.isArray(source?.generation_archive_files)
        ? source.generation_archive_files.filter((file) => (
            file && typeof file === "object" && String(file.filename ?? "").trim()
        ))
        : [];
    if (statusValue === null && summaryValue === null && !record && !files.length) return null;
    const execution = {
        status: String(statusValue ?? record?.status ?? "complete"),
        summary: String(summaryValue ?? "Archive finished"),
        record,
        warnings: Array.isArray(record?.warnings) ? record.warnings.map(String) : [],
        files,
        parameters: String(firstValue(output, "generation_archive_parameters", "")),
        metadataDisabled: booleanValue(firstValue(
            output,
            "generation_archive_metadata_disabled",
            false,
        )),
        imageFormat: imageFormat(firstValue(output, "generation_archive_format", "png")),
    };
    execution.signature = executionSignature(execution);
    return execution;
}


function executionBadge(execution) {
    if (!execution) return "READY";
    if (execution.status === "idle") return "WAITING";
    if (execution.metadataDisabled || execution.status === "error") return "PIXELS";
    if (execution.status !== "complete" || execution.warnings.length) return "PARTIAL";
    return "SAVED";
}


function encodingSummary(values) {
    const format = imageFormat(values.image_format);
    if (format === "png") return `compression ${values.png_compress_level}`;
    if (format === "jpeg") return `quality ${values.jpeg_quality}`;
    return booleanValue(values.webp_lossless)
        ? `lossless · effort ${values.webp_quality}`
        : `quality ${values.webp_quality}`;
}


function nodeType(node) {
    return String(node?.comfyClass ?? node?.type ?? node?.constructor?.type ?? "");
}


function activeNode(node) {
    return Boolean(node) && node.mode !== 2 && node.mode !== 4;
}


function physicalUpstreamNodes(node) {
    const nodes = [];
    for (const input of node?.inputs ?? []) {
        const origin = resolveGraphInputOrigin(node, input?.name);
        if (origin?.node) nodes.push(origin.node);
    }
    return nodes;
}


function setGetKey(node, prefix) {
    for (const widget of node?.widgets ?? []) {
        if (typeof widget?.value === "string" && widget.value.trim()) return widget.value.trim();
    }
    for (const value of node?.widgets_values ?? []) {
        if (typeof value === "string" && value.trim()) return value.trim();
    }
    const previousName = node?.properties?.previousName;
    if (typeof previousName === "string" && previousName.trim()) return previousName.trim();
    const title = String(node?.title ?? "");
    const marker = `${prefix}_`;
    return title.toLowerCase().startsWith(marker.toLowerCase())
        ? (title.slice(marker.length).trim() || null)
        : null;
}


function isSetGetNode(node, expected) {
    return nodeType(node).trim().toLowerCase() === expected.toLowerCase();
}


function virtualUpstreamNodes(node) {
    if (!isSetGetNode(node, "GetNode")) return [];
    const key = setGetKey(node, "Get");
    if (!key) return [];
    const matches = liveGraphNodes(node?.graph).filter((candidate) => (
        activeNode(candidate)
        && isSetGetNode(candidate, "SetNode")
        && setGetKey(candidate, "Set") === key
    ));
    if (matches.length !== 1) return [];
    return physicalUpstreamNodes(matches[0]);
}


function hasLinkedInput(node, name) {
    const input = (node?.inputs ?? []).find((candidate) => String(candidate?.name) === name);
    return input?.link !== null && input?.link !== undefined;
}


function sameWirelessSelection(selection, record) {
    if (!selection || !record?.node) return false;
    const locator = String(selection.source_locator ?? "");
    if (locator) {
        return locator === String(record.locator)
            && (!selection.source_type || String(selection.source_type) === nodeType(record.node));
    }
    return String(selection.source_id ?? "") === String(record.node.id)
        && (!selection.source_type || String(selection.source_type) === nodeType(record.node));
}


function wirelessProvider(node, inputName, types) {
    const records = providerRecordsForTarget(node, new Set(types), app, { includeGlobal: true });
    const selection = currentWirelessSelections(node, app)?.[inputName];
    const selected = records.find((record) => sameWirelessSelection(selection, record));
    if (selected?.node) return selected.node;
    const tiers = [...new Set(records.map((record) => Number(record.tier) || 0))]
        .sort((left, right) => left - right);
    for (const tier of tiers) {
        const matches = records.filter((record) => record.tier === tier);
        if (matches.length) return matches.length === 1 ? matches[0].node : null;
    }
    return null;
}


function automaticLineageUpstreams(node) {
    const type = nodeType(node);
    if (isImagePreviewNodeId(type) && !hasLinkedInput(node, "images")) {
        // Preview passes through its original pixels. Generated workflows can
        // place it before Refiner/Upscale, so follow its exact source choice just
        // as queue-time routing does instead of ending lineage at the viewer.
        const state = resolveV3ImageSource({
            node,
            appObject: app,
            inputName: "images",
            automatic: REFINER_IMAGE_AUTO,
        });
        return state.record?.node ? [state.record.node] : [];
    }
    if (isUpscaleStudioNodeId(type) && !hasLinkedInput(node, "image")) {
        const state = resolveV3ImageSource({
            node,
            appObject: app,
            inputName: "image",
            automatic: UPSCALE_IMAGE_AUTO,
        });
        return state.record?.node ? [state.record.node] : [];
    }
    if (isImageRefinerNodeId(type) && !hasLinkedInput(node, "image")) {
        const state = resolveV3ImageSource({
            node,
            appObject: app,
            inputName: "image",
            automatic: REFINER_IMAGE_AUTO,
        });
        return state.record?.node ? [state.record.node] : [];
    }
    if (VAE_DECODE_NODE_IDS.includes(type) && !hasLinkedInput(node, "samples")) {
        const sampler = wirelessProvider(node, "samples", SAMPLER_STUDIO_NODE_IDS);
        return sampler ? [sampler] : [];
    }
    return [];
}


function upstreamNodes(node) {
    return [...new Set([
        ...physicalUpstreamNodes(node),
        ...virtualUpstreamNodes(node),
        ...automaticLineageUpstreams(node),
    ].filter(Boolean))];
}


function scalarWidgetValue(node, aliases) {
    const names = new Set(aliases.map((name) => String(name).toLowerCase()));
    for (const widget of node?.widgets ?? []) {
        if (!names.has(String(widget?.name ?? "").toLowerCase())) continue;
        if (["string", "number", "boolean"].includes(typeof widget.value)) return widget.value;
    }
    return null;
}


function resolvedInputValue(node, aliases, visited = new Set()) {
    if (!node || visited.has(node)) return null;
    const nextVisited = new Set(visited);
    nextVisited.add(node);
    const names = new Set(aliases.map((name) => String(name).toLowerCase()));
    const input = (node.inputs ?? []).find(
        (candidate) => names.has(String(candidate?.name ?? "").toLowerCase()),
    );
    if (input?.link !== null && input?.link !== undefined) {
        const origin = resolveGraphInputOrigin(node, input.name)?.node;
        if (origin) {
            const direct = scalarWidgetValue(origin, [...aliases, "value", "number", "string"]);
            if (direct !== null) return direct;
            const followed = resolvedInputValue(origin, aliases, nextVisited);
            if (followed !== null) return followed;
        }
    }
    for (const origin of virtualUpstreamNodes(node)) {
        const direct = scalarWidgetValue(origin, [...aliases, "value", "number", "string"]);
        if (direct !== null) return direct;
        const followed = resolvedInputValue(origin, aliases, nextVisited);
        if (followed !== null) return followed;
    }
    return scalarWidgetValue(node, aliases);
}


function looksLikeSampler(node) {
    const className = nodeType(node).toLowerCase();
    const inputNames = new Set(
        (node?.inputs ?? []).map((input) => String(input?.name ?? "").toLowerCase()),
    );
    const hasExecutionBranch = [
        "latent_image", "samples", "positive", "negative", "noise", "guider", "sampler",
    ].some((name) => inputNames.has(name));
    if (["selector", "select", "scheduler"].some((token) => className.includes(token))) {
        if (!hasExecutionBranch) return false;
    }
    const standardSignals = ["model", "positive", "negative", "latent_image", "samples"]
        .filter((name) => inputNames.has(name)).length;
    const customSignals = ["noise", "guider", "sampler", "sigmas"]
        .filter((name) => inputNames.has(name)).length;
    const classSignal = className.includes("ksampler")
        || (className.includes("sampler") && !className.includes("loader"));
    const settingSignal = ["steps", "sampler_name", "scheduler"]
        .some((name) => inputNames.has(name));
    return (standardSignals > 0 && (classSignal || settingSignal)) || customSignals >= 3;
}


function isEmbeddedImageProcessorSampler(node) {
    const type = nodeType(node);
    return isImageRefinerNodeId(type)
        || isUpscaleStudioNodeId(type)
        || type.toLowerCase().includes("detailer");
}


function samplerSettings(node) {
    const controller = node?._samplerStudioController;
    try {
        const effective = controller?.effectivePresentation?.()?.settings;
        if (effective && typeof effective === "object") return effective;
    } catch {
        // Fall through to native widgets while the controller is remounting.
    }
    return {
        sampler_name: resolvedInputValue(node, ["sampler_name", "sampler"]),
        scheduler: resolvedInputValue(node, ["scheduler", "scheduler_name"]),
        steps: resolvedInputValue(node, ["steps", "num_steps", "step_count"]),
    };
}


function samplerCandidates(node, imageSource = null) {
    const target = locateLiveNode(node, app);
    const rootGraph = target?.rootGraph
        ?? node?.graph?.rootGraph
        ?? app.rootGraph
        ?? app.graph
        ?? node?.graph
        ?? null;
    const indexed = rootGraph ? indexLiveGraph(rootGraph) : [];
    const recordByNode = new Map(indexed.map((record) => [record.node, record]));
    const first = imageSource?.node ?? null;
    if (!first) return [];
    const queue = [{ node: first, distance: 0 }];
    const visited = new Set();
    const candidates = [];
    while (queue.length) {
        const current = queue.shift();
        if (!current?.node || visited.has(current.node)) continue;
        visited.add(current.node);
        if (looksLikeSampler(current.node)) {
            const record = recordByNode.get(current.node);
            const locator = String(record?.locator ?? current.node.id ?? "");
            if (locator) {
                const settings = samplerSettings(current.node);
                candidates.push({
                    node: current.node,
                    nodeId: locator,
                    title: String(current.node.title || nodeType(current.node) || "Sampler"),
                    classType: nodeType(current.node),
                    distance: current.distance,
                    sampler: settings.sampler_name ?? settings.sampler ?? null,
                    scheduler: settings.scheduler ?? settings.scheduler_name ?? null,
                    steps: settings.steps ?? settings.num_steps ?? settings.step_count ?? null,
                    embeddedImageProcessor: isEmbeddedImageProcessorSampler(current.node),
                });
            }
        }
        for (const upstream of upstreamNodes(current.node)) {
            if (!visited.has(upstream)) queue.push({ node: upstream, distance: current.distance + 1 });
        }
    }
    const primary = candidates.some((candidate) => !candidate.embeddedImageProcessor)
        ? candidates.filter((candidate) => !candidate.embeddedImageProcessor)
        : candidates;
    primary.sort((left, right) => (
        left.distance - right.distance
        || left.nodeId.localeCompare(right.nodeId, undefined, { numeric: true })
    ));
    return primary.map(({ embeddedImageProcessor, ...candidate }) => candidate);
}


function candidateLabel(candidate, index, total) {
    const stage = total === 1
        ? "Only stage"
        : (index === 0 ? "Final stage" : `Earlier stage ${index}`);
    const settings = [];
    if (candidate.sampler !== null) settings.push(String(candidate.sampler));
    if (candidate.scheduler !== null) settings.push(String(candidate.scheduler));
    if (candidate.steps !== null) settings.push(`${candidate.steps} steps`);
    const recipe = settings.length ? settings.join(" / ") : candidate.title;
    return `${stage} · ${recipe} · node #${candidate.nodeId}`;
}


function stateFor(node) {
    let state = NODE_STATES.get(node);
    if (state) return state;
    state = {
        node,
        panel: null,
        source: null,
        candidates: [],
        lastExecution: null,
        outputSignature: "",
        manifestIndex: 0,
        executionInstalled: false,
        connectionInstalled: false,
        widgetInstalled: false,
    };
    NODE_STATES.set(node, state);
    return state;
}


function acceptExecution(state, output, { restored = false } = {}) {
    const execution = parseExecution(output);
    if (!execution) return false;
    if (restored && state.outputSignature === execution.signature && state.lastExecution) {
        state.panel?.sync();
        return true;
    }
    state.lastExecution = execution;
    state.outputSignature = execution.signature;
    state.manifestIndex = Math.max(0, Math.min(
        state.manifestIndex,
        Math.max(0, execution.files.length - 1),
    ));
    state.panel?.sync();
    return true;
}


function restoredOutputEntries(nodeOutputs) {
    if (nodeOutputs instanceof Map) return [...nodeOutputs.entries()];
    if (!nodeOutputs || typeof nodeOutputs !== "object") return [];
    return Object.entries(nodeOutputs);
}


function restoreGenerationArchiveOutputs(nodeOutputs) {
    const rootGraph = app.rootGraph ?? app.graph ?? app.canvas?.graph ?? null;
    if (!rootGraph) return 0;
    const currentNodes = new Map();
    const addLocator = (locator, record) => {
        const key = String(locator ?? "");
        if (!key) return;
        const previous = currentNodes.get(key);
        if (previous === undefined || previous === record) currentNodes.set(key, record);
        else if (previous?.node !== record.node) currentNodes.set(key, null);
    };
    for (const record of indexLiveGraph(rootGraph)) {
        addLocator(record.locator, record);
        const graphId = record.graph === rootGraph ? "" : String(record.graph?.id ?? "");
        addLocator(graphId ? `${graphId}:${record.node.id}` : record.node.id, record);
    }
    let restored = 0;
    for (const [locator, output] of restoredOutputEntries(nodeOutputs)) {
        const record = currentNodes.get(String(locator));
        if (!record || !isCanonicalNode(record.node)) continue;
        if (acceptExecution(stateFor(record.node), output, { restored: true })) restored += 1;
    }
    return restored;
}


function installNodeHooks(node, state) {
    if (!state.executionInstalled) {
        const previous = node.onExecuted;
        state.executionWrapper = function (output, ...args) {
            const result = previous?.call(this, output, ...args);
            acceptExecution(state, output ?? {});
            return result;
        };
        node.onExecuted = state.executionWrapper;
        state.executionInstalled = true;
    }
    if (!state.connectionInstalled) {
        const previous = node.onConnectionsChange;
        state.connectionWrapper = function (...args) {
            const result = previous?.apply(this, args);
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
            state.panel?.sync();
            return result;
        };
        node.onWidgetChanged = state.widgetWrapper;
        state.widgetInstalled = true;
    }
}


function selectedSampler(state) {
    const value = String(state.panel?.readWidget("primary_sampler_id") ?? "auto") || "auto";
    if (value === "auto") return state.candidates.length === 1 ? state.candidates[0] : null;
    return state.candidates.find((candidate) => candidate.nodeId === value) ?? null;
}


function updateLineage(state) {
    const source = state.source?.resolve?.();
    state.candidates = samplerCandidates(state.node, source?.record ?? null);
    return { source, candidates: state.candidates };
}


function samplerReadiness(state) {
    const { source, candidates } = updateLineage(state);
    if (["missing", "missing-selection"].includes(source?.status ?? "missing")) return "WAITING";
    if (source?.status === "ambiguous") return "CHOOSE";
    const stored = String(state.panel?.readWidget("primary_sampler_id") ?? "auto") || "auto";
    if (!candidates.length) return "WAITING";
    if (stored === "auto") return candidates.length === 1 ? "READY" : "CHOOSE";
    return candidates.some((candidate) => candidate.nodeId === stored) ? "READY" : "UNAVAILABLE";
}


function writePrimarySampler(state, value) {
    state.panel?.writeWidget("primary_sampler_id", String(value || "auto"));
    state.panel?.sync();
}


function createSamplerPicker(state) {
    const root = element("section", "awiw-v3-panel__section awiw-ga-v3-sampler");
    const head = element("div", "awiw-v3-panel__section-head");
    const title = element("span", "awiw-v3-panel__section-title", "Primary sampler");
    const hint = element("span", "awiw-v3-panel__section-note", "WAITING");
    head.append(title, hint);
    const row = element("div", "awiw-ga-v3-sampler-row");
    const select = element("select");
    select.setAttribute("aria-label", "Primary sampler");
    const refresh = element("button", "awiw-ga-v3-refresh", "↻");
    refresh.type = "button";
    refresh.title = "Refresh IMAGE sources and lineage";
    refresh.setAttribute("aria-label", "Refresh IMAGE sources and lineage");
    row.append(select, refresh);
    root.append(head, row);
    const sync = () => {
        updateLineage(state);
        const selected = String(state.panel?.readWidget("primary_sampler_id") ?? "auto") || "auto";
        select.replaceChildren();
        const automatic = element("option");
        automatic.value = "auto";
        automatic.textContent = state.candidates.length === 0
            ? "Auto · No sampler found in IMAGE lineage"
            : state.candidates.length === 1
                ? `Auto · ${candidateLabel(state.candidates[0], 0, 1)}`
                : `Auto · Choose one of ${state.candidates.length} sampler stages`;
        select.append(automatic);
        state.candidates.forEach((candidate, index) => {
            const option = element("option", "", candidateLabel(candidate, index, state.candidates.length));
            option.value = candidate.nodeId;
            select.append(option);
        });
        const valid = selected === "auto"
            || state.candidates.some((candidate) => candidate.nodeId === selected);
        if (!valid && selected) {
            const unavailable = element("option", "", `Unavailable sampler · #${selected}`);
            unavailable.value = selected;
            select.append(unavailable);
        }
        select.value = selected;
        hint.textContent = samplerReadiness(state);
    };
    select.addEventListener("change", () => writePrimarySampler(state, select.value));
    for (const eventName of ["focus", "pointerdown"]) select.addEventListener(eventName, sync);
    refresh.addEventListener("click", () => {
        state.source?.sync?.();
        sync();
        state.panel?.sync();
    });
    return { root, select, refresh, hint, sync };
}


function archiveFileURL(file, apiObject = api) {
    if (!file?.filename) return "";
    const params = new URLSearchParams();
    for (const name of ["filename", "subfolder", "type"]) {
        const value = file[name];
        if (value !== undefined && value !== null && String(value) !== "") {
            params.set(name, String(value));
        }
    }
    const path = `/view?${params.toString()}`;
    return typeof apiObject?.apiURL === "function" ? apiObject.apiURL(path) : path;
}


function createManifestAccess(state) {
    const root = element("section", "awiw-ga-v3-manifest");
    root.hidden = true;
    const head = element("div", "awiw-ga-v3-manifest-head");
    const label = element("span", "awiw-v3-panel__section-title", "Saved files");
    const count = element("span", "awiw-v3-panel__section-note", "0 FILES");
    head.append(label, count);
    const row = element("div", "awiw-ga-v3-manifest-row");
    const select = element("select");
    select.setAttribute("aria-label", "Saved file manifest");
    const open = element("button", V3_PANEL_UTILITY_ACTION_CLASS, "Open original");
    open.type = "button";
    const download = element("button", V3_PANEL_UTILITY_ACTION_CLASS, "Download original");
    download.type = "button";
    row.append(select, open, download);
    root.append(head, row);
    const currentFile = () => state.lastExecution?.files?.[state.manifestIndex] ?? null;
    const sync = () => {
        const files = state.lastExecution?.files ?? [];
        root.hidden = files.length === 0;
        if (!files.length) return;
        state.manifestIndex = Math.max(0, Math.min(state.manifestIndex, files.length - 1));
        const signature = files.map((file) => [file.filename, file.subfolder, file.type].join("\u001f"))
            .join("\u001e");
        if (select.dataset.signature !== signature) {
            select.replaceChildren();
            files.forEach((file, index) => {
                const option = element("option", "", String(file.filename ?? `File ${index + 1}`));
                option.value = String(index);
                select.append(option);
            });
            select.dataset.signature = signature;
        }
        select.value = String(state.manifestIndex);
        count.textContent = `${files.length} ${files.length === 1 ? "FILE" : "FILES"}`;
    };
    select.addEventListener("change", () => {
        state.manifestIndex = Number.parseInt(select.value, 10) || 0;
        sync();
    });
    open.addEventListener("click", () => {
        const url = archiveFileURL(currentFile());
        if (url) globalThis.open?.(url, "_blank", "noopener,noreferrer");
    });
    download.addEventListener("click", () => {
        const file = currentFile();
        const url = archiveFileURL(file);
        if (!url) return;
        const anchor = globalThis.document?.createElement?.("a");
        if (!anchor) return;
        anchor.href = url;
        anchor.download = String(file?.filename ?? "archive");
        globalThis.document?.body?.appendChild?.(anchor);
        anchor.click?.();
        anchor.remove?.();
    });
    return { root, select, open, download, count, sync };
}


function semanticRange(name, value, values) {
    const numeric = Number(value) || 0;
    if (name === "png_compress_level") {
        const tone = numeric === 0
            ? "fastest"
            : numeric <= 3 ? "fast" : numeric <= 6 ? "balanced" : numeric <= 8 ? "smaller" : "smallest";
        return `${numeric} · ${tone}`;
    }
    if (name === "jpeg_quality") {
        const tone = numeric <= 50 ? "compact" : numeric <= 85 ? "balanced" : numeric <= 95 ? "high quality" : "maximum";
        return `${numeric} · ${tone}`;
    }
    const lossless = booleanValue(values.webp_lossless);
    const tone = lossless
        ? (numeric <= 35 ? "fast effort" : numeric <= 75 ? "balanced effort" : "maximum effort")
        : (numeric <= 50 ? "compact" : numeric <= 85 ? "balanced" : numeric <= 95 ? "high quality" : "maximum");
    return `${numeric} · ${tone}`;
}


function rangeScale(name, values) {
    if (name === "png_compress_level") return ["0 · fastest / larger", "always lossless", "9 · slower / smaller"];
    if (name === "jpeg_quality") return ["1 · rougher / smaller", "95 · recommended", "100 · largest"];
    return booleanValue(values.webp_lossless)
        ? ["0 · fastest", "pixel-perfect", "100 · smallest"]
        : ["0 · rougher / smaller", "95 · high quality", "100 · largest"];
}


function enhanceRange(panel, name) {
    const entry = panel.controls.get(name);
    if (!entry) return;
    entry.control.type = "range";
    entry.wrapper.classList.add("awiw-ga-v3-range-field");
    const scale = element("div", "awiw-ga-v3-range-scale");
    const scaleParts = [element("span"), element("span"), element("span")];
    scale.append(...scaleParts);
    entry.wrapper.append(scale);
    const sync = (values = panel.values()) => {
        entry.hint.textContent = semanticRange(name, values[name], values);
        const labels = rangeScale(name, values);
        scaleParts.forEach((part, index) => { part.textContent = labels[index]; });
    };
    panel.addSyncHook(sync);
    sync();
}


function exposeSubgraphControls(node, panel) {
    for (const widget of node.widgets ?? []) {
        if (!SUBGRAPH_CONTROL_NAMES.has(String(widget?.name ?? ""))) continue;
        exposeSubgraphControl(widget, {
            name: widget.name,
            controller: panel,
            notify(value, controller) {
                controller?.writeWidget?.(widget.name, value);
                controller?.sync?.();
            },
        });
    }
}


function installStyles() {
    installStyleOnce(STYLE_ID, `
        .awiw-ga-v3-source-host .awiw-v3-image-source,
        .awiw-ga-v3-sampler,
        .awiw-ga-v3-manifest {
            padding:6px 7px; border-radius:8px; gap:4px;
            background:color-mix(in srgb,var(--awiw-v3-surface-recessed) 76%,transparent);
        }
        .awiw-ga-v3-source-host .awiw-v3-panel__section-title,
        .awiw-ga-v3-source-host .awiw-v3-panel__section-note,
        .awiw-ga-v3-sampler .awiw-v3-panel__section-title,
        .awiw-ga-v3-sampler .awiw-v3-panel__section-note,
        .awiw-ga-v3-manifest .awiw-v3-panel__section-title,
        .awiw-ga-v3-manifest .awiw-v3-panel__section-note {
            font-size:7px; font-weight:800; letter-spacing:.07em;
        }
        .awiw-ga-v3-source-host .awiw-v3-panel__field { gap:0; }
        .awiw-ga-v3-source-host select,
        .awiw-ga-v3-sampler select,
        .awiw-ga-v3-manifest select {
            width:100%; min-width:0; height:27px; padding:0 8px; font-size:9px;
        }
        .awiw-ga-v3-source-host .awiw-v3-panel__notice { display:none; }
        .awiw-ga-v3-sampler-row,
        .awiw-ga-v3-manifest-row,
        .awiw-ga-v3-manifest-head {
            display:flex; align-items:center; min-width:0; gap:5px;
        }
        .awiw-ga-v3-manifest-head { justify-content:space-between; }
        .awiw-ga-v3-sampler-row select,
        .awiw-ga-v3-manifest-row select { flex:1 1 auto; }
        .awiw-ga-v3-refresh {
            flex:0 0 29px; width:29px; height:27px; padding:0;
            color:var(--awiw-v3-accent); font-size:13px; cursor:pointer;
        }
        .awiw-ga-v3-manifest {
            display:grid;
            container-type:inline-size;
            border:1px solid var(--awiw-v3-border-subtle);
        }
        .awiw-ga-v3-manifest[hidden] { display:none; }
        @container (max-width:360px) {
            .awiw-ga-v3-manifest-row {
                flex-wrap:wrap;
                justify-content:flex-end;
            }
            .awiw-ga-v3-manifest-row select { flex:1 0 100%; }
        }
        .awiw-ga-v3-range-field { grid-column:1 / -1; }
        .awiw-ga-v3-range-field input[type="range"] {
            width:100%; height:18px !important; padding:0 !important; cursor:pointer;
            accent-color:var(--awiw-v3-accent);
        }
        .awiw-ga-v3-range-scale {
            display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:4px;
            color:var(--awiw-v3-muted); font-size:6.8px; line-height:1.2;
        }
        .awiw-ga-v3-range-scale span:nth-child(2) { text-align:center; }
        .awiw-ga-v3-range-scale span:last-child { text-align:right; }
        .awiw-v3-panel[data-awiw-v3-identity="archive"]
            .awiw-v3-panel__configure .awiw-v3-panel__toggle {
            min-height:29px;
        }
    `);
}


function installPreviewPanel(node) {
    if (!isCanonicalNode(node)) return null;
    if (typeof globalThis.document?.createElement !== "function") return null;
    if (typeof node.addDOMWidget !== "function") return null;
    installStyles();
    const state = stateFor(node);
    if (state.panel && !state.panel.disposed) return refreshV3PanelLifecycle(state.panel);
    installNodeHooks(node, state);
    const sourceHost = element("div", "awiw-ga-v3-source-host");
    const sampler = createSamplerPicker(state);
    const manifest = createManifestAccess(state);
    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "Generation Archive",
        subtitle: "Save the pixels. Keep the recipe.",
        identity: "archive",
        status: () => state.lastExecution
            ? executionBadge(state.lastExecution)
            : samplerReadiness(state),
        overview: (values) => {
            const source = v3ImageSourcePresentation(
                state.source?.resolve?.(),
                { empty: "No upscaler, refiner, or VAE Decode image" },
            );
            const execution = state.lastExecution;
            if (execution) {
                return {
                    eyebrow: `${formatLabel(execution.imageFormat)} ARCHIVE · LAST RUN`,
                    badge: executionBadge(execution),
                    title: execution.summary,
                    meta: [
                        execution.files.length
                            ? `${execution.files.length} ${execution.files.length === 1 ? "file" : "files"}`
                            : "No file written",
                        execution.metadataDisabled
                            ? "Metadata disabled · pixels only"
                            : "Generation metadata written",
                        execution.warnings[0],
                    ].filter(Boolean),
                };
            }
            updateLineage(state);
            const readiness = samplerReadiness(state);
            const candidate = selectedSampler(state);
            return {
                eyebrow: `${formatLabel(values.image_format)} ARCHIVE`,
                badge: readiness,
                title: readiness === "READY"
                    ? `Ready to archive ${formatLabel(values.image_format)}`
                    : readiness === "CHOOSE"
                        ? "Choose the exact IMAGE or sampler stage"
                        : readiness === "UNAVAILABLE"
                            ? "Saved sampler stage is unavailable"
                            : "Waiting for complete generation lineage",
                meta: [
                    source.label,
                    candidate ? candidateLabel(candidate, state.candidates.indexOf(candidate), state.candidates.length) : null,
                    `${state.candidates.length} sampler${state.candidates.length === 1 ? "" : "s"} in lineage`,
                ].filter(Boolean),
            };
        },
        compactBlocks: [
            { root: sourceHost },
            { root: sampler.root, sync: sampler.sync },
            { root: manifest.root, sync: manifest.sync },
        ],
        configurePresentation: "integrated",
        configureLabel: (values) => {
            const suffix = [
                booleanValue(values.save_workflow) ? "workflow" : null,
                booleanValue(values.save_parameters) ? "parameters" : null,
                booleanValue(values.keep_lora_tags) ? "LoRA tags" : null,
                booleanValue(values.show_lora_strengths) ? "strengths" : null,
            ].filter(Boolean);
            return `Configure · ${formatLabel(values.image_format)} · ${encodingSummary(values)}${suffix.length ? ` · ${suffix.join(" + ")}` : ""}`;
        },
        sections: [
            {
                title: "Archive output",
                note: "The prefix supports ComfyUI tokens; format controls the saved file and metadata container.",
                noteLayout: "stacked",
                columns: 1,
                fields: [
                    { name: "filename_prefix", label: "Filename prefix" },
                    {
                        name: "image_format",
                        label: "Image format",
                        kind: "segmented",
                        optionLabel: { png: "PNG", jpeg: "JPEG", webp: "WEBP" },
                    },
                ],
            },
            {
                title: "PNG encoding",
                note: "Lossless. Compression changes save time and file size, never the pixels.",
                noteLayout: "stacked",
                visible: (values) => imageFormat(values.image_format) === "png",
                fields: [{
                    name: "png_compress_level", label: "PNG compression", kind: "number",
                    min: 0, max: 9, step: 1, commitOnInput: true,
                }],
            },
            {
                title: "JPEG encoding",
                note: "RGB 4:4:4 with Civitai EXIF. Use PNG or WebP when workflow round-trip matters.",
                noteLayout: "stacked",
                visible: (values) => imageFormat(values.image_format) === "jpeg",
                fields: [{
                    name: "jpeg_quality", label: "JPEG quality", kind: "number",
                    min: 1, max: 100, step: 1, commitOnInput: true,
                }],
            },
            {
                title: "WebP encoding",
                note: "Choose compact lossy output or pixel-perfect lossless output; the slider becomes compression effort in lossless mode.",
                noteLayout: "stacked",
                visible: (values) => imageFormat(values.image_format) === "webp",
                fields: [
                    {
                        name: "webp_lossless", label: "Lossless mode",
                        kind: "compact-toggle", wide: false, span: 2,
                    },
                    {
                        name: "webp_quality", label: "WebP quality / effort", kind: "number",
                        min: 0, max: 100, step: 1, commitOnInput: true,
                    },
                ],
            },
            {
                title: "Generation metadata",
                note: "Optional prompt sockets provide exact runtime text when queued values were generated dynamically.",
                noteLayout: "stacked",
                columns: 2,
                fields: [
                    { name: "save_workflow", label: "Workflow", toggleLabel: "Embed workflow", kind: "compact-toggle", wide: false },
                    { name: "save_parameters", label: "Parameters", toggleLabel: "Embed parameters", kind: "compact-toggle", wide: false },
                    { name: "keep_lora_tags", label: "LoRA tags", toggleLabel: "Keep LoRA tags", kind: "compact-toggle", wide: false },
                    { name: "show_lora_strengths", label: "LoRA strengths", toggleLabel: "Show strengths", kind: "compact-toggle", wide: false },
                ],
            },
        ],
        footer: "Anythingwhatiwant",
    });
    if (!panel) return null;
    state.panel = panel;
    ACTIVE_STATES.add(state);
    state.source = createV3ImageSourcePicker({
        node,
        panel,
        appObject: app,
        inputName: "images",
        label: "Image source",
        automatic: AUTO_IMAGE_SOURCE,
        empty: "No upscaler, refiner, or VAE Decode image",
        onChange() { panel.sync(); },
    });
    sourceHost.replaceChildren(state.source.root);
    enhanceRange(panel, "png_compress_level");
    enhanceRange(panel, "jpeg_quality");
    enhanceRange(panel, "webp_quality");
    exposeSubgraphControls(node, panel);
    panel.layout.invalidate("archive-controls-mounted");
    panel.addDisposeHook(() => {
        if (state.panel === panel) state.panel = null;
        ACTIVE_STATES.delete(state);
    });
    panel.sync();
    return panel;
}


function refreshActivePanels() {
    for (const state of ACTIVE_STATES) state.panel?.sync();
}


function handleSamplerPresentationChange() {
    refreshActivePanels();
}


if (typeof globalThis.addEventListener === "function") {
    globalThis.addEventListener(SAMPLER_PRESENTATION_CHANGE_EVENT, handleSamplerPresentationChange);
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
    onNodeOutputsUpdated(nodeOutputs) {
        restoreGenerationArchiveOutputs(nodeOutputs);
    },
});


export {
    EXTENSION_NAME,
    NODE_ID,
    archiveFileURL,
    candidateLabel,
    encodingSummary,
    executionBadge,
    installPreviewPanel,
    looksLikeSampler,
    parseExecution,
    restoreGenerationArchiveOutputs,
    samplerCandidates,
    stateFor as getGenerationArchiveV3State,
};

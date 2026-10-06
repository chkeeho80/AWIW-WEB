import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { element, installStyleOnce, setNativeWidgetValue } from "../_awiw_core/dom.js";
import {
    createV3PanelNotice,
    createV3PanelSection,
    mountV3Panel,
    refreshV3PanelLifecycle,
    V3_PANEL_UTILITY_ACTION_CLASS,
} from "../_awiw_core/v3_panel.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";
import { AWIW_WIRELESS_RULES, resolveGraphInputOrigin } from "../_awiw_core/wireless_autolink.js";
import {
    currentWirelessSelections,
    setWirelessSelections,
    WIRELESS_SELECTION_CHANGE_EVENT,
    wirelessProviderChoices,
} from "../_awiw_core/wireless_selection.js";
import {
    indexLiveGraph,
    locateLiveNode,
    locatorLeaf,
    subscribeLiveGraphChanges,
} from "../_awiw_core/live_graph.js";
import {
    readV3LastSeed,
    storeV3LastSeed,
    V3_SEED_SOURCE_CHANGE_EVENT,
} from "../_awiw_core/v3_seed.js";


const NODE_ID = "Anythingwhatiwant_PromptGenerator";
const FINALIZER_NODE_ID = "Anythingwhatiwant_PromptGeneratorFinalize";
const EXTENSION_NAME = "Anythingwhatiwant.PromptGenerator";
const STYLE_ID = "anythingwhatiwant-prompt-generator-style";
const OLLAMA_STATUS_ROUTE = "/anythingwhatiwant/prompt-generator/ai/status";
const COPY_STATE_KEY = "awiw_prompt_generator_state";
const STATE_VERSION = 1;
const MAX_STORED_CHARS = 262_144;
const LOCAL_SEED_MAX = 1_125_899_906_842_624;
const COPY_FEEDBACK_DELAY_MS = 1_100;
const COPY_FEEDBACK_TOKEN = Symbol("Anythingwhatiwant.promptGeneratorV3.copyFeedback");
const SERIALIZE_WRAP_FLAG = Symbol.for("Anythingwhatiwant.promptGeneratorV3.serialize.v1");
const CONFIGURE_WRAP_FLAG = Symbol.for("Anythingwhatiwant.promptGeneratorV3.configure.v1");
const QUEUE_PATCH_FLAG = Symbol.for("Anythingwhatiwant.promptGeneratorV3.queueContext.v1");
const NODE_STATES = new WeakMap();
const ACTIVE_STATES = new Set();
const EXECUTION_CONTEXTS = new Map();
const PENDING_QUEUE_CONTEXTS = [];
let latestExecutionContextKey = null;
let anonymousExecutionSequence = 0;
const SOURCE_META = Object.freeze({
    system_prompt: Object.freeze({ label: "System prompt source", empty: "Built-in system prompt" }),
    user_prompt: Object.freeze({ label: "User prompt source", empty: "No user prompt" }),
    seed: Object.freeze({ label: "Seed source", empty: "Local seed" }),
});


registerV3PanelThemeExtension(app);


function isCanonicalNode(node) {
    return String(node?.comfyClass ?? node?.type ?? "") === NODE_ID;
}


function text(value) {
    return String(value ?? "");
}


function bool(value, fallback = false) {
    if (typeof value === "boolean") return value;
    if (value === 1 || value === "1" || value === "true") return true;
    if (value === 0 || value === "0" || value === "false") return false;
    return Boolean(fallback);
}


function number(value, fallback = 0) {
    const result = Number(value);
    return Number.isFinite(result) ? result : fallback;
}


function normalizedSeedMode(value) {
    return text(value).toLowerCase() === "randomize" ? "randomize" : "fixed";
}


function isSeedControlWidget(widget) {
    if (text(widget?.name) === "control_after_generate") return true;
    const values = widget?.options?.values;
    return widget?.options?.canvasOnly === true
        && Array.isArray(values)
        && ["fixed", "increment", "decrement", "randomize"].every((value) => values.includes(value));
}


function seedControlWidget(node) {
    const widgets = Array.isArray(node?.widgets) ? node.widgets : [];
    const seedIndex = widgets.findIndex((widget) => text(widget?.name) === "seed_value");
    if (seedIndex < 0) return null;
    for (let index = seedIndex + 1; index < widgets.length; index += 1) {
        const candidate = widgets[index];
        if (candidate?.name === "awiw_v3_panel") break;
        if (isSeedControlWidget(candidate)) return candidate;
    }
    return null;
}


async function copyTextWithFallback(value) {
    const copyValue = text(value);
    if (!copyValue) return false;
    const clipboard = globalThis.navigator?.clipboard;
    if (typeof clipboard?.writeText === "function") {
        try {
            await clipboard.writeText(copyValue);
            return true;
        } catch { /* Chromium may deny clipboard permission. */ }
    }
    const documentRef = globalThis.document;
    if (!documentRef?.body || typeof documentRef.createElement !== "function"
        || typeof documentRef.execCommand !== "function") return false;
    const textarea = documentRef.createElement("textarea");
    textarea.value = copyValue;
    textarea.readOnly = true;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    documentRef.body.appendChild?.(textarea);
    try {
        textarea.focus?.();
        textarea.select?.();
        return documentRef.execCommand("copy") === true;
    } catch {
        return false;
    } finally {
        textarea.remove?.();
        if (Array.isArray(documentRef.body.children)) {
            const index = documentRef.body.children.indexOf(textarea);
            if (index >= 0) documentRef.body.children.splice(index, 1);
        }
    }
}


async function copyWithFeedback(button, value) {
    if (!button || button.disabled) return false;
    const token = number(button[COPY_FEEDBACK_TOKEN]) + 1;
    button[COPY_FEEDBACK_TOKEN] = token;
    const copied = await copyTextWithFallback(value);
    if (button.isConnected === false || button[COPY_FEEDBACK_TOKEN] !== token) return copied;
    const feedback = copied ? "COPIED" : "FAILED";
    button.textContent = feedback;
    button.dataset.copyState = copied ? "copied" : "failed";
    const timeout = globalThis.setTimeout?.(() => {
        if (
            button.isConnected === false
            || button[COPY_FEEDBACK_TOKEN] !== token
            || button.textContent !== feedback
        ) return;
        button.textContent = "COPY";
        delete button.dataset.copyState;
    }, COPY_FEEDBACK_DELAY_MS);
    timeout?.unref?.();
    return copied;
}


function resetCopyFeedback(button) {
    if (!button) return;
    button[COPY_FEEDBACK_TOKEN] = number(button[COPY_FEEDBACK_TOKEN]) + 1;
    button.textContent = "COPY";
    delete button.dataset.copyState;
}


function first(output, name, fallback = undefined) {
    const source = output?.ui && typeof output.ui === "object" ? output.ui : output;
    const value = source?.[name];
    if (Array.isArray(value)) return value.length ? value[0] : fallback;
    return value === undefined ? fallback : value;
}


function widgetValue(node, name) {
    return (node?.widgets ?? []).find((widget) => widget?.name === name)?.value;
}


function sourceLabel(record, fallback = "Source") {
    if (!record?.node) return fallback;
    const title = text(record.node.title).trim() || fallback;
    return `${title} · #${text(record.locator ?? record.node.id ?? "?")}`;
}


function hasInputLink(node, inputName) {
    const input = (node?.inputs ?? []).find((candidate) => candidate?.name === inputName);
    return input?.link !== null && input?.link !== undefined;
}


function linkedSource(node, inputName) {
    const origin = resolveGraphInputOrigin(node, inputName);
    if (!origin?.node) return null;
    return {
        node: origin.node,
        locator: locateLiveNode(origin.node, app)?.locator ?? origin.node.id,
    };
}


function sameSelection(selection, record) {
    if (!selection || !record?.node) return false;
    const locator = text(selection.source_locator);
    if (locator) return locator === text(record.locator);
    return text(selection.source_id) === text(record.node.id);
}


function sourceRuleForRecord(record, rules) {
    return (rules ?? []).find((rule) => text(rule?.classType) === text(record?.type)) ?? null;
}


function liveNodeDependsOn(targetNode, sourceNode) {
    if (!targetNode || !sourceNode || targetNode === sourceNode) return false;
    const pending = [targetNode];
    const visited = new Set();
    while (pending.length) {
        const current = pending.pop();
        if (!current || visited.has(current)) continue;
        visited.add(current);
        for (const input of current.inputs ?? []) {
            const origin = resolveGraphInputOrigin(current, input?.name);
            if (!origin?.node) continue;
            if (origin.node === sourceNode) return true;
            pending.push(origin.node);
        }
    }
    return false;
}


function liveNodeHasCycle(node) {
    if (!node) return false;
    const pending = [];
    const visited = new Set();
    for (const input of node.inputs ?? []) {
        const origin = resolveGraphInputOrigin(node, input?.name);
        if (origin?.node) pending.push(origin.node);
    }
    while (pending.length) {
        const current = pending.pop();
        if (current === node) return true;
        if (!current || visited.has(current)) continue;
        visited.add(current);
        for (const input of current.inputs ?? []) {
            const origin = resolveGraphInputOrigin(current, input?.name);
            if (origin?.node) pending.push(origin.node);
        }
    }
    return false;
}


function terminalAutoCandidates(records, rules) {
    const candidates = [...(records ?? [])];
    const groups = new Map();
    for (const record of candidates) {
        const terminalGroup = text(sourceRuleForRecord(record, rules)?.autoTerminalGroup).trim();
        if (!terminalGroup) continue;
        const groupKey = `${terminalGroup}\u0000${text(record?.scope)}`;
        if (!groups.has(groupKey)) groups.set(groupKey, []);
        groups.get(groupKey).push(record);
    }
    const removed = new Set();
    for (const groupRecords of groups.values()) {
        if (groupRecords.some((record) => liveNodeHasCycle(record.node))) continue;
        const terminals = groupRecords.filter((candidate) => !groupRecords.some((other) => (
            other !== candidate && liveNodeDependsOn(other.node, candidate.node)
        )));
        // A malformed cycle must remain visibly ambiguous instead of silently
        // erasing every source from AUTO discovery.
        if (!terminals.length) continue;
        const terminalSet = new Set(terminals);
        for (const record of groupRecords) {
            if (!terminalSet.has(record)) removed.add(record);
        }
    }
    return candidates.filter((record) => !removed.has(record));
}


function sourceState(node, inputName) {
    if (hasInputLink(node, inputName)) {
        const record = linkedSource(node, inputName);
        return { kind: "linked", record, records: [], count: 1 };
    }
    const rules = AWIW_WIRELESS_RULES[NODE_ID]?.[inputName] ?? [];
    const records = wirelessProviderChoices(node, rules, app)
        .filter((record) => !liveNodeDependsOn(record.node, node));
    const selection = currentWirelessSelections(node, app)?.[inputName];
    const selected = records.find((record) => sameSelection(selection, record)) ?? null;
    if (selected) return { kind: "selected", record: selected, records, count: 1 };
    if (selection) return { kind: "missing-selection", record: null, records, count: 0, selection };
    if (!records.length) return { kind: "local", record: null, records, count: 0 };
    const tier = Math.min(...records.map((record) => Number(record?.tier ?? 0)));
    const tierRecords = records.filter((record) => Number(record?.tier ?? 0) === tier);
    const candidates = terminalAutoCandidates(tierRecords, rules);
    if (!candidates.length) return { kind: "local", record: null, records, count: 0 };
    if (candidates.length === 1) {
        return { kind: "auto", record: candidates[0], records, count: 1 };
    }
    return { kind: "ambiguous", record: null, records, candidates, count: candidates.length };
}


function sourceMode(source) {
    return ({
        linked: "WIRED",
        selected: "SELECTED",
        auto: "AUTO",
        ambiguous: "CHOOSE",
        "missing-selection": "SELECTED",
        local: "LOCAL",
    })[source?.kind] ?? "LOCAL";
}


function sourceIdentity(inputName, source) {
    if (source?.record) return sourceLabel(source.record, SOURCE_META[inputName]?.label);
    if (source?.kind === "ambiguous") return `${source.count} available sources`;
    if (source?.kind === "missing-selection") return "Saved source unavailable";
    return SOURCE_META[inputName]?.empty ?? "No source";
}


function deterministicValueSignature(value) {
    let serialized;
    if (typeof value === "string") serialized = value;
    else {
        try { serialized = JSON.stringify(value); } catch { serialized = text(value); }
    }
    serialized = text(serialized);
    if (serialized.length <= 96) return serialized;
    let hash = 0x811c9dc5;
    for (let index = 0; index < serialized.length; index += 1) {
        hash ^= serialized.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193);
    }
    return `${serialized.length}:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}


function sourceWidgetSignature(inputName, sourceNode) {
    if (inputName === "user_prompt") {
        const pending = [sourceNode];
        const visited = new Set();
        const nodes = [];
        while (pending.length) {
            const current = pending.pop();
            if (!current || visited.has(current)) continue;
            visited.add(current);
            const locator = text(locateLiveNode(current, app)?.locator ?? current.id);
            const widgets = (Array.isArray(current.widgets) ? current.widgets : [])
                .filter((widget) => text(widget?.name) && text(widget?.name) !== "awiw_v3_panel")
                .map((widget, index) => ({
                    index,
                    name: text(widget.name),
                    value: deterministicValueSignature(widget.value),
                }));
            nodes.push({
                locator,
                type: text(current.comfyClass ?? current.type),
                widgets,
            });
            for (const input of current.inputs ?? []) {
                const origin = resolveGraphInputOrigin(current, input?.name);
                if (origin?.node) pending.push(origin.node);
            }
        }
        return nodes.sort((left, right) => left.locator.localeCompare(right.locator));
    }
    const names = ({
        system_prompt: ["prompt_name", "prompt_content", "prompt_revision"],
        seed: ["mode", "seed", "seed_value"],
    })[inputName] ?? [];
    const widgets = Array.isArray(sourceNode?.widgets) ? sourceNode.widgets : [];
    const values = {};
    for (const name of names) {
        const matching = widgets.filter((widget) => text(widget?.name) === name);
        if (!matching.length) continue;
        values[name] = matching.length === 1
            ? deterministicValueSignature(matching[0]?.value)
            : matching.map((widget) => deterministicValueSignature(widget?.value));
    }
    return values;
}


function sourceSignature(node, inputName) {
    const source = sourceState(node, inputName);
    const locator = source?.record
        ? text(source.record.locator ?? source.record.node?.id)
        : "";
    const candidates = (source?.kind === "ambiguous" ? (source?.candidates ?? []) : [])
        .map((record) => text(record?.locator ?? record?.node?.id))
        .filter(Boolean)
        .sort();
    return {
        kind: source?.kind ?? "local",
        locator,
        values: source?.record ? sourceWidgetSignature(inputName, source.record.node) : {},
        candidates,
    };
}


function seedStateSignature(node) {
    const signature = sourceSignature(node, "seed");
    if (signature.kind === "local") {
        const mode = normalizedSeedMode(seedControlWidget(node)?.value);
        signature.mode = mode;
        if (mode === "fixed") signature.value = number(widgetValue(node, "seed_value"));
    }
    return signature;
}


function seedSnapshotSignature(node) {
    return JSON.stringify(seedStateSignature(node));
}


function executionSignature(node) {
    const read = (name) => widgetValue(node, name);
    const mode = text(read("mode") || "generate");
    const provider = text(read("provider") || "builtin");
    const cleanupEnabled = bool(read("cleanup_output"));
    const values = { mode, cleanup_output: cleanupEnabled };
    if (cleanupEnabled) {
        for (const name of [
            "replacement_rules", "match_case", "whole_words", "sort_longest",
            "newline_mode", "normalize_spaces", "clean_commas", "remove_invisible",
            "unicode_form", "trim_edges",
        ]) values[name] = read(name);
    }
    if (mode !== "direct") {
        Object.assign(values, {
            provider,
            max_length: read("max_length"),
            sampling_enabled: bool(read("sampling_enabled")),
            thinking: bool(read("thinking")),
            strip_reasoning: bool(read("strip_reasoning")),
            trim_output: bool(read("trim_output")),
        });
        if (bool(read("sampling_enabled"))) {
            for (const name of [
                "temperature", "top_k", "top_p", "min_p",
                "repetition_penalty", "presence_penalty",
            ]) values[name] = read(name);
        }
        if (provider === "ollama") {
            values.ollama_model = read("ollama_model");
        } else {
            values.clip_name = read("clip_name");
            values.clip_type = read("clip_type");
            values.device = read("device");
            values.use_default_template = bool(read("use_default_template"));
        }
    }
    const sources = mode === "direct"
        ? {
            user_prompt: sourceSignature(node, "user_prompt"),
        }
        : {
            system_prompt: sourceSignature(node, "system_prompt"),
            user_prompt: sourceSignature(node, "user_prompt"),
            seed: seedStateSignature(node),
        };
    return JSON.stringify({
        values,
        sources,
    });
}


function boundedStoredText(value) {
    const characters = Array.from(text(value));
    if (characters.length <= MAX_STORED_CHARS) return characters.join("");
    return `${characters.slice(0, MAX_STORED_CHARS - 1).join("")}…`;
}


function storedExecution(execution) {
    if (!execution) return null;
    const { signature, stale, ...value } = execution;
    const sourceValue = text(value.value ?? value.preview);
    const sourcePreview = text(value.preview ?? value.value);
    const valueLength = Array.from(sourceValue).length;
    const previewLength = Array.from(sourcePreview).length;
    return {
        ...value,
        value: boundedStoredText(sourceValue),
        preview: boundedStoredText(sourcePreview),
        truncated: bool(value.truncated)
            || valueLength > MAX_STORED_CHARS
            || previewLength > MAX_STORED_CHARS,
        signature: text(signature),
        stale: bool(stale),
    };
}


function snapshotPromptGeneratorState(node) {
    const state = NODE_STATES.get(node);
    const previous = node?.[COPY_STATE_KEY];
    const snapshot = {
        version: STATE_VERSION,
        last_execution: storedExecution(state?.execution),
    };
    if (previous?.layout && typeof previous.layout === "object") {
        snapshot.layout = previous.layout;
    }
    return snapshot;
}


function persistPromptGeneratorState(state) {
    if (!state?.node) return;
    state.node[COPY_STATE_KEY] = snapshotPromptGeneratorState(state.node);
    state.node.graph?.change?.();
}


function restorePromptGeneratorState(node, serializedNode) {
    const stored = serializedNode?.[COPY_STATE_KEY];
    if (!stored || stored.version !== STATE_VERSION || typeof stored !== "object") return false;
    const execution = normalizeExecutionState(stored.last_execution);
    node[COPY_STATE_KEY] = {
        version: STATE_VERSION,
        last_execution: storedExecution(execution),
        ...(stored.layout && typeof stored.layout === "object" ? { layout: stored.layout } : {}),
    };
    const state = NODE_STATES.get(node);
    if (state) {
        state.execution = execution;
        state.phase = execution
            ? (execution.stale ? "stale" : execution.fallback ? "fallback" : execution.status === "direct" ? "bypass" : "generated")
            : "ready";
        state.panel?.sync();
    }
    return true;
}


function installCopyStateHooks(nodeType, nodeData) {
    if (nodeData?.name !== NODE_ID || !nodeType?.prototype) return;
    const prototype = nodeType.prototype;
    if (!prototype[SERIALIZE_WRAP_FLAG]) {
        const previous = prototype.onSerialize;
        prototype.onSerialize = function (serializedNode, ...args) {
            const result = previous?.call(this, serializedNode, ...args);
            if (serializedNode && typeof serializedNode === "object") {
                serializedNode[COPY_STATE_KEY] = snapshotPromptGeneratorState(this);
            }
            return result;
        };
        prototype[SERIALIZE_WRAP_FLAG] = true;
    }
    if (!prototype[CONFIGURE_WRAP_FLAG]) {
        const previous = prototype.onConfigure;
        prototype.onConfigure = function (serializedNode, ...args) {
            const result = previous?.call(this, serializedNode, ...args);
            restorePromptGeneratorState(this, serializedNode);
            return result;
        };
        prototype[CONFIGURE_WRAP_FLAG] = true;
    }
}


function refreshExecutionStaleness(state) {
    const execution = state?.execution;
    if (!execution || execution.stale) return Boolean(execution?.stale);
    const signature = executionSignature(state.node);
    if (!execution.signature) {
        execution.signature = signature;
        state.node[COPY_STATE_KEY] = snapshotPromptGeneratorState(state.node);
        return false;
    }
    if (execution.signature === signature) return false;
    execution.stale = true;
    if (!["queued", "generating"].includes(state.phase)) state.phase = "stale";
    persistPromptGeneratorState(state);
    return true;
}


function normalizeExecutionState(value, { signature = "" } = {}) {
    if (!value || typeof value !== "object") return null;
    if (value.value === undefined && value.preview === undefined) return null;
    const outputValue = text(value.value ?? value.preview);
    const preview = text(value.preview ?? value.value);
    return {
        value: outputValue || preview,
        preview: preview || outputValue,
        status: text(value.status || "generated").toLowerCase(),
        length: number(value.length, [...(outputValue || preview)].length),
        seed: text(value.seed),
        seedSource: text(value.seedSource ?? value.seed_source ?? "local"),
        fallback: bool(value.fallback),
        reasoningRemoved: bool(value.reasoningRemoved ?? value.reasoning_removed),
        cleanupEnabled: bool(value.cleanupEnabled ?? value.cleanup_enabled),
        cleanupBefore: number(value.cleanupBefore ?? value.cleanup_before),
        cleanupAfter: number(value.cleanupAfter ?? value.cleanup_after),
        cleanupChanged: bool(value.cleanupChanged ?? value.cleanup_changed),
        cleanupReplacements: number(value.cleanupReplacements ?? value.cleanup_replacements),
        cleanupInvisibleRemoved: number(value.cleanupInvisibleRemoved ?? value.cleanup_invisible_removed),
        cleanupRules: number(value.cleanupRules ?? value.cleanup_rules),
        defaultSystemUsed: bool(value.defaultSystemUsed ?? value.default_system_used),
        truncated: bool(value.truncated),
        signature: text(value.signature || signature),
        stale: bool(value.stale),
    };
}


function parseExecution(output) {
    const value = first(output, "prompt_generator_value", null);
    const preview = first(output, "prompt_generator_preview", null);
    if (value === null && preview === null) return null;
    return normalizeExecutionState({
        value: text(value ?? preview),
        preview: text(preview ?? value),
        status: text(first(output, "prompt_generator_status", "generated")).toLowerCase(),
        length: number(first(output, "prompt_generator_length", [...text(value ?? preview)].length)),
        seed: text(first(output, "prompt_generator_seed", "")),
        seedSource: text(first(output, "prompt_generator_seed_source", "local")),
        fallback: bool(first(output, "prompt_generator_fallback", false)),
        reasoningRemoved: bool(first(output, "prompt_generator_reasoning_removed", false)),
        cleanupEnabled: bool(first(output, "prompt_generator_cleanup_enabled", false)),
        cleanupChanged: bool(first(output, "prompt_generator_cleanup_changed", false)),
        cleanupBefore: number(first(output, "prompt_generator_cleanup_before", 0)),
        cleanupAfter: number(first(output, "prompt_generator_cleanup_after", 0)),
        cleanupReplacements: number(first(output, "prompt_generator_cleanup_replacements", 0)),
        cleanupInvisibleRemoved: number(first(output, "prompt_generator_cleanup_invisible_removed", 0)),
        cleanupRules: number(first(output, "prompt_generator_cleanup_rules", 0)),
        defaultSystemUsed: bool(first(output, "prompt_generator_default_system_used", false)),
    });
}


function eventReferences(event) {
    const detail = event?.detail;
    return [detail?.display_node, detail?.node]
        .filter((value) => value !== null && value !== undefined);
}


function eventMatchesNode(event, node) {
    const locator = text(locateLiveNode(node, app)?.locator);
    const id = text(node?.id);
    return eventReferences(event).some((reference) => {
        if (reference === node) return true;
        const value = text(reference && typeof reference === "object" ? reference.id : reference);
        return Boolean(value && (value === locator || value === id));
    });
}


function stateForEvent(event) {
    const matches = [...ACTIVE_STATES].filter((state) => (
        state.panel && !state.panel.disposed && eventMatchesNode(event, state.node)
    ));
    return matches.length === 1 ? matches[0] : null;
}


function executionPromptId(event) {
    const detail = event?.detail;
    if (!detail || typeof detail !== "object") return null;
    const value = detail.prompt_id ?? detail.promptId ?? detail.prompt?.id;
    return value === null || value === undefined ? null : text(value);
}


function executionContextKey(promptId) {
    return promptId === null ? null : `prompt:${promptId}`;
}


function buildExecutionContext(graph = app.graph ?? null, includedLocators = null) {
    const rootGraph = graph?.rootGraph ?? graph;
    const states = new Map();
    const statesByLeaf = new Map();
    for (const record of indexLiveGraph(rootGraph)) {
        const state = NODE_STATES.get(record.node);
        if (!state || state.panel?.disposed || !ACTIVE_STATES.has(state)) continue;
        states.set(text(record.locator), state);
        const leaf = locatorLeaf(record.locator);
        const matches = statesByLeaf.get(leaf) ?? [];
        if (!matches.includes(state)) matches.push(state);
        statesByLeaf.set(leaf, matches);
    }
    if (!states.size) {
        for (const state of ACTIVE_STATES) {
            if (state.panel?.disposed || (graph && state.node.graph !== graph)) continue;
            const locator = text(state.node.id);
            states.set(locator, state);
            statesByLeaf.set(locatorLeaf(locator), [state]);
        }
    }
    if (includedLocators instanceof Set) {
        for (const locator of [...states.keys()]) {
            if (!includedLocators.has(locator)) states.delete(locator);
        }
        statesByLeaf.clear();
        for (const [locator, state] of states) {
            const leaf = locatorLeaf(locator);
            const matches = statesByLeaf.get(leaf) ?? [];
            if (!matches.includes(state)) matches.push(state);
            statesByLeaf.set(leaf, matches);
        }
    }
    return { graph, rootGraph, states, statesByLeaf, promptId: null, key: null };
}


function includedPromptGeneratorLocators(queueArgs) {
    const prompt = queueArgs.find((candidate) => (
        candidate && typeof candidate === "object" && Object.hasOwn(candidate, "output")
    ));
    if (!prompt || !prompt.output || typeof prompt.output !== "object") return null;
    const locators = new Set();
    for (const [locator, apiNode] of Object.entries(prompt.output)) {
        if (text(apiNode?.class_type ?? apiNode?.type) === NODE_ID) locators.add(text(locator));
    }
    return locators;
}


function bindExecutionContext(context, promptId) {
    const key = executionContextKey(promptId) ?? `anonymous:${++anonymousExecutionSequence}`;
    context.key = key;
    context.promptId = promptId;
    EXECUTION_CONTEXTS.set(key, context);
    latestExecutionContextKey = key;
    return context;
}


function executionContextForEvent(event) {
    const promptId = executionPromptId(event);
    if (promptId !== null) return EXECUTION_CONTEXTS.get(executionContextKey(promptId)) ?? null;
    return latestExecutionContextKey ? (EXECUTION_CONTEXTS.get(latestExecutionContextKey) ?? null) : null;
}


function markContextQueued(context) {
    for (const state of new Set(context?.states?.values?.() ?? [])) {
        if (!state.panel || state.panel.disposed) continue;
        state.phase = "queued";
        state.panel.sync();
    }
}


function removePendingContext(context) {
    const index = PENDING_QUEUE_CONTEXTS.indexOf(context);
    if (index >= 0) PENDING_QUEUE_CONTEXTS.splice(index, 1);
}


function installQueueContextCapture() {
    if (api?.[QUEUE_PATCH_FLAG] || typeof api?.queuePrompt !== "function") return false;
    const previous = api.queuePrompt;
    api.queuePrompt = async function (...args) {
        const context = buildExecutionContext(
            app.graph ?? null,
            includedPromptGeneratorLocators(args),
        );
        PENDING_QUEUE_CONTEXTS.push(context);
        markContextQueued(context);
        try {
            const result = await previous.apply(this, args);
            const value = result?.prompt_id ?? result?.promptId ?? null;
            const promptId = value === null || value === undefined ? null : text(value);
            if (promptId !== null && !context.key) bindExecutionContext(context, promptId);
            return result;
        } catch (error) {
            for (const state of new Set(context.states.values())) {
                if (state.phase === "queued") {
                    state.phase = "error";
                    state.lifecycleMessage = text(error?.message || "Queue failed");
                    state.panel?.sync();
                }
            }
            throw error;
        } finally {
            removePendingContext(context);
        }
    };
    Object.defineProperty(api, QUEUE_PATCH_FLAG, { value: true });
    return true;
}


function captureExecutionContext(event) {
    const promptId = executionPromptId(event);
    const existing = promptId !== null
        ? EXECUTION_CONTEXTS.get(executionContextKey(promptId))
        : null;
    const context = existing ?? PENDING_QUEUE_CONTEXTS.shift() ?? buildExecutionContext(app.graph ?? null);
    if (!context.key) bindExecutionContext(context, promptId);
    latestExecutionContextKey = context.key;
    markContextQueued(context);
}


function stateForExecutionEvent(event) {
    const detail = event?.detail;
    const references = [detail?.display_node, detail?.node];
    if (["string", "number"].includes(typeof detail)) references.push(detail);
    const context = executionContextForEvent(event);
    const scoped = Boolean(context) || executionPromptId(event) !== null || latestExecutionContextKey !== null;
    for (const reference of references) {
        if (reference === null || reference === undefined) continue;
        if (reference && typeof reference === "object") {
            const exact = [...(context?.states?.values?.() ?? [])].find((state) => state.node === reference);
            if (exact) return exact;
        }
        const locator = text(reference && typeof reference === "object" ? reference.id : reference);
        if (locator.includes(":")) {
            const direct = context?.states?.get(locator);
            if (direct) return direct;
        }
        const leafMatches = context?.statesByLeaf?.get(locatorLeaf(locator)) ?? [];
        if (leafMatches.length === 1) return leafMatches[0];
        if (!scoped) {
            const fallback = stateForEvent({ detail: { node: reference } });
            if (fallback) return fallback;
        }
    }
    return null;
}


function stateForParentLocator(parentLocator, event) {
    const locator = text(parentLocator).trim();
    if (!locator) return null;
    const context = executionContextForEvent(event);
    if (locator.includes(":")) {
        const direct = context?.states?.get(locator);
        if (direct) return direct;
    }
    const leafMatches = context?.statesByLeaf?.get(locatorLeaf(locator)) ?? [];
    if (leafMatches.length === 1) return leafMatches[0];
    if (context || executionPromptId(event) !== null || latestExecutionContextKey !== null) return null;
    const matches = [...ACTIVE_STATES].filter((state) => {
        if (!state.panel || state.panel.disposed) return false;
        const liveLocator = text(locateLiveNode(state.node, app)?.locator ?? state.node?.id);
        return liveLocator === locator;
    });
    return matches.length === 1 ? matches[0] : null;
}


function releaseExecutionContext(event) {
    const promptId = executionPromptId(event);
    if (promptId === null) {
        EXECUTION_CONTEXTS.clear();
        latestExecutionContextKey = null;
        return;
    }
    const key = executionContextKey(promptId);
    EXECUTION_CONTEXTS.delete(key);
    if (latestExecutionContextKey === key) {
        latestExecutionContextKey = [...EXECUTION_CONTEXTS.keys()].at(-1) ?? null;
    }
}


function finishExecutionContext(event, phase) {
    const context = executionContextForEvent(event);
    const states = context
        ? new Set(context.states.values())
        : new Set([...ACTIVE_STATES].filter((state) => ["queued", "generating"].includes(state.phase)));
    for (const state of states) {
        if (!state.panel || state.panel.disposed || !["queued", "generating"].includes(state.phase)) continue;
        if (phase === "success" && state.execution && !state.execution.stale) {
            state.phase = state.execution.fallback
                ? "fallback"
                : state.execution.status === "direct" ? "bypass" : "generated";
        } else {
            state.phase = phase;
        }
        state.lifecycleMessage = phase === "error"
            ? text(event?.detail?.exception_message ?? event?.detail?.error ?? "Execution failed")
            : phase === "interrupted" ? "Execution interrupted" : "";
        state.panel.sync();
    }
    releaseExecutionContext(event);
}


function installStyles() {
    installStyleOnce(STYLE_ID, `
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] {
            --pg-accent: var(--awiw-v3-accent);
            --pg-text: var(--awiw-v3-text);
            --pg-muted: var(--awiw-v3-muted);
            --pg-border: var(--awiw-v3-border-subtle);
            --pg-field: var(--awiw-v3-control);
            container-type:inline-size;
            font-size:var(--awiw-v3-font-body);
            line-height:1.35;
        }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] > .awiw-v3-panel__content {
            padding:11px;
            gap:7px;
        }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-dom-panel-header {
            min-height:28px;
            margin:0;
            padding:0;
        }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-v3-panel__primary {
            display:block;
            height:30px;
            padding:3px;
            border:1px solid var(--awiw-v3-border-subtle);
            border-radius:9px;
            background:var(--awiw-v3-surface-recessed);
        }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-v3-panel__primary-fields,
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-v3-panel__primary-fields > .awiw-v3-panel__field,
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-v3-panel__primary .awiw-v3-panel__segments {
            width:100%;
            height:100%;
            gap:3px;
        }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-v3-panel__primary .awiw-v3-panel__segments button {
            min-height:22px;
            height:22px;
            padding:0 6px;
            border:0;
            border-radius:6px;
            background:transparent;
            box-shadow:none;
            font-size:9px;
            font-weight:760;
            letter-spacing:.08em;
        }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-v3-panel__primary .awiw-v3-panel__segments button.is-active {
            color:var(--awiw-v3-text);
            background:color-mix(in srgb,var(--awiw-v3-accent) 20%,var(--awiw-v3-selected));
            box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--awiw-v3-accent) 18%,transparent);
        }
        .awiw-pg-v3-quick {
            display:grid;
            grid-template-columns:auto minmax(0,1fr) auto auto;
            align-items:center;
            width:100%;
            height:30px;
            min-width:0;
            padding:0 9px;
            gap:6px;
            border:1px solid var(--awiw-v3-border-subtle);
            border-radius:8px;
            background:var(--awiw-v3-surface-recessed);
            box-shadow:none;
        }
        .awiw-pg-v3-quick__head { display:contents; }
        .awiw-pg-v3-quick__label {
            grid-column:1;
            color:var(--awiw-v3-accent);
            font-size:var(--awiw-v3-font-label);
            font-weight:780;
            letter-spacing:.08em;
        }
        .awiw-pg-v3-quick__source {
            min-width:max-content;
            height:22px;
            padding:0 6px;
            display:inline-flex;
            align-items:center;
            justify-content:center;
            overflow:visible;
            border:1px solid var(--awiw-v3-border-subtle);
            border-radius:6px;
            color:var(--awiw-v3-muted);
            background:color-mix(in srgb,var(--awiw-v3-control) 46%,transparent);
            font-size:7.5px;
            font-weight:780;
            letter-spacing:.045em;
            text-overflow:clip;
            white-space:nowrap;
        }
        .awiw-pg-v3-quick__source--system { grid-column:3; }
        .awiw-pg-v3-quick__source--user { grid-column:4; min-width:max-content; }
        .awiw-pg-v3-quick__source[data-state="linked"],
        .awiw-pg-v3-quick__source[data-state="selected"],
        .awiw-pg-v3-quick__source[data-state="auto"] { color:var(--awiw-v3-accent); }
        .awiw-pg-v3-quick__source[data-state="ambiguous"] { color:var(--awiw-v3-warning); }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-pg-v3-quick select {
            grid-column:2;
            grid-row:1;
            width:100%;
            min-width:0;
            height:24px !important;
            padding:0 5px !important;
            overflow:hidden;
            border:0 !important;
            border-radius:5px !important;
            background:color-mix(in srgb,var(--awiw-v3-control) 58%,transparent) !important;
            box-shadow:none !important;
            font-size:var(--awiw-v3-font-control);
            font-weight:580;
            text-overflow:ellipsis;
            white-space:nowrap;
        }
        .awiw-pg-v3-quick select:disabled {
            color:var(--awiw-v3-disabled-text);
            background:var(--awiw-v3-readonly-surface) !important;
            opacity:.7;
            cursor:not-allowed;
        }
        .awiw-pg-v3-result {
            position:relative;
            display:flex;
            flex-direction:column;
            min-width:0;
            min-height:56px;
            padding:7px 9px;
            overflow:hidden;
            border:1px solid var(--awiw-v3-border-subtle);
            border-radius:9px;
            color:var(--awiw-v3-text);
            background:linear-gradient(145deg,var(--awiw-v3-surface-recessed),var(--awiw-v3-surface-raised));
            box-shadow:none;
        }
        .awiw-pg-v3-result__head,.awiw-pg-v3-result__label-group,
        .awiw-pg-v3-ollama-head,.awiw-pg-v3-seed__head,.awiw-pg-v3-seed__summary,
        .awiw-pg-v3-seed__editor { display:flex; align-items:center; min-width:0; }
        .awiw-pg-v3-result__head {
            min-height:var(--awiw-v3-control-height-utility);
            justify-content:space-between;
            gap:8px;
        }
        .awiw-pg-v3-result__label-group { flex:1 1 auto; min-width:0; gap:6px; }
        .awiw-pg-v3-result__label {
            min-width:0; overflow:hidden; color:var(--awiw-v3-accent);
            font-size:var(--awiw-v3-font-label); font-weight:790; letter-spacing:.075em;
            text-overflow:ellipsis; white-space:nowrap;
        }
        .awiw-pg-v3-result__actions {
            display:flex; flex:0 1 62%; align-items:center; justify-content:flex-end;
            min-width:0; max-width:62%; gap:6px;
        }
        .awiw-pg-v3-result__length { min-width:0; overflow:hidden; color:var(--awiw-v3-faint); font-size:var(--awiw-v3-font-meta);
            text-overflow:ellipsis; white-space:nowrap; }
        .awiw-pg-v3-result__status {
            flex:0 0 auto;
            padding:2px 5px;
            border-radius:999px;
            color:var(--awiw-v3-accent);
            background:var(--awiw-v3-accent-soft);
            font-size:7px;
            font-weight:780;
            letter-spacing:.055em;
            white-space:nowrap;
        }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-pg-v3-seed button:not(.awiw-v3-panel__action--utility) {
            appearance:none; border:1px solid var(--awiw-v3-border-control); border-radius:7px;
            padding:0 6px; color:var(--awiw-v3-muted); background:var(--awiw-v3-control);
            font:inherit; font-size:7px; font-weight:800; letter-spacing:.055em; cursor:pointer;
        }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-pg-v3-result button:disabled,
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-pg-v3-ollama button:disabled,
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-pg-v3-seed button:disabled {
            color:var(--awiw-v3-disabled-text); background:var(--awiw-v3-readonly-surface);
            opacity:.58; cursor:not-allowed;
        }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-pg-v3-result textarea {
            flex:1 1 auto; width:100%; min-height:0; resize:none; margin-top:3px; padding:0;
            border:0; border-radius:0; outline:none; box-shadow:none;
            color:var(--awiw-v3-readonly-text); background:transparent;
            font:10.2px/1.28 Inter,ui-sans-serif,system-ui,sans-serif; user-select:text;
        }
        .awiw-pg-v3-cleanup-section .awiw-v3-panel__section-head { align-items:center; }
        .awiw-pg-v3-cleanup-section .awiw-v3-panel__section-note { display:none; }
        .awiw-pg-v3-cleanup-section .awiw-v3-panel__section-head > .awiw-v3-panel__field {
            flex:0 0 104px; width:104px; margin-left:auto; }
        .awiw-pg-v3-ollama {
            display:grid;
            grid-column:1 / -1;
            grid-template-columns:minmax(0,1fr) auto;
            align-items:center;
            width:100%;
            min-width:0;
            box-sizing:border-box;
            gap:5px 6px;
        }
        .awiw-pg-v3-ollama-head { display:contents; }
        .awiw-pg-v3-ollama select { grid-column:1; grid-row:1; width:100%; min-width:0; }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-pg-v3-ollama button {
            grid-column:2; grid-row:1;
        }
        .awiw-pg-v3-ollama-status {
            grid-column:1 / -1; grid-row:2; color:var(--awiw-v3-faint);
            font-size:var(--awiw-v3-font-meta);
        }
        .awiw-pg-v3-ollama-status[data-tone="warning"] { color:var(--awiw-v3-warning, #d69b42); }
        .awiw-pg-v3-ollama-status[data-tone="error"] { color:var(--awiw-v3-danger, #d86b6b); }
        .awiw-pg-v3-seed {
            display:grid;
            grid-template-columns:minmax(0,1fr) minmax(150px,1.15fr);
            align-items:stretch;
            gap:7px;
            min-width:0;
        }
        .awiw-pg-v3-seed.is-external { grid-template-columns:minmax(0,1fr); }
        .awiw-pg-v3-seed__status,
        .awiw-pg-v3-seed__editor {
            min-width:0;
            padding:7px 8px;
            border:1px solid var(--awiw-v3-border-subtle);
            border-radius:9px;
            background:var(--awiw-v3-surface-recessed);
        }
        .awiw-pg-v3-seed__status { display:grid; align-content:center; }
        .awiw-pg-v3-seed__head { justify-content:space-between; gap:6px; }
        .awiw-pg-v3-seed__label,.awiw-pg-v3-seed__state,.awiw-pg-v3-seed__editor-label {
            color:var(--awiw-v3-accent); font-size:var(--awiw-v3-font-label); font-weight:780; letter-spacing:.08em; }
        .awiw-pg-v3-seed__state { color:var(--awiw-v3-muted); }
        .awiw-pg-v3-seed__summary { display:grid; margin-top:3px; gap:2px; }
        .awiw-pg-v3-seed__value { min-width:0; overflow:hidden; text-overflow:ellipsis;
            color:var(--awiw-v3-text); font:700 12px/1.2 ui-monospace,SFMono-Regular,Consolas,monospace; }
        .awiw-pg-v3-seed__source { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
            color:var(--awiw-v3-muted); font-size:var(--awiw-v3-font-meta); }
        .awiw-pg-v3-seed__editor {
            display:grid;
            grid-template-columns:minmax(0,1fr) auto;
            align-items:end;
            gap:5px;
        }
        .awiw-pg-v3-seed__field { display:block; min-width:0; }
        .awiw-pg-v3-seed__editor-label { display:block; margin-bottom:4px; }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-pg-v3-seed__editor input {
            width:100%; height:27px !important; min-width:0; padding:0 8px !important;
            font:650 10px/1 ui-monospace,SFMono-Regular,Consolas,monospace;
        }
        .awiw-pg-v3-seed__modes { display:flex; align-items:center; gap:3px; flex:0 0 auto; }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-pg-v3-seed__modes button {
            width:32px; height:27px; min-height:27px; padding:0; font-size:8px;
        }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-pg-v3-seed__modes button.is-active {
            color:var(--awiw-v3-text); border-color:color-mix(in srgb,var(--awiw-v3-accent) 48%,var(--awiw-v3-border-control));
            background:color-mix(in srgb,var(--awiw-v3-accent) 22%,var(--awiw-v3-control));
        }
        .awiw-pg-v3-seed[data-source="ambiguous"] > * { border-color:var(--awiw-v3-warning, #d69b42); }
        .awiw-pg-v3-seed[data-source="linked"] > *,
        .awiw-pg-v3-seed[data-source="auto"] > *,
        .awiw-pg-v3-seed[data-source="selected"] > * { background:var(--awiw-v3-surface-recessed); }

        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-pg-v3-field--sampling > .awiw-v3-panel__compact-toggle {
            width:84px;
        }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-pg-v3-cleanup-section > .awiw-v3-panel__fields {
            grid-template-columns:minmax(0,1.35fr) minmax(0,.65fr);
            align-items:start;
        }
        .awiw-pg-v3-field--replacement-rules { grid-column:1; grid-row:1 / span 2; }
        .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-pg-v3-field--replacement-rules textarea {
            height:82px;
            min-height:82px;
            padding:7px 8px;
            resize:none;
            overflow-y:auto;
            font:9px/1.35 ui-monospace,SFMono-Regular,Consolas,monospace;
            user-select:text;
        }
        .awiw-pg-v3-field--newline { grid-column:2; grid-row:1; }
        .awiw-pg-v3-field--unicode { grid-column:2; grid-row:2; }
        .awiw-pg-v3-field--match-case { grid-column:1; grid-row:3; }
        .awiw-pg-v3-field--whole-words { grid-column:2; grid-row:3; }
        .awiw-pg-v3-field--sort-longest { grid-column:1; grid-row:4; }
        .awiw-pg-v3-field--normalize-spaces { grid-column:2; grid-row:4; }
        .awiw-pg-v3-field--clean-commas { grid-column:1; grid-row:5; }
        .awiw-pg-v3-field--remove-invisible { grid-column:2; grid-row:5; }
        .awiw-pg-v3-field--trim-edges { grid-column:1; grid-row:6; }
        @container (max-width:330px) {
            .awiw-pg-v3-quick {
                grid-template-columns:minmax(0,1fr) auto auto;
                height:auto;
                min-height:30px;
                padding-block:4px;
            }
            .awiw-pg-v3-quick__label { grid-column:1 / -1; grid-row:1; }
            .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-pg-v3-quick select {
                grid-column:1;
                grid-row:2;
            }
            .awiw-pg-v3-quick__source--system { grid-column:2; grid-row:2; }
            .awiw-pg-v3-quick__source--user { grid-column:3; grid-row:2; }
            .awiw-pg-v3-seed { grid-template-columns:minmax(0,1fr); }
            .awiw-pg-v3-cleanup-section .awiw-v3-panel__section-head > .awiw-v3-panel__field {
                flex:1 1 100%;
                width:100%;
                margin-left:0;
            }
            .awiw-v3-panel[data-awiw-v3-identity="prompt-generator"] .awiw-pg-v3-cleanup-section > .awiw-v3-panel__fields {
                grid-template-columns:minmax(0,1fr);
            }
            .awiw-pg-v3-cleanup-section > .awiw-v3-panel__fields > .awiw-v3-panel__field {
                grid-column:1;
                grid-row:auto;
            }
        }
    `);
}


function createResultView(state) {
    const root = element("section", "awiw-pg-v3-result");
    const head = element("div", "awiw-pg-v3-result__head");
    const labelGroup = element("div", "awiw-pg-v3-result__label-group");
    const label = element("span", "awiw-pg-v3-result__label", "OUTPUT PREVIEW");
    const actions = element("div", "awiw-pg-v3-result__actions");
    const status = element("span", "awiw-pg-v3-result__status", "READY");
    const length = element("span", "awiw-pg-v3-result__length", "length —");
    const copy = element("button", V3_PANEL_UTILITY_ACTION_CLASS, "COPY");
    copy.type = "button";
    copy.disabled = true;
    labelGroup.append(label, status);
    actions.append(length, copy);
    head.append(labelGroup, actions);
    const textarea = element("textarea");
    textarea.readOnly = true;
    textarea.placeholder = "Generated prompt appears after execution.";
    textarea.setAttribute?.("aria-label", "Generated prompt result");
    root.append(head, textarea);
    for (const eventName of ["wheel", "pointerdown", "mousedown", "keydown", "contextmenu"]) {
        textarea.addEventListener(eventName, (event) => event.stopPropagation());
    }
    copy.addEventListener("click", () => { void copyWithFeedback(copy, state.execution?.value); });
    return { root, textarea, copy, status, length };
}


function nativeWidgetChoices(node, name) {
    const widget = (node?.widgets ?? []).find((candidate) => text(candidate?.name) === name);
    const raw = typeof widget?.options?.values === "function"
        ? widget.options.values(widget)
        : widget?.options?.values;
    return Array.isArray(raw) ? raw.map((value) => text(value)).filter(Boolean) : [];
}


function compactModelName(value) {
    const leaf = text(value).replace(/\\/gu, "/").split("/").filter(Boolean).at(-1) ?? "";
    return leaf.replace(/\.(?:safetensors|bin|pt|pth)$/iu, "") || "Choose encoder";
}


function clipTypeLabel(value) {
    const normalized = text(value);
    return ({
        stable_diffusion: "Stable Diffusion",
        stable_cascade: "Stable Cascade",
        stable_audio: "Stable Audio",
        flux: "FLUX",
        hunyuan_video: "Hunyuan Video",
        hunyuan_image: "Hunyuan Image",
        mochi: "Mochi",
        ltxv: "LTX Video",
        cosmos: "Cosmos",
        lumina2: "Lumina 2",
        wan: "Wan",
        hidream: "HiDream",
        chroma: "Chroma",
        ace: "ACE",
        omnigen2: "OmniGen 2",
        qwen_image: "Qwen Image",
    })[normalized] ?? normalized.replaceAll("_", " ").replace(/\b\w/gu, (letter) => letter.toUpperCase());
}


function deviceLabel(value) {
    const normalized = text(value);
    return ({ default: "Automatic", cpu: "CPU", gpu: "GPU" })[normalized]
        ?? normalized.toUpperCase();
}


function createQuickEncoderView(state) {
    const root = element("section", "awiw-pg-v3-quick");
    const head = element("div", "awiw-pg-v3-quick__head");
    const label = element("span", "awiw-pg-v3-quick__label", "ENCODER");
    const systemSource = element("span", "awiw-pg-v3-quick__source awiw-pg-v3-quick__source--system", "SYS DEFAULT");
    const userSource = element("span", "awiw-pg-v3-quick__source awiw-pg-v3-quick__source--user", "USER EMPTY");
    systemSource.title = "System prompt source";
    userSource.title = "User prompt source";
    const select = element("select");
    select.setAttribute?.("aria-label", "Active prompt encoder");
    head.append(label, systemSource, userSource);
    root.append(head, select);

    const sync = () => {
        const mode = text(widgetValue(state.node, "mode") || "generate");
        const provider = text(widgetValue(state.node, "provider") || "builtin");
        const direct = mode === "direct";
        const widgetName = provider === "ollama" ? "ollama_model" : "clip_name";
        const current = text(widgetValue(state.node, widgetName)).trim();
        let values = provider === "ollama"
            ? [...state.ollamaModels]
            : nativeWidgetChoices(state.node, "clip_name");
        if (current && !values.includes(current)) values.unshift(current);
        if (direct) values = [""];
        if (!values.length) values.push("");
        select.replaceChildren(...values.map((value) => {
            const option = element("option", "", direct
                ? "Direct mode · BYPASS"
                : value
                    ? (provider === "ollama" ? value : compactModelName(value))
                    : (provider === "ollama" ? "Choose an installed Ollama model" : "Choose an encoder"));
            option.value = value;
            return option;
        }));
        select.value = direct ? "" : current;
        select.disabled = direct
            || (provider === "ollama" && (state.ollamaLoading || !state.ollamaModels.length))
            || (provider !== "ollama" && !nativeWidgetChoices(state.node, "clip_name").length);
        label.textContent = direct ? "BYPASS" : provider === "ollama" ? "OLLAMA" : "ENCODER";
        const systemState = sourceState(state.node, "system_prompt");
        const userState = sourceState(state.node, "user_prompt");
        systemSource.dataset.state = systemState.kind;
        userSource.dataset.state = userState.kind;
        systemSource.textContent = ({
            linked: "SYS LINK",
            selected: "SYS AUTO",
            auto: "SYS AUTO",
            ambiguous: `SYS ${systemState.count}?`,
            local: "SYS DEFAULT",
        })[systemState.kind] ?? "SYS DEFAULT";
        userSource.textContent = ({
            linked: "USER LINK",
            selected: "USER SELECTED",
            auto: "USER AUTO",
            ambiguous: `USER ${userState.count}?`,
            local: "USER EMPTY",
        })[userState.kind] ?? "USER EMPTY";
        systemSource.title = `System prompt · ${sourceMode(systemState)} · ${sourceIdentity("system_prompt", systemState)}`;
        userSource.title = `User prompt · ${sourceMode(userState)} · ${sourceIdentity("user_prompt", userState)}`;
        root.dataset.provider = direct ? "direct" : provider;
    };
    select.addEventListener("change", () => {
        if (select.disabled) return;
        const provider = text(widgetValue(state.node, "provider") || "builtin");
        const widgetName = provider === "ollama" ? "ollama_model" : "clip_name";
        state.panel?.writeWidget(widgetName, select.value);
    });
    return { root, label, systemSource, userSource, select, sync };
}


function normalizedLocalSeed(value, fallback = 0) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return Math.max(0, Math.min(LOCAL_SEED_MAX, Math.round(number(fallback))));
    return Math.max(0, Math.min(LOCAL_SEED_MAX, Math.round(parsed)));
}


function createSeedView(state) {
    const root = element("section", "awiw-pg-v3-seed");
    const status = element("div", "awiw-pg-v3-seed__status");
    const head = element("div", "awiw-pg-v3-seed__head");
    const stateLabel = element("span", "awiw-pg-v3-seed__state", "LAST SEED");
    const copy = element("button", V3_PANEL_UTILITY_ACTION_CLASS, "COPY");
    copy.type = "button";
    copy.disabled = true;
    head.append(stateLabel, copy);
    const summary = element("div", "awiw-pg-v3-seed__summary");
    const value = element("strong", "awiw-pg-v3-seed__value", "—");
    const source = element("span", "awiw-pg-v3-seed__source", "Local · fixed");
    summary.append(value, source);
    status.append(head, summary);
    const editor = element("div", "awiw-pg-v3-seed__editor");
    const field = element("label", "awiw-pg-v3-seed__field");
    const editorLabel = element("span", "awiw-pg-v3-seed__editor-label", "SEED");
    const input = element("input");
    input.type = "number";
    input.min = "0";
    input.max = text(LOCAL_SEED_MAX);
    input.step = "1";
    input.setAttribute?.("aria-label", "Local seed value");
    field.append(editorLabel, input);
    const modes = element("div", "awiw-pg-v3-seed__modes");
    const fixed = element("button", "", "FIX");
    const random = element("button", "", "RND");
    fixed.type = random.type = "button";
    fixed.setAttribute?.("aria-label", "Keep seed fixed after generation");
    random.setAttribute?.("aria-label", "Randomize seed after generation");
    modes.append(fixed, random);
    editor.append(field, modes);
    root.append(status, editor);

    const commitSeed = () => {
        if (input.disabled) return;
        const previous = state.panel?.readWidget("seed_value");
        const next = normalizedLocalSeed(input.value, previous);
        state.panel?.writeWidget("seed_value", next);
        input.value = text(next);
    };
    input.addEventListener("change", commitSeed);
    input.addEventListener("blur", commitSeed);
    input.addEventListener("wheel", (event) => event.stopPropagation());
    const setMode = (mode) => {
        if (fixed.disabled || random.disabled) return;
        const control = seedControlWidget(state.node);
        if (!control) return;
        const previous = control.value;
        const next = normalizedSeedMode(mode);
        if (control.name && state.panel?.widgets?.get(control.name) === control) {
            state.panel.writeWidget(control.name, next);
            return;
        }
        if (setNativeWidgetValue(control, next, { node: state.node, canvas: app.canvas })) {
            state.node.onWidgetChanged?.(control.name || "control_after_generate", next, previous, control);
            state.node.graph?.change?.();
            state.node.setDirtyCanvas?.(true, true);
        }
        state.panel?.sync();
    };
    fixed.addEventListener("click", () => setMode("fixed"));
    random.addEventListener("click", () => setMode("randomize"));
    copy.addEventListener("click", () => { void copyWithFeedback(copy, state.seedView?.displayed); });
    return { root, stateLabel, copy, value, source, editor, input, fixed, random, displayed: "", lastDisplayed: "" };
}


function syncSeed(state) {
    const view = state.seedView;
    if (!view) return;
    refreshExecutionStaleness(state);
    const source = sourceState(state.node, "seed");
    const external = source.kind !== "local";
    const ambiguous = source.kind === "ambiguous";
    const missing = source.kind === "missing-selection";
    const mode = normalizedSeedMode(seedControlWidget(state.node)?.value);
    const localValue = normalizedLocalSeed(widgetValue(state.node, "seed_value"));
    const storedSeed = readV3LastSeed(state.node, seedSnapshotSignature(state.node));
    const freshExecutionSeed = state.execution && !state.execution.stale
        ? text(state.execution.seed).trim()
        : "";
    const lastSeed = freshExecutionSeed || (storedSeed ? text(storedSeed.value) : "");
    const hasLastSeed = /^\d+$/u.test(lastSeed);
    const displayed = hasLastSeed ? lastSeed : "";
    view.displayed = displayed;
    view.stateLabel.textContent = ambiguous
        ? "CHOOSE SOURCE"
        : missing ? "SOURCE MISSING" : "LAST SEED";
    view.value.textContent = displayed || "—";
    view.source.textContent = source.kind === "local"
        ? `Local · ${mode === "randomize" ? "random each run" : "fixed"}`
        : source.kind === "ambiguous"
            ? `${source.count} Seed sources · choose one`
            : source.kind === "missing-selection"
                ? "SELECTED · Saved Seed source unavailable"
            : `${sourceMode(source)} · ${sourceIdentity("seed", source)}`;
    view.root.dataset.source = source.kind;
    view.root.classList.toggle("is-external", external);
    view.editor.hidden = external;
    view.input.disabled = external;
    view.fixed.disabled = external || !seedControlWidget(state.node);
    view.random.disabled = external || !seedControlWidget(state.node);
    view.fixed.classList.toggle("is-active", !external && mode === "fixed");
    view.random.classList.toggle("is-active", !external && mode === "randomize");
    view.fixed.setAttribute?.("aria-pressed", text(!external && mode === "fixed"));
    view.random.setAttribute?.("aria-pressed", text(!external && mode === "randomize"));
    if (globalThis.document?.activeElement !== view.input) view.input.value = text(localValue);
    view.copy.disabled = !displayed;
    if (view.lastDisplayed !== displayed) {
        resetCopyFeedback(view.copy);
        view.lastDisplayed = displayed;
    }
}


function syncResult(state) {
    const view = state.resultView;
    refreshExecutionStaleness(state);
    const result = state.execution;
    if (!view) return;
    if (!result) {
        view.status.textContent = ({
            queued: "QUEUED", generating: "GENERATING", error: "ERROR",
            interrupted: "INTERRUPTED", success: "SUCCESS",
        })[state.phase] ?? (text(widgetValue(state.node, "mode")) === "direct" ? "BYPASS" : "READY");
        view.textarea.value = "";
        view.textarea.placeholder = text(widgetValue(state.node, "mode")) === "direct"
            ? "Direct mode passes the user prompt through unchanged."
            : "Generated prompt appears after execution.";
        view.length.textContent = state.lifecycleMessage || "length —";
        view.copy.disabled = true;
        resetCopyFeedback(view.copy);
        view.lastValue = "";
        return;
    }
    view.status.textContent = ({
        queued: "QUEUED", generating: "GENERATING", error: "ERROR",
        interrupted: "INTERRUPTED", success: "SUCCESS", stale: "STALE",
    })[state.phase] ?? (result.stale ? "STALE" : result.fallback ? "FALLBACK" : result.status === "direct" ? "BYPASS" : "GENERATED");
    view.textarea.value = result.value;
    const metadata = [`${result.length} chars`];
    if (result.reasoningRemoved) metadata.push("reasoning removed");
    if (result.defaultSystemUsed) metadata.push("built-in enhancer");
    if (result.cleanupEnabled) {
        metadata.push(result.cleanupChanged ? "cleanup applied" : "cleanup checked");
        if (result.cleanupReplacements) metadata.push(`${result.cleanupReplacements} replacements`);
        if (result.cleanupInvisibleRemoved) metadata.push(`${result.cleanupInvisibleRemoved} invisible removed`);
    }
    if (result.truncated) metadata.push("stored preview truncated");
    if (result.stale) metadata.push("settings changed · run again");
    if (["error", "interrupted"].includes(state.phase) && state.lifecycleMessage) metadata.push(state.lifecycleMessage);
    view.length.textContent = metadata.join(" · ");
    view.copy.disabled = !result.value;
    if (view.lastValue !== result.value) {
        resetCopyFeedback(view.copy);
        view.lastValue = result.value;
    }
}


function syncSources(state) {
    state.sources = {};
    for (const inputName of ["system_prompt", "user_prompt", "seed"]) {
        const source = sourceState(state.node, inputName);
        state.sources[inputName] = source;
        const row = state.sourcesView?.rows?.get(inputName);
        if (!row) continue;
        row.value.textContent = sourceIdentity(inputName, source);
        row.mode.textContent = sourceMode(source);
        row.row.dataset.state = source.kind;
    }
}


function createSourceSection(state) {
    const section = createV3PanelSection({
        title: "Wireless sources",
        note: "Explicit input wires always win",
        className: "awiw-pg-v3-source-section",
        columns: 1,
    });
    const fields = new Map();
    for (const inputName of ["system_prompt", "user_prompt", "seed"]) {
        const wrapper = element("label", "awiw-v3-panel__field awiw-v3-panel__field--wide");
        const labelRow = element("span", "awiw-v3-panel__label-row");
        labelRow.append(element("span", "awiw-v3-panel__label", SOURCE_META[inputName].label));
        const select = element("select");
        select.setAttribute?.("aria-label", SOURCE_META[inputName].label);
        wrapper.append(labelRow, select);
        section.body.append(wrapper);
        fields.set(inputName, { wrapper, select, records: [] });
        select.addEventListener("change", () => {
            const field = fields.get(inputName);
            const record = field.records.find((candidate) => text(candidate.locator) === select.value) ?? null;
            setWirelessSelections(state.node, { [inputName]: record }, app);
            state.panel?.sync();
        });
    }
    const notice = createV3PanelNotice();
    section.body.append(notice.root);
    const sync = () => {
        syncSources(state);
        const warnings = [];
        for (const [inputName, field] of fields) {
            const source = state.sources[inputName];
            field.records = source.records;
            field.select.replaceChildren();
            const firstOption = element("option", "", source.kind === "linked"
                ? `Wired · ${sourceIdentity(inputName, source)}`
                : source.kind === "missing-selection"
                    ? `Selected · ${sourceIdentity(inputName, source)} · choose again`
                    : `Auto · ${sourceIdentity(inputName, source)}${source.kind === "ambiguous" ? " · choose one" : ""}`);
            firstOption.value = "";
            field.select.append(firstOption);
            for (const record of source.records) {
                const option = element("option", "", sourceLabel(record));
                option.value = text(record.locator);
                field.select.append(option);
            }
            const selection = currentWirelessSelections(state.node, app)?.[inputName];
            const selected = source.records.find((record) => sameSelection(selection, record));
            field.select.value = selected ? text(selected.locator) : "";
            field.select.disabled = source.kind === "linked";
            if (source.kind === "ambiguous") warnings.push(`${SOURCE_META[inputName].label}: choose one source`);
            if (source.kind === "missing-selection") warnings.push(`${SOURCE_META[inputName].label}: saved source unavailable`);
        }
        if (warnings.length) notice.set(warnings.join(" · "), "warning");
        else notice.clear();
    };
    return { root: section.root, fields, notice, sync };
}


function createOllamaSection(state) {
    const root = element("div", "awiw-pg-v3-ollama");
    const head = element("div", "awiw-pg-v3-ollama-head");
    const status = element("span", "awiw-pg-v3-ollama-status", "Not checked");
    const refresh = element("button", V3_PANEL_UTILITY_ACTION_CLASS, "REFRESH");
    refresh.type = "button";
    head.append(status, refresh);
    const select = element("select");
    select.setAttribute?.("aria-label", "Installed Ollama model");
    root.append(head, select);

    const syncOptions = () => {
        const current = text(widgetValue(state.node, "ollama_model")).trim();
        const installedMatch = state.ollamaModels.find(
            (value) => value.toLowerCase() === current.toLowerCase(),
        ) ?? "";
        const stale = Boolean(current && !installedMatch);
        const values = [...state.ollamaModels];
        if (stale) {
            values.unshift(current);
        }
        if (!values.length) values.push("");
        select.replaceChildren(...values.map((value) => {
            const option = element("option", "", !value
                ? "Choose an installed Ollama model"
                : (stale && value === current ? `${value} · NOT INSTALLED` : value));
            option.value = value;
            return option;
        }));
        select.value = installedMatch || current;
        select.disabled = state.ollamaLoading || !state.ollamaModels.length;
        refresh.disabled = state.ollamaLoading;
        const staleWarning = stale
            ? `Selected model “${current}” is not installed. Choose an installed local model.`
            : "";
        const warning = staleWarning;
        status.dataset.tone = state.ollamaError ? "error" : warning ? "warning" : "ready";
        status.textContent = state.ollamaLoading
            ? "Checking installed models…"
            : state.ollamaError
                || warning
                || (state.ollamaLoaded
                    ? state.ollamaAvailable
                        ? `${state.ollamaModels.length} installed model${state.ollamaModels.length === 1 ? "" : "s"} ready`
                        : "Local Ollama has no available model"
                    : "Press Refresh to check installed models");
    };

    const refreshModels = async () => {
        if (state.ollamaLoading || state.panel?.disposed) return null;
        const requestSequence = ++state.ollamaRequestSequence;
        state.ollamaLoading = true;
        state.ollamaError = "";
        syncOptions();
        state.quickEncoderView?.sync?.();
        try {
            const fetcher = typeof api?.fetchApi === "function" ? api.fetchApi.bind(api) : globalThis.fetch?.bind(globalThis);
            if (!fetcher) throw new Error("Ollama status is unavailable");
            const response = await fetcher(OLLAMA_STATUS_ROUTE, { cache: "no-store" });
            let payload = null;
            try { payload = await response?.json?.(); } catch { payload = null; }
            if (response?.ok === false) throw new Error(text(payload?.error) || "Ollama status request failed");
            if (!payload || typeof payload !== "object") throw new Error("Local Ollama returned an invalid status response");
            if (
                requestSequence !== state.ollamaRequestSequence
                || state.panel?.disposed
                || text(widgetValue(state.node, "provider")) !== "ollama"
            ) return null;
            state.ollamaModels = Array.isArray(payload.models)
                ? [...new Map(payload.models
                    .map((value) => text(value).trim())
                    .filter(Boolean)
                    .map((value) => [value.toLowerCase(), value])).values()]
                : [];
            state.ollamaLoaded = true;
            state.ollamaAvailable = payload.available === undefined
                ? state.ollamaModels.length > 0
                : bool(payload.available) && state.ollamaModels.length > 0;
            state.ollamaError = text(payload.error).trim();
            const current = text(widgetValue(state.node, "ollama_model")).trim();
            if (!current && state.ollamaAvailable && !state.ollamaError && state.ollamaModels.length) {
                const preferred = text(payload.model).trim();
                const selected = state.ollamaModels.find(
                    (value) => value.toLowerCase() === preferred.toLowerCase(),
                ) ?? state.ollamaModels[0];
                state.panel?.writeWidget("ollama_model", selected);
            }
            return payload;
        } catch (error) {
            if (requestSequence !== state.ollamaRequestSequence || state.panel?.disposed) return null;
            state.ollamaLoaded = true;
            state.ollamaModels = [];
            state.ollamaAvailable = false;
            state.ollamaError = text(error?.message || error);
            return null;
        } finally {
            if (requestSequence === state.ollamaRequestSequence && !state.panel?.disposed) {
                state.ollamaLoading = false;
                syncOptions();
                state.quickEncoderView?.sync?.();
            }
        }
    };

    const cancel = () => {
        state.ollamaRequestSequence += 1;
        state.ollamaLoading = false;
        refresh.disabled = false;
    };

    refresh.addEventListener("click", () => { void refreshModels(); });
    select.addEventListener("change", () => {
        if (!select.disabled && state.ollamaModels.some((value) => value === select.value)) {
            state.panel?.writeWidget("ollama_model", select.value);
        }
    });
    return { root, select, status, refresh, syncOptions, refreshModels, cancel };
}


function lifecycleStatus(state, values = {}) {
    refreshExecutionStaleness(state);
    const phase = state.phase;
    const phaseLabel = ({
        queued: "QUEUED",
        generating: "GENERATING",
        generated: "GENERATED",
        fallback: "FALLBACK",
        bypass: "BYPASS",
        stale: "STALE",
        error: "ERROR",
        interrupted: "INTERRUPTED",
        success: "SUCCESS",
    })[phase];
    if (phaseLabel) return phaseLabel;
    return text(values.mode ?? widgetValue(state.node, "mode")) === "direct" ? "BYPASS" : "READY";
}


function installConnectionHook(state, panel) {
    const node = state.node;
    const previous = node.onConnectionsChange;
    const wrapper = function (...args) {
        const result = previous?.apply(this, args);
        if (state.panel === panel && !panel.disposed) panel.sync();
        return result;
    };
    state.previousConnectionsChange = previous;
    state.connectionWrapper = wrapper;
    node.onConnectionsChange = wrapper;
    panel.addDisposeHook(() => {
        if (node.onConnectionsChange === wrapper) node.onConnectionsChange = previous;
        if (state.connectionWrapper === wrapper) {
            state.connectionWrapper = null;
            state.previousConnectionsChange = null;
        }
    });
}


function installGraphRefresh(node, panel, state) {
    const graphs = new Set([
        node?.graph,
        node?.graph?.rootGraph,
        app?.graph,
        app?.canvas?.graph,
    ].filter(Boolean));
    const refresh = () => {
        if (state.panel !== panel || panel.disposed) return;
        panel.sync();
    };
    const unsubscribers = [...graphs].map((graph) => subscribeLiveGraphChanges(graph, refresh));
    panel.addDisposeHook(() => {
        for (const unsubscribe of unsubscribers) unsubscribe();
    });
}


function panelBindingsAreCurrent(state) {
    const panel = state?.panel;
    const node = state?.node;
    if (!panel || panel.disposed || !node) return false;
    if (!Array.isArray(node.widgets) || !node.widgets.includes(panel.domWidget)) return false;
    const current = new Map(
        (Array.isArray(node.widgets) ? node.widgets : [])
            .filter((widget) => widget?.name && widget.name !== "awiw_v3_panel")
            .map((widget) => [widget.name, widget]),
    );
    if (panel.widgets?.size !== current.size) return false;
    for (const [name, widget] of current) {
        if (panel.widgets.get(name) !== widget) return false;
    }
    return state.seedControlBinding === seedControlWidget(node);
}


function installPanel(node) {
    if (!isCanonicalNode(node) || typeof node.addDOMWidget !== "function") return null;
    const existing = NODE_STATES.get(node);
    if (existing?.panel && !existing.panel.disposed) {
        if (panelBindingsAreCurrent(existing)) {
            node._promptGeneratorController = {
                get lastExecution() { return existing.execution; },
                panel: existing.panel,
            };
            return refreshV3PanelLifecycle(existing.panel);
        }
        existing.panel.dispose();
    }
    installStyles();
    const restoredExecution = normalizeExecutionState(node?.[COPY_STATE_KEY]?.last_execution);
    const state = existing ?? {
        node,
        execution: restoredExecution,
        phase: restoredExecution
            ? (restoredExecution.stale ? "stale" : restoredExecution.fallback ? "fallback" : restoredExecution.status === "direct" ? "bypass" : "generated")
            : "ready",
        lifecycleMessage: "",
        ollamaModels: [],
        ollamaLoaded: false,
        ollamaLoading: false,
        ollamaError: "",
        ollamaAvailable: false,
        ollamaRequestSequence: 0,
    };
    state.node = node;
    state.execution ??= restoredExecution;
    state.phase ??= state.execution ? "generated" : "ready";
    state.lifecycleMessage ??= "";
    state.ollamaModels ??= [];
    state.ollamaRequestSequence ??= 0;
    NODE_STATES.set(node, state);
    const resultView = createResultView(state);
    const seedView = createSeedView(state);
    const quickEncoderView = createQuickEncoderView(state);
    state.resultView = resultView;
    state.sourcesView = null;
    state.seedView = seedView;
    state.quickEncoderView = quickEncoderView;
    state.seedControlBinding = seedControlWidget(node);

    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "Prompt Generator",
        subtitle: "Encode intent. Shape the result.",
        identity: "prompt-generator",
        configurePresentation: "integrated",
        widthClass: 430,
        status: (values) => lifecycleStatus(state, values),
        primaryFields: [
            {
                name: "mode", label: "Mode", kind: "segmented", hideLabel: true,
                optionLabel: { generate: "GENERATE", direct: "DIRECT" },
            },
        ],
        compactBlocks: [
            { root: quickEncoderView.root, sync: () => quickEncoderView.sync() },
            { root: resultView.root, flex: { grow: 1 }, sync: () => syncResult(state) },
            { root: seedView.root, sync: () => syncSeed(state) },
        ],
        configureLabel: (values) => {
            const mode = text(values.mode);
            if (mode === "direct") return `Configure · direct · ${bool(values.cleanup_output) ? "cleanup on" : "cleanup off"}`;
            return `Configure · ${text(values.provider) || "builtin"} · ${bool(values.sampling_enabled) ? "sampling" : "deterministic"}`;
        },
        sections: [
            {
                title: "Provider",
                note: "Choose the generation backend",
                className: "awiw-pg-v3-provider-section",
                columns: 2,
                fields: [
                    {
                        name: "provider", label: "Provider", kind: "segmented",
                        hideLabel: true,
                        optionLabel: { builtin: "COMFYUI BUILT-IN", ollama: "LOCAL OLLAMA" },
                    },
                ],
            },
            {
                title: "Encoder",
                note: "Encoder runtime and output length",
                className: "awiw-pg-v3-encoder-section",
                columns: 3,
                fields: [
                    {
                        name: "clip_type", label: "Encoder type", wide: false,
                        optionLabel: clipTypeLabel,
                        disabled: (values) => text(values.mode) === "direct" || text(values.provider) === "ollama",
                    },
                    {
                        name: "device", label: "Device", wide: false,
                        optionLabel: deviceLabel,
                        disabled: (values) => text(values.mode) === "direct" || text(values.provider) === "ollama",
                    },
                    {
                        name: "max_length", label: "Max length", wide: false,
                        integer: true,
                        disabled: (values) => text(values.mode) === "direct",
                    },
                ],
            },
            {
                title: "Generation",
                note: "Sampling policy and parameters",
                className: "awiw-pg-v3-generation-section",
                columns: 3,
                fields: [
                    {
                        name: "sampling_enabled", label: "Sampling", kind: "compact-toggle",
                        hideLabel: true, toggleLabel: "Sampling",
                        className: "awiw-pg-v3-field--sampling",
                        wide: false, span: 3,
                        disabled: (values) => text(values.mode) === "direct",
                    },
                    { name: "temperature", label: "Temperature", wide: false, visible: (values) => text(values.mode) !== "direct" && bool(values.sampling_enabled) },
                    { name: "top_k", label: "Top K", wide: false, integer: true, visible: (values) => text(values.mode) !== "direct" && bool(values.sampling_enabled) },
                    { name: "top_p", label: "Top P", wide: false, visible: (values) => text(values.mode) !== "direct" && bool(values.sampling_enabled) },
                    { name: "min_p", label: "Min P", wide: false, visible: (values) => text(values.mode) !== "direct" && bool(values.sampling_enabled) },
                    { name: "repetition_penalty", label: "Repetition penalty", wide: false, visible: (values) => text(values.mode) !== "direct" && bool(values.sampling_enabled) },
                    { name: "presence_penalty", label: "Presence penalty", wide: false, visible: (values) => text(values.mode) !== "direct" && bool(values.sampling_enabled) },
                ],
            },
            {
                title: "Prompt handling",
                note: "Native reasoning stays separate; cleanup below removes inline tags.",
                className: "awiw-pg-v3-handling-section",
                columns: 2,
                fields: [
                    {
                        name: "thinking", label: "Model thinking", kind: "compact-toggle", wide: false,
                        hideLabel: true, toggleLabel: "Model thinking",
                        disabled: (values) => text(values.mode) === "direct",
                    },
                    {
                        name: "use_default_template", label: "Use model template", kind: "compact-toggle", wide: false,
                        hideLabel: true, toggleLabel: "Use model template",
                        disabled: (values) => text(values.mode) === "direct" || text(values.provider) === "ollama",
                    },
                    {
                        name: "strip_reasoning", label: "Remove inline reasoning", kind: "compact-toggle", wide: false,
                        hideLabel: true, toggleLabel: "Remove inline reasoning",
                        disabled: (values) => text(values.mode) === "direct",
                    },
                    {
                        name: "trim_output", label: "Trim whitespace", kind: "compact-toggle", wide: false,
                        hideLabel: true, toggleLabel: "Trim whitespace",
                        disabled: (values) => text(values.mode) === "direct",
                    },
                ],
            },
            {
                title: "Final Cleanup",
                note: "",
                className: "awiw-pg-v3-cleanup-section",
                columns: 2,
                fields: [
                    {
                        name: "cleanup_output", label: "Apply cleanup", kind: "compact-toggle", wide: false,
                        hideLabel: true,
                        toggleLabel: "Apply cleanup",
                    },
                    {
                        name: "replacement_rules", label: "Replacement rules", multiline: true,
                        className: "awiw-pg-v3-field--replacement-rules",
                        commitOnInput: true,
                        disabled: (values) => !bool(values.cleanup_output),
                    },
                    {
                        name: "match_case", label: "Match case", kind: "compact-toggle", wide: false,
                        hideLabel: true, toggleLabel: "Match case", className: "awiw-pg-v3-field--match-case",
                        disabled: (values) => !bool(values.cleanup_output),
                    },
                    {
                        name: "whole_words", label: "Whole words", kind: "compact-toggle", wide: false,
                        hideLabel: true, toggleLabel: "Whole words", className: "awiw-pg-v3-field--whole-words",
                        disabled: (values) => !bool(values.cleanup_output),
                    },
                    {
                        name: "sort_longest", label: "Longest first", kind: "compact-toggle", wide: false,
                        hideLabel: true, toggleLabel: "Longest first", className: "awiw-pg-v3-field--sort-longest",
                        disabled: (values) => !bool(values.cleanup_output),
                    },
                    {
                        name: "newline_mode", label: "Newlines", wide: false,
                        className: "awiw-pg-v3-field--newline",
                        optionLabel: { comma: "Commas", space: "Spaces", keep: "Keep" },
                        disabled: (values) => !bool(values.cleanup_output),
                    },
                    {
                        name: "unicode_form", label: "Unicode", wide: false,
                        className: "awiw-pg-v3-field--unicode",
                        disabled: (values) => !bool(values.cleanup_output),
                    },
                    {
                        name: "normalize_spaces", label: "Normalize spaces", kind: "compact-toggle", wide: false,
                        hideLabel: true, toggleLabel: "Normalize spaces", className: "awiw-pg-v3-field--normalize-spaces",
                        disabled: (values) => !bool(values.cleanup_output),
                    },
                    {
                        name: "clean_commas", label: "Clean commas", kind: "compact-toggle", wide: false,
                        hideLabel: true, toggleLabel: "Clean commas", className: "awiw-pg-v3-field--clean-commas",
                        disabled: (values) => !bool(values.cleanup_output),
                    },
                    {
                        name: "remove_invisible", label: "Remove invisible", kind: "compact-toggle", wide: false,
                        hideLabel: true, toggleLabel: "Remove invisible", className: "awiw-pg-v3-field--remove-invisible",
                        disabled: (values) => !bool(values.cleanup_output),
                    },
                    {
                        name: "trim_edges", label: "Trim edges", kind: "compact-toggle", wide: false,
                        hideLabel: true, toggleLabel: "Trim edges", className: "awiw-pg-v3-field--trim-edges",
                        disabled: (values) => !bool(values.cleanup_output),
                    },
                ],
            },
        ],
        footer: "Anythingwhatiwant",
    });
    if (!panel) return null;
    state.panel = panel;
    node._promptGeneratorController = {
        get lastExecution() { return state.execution; },
        panel,
    };
    const configureSections = Array.from(panel.configureBody.children ?? []);
    const cleanupSection = configureSections.find(
        (candidate) => candidate?.classList?.contains?.("awiw-pg-v3-cleanup-section"),
    );
    const cleanupHead = cleanupSection?.children?.[0];
    const cleanupBody = cleanupSection?.children?.[1];
    const cleanupToggle = panel.controls.get("cleanup_output")?.wrapper;
    if (cleanupHead && cleanupBody && cleanupToggle) {
        if (typeof cleanupBody.removeChild === "function") {
            cleanupBody.removeChild(cleanupToggle);
        } else if (Array.isArray(cleanupBody.children)) {
            const index = cleanupBody.children.indexOf(cleanupToggle);
            if (index >= 0) cleanupBody.children.splice(index, 1);
        }
        cleanupHead.append(cleanupToggle);
    }
    ACTIVE_STATES.add(state);
    installConnectionHook(state, panel);
    installGraphRefresh(node, panel, state);
    const ollamaUI = createOllamaSection(state);
    state.ollamaUI = ollamaUI;
    const providerSection = configureSections.find(
        (candidate) => candidate?.classList?.contains?.("awiw-pg-v3-provider-section"),
    );
    const providerBody = providerSection?.children?.[1];
    providerBody?.append?.(ollamaUI.root);
    panel.addSyncHook((values) => {
        const wasHidden = ollamaUI.root.hidden;
        ollamaUI.root.hidden = text(values.provider) !== "ollama";
        if (ollamaUI.root.hidden && !wasHidden && state.ollamaLoading) ollamaUI.cancel();
        ollamaUI.syncOptions();
        if (
            !ollamaUI.root.hidden
            && text(values.mode) !== "direct"
            && !state.ollamaLoaded
            && !state.ollamaLoading
        ) {
            void ollamaUI.refreshModels();
        }
    });
    const sourceUI = createSourceSection(state);
    state.sourceUI = sourceUI;
    panel.appendConfigure(sourceUI.root);
    panel.addSyncHook(() => sourceUI.sync());
    const selectionHandler = (event) => {
        if (event?.detail?.node === node) panel.sync();
    };
    const seedSourceChangeHandler = () => panel.sync();
    globalThis.addEventListener?.(WIRELESS_SELECTION_CHANGE_EVENT, selectionHandler);
    globalThis.addEventListener?.(V3_SEED_SOURCE_CHANGE_EVENT, seedSourceChangeHandler);
    panel.addDisposeHook(() => {
        ACTIVE_STATES.delete(state);
        ollamaUI.cancel();
        globalThis.removeEventListener?.(WIRELESS_SELECTION_CHANGE_EVENT, selectionHandler);
        globalThis.removeEventListener?.(V3_SEED_SOURCE_CHANGE_EVENT, seedSourceChangeHandler);
        if (node._promptGeneratorController?.panel === panel) {
            delete node._promptGeneratorController;
        }
        if (state.panel === panel) state.panel = null;
    });
    panel.sync();
    return panel;
}


installQueueContextCapture();


api.addEventListener("execution_start", captureExecutionContext);
api.addEventListener("executing", (event) => {
    const state = stateForExecutionEvent(event);
    if (!state || !state.panel || state.panel.disposed) return;
    state.phase = "generating";
    state.lifecycleMessage = "";
    state.panel.sync();
});
api.addEventListener("executed", (event) => {
    const output = event?.detail?.output ?? {};
    const execution = parseExecution(output);
    if (!execution) return;
    const parentId = text(first(output, "prompt_generator_parent_unique_id", ""));
    const state = stateForExecutionEvent(event) ?? stateForParentLocator(parentId, event);
    if (!state || !state.panel || state.panel.disposed) return;
    execution.signature = executionSignature(state.node);
    execution.stale = false;
    state.execution = execution;
    storeV3LastSeed(state.node, execution.seed, {
        signature: seedSnapshotSignature(state.node),
        source: execution.seedSource,
    });
    state.phase = execution.fallback ? "fallback" : execution.status === "direct" ? "bypass" : "generated";
    state.lifecycleMessage = "";
    persistPromptGeneratorState(state);
    state.panel.sync();
});
api.addEventListener("execution_error", (event) => finishExecutionContext(event, "error"));
api.addEventListener("execution_interrupted", (event) => finishExecutionContext(event, "interrupted"));
api.addEventListener("execution_success", (event) => finishExecutionContext(event, "success"));


app.registerExtension({
    name: EXTENSION_NAME,
    init() { installQueueContextCapture(); },
    beforeRegisterNodeDef(nodeType, nodeData) { installCopyStateHooks(nodeType, nodeData); },
    nodeCreated(node) { installPanel(node); },
    loadedGraphNode(node) { installPanel(node); },
});


export {
    EXTENSION_NAME,
    FINALIZER_NODE_ID,
    NODE_ID,
    COPY_STATE_KEY,
    copyTextWithFallback,
    executionSignature,
    installPanel,
    parseExecution,
    restorePromptGeneratorState,
    sourceState,
};

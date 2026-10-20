import { app } from "/scripts/app.js";
import { indexLiveGraph } from "../_awiw_core/live_graph.js";
import { installLoRAHandoffBridge, transferError } from "./lora_handoff.js";
import { element, installStyleOnce } from "../_awiw_core/dom.js";
import {
    createV3PanelNotice,
    createV3PanelSection,
    mountV3Panel,
    refreshV3PanelLifecycle,
    V3_PANEL_CONFIGURE_PRESENTATIONS,
} from "../_awiw_core/v3_panel.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";
import {
    WIRELESS_SELECTION_CHANGE_EVENT,
} from "../_awiw_core/wireless_selection.js";
import {
    currentModelSelection,
    modelSourceKey,
    modelSourceName,
    resolvedModelSource,
    setModelSelection,
    sortedModelSources,
} from "../_awiw_core/model_source_picker.js";


const NODE_ID = "Anythingwhatiwant_LoRAStudio";
const EXTENSION_NAME = "Anythingwhatiwant.LoRAStudio";
const STYLE_ID = "anythingwhatiwant-lora-studio-style";
const NO_LORA = "__awiw_no_lora_selected__";
const MAX_ROWS = 128;
const PICKER_RENDER_BATCH = 60;
const PICKER_SCROLL_THRESHOLD = 48;
const POINTER_GESTURE_THRESHOLD = 4;
const REORDER_SCROLL_EDGE = 24;
const REORDER_SCROLL_STEP = 12;
const STRENGTH_SCRUB_PIXELS_PER_STEP = 2;
const STRENGTH_SCRUB_FINE_PIXELS_PER_STEP = 10;
const STRENGTH_SCRUB_STEP = 0.01;
const MAX_TRIGGER_WORDS = 64;
const MAX_TRIGGER_LENGTH = 4096;
const EMPTY_NAMES = new Set(["", NO_LORA, "none", "(none)", "no loras found", "(no loras found)"]);
const MODEL_STUDIO_NODE_IDS = new Set([
    "Anythingwhatiwant_ModelStudio",
]);
const LORA_STUDIO_NODE_IDS = new Set([
    NODE_ID,
]);
const MODEL_SOURCE_AUTO_VALUE = "";
const MODEL_SOURCE_EXPLICIT_VALUE = "__explicit_model_wire__";
const MODEL_SOURCE_MISSING_VALUE = "__missing_model_source__";
const STACK_LIMIT_NOTICE = `Stack limit reached (${MAX_ROWS}). Remove a LoRA before adding another.`;
const ASSET_MANAGER_DISCOVER_TYPE = "awiw:lora-manager:discover";
const ASSET_MANAGER_TARGET_TYPE = "awiw:lora-manager:target";
const ASSET_MANAGER_ADD_TYPE = "awiw:lora-manager:add";
const ASSET_MANAGER_ACK_TYPE = "awiw:lora-manager:ack";
const LORA_CATALOG_PATH = "/anythingwhatiwant/lora-assets";
const ASSET_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_MANAGER_TARGET_IDS = 128;
const MODEL_FAMILY_ORDER = Object.freeze([
    "illustrious", "zimage_turbo", "zimage_base", "krea2", "anima", "sdxl",
    "chroma", "pony", "noobai", "flux1_dev", "flux1_schnell", "flux1_krea",
    "flux2_dev", "flux2_klein", "qwen", "qwen21", "ideogram4", "sd15", "wan", "ltxv", "ernie",
]);
const MODEL_FAMILIES = Object.freeze({
    illustrious: { key: "illustrious", code: "IL", label: "Illustrious" },
    zimage_turbo: { key: "zimage_turbo", code: "ZIT", label: "Z-Image Turbo" },
    zimage_base: { key: "zimage_base", code: "ZIB", label: "Z-Image Base" },
    krea2: { key: "krea2", code: "KR2", label: "Krea 2" },
    anima: { key: "anima", code: "ANI", label: "Anima" },
    sdxl: { key: "sdxl", code: "XL", label: "SDXL" },
    chroma: { key: "chroma", code: "CHR", label: "Chroma" },
    pony: { key: "pony", code: "PONY", label: "Pony" },
    noobai: { key: "noobai", code: "NAI", label: "NoobAI" },
    flux1_dev: { key: "flux1_dev", code: "F1D", label: "FLUX.1 Dev" },
    flux1_schnell: { key: "flux1_schnell", code: "F1S", label: "FLUX.1 Schnell" },
    flux1_krea: { key: "flux1_krea", code: "F1K", label: "FLUX.1 Krea" },
    flux2_dev: { key: "flux2_dev", code: "F2D", label: "FLUX.2 Dev" },
    flux2_klein: { key: "flux2_klein", code: "F2K", label: "FLUX.2 Klein" },
    qwen21: { key: "qwen21", code: "QWEN21", label: "Qwen Image 2.1" },
    qwen: { key: "qwen", code: "QWEN", label: "Qwen" },
    ideogram4: { key: "ideogram4", code: "ID4", label: "Ideogram 4" },
    sd15: { key: "sd15", code: "SD15", label: "SD 1.5" },
    wan: { key: "wan", code: "WAN", label: "Wan" },
    ltxv: { key: "ltxv", code: "LTX", label: "LTX Video" },
    ernie: { key: "ernie", code: "ERN", label: "Ernie" },
    other: { key: "other", code: "OTHER", label: "Other" },
});
const STATES = new WeakMap();
const LIVE_STATES = new Set();
const TRANSFER_TARGET_IDS = new WeakMap();
let transferContext = null;
let transferRevision = 0;
let transferConfiguring = false;
let transferBridge = null;
const assetTriggerCache = {
    familiesByName: new Map(),
    generation: 0,
    loadedAt: 0,
    promise: null,
    promiseGeneration: -1,
    triggersByName: new Map(),
};
let rowSequence = 0;
let activeManagerState = null;
let installedCatalogRefreshPromise = null;


registerV3PanelThemeExtension(app);


function text(value) { return String(value ?? ""); }


function isCanonicalNode(node) {
    return text(node?.comfyClass ?? node?.type) === NODE_ID;
}


function widget(node, name) {
    return (node?.widgets ?? []).find((candidate) => candidate?.name === name) ?? null;
}


function usableName(value) {
    const name = text(value).trim().slice(0, 1024);
    return EMPTY_NAMES.has(name.toLowerCase()) ? "" : name;
}


function nameKey(value) {
    return usableName(value).replace(/\\/gu, "/").replace(/\/{2,}/gu, "/").toLocaleLowerCase();
}


function nodeType(node) {
    return text(node?.comfyClass ?? node?.type).trim();
}


function basename(value) {
    return text(value).replace(/\\/gu, "/").split("/").at(-1) || text(value);
}


function clampStrength(value, fallback = 1) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(100, Math.max(-100, number)) : fallback;
}


function enabledValue(value) {
    if (typeof value === "boolean") return value;
    if (typeof value === "number" && Number.isFinite(value)) return value !== 0;
    const normalized = text(value).trim().toLowerCase();
    if (["false", "0", "off", "no", "disabled"].includes(normalized)) return false;
    if (["true", "1", "on", "yes", "enabled"].includes(normalized)) return true;
    return true;
}


function normalizeWords(value) {
    const candidates = typeof value === "string"
        ? value.split(",")
        : Array.isArray(value) ? value.flatMap((item) => typeof item === "string" ? item.split(",") : []) : [];
    const output = [];
    const seen = new Set();
    let remaining = MAX_TRIGGER_LENGTH;
    for (const candidate of candidates) {
        if (output.length >= MAX_TRIGGER_WORDS || remaining <= 0) break;
        const word = text(candidate).trim().replace(/\s+/gu, " ").slice(0, 160);
        const key = word.toLocaleLowerCase();
        if (!word || seen.has(key)) continue;
        const bounded = word.slice(0, remaining);
        if (!bounded) break;
        output.push(bounded);
        seen.add(key);
        remaining -= bounded.length;
    }
    return output;
}


function normalizeSelected(value, available) {
    const words = normalizeWords(available);
    if (value === null || value === undefined) return [...words];
    const selected = new Set(normalizeWords(value).map((word) => word.toLocaleLowerCase()));
    return words.filter((word) => selected.has(word.toLocaleLowerCase()));
}


function managerTargetId(node) {
    rowSequence += 1;
    const nonce = typeof globalThis.crypto?.randomUUID === "function"
        ? globalThis.crypto.randomUUID()
        : `${Date.now().toString(36)}-${rowSequence.toString(36)}`;
    return `studio-${text(node?.id || "node").slice(0, 48)}-${nonce}`;
}


function liveManagerStates() {
    return [...LIVE_STATES].filter((state) => state?.panel && !state.panel.disposed);
}


function activeStudioState(targetId = "") {
    const exactId = text(targetId).trim();
    if (exactId) {
        return liveManagerStates().find((state) => state.managerTargetId === exactId) ?? null;
    }
    if (activeManagerState?.panel && !activeManagerState.panel.disposed && LIVE_STATES.has(activeManagerState)) {
        return activeManagerState;
    }
    return liveManagerStates().at(-1) ?? null;
}


function managerTargetDescriptor(state) {
    const node = state?.node;
    const graph = node?.graph;
    const activeWorkflow = app?.extensionManager?.workflow?.activeWorkflow
        ?? app?.workflowManager?.activeWorkflow
        ?? null;
    return {
        id: state.managerTargetId,
        title: text(node?.title || "LoRA Studio"),
        nodeId: node?.id ?? null,
        tabId: activeWorkflow?.tabId
            ?? activeWorkflow?.tab_id
            ?? graph?.tabId
            ?? graph?.tab_id
            ?? null,
        workflowId: activeWorkflow?.id ?? graph?.id ?? graph?._id ?? null,
        workflowTitle: activeWorkflow?.name
            ?? activeWorkflow?.title
            ?? graph?.title
            ?? graph?.name
            ?? null,
    };
}


function normalizeManagerTargetIds(payload) {
    const output = [];
    const seen = new Set();
    const append = (value) => {
        const id = text(value).trim().slice(0, 128);
        if (!id || seen.has(id)) return;
        seen.add(id);
        output.push(id);
    };
    const values = Array.isArray(payload?.target_ids)
        ? payload.target_ids.slice(0, MAX_MANAGER_TARGET_IDS)
        : payload?.target_ids === undefined || payload?.target_ids === null
            ? []
            : [payload.target_ids];
    for (const value of values) append(value);
    if (payload?.targetId !== undefined && payload?.targetId !== null) append(payload.targetId);
    return output;
}


function assetWords(asset) {
    const localMetadata = asset?.local_metadata && typeof asset.local_metadata === "object"
        ? asset.local_metadata
        : {};
    const metadata = asset?.metadata && typeof asset.metadata === "object" ? asset.metadata : {};
    const civitai = asset?.civitai && typeof asset.civitai === "object" ? asset.civitai : {};
    return normalizeWords([
        ...(Array.isArray(asset?.trained_words) ? asset.trained_words : []),
        ...(Array.isArray(localMetadata.trained_words) ? localMetadata.trained_words : []),
        ...(Array.isArray(metadata.trained_words) ? metadata.trained_words : []),
        ...(Array.isArray(civitai.trained_words) ? civitai.trained_words : []),
    ]);
}


function assetNameKeys(asset) {
    const keys = [];
    const append = (value) => {
        const key = nameKey(value);
        if (key && !keys.includes(key)) keys.push(key);
    };
    append(asset?.name);
    append(asset?.local_name);
    for (const alias of Array.isArray(asset?.aliases) ? asset.aliases : []) {
        const type = text(alias?.type ?? alias?.asset_type).trim().toLocaleLowerCase();
        if (type === "lora") append(alias?.name);
    }
    return keys;
}


function canonicalModelFamily(rawValue) {
    const value = text(rawValue).trim().toLocaleLowerCase()
        .replace(/[_.-]+/gu, " ")
        .replace(/\s+/gu, " ");
    if (!value || value === "other" || value === "unknown") return MODEL_FAMILIES.other;
    if (value.includes("illustrious")) return MODEL_FAMILIES.illustrious;
    if (/z\s*image/u.test(value) && value.includes("turbo")) return MODEL_FAMILIES.zimage_turbo;
    if (/z\s*image/u.test(value) && value.includes("base")) return MODEL_FAMILIES.zimage_base;
    if (value.includes("krea 2") || value === "krea2") return MODEL_FAMILIES.krea2;
    if (value.includes("anima")) return MODEL_FAMILIES.anima;
    if (value.includes("sdxl")) return MODEL_FAMILIES.sdxl;
    if (value.includes("chroma")) return MODEL_FAMILIES.chroma;
    if (value.includes("pony")) return MODEL_FAMILIES.pony;
    if (value.includes("noobai") || value.includes("noob ai")) return MODEL_FAMILIES.noobai;
    if (value.includes("flux 2") && value.includes("klein")) return MODEL_FAMILIES.flux2_klein;
    if (value.includes("flux 2") && (value.includes("dev") || /\bflux 2 d\b/u.test(value))) return MODEL_FAMILIES.flux2_dev;
    if (value.includes("flux 1") && value.includes("krea")) return MODEL_FAMILIES.flux1_krea;
    if (value.includes("flux 1") && (value.includes("schnell") || /\bflux 1 s\b/u.test(value))) return MODEL_FAMILIES.flux1_schnell;
    if (value.includes("flux 1") && (value.includes("dev") || /\bflux 1 d\b/u.test(value))) return MODEL_FAMILIES.flux1_dev;
    if (/qwen[._ -]?image[._ -]?2[._ -]?1|qwen21/.test(value)) return MODEL_FAMILIES.qwen21;
    if (value.includes("qwen")) return MODEL_FAMILIES.qwen;
    if (value.includes("ideogram")) return MODEL_FAMILIES.ideogram4;
    if (/\bsd\s*1[ .]?5\b/u.test(value)) return MODEL_FAMILIES.sd15;
    if (value.includes("wan")) return MODEL_FAMILIES.wan;
    if (value.includes("ltx")) return MODEL_FAMILIES.ltxv;
    if (value.includes("ernie")) return MODEL_FAMILIES.ernie;
    return MODEL_FAMILIES.other;
}


function normalizeModelFamily(value, fallbackBaseModel = "") {
    if (value && typeof value === "object" && !Array.isArray(value)) {
        const key = text(value.key).trim().toLocaleLowerCase();
        if (key === "other" || key === "unknown") return MODEL_FAMILIES.other;
        if (MODEL_FAMILIES[key]) return MODEL_FAMILIES[key];
        const code = text(value.code).trim().slice(0, 16).toUpperCase();
        const label = text(value.label).trim().slice(0, 80);
        if (key && code && label) return { key: key.slice(0, 80), code, label };
        const described = canonicalModelFamily(label || code);
        if (described.key !== "other") return described;
    } else {
        const described = canonicalModelFamily(value);
        if (described.key !== "other") return described;
    }
    return canonicalModelFamily(fallbackBaseModel);
}


function familyFromAsset(asset) {
    const civitai = asset?.civitai && typeof asset.civitai === "object" ? asset.civitai : {};
    const localMetadata = asset?.local_metadata && typeof asset.local_metadata === "object"
        ? asset.local_metadata
        : {};
    return normalizeModelFamily(
        asset?.model_family ?? civitai.model_family,
        civitai.base_model ?? localMetadata.base_model ?? asset?.base_model,
    );
}


function filterLoRACatalog(catalog, {
    existing = new Set(),
    familyByName = new Map(),
    familyKey = "all",
    query = "",
} = {}) {
    const search = text(query).trim().toLocaleLowerCase();
    return catalog.filter((name) => {
        const key = nameKey(name);
        if (existing.has(key)) return false;
        if (search && !text(name).toLocaleLowerCase().includes(search)) return false;
        return familyKey === "all" || familyByName.get(key)?.key === familyKey;
    });
}


function familyFilterOptions(catalog, familyByName = new Map()) {
    const counts = new Map();
    const families = new Map();
    for (const name of catalog) {
        const family = familyByName.get(nameKey(name));
        const familyKey = text(family?.key).trim().toLocaleLowerCase();
        if (!familyKey || familyKey === "other" || familyKey === "unknown") continue;
        families.set(family.key, family);
        counts.set(family.key, (counts.get(family.key) ?? 0) + 1);
    }
    return [...families.values()]
        .sort((left, right) => {
            const leftIndex = MODEL_FAMILY_ORDER.indexOf(left.key);
            const rightIndex = MODEL_FAMILY_ORDER.indexOf(right.key);
            if (leftIndex !== rightIndex) {
                if (leftIndex < 0) return 1;
                if (rightIndex < 0) return -1;
                return leftIndex - rightIndex;
            }
            return left.label.localeCompare(right.label, undefined, { sensitivity: "base" });
        })
        .map((family) => ({ ...family, count: counts.get(family.key) ?? 0 }));
}


function browserFetch() {
    const scope = globalThis.window;
    return typeof scope?.fetch === "function" ? scope.fetch.bind(scope) : null;
}


async function fetchJson(path, { method = "GET", body } = {}) {
    const fetchImpl = browserFetch();
    if (!fetchImpl) throw new Error("LoRA catalog is unavailable");
    const response = await fetchImpl(path, {
        method,
        credentials: "same-origin",
        cache: "no-store",
        headers: {
            Accept: "application/json",
            ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response?.ok) throw new Error(`LoRA catalog request failed (${response?.status ?? "unknown"})`);
    return response.json();
}


function cachedTriggerWords(name) {
    return [...(assetTriggerCache.triggersByName.get(nameKey(name)) ?? [])];
}


async function loadAssetTriggerCatalog({ force = false } = {}) {
    const now = Date.now();
    if (
        !force
        && assetTriggerCache.loadedAt
        && now - assetTriggerCache.loadedAt < ASSET_CACHE_TTL_MS
    ) return assetTriggerCache.triggersByName;
    const generation = assetTriggerCache.generation;
    if (
        assetTriggerCache.promise
        && assetTriggerCache.promiseGeneration === generation
    ) return assetTriggerCache.promise;

    let request;
    request = (async () => {
        const familiesByName = new Map();
        const triggersByName = new Map();
        const payload = await fetchJson(`${LORA_CATALOG_PATH}${force ? "?refresh=1" : ""}`);
        for (const asset of Array.isArray(payload?.items) ? payload.items : []) {
            const family = familyFromAsset(asset);
            const words = assetWords(asset);
            for (const key of assetNameKeys(asset)) {
                familiesByName.set(key, family);
                triggersByName.set(key, words);
            }
        }
        if (assetTriggerCache.generation === generation) {
            assetTriggerCache.familiesByName = familiesByName;
            assetTriggerCache.triggersByName = triggersByName;
            assetTriggerCache.loadedAt = Date.now();
        }
        return assetTriggerCache.generation === generation
            ? triggersByName
            : loadAssetTriggerCatalog();
    })().finally(() => {
        if (assetTriggerCache.promise === request) {
            assetTriggerCache.promise = null;
            assetTriggerCache.promiseGeneration = -1;
        }
    });
    assetTriggerCache.promise = request;
    assetTriggerCache.promiseGeneration = generation;
    return request;
}


function invalidateAssetTriggerCatalog() {
    assetTriggerCache.generation += 1;
    assetTriggerCache.loadedAt = 0;
    assetTriggerCache.familiesByName = new Map();
    assetTriggerCache.triggersByName = new Map();
    return assetTriggerCache.generation;
}


function objectInfoCatalog(payload) {
    const definition = payload?.[NODE_ID]?.input?.required?.lora_name;
    const candidates = [
        definition?.[1]?.options,
        Array.isArray(definition?.[0]) ? definition[0] : null,
        definition?.options,
    ];
    for (const values of candidates) {
        if (!Array.isArray(values)) continue;
        const catalog = values.map((value) => text(value).trim()).filter(Boolean);
        if (catalog.length) return catalog;
    }
    return [];
}


async function refreshInstalledLoRACatalog() {
    if (installedCatalogRefreshPromise) return installedCatalogRefreshPromise;
    let request;
    request = fetchJson(`/object_info/${encodeURIComponent(NODE_ID)}`)
        .then((payload) => {
            const catalog = objectInfoCatalog(payload);
            if (!catalog.length) throw new Error("ComfyUI did not report installed LoRAs");
            for (const state of liveManagerStates()) {
                const loraWidget = widget(state.node, "lora_name");
                if (!loraWidget) continue;
                loraWidget.options ??= {};
                loraWidget.options.values = [...catalog];
                state.panel?.sync();
            }
            return catalog;
        })
        .finally(() => {
            if (installedCatalogRefreshPromise === request) installedCatalogRefreshPromise = null;
        });
    installedCatalogRefreshPromise = request;
    return request;
}


function resolveCatalogName(state, value) {
    const key = nameKey(value);
    return key
        ? catalogValues(state?.node).find((candidate) => nameKey(candidate) === key) ?? ""
        : "";
}


function managerAddResponses({ name, words, targets, requestedIds, requestId, sendAll }) {
    const currentlyLive = new Set(liveManagerStates());
    const writableTargets = targets.filter((state) => currentlyLive.has(state));
    const results = [];
    for (const state of writableTargets) {
        const resolvedName = resolveCatalogName(state, name);
        const outcome = resolvedName
            ? insertLoRARow(state, resolvedName, {
                triggerWords: words,
                selectExisting: true,
                managerMode: true,
            })
            : { accepted: false, message: "This LoRA is not installed in the selected Studio" };
        results.push({
            targetId: state.managerTargetId,
            accepted: outcome.accepted === true,
            name: resolvedName || name,
            message: outcome.message || "Could not add this LoRA",
        });
    }

    if (sendAll) {
        if (!results.length) return [];
        const acceptedCount = results.filter((result) => result.accepted).length;
        return [({
            type: ASSET_MANAGER_ACK_TYPE,
            requestId,
            all: true,
            accepted: acceptedCount > 0,
            accepted_count: acceptedCount,
            target_count: results.length,
            results,
            name,
            message: acceptedCount === results.length
                ? `Added to ${acceptedCount} LoRA Studio${acceptedCount === 1 ? "" : "s"}`
                : `Added to ${acceptedCount} of ${results.length} LoRA Studios`,
        })];
    }

    const acknowledgements = results.map((result) => ({
        type: ASSET_MANAGER_ACK_TYPE,
        requestId,
        ...result,
    }));
    if (!targets.length && !requestedIds.length) {
        acknowledgements.push(({
            type: ASSET_MANAGER_ACK_TYPE,
            requestId,
            targetId: "",
            accepted: false,
            name,
            message: "Open a LoRA Studio node in ComfyUI first",
        }));
    }
    return acknowledgements;
}


function handleManagerRequest(payload) {
    const requestId = text(payload?.requestId).trim().slice(0, 128);
    if (payload?.type === ASSET_MANAGER_DISCOVER_TYPE) {
        return liveManagerStates().map((state) => ({
            type: ASSET_MANAGER_TARGET_TYPE,
            requestId,
            ...managerTargetDescriptor(state),
        }));
    }
    if (payload?.type !== ASSET_MANAGER_ADD_TYPE) return [];

    const name = usableName(payload?.name).slice(0, 1024);
    const words = normalizeWords(payload?.trained_words ?? payload?.trainedWords);
    const requestedIds = normalizeManagerTargetIds(payload);
    const sendAll = payload?.all === true
        || text(payload?.all).trim().toLocaleLowerCase() === "true"
        || requestedIds.some((id) => id.toLocaleLowerCase() === "all");
    const live = liveManagerStates();
    const byId = new Map(live.map((state) => [state.managerTargetId, state]));
    let targets;
    if (sendAll) targets = live;
    else if (requestedIds.length) {
        targets = requestedIds
            .filter((id) => id.toLocaleLowerCase() !== "all")
            .map((id) => byId.get(id))
            .filter(Boolean);
    } else {
        const active = activeStudioState();
        targets = active ? [active] : [];
    }
    const request = { name, words, targets, requestedIds, requestId, sendAll };
    const needsCatalogRefresh = Boolean(text(payload?.asset_id).trim())
        && targets.some((state) => !resolveCatalogName(state, name));
    if (!needsCatalogRefresh) return managerAddResponses(request);
    return refreshInstalledLoRACatalog()
        .catch(() => [])
        .then(() => managerAddResponses(request));
}


function nextRowId(existing = new Set()) {
    let id;
    do {
        rowSequence += 1;
        id = typeof globalThis.crypto?.randomUUID === "function"
            ? `lora-${globalThis.crypto.randomUUID()}`
            : `lora-${Date.now().toString(36)}-${rowSequence.toString(36)}`;
    } while (existing.has(id));
    return id;
}


function normalizeRows(rows) {
    if (!Array.isArray(rows)) return [];
    const output = [];
    const ids = new Set();
    const names = new Set();
    for (const candidate of rows) {
        if (output.length >= MAX_ROWS || !candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
        const name = usableName(candidate.name);
        const key = nameKey(name);
        if (!name || names.has(key)) continue;
        let id = text(candidate.id).trim().slice(0, 128);
        if (!id || ids.has(id)) id = nextRowId(ids);
        const words = normalizeWords(candidate.trigger_text);
        ids.add(id);
        names.add(key);
        output.push({
            id,
            name,
            enabled: enabledValue(candidate.enabled),
            strength_model: clampStrength(candidate.strength_model),
            strength_clip: clampStrength(candidate.strength_clip),
            trigger_text: words.join(", "),
            selected_triggers: normalizeSelected(candidate.selected_triggers, words),
        });
    }
    return output;
}


function serializeRows(rows) {
    return JSON.stringify({ version: 1, rows: normalizeRows(rows) });
}


function parseRows(value) {
    const raw = text(value);
    if (!raw.trim()) return { kind: "blank", rows: [] };
    if (raw.length > 2 * 1024 * 1024) return { kind: "oversized", rows: [] };
    try {
        const parsed = JSON.parse(raw);
        if (parsed?.version !== 1 || !Array.isArray(parsed.rows)) return { kind: "invalid", rows: [] };
        return { kind: "valid", rows: normalizeRows(parsed.rows) };
    } catch {
        return { kind: "invalid", rows: [] };
    }
}


function catalogValues(node) {
    let values = widget(node, "lora_name")?.options?.values;
    if (typeof values === "function") {
        try { values = values(); } catch { values = []; }
    }
    if (!Array.isArray(values)) return [];
    const names = [];
    const seen = new Set();
    for (const value of values) {
        const name = usableName(value);
        const key = nameKey(name);
        if (!name || seen.has(key)) continue;
        names.push(name);
        seen.add(key);
    }
    return names.sort((left, right) => left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" }));
}


function modelSourcePickerState(node) {
    const records = sortedModelSources(node, app).filter(
        (record) => !LORA_STUDIO_NODE_IDS.has(nodeType(record?.node)),
    );
    return {
        records,
        resolution: resolvedModelSource(node, records, app, "model"),
        selection: currentModelSelection(node, app, "model"),
    };
}


function installStyles() {
    installStyleOnce(STYLE_ID, `
        .awiw-lora-v3-panel {
            --awiw-lora-v3-row-height:34px;
            --awiw-lora-v3-row-gap:4px;
            --awiw-lora-v3-row-viewport-padding-block:2px;
            --awiw-lora-v3-three-row-height:calc(var(--awiw-lora-v3-row-height) * 3 + var(--awiw-lora-v3-row-gap) * 2 + var(--awiw-lora-v3-row-viewport-padding-block));
            --awiw-lora-v3-row-control-height:var(--awiw-v3-control-height-utility);
            --awiw-lora-v3-strength-width:51px;
            --awiw-lora-v3-picker-height:190px;
            --awiw-lora-v3-trigger-viewport-height:79px;
        }
        .awiw-lora-v3-stack { display:flex; flex:1 1 auto; flex-direction:column; min-width:0; min-height:0; }
        .awiw-lora-v3-stack-tools {
            display:flex; align-items:center; justify-content:space-between;
            gap:var(--awiw-v3-field-gap); margin-bottom:var(--awiw-v3-field-gap);
        }
        .awiw-lora-v3-add-toggle,.awiw-lora-v3-all {
            min-height:var(--awiw-v3-control-height-utility); padding:0 var(--awiw-v3-content-gap);
            box-sizing:border-box; white-space:nowrap;
        }
        .awiw-lora-v3-add-toggle[aria-expanded="true"] { border-color:var(--awiw-v3-accent); color:var(--awiw-v3-text); background:var(--awiw-v3-accent-soft); }
        .awiw-lora-v3-add-drawer {
            display:grid; grid-template-rows:auto auto auto minmax(0,1fr);
            flex:0 0 var(--awiw-lora-v3-picker-height); width:100%;
            height:var(--awiw-lora-v3-picker-height); min-width:0;
            min-height:var(--awiw-lora-v3-picker-height); max-height:var(--awiw-lora-v3-picker-height);
            gap:var(--awiw-v3-field-gap); margin-bottom:var(--awiw-v3-field-gap);
            padding:var(--awiw-v3-field-gap); overflow:hidden;
            border:1px solid var(--awiw-v3-border-subtle); border-radius:10px;
            background:var(--awiw-v3-surface-recessed);
        }
        .awiw-lora-v3-add-drawer[hidden] { display:none; }
        .awiw-lora-v3-add-title {
            color:var(--awiw-v3-accent); font-size:var(--awiw-v3-font-label);
            font-weight:780; letter-spacing:.045em;
        }
        .awiw-lora-v3-panel .awiw-lora-v3-search {
            width:100%; height:var(--awiw-v3-control-height-configure); min-width:0;
            box-sizing:border-box; padding:0 var(--awiw-v3-field-gap)!important;
            font-size:var(--awiw-v3-font-control);
        }
        .awiw-lora-v3-family-filters {
            display:flex; width:100%; min-width:0; max-width:100%; align-items:center;
            gap:4px; overflow-x:auto; overflow-y:hidden; overscroll-behavior-x:contain;
            padding:1px 0 3px; box-sizing:border-box; scrollbar-width:thin;
            scrollbar-color:color-mix(in srgb,var(--awiw-v3-accent) 34%,transparent) transparent;
        }
        .awiw-lora-v3-family-filter {
            flex:0 0 auto; min-height:var(--awiw-v3-control-height-utility);
            padding:0 var(--awiw-v3-field-gap); border-radius:999px!important;
            white-space:nowrap; font-size:var(--awiw-v3-font-action)!important;
        }
        .awiw-lora-v3-family-filter[aria-pressed="true"] {
            border-color:color-mix(in srgb,var(--awiw-v3-accent) 68%,var(--awiw-v3-border-control));
            color:var(--awiw-v3-text); background:var(--awiw-v3-accent-soft);
        }
        .awiw-lora-v3-family-count {
            margin-left:4px; color:var(--awiw-v3-faint); font-size:var(--awiw-v3-font-meta);
        }
        .awiw-lora-v3-add-results[data-awiw-v3-density="dense"] {
            display:grid; flex:1 1 0; min-height:0; min-width:0; align-content:start; gap:4px;
            overflow-x:hidden; overflow-y:auto; overscroll-behavior:contain; padding-right:2px;
        }
        .awiw-lora-v3-add-results[data-awiw-v3-density="dense"] .awiw-lora-v3-add-result {
            width:100%; min-height:var(--awiw-v3-control-height-compact);
            padding:4px var(--awiw-v3-field-gap); box-sizing:border-box; overflow:hidden;
            text-align:left; text-overflow:ellipsis; white-space:nowrap; }
        .awiw-lora-v3-add-empty {
            padding:var(--awiw-v3-content-gap); color:var(--awiw-v3-faint);
            font-size:var(--awiw-v3-font-meta); text-align:center;
        }
        .awiw-lora-v3-add-results[data-awiw-v3-density="dense"] .awiw-lora-v3-add-progress {
            width:100%; min-height:var(--awiw-v3-control-height-utility);
            padding:4px var(--awiw-v3-field-gap); color:var(--awiw-v3-faint);
            font-size:var(--awiw-v3-font-meta); text-align:center;
        }
        .awiw-lora-v3-add-progress[data-tone="warning"] { color:var(--awiw-v3-warning); }
        .awiw-lora-v3-editor select,.awiw-lora-v3-editor input,.awiw-lora-v3-editor textarea { width:100%; min-width:0; box-sizing:border-box; }
        .awiw-lora-v3-stack button,.awiw-lora-v3-editor button,.awiw-lora-v3-triggers button {
            appearance:none; border:1px solid var(--awiw-v3-border-control);
            color:var(--awiw-v3-muted); background:var(--awiw-v3-control);
            font-family:inherit; font-size:var(--awiw-v3-font-action); line-height:1.15;
            font-weight:780; cursor:pointer;
        }
        .awiw-lora-v3-stack button:disabled,.awiw-lora-v3-triggers button:disabled { cursor:default; }
        .awiw-lora-v3-rows[data-awiw-v3-density="dense"] {
            display:grid; flex:1 1 auto; height:auto;
            min-height:var(--awiw-v3-control-height-compact); max-height:none;
            align-content:start; gap:var(--awiw-lora-v3-row-gap);
            margin-bottom:var(--awiw-v3-field-gap); overflow-x:hidden; overflow-y:auto;
            overscroll-behavior:contain; padding:1px 2px 1px 0;
        }
        .awiw-lora-v3-rows[data-visible-rows="1"] { min-height:var(--awiw-lora-v3-row-height); }
        .awiw-lora-v3-rows[data-visible-rows="2"] {
            min-height:calc(var(--awiw-lora-v3-row-height) * 2 + var(--awiw-lora-v3-row-gap));
        }
        .awiw-lora-v3-rows[data-visible-rows="3"] {
            flex:1 1 var(--awiw-lora-v3-three-row-height);
            height:var(--awiw-lora-v3-three-row-height);
            min-height:var(--awiw-lora-v3-three-row-height); max-height:none;
        }
        .awiw-lora-v3-stack[data-picker-open="true"] .awiw-lora-v3-rows { display:none; }
        .awiw-lora-v3-empty {
            display:grid; height:100%; min-height:var(--awiw-v3-control-height-compact);
            place-items:center; margin:0; padding:var(--awiw-v3-content-padding);
            border:1px dashed var(--awiw-v3-border-subtle); border-radius:10px;
            color:var(--awiw-v3-faint); font-size:var(--awiw-v3-font-meta); text-align:center;
        }
        .awiw-lora-v3-rows[data-awiw-v3-density="dense"] .awiw-lora-v3-row {
            display:grid;
            grid-template-columns:var(--awiw-lora-v3-row-control-height) minmax(0,1fr)
                var(--awiw-lora-v3-strength-width) var(--awiw-lora-v3-row-control-height)
                var(--awiw-lora-v3-row-control-height);
            gap:var(--awiw-lora-v3-row-gap); align-items:center;
            height:var(--awiw-lora-v3-row-height); min-height:var(--awiw-lora-v3-row-height);
            max-height:var(--awiw-lora-v3-row-height); padding:3px 4px;
            box-sizing:border-box; overflow:hidden;
            border:1px solid var(--awiw-v3-border-subtle); border-radius:6px;
            background:var(--awiw-v3-surface-recessed);
        }
        .awiw-lora-v3-row.is-selected { border-color:var(--awiw-v3-accent); box-shadow:inset 2px 0 0 var(--awiw-v3-accent); }
        .awiw-lora-v3-row[data-enabled="false"] .awiw-lora-v3-row__select,
        .awiw-lora-v3-row[data-enabled="false"] .awiw-lora-v3-row__strength { opacity:.58; }
        .awiw-lora-v3-row[data-dragging="true"] { opacity:.4; }
        .awiw-lora-v3-row[data-drop-position="before"] { box-shadow:inset 0 2px 0 var(--awiw-v3-accent); }
        .awiw-lora-v3-row[data-drop-position="after"] { box-shadow:inset 0 -2px 0 var(--awiw-v3-accent); }
        .awiw-lora-v3-rows[data-awiw-v3-density="dense"] .awiw-lora-v3-row > * {
            height:var(--awiw-lora-v3-row-control-height);
            min-height:var(--awiw-lora-v3-row-control-height);
            max-height:var(--awiw-lora-v3-row-control-height); box-sizing:border-box;
        }
        .awiw-lora-v3-row__select { min-width:0; padding:0 6px; overflow:hidden; border-color:transparent!important;
            background:transparent!important; text-align:left; cursor:ew-resize!important;
            touch-action:pan-y; user-select:none; }
        .awiw-lora-v3-row__select strong {
            display:block; overflow:hidden; color:var(--awiw-v3-text);
            font-size:var(--awiw-v3-font-body); font-weight:650;
            text-overflow:ellipsis; white-space:nowrap; }
        .awiw-lora-v3-row__icon {
            width:var(--awiw-lora-v3-row-control-height);
            height:var(--awiw-lora-v3-row-control-height); padding:0; border-radius:6px!important;
        }
        .awiw-lora-v3-row__strength {
            width:var(--awiw-lora-v3-strength-width)!important;
            height:var(--awiw-lora-v3-row-control-height)!important;
            min-height:var(--awiw-lora-v3-row-control-height)!important;
            max-height:var(--awiw-lora-v3-row-control-height)!important;
            padding:0 4px!important; font-size:var(--awiw-v3-font-control)!important;
            text-align:right; font-variant-numeric:tabular-nums; }
        .awiw-lora-v3-row__drag { cursor:grab!important; touch-action:none; }
        .awiw-lora-v3-row__drag:active { cursor:grabbing!important; }
        .awiw-lora-v3-row__enabled {
            appearance:none; width:var(--awiw-lora-v3-row-control-height);
            height:var(--awiw-lora-v3-row-control-height); margin:0; padding:0; cursor:pointer;
            border:1px solid var(--awiw-v3-border-control); border-radius:6px; background:
                radial-gradient(circle at center, transparent 0 4px, transparent 4.5px), var(--awiw-v3-control); }
        .awiw-lora-v3-row__enabled:checked { border-color:color-mix(in srgb,var(--awiw-v3-accent) 58%,var(--awiw-v3-border-control));
            background:radial-gradient(circle at center,var(--awiw-v3-accent) 0 4px,transparent 4.5px),var(--awiw-v3-accent-soft); }
        .awiw-lora-v3-triggers {
            display:grid; flex:0 0 auto; min-width:0; gap:var(--awiw-v3-field-gap);
            margin:0 0 var(--awiw-v3-field-gap); padding:var(--awiw-v3-field-gap);
            border:1px solid var(--awiw-v3-border-subtle); border-radius:10px;
            background:var(--awiw-v3-surface-recessed);
        }
        .awiw-lora-v3-trigger-head {
            display:flex; min-height:var(--awiw-v3-control-height-utility);
            align-items:center; justify-content:space-between; min-width:0;
            gap:var(--awiw-v3-content-gap);
        }
        .awiw-lora-v3-trigger-title {
            color:var(--awiw-v3-muted); font-size:var(--awiw-v3-font-label);
            font-weight:760; letter-spacing:.045em;
        }
        .awiw-lora-v3-trigger-tools { display:flex; align-items:center; gap:var(--awiw-v3-field-gap); }
        .awiw-lora-v3-trigger-all {
            min-height:var(--awiw-v3-control-height-utility); padding:0 6px;
            border-radius:999px!important; font-size:var(--awiw-v3-font-action)!important;
        }
        .awiw-lora-v3-trigger-count {
            color:var(--awiw-v3-accent); font-size:var(--awiw-v3-font-meta);
            font-weight:760; white-space:nowrap;
        }
        .awiw-lora-v3-trigger-chips {
            display:flex; height:var(--awiw-lora-v3-trigger-viewport-height);
            min-height:var(--awiw-lora-v3-trigger-viewport-height);
            max-height:var(--awiw-lora-v3-trigger-viewport-height); box-sizing:border-box;
            flex-wrap:wrap; align-content:flex-start; overflow-x:hidden; overflow-y:auto;
            overscroll-behavior:contain; gap:4px; padding:4px;
            border:1px solid var(--awiw-v3-border-subtle); border-radius:6px;
            background:var(--awiw-v3-surface);
        }
        .awiw-lora-v3-trigger-chip {
            min-height:var(--awiw-v3-control-height-utility); max-width:100%;
            padding:0 var(--awiw-v3-field-gap); overflow:hidden;
            border-radius:999px!important; font-size:var(--awiw-v3-font-action)!important;
            text-overflow:ellipsis; white-space:nowrap;
        }
        .awiw-lora-v3-trigger-chip.is-active { border-color:color-mix(in srgb,var(--awiw-v3-accent) 68%,var(--awiw-v3-border-control));
            color:var(--awiw-v3-text); background:var(--awiw-v3-accent-soft); }
        .awiw-lora-v3-trigger-empty {
            width:100%; padding:4px; color:var(--awiw-v3-faint);
            font-size:var(--awiw-v3-font-meta); text-align:center;
        }
        .awiw-lora-v3-config-shell {
            display:grid; width:100%; min-width:0; box-sizing:border-box; gap:0;
        }
        .awiw-lora-v3-config-label { font-size:var(--awiw-v3-font-label); }
        .awiw-lora-v3-source-head {
            display:flex; align-items:center; justify-content:space-between;
            min-width:0; gap:var(--awiw-v3-content-gap);
        }
        .awiw-lora-v3-source-state {
            flex:0 0 auto; color:var(--awiw-v3-accent);
            font-size:var(--awiw-v3-font-meta); font-weight:800; letter-spacing:.055em;
        }
        .awiw-lora-v3-source-help { color:var(--awiw-v3-faint); }
        .awiw-lora-v3-panel.awiw-v3-panel--integrated-configure
            .awiw-v3-panel__configure .awiw-lora-v3-selected-name {
            display:block; min-width:0; max-width:100%; overflow:hidden;
            color:var(--awiw-v3-text); font-size:var(--awiw-v3-font-body); font-weight:700;
            text-overflow:ellipsis; white-space:nowrap;
        }
        .awiw-lora-v3-panel .awiw-lora-v3-editor textarea {
            width:100%; resize:none; line-height:1.35;
        }
        .awiw-lora-v3-file-picker {
            display:grid; grid-template-columns:minmax(0,1fr);
            gap:4px; width:100%; min-width:0;
        }
        .awiw-lora-v3-config-shell > .awiw-v3-panel__notice { width:100%; box-sizing:border-box; }
    `);
}


function insertLoRARow(state, value, {
    triggerWords = [],
    selectExisting = false,
    managerMode = false,
    strengthModel = 1,
    strengthClip = 1,
} = {}) {
    const name = usableName(value);
    const words = normalizeWords(triggerWords);
    const triggerText = words.join(", ");
    const outcome = (accepted, message, row = null) => ({
        accepted,
        message,
        rowId: row?.id ?? null,
    });
    if (!name) {
        state.notice = "Choose an installed LoRA";
        state.panel?.sync();
        return outcome(false, state.notice);
    }
    const existing = state.rows.find((row) => nameKey(row.name) === nameKey(name));
    if (existing) {
        state.selectedId = existing.id;
        state.addDrawerOpen = false;
        let message = "Already in this stack";
        if (selectExisting) {
            message = "Selected the existing LoRA";
            if (!text(existing.trigger_text).trim() && triggerText) {
                existing.trigger_text = triggerText;
                existing.selected_triggers = [...words];
                message = "Selected the existing LoRA and added its trigger words";
            }
            state.notice = "";
            persist(state);
        } else {
            state.notice = message;
            state.panel?.sync();
        }
        state.panel?.layout?.setView("compact");
        return outcome(selectExisting || managerMode, message, existing);
    }
    if (state.rows.length >= MAX_ROWS) {
        state.notice = STACK_LIMIT_NOTICE;
        state.addDrawerOpen = true;
        state.panel?.layout?.prepareView("lora-picker");
        state.panel?.sync();
        state.panel?.layout?.setView("lora-picker");
        return outcome(false, state.notice);
    }
    const row = {
        id: nextRowId(new Set(state.rows.map((candidate) => candidate.id))),
        name,
        enabled: true,
        strength_model: clampStrength(strengthModel),
        strength_clip: clampStrength(strengthClip),
        trigger_text: triggerText,
        selected_triggers: [...words],
    };
    state.rows.push(row);
    state.selectedId = row.id;
    state.pendingRevealId = row.id;
    state.addDrawerOpen = false;
    state.notice = "";
    persist(state);
    state.panel?.layout?.setView("compact");
    return outcome(true, "Added to the selected LoRA Studio", row);
}


function hydrateEmptyRowTriggers(state, rowId, name) {
    const panel = state.panel;
    return loadAssetTriggerCatalog()
        .then((triggersByName) => {
            if (!panel || panel.disposed || state.panel !== panel
                || text(panel.readWidget("lora_stack_json")) !== state.serialized) return false;
            const row = state.rows.find((candidate) => candidate.id === rowId);
            if (!row || nameKey(row.name) !== nameKey(name) || text(row.trigger_text).trim()) return false;
            const words = [...(triggersByName.get(nameKey(name)) ?? [])];
            if (!words.length) return false;
            row.trigger_text = words.join(", ");
            row.selected_triggers = [...words];
            persist(state);
            return true;
        })
        .catch(() => false);
}


function createStackView(state) {
    const root = element("section", "awiw-lora-v3-stack");
    const tools = element("div", "awiw-lora-v3-stack-tools");
    const allButton = element("button", "awiw-lora-v3-all", "ALL ON");
    allButton.type = "button";
    allButton.title = "Enable every LoRA";
    allButton.addEventListener("keydown", (event) => event.stopPropagation());
    const addButton = element("button", "awiw-lora-v3-add-toggle", "+ ADD");
    addButton.type = "button";
    addButton.setAttribute?.("aria-expanded", "false");
    addButton.setAttribute?.("aria-label", "Add an installed LoRA");
    addButton.addEventListener("keydown", (event) => event.stopPropagation());
    tools.append(allButton, addButton);
    const drawer = element("div", "awiw-lora-v3-add-drawer");
    drawer.hidden = true;
    drawer.append(element("div", "awiw-lora-v3-add-title", "INSTALLED LORAS"));
    const search = element("input", "awiw-lora-v3-search");
    search.type = "search";
    search.placeholder = "Search model folders or filenames";
    search.setAttribute?.("aria-label", "Search installed LoRAs");
    const familyFilters = element("div", "awiw-lora-v3-family-filters");
    familyFilters.setAttribute?.("role", "group");
    familyFilters.setAttribute?.("aria-label", "Filter LoRAs by model family");
    familyFilters.title = "Model-family filters use local LoRA metadata";
    const results = element("div", "awiw-lora-v3-add-results");
    results.dataset.awiwV3Density = "dense";
    results.setAttribute?.("aria-label", "Unused installed LoRAs");
    const pickerProgress = element("button", "awiw-lora-v3-add-progress");
    pickerProgress.type = "button";
    pickerProgress.setAttribute?.("aria-live", "polite");
    const picker = {
        emptyText: "",
        familyKey: "all",
        familySignature: "",
        limitReached: false,
        names: [],
        progress: pickerProgress,
        renderedCount: 0,
        signature: "",
    };
    drawer.append(search, familyFilters, results);
    const rows = element("div", "awiw-lora-v3-rows");
    rows.dataset.awiwV3Density = "dense";
    rows.dataset.awiwV3ScrollRegion = "true";
    rows.tabIndex = -1;
    rows.setAttribute?.("aria-label", "LoRA stack");
    root.append(tools, drawer, rows);
    for (const target of [root, rows, drawer, search, familyFilters, results]) {
        for (const eventName of ["wheel", "pointerdown", "mousedown", "keydown", "contextmenu"]) {
            target.addEventListener(eventName, (event) => event.stopPropagation());
        }
    }
    search.addEventListener("input", () => state.panel?.sync());
    results.addEventListener("scroll", () => {
        if (!state.addDrawerOpen || picker.limitReached || picker.renderedCount >= picker.names.length) return;
        const scrollHeight = Number(results.scrollHeight) || 0;
        const clientHeight = Number(results.clientHeight) || 0;
        const scrollTop = Number(results.scrollTop) || 0;
        if (
            scrollHeight > clientHeight
            && scrollTop + clientHeight < scrollHeight - PICKER_SCROLL_THRESHOLD
        ) return;
        renderPickerBatch(state);
    });
    pickerProgress.addEventListener("click", () => renderPickerBatch(state));
    pickerProgress.addEventListener("keydown", (event) => event.stopPropagation());
    addButton.addEventListener("click", () => {
        const opening = !state.addDrawerOpen;
        const catalogRequest = opening ? loadAssetTriggerCatalog() : null;
        state.addDrawerOpen = opening;
        if (opening && state.panel?.details?.open) {
            state.panel.details.open = false;
        }
        if (opening) state.panel?.layout?.prepareView("lora-picker");
        state.panel?.sync();
        state.panel?.layout?.setView(opening ? "lora-picker" : "compact");
        if (opening) {
            search.focus?.();
            catalogRequest
                .then(() => null, () => null)
                .then(() => state.panel?.sync());
        }
    });
    allButton.addEventListener("click", () => {
        if (!state.rows.length) return;
        const enable = state.rows.some((row) => !row.enabled);
        for (const row of state.rows) row.enabled = enable;
        persist(state);
    });
    const addName = (value) => {
        const name = usableName(value);
        const words = cachedTriggerWords(name);
        const result = insertLoRARow(state, name, { triggerWords: words });
        if (result.accepted) {
            search.value = "";
            if (!words.length && result.rowId) hydrateEmptyRowTriggers(state, result.rowId, name);
        }
        return result;
    };
    return { root, tools, allButton, addButton, drawer, search, familyFilters, results, addName, picker, rows };
}


function currentRow(state) {
    return state.rows.find((row) => row.id === state.selectedId) ?? state.rows[0] ?? null;
}


function writeWidgetIfChanged(state, name, value) {
    if (state.panel.readWidget(name) === value) return false;
    state.panel.writeWidget(name, value);
    return true;
}


function mirrorExecutionWidgets(state) {
    const active = state.rows.find((row) => row.enabled) ?? null;
    writeWidgetIfChanged(state, "lora_name", active?.name ?? NO_LORA);
    writeWidgetIfChanged(state, "strength_model", active?.strength_model ?? 0);
    writeWidgetIfChanged(state, "strength_clip", active?.strength_clip ?? 0);
}


function canonicalizeState(state) {
    state.rows = normalizeRows(state.rows);
    const selected = currentRow(state);
    state.selectedId = selected?.id ?? null;
    state.serialized = serializeRows(state.rows);
    writeWidgetIfChanged(state, "lora_stack_json", state.serialized);
    mirrorExecutionWidgets(state);
}


function materializeStrengthDrafts(state) {
    const drafts = [...(state.strengthDrafts ?? [])];
    state.strengthDrafts?.clear();
    for (const [rowId, draft] of drafts) {
        linkedRowStrength(state, rowId, draft.value);
    }
}


function persist(state, { clearNotice = true, preserveEditing = false } = {}) {
    const draftTransaction = state.strengthDrafts?.size && !state.activeGraphMutation
        ? beginGraphMutation(state) : null;
    try {
        materializeStrengthDrafts(state);
        if (clearNotice) state.notice = "";
        state.suppressStackRender = preserveEditing;
        try { canonicalizeState(state); } finally { state.suppressStackRender = false; }
        if (!preserveEditing) state.panel.sync();
    } finally {
        finishGraphMutation(draftTransaction);
    }
}


function beginGraphMutation(state) {
    if (state?.activeGraphMutation && !state.activeGraphMutation.closed) {
        return { closed: false, nested: true };
    }
    const node = state?.node ?? null;
    const graph = node?.graph ?? app?.canvas?.graph ?? app?.graph ?? null;
    const canvas = app?.canvas ?? null;
    let owner = "";
    if (typeof canvas?.emitBeforeChange === "function" && typeof canvas?.emitAfterChange === "function") {
        try { canvas.emitBeforeChange(); owner = "canvas"; } catch { /* use graph fallback */ }
    }
    if (!owner && typeof graph?.beforeChange === "function") {
        try { graph.beforeChange(); owner = "graph"; } catch { /* change() remains available */ }
    }
    const transaction = { canvas, closed: false, graph, node, owner, state };
    if (state) state.activeGraphMutation = transaction;
    return transaction;
}


function finishGraphMutation(transaction) {
    if (!transaction || transaction.closed) return;
    transaction.closed = true;
    if (transaction.nested) return;
    const { canvas, graph, node, owner } = transaction;
    if (transaction.state?.activeGraphMutation === transaction) {
        transaction.state.activeGraphMutation = null;
    }
    node?.setDirtyCanvas?.(true, true);
    if (owner === "canvas") {
        try { canvas.emitAfterChange(); } catch { graph?.change?.(); }
        return;
    }
    if (owner === "graph") {
        try { graph?.afterChange?.(); } catch { /* the graph still owns the mutation */ }
    }
    graph?.change?.();
}


function linkedRowStrength(state, rowId, value) {
    const row = state.rows.find((candidate) => candidate.id === rowId);
    if (!row) return false;
    const next = clampStrength(value, row.strength_model);
    if (Object.is(row.strength_model, next) && Object.is(row.strength_clip, next)) return false;
    row.strength_model = next;
    row.strength_clip = next;
    return true;
}


function scrubbedStrength(value, deltaX, fine = false) {
    const pixelsPerStep = fine
        ? STRENGTH_SCRUB_FINE_PIXELS_PER_STEP
        : STRENGTH_SCRUB_PIXELS_PER_STEP;
    const steps = Math.trunc(Number(deltaX) / pixelsPerStep);
    const next = clampStrength(Number(value) + steps * STRENGTH_SCRUB_STEP, value);
    return Number(next.toFixed(2));
}


function samePointer(gesture, event) {
    return Boolean(gesture && (gesture.pointerId === undefined
        || event?.pointerId === undefined || event.pointerId === gesture.pointerId));
}


function primaryPointer(event) {
    return event?.isPrimary !== false && (event?.button === undefined || Number(event.button) === 0);
}


function stackRowElements(rows) {
    return Array.from(rows?.children ?? []).filter((entry) => Boolean(entry?.dataset?.rowId));
}


function revealStackRow(rows, rowId) {
    const target = stackRowElements(rows).find((entry) => entry.dataset.rowId === rowId);
    if (!target) return false;
    const viewportRect = rows.getBoundingClientRect?.();
    const targetRect = target.getBoundingClientRect?.();
    if (!viewportRect || !targetRect) return false;
    const scrollTop = Number(rows.scrollTop) || 0;
    const clientHeight = Number(rows.clientHeight)
        || Number(viewportRect.bottom) - Number(viewportRect.top);
    if (!(clientHeight > 0)) return false;
    let next = scrollTop;
    if (Number(targetRect.top) < Number(viewportRect.top)) {
        next += Number(targetRect.top) - Number(viewportRect.top);
    } else if (Number(targetRect.bottom) > Number(viewportRect.bottom)) {
        next += Number(targetRect.bottom) - Number(viewportRect.bottom);
    }
    const maximum = Math.max(0, (Number(rows.scrollHeight) || 0) - clientHeight);
    next = Math.max(0, Math.min(maximum, next));
    if (Math.abs(next - scrollTop) < 0.5) return false;
    rows.scrollTop = next;
    return true;
}


function revealPendingStackRow(state) {
    const rowId = state.pendingRevealId;
    if (!rowId) return false;
    state.pendingRevealId = null;
    const reveal = () => {
        if (state.panel?.disposed) return false;
        return revealStackRow(state.stackView?.rows, rowId);
    };
    const revealed = reveal();
    globalThis.requestAnimationFrame?.(() => { reveal(); });
    return revealed;
}


function restoreReorderFocus(state, rowId) {
    if (state.panel?.disposed) return;
    const handle = stackRowElements(state.stackView?.rows)
        .find((entry) => entry.dataset.rowId === rowId)?.children?.[3];
    if (typeof handle?.focus !== "function") return;
    try { handle.focus({ preventScroll: true }); } catch { handle.focus(); }
}


function closeActiveStrengthScrub(state) {
    const gesture = state.activeStrengthScrub;
    if (!gesture) return;
    state.activeStrengthScrub = null;
    try { gesture.element?.releasePointerCapture?.(gesture.pointerId); } catch { /* optional */ }
    finishGraphMutation(gesture.transaction);
}


function clearReorderVisuals(state) {
    for (const entry of stackRowElements(state.stackView?.rows)) {
        delete entry.dataset.dragging;
        delete entry.dataset.dropPosition;
    }
}


function clearReorderGesture(state) {
    const gesture = state.reorderGesture;
    state.reorderGesture = null;
    gesture?.removeGlobalListeners?.();
    if (gesture?.scrollFrame != null) globalThis.cancelAnimationFrame?.(gesture.scrollFrame);
    clearReorderVisuals(state);
    try { gesture?.element?.releasePointerCapture?.(gesture.pointerId); } catch { /* optional */ }
    return gesture;
}


function markReorderTarget(state, target) {
    clearReorderVisuals(state);
    const source = stackRowElements(state.stackView?.rows)
        .find((entry) => entry.dataset.rowId === state.reorderGesture?.rowId);
    if (source) source.dataset.dragging = "true";
    if (target?.element) target.element.dataset.dropPosition = target.position;
}


function pointerReorderTarget(state, rowId, clientY) {
    const y = Number(clientY);
    if (!Number.isFinite(y)) return null;
    const candidates = stackRowElements(state.stackView?.rows)
        .filter((entry) => entry.dataset.rowId !== rowId);
    if (!candidates.length) return { element: null, position: "after", targetIndex: 0 };
    for (let index = 0; index < candidates.length; index += 1) {
        const element = candidates[index];
        const rect = element.getBoundingClientRect?.();
        if (!rect) continue;
        const top = Number(rect.top);
        const bottom = Number(rect.bottom);
        if (!Number.isFinite(top) || !Number.isFinite(bottom)) continue;
        if (y < top + (bottom - top) / 2) {
            return { element, position: "before", targetIndex: index };
        }
    }
    return { element: candidates.at(-1), position: "after", targetIndex: candidates.length };
}


function autoScrollReorderViewport(state, clientY) {
    const rows = state.stackView?.rows;
    const rect = rows?.getBoundingClientRect?.();
    const y = Number(clientY);
    if (!rect || !Number.isFinite(y)) return false;
    const top = Number(rect.top);
    const bottom = Number(rect.bottom);
    if (!Number.isFinite(top) || !Number.isFinite(bottom) || bottom <= top) return false;
    const direction = y < top + REORDER_SCROLL_EDGE ? -1
        : y > bottom - REORDER_SCROLL_EDGE ? 1 : 0;
    if (!direction) return false;
    const current = Number(rows.scrollTop) || 0;
    const maximum = Math.max(0, (Number(rows.scrollHeight) || 0) - (Number(rows.clientHeight) || 0));
    const next = Math.max(0, Math.min(maximum, current + direction * REORDER_SCROLL_STEP));
    if (next === current) return false;
    rows.scrollTop = next;
    return true;
}


function syncStateFromWidgets(state) {
    const raw = text(state.panel.readWidget("lora_stack_json"));
    if (raw === state.serialized) {
        if (!state.strengthDrafts?.size) mirrorExecutionWidgets(state);
        return;
    }
    state.strengthDrafts?.clear();
    const parsed = parseRows(raw);
    if (parsed.kind === "valid") {
        state.rows = parsed.rows;
        state.notice = "";
    } else if (parsed.kind === "blank" || parsed.kind === "invalid") {
        const name = usableName(state.panel.readWidget("lora_name"));
        state.rows = name ? [{
            id: nextRowId(), name, enabled: true,
            strength_model: clampStrength(state.panel.readWidget("strength_model")),
            strength_clip: clampStrength(state.panel.readWidget("strength_clip")),
            trigger_text: "", selected_triggers: [],
        }] : [];
        state.notice = parsed.kind === "invalid"
            ? "Invalid serialized stack was normalized to its concrete LoRA values"
            : "";
    } else {
        state.rows = [];
        state.notice = "Oversized serialized stack was ignored";
    }
    if (!state.rows.some((row) => row.id === state.selectedId)) state.selectedId = state.rows[0]?.id ?? null;
    canonicalizeState(state);
}


function moveRow(state, rowId, targetIndex, { restoreFocus = false } = {}) {
    const index = state.rows.findIndex((row) => row.id === rowId);
    const target = Math.max(0, Math.min(state.rows.length - 1, Math.trunc(Number(targetIndex))));
    if (index < 0 || !Number.isFinite(target) || index === target) return false;
    const transaction = beginGraphMutation(state);
    try {
        const [row] = state.rows.splice(index, 1);
        state.rows.splice(target, 0, row);
        state.pendingRevealId = rowId;
        persist(state);
    } finally {
        finishGraphMutation(transaction);
    }
    if (restoreFocus) restoreReorderFocus(state, rowId);
    return true;
}


function pickerResultButton(state, name) {
    const button = element("button", "awiw-lora-v3-add-result", name);
    button.type = "button";
    button.title = name;
    button.setAttribute?.("aria-label", `Add ${name}`);
    button.addEventListener("click", () => state.stackView.addName(name));
    return button;
}


function renderPickerFamilyFilters(state, catalog) {
    const { familyFilters, picker } = state.stackView;
    const options = familyFilterOptions(catalog, assetTriggerCache.familiesByName);
    if (picker.familyKey !== "all" && !options.some((family) => family.key === picker.familyKey)) {
        picker.familyKey = "all";
    }
    const showLoading = !options.length && Boolean(assetTriggerCache.promise);
    const signature = JSON.stringify([
        assetTriggerCache.generation,
        options.map(({ key, code, label, count }) => [key, code, label, count]),
        showLoading,
    ]);
    if (picker.familySignature === signature && familyFilters.children?.length) {
        for (const control of Array.from(familyFilters.children)) {
            if (!control.dataset?.familyKey) continue;
            control.setAttribute?.("aria-pressed", String(control.dataset.familyKey === picker.familyKey));
        }
        return;
    }
    const scrollLeft = Number(familyFilters.scrollLeft) || 0;
    const activeElement = globalThis.document?.activeElement;
    const ownsFocus = Array.from(familyFilters.children ?? []).includes(activeElement)
        || Boolean(activeElement && familyFilters.contains?.(activeElement));
    const focusedKey = ownsFocus ? activeElement?.dataset?.familyKey ?? "" : "";
    const addButton = (family, count = null) => {
        const all = family.key === "all";
        const label = all ? "ALL" : family.code;
        const accessibleLabel = all
            ? "Show every installed LoRA"
            : `${family.label} · ${count ?? 0} installed`;
        const control = element("button", "awiw-lora-v3-family-filter", label);
        control.type = "button";
        control.dataset.familyKey = family.key;
        control.title = accessibleLabel;
        control.setAttribute?.("aria-label", accessibleLabel);
        control.setAttribute?.("aria-pressed", String(picker.familyKey === family.key));
        if (count !== null) {
            control.append(element("span", "awiw-lora-v3-family-count", String(count)));
        }
        control.addEventListener("click", () => {
            if (picker.familyKey === family.key) return;
            picker.familyKey = family.key;
            state.notice = "";
            state.panel?.sync();
        });
        control.addEventListener("keydown", (event) => {
            event.stopPropagation();
            const controls = Array.from(familyFilters.children ?? []).filter(
                (entry) => entry.classList?.contains?.("awiw-lora-v3-family-filter") && !entry.disabled,
            );
            const index = controls.indexOf(control);
            let target = -1;
            if (event.key === "Home") target = 0;
            else if (event.key === "End") target = controls.length - 1;
            else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                target = index <= 0 ? controls.length - 1 : index - 1;
            } else if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                target = index < 0 || index === controls.length - 1 ? 0 : index + 1;
            }
            if (target < 0) return;
            event.preventDefault();
            controls[target]?.focus?.();
        });
        familyFilters.append(control);
    };
    familyFilters.replaceChildren();
    addButton({ key: "all", code: "ALL", label: "All model families" });
    for (const family of options) addButton(family, family.count);
    if (showLoading) {
        const loading = element("button", "awiw-lora-v3-family-filter", "METADATA…");
        loading.type = "button";
        loading.disabled = true;
        loading.setAttribute?.("aria-live", "polite");
        loading.setAttribute?.("aria-label", "Reading synchronized model-family metadata");
        familyFilters.append(loading);
    }
    picker.familySignature = signature;
    familyFilters.scrollLeft = scrollLeft;
    if (focusedKey) {
        Array.from(familyFilters.children ?? [])
            .find((entry) => entry.dataset?.familyKey === focusedKey)
            ?.focus?.();
    }
}


function renderPickerBatch(state, { reset = false } = {}) {
    const view = state.stackView;
    const { picker, results } = view;
    if (reset) {
        picker.renderedCount = 0;
        results.scrollTop = 0;
    }
    if (picker.limitReached) {
        picker.progress.disabled = true;
        picker.progress.dataset.tone = "warning";
        picker.progress.textContent = STACK_LIMIT_NOTICE;
        picker.progress.title = STACK_LIMIT_NOTICE;
        results.dataset.renderedCount = "0";
        results.dataset.totalCount = "0";
        results.dataset.hasMore = "false";
        results.replaceChildren(picker.progress);
        return;
    }
    const total = picker.names.length;
    if (!total) {
        results.dataset.renderedCount = "0";
        results.dataset.totalCount = "0";
        results.dataset.hasMore = "false";
        results.replaceChildren(element("div", "awiw-lora-v3-add-empty", picker.emptyText));
        return;
    }
    const start = reset ? 0 : picker.renderedCount;
    const end = Math.min(total, start + PICKER_RENDER_BATCH);
    const nextButtons = picker.names.slice(start, end).map(
        (name) => pickerResultButton(state, name),
    );
    picker.renderedCount = end;
    const hasMore = end < total;
    const progressText = hasMore
        ? `${end} of ${total} shown · Scroll or click for more`
        : `All ${total} available LoRAs shown`;
    picker.progress.disabled = !hasMore;
    picker.progress.dataset.tone = "";
    picker.progress.textContent = progressText;
    picker.progress.title = progressText;
    results.dataset.renderedCount = String(end);
    results.dataset.totalCount = String(total);
    results.dataset.hasMore = String(hasMore);
    if (!reset && typeof picker.progress.before === "function") {
        // In a real browser, keep the existing result DOM in place so loading
        // the next batch cannot reset native scroll or keyboard focus. The
        // focused SHOW MORE button remains connected while new rows are placed
        // immediately before it.
        picker.progress.before(...nextButtons);
    } else {
        // The frontend test harness has no DOM remove()/insertBefore(). Preserve
        // the same node identities while modeling the browser append path.
        const retained = reset
            ? []
            : Array.from(results.children ?? []).filter(
                (entry) => entry.classList?.contains?.("awiw-lora-v3-add-result"),
            );
        results.replaceChildren(...retained, ...nextButtons, picker.progress);
    }
}


function syncStackView(state) {
    if (state.suppressStackRender) return;
    if (state.strengthDrafts?.size && text(state.panel.readWidget("lora_stack_json")) === state.serialized) return;
    closeActiveStrengthScrub(state);
    syncStateFromWidgets(state);
    const drawerOpen = Boolean(state.addDrawerOpen);
    state.stackView.root.dataset.pickerOpen = String(drawerOpen);
    state.stackView.drawer.hidden = !drawerOpen;
    state.stackView.addButton.setAttribute?.("aria-expanded", String(drawerOpen));
    const limitReached = state.rows.length >= MAX_ROWS;
    state.stackView.addButton.title = limitReached
        ? STACK_LIMIT_NOTICE
        : "Add an installed LoRA";
    if (!drawerOpen) {
        state.stackView.search.disabled = false;
        state.stackView.picker.emptyText = "";
        state.stackView.picker.limitReached = false;
        state.stackView.picker.names = [];
        state.stackView.picker.renderedCount = 0;
        state.stackView.picker.signature = "";
        state.stackView.picker.familySignature = "";
        state.stackView.familyFilters.replaceChildren();
        state.stackView.results.replaceChildren();
        delete state.stackView.results.dataset.renderedCount;
        delete state.stackView.results.dataset.totalCount;
        delete state.stackView.results.dataset.hasMore;
    } else if (limitReached) {
        renderPickerFamilyFilters(state, catalogValues(state.node));
        state.stackView.search.disabled = true;
        const signature = `limit:${state.rows.length}`;
        const reset = state.stackView.picker.signature !== signature
            || !(state.stackView.results.children?.length);
        state.stackView.picker.emptyText = STACK_LIMIT_NOTICE;
        state.stackView.picker.limitReached = true;
        state.stackView.picker.names = [];
        state.stackView.picker.signature = signature;
        if (reset) renderPickerBatch(state, { reset: true });
    } else {
        state.stackView.search.disabled = false;
        const catalog = catalogValues(state.node);
        renderPickerFamilyFilters(state, catalog);
        const existing = new Set(state.rows.map((row) => nameKey(row.name)));
        const query = text(state.stackView.search.value).trim().toLocaleLowerCase();
        const unused = filterLoRACatalog(catalog, { existing });
        const available = filterLoRACatalog(catalog, {
            existing,
            familyByName: assetTriggerCache.familiesByName,
            familyKey: state.stackView.picker.familyKey,
            query,
        });
        const signature = JSON.stringify([
            assetTriggerCache.generation,
            state.stackView.picker.familyKey,
            query,
            available,
        ]);
        const reset = state.stackView.picker.signature !== signature
            || !(state.stackView.results.children?.length);
        state.stackView.picker.emptyText = !catalog.length
            ? "No installed LoRAs were reported"
            : !unused.length
                ? "All installed LoRAs are already in this stack"
                : state.stackView.picker.familyKey === "all"
                    ? "No unused installed LoRA matches this search"
                    : "No unused installed LoRA matches this model family and search";
        state.stackView.picker.limitReached = false;
        state.stackView.picker.names = available;
        state.stackView.picker.signature = signature;
        if (reset) renderPickerBatch(state, { reset: true });
    }
    const activeCount = state.rows.filter((row) => row.enabled).length;
    const allEnabled = state.rows.length > 0 && activeCount === state.rows.length;
    state.stackView.allButton.disabled = !state.rows.length;
    state.stackView.allButton.textContent = allEnabled ? "ALL OFF" : "ALL ON";
    state.stackView.allButton.title = allEnabled ? "Disable every LoRA" : "Enable every LoRA";
    const entries = state.rows.map((row, index) => {
        const rowId = row.id;
        const root = element("div", `awiw-lora-v3-row${row.id === state.selectedId ? " is-selected" : ""}`);
        root.dataset.rowId = rowId;
        root.dataset.enabled = String(row.enabled);
        const enabled = element("input", "awiw-lora-v3-row__enabled");
        enabled.type = "checkbox";
        enabled.checked = row.enabled;
        enabled.title = row.enabled ? "Disable this LoRA" : "Enable this LoRA";
        enabled.setAttribute?.("aria-label", `${row.enabled ? "Disable" : "Enable"} ${row.name}`);
        enabled.addEventListener("keydown", (event) => event.stopPropagation());
        enabled.addEventListener("change", () => {
            const current = state.rows.find((candidate) => candidate.id === rowId);
            if (!current) return;
            current.enabled = Boolean(enabled.checked);
            persist(state);
        });
        const select = element("button", "awiw-lora-v3-row__select");
        select.type = "button";
        const rowDetails = `${row.name} · model ${row.strength_model} · CLIP ${row.strength_clip}${row.trigger_text ? ` · triggers ${row.trigger_text}` : ""}`;
        select.title = `${rowDetails} · Click to select · drag left or right to adjust linked strength · Shift for fine control`;
        select.setAttribute?.("aria-label", `Select ${rowDetails}. Drag left or right to adjust linked model and CLIP strength; hold Shift for fine control`);
        select.addEventListener("keydown", (event) => event.stopPropagation());
        const filename = element("strong", "", basename(row.name));
        filename.title = row.name;
        select.append(filename);
        let suppressSelectClick = false;
        let strengthScrub = null;
        const matchesStrengthScrub = (event) => state.activeStrengthScrub === strengthScrub
            && samePointer(strengthScrub, event);
        const finishStrengthScrub = (event) => {
            if (!matchesStrengthScrub(event)) return false;
            const gesture = strengthScrub;
            strengthScrub = null;
            state.activeStrengthScrub = null;
            if (gesture.transaction) suppressSelectClick = true;
            try { select.releasePointerCapture?.(gesture.pointerId); } catch { /* capture is optional */ }
            if (gesture.transaction) {
                try { persist(state); } finally { finishGraphMutation(gesture.transaction); }
            }
            return true;
        };
        select.addEventListener("pointerdown", (event) => {
            if (!primaryPointer(event)) return;
            const startX = Number(event?.clientX);
            if (!Number.isFinite(startX)) return;
            const current = state.rows.find((candidate) => candidate.id === rowId);
            if (!current) return;
            closeActiveStrengthScrub(state);
            strengthScrub = {
                element: select,
                pointerId: event?.pointerId,
                startStrength: current.strength_model,
                startX,
                transaction: null,
            };
            state.activeStrengthScrub = strengthScrub;
            try { select.setPointerCapture?.(event?.pointerId); } catch { /* capture is optional */ }
            event?.stopPropagation?.();
        });
        select.addEventListener("pointermove", (event) => {
            if (!matchesStrengthScrub(event)) return;
            const deltaX = Number(event?.clientX) - strengthScrub.startX;
            if (!Number.isFinite(deltaX)) return;
            if (Math.abs(deltaX) < POINTER_GESTURE_THRESHOLD) return;
            event?.stopPropagation?.();
            const fine = Boolean(event?.shiftKey);
            const next = scrubbedStrength(strengthScrub.startStrength, deltaX, fine);
            const current = state.rows.find((candidate) => candidate.id === rowId);
            if (!current || (Object.is(current.strength_model, next) && Object.is(current.strength_clip, next))) return;
            event?.preventDefault?.();
            strengthScrub.transaction ??= beginGraphMutation(state);
            if (!linkedRowStrength(state, rowId, next)) return;
            state.selectedId = rowId;
            strength.value = text(next);
            persist(state, { preserveEditing: true });
        });
        select.addEventListener("pointerup", (event) => {
            if (!matchesStrengthScrub(event)) return;
            if (strengthScrub.transaction) {
                event?.preventDefault?.();
                event?.stopPropagation?.();
            }
            finishStrengthScrub(event);
        });
        select.addEventListener("pointercancel", (event) => {
            if (!matchesStrengthScrub(event)) return;
            event?.preventDefault?.();
            event?.stopPropagation?.();
            finishStrengthScrub(event);
        });
        select.addEventListener("lostpointercapture", (event) => { finishStrengthScrub(event); });
        select.addEventListener("click", (event) => {
            if (suppressSelectClick) {
                suppressSelectClick = false;
                event?.preventDefault?.();
                event?.stopPropagation?.();
                return;
            }
            state.selectedId = rowId;
            state.panel.sync();
        });
        const strength = element("input", "awiw-lora-v3-row__strength");
        strength.type = "number";
        strength.min = "-100";
        strength.max = "100";
        strength.step = "0.01";
        strength.value = text(row.strength_model);
        strength.title = "Set the same model and CLIP strength";
        strength.setAttribute?.("aria-label", `${row.name} linked model and CLIP strength`);
        strength.addEventListener("keydown", (event) => event.stopPropagation());
        const applyStrengthDraft = () => {
            const value = Number(strength.value);
            if (!Number.isFinite(value)) return false;
            const current = state.rows.find((candidate) => candidate.id === rowId);
            if (!current) return false;
            const next = clampStrength(value, current.strength_model);
            const changed = !Object.is(current.strength_model, next) || !Object.is(current.strength_clip, next);
            if (!changed) state.strengthDrafts.delete(rowId);
            else state.strengthDrafts.set(rowId, { value: next });
            return changed;
        };
        const commitStrengthDraft = () => {
            applyStrengthDraft();
            if (!state.strengthDrafts.has(rowId)) return;
            const transaction = beginGraphMutation(state);
            try {
                // A focus change fires change/blur between pointerdown and click.
                // Keep the current row controls mounted so that first click is
                // delivered to the control the user actually pressed.
                persist(state, { preserveEditing: true });
                const committed = state.rows.find((candidate) => candidate.id === rowId);
                if (committed) strength.value = text(committed.strength_model);
            } finally {
                finishGraphMutation(transaction);
            }
        };
        strength.addEventListener("input", applyStrengthDraft);
        strength.addEventListener("change", commitStrengthDraft);
        strength.addEventListener("blur", commitStrengthDraft);
        const drag = element("button", "awiw-lora-v3-row__icon awiw-lora-v3-row__drag", "⠿");
        drag.type = "button";
        drag.draggable = false;
        drag.title = "Drag to reorder · Alt+Up or Alt+Down";
        drag.setAttribute?.("aria-label", `Reorder ${row.name}`);
        drag.setAttribute?.("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
        drag.addEventListener("keydown", (event) => {
            event.stopPropagation?.();
            if (!event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
            event.preventDefault?.();
            moveRow(state, rowId, index + (event.key === "ArrowUp" ? -1 : 1), { restoreFocus: true });
        });
        const matchesReorderPointer = (event) => (
            state.reorderGesture?.rowId === rowId && samePointer(state.reorderGesture, event)
        );
        const cleanupPointerReorder = (event) => {
            if (!matchesReorderPointer(event)) return null;
            return clearReorderGesture(state);
        };
        const updateReorderTarget = (gesture) => {
            const target = pointerReorderTarget(state, rowId, gesture.clientY);
            if (!target) return;
            gesture.targetIndex = target.targetIndex;
            markReorderTarget(state, target);
        };
        const queueReorderAutoScroll = (gesture) => {
            if (gesture.scrollFrame != null || typeof globalThis.requestAnimationFrame !== "function") return;
            gesture.scrollFrame = globalThis.requestAnimationFrame(() => {
                gesture.scrollFrame = null;
                if (state.reorderGesture !== gesture || !gesture.active) return;
                if (!autoScrollReorderViewport(state, gesture.clientY)) return;
                updateReorderTarget(gesture);
                queueReorderAutoScroll(gesture);
            });
        };
        const handleReorderPointerMove = (event) => {
            if (!matchesReorderPointer(event)) return;
            const gesture = state.reorderGesture;
            const deltaX = Number(event?.clientX) - gesture.startX;
            const deltaY = Number(event?.clientY) - gesture.startY;
            if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return;
            if (!gesture.active && Math.hypot(deltaX, deltaY) < POINTER_GESTURE_THRESHOLD) return;
            gesture.active = true;
            gesture.clientY = Number(event?.clientY);
            event?.preventDefault?.();
            event?.stopPropagation?.();
            autoScrollReorderViewport(state, gesture.clientY);
            updateReorderTarget(gesture);
            queueReorderAutoScroll(gesture);
        };
        const handleReorderPointerUp = (event) => {
            if (!matchesReorderPointer(event)) return;
            const gesture = state.reorderGesture;
            if (gesture.active) event?.preventDefault?.();
            event?.stopPropagation?.();
            cleanupPointerReorder(event);
            if (gesture.active) moveRow(state, rowId, gesture.targetIndex);
        };
        const handleReorderPointerCancel = (event) => {
            if (!matchesReorderPointer(event)) return;
            event?.preventDefault?.();
            event?.stopPropagation?.();
            cleanupPointerReorder(event);
        };
        drag.addEventListener("pointerdown", (event) => {
            if (!primaryPointer(event)) return;
            const startX = Number(event?.clientX);
            const startY = Number(event?.clientY);
            if (!Number.isFinite(startX) || !Number.isFinite(startY)) return;
            clearReorderGesture(state);
            const gesture = {
                active: false, clientY: startY, element: drag, pointerId: event?.pointerId,
                rowId, scrollFrame: null, startX, startY, targetIndex: index,
            };
            state.reorderGesture = gesture;
            const globalTarget = globalThis;
            globalTarget.addEventListener?.("pointermove", handleReorderPointerMove, true);
            globalTarget.addEventListener?.("pointerup", handleReorderPointerUp, true);
            globalTarget.addEventListener?.("pointercancel", handleReorderPointerCancel, true);
            globalTarget.addEventListener?.("blur", handleReorderPointerCancel, true);
            gesture.removeGlobalListeners = () => {
                globalTarget.removeEventListener?.("pointermove", handleReorderPointerMove, true);
                globalTarget.removeEventListener?.("pointerup", handleReorderPointerUp, true);
                globalTarget.removeEventListener?.("pointercancel", handleReorderPointerCancel, true);
                globalTarget.removeEventListener?.("blur", handleReorderPointerCancel, true);
            };
            try { drag.setPointerCapture?.(event?.pointerId); } catch { /* window fallback remains */ }
            event?.preventDefault?.();
            event?.stopPropagation?.();
        });
        drag.addEventListener("pointermove", handleReorderPointerMove);
        drag.addEventListener("pointerup", handleReorderPointerUp);
        drag.addEventListener("pointercancel", handleReorderPointerCancel);
        const remove = element("button", "awiw-lora-v3-row__icon awiw-lora-v3-row__remove", "×");
        remove.type = "button";
        remove.title = "Remove this LoRA";
        remove.addEventListener("keydown", (event) => event.stopPropagation());
        remove.addEventListener("click", () => {
            state.rows.splice(index, 1);
            if (state.selectedId === row.id) state.selectedId = state.rows[Math.min(index, state.rows.length - 1)]?.id ?? null;
            persist(state);
        });
        root.append(enabled, select, strength, drag, remove);
        return root;
    });
    state.stackView.rows.dataset.visibleRows = String(Math.min(3, Math.max(1, entries.length)));
    state.stackView.rows.replaceChildren(...(entries.length ? entries : [element("div", "awiw-lora-v3-empty", "Add an installed LoRA to build the stack.")]));
    revealPendingStackRow(state);
}


function promptActiveRows(rows) {
    return (Array.isArray(rows) ? rows : []).filter((row) => (
        row.enabled
        && (Number(row.strength_model) !== 0 || Number(row.strength_clip) !== 0)
    ));
}


function triggerEntries(rows) {
    const byKey = new Map();
    const entries = [];
    for (const row of promptActiveRows(rows)) {
        for (const word of normalizeWords(row.trigger_text)) {
            const key = word.toLocaleLowerCase();
            let entry = byKey.get(key);
            if (!entry) {
                entry = { key, word, sources: [] };
                byKey.set(key, entry);
                entries.push(entry);
            }
            entry.sources.push(row);
        }
    }
    return entries;
}


function triggerMode(state) {
    const mode = text(state.panel.readWidget("trigger_mode")).trim().toLowerCase();
    return ["all", "selected", "none"].includes(mode) ? mode : "all";
}


function triggerEntryActive(entry, mode = "all") {
    if (mode === "all") return true;
    if (mode === "none") return false;
    return entry.sources.some((row) => {
        const words = normalizeWords(row.trigger_text);
        return normalizeSelected(row.selected_triggers, words)
            .some((word) => word.toLocaleLowerCase() === entry.key);
    });
}


function sourceNames(rows) {
    const names = [];
    const seen = new Set();
    for (const row of rows) {
        const name = basename(row.name);
        const key = name.toLocaleLowerCase();
        if (!name || seen.has(key)) continue;
        seen.add(key);
        names.push(name);
    }
    return names.join(", ");
}


function setTriggerMode(state, mode) {
    const normalized = ["all", "selected", "none"].includes(mode) ? mode : "all";
    writeWidgetIfChanged(state, "trigger_mode", normalized);
    state.panel.sync();
    return normalized;
}


function toggleTrigger(state, triggerKey) {
    const entries = triggerEntries(state.rows);
    const entry = entries.find((candidate) => candidate.key === text(triggerKey).toLocaleLowerCase());
    if (!entry) return false;
    const mode = triggerMode(state);
    const shouldEnable = !triggerEntryActive(entry, mode);
    const activeRows = promptActiveRows(state.rows);
    if (mode === "all" || mode === "none") {
        for (const row of activeRows) {
            const words = normalizeWords(row.trigger_text);
            row.selected_triggers = mode === "all" ? [...words] : [];
        }
    }
    for (const row of entry.sources) {
        const words = normalizeWords(row.trigger_text);
        const selectedKeys = new Set(
            normalizeSelected(row.selected_triggers, words)
                .map((word) => word.toLocaleLowerCase()),
        );
        if (shouldEnable) selectedKeys.add(entry.key);
        else selectedKeys.delete(entry.key);
        row.selected_triggers = words.filter((word) => selectedKeys.has(word.toLocaleLowerCase()));
    }
    writeWidgetIfChanged(state, "trigger_mode", "selected");
    persist(state);
    return true;
}


function createTriggerView(state) {
    const root = element("section", "awiw-lora-v3-triggers");
    root.setAttribute?.("aria-label", "Active LoRA trigger words");
    const head = element("div", "awiw-lora-v3-trigger-head");
    const title = element("span", "awiw-lora-v3-trigger-title", "TRIGGER WORDS");
    const tools = element("div", "awiw-lora-v3-trigger-tools");
    const allButton = element("button", "awiw-lora-v3-trigger-all", "ALL ON");
    allButton.type = "button";
    allButton.addEventListener("keydown", (event) => event.stopPropagation());
    const count = element("span", "awiw-lora-v3-trigger-count", "0/0 ON");
    tools.append(allButton, count);
    head.append(title, tools);
    const chips = element("div", "awiw-lora-v3-trigger-chips");
    chips.setAttribute?.("role", "group");
    chips.setAttribute?.("aria-label", "Active LoRA trigger words");
    root.append(head, chips);
    for (const target of [root, chips]) {
        for (const eventName of ["wheel", "pointerdown", "mousedown", "keydown", "contextmenu"]) {
            target.addEventListener(eventName, (event) => event.stopPropagation());
        }
    }
    allButton.addEventListener("click", () => {
        const entries = triggerEntries(state.rows);
        if (!entries.length) return;
        const mode = triggerMode(state);
        const anyActive = entries.some((entry) => triggerEntryActive(entry, mode));
        setTriggerMode(state, anyActive ? "none" : "all");
    });
    const sync = () => {
        const entries = triggerEntries(state.rows);
        const mode = triggerMode(state);
        const activeCount = entries.filter((entry) => triggerEntryActive(entry, mode)).length;
        const anyActive = activeCount > 0;
        allButton.disabled = !entries.length;
        allButton.textContent = anyActive ? "ALL OFF" : "ALL ON";
        allButton.title = `${anyActive ? "Turn off" : "Turn on"} all active LoRA trigger words`;
        allButton.setAttribute?.("aria-pressed", String(anyActive));
        count.textContent = `${activeCount}/${entries.length} ON`;
        chips.replaceChildren(...(entries.length ? entries.map((entry) => {
            const active = triggerEntryActive(entry, mode);
            const chip = element(
                "button",
                `awiw-lora-v3-trigger-chip${active ? " is-active" : ""}`,
                entry.word,
            );
            chip.type = "button";
            chip.title = `${active ? "Remove" : "Include"} “${entry.word}”. Sources: ${sourceNames(entry.sources)}`;
            chip.setAttribute?.("aria-pressed", String(active));
            chip.addEventListener("keydown", (event) => event.stopPropagation());
            chip.addEventListener("click", () => toggleTrigger(state, entry.key));
            return chip;
        }) : [element("div", "awiw-lora-v3-trigger-empty", "No trigger words from active LoRAs")]));
    };
    return { root, allButton, count, chips, sync };
}


function updateTriggerText(row, value) {
    const previousWords = normalizeWords(row.trigger_text);
    const previousKeys = new Set(previousWords.map((word) => word.toLocaleLowerCase()));
    const selectedKeys = new Set(
        normalizeSelected(row.selected_triggers, previousWords)
            .map((word) => word.toLocaleLowerCase()),
    );
    const nextWords = normalizeWords(value);
    row.trigger_text = nextWords.join(", ");
    row.selected_triggers = nextWords.filter((word) => {
        const key = word.toLocaleLowerCase();
        return !previousKeys.has(key) || selectedKeys.has(key);
    });
}


function createEditor(state) {
    const root = element("div", "awiw-lora-v3-config-shell");
    const selectedSection = createV3PanelSection({
        title: "Selected LoRA",
        note: "No LoRA selected",
        columns: 2,
        noteLayout: "stacked",
    });
    const configHead = selectedSection.head;
    configHead.classList.add("awiw-lora-v3-config-head");
    selectedSection.title.classList.add("awiw-lora-v3-config-label");
    const selectedName = selectedSection.note;
    selectedName.classList.add("awiw-lora-v3-selected-name");
    const editor = selectedSection.body;
    editor.classList.add("awiw-lora-v3-editor");
    const field = (label, control, wide = false) => {
        const wrapper = element(
            "label",
            `awiw-v3-panel__field${wide ? " awiw-v3-panel__field--wide is-wide" : ""}`,
        );
        const labelRow = element("span", "awiw-v3-panel__label-row");
        labelRow.append(element("span", "awiw-v3-panel__label", label));
        wrapper.append(labelRow, control);
        editor.append(wrapper);
        return wrapper;
    };
    const filePicker = element("div", "awiw-lora-v3-file-picker");
    const fileSearch = element("input");
    fileSearch.type = "search";
    fileSearch.placeholder = "Filter installed files";
    fileSearch.setAttribute?.("aria-label", "Filter installed LoRA files");
    const name = element("select");
    name.setAttribute?.("aria-label", "Selected LoRA file");
    filePicker.append(fileSearch, name);
    const model = element("input"); model.type = "number"; model.min = "-100"; model.max = "100"; model.step = "0.01";
    const clip = element("input"); clip.type = "number"; clip.min = "-100"; clip.max = "100"; clip.step = "0.01";
    const triggers = element("textarea");
    triggers.placeholder = "Comma-separated trigger words or prompt fragments";
    triggers.setAttribute?.("aria-label", "Trigger words");
    field("LoRA file", filePicker, true);
    field("Model strength", model);
    field("CLIP strength", clip);
    field("Edit triggers", triggers, true);
    const notice = createV3PanelNotice();
    notice.root.classList.add("awiw-v3-panel__field--wide");
    editor.append(notice.root);
    root.append(selectedSection.root);
    for (const control of [fileSearch, name, model, clip, triggers]) {
        for (const eventName of ["wheel", "pointerdown", "mousedown", "keydown", "contextmenu"]) {
            control.addEventListener(eventName, (event) => event.stopPropagation());
        }
    }
    const patchRow = (changes, { preserveEditing = false } = {}) => {
        const row = currentRow(state);
        if (!row) return;
        if (Object.hasOwn(changes, "trigger_text")) {
            updateTriggerText(row, changes.trigger_text);
            delete changes.trigger_text;
        }
        Object.assign(row, changes);
        persist(state, { preserveEditing });
    };
    fileSearch.addEventListener("input", () => state.panel.sync());
    name.addEventListener("change", () => {
        const row = currentRow(state);
        const nextName = usableName(name.value);
        if (!row || !nextName) return;
        const duplicate = state.rows.some((candidate) => (
            candidate !== row && nameKey(candidate.name) === nameKey(nextName)
        ));
        if (duplicate) {
            state.notice = "Already in this stack";
            state.panel.sync();
            return;
        }
        patchRow({ name: nextName });
    });
    model.addEventListener("input", () => {
        const value = Number(model.value);
        if (Number.isFinite(value)) patchRow({ strength_model: clampStrength(value) }, { preserveEditing: true });
    });
    clip.addEventListener("input", () => {
        const value = Number(clip.value);
        if (Number.isFinite(value)) patchRow({ strength_clip: clampStrength(value) }, { preserveEditing: true });
    });
    triggers.addEventListener("input", () => patchRow(
        { trigger_text: triggers.value },
        { preserveEditing: true },
    ));
    model.addEventListener("change", () => patchRow({
        strength_model: clampStrength(model.value, currentRow(state)?.strength_model),
    }));
    clip.addEventListener("change", () => patchRow({
        strength_clip: clampStrength(clip.value, currentRow(state)?.strength_clip),
    }));
    triggers.addEventListener("change", () => patchRow({ trigger_text: triggers.value }));
    let renderedFileOptions = null;
    const sync = () => {
        const row = currentRow(state);
        selectedName.textContent = row?.name ?? "No LoRA selected";
        selectedName.title = row?.name ?? "";
        const otherNames = new Set(state.rows.filter((candidate) => candidate !== row).map((candidate) => nameKey(candidate.name)));
        const query = text(fileSearch.value).trim().toLocaleLowerCase();
        const catalog = catalogValues(state.node).filter((entry) => (
            !otherNames.has(nameKey(entry))
            && (!query || entry.toLocaleLowerCase().includes(query) || nameKey(entry) === nameKey(row?.name))
        ));
        const options = row && !catalog.some((entry) => nameKey(entry) === nameKey(row.name)) ? [row.name, ...catalog] : catalog;
        if (!renderedFileOptions || renderedFileOptions.length !== options.length
            || options.some((entry, index) => entry !== renderedFileOptions[index])) {
            name.replaceChildren(...options.map((entry) => { const option = element("option", "", entry); option.value = entry; return option; }));
            renderedFileOptions = options;
        }
        name.value = row?.name ?? "";
        name.title = row?.name ?? "";
        const activeElement = globalThis.document?.activeElement;
        if (activeElement !== model) model.value = row ? text(row.strength_model) : "";
        if (activeElement !== clip) clip.value = row ? text(row.strength_clip) : "";
        if (activeElement !== triggers) triggers.value = row?.trigger_text ?? "";
        for (const control of [fileSearch, name, model, clip, triggers]) control.disabled = !row;
        if (state.notice) notice.set(state.notice, "warning");
        else if (!row) notice.set("Choose or add a LoRA before editing.", "info");
        else notice.clear();
    };
    const insertSource = (sourceRoot) => root.replaceChildren(sourceRoot, selectedSection.root);
    return { root, editor, selectedName, fileSearch, name, model, clip, triggers, notice, insertSource, sync };
}


function createSourceSection(state) {
    const section = createV3PanelSection({
        title: "Model source",
        note: "Waiting for a MODEL source.",
        columns: 1,
        noteLayout: "stacked",
    });
    const root = section.root;
    root.classList.add("awiw-lora-v3-model-source-card");
    section.title.classList.add("awiw-lora-v3-config-label");
    const titleRow = element("div", "awiw-lora-v3-source-head");
    const sourceMode = element("span", "awiw-lora-v3-source-state", "AUTO");
    titleRow.append(section.title, sourceMode);
    const sourceStatus = section.note;
    sourceStatus.classList.add("awiw-lora-v3-source-help");
    section.head.replaceChildren(titleRow, sourceStatus);
    const sourceGrid = section.body;
    sourceGrid.classList.add("awiw-lora-v3-source-grid");
    const select = element("select");
    select.setAttribute?.("aria-label", "LoRA Studio MODEL source");
    sourceGrid.append(select);
    const sourceView = { records: [] };
    const choose = () => {
        const value = text(select.value);
        if ([MODEL_SOURCE_EXPLICIT_VALUE, MODEL_SOURCE_MISSING_VALUE].includes(value)) return;
        const record = value
            ? sourceView.records.find((candidate) => modelSourceKey(candidate) === value) ?? null
            : null;
        if (value && !record) return;
        setModelSelection(state.node, record, app, "model");
        const clipOutput = record?.node?.outputs?.[1];
        const clipRecord = record && MODEL_STUDIO_NODE_IDS.has(nodeType(record.node))
            ? {
                ...record,
                output: clipOutput,
                outputIndex: 1,
                outputName: text(clipOutput?.name || "clip"),
                displayOutputName: "clip",
            }
            : null;
        setModelSelection(state.node, clipRecord, app, "clip");
        state.panel.sync();
    };
    select.addEventListener("change", choose);
    for (const eventName of ["wheel", "pointerdown", "mousedown", "keydown", "contextmenu"]) {
        select.addEventListener(eventName, (event) => event.stopPropagation());
    }
    for (const eventName of ["focus", "pointerdown"]) {
        select.addEventListener(eventName, () => state.panel.sync());
    }
    const sync = () => {
        const picker = modelSourcePickerState(state.node);
        const { records, resolution } = picker;
        sourceView.records = records;
        const options = [];
        if (resolution.status === "explicit") {
            const option = element("option", "", "Explicit MODEL wire");
            option.value = MODEL_SOURCE_EXPLICIT_VALUE;
            options.push(option);
        } else if (resolution.status === "missing-selection") {
            const option = element("option", "", "Unavailable saved MODEL source");
            option.value = MODEL_SOURCE_MISSING_VALUE;
            options.push(option);
        }
        const autoLabel = resolution.status === "resolved" && resolution.record
            ? `Auto · ${modelSourceName(resolution.record)}`
            : "Auto · one Model Studio primary";
        const autoOption = element("option", "", autoLabel);
        autoOption.value = MODEL_SOURCE_AUTO_VALUE;
        options.push(autoOption);
        for (const record of records) {
            const option = element("option", "", modelSourceName(record));
            option.value = modelSourceKey(record);
            options.push(option);
        }
        select.replaceChildren(...options);
        if (resolution.status === "explicit") select.value = MODEL_SOURCE_EXPLICIT_VALUE;
        else if (resolution.status === "missing-selection") select.value = MODEL_SOURCE_MISSING_VALUE;
        else if (resolution.status === "selected" && resolution.record) select.value = modelSourceKey(resolution.record);
        else select.value = MODEL_SOURCE_AUTO_VALUE;
        select.disabled = resolution.status === "explicit";
        const modeLabels = {
            explicit: "WIRE",
            selected: "SELECTED",
            resolved: "AUTO",
            ambiguous: "CHOOSE",
            "missing-selection": "MISSING",
            missing: "MISSING",
        };
        sourceMode.textContent = modeLabels[resolution.status] ?? "AUTO";
        const labels = {
            explicit: "Visible MODEL wire overrides the saved wireless selection.",
            selected: "Saved exact output selection.",
            resolved: "Auto resolved from one eligible Model Studio.",
            ambiguous: `Choose an exact output; Auto has ${resolution.candidates?.length ?? 0} matches.`,
            "missing-selection": "Saved exact MODEL output is unavailable.",
            missing: "Add a source, choose an output, or draw a wire.",
        };
        sourceStatus.textContent = labels[resolution.status] ?? "Waiting for a MODEL source.";
        sourceStatus.title = sourceStatus.textContent;
        select.title = options.find((option) => option.value === select.value)?.textContent ?? "";
    };
    return { root, select, sourceMode, sourceStatus, records: sourceView, sync, choose };
}


function installPanel(node) {
    if (!isCanonicalNode(node) || typeof node.addDOMWidget !== "function") return null;
    const existing = STATES.get(node);
    if (existing?.panel && !existing.panel.disposed) {
        const domWidget = existing.panel.domWidget;
        const retainedWidgetIsLive = !Array.isArray(node.widgets)
            || node.widgets.includes(domWidget);
        if (retainedWidgetIsLive) return refreshV3PanelLifecycle(existing.panel);
    }
    installStyles();
    const state = existing ?? {
        node,
        rows: [],
        selectedId: null,
        serialized: null,
        notice: "",
        pendingRevealId: null,
        reorderGesture: null,
        activeStrengthScrub: null,
        activeGraphMutation: null,
        strengthDrafts: new Map(),
        addDrawerOpen: false,
        suppressStackRender: false,
    };
    state.addDrawerOpen = Boolean(state.addDrawerOpen);
    state.strengthDrafts ??= new Map();
    state.managerTargetId ||= managerTargetId(node);
    STATES.set(node, state);
    const stackView = createStackView(state);
    state.stackView = stackView;
    const triggerView = createTriggerView(state);
    state.triggerView = triggerView;
    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "LoRA Studio",
        subtitle: "Stack adapters. Tune the mix.",
        identity: "lora",
        widthClass: "wide",
        configurePresentation: V3_PANEL_CONFIGURE_PRESENTATIONS.INTEGRATED,
        status: () => state.rows.length ? `${state.rows.filter((row) => row.enabled).length}/${state.rows.length} ACTIVE` : "EMPTY",
        compactBlocks: [
            { root: stackView.root, flex: { grow: 1 }, sync: () => syncStackView(state) },
            { root: triggerView.root, sync: () => triggerView.sync() },
        ],
        viewRelations: {
            "lora-picker": { base: "compact", mode: "append" },
        },
        configureLabel: () => `Configure · ${state.rows.length} LoRA${state.rows.length === 1 ? "" : "s"} · ${text(widget(node, "trigger_mode")?.value || "all")}`,
        sections: [],
        footer: "Anythingwhatiwant",
    });
    if (!panel) return null;
    panel.root.classList.add("awiw-lora-v3-panel");
    state.panel = panel;
    const captureScrollableStackWheel = (event) => {
        const rows = stackView.rows;
        let target = event?.target ?? null;
        while (target && target !== rows) {
            target = target.parentElement ?? target.parentNode ?? null;
        }
        if (target !== rows) return;
        const scrollHeight = Number(rows.scrollHeight) || 0;
        const clientHeight = Number(rows.clientHeight) || 0;
        if (scrollHeight <= clientHeight + 0.5) return;
        let activeElement = globalThis.document?.activeElement ?? null;
        while (activeElement && activeElement !== panel.root) {
            activeElement = activeElement.parentElement ?? activeElement.parentNode ?? null;
        }
        if (activeElement === panel.root) return;
        rows.focus?.({ preventScroll: true });
    };
    globalThis.addEventListener?.("wheel", captureScrollableStackWheel, {
        capture: true,
        passive: true,
    });
    LIVE_STATES.add(state);
    activeManagerState = state;
    const activateManagerTarget = () => { activeManagerState = state; };
    panel.root.addEventListener("pointerdown", activateManagerTarget, { capture: true });
    panel.addDisposeHook(() => {
        globalThis.removeEventListener?.("wheel", captureScrollableStackWheel, true);
        closeActiveStrengthScrub(state);
        clearReorderGesture(state);
        if (state.strengthDrafts.size) {
            state.strengthDrafts.clear();
            state.serialized = null;
        }
        LIVE_STATES.delete(state);
        if (activeManagerState === state) activeManagerState = liveManagerStates().at(-1) ?? null;
    });
    const editor = createEditor(state);
    state.editor = editor;
    const sources = createSourceSection(state);
    state.sources = sources;
    editor.insertSource(sources.root);
    panel.appendConfigure(editor.root);
    panel.addSyncHook(() => editor.sync());
    panel.addSyncHook(() => sources.sync());
    const selectionHandler = (event) => { if (event?.detail?.node === node) panel.sync(); };
    globalThis.addEventListener?.(WIRELESS_SELECTION_CHANGE_EVENT, selectionHandler);
    panel.addDisposeHook(() => globalThis.removeEventListener?.(WIRELESS_SELECTION_CHANGE_EVENT, selectionHandler));
    const previousConnectionsChange = node.onConnectionsChange;
    const connectionsChange = function (...args) {
        const result = previousConnectionsChange?.apply(this, args);
        if (!panel.disposed) panel.sync();
        return result;
    };
    node.onConnectionsChange = connectionsChange;
    panel.addDisposeHook(() => {
        if (node.onConnectionsChange === connectionsChange) {
            node.onConnectionsChange = previousConnectionsChange;
        }
    });
    panel.sync();
    return panel;
}


function currentTransferContext() {
    if (transferConfiguring) throw transferError("workflow-loading", "Wait for the current workflow to finish loading.");
    const root = app?.canvas?.graph?.rootGraph ?? app?.rootGraph
        ?? app?.graph?.rootGraph ?? app?.graph ?? app?.canvas?.graph;
    if (!root) throw transferError("no-workflow", "Open a ComfyUI workflow first.");
    const workflow = app?.extensionManager?.workflow?.activeWorkflow
        ?? app?.workflowManager?.activeWorkflow ?? null;
    const identity = [workflow?.id, workflow?.tabId, workflow?.tab_id, workflow?.path].map(text).join("\n");
    if (!transferContext || transferContext.root !== root || transferContext.workflow !== workflow
        || transferContext.identity !== identity || transferContext.revision !== transferRevision) {
        transferContext = { root, workflow, identity, revision: transferRevision, token: managerTargetId({ id: "workflow" }) };
    }
    return transferContext;
}


function transferRecords(context) {
    const records = indexLiveGraph(context.root).filter((record) => isCanonicalNode(record.node));
    const counts = new Map();
    for (const record of records) counts.set(record.node, (counts.get(record.node) ?? 0) + 1);
    return records.filter((record) => counts.get(record.node) === 1).map((record) => {
        if (!TRANSFER_TARGET_IDS.has(record.node)) TRANSFER_TARGET_IDS.set(record.node, managerTargetId(record.node));
        return { ...record, targetId: TRANSFER_TARGET_IDS.get(record.node) };
    });
}


function discoverLoRATransferTargets() {
    const context = currentTransferContext();
    return {
        workflowToken: context.token,
        workflowName: text(context.workflow?.name || context.workflow?.title || context.root.title || context.root.name || "Current workflow"),
        targets: transferRecords(context).map(({ node, targetId, scope }) => ({
            targetId,
            nodeId: node.id,
            title: text(node.title || "LoRA Studio"),
            scope: scope || "root",
            rowCount: parseRows(widget(node, "lora_stack_json")?.value).rows.length,
        })),
    };
}


function validateTransferSelection(request, context) {
    if (request.workflowToken !== context.token) throw transferError("stale-workflow", "The workflow changed. Choose a target again.");
    const ids = request.targetIds;
    if (request.create === true) {
        if (ids !== undefined && (!Array.isArray(ids) || ids.length)) throw transferError("invalid-target", "Choose existing targets or create one node.");
        return [];
    }
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX_ROWS
        || ids.some((id) => typeof id !== "string" || !id || id.length > 200)
        || new Set(ids).size !== ids.length) throw transferError("invalid-target", "Choose an exact LoRA Studio target.");
    const live = new Map(transferRecords(context).map((record) => [record.targetId, record]));
    const records = ids.map((id) => live.get(id));
    if (records.some((record) => !record)) throw transferError("stale-target", "A selected LoRA Studio is no longer in this workflow.");
    return records;
}


function createdLoRAPosition(node, root) {
    const canvas = app?.canvas;
    const size = [Number(node.size?.[0]) || 410, Number(node.size?.[1]) || 520];
    const finitePoint = (point) => point && Number.isFinite(Number(point[0])) && Number.isFinite(Number(point[1]));
    if (canvas?.graph === root) {
        let center;
        try {
            const rect = canvas.canvas?.getBoundingClientRect?.();
            if (rect?.width > 0 && rect?.height > 0) {
                center = canvas.convertEventToCanvasOffset?.({
                    clientX: rect.left + rect.width / 2,
                    clientY: rect.top + rect.height / 2,
                });
                if (!finitePoint(center)) center = canvas.convertCanvasToOffset?.([rect.width / 2, rect.height / 2]);
            }
        } catch { /* Older canvas implementations may only expose visible_area. */ }
        if (!finitePoint(center)) {
            const area = canvas.visible_area ?? canvas.ds?.visible_area;
            if (finitePoint(area) && Number(area[2]) > 0 && Number(area[3]) > 0) {
                center = [Number(area[0]) + Number(area[2]) / 2, Number(area[1]) + Number(area[3]) / 2];
            }
        }
        if (finitePoint(center)) return [Number(center[0]) - size[0] / 2, Number(center[1]) - size[1] / 2];
    }
    // A subgraph viewport uses different coordinates. Add beside the root's
    // existing nodes without switching graphs or moving the user's viewport.
    const neighbors = (root?._nodes ?? root?.nodes ?? []).filter((item) => item !== node && finitePoint(item?.pos));
    if (neighbors.length) return [
        Math.max(...neighbors.map((item) => Number(item.pos[0]) + Math.max(0, Number(item.size?.[0]) || 0))) + 48,
        Math.min(...neighbors.map((item) => Number(item.pos[1]))),
    ];
    return [100, 100];
}


async function applyLoRATransfer(request, { isCurrent = () => true } = {}) {
    const context = currentTransferContext();
    validateTransferSelection(request, context);
    const lora = request.lora;
    const name = typeof lora?.name === "string" ? usableName(lora.name) : "";
    if (!name || lora.name.length > 1024) throw transferError("invalid-lora", "Choose an installed LoRA file.");
    const strengthModel = lora.strengthModel ?? 1;
    const strengthClip = lora.strengthClip ?? 1;
    if ([strengthModel, strengthClip].some((value) => typeof value !== "number" || !Number.isFinite(value) || value < -100 || value > 100)) {
        throw transferError("invalid-strength", "LoRA weights must be numbers between -100 and 100.");
    }
    const trainedWords = lora.trainedWords ?? [];
    if (!Array.isArray(trainedWords) || trainedWords.length > MAX_TRIGGER_WORDS
        || trainedWords.some((word) => typeof word !== "string" || word.length > MAX_TRIGGER_LENGTH)) {
        throw transferError("invalid-triggers", "The LoRA trigger words are invalid.");
    }
    // Refresh only the catalog used by this request. The legacy manager refresh
    // updates every mounted panel, including panels in other workflow tabs.
    let catalog;
    try { catalog = objectInfoCatalog(await fetchJson(`/object_info/${encodeURIComponent(NODE_ID)}`)); }
    catch { throw transferError("catalog-unavailable", "ComfyUI could not verify its installed LoRA catalog."); }
    if (!isCurrent() || currentTransferContext() !== context) throw transferError("stale-workflow", "The workflow changed while checking the LoRA.");
    const records = validateTransferSelection(request, context);
    const catalogPath = (value) => text(value).replace(/\\/gu, "/");
    const canonicalName = catalog.find((candidate) => catalogPath(candidate) === catalogPath(name));
    if (!canonicalName) throw transferError("not-installed", "This LoRA is not installed in the connected ComfyUI environment.");
    for (const record of records) {
        const parsed = parseRows(widget(record.node, "lora_stack_json")?.value);
        if (parsed.kind === "invalid" || parsed.kind === "oversized") throw transferError("invalid-stack", "A selected LoRA Studio has invalid saved stack data.");
        if (typeof record.node.addDOMWidget !== "function") throw transferError("unavailable-target", "A selected LoRA Studio cannot be edited.");
        const rows = parsed.kind === "blank" && usableName(widget(record.node, "lora_name")?.value)
            ? [{ name: widget(record.node, "lora_name").value }] : parsed.rows;
        record.alreadyPresent = rows.some((row) => nameKey(row.name) === nameKey(canonicalName));
        if (!record.alreadyPresent && rows.length >= MAX_ROWS) throw transferError("stack-full", STACK_LIMIT_NOTICE);
        const state = STATES.get(record.node);
        if (state?.activeGraphMutation) throw transferError("target-busy", "Finish the current LoRA edit before sending another LoRA.");
    }
    if (records.length && records.every((record) => record.alreadyPresent)) {
        return { workflowToken: context.token, created: false, results: records.map((record) => ({ targetId: record.targetId, status: "already-present", name: canonicalName })) };
    }
    let createdNode = null;
    if (request.create === true) {
        const liteGraph = globalThis.LiteGraph;
        if (typeof liteGraph?.createNode !== "function" || typeof context.root.add !== "function") throw transferError("create-unavailable", "ComfyUI cannot create a LoRA Studio node here.");
        createdNode = liteGraph.createNode(NODE_ID);
        if (!createdNode || !isCanonicalNode(createdNode) || typeof createdNode.addDOMWidget !== "function") throw transferError("create-unavailable", "LoRA Studio is not registered in this ComfyUI frame.");
    }
    const transaction = beginGraphMutation({ node: { graph: context.root } });
    const participants = [];
    const results = [];
    const snapshots = records.map(({ node }) => {
        const state = STATES.get(node);
        return {
            node, values: (node.widgets ?? []).map((item) => [item, item.value]),
            state: state ? {
                rows: normalizeRows(state.rows), serialized: state.serialized,
                selectedId: state.selectedId, notice: state.notice,
                strengthDrafts: new Map(state.strengthDrafts),
            } : null,
        };
    });
    const previousLastNodeId = context.root.last_node_id;
    try {
        if (createdNode) {
            context.root.add(createdNode);
            const record = transferRecords(context).find((candidate) => candidate.node === createdNode);
            if (!record) throw transferError("create-failed", "The new LoRA Studio could not be added to the workflow.");
            records.push(record);
        }
        for (const record of records) {
            if (record.alreadyPresent) {
                results.push({ targetId: record.targetId, status: "already-present", name: canonicalName });
                continue;
            }
            const panel = installPanel(record.node);
            const state = STATES.get(record.node);
            if (!panel || !state) throw transferError("unavailable-target", "A selected LoRA Studio cannot be edited.");
            const loraWidget = widget(record.node, "lora_name");
            if (loraWidget) {
                loraWidget.options ??= {};
                loraWidget.options.values = [...catalog];
            }
            state.activeGraphMutation = transaction;
            participants.push(state);
            const outcome = insertLoRARow(state, canonicalName, { triggerWords: trainedWords, strengthModel, strengthClip });
            if (!outcome.accepted) throw transferError("apply-failed", outcome.message);
            results.push({ targetId: record.targetId, status: "added", rowId: outcome.rowId, name: canonicalName });
        }
        if (createdNode) createdNode.pos = createdLoRAPosition(createdNode, context.root);
    } catch (error) {
        for (const snapshot of snapshots) {
            for (const [item, value] of snapshot.values) item.value = value;
            const state = STATES.get(snapshot.node);
            if (state) {
                if (snapshot.state) Object.assign(state, snapshot.state);
                else state.serialized = null;
                try { state.panel?.sync(); } catch { /* native widget snapshots remain restored */ }
            }
        }
        if (createdNode?.graph === context.root) {
            STATES.get(createdNode)?.panel?.dispose();
            context.root.remove?.(createdNode);
            if (previousLastNodeId !== undefined) context.root.last_node_id = previousLastNodeId;
        }
        throw error;
    } finally {
        for (const state of participants) if (state.activeGraphMutation === transaction) state.activeGraphMutation = null;
        finishGraphMutation(transaction);
    }
    return { workflowToken: context.token, created: Boolean(createdNode), results };
}


function ensureLoRATransferBridge() {
    const scope = globalThis.window;
    if (transferBridge?.scope === scope) return transferBridge;
    transferBridge?.dispose();
    transferBridge = installLoRAHandoffBridge({ scope, discover: discoverLoRATransferTargets, apply: applyLoRATransfer });
    return transferBridge;
}


app.registerExtension({
    name: EXTENSION_NAME,
    init() { ensureLoRATransferBridge(); },
    setup() { ensureLoRATransferBridge(); },
    beforeConfigureGraph() { transferRevision += 1; transferConfiguring = true; },
    afterConfigureGraph() { transferConfiguring = false; },
    nodeCreated(node) {
        installPanel(node);
    },
    loadedGraphNode(node) {
        installPanel(node);
    },
});


export {
    applyLoRATransfer,
    discoverLoRATransferTargets,
    ensureLoRATransferBridge,
    LORA_CATALOG_PATH,
    ASSET_MANAGER_ACK_TYPE,
    ASSET_MANAGER_ADD_TYPE,
    ASSET_MANAGER_DISCOVER_TYPE,
    ASSET_MANAGER_TARGET_TYPE,
    EXTENSION_NAME,
    NODE_ID,
    canonicalModelFamily,
    catalogValues,
    familyFilterOptions,
    familyFromAsset,
    filterLoRACatalog,
    handleManagerRequest,
    hydrateEmptyRowTriggers,
    insertLoRARow,
    installPanel,
    invalidateAssetTriggerCatalog,
    loadAssetTriggerCatalog,
    modelSourcePickerState,
    moveRow,
    normalizeRows,
    normalizeModelFamily,
    parseRows,
    promptActiveRows,
    refreshInstalledLoRACatalog,
    serializeRows,
    toggleTrigger,
    triggerEntries,
    updateTriggerText,
};

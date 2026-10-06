import { UPSCALE_NODE_ID, migrateUpscaleWorkflowNode } from "./upscale_migration.js";

const CANONICAL_NODE_ALIASES = Object.freeze({
    Anythingwhatiwant_ModelStudioMini: "Anythingwhatiwant_ModelStudio",
    Anythingwhatiwant_ModelStudioV3Preview: "Anythingwhatiwant_ModelStudio",
    Anythingwhatiwant_ResolutionPresetMini: "Anythingwhatiwant_ResolutionStudio",
    Anythingwhatiwant_ResolutionPresetV3Preview: "Anythingwhatiwant_ResolutionStudio",
    Anythingwhatiwant_UniversalEmptyLatentMini: "Anythingwhatiwant_EmptyLatentStudio",
    Anythingwhatiwant_UniversalEmptyLatentV3Preview: "Anythingwhatiwant_EmptyLatentStudio",
    Anythingwhatiwant_SamplerStudioMini: "Anythingwhatiwant_SamplerStudio",
    Anythingwhatiwant_SamplerStudioV3Preview: "Anythingwhatiwant_SamplerStudio",
    Anythingwhatiwant_VAEDecodeMini: "Anythingwhatiwant_VAEDecodeStudio",
    Anythingwhatiwant_VAEDecodeV3Preview: "Anythingwhatiwant_VAEDecodeStudio",
    Anythingwhatiwant_PromptEncoderMini: "Anythingwhatiwant_PromptEncoder",
    Anythingwhatiwant_PromptEncoderV3Preview: "Anythingwhatiwant_PromptEncoder",
    Anythingwhatiwant_LoRALoaderMini: "Anythingwhatiwant_LoRAStudio",
    Anythingwhatiwant_LoRALoaderV3Preview: "Anythingwhatiwant_LoRAStudio",
    Anythingwhatiwant_PromptGeneratorMini: "Anythingwhatiwant_PromptGenerator",
    Anythingwhatiwant_PromptGeneratorV3Preview: "Anythingwhatiwant_PromptGenerator",
    Anythingwhatiwant_PromptGeneratorMini_Finalize: "Anythingwhatiwant_PromptGeneratorFinalize",
    Anythingwhatiwant_PromptGeneratorV3Preview_Finalize: "Anythingwhatiwant_PromptGeneratorFinalize",
    Anythingwhatiwant_PromptCleanupMini: "Anythingwhatiwant_PromptCleanup",
    Anythingwhatiwant_PromptCleanupV3Preview: "Anythingwhatiwant_PromptCleanup",
    Anythingwhatiwant_PromptJoinerMini: "Anythingwhatiwant_PromptCombiner",
    Anythingwhatiwant_PromptCombinerV3Preview: "Anythingwhatiwant_PromptCombiner",
    Anythingwhatiwant_TextStringMini: "Anythingwhatiwant_MultilineText",
    Anythingwhatiwant_MultilineTextV3Preview: "Anythingwhatiwant_MultilineText",
    Anythingwhatiwant_SystemPromptLibraryMini: "Anythingwhatiwant_SystemPromptLibrary",
    Anythingwhatiwant_SystemPromptLibraryV3Preview: "Anythingwhatiwant_SystemPromptLibrary",
    Anythingwhatiwant_SeedMemoryMini: "Anythingwhatiwant_SeedMemory",
    Anythingwhatiwant_SeedMemoryV3Preview: "Anythingwhatiwant_SeedMemory",
    Anythingwhatiwant_NumberSliderMini: "Anythingwhatiwant_NumberSlider",
    Anythingwhatiwant_NumberSliderV3Preview: "Anythingwhatiwant_NumberSlider",
    Anythingwhatiwant_ShowAnyMini: "Anythingwhatiwant_AnyValueToText",
    Anythingwhatiwant_ShowAnyV3Preview: "Anythingwhatiwant_AnyValueToText",
    Anythingwhatiwant_PromptBoardMini: "Anythingwhatiwant_PromptCardLibrary",
    Anythingwhatiwant_PromptBoardV3Preview: "Anythingwhatiwant_PromptCardLibrary",
    Anythingwhatiwant_SmartDetailerMini: "Anythingwhatiwant_ImageRefiner",
    Anythingwhatiwant_SmartDetailerV3Preview: "Anythingwhatiwant_ImageRefiner",
    Anythingwhatiwant_SmartDetailerMiniFinalize: "Anythingwhatiwant_ImageRefinerFinalize",
    Anythingwhatiwant_SmartDetailerV3PreviewFinalize: "Anythingwhatiwant_ImageRefinerFinalize",
    Anythingwhatiwant_UpscaleStudioV3Preview: "Anythingwhatiwant_UpscaleStudio",
    Anythingwhatiwant_PreviewImageMini: "Anythingwhatiwant_ImagePreview",
    Anythingwhatiwant_PreviewImageV3Preview: "Anythingwhatiwant_ImagePreview",
    Anythingwhatiwant_GenerationArchiveMini: "Anythingwhatiwant_GenerationArchive",
    Anythingwhatiwant_GenerationArchiveV3Preview: "Anythingwhatiwant_GenerationArchive",
    FancyTimerNode: "Anythingwhatiwant_WorkflowTimer",
    Anythingwhatiwant_GroupBypasserMini: "Anythingwhatiwant_GroupBypassControl",
});

const PREVIEW_NODE_ALIASES = new Set(
    Object.keys(CANONICAL_NODE_ALIASES).filter((value) => value.includes("V3Preview")),
);

const CANONICAL_DISPLAY_NAMES = Object.freeze({
    Anythingwhatiwant_ModelStudio: "Model Studio",
    Anythingwhatiwant_ResolutionStudio: "Resolution Studio",
    Anythingwhatiwant_EmptyLatentStudio: "Empty Latent Studio",
    Anythingwhatiwant_SamplerStudio: "Sampler Studio",
    Anythingwhatiwant_VAEDecodeStudio: "VAE Decode Studio",
    Anythingwhatiwant_PromptEncoder: "Prompt Encoder",
    Anythingwhatiwant_LoRAStudio: "LoRA Studio",
    Anythingwhatiwant_PromptGenerator: "Prompt Generator",
    Anythingwhatiwant_PromptGeneratorFinalize: "Prompt Generator Finalize",
    Anythingwhatiwant_PromptCleanup: "Prompt Cleanup",
    Anythingwhatiwant_PromptCombiner: "Prompt Combiner",
    Anythingwhatiwant_MultilineText: "Multiline Text",
    Anythingwhatiwant_SystemPromptLibrary: "System Prompt Library",
    Anythingwhatiwant_SeedMemory: "Seed Memory",
    Anythingwhatiwant_NumberSlider: "Number Slider",
    Anythingwhatiwant_AnyValueToText: "Any Value to Text",
    Anythingwhatiwant_PromptCardLibrary: "Prompt Card Library",
    Anythingwhatiwant_ImageRefiner: "Image Refiner",
    Anythingwhatiwant_ImageRefinerFinalize: "Image Refiner Finalize",
    Anythingwhatiwant_UpscaleStudio: "Upscale Studio",
    Anythingwhatiwant_ImagePreview: "Image Preview",
    Anythingwhatiwant_GenerationArchive: "Generation Archive",
});

const GROUP_BYPASS_PROPERTY_ALIASES = Object.freeze({
    awiw_group_bypasser_sort: "awiw_group_bypass_control_sort",
    awiw_group_bypasser_filter: "awiw_group_bypass_control_filter",
    awiw_group_bypasser_color_filter: "awiw_group_bypass_control_color_filter",
    awiw_group_bypasser_config_open: "awiw_group_bypass_control_config_open",
    awiw_group_bypasser_version: "awiw_group_bypass_control_version",
    awiw_group_bypasser_selection: "awiw_group_bypass_control_selection",
});
const CANONICAL_STATE_PROPERTY_ALIASES = Object.freeze({
    awiw_prompt_board_state: "awiw_prompt_card_library_state",
    awiw_prompt_joiner_state: "awiw_prompt_combiner_state",
    awiw_resolution_preset_state: "awiw_resolution_studio_state",
    awiw_smart_detailer_state: "awiw_image_refiner_state",
    awiw_universal_empty_latent_state: "awiw_empty_latent_studio_state",
    awiw_lora_loader_state: "awiw_lora_studio_state",
    awiw_text_string_state: "awiw_multiline_text_state",
    promptBoardAutoColor: "promptCardLibraryAutoColor",
});
const LEGACY_NODE_POCKET_META_KEY = "__awiwNodePocketMini";
const NODE_POCKET_META_KEY = "__awiwNodePocket";

// Historical Any Value to Text storage names are intentionally isolated in
// this compatibility module. Product modules only read and write canonical
// state after beforeConfigureGraph completes this transactional migration.
const ANY_VALUE_TO_TEXT_NODE_ID = "Anythingwhatiwant_AnyValueToText";
const GENERATION_ARCHIVE_NODE_ID = "Anythingwhatiwant_GenerationArchive";
const ANY_VALUE_TO_TEXT_COPY_STATE_KEY = "awiw_any_value_to_text_state";
const ANY_VALUE_TO_TEXT_META_KEY = "awiw_any_value_to_text_meta";
const ANY_VALUE_TO_TEXT_RUNTIME_KIND = "any_value_to_text";
const ANY_VALUE_TO_TEXT_DYNAMIC_INPUT_PREFIX = "awiw_any_value_to_text_";
const RUNTIME_METADATA_KEY = "anythingwhatiwant_runtime_v1";
const LEGACY_ANY_VALUE_TO_TEXT_COPY_STATE_KEY = "awiw_show_any_state";
const LEGACY_ANY_VALUE_TO_TEXT_META_KEY = "awiw_show_any_v3_meta";
const LEGACY_ANY_VALUE_TO_TEXT_RUNTIME_KIND = "show_any";
const LEGACY_ANY_VALUE_TO_TEXT_INPUT_PATTERN = /^awiw_show_any_(\d+)$/;

const MODEL_STUDIO_WIDGETS = Object.freeze({
    old: [
        "source_kind", "checkpoint_name", "diffusion_name", "weight_dtype",
        "clip_mode", "clip_name1", "clip_name2", "clip_type", "clip_device",
        "vae_mode", "vae_name", "context_channel", "custom_channel",
        "preset_id", "preset_name", "secondary_diffusion_name",
    ],
    current: [
        "preset_id", "source_kind", "checkpoint_name", "diffusion_name",
        "clip_mode", "clip_name1", "clip_name2", "vae_mode", "vae_name",
        "weight_dtype", "clip_type", "clip_device", "context_channel",
        "custom_channel", "secondary_diffusion_name", "preset_name",
    ],
});

const URL_NAMESPACE_BYTES = Object.freeze([
    0x6b, 0xa7, 0xb8, 0x11, 0x9d, 0xad, 0x11, 0xd1,
    0x80, 0xb4, 0x00, 0xc0, 0x4f, 0xd4, 0x30, 0xc8,
]);

class WorkflowMigrationError extends Error {
    constructor(message, { nodeId = null, nodeType = null } = {}) {
        super(message);
        this.name = "WorkflowMigrationError";
        this.nodeId = nodeId;
        this.nodeType = nodeType;
    }
}

function cloneWorkflowValue(value, seen = new Map()) {
    if (!value || typeof value !== "object") return value;
    if (seen.has(value)) return seen.get(value);
    const result = Array.isArray(value) ? [] : {};
    seen.set(value, result);
    for (const [key, child] of Object.entries(value)) result[key] = cloneWorkflowValue(child, seen);
    return result;
}

function moveCompatibilityKey(values, legacyKey, canonicalKey) {
    if (!values || typeof values !== "object" || !Object.hasOwn(values, legacyKey)) return;
    if (!Object.hasOwn(values, canonicalKey)) values[canonicalKey] = values[legacyKey];
    delete values[legacyKey];
}

function canonicalAnyValueToTextDynamicInputName(value) {
    const name = String(value ?? "");
    const match = name.match(LEGACY_ANY_VALUE_TO_TEXT_INPUT_PATTERN);
    return match ? `${ANY_VALUE_TO_TEXT_DYNAMIC_INPUT_PREFIX}${match[1]}` : name;
}

function migrateAnyValueToTextRuntimeMetadata(container) {
    const nodes = container?.[RUNTIME_METADATA_KEY]?.nodes;
    if (!nodes || typeof nodes !== "object") return;
    for (const [nodeId, source] of Object.entries(nodes)) {
        if (!source || typeof source !== "object") continue;
        const entry = cloneWorkflowValue(source);
        if (
            entry.kind === LEGACY_ANY_VALUE_TO_TEXT_RUNTIME_KIND
            || entry.kind === ANY_VALUE_TO_TEXT_RUNTIME_KIND
        ) {
            entry.kind = ANY_VALUE_TO_TEXT_RUNTIME_KIND;
            if (typeof entry.class_type === "string" && CANONICAL_NODE_ALIASES[entry.class_type]) {
                entry.class_type = CANONICAL_NODE_ALIASES[entry.class_type];
            }
        }
        nodes[nodeId] = entry;
    }
}

function migrateAnyValueToTextWorkflowState(node) {
    moveCompatibilityKey(
        node,
        LEGACY_ANY_VALUE_TO_TEXT_COPY_STATE_KEY,
        ANY_VALUE_TO_TEXT_COPY_STATE_KEY,
    );
    moveCompatibilityKey(
        node?.properties,
        LEGACY_ANY_VALUE_TO_TEXT_COPY_STATE_KEY,
        ANY_VALUE_TO_TEXT_COPY_STATE_KEY,
    );
    if (
        !Object.hasOwn(node, ANY_VALUE_TO_TEXT_COPY_STATE_KEY)
        && Object.hasOwn(node?.properties ?? {}, ANY_VALUE_TO_TEXT_COPY_STATE_KEY)
    ) {
        node[ANY_VALUE_TO_TEXT_COPY_STATE_KEY] = cloneWorkflowValue(
            node.properties[ANY_VALUE_TO_TEXT_COPY_STATE_KEY],
        );
    }
    moveCompatibilityKey(
        node?.properties,
        LEGACY_ANY_VALUE_TO_TEXT_META_KEY,
        ANY_VALUE_TO_TEXT_META_KEY,
    );
}

function migrateGenerationArchiveInputs(node) {
    if (!Array.isArray(node?.inputs)) return;
    const migratedInputs = [];
    for (const input of node.inputs) {
        if (!input || typeof input !== "object") {
            migratedInputs.push(input);
            continue;
        }
        const oldName = String(input.name ?? "");
        const canonicalName = canonicalAnyValueToTextDynamicInputName(oldName);
        if (canonicalName === oldName) {
            migratedInputs.push(input);
            continue;
        }
        input.name = canonicalName;
        if (input.label === oldName) input.label = canonicalName;
        migratedInputs.push(input);
    }
    node.inputs = migratedInputs;
}

function rotateLeft(value, bits) {
    return ((value << bits) | (value >>> (32 - bits))) >>> 0;
}

function sha1(bytes) {
    const message = [...bytes, 0x80];
    while ((message.length % 64) !== 56) message.push(0);
    const bitLength = bytes.length * 8;
    for (let shift = 56; shift >= 0; shift -= 8) {
        message.push(shift >= 32 ? 0 : (bitLength >>> shift) & 0xff);
    }
    let h0 = 0x67452301;
    let h1 = 0xefcdab89;
    let h2 = 0x98badcfe;
    let h3 = 0x10325476;
    let h4 = 0xc3d2e1f0;
    for (let offset = 0; offset < message.length; offset += 64) {
        const words = new Uint32Array(80);
        for (let index = 0; index < 16; index += 1) {
            const start = offset + index * 4;
            words[index] = (
                (message[start] << 24)
                | (message[start + 1] << 16)
                | (message[start + 2] << 8)
                | message[start + 3]
            ) >>> 0;
        }
        for (let index = 16; index < 80; index += 1) {
            words[index] = rotateLeft(
                words[index - 3] ^ words[index - 8] ^ words[index - 14] ^ words[index - 16],
                1,
            );
        }
        let a = h0;
        let b = h1;
        let c = h2;
        let d = h3;
        let e = h4;
        for (let index = 0; index < 80; index += 1) {
            let f;
            let k;
            if (index < 20) {
                f = (b & c) | (~b & d);
                k = 0x5a827999;
            } else if (index < 40) {
                f = b ^ c ^ d;
                k = 0x6ed9eba1;
            } else if (index < 60) {
                f = (b & c) | (b & d) | (c & d);
                k = 0x8f1bbcdc;
            } else {
                f = b ^ c ^ d;
                k = 0xca62c1d6;
            }
            const next = (rotateLeft(a, 5) + f + e + k + words[index]) >>> 0;
            e = d;
            d = c;
            c = rotateLeft(b, 30);
            b = a;
            a = next;
        }
        h0 = (h0 + a) >>> 0;
        h1 = (h1 + b) >>> 0;
        h2 = (h2 + c) >>> 0;
        h3 = (h3 + d) >>> 0;
        h4 = (h4 + e) >>> 0;
    }
    const digest = [];
    for (const word of [h0, h1, h2, h3, h4]) {
        digest.push((word >>> 24) & 0xff, (word >>> 16) & 0xff, (word >>> 8) & 0xff, word & 0xff);
    }
    return digest;
}

function uuidV5Url(name) {
    const encoded = typeof TextEncoder === "function"
        ? [...new TextEncoder().encode(name)]
        : [...unescape(encodeURIComponent(name))].map((character) => character.charCodeAt(0));
    const bytes = sha1([...URL_NAMESPACE_BYTES, ...encoded]).slice(0, 16);
    bytes[6] = (bytes[6] & 0x0f) | 0x50;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytes.map((value) => value.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function simpleCasefold(value) {
    return String(value ?? "")
        .normalize("NFC")
        .toLocaleLowerCase("und")
        .replaceAll("ß", "ss")
        .replaceAll("ς", "σ");
}

function legacySamplerPresetId(name) {
    const text = String(name ?? "").trim() || "Stored preset";
    return `user:${uuidV5Url(`anythingwhatiwant/sampler-preset/${simpleCasefold(text)}`)}`;
}

function graphChildren(graph) {
    const children = [];
    for (const node of Array.isArray(graph?.nodes) ? graph.nodes : []) {
        if (node?.subgraph && typeof node.subgraph === "object") children.push(node.subgraph);
    }
    for (const source of [graph?.definitions?.subgraphs, graph?.subgraphs]) {
        if (Array.isArray(source)) children.push(...source);
        else if (source && typeof source === "object") children.push(...Object.values(source));
    }
    return children;
}

function walkWorkflowGraphs(root, visitor) {
    const pending = [root];
    const seen = new Set();
    while (pending.length) {
        const graph = pending.pop();
        if (!graph || typeof graph !== "object" || seen.has(graph)) continue;
        seen.add(graph);
        visitor(graph);
        pending.push(...graphChildren(graph));
    }
}

function rewriteSourceTypes(value, seen = new Set()) {
    if (!value || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    for (const [key, child] of Object.entries(value)) {
        if (key === "source_type" && typeof child === "string" && CANONICAL_NODE_ALIASES[child]) {
            value[key] = CANONICAL_NODE_ALIASES[child];
        } else {
            rewriteSourceTypes(child, seen);
        }
    }
}

function widgetValues(node) {
    return Array.isArray(node?.widgets_values) ? node.widgets_values : null;
}

function migrateModelStudioWidgets(node) {
    const values = widgetValues(node);
    if (!values) return;
    const byName = new Map(MODEL_STUDIO_WIDGETS.old.map((name, index) => [name, values[index]]));
    if (!String(byName.get("preset_id") ?? "").trim()) byName.set("preset_id", "manual");
    node.widgets_values = MODEL_STUDIO_WIDGETS.current.map((name) => byName.get(name));
}

function normalizedPresetName(value) {
    return String(value ?? "").trim().replace(/\s+/gu, " ");
}


function samplerPresetRecord(name, options) {
    const target = normalizedPresetName(name);
    const records = Array.isArray(options?.samplerPresets) ? options.samplerPresets : [];
    return records.find((record) => (
        normalizedPresetName(record?.name) === target
    )) ?? records.find((record) => (
        simpleCasefold(normalizedPresetName(record?.name)) === simpleCasefold(target)
    )) ?? null;
}

function migrateSamplerStudioWidgets(node, options) {
    const values = widgetValues(node);
    if (!values) return;
    const name = String(values[2] ?? "").trim();
    const record = samplerPresetRecord(name, options);
    if (String(values[1] ?? "auto") === "preset") {
        const presetId = String(record?.id ?? "").trim();
        const presetName = normalizedPresetName(record?.name);
        const settings = record?.settings;
        const steps = settings?.steps;
        const cfg = settings?.cfg;
        const samplerName = String(settings?.sampler_name ?? "").trim();
        const scheduler = String(settings?.scheduler ?? "").trim();
        const denoise = settings?.denoise;
        if (
            !record
            || !presetId
            || !presetName
            || !Number.isInteger(steps)
            || steps < 1
            || steps > 10_000
            || typeof cfg !== "number"
            || !Number.isFinite(cfg)
            || cfg < 0
            || cfg > 100
            || !samplerName
            || !scheduler
            || typeof denoise !== "number"
            || !Number.isFinite(denoise)
            || denoise < 0
            || denoise > 1
        ) {
            throw new WorkflowMigrationError(
                `저장된 샘플러 프리셋 '${name || "(비어 있음)"}'의 현재 레시피를 확인하지 못해 워크플로 변환을 중단했습니다.`,
                { nodeId: node?.id, nodeType: node?.type },
            );
        }
        node.widgets_values = [
            ...values.slice(0, 2),
            presetId,
            steps,
            cfg,
            samplerName,
            scheduler,
            denoise,
            values[8],
            presetName,
        ];
        return;
    }
    const presetId = String(record?.id ?? "").trim() || legacySamplerPresetId(name);
    const presetName = normalizedPresetName(record?.name) || name;
    node.widgets_values = [
        ...values.slice(0, 2),
        presetId,
        ...values.slice(3, 9),
        presetName,
    ];
}


function resolutionPresetRecord(name, options) {
    const target = normalizedPresetName(name);
    const records = Array.isArray(options?.resolutionPresets) ? options.resolutionPresets : [];
    return records.find((record) => (
        normalizedPresetName(record?.name) === target
    )) ?? records.find((record) => (
        simpleCasefold(normalizedPresetName(record?.name)) === simpleCasefold(target)
    )) ?? null;
}


function migrateResolutionStudioWidgets(node, options) {
    const values = widgetValues(node);
    if (!values) return;
    if (String(values[0] ?? "preset") !== "preset") return;
    const requestedName = normalizedPresetName(values[1]);
    const record = resolutionPresetRecord(requestedName, options);
    const canonicalName = normalizedPresetName(record?.name);
    const width = Number(record?.width);
    const height = Number(record?.height);
    const alignment = Number(record?.alignment);
    if (
        !record
        || !canonicalName
        || !Number.isInteger(width)
        || width < 1
        || !Number.isInteger(height)
        || height < 1
        || ![0, 8, 16, 32, 64].includes(alignment)
    ) {
        throw new WorkflowMigrationError(
            `저장된 해상도 프리셋 '${requestedName || "(비어 있음)"}'의 현재 값을 확인하지 못해 워크플로 변환을 중단했습니다.`,
            { nodeId: node?.id, nodeType: node?.type },
        );
    }
    const next = [...values];
    while (next.length < 8) next.push(undefined);
    next[1] = canonicalName;
    next[2] = width;
    next[3] = height;
    next[4] = alignment === 0 ? "off" : String(alignment);
    next[7] = canonicalName;
    node.widgets_values = next;
}

function systemPromptRecord(name, options) {
    const records = options?.systemPromptRecords;
    if (records instanceof Map) return records.get(name) ?? null;
    if (records && typeof records === "object") return records[name] ?? null;
    return null;
}

function migrateSystemPromptWidgets(node, options) {
    const values = widgetValues(node);
    if (!values) return;
    const name = String(values[0] ?? "").trim();
    const record = systemPromptRecord(name, options);
    if (
        !record
        || typeof record.prompt !== "string"
        || typeof record.content !== "string"
        || typeof record.revision !== "string"
        || !record.revision
    ) {
        throw new WorkflowMigrationError(
            `저장된 시스템 프롬프트 '${name || "(비어 있음)"}'의 내용을 확인하지 못해 워크플로 변환을 중단했습니다.`,
            { nodeId: node?.id, nodeType: node?.type },
        );
    }
    node.widgets_values = [record.prompt, record.content, record.revision];
}

function inputHasLink(node, name) {
    return (Array.isArray(node?.inputs) ? node.inputs : []).some(
        (input) => input?.name === name && input?.link !== null && input?.link !== undefined,
    );
}

function migrateEmptyLatentWidgets(node) {
    const values = widgetValues(node);
    if (!values) return;
    const next = values.slice(0, 5);
    const synchronized = Boolean(values[5]);
    if (synchronized) {
        if (!inputHasLink(node, "width") && Number.isFinite(Number(values[7]))) next[2] = Number(values[7]);
        if (!inputHasLink(node, "height") && Number.isFinite(Number(values[8]))) next[3] = Number(values[8]);
    }
    node.widgets_values = next;
}

function migratePromptCombinerInputs(node) {
    for (const input of Array.isArray(node?.inputs) ? node.inputs : []) {
        if (/^text_\d+$/.test(String(input?.name ?? ""))) input.name = `texts.${input.name}`;
    }
}

function linkParts(link) {
    return Array.isArray(link)
        ? { id: link[0], originId: link[1], originSlot: Number(link[2]) }
        : { id: link?.id, originId: link?.origin_id, originSlot: Number(link?.origin_slot) };
}

function setLinkOriginSlot(link, slot) {
    if (Array.isArray(link)) link[2] = slot;
    else if (link && typeof link === "object") link.origin_slot = slot;
}

function migrateLoRAOutputs(node, graph) {
    if (!Array.isArray(node?.outputs) || node.outputs.length < 3) return;
    const third = node.outputs[2];
    const fourth = node.outputs[3];
    const graphLinks = Array.isArray(graph?.links)
        ? graph.links
        : graph?.links && typeof graph.links === "object" ? Object.values(graph.links) : [];
    const nodeId = String(node.id ?? "");
    const linksFor = (slot, output) => {
        const result = new Set(Array.isArray(output?.links) ? output.links : []);
        for (const link of graphLinks) {
            const parts = linkParts(link);
            if (String(parts.originId ?? "") === nodeId && parts.originSlot === slot) result.add(parts.id);
        }
        result.delete(null);
        result.delete(undefined);
        return result;
    };
    const thirdLinks = linksFor(2, third);
    const fourthLinks = linksFor(3, fourth);
    if (fourth && thirdLinks.size && fourthLinks.size) {
        throw new WorkflowMigrationError(
            "구 LoRA 노드의 trigger_words와 loaded_loras 출력이 모두 연결되어 있어 한 출력으로 임의 병합할 수 없습니다.",
            { nodeId: node?.id, nodeType: node?.type },
        );
    }
    for (const link of graphLinks) {
        const parts = linkParts(link);
        if (String(parts.originId ?? "") === nodeId && parts.originSlot === 3) setLinkOriginSlot(link, 2);
    }
    const merged = new Set([...thirdLinks, ...fourthLinks]);
    third.name = "lora_prompt";
    third.label = "lora_prompt";
    third.type = "STRING";
    third.links = merged.size ? [...merged] : null;
    if (fourth) node.outputs.splice(3, 1);
}

function migrateStableNode(node, graph, oldType, options) {
    if (oldType === "Anythingwhatiwant_ModelStudioMini") migrateModelStudioWidgets(node);
    else if (oldType === "Anythingwhatiwant_ResolutionPresetMini") migrateResolutionStudioWidgets(node, options);
    else if (oldType === "Anythingwhatiwant_SamplerStudioMini") migrateSamplerStudioWidgets(node, options);
    else if (oldType === "Anythingwhatiwant_SystemPromptLibraryMini") migrateSystemPromptWidgets(node, options);
    else if (oldType === "Anythingwhatiwant_UniversalEmptyLatentMini") migrateEmptyLatentWidgets(node);
    else if (oldType === "Anythingwhatiwant_PromptJoinerMini") migratePromptCombinerInputs(node);
    else if (oldType === "Anythingwhatiwant_LoRALoaderMini") migrateLoRAOutputs(node, graph);
}

function migrateCanonicalProperties(node, oldType) {
    const properties = node?.properties;
    if (!properties || typeof properties !== "object") return;
    for (const [legacyKey, canonicalKey] of Object.entries(CANONICAL_STATE_PROPERTY_ALIASES)) {
        if (!Object.hasOwn(properties, canonicalKey) && Object.hasOwn(properties, legacyKey)) {
            properties[canonicalKey] = properties[legacyKey];
        }
        delete properties[legacyKey];
    }
    if (oldType === "Anythingwhatiwant_GroupBypasserMini") {
        for (const [legacyKey, canonicalKey] of Object.entries(GROUP_BYPASS_PROPERTY_ALIASES)) {
            if (!Object.hasOwn(properties, canonicalKey) && Object.hasOwn(properties, legacyKey)) {
                properties[canonicalKey] = properties[legacyKey];
            }
            delete properties[legacyKey];
        }
    }
    if (
        !Object.hasOwn(properties, NODE_POCKET_META_KEY)
        && Object.hasOwn(properties, LEGACY_NODE_POCKET_META_KEY)
    ) {
        properties[NODE_POCKET_META_KEY] = properties[LEGACY_NODE_POCKET_META_KEY];
    }
    delete properties[LEGACY_NODE_POCKET_META_KEY];
}

function migrateNode(node, graph, options) {
    if (!node || typeof node !== "object") return;
    for (const [legacyKey, canonicalKey] of Object.entries(CANONICAL_STATE_PROPERTY_ALIASES)) {
        moveCompatibilityKey(node, legacyKey, canonicalKey);
    }
    const oldType = String(node.type ?? "");
    const canonical = CANONICAL_NODE_ALIASES[oldType];
    if (canonical) {
        if (!PREVIEW_NODE_ALIASES.has(oldType)) migrateStableNode(node, graph, oldType, options);
        const displayName = CANONICAL_DISPLAY_NAMES[canonical];
        if (displayName && node.title === `${displayName} V3 Preview`) node.title = displayName;
        node.type = canonical;
    }
    const effectiveType = String(node.type ?? oldType);
    if (effectiveType === ANY_VALUE_TO_TEXT_NODE_ID) migrateAnyValueToTextWorkflowState(node);
    else if (effectiveType === GENERATION_ARCHIVE_NODE_ID) migrateGenerationArchiveInputs(node);
    else if (effectiveType === UPSCALE_NODE_ID) migrateUpscaleWorkflowNode(node, graph);
    migrateCanonicalProperties(node, oldType);
    const properties = node.properties;
    if (properties && typeof properties === "object") {
        const searchName = properties["Node name for S&R"];
        if (typeof searchName === "string" && CANONICAL_NODE_ALIASES[searchName]) {
            properties["Node name for S&R"] = CANONICAL_NODE_ALIASES[searchName];
        }
        rewriteSourceTypes(properties);
    }
}

function migrateMutableWorkflowGraph(graphData, options = {}) {
    if (!graphData || typeof graphData !== "object") return graphData;
    walkWorkflowGraphs(graphData, (graph) => {
        migrateAnyValueToTextRuntimeMetadata(graph);
        for (const node of Array.isArray(graph.nodes) ? graph.nodes : []) migrateNode(node, graph, options);
    });
    rewriteSourceTypes(graphData);
    return graphData;
}

function migrateWorkflowGraph(graphData, options = {}) {
    return migrateMutableWorkflowGraph(cloneWorkflowValue(graphData), options);
}

function migrateWorkflowGraphInPlace(graphData, options = {}) {
    if (!graphData || typeof graphData !== "object") return graphData;
    const migrated = migrateWorkflowGraph(graphData, options);
    for (const key of Object.keys(graphData)) delete graphData[key];
    Object.assign(graphData, migrated);
    return graphData;
}

function collectLegacySystemPromptNames(graphData) {
    const names = new Set();
    walkWorkflowGraphs(graphData, (graph) => {
        for (const node of Array.isArray(graph.nodes) ? graph.nodes : []) {
            if (node?.type !== "Anythingwhatiwant_SystemPromptLibraryMini") continue;
            const name = String(widgetValues(node)?.[0] ?? "").trim();
            if (name) names.add(name);
        }
    });
    return [...names];
}

function hasStableSamplerNodes(graphData) {
    let found = false;
    walkWorkflowGraphs(graphData, (graph) => {
        if (found) return;
        found = (Array.isArray(graph.nodes) ? graph.nodes : []).some(
            (node) => node?.type === "Anythingwhatiwant_SamplerStudioMini",
        );
    });
    return found;
}


function hasStableSamplerPresetNodes(graphData) {
    let found = false;
    walkWorkflowGraphs(graphData, (graph) => {
        if (found) return;
        found = (Array.isArray(graph.nodes) ? graph.nodes : []).some((node) => (
            node?.type === "Anythingwhatiwant_SamplerStudioMini"
            && String(widgetValues(node)?.[1] ?? "auto") === "preset"
        ));
    });
    return found;
}


function hasStableResolutionPresetNodes(graphData) {
    let found = false;
    walkWorkflowGraphs(graphData, (graph) => {
        if (found) return;
        found = (Array.isArray(graph.nodes) ? graph.nodes : []).some((node) => (
            node?.type === "Anythingwhatiwant_ResolutionPresetMini"
            && String(widgetValues(node)?.[0] ?? "preset") === "preset"
        ));
    });
    return found;
}

export {
    CANONICAL_NODE_ALIASES,
    PREVIEW_NODE_ALIASES,
    WorkflowMigrationError,
    canonicalAnyValueToTextDynamicInputName,
    collectLegacySystemPromptNames,
    hasStableResolutionPresetNodes,
    hasStableSamplerNodes,
    hasStableSamplerPresetNodes,
    legacySamplerPresetId,
    migrateWorkflowGraph,
    migrateWorkflowGraphInPlace,
};

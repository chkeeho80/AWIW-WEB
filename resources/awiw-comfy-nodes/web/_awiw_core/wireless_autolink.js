// AWIW Wireless AutoLink v4
//
// Graph widgets remain visually unconnected.  Immediately before ComfyUI
// queues an API prompt, this module fills missing AWIW inputs and a deliberately
// small set of typed third-party inputs with real prompt links.  The queued
// backend graph therefore stays type-safe without mutating the saved LiteGraph
// workflow or depending on Anything Everywhere.

export const AWIW_WIRELESS_AUTOLINK_VERSION = 4;
export const WIRELESS_SELECTION_PROPERTY = "awiw_wireless_sources";
export const WIRELESS_INSTANCE_SELECTION_PROPERTY = "awiw_wireless_instance_sources";

export const NODE_IDS = Object.freeze({
    modelStudio: "Anythingwhatiwant_ModelStudio",
    loraStudio: "Anythingwhatiwant_LoRAStudio",
    systemPromptLibrary: "Anythingwhatiwant_SystemPromptLibrary",
    multilineText: "Anythingwhatiwant_MultilineText",
    promptCleanup: "Anythingwhatiwant_PromptCleanup",
    promptCombiner: "Anythingwhatiwant_PromptCombiner",
    promptCardLibrary: "Anythingwhatiwant_PromptCardLibrary",
    promptGenerator: "Anythingwhatiwant_PromptGenerator",
    promptEncoder: "Anythingwhatiwant_PromptEncoder",
    resolutionStudio: "Anythingwhatiwant_ResolutionStudio",
    emptyLatentStudio: "Anythingwhatiwant_EmptyLatentStudio",
    samplerStudio: "Anythingwhatiwant_SamplerStudio",
    vaeDecodeStudio: "Anythingwhatiwant_VAEDecodeStudio",
    imageRefiner: "Anythingwhatiwant_ImageRefiner",
    upscaleStudio: "Anythingwhatiwant_UpscaleStudio",
    imagePreview: "Anythingwhatiwant_ImagePreview",
    generationArchive: "Anythingwhatiwant_GenerationArchive",
    anyValueToText: "Anythingwhatiwant_AnyValueToText",
    seedMemory: "Anythingwhatiwant_SeedMemory",
});

/** The names a node takes its model by, in the order they are followed back to the loader. */
export const MODEL_INPUTS = Object.freeze(["model", "model_in", "base_model", "unet", "diffusion_model"]);

const PROVIDER_COMPONENT_ROLES = Object.freeze({
    [NODE_IDS.modelStudio]: "model-studio",
    [NODE_IDS.loraStudio]: "lora-studio",
    [NODE_IDS.systemPromptLibrary]: "system-prompt-library",
    [NODE_IDS.multilineText]: "multiline-text",
    [NODE_IDS.promptCleanup]: "prompt-cleanup",
    [NODE_IDS.promptCombiner]: "prompt-combiner",
    [NODE_IDS.promptCardLibrary]: "prompt-card-library",
    [NODE_IDS.promptGenerator]: "prompt-generator",
    [NODE_IDS.promptEncoder]: "prompt-encoder",
    [NODE_IDS.resolutionStudio]: "resolution-studio",
    [NODE_IDS.emptyLatentStudio]: "empty-latent",
    [NODE_IDS.samplerStudio]: "sampler-studio",
    [NODE_IDS.vaeDecodeStudio]: "vae-decode",
    [NODE_IDS.imageRefiner]: "image-refiner",
    [NODE_IDS.upscaleStudio]: "upscale-studio",
    [NODE_IDS.imagePreview]: "image-preview",
    [NODE_IDS.anyValueToText]: "any-value-to-text",
    [NODE_IDS.seedMemory]: "seed-memory",
});


function providerRole(className, outputName) {
    const classType = String(className ?? "");
    return `${PROVIDER_COMPONENT_ROLES[classType] ?? classType}:${String(outputName ?? "")}`;
}

export const SAMPLER_STUDIO_NODE_IDS = Object.freeze([
    NODE_IDS.samplerStudio,
]);
export const LORA_STUDIO_NODE_IDS = Object.freeze([
    NODE_IDS.loraStudio,
]);
export const PROMPT_ENCODER_NODE_IDS = Object.freeze([
    NODE_IDS.promptEncoder,
]);
export const PROMPT_GENERATOR_NODE_IDS = Object.freeze([
    NODE_IDS.promptGenerator,
]);
export const VAE_DECODE_NODE_IDS = Object.freeze([
    NODE_IDS.vaeDecodeStudio,
]);
export const IMAGE_REFINER_NODE_IDS = Object.freeze([
    NODE_IDS.imageRefiner,
]);
export const UPSCALE_STUDIO_NODE_IDS = Object.freeze([
    NODE_IDS.upscaleStudio,
]);
export const IMAGE_PREVIEW_NODE_IDS = Object.freeze([
    NODE_IDS.imagePreview,
]);
export const GENERATION_ARCHIVE_NODE_IDS = Object.freeze([
    NODE_IDS.generationArchive,
]);
export const ANY_VALUE_TO_TEXT_NODE_IDS = Object.freeze([
    NODE_IDS.anyValueToText,
]);


export function isSamplerStudioNodeId(value) {
    return SAMPLER_STUDIO_NODE_IDS.includes(String(value ?? ""));
}


export function isLoRAStudioNodeId(value) {
    return LORA_STUDIO_NODE_IDS.includes(String(value ?? ""));
}


export function isPromptEncoderNodeId(value) {
    return PROMPT_ENCODER_NODE_IDS.includes(String(value ?? ""));
}


export function isVAEDecodeNodeId(value) {
    return VAE_DECODE_NODE_IDS.includes(String(value ?? ""));
}


export function isImageRefinerNodeId(value) {
    return IMAGE_REFINER_NODE_IDS.includes(String(value ?? ""));
}


export function isUpscaleStudioNodeId(value) {
    return UPSCALE_STUDIO_NODE_IDS.includes(String(value ?? ""));
}


export function isImagePreviewNodeId(value) {
    return IMAGE_PREVIEW_NODE_IDS.includes(String(value ?? ""));
}


export function isGenerationArchiveNodeId(value) {
    return GENERATION_ARCHIVE_NODE_IDS.includes(String(value ?? ""));
}

const MODEL_STUDIO_NODE_IDS = Object.freeze([
    NODE_IDS.modelStudio,
]);


function isModelStudioNodeId(value) {
    return MODEL_STUDIO_NODE_IDS.includes(String(value ?? ""));
}

export const WIRELESS_CROSS_SUBGRAPH_POLICY = Object.freeze({
    LOCAL: "local",
    GLOBAL_UNIQUE: "global-unique",
});
// Backward-compatible alias for the v3 external-broadcast API.  The policy is
// now shared by every registered provider output, including AWIW-to-AWIW
// links, rather than being an external-node-only concern.
export const EXTERNAL_CROSS_SUBGRAPH_POLICY = WIRELESS_CROSS_SUBGRAPH_POLICY;


function providerOutput(index, external = null, crossSubgraph = null) {
    return Object.freeze({
        index,
        crossSubgraph: crossSubgraph
            ?? external?.crossSubgraph
            ?? WIRELESS_CROSS_SUBGRAPH_POLICY.GLOBAL_UNIQUE,
        ...(external ? { external: Object.freeze({ ...external }) } : {}),
    });
}


const MODEL_STUDIO_PROVIDER_OUTPUTS = Object.freeze({
    model: providerOutput(0, {
        inputName: "model",
        inputType: "MODEL",
        priority: 20,
        crossSubgraph: WIRELESS_CROSS_SUBGRAPH_POLICY.GLOBAL_UNIQUE,
    }),
    clip: providerOutput(1, {
        inputName: "clip",
        inputType: "CLIP",
        priority: 20,
        crossSubgraph: WIRELESS_CROSS_SUBGRAPH_POLICY.GLOBAL_UNIQUE,
    }),
    vae: providerOutput(2, {
        inputName: "vae",
        inputType: "VAE",
        priority: 10,
        crossSubgraph: WIRELESS_CROSS_SUBGRAPH_POLICY.GLOBAL_UNIQUE,
    }),
    // Model Studio's optional second model keeps its real ComfyUI output
    // index. It is deliberately not an automatic broadcast provider:
    // AUTO continues to mean the primary model, while an exact saved
    // Sampler selection may opt into this slot.
    unconditional_model: providerOutput(3),
});

const LORA_STUDIO_PROVIDER_OUTPUTS = Object.freeze({
    model: providerOutput(0, {
        inputName: "model",
        inputType: "MODEL",
        priority: 10,
        crossSubgraph: WIRELESS_CROSS_SUBGRAPH_POLICY.GLOBAL_UNIQUE,
    }),
    clip: providerOutput(1, {
        inputName: "clip",
        inputType: "CLIP",
        priority: 10,
        crossSubgraph: WIRELESS_CROSS_SUBGRAPH_POLICY.GLOBAL_UNIQUE,
    }),
    lora_prompt: providerOutput(2),
});

const RESOLUTION_STUDIO_PROVIDER_OUTPUTS = Object.freeze({
    width: providerOutput(0, {
        inputName: "width",
        inputType: "INT",
        priority: 10,
        crossSubgraph: WIRELESS_CROSS_SUBGRAPH_POLICY.GLOBAL_UNIQUE,
        // Primitive INT definitions are usually widgets rather than sockets.
        // Only a real serialized LiteGraph input may opt into dimension
        // broadcasting.
        requireDeclaredSocket: true,
        pairGroup: "dimensions",
    }),
    height: providerOutput(1, {
        inputName: "height",
        inputType: "INT",
        priority: 10,
        crossSubgraph: WIRELESS_CROSS_SUBGRAPH_POLICY.GLOBAL_UNIQUE,
        requireDeclaredSocket: true,
        pairGroup: "dimensions",
    }),
    resized_image: providerOutput(2),
});

const EMPTY_LATENT_PROVIDER_OUTPUTS = Object.freeze({
    latent: providerOutput(0),
});
const SAMPLER_STUDIO_PROVIDER_OUTPUTS = Object.freeze({
    latent: providerOutput(0),
});
const VAE_DECODE_PROVIDER_OUTPUTS = Object.freeze({
    image: providerOutput(0),
});
const PROMPT_ENCODER_PROVIDER_OUTPUTS = Object.freeze({
    positive: providerOutput(0, {
        inputName: "positive",
        inputType: "CONDITIONING",
        priority: 10,
        crossSubgraph: WIRELESS_CROSS_SUBGRAPH_POLICY.GLOBAL_UNIQUE,
    }),
    negative: providerOutput(1, {
        inputName: "negative",
        inputType: "CONDITIONING",
        priority: 10,
        crossSubgraph: WIRELESS_CROSS_SUBGRAPH_POLICY.GLOBAL_UNIQUE,
    }),
    positive_text: providerOutput(2),
    negative_text: providerOutput(3),
});
const PROMPT_GENERATOR_PROVIDER_OUTPUTS = Object.freeze({
    prompt: providerOutput(0),
});
const SYSTEM_PROMPT_LIBRARY_PROVIDER_OUTPUTS = Object.freeze({
    system_prompt: providerOutput(0),
});
const MULTILINE_TEXT_PROVIDER_OUTPUTS = Object.freeze({
    text: providerOutput(0),
});
const PROMPT_CLEANUP_PROVIDER_OUTPUTS = Object.freeze({
    cleaned_text: providerOutput(0),
});
const PROMPT_COMBINER_PROVIDER_OUTPUTS = Object.freeze({
    prompt: providerOutput(0),
});
const PROMPT_CARD_LIBRARY_PROVIDER_OUTPUTS = Object.freeze({
    text: providerOutput(0),
});
const SEED_MEMORY_PROVIDER_OUTPUTS = Object.freeze({
    seed: providerOutput(0),
});
const ANY_VALUE_TO_TEXT_PROVIDER_OUTPUTS = Object.freeze({
    text: providerOutput(0),
});
const IMAGE_REFINER_PROVIDER_OUTPUTS = Object.freeze({
    image: providerOutput(0),
    mask: providerOutput(1),
});


// One declarative registry owns prompt output indices and the cross-subgraph
// contract for both AWIW consumers and third-party broadcasts.  Registered
// outputs default to GLOBAL_UNIQUE: same/ancestor scopes are always exhausted
// first, then exactly one active provider elsewhere may be used.  Adding a
// future provider output here therefore gives every wireless consumer the same
// subgraph behaviour without a per-node exception.
export const WIRELESS_PROVIDER_OUTPUTS = Object.freeze({
    [NODE_IDS.modelStudio]: MODEL_STUDIO_PROVIDER_OUTPUTS,
    [NODE_IDS.loraStudio]: LORA_STUDIO_PROVIDER_OUTPUTS,
    [NODE_IDS.systemPromptLibrary]: SYSTEM_PROMPT_LIBRARY_PROVIDER_OUTPUTS,
    [NODE_IDS.multilineText]: MULTILINE_TEXT_PROVIDER_OUTPUTS,
    [NODE_IDS.promptCleanup]: PROMPT_CLEANUP_PROVIDER_OUTPUTS,
    [NODE_IDS.promptCombiner]: PROMPT_COMBINER_PROVIDER_OUTPUTS,
    [NODE_IDS.promptCardLibrary]: PROMPT_CARD_LIBRARY_PROVIDER_OUTPUTS,
    [NODE_IDS.promptGenerator]: PROMPT_GENERATOR_PROVIDER_OUTPUTS,
    [NODE_IDS.promptEncoder]: PROMPT_ENCODER_PROVIDER_OUTPUTS,
    [NODE_IDS.resolutionStudio]: RESOLUTION_STUDIO_PROVIDER_OUTPUTS,
    [NODE_IDS.emptyLatentStudio]: EMPTY_LATENT_PROVIDER_OUTPUTS,
    [NODE_IDS.samplerStudio]: SAMPLER_STUDIO_PROVIDER_OUTPUTS,
    [NODE_IDS.vaeDecodeStudio]: VAE_DECODE_PROVIDER_OUTPUTS,
    [NODE_IDS.imageRefiner]: IMAGE_REFINER_PROVIDER_OUTPUTS,
    [NODE_IDS.upscaleStudio]: Object.freeze({ image: providerOutput(0) }),
    [NODE_IDS.imagePreview]: Object.freeze({ image: providerOutput(0) }),
    [NODE_IDS.anyValueToText]: ANY_VALUE_TO_TEXT_PROVIDER_OUTPUTS,
    [NODE_IDS.seedMemory]: SEED_MEMORY_PROVIDER_OUTPUTS,
});


export function wirelessProviderOutput(className, outputName) {
    return WIRELESS_PROVIDER_OUTPUTS[String(className ?? "")]?.[String(outputName ?? "")] ?? null;
}


function wirelessSource(classType, output, options = {}) {
    const descriptor = wirelessProviderOutput(classType, output);
    const crossSubgraph = options.crossSubgraph
        ?? descriptor?.crossSubgraph
        ?? WIRELESS_CROSS_SUBGRAPH_POLICY.LOCAL;
    return Object.freeze({
        ...options,
        classType,
        output,
        role: options.role ?? providerRole(classType, output),
        crossSubgraph,
        globalUnique: crossSubgraph === WIRELESS_CROSS_SUBGRAPH_POLICY.GLOBAL_UNIQUE,
    });
}


const EFFECTIVE_MODEL_SOURCES = Object.freeze([
    wirelessSource(NODE_IDS.loraStudio, "model"),
    wirelessSource(NODE_IDS.modelStudio, "model"),
]);
const EFFECTIVE_CLIP_SOURCES = Object.freeze([
    wirelessSource(NODE_IDS.loraStudio, "clip"),
    wirelessSource(NODE_IDS.modelStudio, "clip"),
]);
const MODEL_STUDIO_VAE_SOURCES = Object.freeze([
    wirelessSource(NODE_IDS.modelStudio, "vae"),
]);
const POSITIVE_CONDITIONING_SOURCES = Object.freeze([
    wirelessSource(NODE_IDS.promptEncoder, "positive"),
]);
const NEGATIVE_CONDITIONING_SOURCES = Object.freeze([
    wirelessSource(NODE_IDS.promptEncoder, "negative"),
]);
const SEED_MEMORY_SOURCES = Object.freeze([
    wirelessSource(NODE_IDS.seedMemory, "seed"),
]);
const PROMPT_ENCODER_TARGET_RULES = Object.freeze({
    clip: EFFECTIVE_CLIP_SOURCES,
    lora_prompt: Object.freeze([
        wirelessSource(NODE_IDS.loraStudio, "lora_prompt"),
    ]),
    positive_in: Object.freeze([
        wirelessSource(NODE_IDS.promptGenerator, "prompt"),
        wirelessSource(NODE_IDS.multilineText, "text"),
    ]),
});
const EMPTY_LATENT_TARGET_RULES = Object.freeze({
    width: Object.freeze([
        wirelessSource(NODE_IDS.resolutionStudio, "width"),
    ]),
    height: Object.freeze([
        wirelessSource(NODE_IDS.resolutionStudio, "height"),
    ]),
});
const SAMPLER_STUDIO_TARGET_RULES = Object.freeze({
    model: EFFECTIVE_MODEL_SOURCES,
    positive: POSITIVE_CONDITIONING_SOURCES,
    negative: NEGATIVE_CONDITIONING_SOURCES,
    latent_image: Object.freeze([
        wirelessSource(NODE_IDS.emptyLatentStudio, "latent"),
    ]),
    seed: SEED_MEMORY_SOURCES,
});
const VAE_DECODE_TARGET_RULES = Object.freeze({
    samples: Object.freeze([
        wirelessSource(NODE_IDS.samplerStudio, "latent"),
    ]),
    vae: MODEL_STUDIO_VAE_SOURCES,
});
const VAE_DECODE_IMAGE_SOURCES = Object.freeze([
    wirelessSource(NODE_IDS.vaeDecodeStudio, "image"),
]);

const LORA_STUDIO_TARGET_RULES = Object.freeze({
    model: Object.freeze([
        wirelessSource(NODE_IDS.modelStudio, "model"),
    ]),
    clip: Object.freeze([
        wirelessSource(NODE_IDS.modelStudio, "clip"),
    ]),
});

const PROMPT_GENERATOR_TARGET_RULES = Object.freeze({
    system_prompt: Object.freeze([
        wirelessSource(NODE_IDS.systemPromptLibrary, "system_prompt"),
    ]),
    user_prompt: Object.freeze([
        wirelessSource(NODE_IDS.multilineText, "text", {
            role: "prompt-user-text",
            autoTerminalGroup: "prompt-user-text",
        }),
        wirelessSource(NODE_IDS.promptCleanup, "cleaned_text", {
            role: "prompt-user-text",
            autoTerminalGroup: "prompt-user-text",
        }),
        wirelessSource(NODE_IDS.promptCombiner, "prompt", {
            role: "prompt-user-text",
            autoTerminalGroup: "prompt-user-text",
        }),
        wirelessSource(NODE_IDS.promptCardLibrary, "text", {
            role: "prompt-user-text",
            autoTerminalGroup: "prompt-user-text",
        }),
    ]),
    seed: SEED_MEMORY_SOURCES,
});

const IMAGE_REFINER_TARGET_RULES = Object.freeze({
    image: VAE_DECODE_IMAGE_SOURCES,
    model: EFFECTIVE_MODEL_SOURCES,
    positive: POSITIVE_CONDITIONING_SOURCES,
    negative: NEGATIVE_CONDITIONING_SOURCES,
    vae: MODEL_STUDIO_VAE_SOURCES,
    seed: SEED_MEMORY_SOURCES,
});

const UPSCALE_STUDIO_TARGET_RULES = Object.freeze({
    image: Object.freeze([
        wirelessSource(NODE_IDS.imageRefiner, "image"),
        wirelessSource(NODE_IDS.vaeDecodeStudio, "image"),
    ]),
    seed: SEED_MEMORY_SOURCES,
});

const IMAGE_PREVIEW_TARGET_RULES = Object.freeze({
    images: VAE_DECODE_IMAGE_SOURCES,
});

const GENERATION_ARCHIVE_TARGET_RULES = Object.freeze({
    images: Object.freeze([
        wirelessSource(NODE_IDS.upscaleStudio, "image", {
            requireUnusedOutput: true,
            requireUniqueUnlinkedTarget: true,
        }),
        wirelessSource(NODE_IDS.imageRefiner, "image", {
            requireUnusedOutput: true,
            requireUniqueUnlinkedTarget: true,
        }),
        wirelessSource(NODE_IDS.vaeDecodeStudio, "image", {
            requireUniqueUnlinkedTarget: true,
        }),
    ]),
    positive_prompt: Object.freeze([
        wirelessSource(NODE_IDS.promptEncoder, "positive_text"),
    ]),
    negative_prompt: Object.freeze([
        wirelessSource(NODE_IDS.promptEncoder, "negative_text"),
    ]),
});

const TARGET_RULES = Object.freeze({
    [NODE_IDS.loraStudio]: LORA_STUDIO_TARGET_RULES,
    [NODE_IDS.promptEncoder]: PROMPT_ENCODER_TARGET_RULES,
    [NODE_IDS.promptGenerator]: PROMPT_GENERATOR_TARGET_RULES,
    [NODE_IDS.emptyLatentStudio]: EMPTY_LATENT_TARGET_RULES,
    [NODE_IDS.samplerStudio]: SAMPLER_STUDIO_TARGET_RULES,
    [NODE_IDS.vaeDecodeStudio]: VAE_DECODE_TARGET_RULES,
    [NODE_IDS.imageRefiner]: IMAGE_REFINER_TARGET_RULES,
    [NODE_IDS.upscaleStudio]: UPSCALE_STUDIO_TARGET_RULES,
    [NODE_IDS.imagePreview]: IMAGE_PREVIEW_TARGET_RULES,
    [NODE_IDS.generationArchive]: GENERATION_ARCHIVE_TARGET_RULES,
});


function isAwiwClass(value) {
    return classType(value).startsWith("Anythingwhatiwant_");
}


function normalizedSocketType(value) {
    if (typeof value === "string") return value.trim().toUpperCase();
    if (Array.isArray(value) && value.length === 1 && typeof value[0] === "string") {
        return value[0].trim().toUpperCase();
    }
    return "";
}


function inputRecords(node) {
    if (Array.isArray(node?.inputs)) return node.inputs;
    if (!node?.inputs || typeof node.inputs !== "object") return [];
    return Object.entries(node.inputs).map(([name, input]) => (
        input && typeof input === "object"
            ? { name, ...input }
            : { name, type: input }
    ));
}


function registeredInputRecords(typeRegistry, nodeType) {
    const registered = typeRegistry instanceof Map
        ? typeRegistry.get(nodeType)
        : typeRegistry?.[nodeType];
    if (!registered) return [];
    if (registered instanceof Map) {
        return Array.from(registered, ([name, type]) => ({ name, type }));
    }
    if (typeof registered === "object") {
        return Object.entries(registered).map(([name, type]) => ({ name, type }));
    }
    return [];
}


function externalProviderRules(inputName, inputType) {
    const canonicalName = String(inputName ?? "").trim().toLowerCase();
    const canonicalType = normalizedSocketType(inputType);
    const records = [];
    for (const [providerClass, outputs] of Object.entries(WIRELESS_PROVIDER_OUTPUTS)) {
        for (const [outputName, descriptor] of Object.entries(outputs)) {
            const external = descriptor?.external;
            if (!external) continue;
            if (String(external.inputName ?? "").trim().toLowerCase() !== canonicalName) continue;
            if (normalizedSocketType(external.inputType) !== canonicalType) continue;
            records.push({
                classType: providerClass,
                output: outputName,
                role: providerRole(providerClass, outputName),
                priority: Number(external.priority ?? 100),
                externalBroadcast: true,
                externalPairGroup: String(external.pairGroup ?? "").trim(),
                requireDeclaredSocket: external.requireDeclaredSocket === true,
                crossSubgraph: descriptor.crossSubgraph
                    ?? WIRELESS_CROSS_SUBGRAPH_POLICY.LOCAL,
                externalCrossSubgraph: descriptor.crossSubgraph
                    ?? WIRELESS_CROSS_SUBGRAPH_POLICY.LOCAL,
                globalUnique: descriptor.crossSubgraph
                    === WIRELESS_CROSS_SUBGRAPH_POLICY.GLOBAL_UNIQUE,
            });
        }
    }
    return records
        .sort((left, right) => (
            left.priority - right.priority
            || left.classType.localeCompare(right.classType)
            || left.output.localeCompare(right.output)
        ))
        .map((rule) => Object.freeze(rule));
}


function externalBroadcastRules(node, typeRegistry = null, fallbackType = "") {
    const nodeType = classType(node) || String(fallbackType ?? "").trim();
    if (!nodeType || nodeType.startsWith("Anythingwhatiwant_")) return null;
    const declaredInputs = inputRecords(node);
    const registeredInputs = registeredInputRecords(typeRegistry, nodeType);
    const declaredNames = new Set(declaredInputs.map((input) => String(input?.name ?? "")));
    const registeredByName = new Map(
        registeredInputs.map((input) => [String(input?.name ?? ""), input]),
    );
    const records = [
        ...declaredInputs.map((input) => ({
            ...(registeredByName.get(String(input?.name ?? "")) ?? {}),
            ...input,
            type: input?.type ?? registeredByName.get(String(input?.name ?? ""))?.type,
            _awiwDeclaredSocket: true,
        })),
        ...registeredInputs
            .filter((input) => !declaredNames.has(String(input?.name ?? "")))
            .map((input) => ({ ...input, _awiwDeclaredSocket: false })),
    ];
    const rules = {};
    for (const input of records) {
        const name = String(input?.name ?? "").trim();
        if (!name || input?.widget) continue;
        const type = normalizedSocketType(input?.type);
        const sourceRules = externalProviderRules(name, type).filter((rule) => (
            !rule.requireDeclaredSocket || input?._awiwDeclaredSocket === true
        ));
        if (sourceRules.length) rules[name] = Object.freeze(sourceRules);
    }
    return Object.keys(rules).length ? rules : null;
}


export function wirelessRulesForGraphNode(node, typeRegistry = null) {
    return TARGET_RULES[classType(node)] ?? externalBroadcastRules(node, typeRegistry);
}


function targetRuleEnabled(apiNode, inputName) {
    // An explicit VIDEO is the source. A nearby image branch must not be
    // silently attached as a second source when queuing the shared upscaler.
    if (isUpscaleStudioNodeId(classType(apiNode)) && inputName === "image"
        && apiNode?.inputs?.video != null) return false;
    if (isPromptEncoderNodeId(classType(apiNode)) && inputName === "lora_prompt"
        && apiNode?.inputs?.lora_prompt_enabled === false) return false;
    // Positive prompt auto-routing is opt-in as one unit. When disabled the
    // encoder must keep its local editor authoritative and acquire neither a
    // Generator nor a Multiline Text dependency.
    if (
        isPromptEncoderNodeId(classType(apiNode))
        && inputName === "positive_in"
    ) {
        return apiNode?.inputs?.generator_enabled === true;
    }
    return true;
}


function classType(value) {
    return String(value?.class_type ?? value?.comfyClass ?? value?.type ?? "").trim();
}


// Set/Get nodes are graph-routing relays, not image producers.  They remain
// perfectly valid when a user wires one explicitly, but presenting every
// relay as an automatic IMAGE source makes the real decoder/detailer/upscaler
// impossible to identify and can turn one image branch into a false
// ambiguity.  Keep this predicate shared by queue-time routing and source
// picker UIs so both surfaces always describe the same candidate set.
export function isSetGetRelayNode(value) {
    const candidates = [
        value?.class_type,
        value?.comfyClass,
        value?.type,
        value?.constructor?.type,
    ];
    return candidates.some((candidate) => {
        const normalized = String(candidate ?? "").trim().toLowerCase();
        return normalized === "setnode" || normalized === "getnode";
    });
}


function locatorScope(locator) {
    const text = String(locator ?? "");
    const index = text.lastIndexOf(":");
    return index < 0 ? "" : text.slice(0, index);
}


function locatorLeaf(locator) {
    return String(locator ?? "").split(":").filter(Boolean).at(-1) ?? "";
}


function ancestorScopes(locator) {
    const parts = locatorScope(locator).split(":").filter(Boolean);
    const scopes = [];
    while (parts.length) {
        scopes.push(parts.join(":"));
        parts.pop();
    }
    scopes.push("");
    return scopes;
}


function compareLocators(left, right) {
    const leftParts = String(left).split(":");
    const rightParts = String(right).split(":");
    const length = Math.max(leftParts.length, rightParts.length);
    for (let index = 0; index < length; index += 1) {
        if (leftParts[index] === undefined) return -1;
        if (rightParts[index] === undefined) return 1;
        const leftNumber = Number(leftParts[index]);
        const rightNumber = Number(rightParts[index]);
        if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
            if (leftNumber !== rightNumber) return leftNumber - rightNumber;
        } else {
            const compared = leftParts[index].localeCompare(rightParts[index]);
            if (compared) return compared;
        }
    }
    return 0;
}


function isPromptLink(value, output) {
    return Boolean(
        Array.isArray(value)
        && value.length === 2
        && (typeof value[0] === "string" || typeof value[0] === "number")
        && Number.isInteger(Number(value[1]))
        && output
        && Object.hasOwn(output, String(value[0])),
    );
}


function createQueueLookup(output, workflow) {
    const providers = new Map();
    for (const [locator, node] of Object.entries(output)) {
        const type = classType(node);
        const records = providers.get(type) ?? [];
        records.push([locator, node]);
        providers.set(type, records);
    }
    const definitions = new Map();
    const subgraphs = Array.isArray(workflow?.definitions?.subgraphs)
        ? workflow.definitions.subgraphs
        : [];
    for (const definition of subgraphs) {
        const key = String(definition?.id);
        if (!definitions.has(key)) definitions.set(key, definition);
    }
    // Only structural identities are cached, and only for this synchronous
    // queue pass. Inputs change as wireless links are added; dependency checks
    // must continue to inspect workingOutput after every inserted link.
    return { providers, definitions, nodeTables: new WeakMap(), paths: new Map() };
}


function candidateTiersFor(output, targetLocator, sourceRule, candidateAllowed = null, lookup = null) {
    const entries = lookup?.providers.get(sourceRule.classType) ?? (lookup ? [] : Object.entries(output));
    const tiers = ancestorScopes(targetLocator).map((scope) => entries
        .filter(([locator, node]) => (
            locator !== String(targetLocator)
            && locatorScope(locator) === scope
            && classType(node) === sourceRule.classType
            && (!candidateAllowed || candidateAllowed(String(locator), node, sourceRule))
        ))
        .map(([locator]) => String(locator))
        .sort(compareLocators));
    if (sourceRule.globalUnique) {
        const covered = new Set(tiers.flat());
        const global = entries
            .filter(([locator, node]) => (
                locator !== String(targetLocator)
                && !covered.has(String(locator))
                && classType(node) === sourceRule.classType
                && (!candidateAllowed || candidateAllowed(String(locator), node, sourceRule))
            ))
            .map(([locator]) => String(locator))
            .sort(compareLocators);
        tiers.push(global);
    }
    return tiers;
}


function normalizeSelection(value) {
    if (typeof value === "string" || typeof value === "number") {
        return {
            sourceId: String(value),
            sourceLocator: "",
            sourceType: "",
            sourceOutput: null,
            sourceOutputName: "",
        };
    }
    if (!value || typeof value !== "object") return null;
    const sourceLocator = String(value.source_locator ?? value.sourceLocator ?? "").trim();
    const sourceId = String(value.source_id ?? value.sourceId ?? value.locator ?? "").trim();
    const sourceType = String(value.source_type ?? value.sourceType ?? value.class_type ?? "").trim();
    const rawOutput = value.source_output_index ?? value.sourceOutputIndex
        ?? value.source_output ?? value.sourceOutput;
    const sourceOutput = rawOutput !== undefined
        && rawOutput !== null
        && String(rawOutput).trim() !== ""
        && Number.isInteger(Number(rawOutput))
        ? Number(rawOutput)
        : null;
    const sourceOutputName = String(
        value.source_output_name ?? value.sourceOutputName ?? "",
    ).trim();
    return sourceLocator || sourceId ? {
        sourceId,
        sourceLocator,
        sourceType,
        sourceOutput,
        sourceOutputName,
    } : null;
}


function locateWorkflowPath(workflow, locator, lookup = null) {
    if (!workflow || typeof workflow !== "object") return null;
    const key = String(locator ?? "");
    if (lookup?.paths.has(key)) return lookup.paths.get(key);
    const parts = String(locator ?? "").split(":").filter(Boolean);
    if (!parts.length || !Array.isArray(workflow.nodes)) return null;
    const subgraphs = Array.isArray(workflow.definitions?.subgraphs)
        ? workflow.definitions.subgraphs
        : [];
    let nodes = workflow.nodes;
    const path = [];
    for (let index = 0; index < parts.length; index += 1) {
        let table = lookup?.nodeTables.get(nodes);
        if (lookup && !table) {
            table = new Map();
            for (const candidate of nodes) {
                const id = String(candidate?.id);
                if (!table.has(id)) table.set(id, candidate);
            }
            lookup.nodeTables.set(nodes, table);
        }
        const found = table
            ? table.get(parts[index]) ?? null
            : nodes.find((candidate) => String(candidate?.id) === parts[index]) ?? null;
        if (!found) {
            lookup?.paths.set(key, null);
            return null;
        }
        path.push(found);
        if (index === parts.length - 1) {
            lookup?.paths.set(key, path);
            return path;
        }
        const definition = lookup
            ? lookup.definitions.get(String(found.type))
            : subgraphs.find((candidate) => String(candidate?.id) === String(found.type));
        if (!Array.isArray(definition?.nodes)) {
            lookup?.paths.set(key, null);
            return null;
        }
        nodes = definition.nodes;
    }
    return null;
}


function locateWorkflowNode(workflow, locator, lookup = null) {
    return locateWorkflowPath(workflow, locator, lookup)?.at(-1) ?? null;
}


function workflowInputFor(node, inputName) {
    return inputRecords(node).find(
        (input) => String(input?.name ?? "") === String(inputName),
    ) ?? null;
}


function workflowNodeActive(node) {
    return !node || (node.mode !== 2 && node.mode !== 4);
}


function workflowLocatorActive(workflow, locator, lookup = null) {
    const path = locateWorkflowPath(workflow, locator, lookup);
    // Older or partial workflow payloads may omit the serialised node while
    // still containing the flattened API node. Preserve the historic
    // permissive behaviour in that case; whenever a path is present, every
    // enclosing subgraph host must be executable as well as the leaf.
    return !path || path.every(workflowNodeActive);
}


function workflowInputHasLink(input) {
    const link = input?.link;
    if (Array.isArray(link)) return link.length > 0;
    return link !== null && link !== undefined;
}


function workflowOutputHasLink(workflow, locator, outputIndex, lookup = null) {
    const node = locateWorkflowNode(workflow, locator, lookup);
    const output = Array.isArray(node?.outputs) ? node.outputs[Number(outputIndex)] : null;
    const links = output?.links;
    if (Array.isArray(links)) return links.length > 0;
    return links !== null && links !== undefined;
}


function promptValueHasSourceLink(value, output, sourceLocator, sourceOutput) {
    const expectedLocator = String(sourceLocator);
    const expectedOutput = Number(sourceOutput);
    if (isPromptLink(value, output)) {
        return String(value[0]) === expectedLocator && Number(value[1]) === expectedOutput;
    }
    if (Array.isArray(value)) {
        return value.some((item) => promptValueHasSourceLink(
            item,
            output,
            expectedLocator,
            expectedOutput,
        ));
    }
    if (value && typeof value === "object") {
        return Object.values(value).some((item) => promptValueHasSourceLink(
            item,
            output,
            expectedLocator,
            expectedOutput,
        ));
    }
    return false;
}


function promptOutputHasConsumer(output, sourceLocator, sourceOutput) {
    return Object.values(output).some((node) => (
        Object.values(node?.inputs ?? {}).some((value) => promptValueHasSourceLink(
            value,
            output,
            sourceLocator,
            sourceOutput,
        ))
    ));
}


function targetInputHasExplicitLink(prompt, output, targetLocator, inputName, lookup = null) {
    if (isPromptLink(output?.[targetLocator]?.inputs?.[inputName], output)) return true;
    return workflowInputHasLink(
        workflowInputFor(locateWorkflowNode(prompt?.workflow, targetLocator, lookup), inputName),
    );
}


function externalInputAvailable(apiNode, inputName, workflowInput, output) {
    if (!workflowInput || workflowInput?.widget || workflowInputHasLink(workflowInput)) return false;
    if (!apiNode?.inputs || !Object.hasOwn(apiNode.inputs, inputName)) return true;
    const value = apiNode.inputs[inputName];
    if (isPromptLink(value, output)) return false;
    return value === null || value === undefined;
}


function selectionIdentity(selection) {
    if (!selection) return "";
    return [
        selection.sourceLocator,
        selection.sourceId,
        selection.sourceType,
        Number.isInteger(selection.sourceOutput) ? selection.sourceOutput : "",
        selection.sourceOutputName,
    ].join("\u0000");
}


function externalPairStates(
    prompt,
    output,
    targetLocator,
    apiNode,
    workflowNode,
    rules,
    registeredInputs,
    lookup = null,
) {
    const groups = new Map();
    for (const [inputName, sourceRules] of Object.entries(rules ?? {})) {
        const group = String(
            sourceRules.find((rule) => rule?.externalPairGroup)?.externalPairGroup ?? "",
        ).trim();
        if (!group) continue;
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group).push({ inputName, sourceRules });
    }

    const states = new Map();
    for (const [group, members] of groups) {
        // A width-only or height-only consumer is still a valid target. Pair
        // safety matters only when both companion sockets are present.
        if (members.length < 2) continue;
        const explicitSources = [];
        const selections = [];
        for (const member of members) {
            const workflowInput = workflowInputFor(workflowNode, member.inputName)
                ?? registeredInputs.find(
                    (input) => String(input?.name ?? "") === String(member.inputName),
                )
                ?? null;
            const available = externalInputAvailable(
                apiNode,
                member.inputName,
                workflowInput,
                output,
            );
            if (!available) {
                const value = apiNode?.inputs?.[member.inputName];
                const sourceLocator = isPromptLink(value, output) ? String(value[0]) : "";
                const sourceOutput = isPromptLink(value, output) ? Number(value[1]) : -1;
                const sourceType = classType(output?.[sourceLocator]);
                const matchingRule = member.sourceRules.find((rule) => (
                    rule.classType === sourceType
                    && wirelessProviderOutput(rule.classType, rule.output)?.index === sourceOutput
                ));
                if (matchingRule) {
                    explicitSources.push({
                        sourceId: locatorLeaf(sourceLocator),
                        sourceLocator,
                        sourceType,
                        sourceOutput,
                        sourceOutputName: matchingRule.output,
                    });
                }
            }
            const selection = selectionFor(prompt, targetLocator, member.inputName, lookup);
            if (selection) selections.push(selection);
        }
        // Use one authoritative choice for the pair. This also repairs legacy
        // workflows where only width or only height stored an exact provider.
        // When two old choices disagree, deterministic input order wins rather
        // than producing width and height from different Resolution Studios.
        const distinctSelections = new Map(
            selections.map((selection) => [selectionIdentity(selection), selection]),
        );
        states.set(group, Object.freeze({
            selection: explicitSources[0]
                ?? distinctSelections.values().next().value
                ?? null,
        }));
    }
    return states;
}


function promptDependsOn(output, sourceLocator, targetLocator) {
    const target = String(targetLocator);
    const pending = [String(sourceLocator)];
    const visited = new Set();
    const queueLinks = (value) => {
        if (isPromptLink(value, output)) {
            pending.push(String(value[0]));
            return;
        }
        if (Array.isArray(value)) {
            for (const item of value) queueLinks(item);
            return;
        }
        if (value && typeof value === "object") {
            for (const item of Object.values(value)) queueLinks(item);
        }
    };
    while (pending.length) {
        const locator = pending.pop();
        if (locator === target) return true;
        if (visited.has(locator) || !Object.hasOwn(output, locator)) continue;
        visited.add(locator);
        for (const value of Object.values(output[locator]?.inputs ?? {})) queueLinks(value);
    }
    return false;
}


function promptNodeHasCycle(output, sourceLocator) {
    const source = String(sourceLocator);
    if (!Object.hasOwn(output, source)) return false;
    const pending = [];
    const visited = new Set();
    const queueLinks = (value) => {
        if (isPromptLink(value, output)) {
            pending.push(String(value[0]));
            return;
        }
        if (Array.isArray(value)) {
            for (const item of value) queueLinks(item);
            return;
        }
        if (value && typeof value === "object") {
            for (const item of Object.values(value)) queueLinks(item);
        }
    };
    for (const value of Object.values(output[source]?.inputs ?? {})) queueLinks(value);
    while (pending.length) {
        const locator = pending.pop();
        if (locator === source) return true;
        if (visited.has(locator) || !Object.hasOwn(output, locator)) continue;
        visited.add(locator);
        for (const value of Object.values(output[locator]?.inputs ?? {})) queueLinks(value);
    }
    return false;
}


function selectionLocatorMatches(locator, selection) {
    if (!selection) return false;
    if (selection.sourceLocator) return selection.sourceLocator === String(locator);
    return selection.sourceId === String(locator)
        || selection.sourceId === locatorLeaf(locator);
}


function workflowImageOutputRecords(prompt, output, targetLocator, lookup = null) {
    return workflowTypedOutputRecords(prompt, output, targetLocator, "IMAGE", lookup);
}


function workflowTypedOutputRecords(prompt, output, targetLocator, socketType, lookup = null) {
    const expectedType = normalizedSocketType(socketType);
    const records = [];
    for (const [locator, apiNode] of Object.entries(output)) {
        if (
            String(locator) === String(targetLocator)
            || !workflowLocatorActive(prompt?.workflow, locator, lookup)
            || promptDependsOn(output, locator, targetLocator)
            || isSetGetRelayNode(apiNode)
        ) continue;
        const workflowNode = locateWorkflowNode(prompt?.workflow, locator, lookup);
        if (!Array.isArray(workflowNode?.outputs)) continue;
        workflowNode.outputs.forEach((socket, index) => {
            if (normalizedSocketType(socket?.type) !== expectedType) return;
            if (
                expectedType === "MODEL"
                && isModelStudioNodeId(classType(apiNode))
                && index === 3
                && !String(apiNode?.inputs?.secondary_diffusion_name ?? "").trim()
            ) return;
            records.push(Object.freeze({
                locator: String(locator),
                output: index,
                outputName: String(socket?.name ?? `${expectedType} ${index + 1}`),
                sourceType: classType(apiNode),
                scope: locatorScope(locator),
            }));
        });
    }
    return records.sort((left, right) => (
        compareLocators(left.locator, right.locator)
        || left.output - right.output
    ));
}


function resolveSelectedTypedOutputSource(
    prompt,
    output,
    targetLocator,
    selection,
    socketType,
    lookup = null,
) {
    const expectedType = normalizedSocketType(socketType);
    const records = workflowTypedOutputRecords(
        prompt,
        output,
        targetLocator,
        expectedType,
        lookup,
    );
    const selected = records.filter((record) => (
        selectionLocatorMatches(record.locator, selection)
        && (!selection.sourceType || selection.sourceType === record.sourceType)
        && (
            !Number.isInteger(selection.sourceOutput)
            || selection.sourceOutput === record.output
        )
        && (
            !selection.sourceOutputName
            || selection.sourceOutputName === record.outputName
        )
    ));
    if (selected.length === 1) {
        return {
            status: "resolved",
            locator: selected[0].locator,
            output: selected[0].output,
            candidates: [selected[0].locator],
            exactTypedOutput: expectedType,
            discovered: records.length,
            metadataRecords: records.length,
            selected: true,
        };
    }
    // An exact node+socket choice is authoritative.  If either part vanished,
    // never replace it with a newly discovered provider.
    return {
        status: "missing",
        sourceRule: { classType: expectedType, output: expectedType.toLowerCase() },
        candidates: [],
        exactTypedOutput: expectedType,
        discovered: records.length,
        metadataRecords: records.length,
        selected: true,
    };
}


function imageOutputCandidate(record) {
    return Object.freeze({
        locator: record.locator,
        output: record.output,
        outputName: record.outputName,
        sourceType: record.sourceType,
    });
}


function resolveImagePreviewSource(prompt, output, targetLocator, selection = null, lookup = null) {
    const records = workflowImageOutputRecords(prompt, output, targetLocator, lookup);
    if (selection) {
        const selected = records.filter((record) => (
            selectionLocatorMatches(record.locator, selection)
            && (!selection.sourceType || selection.sourceType === record.sourceType)
            && (
                Number.isInteger(selection.sourceOutput)
                    ? selection.sourceOutput === record.output
                    : (
                        selection.sourceOutputName
                            ? selection.sourceOutputName === record.outputName
                            : true
                    )
            )
        ));
        if (selected.length === 1) {
            return {
                status: "resolved",
                locator: selected[0].locator,
                output: selected[0].output,
                candidates: [selected[0].locator],
                genericImage: true,
                discovered: records.length,
                metadataRecords: records.length,
                selected: true,
            };
        }
        // A saved exact choice is authoritative.  If its node/socket vanished,
        // never silently replace it with whichever IMAGE provider happens to
        // remain in the workflow.
        return {
            status: "missing",
            sourceRule: { classType: "IMAGE", output: "image" },
            candidates: [],
            genericImage: true,
            discovered: records.length,
            metadataRecords: records.length,
            selected: true,
        };
    }
    const scopes = ancestorScopes(targetLocator);
    const eligibleRecords = records.filter((record) => scopes.includes(record.scope));
    for (const scope of scopes) {
        const tier = records.filter((record) => record.scope === scope);
        if (tier.length === 1) {
            return {
                status: "resolved",
                locator: tier[0].locator,
                output: tier[0].output,
                candidates: [tier[0].locator],
                genericImage: true,
                discovered: eligibleRecords.length,
                metadataRecords: records.length,
            };
        }
        if (tier.length > 1) {
            return {
                status: "ambiguous",
                sourceRule: { classType: "IMAGE", output: "image" },
                // IMAGE ambiguity is socket-specific.  A node with two IMAGE
                // outputs must expose two distinct choices instead of being
                // collapsed to one node locator.
                candidates: tier.map(imageOutputCandidate),
                genericImage: true,
                discovered: eligibleRecords.length,
                metadataRecords: records.length,
            };
        }
    }
    return {
        status: "missing",
        sourceRule: { classType: "IMAGE", output: "image" },
        candidates: [],
        genericImage: true,
        discovered: eligibleRecords.length,
        metadataRecords: records.length,
    };
}


function selectionFor(prompt, targetLocator, inputName, lookup = null) {
    const rootHostId = String(targetLocator ?? "").split(":").filter(Boolean)[0];
    if (String(targetLocator).includes(":")) {
        const rootHost = locateWorkflowNode(prompt?.workflow, rootHostId, lookup);
        const instanceSelections = rootHost?.properties?.[WIRELESS_INSTANCE_SELECTION_PROPERTY]
            ?? rootHost?.[WIRELESS_INSTANCE_SELECTION_PROPERTY];
        const instanceValue = instanceSelections?.[String(targetLocator)]?.[inputName];
        const normalizedInstance = normalizeSelection(instanceValue);
        if (normalizedInstance) return normalizedInstance;
    }
    const workflowNode = locateWorkflowNode(prompt?.workflow, targetLocator, lookup);
    const selections = workflowNode?.properties?.[WIRELESS_SELECTION_PROPERTY]
        ?? workflowNode?.[WIRELESS_SELECTION_PROPERTY];
    return normalizeSelection(selections?.[inputName]);
}


function workflowSocketsShareLink(input, outputSocket) {
    const normalizeLinks = (value) => {
        const values = Array.isArray(value) ? value : [value];
        return values
            .map((item) => {
                if (item && typeof item === "object" && !Array.isArray(item)) {
                    return item.id ?? item.link_id ?? item.linkId ?? null;
                }
                return item;
            })
            .filter((item) => item !== null && item !== undefined)
            .map(String);
    };
    const inputLinks = new Set(normalizeLinks(input?.link));
    return normalizeLinks(outputSocket?.links).some((link) => inputLinks.has(link));
}


function workflowExplicitTypedSource(
    prompt,
    output,
    targetLocator,
    inputName,
    socketType,
    lookup = null,
) {
    const targetNode = locateWorkflowNode(prompt?.workflow, targetLocator, lookup);
    const targetInput = workflowInputFor(targetNode, inputName);
    if (!workflowInputHasLink(targetInput)) return null;
    const matches = workflowTypedOutputRecords(
        prompt,
        output,
        targetLocator,
        socketType,
        lookup,
    ).filter((record) => {
        const sourceNode = locateWorkflowNode(prompt?.workflow, record.locator, lookup);
        const sourceOutput = Array.isArray(sourceNode?.outputs)
            ? sourceNode.outputs[record.output]
            : null;
        return workflowSocketsShareLink(targetInput, sourceOutput);
    });
    return matches.length === 1 ? matches[0] : null;
}


function explicitLoRAModelCompanionSelection(prompt, output, targetLocator, lookup = null) {
    const target = output?.[String(targetLocator)];
    if (!isLoRAStudioNodeId(classType(target))) {
        return { explicit: false, selection: null };
    }
    const value = target?.inputs?.model;
    let sourceLocator = "";
    let sourceType = "";
    if (isPromptLink(value, output)) {
        sourceLocator = String(value[0]);
        sourceType = classType(output?.[sourceLocator]);
    } else if (targetInputHasExplicitLink(
        prompt,
        output,
        targetLocator,
        "model",
        lookup,
    )) {
        const workflowSource = workflowExplicitTypedSource(
            prompt,
            output,
            targetLocator,
            "model",
            "MODEL",
            lookup,
        );
        sourceLocator = String(workflowSource?.locator ?? "");
        sourceType = String(workflowSource?.sourceType ?? "");
    } else {
        return { explicit: false, selection: null };
    }
    if (!isModelStudioNodeId(sourceType)) {
        return { explicit: true, selection: null };
    }
    return {
        explicit: true,
        selection: {
            sourceId: locatorLeaf(sourceLocator),
            sourceLocator,
            sourceType,
            sourceOutput: 1,
            sourceOutputName: "clip",
        },
    };
}


function selectionMatches(output, locator, sourceRule, selection) {
    if (!selection) return false;
    if (selection.sourceType && selection.sourceType !== sourceRule.classType) return false;
    return selectionLocatorMatches(locator, selection);
}


function resolvedRecord(sourceRule, candidates, locator, selected = false) {
    return {
        status: "resolved",
        locator,
        output: wirelessProviderOutput(sourceRule.classType, sourceRule.output)?.index ?? 0,
        sourceRule,
        candidates,
        selected,
    };
}


function sourceRuleGroups(sourceRules) {
    const groups = [];
    const groupsByKey = new Map();
    for (let index = 0; index < sourceRules.length; index += 1) {
        const sourceRule = sourceRules[index];
        const role = String(
            sourceRule?.role ?? providerRole(sourceRule?.classType, sourceRule?.output),
        );
        const priority = Number(sourceRule?.priority);
        const key = Number.isFinite(priority) ? `priority:${priority}:${role}` : `role:${role}`;
        let group = groupsByKey.get(key);
        if (!group) {
            group = { key, indices: [] };
            groupsByKey.set(key, group);
            groups.push(group);
        }
        group.indices.push(index);
    }
    return groups;
}


function tierGroupCandidates(group, tierSets, tier) {
    const candidates = [];
    for (const ruleIndex of group.indices) {
        for (const locator of tierSets[ruleIndex]?.[tier] ?? []) {
            candidates.push({ locator, ruleIndex });
        }
    }
    return candidates;
}


function terminalPrunedTierSets(output, sourceRules, tierSets) {
    const result = tierSets.map((tiers) => tiers.map((candidates) => [...candidates]));
    const ruleGroups = sourceRuleGroups(sourceRules);
    const tierCount = Math.max(0, ...result.map((tiers) => tiers.length));
    for (let tier = 0; tier < tierCount; tier += 1) {
        for (const ruleGroup of ruleGroups) {
            const terminalGroups = new Map();
            for (const match of tierGroupCandidates(ruleGroup, result, tier)) {
                const terminalGroup = String(
                    sourceRules[match.ruleIndex]?.autoTerminalGroup ?? "",
                ).trim();
                if (!terminalGroup) continue;
                const terminalKey = `${terminalGroup}\u0000${locatorScope(match.locator)}`;
                const matches = terminalGroups.get(terminalKey) ?? [];
                matches.push(match);
                terminalGroups.set(terminalKey, matches);
            }
            for (const matches of terminalGroups.values()) {
                if (matches.length < 2) continue;
                // Any cycle in the candidate pool is a configuration error. Do
                // not hide it by pruning the cyclic branch and auto-selecting
                // an unrelated terminal beside it.
                if (matches.some((match) => promptNodeHasCycle(output, match.locator))) continue;
                const terminals = matches.filter((candidate) => !matches.some((other) => (
                    other !== candidate
                    && promptDependsOn(output, other.locator, candidate.locator)
                )));
                if (!terminals.length) continue;
                const terminalKeys = new Set(terminals.map(
                    (match) => `${match.ruleIndex}:${match.locator}`,
                ));
                for (const match of matches) {
                    if (terminalKeys.has(`${match.ruleIndex}:${match.locator}`)) continue;
                    result[match.ruleIndex][tier] = result[match.ruleIndex][tier]
                        .filter((locator) => locator !== match.locator);
                }
            }
        }
    }
    return result;
}


function resolveSource(
    output,
    targetLocator,
    sourceRules,
    selection = null,
    candidateAllowed = null,
    lookup = null,
) {
    if (selection) {
        for (const sourceRule of sourceRules) {
            for (const candidates of candidateTiersFor(
                output,
                targetLocator,
                sourceRule,
                candidateAllowed,
                lookup,
            )) {
                const selected = candidates.filter(
                    (locator) => selectionMatches(output, locator, sourceRule, selection),
                );
                if (selected.length === 1) {
                    return resolvedRecord(sourceRule, candidates, selected[0], true);
                }
            }
        }
        const candidates = [...new Set(sourceRules.flatMap((sourceRule) => (
            candidateTiersFor(output, targetLocator, sourceRule, candidateAllowed, lookup).flat()
        )))].sort(compareLocators);
        return {
            status: "missing-selection",
            sourceRule: sourceRules.find((sourceRule) => (
                !selection.sourceType || sourceRule.classType === selection.sourceType
            )) ?? sourceRules.at(-1) ?? null,
            candidates,
            selection,
        };
    }
    const unprunedTierSets = sourceRules.map((sourceRule) => candidateTiersFor(
        output,
        targetLocator,
        sourceRule,
        candidateAllowed,
        lookup,
    ));
    const tierSets = terminalPrunedTierSets(output, sourceRules, unprunedTierSets);
    const ruleGroups = sourceRuleGroups(sourceRules);
    const ancestorTierCount = ancestorScopes(targetLocator).length;
    // Scope always wins before provider preference: exhaust the target's own
    // scope and each ancestor scope for every logical provider role, in declared
    // order, before considering any descendant/sibling provider.  This keeps a
    // root Model Studio ahead of a nested LoRA for a root Sampler while still
    // preserving LoRA -> Model order when both occupy the same tier.
    for (let tier = 0; tier < ancestorTierCount; tier += 1) {
        for (const group of ruleGroups) {
            const matches = tierGroupCandidates(group, tierSets, tier);
            const candidates = matches.map((candidate) => candidate.locator);
            if (candidates.length === 1) {
                const match = matches[0];
                return resolvedRecord(
                    sourceRules[match.ruleIndex],
                    candidates,
                    match.locator,
                );
            }
            if (candidates.length > 1) {
                return {
                    status: "ambiguous",
                    sourceRule: sourceRules[group.indices[0]],
                    candidates,
                };
            }
        }
    }
    // GLOBAL_UNIQUE is a fallback tier shared by AWIW and third-party targets.
    // One active, cycle-safe provider resolves; two or more remain ambiguous.
    for (const group of ruleGroups) {
        const eligibleIndices = group.indices.filter(
            (ruleIndex) => sourceRules[ruleIndex]?.globalUnique,
        );
        if (!eligibleIndices.length) continue;
        const matches = tierGroupCandidates(
            { indices: eligibleIndices },
            tierSets,
            ancestorTierCount,
        );
        const candidates = matches.map((candidate) => candidate.locator);
        if (candidates.length === 1) {
            const match = matches[0];
            return resolvedRecord(
                sourceRules[match.ruleIndex],
                candidates,
                match.locator,
            );
        }
        if (candidates.length > 1) {
            return {
                status: "ambiguous",
                sourceRule: sourceRules[eligibleIndices[0]],
                candidates,
            };
        }
    }
    return { status: "missing", sourceRule: sourceRules.at(-1) ?? null, candidates: [] };
}


function collectUpstreamPromptIds(output, partialExecutionTargets, outputNodeTypes = []) {
    const partialTargets = Array.isArray(partialExecutionTargets)
        ? partialExecutionTargets
            .filter((value) => typeof value === "string" || typeof value === "number")
            .map(String)
        : [];
    const outputTypes = new Set(
        Array.from(outputNodeTypes ?? [], (value) => String(value ?? "").trim()).filter(Boolean),
    );
    const outputTargets = partialTargets.length
        ? partialTargets
        : Object.entries(output)
            .filter(([, node]) => outputTypes.has(classType(node)))
            .map(([locator]) => String(locator));
    if (outputTargets.length === 0) return null;
    const included = new Set();
    const pending = [...outputTargets];
    const queueLinks = (value) => {
        if (!Array.isArray(value)) return;
        if (isPromptLink(value, output)) {
            pending.push(String(value[0]));
            return;
        }
        for (const item of value) queueLinks(item);
    };
    while (pending.length) {
        const locator = pending.pop();
        if (included.has(locator) || !Object.hasOwn(output, locator)) continue;
        included.add(locator);
        for (const value of Object.values(output[locator]?.inputs ?? {})) queueLinks(value);
    }
    return included;
}


function nodeLabel(output, locator) {
    const node = output?.[locator] ?? {};
    return `${classType(node) || "AWIW node"} #${locator}`;
}


function ambiguityCandidateLabel(output, candidate) {
    if (!candidate || typeof candidate !== "object") return nodeLabel(output, candidate);
    const locator = String(candidate.locator ?? "");
    const outputIndex = Number(candidate.output);
    const outputName = String(candidate.outputName ?? "IMAGE");
    const socket = Number.isInteger(outputIndex)
        ? `${outputName} [output ${outputIndex}]`
        : outputName;
    return `${nodeLabel(output, locator)}.${socket}`;
}


export class WirelessAutoLinkAmbiguityError extends Error {
    constructor(ambiguities, output) {
        const lines = ambiguities.map((item) => {
            const candidates = item.candidates
                .map((candidate) => ambiguityCandidateLabel(output, candidate))
                .join(", ");
            if (item.reason === "missing-selection") {
                const saved = item.selection?.sourceLocator
                    || item.selection?.sourceId
                    || "the saved provider";
                return `- ${nodeLabel(output, item.target)}.${item.input}: saved source ${saved} is unavailable`
                    + (candidates ? `; available: ${candidates}` : "; no compatible provider is available");
            }
            return `- ${nodeLabel(output, item.target)}.${item.input}: ${candidates}`;
        });
        super(
            "AWIW wireless auto-link paused because a saved provider is unavailable or more than one provider matches. "
            + "Right-click the target node to choose a wireless provider, or draw one explicit wire:\n"
            + lines.join("\n"),
        );
        this.name = "WirelessAutoLinkAmbiguityError";
        this.ambiguities = ambiguities.map((item) => ({
            ...item,
            candidates: item.candidates.map((candidate) => (
                candidate && typeof candidate === "object" ? { ...candidate } : candidate
            )),
        }));
    }
}


/** A second model belongs to its first: a sampler takes the one of the very Model Studio its own model comes from. */
function secondModelLink(output, samplerLocator) {
    let locator = String(samplerLocator);
    for (let hops = 0; hops < 32; hops += 1) {
        const link = MODEL_INPUTS.map((name) => output[locator]?.inputs?.[name]).find((value) => isPromptLink(value, output));
        if (!link) return null;
        locator = String(link[0]);
        const { inputs } = output[locator];
        if (classType(output[locator]) !== NODE_IDS.modelStudio) continue;
        return link[1] === 0 && inputs?.source_kind === "diffusion" && inputs.secondary_diffusion_name ? [locator, 3] : null;
    }
    return null;
}


export function patchWirelessInputs(prompt, queueOptions = {}) {
    const output = prompt?.output;
    if (!output || typeof output !== "object") {
        return Object.freeze({ patched: 0, links: Object.freeze([]), ambiguities: Object.freeze([]) });
    }

    const workingOutput = Object.fromEntries(
        Object.entries(output).map(([locator, node]) => [
            locator,
            node && typeof node === "object"
                ? { ...node, inputs: { ...(node.inputs ?? {}) } }
                : node,
        ]),
    );
    const links = [];
    const ambiguities = [];
    const lookup = createQueueLookup(workingOutput, prompt?.workflow);
    const targets = Object.keys(workingOutput).sort(compareLocators);
    // A persisted wireless choice is already an exact branch, even though it
    // intentionally has no visible/API IMAGE wire until this queue patch runs.
    // Only truly AUTO archives participate in the unique-target safety gate.
    // Otherwise one selected raw-image archive makes an unrelated terminal
    // AUTO archive idle, which prunes Refiner/Upscale from execution entirely.
    const unlinkedAutoArchiveImageTargets = targets.filter((locator) => (
        isGenerationArchiveNodeId(classType(output[locator]))
        && workflowLocatorActive(prompt?.workflow, locator, lookup)
        && !targetInputHasExplicitLink(prompt, output, locator, "images", lookup)
        && !selectionFor(prompt, locator, "images", lookup)
    ));
    for (const targetLocator of targets) {
        const apiNode = workingOutput[targetLocator];
        const awiwRules = TARGET_RULES[classType(apiNode)] ?? null;
        const workflowNode = locateWorkflowNode(prompt?.workflow, targetLocator, lookup);
        const externalTarget = !awiwRules && !isAwiwClass(apiNode);
        const registeredInputs = registeredInputRecords(
            queueOptions?.inputTypeRegistry,
            classType(apiNode),
        );
        const rules = awiwRules ?? (externalTarget
            ? externalBroadcastRules(
                workflowNode,
                queueOptions?.inputTypeRegistry,
                classType(apiNode),
            )
            : null);
        if (!rules) continue;
        if (externalTarget && !workflowLocatorActive(prompt?.workflow, targetLocator, lookup)) continue;
        const externalPairStatesByGroup = externalTarget
            ? externalPairStates(
                prompt,
                workingOutput,
                targetLocator,
                apiNode,
                workflowNode,
                rules,
                registeredInputs,
                lookup,
            )
            : new Map();
        const externalPairResolutions = new Map();
        // Preserve the saved wireless choice while a visible MODEL wire is
        // present, but never let its old companion CLIP leak into that explicit
        // model branch. A Model Studio wire can identify its own CLIP exactly;
        // other MODEL providers fall back to the normal CLIP Auto/ambiguity
        // rules until the user draws a CLIP wire.
        const explicitLoRAModel = explicitLoRAModelCompanionSelection(
            prompt,
            workingOutput,
            targetLocator,
            lookup,
        );

        for (const [inputName, sourceRules] of Object.entries(rules)) {
            if (!targetRuleEnabled(apiNode, inputName)) continue;
            const externalPairGroup = externalTarget
                ? String(
                    sourceRules.find((rule) => rule?.externalPairGroup)?.externalPairGroup ?? "",
                ).trim()
                : "";
            const externalPairState = externalPairGroup
                ? externalPairStatesByGroup.get(externalPairGroup)
                : null;
            const savedSelection = selectionFor(prompt, targetLocator, inputName, lookup);
            const persistedSelection = externalPairState?.selection
                ?? (
                    isLoRAStudioNodeId(classType(apiNode))
                    && inputName === "clip"
                    && explicitLoRAModel.explicit
                        ? explicitLoRAModel.selection
                        : savedSelection
                );
            const workflowInput = workflowInputFor(workflowNode, inputName)
                ?? registeredInputs.find(
                    (input) => String(input?.name ?? "") === String(inputName),
                )
                ?? null;
            if (externalTarget) {
                if (!externalInputAvailable(apiNode, inputName, workflowInput, workingOutput)) continue;
            } else if (targetInputHasExplicitLink(
                prompt,
                workingOutput,
                targetLocator,
                inputName,
                lookup,
            )) continue;
            const candidateAllowed = (sourceLocator, _sourceNode, sourceRule) => {
                    if (!workflowLocatorActive(prompt?.workflow, sourceLocator, lookup)) return false;
                    if (promptDependsOn(workingOutput, sourceLocator, targetLocator)) return false;
                    if (
                        isGenerationArchiveNodeId(classType(apiNode))
                        && inputName === "images"
                        && promptNodeHasCycle(workingOutput, sourceLocator)
                    ) return false;
                    if (
                        sourceRule?.requireUniqueUnlinkedTarget
                        && (
                            unlinkedAutoArchiveImageTargets.length !== 1
                            || unlinkedAutoArchiveImageTargets[0] !== String(targetLocator)
                        )
                    ) return false;
                    if (sourceRule?.requireUnusedOutput) {
                        const sourceOutput = wirelessProviderOutput(
                            sourceRule.classType,
                            sourceRule.output,
                        )?.index ?? 0;
                        if (workflowOutputHasLink(prompt?.workflow, sourceLocator, sourceOutput, lookup)) {
                            return false;
                        }
                        if (promptOutputHasConsumer(output, sourceLocator, sourceOutput)) return false;
                    }
                    return true;
                };
            const archiveImageTarget = (
                isGenerationArchiveNodeId(classType(apiNode))
                && inputName === "images"
            );
            const genericImageTarget = (
                isImagePreviewNodeId(classType(apiNode))
                || archiveImageTarget
            ) && inputName === "images";
            const genericImage = genericImageTarget && persistedSelection
                ? resolveImagePreviewSource(
                    prompt,
                    workingOutput,
                    targetLocator,
                    persistedSelection,
                    lookup,
                )
                : null;
            const exactSlotSelection = persistedSelection
                && (
                    Number.isInteger(persistedSelection.sourceOutput)
                    || Boolean(persistedSelection.sourceOutputName)
                );
            const exactTypedOutput = exactSlotSelection
                && (
                    (
                        isImageRefinerNodeId(classType(apiNode))
                        && inputName === "image"
                    )
                    || (
                        isUpscaleStudioNodeId(classType(apiNode))
                        && inputName === "image"
                    )
                    || (
                        isSamplerStudioNodeId(classType(apiNode))
                        && inputName === "model"
                    )
                    || (
                        isLoRAStudioNodeId(classType(apiNode))
                        && inputName === "model"
                    )
                )
                ? resolveSelectedTypedOutputSource(
                    prompt,
                    workingOutput,
                    targetLocator,
                    persistedSelection,
                    inputName === "image" ? "IMAGE" : "MODEL",
                    lookup,
                )
                : null;
            const cachedPairResolution = externalPairState
                ? externalPairResolutions.get(externalPairGroup)
                : null;
            const baseResolution = cachedPairResolution ?? exactTypedOutput ?? (genericImage
                && (
                    genericImage.status !== "missing"
                    || genericImage.metadataRecords > 0
                    || Number.isInteger(persistedSelection?.sourceOutput)
                )
                ? genericImage
                : resolveSource(
                    workingOutput,
                    targetLocator,
                    sourceRules,
                    persistedSelection,
                    candidateAllowed,
                    lookup,
                ));
            if (externalPairState && !cachedPairResolution) {
                externalPairResolutions.set(externalPairGroup, baseResolution);
            }
            const pairSourceRule = (
                externalPairState
                && baseResolution.status === "resolved"
            )
                ? sourceRules.find((rule) => (
                    rule.classType === baseResolution.sourceRule?.classType
                ))
                : null;
            const resolution = pairSourceRule
                ? {
                    ...baseResolution,
                    output: wirelessProviderOutput(
                        pairSourceRule.classType,
                        pairSourceRule.output,
                    )?.index ?? baseResolution.output,
                    sourceRule: pairSourceRule,
                }
                : baseResolution;
            if (resolution.status === "resolved") {
                apiNode.inputs[inputName] = [resolution.locator, resolution.output];
                links.push(Object.freeze({
                    source: resolution.locator,
                    output: resolution.output,
                    target: String(targetLocator),
                    input: inputName,
                    broadcast: externalTarget,
                }));
            } else if (resolution.status === "ambiguous") {
                const idleImageConsumer = genericImageTarget && !persistedSelection;
                if (!idleImageConsumer) {
                    ambiguities.push({
                        target: String(targetLocator),
                        input: inputName,
                        classType: resolution.sourceRule.classType,
                        candidates: resolution.candidates,
                        broadcast: externalTarget,
                    });
                }
            } else if (resolution.status === "missing-selection" && inputName === "seed") {
                ambiguities.push({
                    target: String(targetLocator),
                    input: inputName,
                    classType: resolution.sourceRule?.classType ?? "",
                    candidates: resolution.candidates,
                    selection: resolution.selection,
                    reason: "missing-selection",
                    broadcast: externalTarget,
                });
            }
        }
    }

    for (const target of targets) {
        if (!isSamplerStudioNodeId(classType(workingOutput[target]))
            || targetInputHasExplicitLink(prompt, workingOutput, target, "unconditional_model", lookup)) continue;
        const link = secondModelLink(workingOutput, target);
        if (!link) continue;
        workingOutput[target].inputs.unconditional_model = link;
        links.push(Object.freeze({ source: link[0], output: link[1], target: String(target), input: "unconditional_model" }));
    }

    const anyValueToTextLocators = Object.entries(workingOutput)
        .filter(([, node]) => ANY_VALUE_TO_TEXT_NODE_IDS.includes(classType(node)))
        .map(([locator]) => String(locator))
        .sort(compareLocators);
    const archiveLocators = Object.entries(workingOutput)
        .filter(([, node]) => isGenerationArchiveNodeId(classType(node)))
        .map(([locator]) => String(locator))
        .sort(compareLocators);
    for (const archiveLocator of archiveLocators) {
        const archiveNode = workingOutput[archiveLocator];
        anyValueToTextLocators.forEach((sourceLocator, index) => {
            const inputName = `awiw_any_value_to_text_${index + 1}`;
            if (isPromptLink(archiveNode.inputs[inputName], workingOutput)) return;
            archiveNode.inputs[inputName] = [sourceLocator, 0];
            links.push(Object.freeze({
                source: sourceLocator,
                output: 0,
                target: archiveLocator,
                input: inputName,
            }));
        });
    }

    const included = collectUpstreamPromptIds(
        workingOutput,
        queueOptions?.partialExecutionTargets,
        queueOptions?.outputNodeTypes,
    );
    const relevantAmbiguities = included
        ? ambiguities.filter((item) => included.has(item.target))
        : ambiguities;
    if (relevantAmbiguities.length) {
        throw new WirelessAutoLinkAmbiguityError(relevantAmbiguities, workingOutput);
    }
    for (const link of links) {
        const targetNode = output[link.target];
        if (!targetNode || typeof targetNode !== "object") continue;
        if (!targetNode.inputs || typeof targetNode.inputs !== "object") targetNode.inputs = {};
        targetNode.inputs[link.input] = [link.source, link.output];
    }
    return Object.freeze({
        patched: links.length,
        links: Object.freeze(links),
        ambiguities: Object.freeze([]),
    });
}


function graphNodes(graph) {
    if (Array.isArray(graph?._nodes)) return graph._nodes;
    if (Array.isArray(graph?.nodes)) return graph.nodes;
    if (graph?._nodes_by_id && typeof graph._nodes_by_id === "object") {
        return Object.values(graph._nodes_by_id);
    }
    return [];
}


function activeNode(node) {
    // LiteGraph NEVER and BYPASS nodes cannot provide a usable sampler result.
    return node && node.mode !== 2 && node.mode !== 4;
}


function inputIndex(node, name) {
    return (node?.inputs ?? []).findIndex((input) => input?.name === name);
}


function outputIndex(node, name, fallback = 0) {
    const index = (node?.outputs ?? []).findIndex((output) => output?.name === name);
    return index < 0 ? fallback : index;
}


function inputHasLink(node, index) {
    const link = node?.inputs?.[index]?.link;
    return link !== null && link !== undefined;
}


function graphLink(graph, linkId) {
    if (linkId === null || linkId === undefined) return null;
    const links = graph?.links;
    if (links instanceof Map) return links.get(linkId) ?? links.get(String(linkId)) ?? null;
    if (links && typeof links === "object") return links[linkId] ?? links[String(linkId)] ?? null;
    return null;
}


function nodeById(graph, nodeId) {
    if (nodeId === null || nodeId === undefined) return null;
    try {
        const resolved = graph?.getNodeById?.(nodeId) ?? graph?.getNodeById?.(String(nodeId));
        if (resolved) return resolved;
    } catch {
        // Transient subgraph reconciliation can make the indexed lookup throw.
    }
    const indexed = graph?._nodes_by_id;
    if (indexed && typeof indexed === "object") {
        const resolved = indexed[nodeId] ?? indexed[String(nodeId)];
        if (resolved) return resolved;
    }
    return graphNodes(graph).find((node) => String(node?.id) === String(nodeId)) ?? null;
}


export function resolveGraphInputOrigin(node, inputName) {
    const index = inputIndex(node, inputName);
    if (index < 0) return null;
    const linkId = node?.inputs?.[index]?.link;
    if (linkId === null || linkId === undefined) return null;
    const link = graphLink(node?.graph, linkId);
    if (!link) return null;
    const originId = Array.isArray(link) ? link[1] : link.origin_id;
    const originSlot = Number(Array.isArray(link) ? link[2] : link.origin_slot);
    if (originId === null || originId === undefined || !Number.isInteger(originSlot)) return null;
    const source = nodeById(node?.graph, originId);
    if (!source) return null;
    return Object.freeze({
        node: source,
        output: originSlot,
        outputSlot: source.outputs?.[originSlot] ?? null,
        input: index,
        link,
        linkId,
    });
}


export function inspectSamplerToVAELink(vaeNode) {
    const samplesInput = inputIndex(vaeNode, "samples");
    if (samplesInput < 0) return Object.freeze({ status: "invalid", candidates: Object.freeze([]) });
    if (inputHasLink(vaeNode, samplesInput)) {
        return Object.freeze({ status: "linked", candidates: Object.freeze([]), input: samplesInput });
    }
    const candidates = graphNodes(vaeNode?.graph)
        .filter((node) => (
            node !== vaeNode
            && activeNode(node)
            && isSamplerStudioNodeId(classType(node))
        ))
        .sort((left, right) => compareLocators(left?.id, right?.id));
    return Object.freeze({
        status: candidates.length === 0 ? "missing" : (candidates.length === 1 ? "ready" : "ambiguous"),
        candidates: Object.freeze([...candidates]),
        input: samplesInput,
    });
}


export function connectUniqueSamplerToVAE(vaeNode) {
    const state = inspectSamplerToVAELink(vaeNode);
    if (state.status !== "ready") return state;
    const source = state.candidates[0];
    const sourceOutput = outputIndex(source, "latent", 0);
    if (typeof source?.connect !== "function") {
        return Object.freeze({ ...state, status: "unsupported" });
    }
    const link = source.connect(sourceOutput, vaeNode, state.input);
    vaeNode.graph?.on_change?.();
    vaeNode.setDirtyCanvas?.(true, true);
    return Object.freeze({
        status: "connected",
        candidates: state.candidates,
        input: state.input,
        output: sourceOutput,
        source,
        link,
    });
}


export const AWIW_WIRELESS_RULES = TARGET_RULES;

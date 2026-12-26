import { api } from "/scripts/api.js";
import { app } from "/scripts/app.js";
import { registerGraphProvider } from "../_awiw_core/graph_context.js";
import {
    currentImageSelection,
    imageSourceKey,
    imageSourceName,
    selectedImageSource,
    setImageSelection,
    sortedImageSources,
} from "../_awiw_core/image_source_picker.js";
import {
    currentModelSelection,
    modelSourceKey,
    modelSourceName,
    selectedModelSource,
    setModelSelection,
    sortedModelSources,
} from "../_awiw_core/model_source_picker.js";
import {
    AWIW_WIRELESS_RULES,
    NODE_IDS,
    patchWirelessInputs,
    wirelessRulesForGraphNode,
} from "../_awiw_core/wireless_autolink.js";
import {
    currentWirelessSelections,
    setWirelessSelection as setSharedWirelessSelection,
    wirelessProviderChoices,
} from "../_awiw_core/wireless_selection.js";


const EXTENSION_NAME = "Anythingwhatiwant.WirelessAutoLink";
const QUEUE_PATCH_FLAG = Symbol.for("Anythingwhatiwant.wirelessAutoLink.queuePatch.v1");
const OUTPUT_NODE_TYPES = new Set([
    NODE_IDS.generationArchive,
]);
const CONTEXT_HANDLES = new WeakMap();
const CONTEXT_REMOVAL_FLAG = Symbol.for("Anythingwhatiwant.wirelessAutoLink.contextRemoval.v1");
const SELECTION_MENU_FLAG = Symbol.for("Anythingwhatiwant.wirelessAutoLink.selectionMenu.v1");
const NODE_INPUT_TYPES = new Map();
const LORA_CONTEXT_DESCRIPTOR = Object.freeze({
    type: "lora-studio",
    label: "LoRA Studio",
    capabilities: Object.freeze(["model", "clip", "lora_prompt"]),
});
const PROMPT_GENERATOR_CONTEXT_DESCRIPTOR = Object.freeze({
    type: "prompt-generator",
    label: "Prompt Generator",
    capabilities: Object.freeze(["prompt"]),
});
const SYSTEM_PROMPT_LIBRARY_CONTEXT_DESCRIPTOR = Object.freeze({
    type: "system-prompt-library",
    label: "System Prompt Library",
    capabilities: Object.freeze(["system_prompt"]),
});
const SEED_MEMORY_CONTEXT_DESCRIPTOR = Object.freeze({
    type: "seed-memory",
    label: "Seed Memory",
    capabilities: Object.freeze(["seed"]),
});
const GENERATION_ARCHIVE_CONTEXT_DESCRIPTOR = Object.freeze({
    type: "generation-archive",
    label: "Generation Archive",
    capabilities: Object.freeze(["image_archive"]),
});
const CONTEXT_DESCRIPTORS = Object.freeze({
    [NODE_IDS.loraStudio]: LORA_CONTEXT_DESCRIPTOR,
    [NODE_IDS.systemPromptLibrary]: SYSTEM_PROMPT_LIBRARY_CONTEXT_DESCRIPTOR,
    [NODE_IDS.promptGenerator]: PROMPT_GENERATOR_CONTEXT_DESCRIPTOR,
    [NODE_IDS.promptEncoder]: Object.freeze({
        type: "prompt-encoder",
        label: "Prompt Encoder",
        capabilities: Object.freeze(["positive", "negative", "positive_text", "negative_text"]),
    }),
    [NODE_IDS.emptyLatentStudio]: Object.freeze({
        type: "empty-latent",
        label: "Empty Latent Studio",
        capabilities: Object.freeze(["latent"]),
    }),
    [NODE_IDS.resolutionStudio]: Object.freeze({
        type: "resolution-preset",
        label: "Resolution Studio",
        capabilities: Object.freeze(["width", "height", "resized_image"]),
    }),
    [NODE_IDS.seedMemory]: SEED_MEMORY_CONTEXT_DESCRIPTOR,
    [NODE_IDS.samplerStudio]: Object.freeze({
        type: "sampler-studio",
        label: "Sampler Studio",
        capabilities: Object.freeze(["latent"]),
    }),
    [NODE_IDS.vaeDecodeStudio]: Object.freeze({
        type: "vae-decode",
        label: "VAE Decode Studio",
        capabilities: Object.freeze(["image"]),
    }),
    [NODE_IDS.generationArchive]: GENERATION_ARCHIVE_CONTEXT_DESCRIPTOR,
});


function nodeClass(node) {
    return String(node?.comfyClass ?? node?.type ?? "").trim();
}


function nodeLabel(node) {
    return String(node?.title ?? node?.type ?? node?.comfyClass ?? "AWIW provider").trim()
        || "AWIW provider";
}


function inputTypeFromSpec(spec) {
    if (typeof spec === "string") return spec;
    if (Array.isArray(spec)) return typeof spec[0] === "string" ? spec[0] : "";
    return "";
}


function rememberNodeInputTypes(nodeData) {
    const nodeType = String(nodeData?.name ?? "").trim();
    if (!nodeType) return;
    const inputRoot = nodeData?.input ?? nodeData?.inputs ?? {};
    const records = new Map();
    for (const sectionName of ["required", "optional"]) {
        const section = inputRoot?.[sectionName];
        if (!section || typeof section !== "object") continue;
        for (const [name, spec] of Object.entries(section)) {
            const type = inputTypeFromSpec(spec);
            if (type) records.set(String(name), type);
        }
    }
    NODE_INPUT_TYPES.set(nodeType, records);
}


function currentSelections(node) {
    return currentWirelessSelections(node, app);
}


function setWirelessSelection(node, inputName, sourceRecord = null) {
    return setSharedWirelessSelection(node, inputName, sourceRecord, app);
}


function providerChoices(node, sourceRules) {
    return wirelessProviderChoices(node, sourceRules, app);
}


function exactImageSelectionEntries(node) {
    const nodeType = nodeClass(node);
    if (![
        NODE_IDS.imagePreview,
        NODE_IDS.generationArchive,
    ].includes(nodeType)) return [];
    const records = sortedImageSources(node, app, { includeGlobal: true });
    const current = currentImageSelection(node, app, "images");
    const minimumChoices = nodeType === NODE_IDS.generationArchive ? 1 : 2;
    if (records.length < minimumChoices && !current) return [];

    const selected = selectedImageSource(node, records, app, "images");
    const selectedKey = selected ? imageSourceKey(selected) : "";
    return [
        {
            content: `${current ? "" : "✓ "}AWIW images ← AUTO`,
            callback: () => setImageSelection(node, null, app, "images"),
        },
        ...records.map((record) => ({
            content: `${selectedKey === imageSourceKey(record) ? "✓ " : ""}`
                + `AWIW images ← ${imageSourceName(record)}`,
            callback: () => setImageSelection(node, record, app, "images"),
        })),
    ];
}


/** A model can come from either output of a Model Studio, so it is chosen by output. A LoRA Studio takes its CLIP from the same place. */
function modelSelectionEntries(node) {
    const lora = nodeClass(node) === NODE_IDS.loraStudio;
    if (!lora && nodeClass(node) !== NODE_IDS.samplerStudio) return null;
    const records = sortedModelSources(node, app).filter((record) => !lora || nodeClass(record.node) !== NODE_IDS.loraStudio);
    const current = currentModelSelection(node, app);
    if (records.length < 2 && !current) return [];
    const selected = selectedModelSource(node, records, app);
    const choose = (record) => {
        setModelSelection(node, record, app);
        if (lora) setModelSelection(node, record && nodeClass(record.node) === NODE_IDS.modelStudio
            ? { ...record, outputIndex: 1, outputName: "clip" } : null, app, "clip");
    };
    return [
        { content: `${current ? "" : "✓ "}AWIW model ← AUTO`, callback: () => choose(null) },
        ...records.map((record) => ({
            content: `${selected && modelSourceKey(selected) === modelSourceKey(record) ? "✓ " : ""}AWIW model ← ${modelSourceName(record)}`,
            callback: () => choose(record),
        })),
    ];
}


function installSelectionMenu(node) {
    if (!node || node[SELECTION_MENU_FLAG]) return;
    const initialRules = AWIW_WIRELESS_RULES[nodeClass(node)]
        ?? wirelessRulesForGraphNode(node, NODE_INPUT_TYPES);
    // AWIW nodes have fixed roles, so a missing rule really means there is no
    // provider menu to install. Third-party nodes may add dynamic sockets after
    // nodeCreated; keep a lightweight wrapper on them and resolve their typed
    // inputs only when the menu is actually opened.
    if (!initialRules && nodeClass(node).startsWith("Anythingwhatiwant_")) return;
    const previous = node.getExtraMenuOptions;
    node.getExtraMenuOptions = function (_canvas, options, ...args) {
        const result = previous?.call(this, _canvas, options, ...args);
        if (!Array.isArray(options)) return result;
        const imageEntries = exactImageSelectionEntries(this);
        if (imageEntries.length) {
            options.unshift(...imageEntries, null);
            return result;
        }
        const rules = AWIW_WIRELESS_RULES[nodeClass(this)]
            ?? wirelessRulesForGraphNode(this, NODE_INPUT_TYPES);
        if (!rules) return result;
        const models = modelSelectionEntries(this), entries = models ? [...models] : [];
        const current = currentSelections(this);
        for (const [inputName, sourceRules] of Object.entries(rules)) {
            if (models && inputName === "model") continue;
            const choices = providerChoices(this, sourceRules);
            if (choices.length < 2 && !current[inputName]) continue;
            entries.push({
                content: `${current[inputName] ? "" : "✓ "}AWIW ${inputName} ← AUTO`,
                callback: () => setWirelessSelection(this, inputName, null),
            });
            for (const choice of choices) {
                const source = choice.node;
                const selectedLocator = String(current[inputName]?.source_locator ?? "");
                const selected = (selectedLocator
                    ? selectedLocator === String(choice.locator)
                    : String(current[inputName]?.source_id ?? "") === String(source.id))
                    && (!current[inputName]?.source_type
                        || current[inputName].source_type === nodeClass(source));
                entries.push({
                    content: `${selected ? "✓ " : ""}AWIW ${inputName} ← ${nodeLabel(source)} #${choice.locator}`,
                    callback: () => setWirelessSelection(this, inputName, choice),
                });
            }
        }
        if (entries.length) options.unshift(...entries, null);
        return result;
    };
    node[SELECTION_MENU_FLAG] = true;
}


function registerContext(node) {
    const descriptor = CONTEXT_DESCRIPTORS[nodeClass(node)];
    if (!descriptor) return null;
    const existing = CONTEXT_HANDLES.get(node);
    if (existing) {
        existing.refreshGraph();
        return existing;
    }
    const handle = registerGraphProvider(node, {
        ...descriptor,
        channel: "MAIN",
        ready: true,
    });
    CONTEXT_HANDLES.set(node, handle);
    if (!node[CONTEXT_REMOVAL_FLAG]) {
        const previousRemoved = node.onRemoved;
        node.onRemoved = function (...args) {
            CONTEXT_HANDLES.get(this)?.unregister();
            CONTEXT_HANDLES.delete(this);
            return previousRemoved?.apply(this, args);
        };
        node[CONTEXT_REMOVAL_FLAG] = true;
    }
    return handle;
}


function installQueuePatch() {
    if (api?.[QUEUE_PATCH_FLAG] || typeof api?.queuePrompt !== "function") return false;
    const previousQueuePrompt = api.queuePrompt;
    api.queuePrompt = async function (number, prompt, ...args) {
        patchWirelessInputs(prompt, {
            ...(args[0] && typeof args[0] === "object" ? args[0] : {}),
            outputNodeTypes: OUTPUT_NODE_TYPES,
            inputTypeRegistry: NODE_INPUT_TYPES,
        });
        return await previousQueuePrompt.call(this, number, prompt, ...args);
    };
    Object.defineProperty(api, QUEUE_PATCH_FLAG, {
        configurable: false,
        enumerable: false,
        value: true,
    });
    return true;
}


app.registerExtension({
    name: EXTENSION_NAME,
    beforeRegisterNodeDef(_nodeType, nodeData) {
        rememberNodeInputTypes(nodeData);
        if (nodeData?.output_node && nodeData?.name) OUTPUT_NODE_TYPES.add(String(nodeData.name));
    },
    init() {
        installQueuePatch();
    },
    nodeCreated(node) {
        installSelectionMenu(node);
        registerContext(node);
    },
    loadedGraphNode(node) {
        installSelectionMenu(node);
        registerContext(node)?.refreshGraph();
    },
});


export { installQueuePatch, installSelectionMenu, registerContext, setWirelessSelection };

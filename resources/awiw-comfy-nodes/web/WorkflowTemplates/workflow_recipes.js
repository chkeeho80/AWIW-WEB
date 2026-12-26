import { setImageSelection } from "../_awiw_core/image_source_picker.js";
import { officialPreset } from "../_awiw_core/official_presets.js";

// A recipe is an executable snapshot, not a pointer to a mutable preset library.
// Checkpoint families are explicitly selected by the user; filenames and the
// generic loader profile are not architecture detection.
const PREFIX = "Anythingwhatiwant_";
const RECIPE_ID = "krea2-turbo";
const PROFILE_ID = "builtin:krea2";
const QWEN21_ID = "qwen-image-2.1";
const QWEN21_PROFILE = "builtin:qwen-image-2.1";
const NODE_NAMES = Object.freeze([
    "ModelStudio", "LoRAStudio", "PromptEncoder", "EmptyLatentStudio",
    "SamplerStudio", "VAEDecodeStudio", "ImagePreview", "GenerationArchive", "SeedMemory",
]);
const MAX_PROMPT_LENGTH = 262144;
const MAX_OUTPUT_SUBFOLDER_LENGTH = 180;
// Seed Memory and the shared native seed panel both use this exact bound.
const MAX_RECIPE_SEED = 1_125_899_906_842_624;
const DIMENSIONS = Object.freeze({ min: 512, max: 2048, step: 64 });
// How each recipe samples, and where that comes from: the maker's own workflow (official_presets.js).
const official = (id) => {
    const { steps, cfg, sampler, scheduler, shift, source: sourceUrl } = officialPreset(id);
    return { steps, cfg, sampler, scheduler, sourceUrl, ...(shift == null ? {} : { shift }) };
};
const sampling = ({ steps, cfg, sampler, scheduler }) => ({ steps, cfg, sampler, scheduler });
const CHECKPOINT_RECIPES = Object.freeze([
    { id: "sd15-checkpoint", name: "SD 1.5", folder: "SD15", width: 512, height: 512, ...official("sd15-checkpoint") },
    { id: "sdxl-checkpoint", name: "SDXL / Pony / Illustrious", folder: "SDXL", width: 1024, height: 1024, ...official("sdxl-checkpoint") },
]);
// Only existing Model Studio bundles are admitted here. Qwen's non-Lightning branch is used; no LoRA is implied.
const MOSS_ENCODERS = Object.freeze(["qwen3.5_9b_bf16.safetensors"]);
const MOSS_VAES = Object.freeze(["flux2-vae_small.safetensors"]);
const MOSS_ACCELERATORS = Object.freeze(["8-steps-dmd-lora.safetensors", "8-steps-dmd2-lora.safetensors"]);
const basename = (name) => String(name ?? "").replace(/\\/g, "/").split("/").at(-1);
const DIFFUSION_RECIPES = Object.freeze([
    { id: "moss-image-sft", ...official("moss-image-sft"), name: "MOSS-Image SFT", profileId: "builtin:moss-image-sft", folder: "MOSSImage",
        clipMode: "single", clipType: "moss_image",
        negativeMode: "normal", latentFamily: "flux2", latentMode: "manual",
        modelFiles: ["moss_image_sft_bf16.safetensors", "moss_image_sft_int8_convrot.safetensors"],
        description: "Native ComfyUI MOSS-Image SFT baseline: 25 steps, CFG 2.5, ER-SDE/simple, shift 5, SLG off. A separate 9B encoder is required. Layout JSON is passed unchanged; Korean text quality is unverified." },
    { id: "flux1-dev", ...official("flux1-dev"), name: "FLUX.1 Dev", profileId: "builtin:flux1-dev", folder: "Flux1Dev",
        clipMode: "dual", clipType: "flux",
        negativeMode: "zero_out", latentFamily: "sd3_flux1" },
    { id: "flux3-image-klein", ...official("flux3-image-klein"), name: "FLUX.3 Image Klein", profileId: "builtin:flux3-image-klein", folder: "Flux3Klein",
        clipMode: "single", clipType: "flux3",
        // The official distilled template uses an empty encoded negative at
        // CFG 1 and a native 128-channel Flux2 latent. Keep that path explicit.
        negativeMode: "normal", supportsNegativePrompt: false, latentFamily: "flux2", latentMode: "manual",
        description: "FLUX.3 Image Klein distilled generation. Supply a complete scene caption, including subjects, framing, background and lighting; use an LLM to expand short requests before generating." },
    { id: "qwen-image", ...official("qwen-image"), name: "Qwen Image", profileId: "builtin:qwen-image", folder: "QwenImage",
        clipMode: "single", clipType: "qwen_image",
        negativeMode: "normal", latentFamily: "krea2_qwen_wan_image" },
    { id: "anima-base-v1", ...official("anima-base-v1"), name: "Anima Base v1.0", profileId: "builtin:anima-base-v1", folder: "Anima",
        clipMode: "single", clipType: "stable_diffusion",
        negativeMode: "normal", latentFamily: "krea2_qwen_wan_image" },
    { id: "z-image-base", ...official("z-image-base"), name: "Z-Image Base", profileId: "builtin:z-image-base", folder: "ZImageBase",
        clipMode: "single", clipType: "lumina2",
        negativeMode: "normal", latentFamily: "sd3_flux1" },
    { id: "z-image-turbo", ...official("z-image-turbo"), name: "Z-Image Turbo", profileId: "builtin:z-image-turbo", folder: "ZImageTurbo",
        clipMode: "single", clipType: "lumina2",
        negativeMode: "zero_out", latentFamily: "sd3_flux1" },
    { id: "chroma", ...official("chroma"), name: "Chroma", profileId: "builtin:chroma", folder: "Chroma",
        clipMode: "single", clipType: "chroma",
        negativeMode: "normal", latentFamily: "sd3_flux1" },
    { id: "flux2-klein-9b", ...official("flux2-klein-9b"), name: "FLUX.2 Klein 9B", profileId: "builtin:flux2-klein-9b", folder: "Flux2Klein",
        clipMode: "single", clipType: "flux2",
        negativeMode: "zero_out", latentFamily: "flux2", latentMode: "manual" },
    { id: "flux2-klein-9b-base", ...official("flux2-klein-9b-base"), name: "FLUX.2 Klein 9B Base", profileId: "builtin:flux2-klein-9b-base", folder: "Flux2KleinBase",
        clipMode: "single", clipType: "flux2",
        negativeMode: "normal", latentFamily: "flux2", latentMode: "manual" },
    // Two models: the second makes the side without words, so there is no negative prompt.
    { id: "ideogram4", ...official("ideogram4"), name: "Ideogram 4", profileId: "builtin:ideogram4", folder: "Ideogram4",
        clipMode: "single", clipType: "ideogram4", second: true, promptFormat: "json",
        negativeMode: "zero_out", latentFamily: "flux2", latentMode: "manual",
        description: "Ideogram 4 with its unconditional model: 20 steps, CFG 7 and CFG 3 for the last 30%. Write the prompt as one JSON object with aspect_ratio, high_level_description and compositional_deconstruction {background, elements: [{type, desc}]}: a plain sentence, even a harmless one, often comes back as a grey picture saying 'Image blocked by safety filter'." },
    { id: "ideogram4.6", ...official("ideogram4.6"), name: "Ideogram 4.6", profileId: "builtin:ideogram4.6", folder: "Ideogram46",
        clipMode: "single", clipType: "ideogram4",
        negativeMode: "zero_out", latentFamily: "flux2", latentMode: "manual",
        description: "Ideogram 4.6: one model, 12 steps without guidance. Plain sentences and JSON captions both work." },
]);
// The native nodes beside AWIW's own: those that mix a blend and those that draw its cell first; the number only tells them apart.
const nodeTypeFor = (name) => /^(?:UNETLoader|CheckpointLoaderSimple|ModelMergeSimple|VAEDecode|ImageScale|VAEEncode)#\d$/.test(name) ? name.slice(0, -2)
    : `${PREFIX}${name.replace(/#\d$/, "")}`;
// The standalone node pack shares AWIW's managed Images category. A supplied
// subfolder, including '.', continues to override this built-in default.
const defaultOutputSubfolder = (folder) => `Images/Generated/${folder}/%date:yyyy-MM-dd%`;
const realChoices = (values) => [...new Set((Array.isArray(values) ? values : [])
    .filter((value) => typeof value === "string" && value && !value.startsWith("__")))];

export function workflowOptions(snapshot) {
    const options = snapshot?.workflowOptions;
    return {
        loras: realChoices(options?.loras), samplers: realChoices(options?.samplers),
        schedulers: realChoices(options?.schedulers), vaes: realChoices(snapshot?.assets?.vae ?? options?.vaes),
    };
}

function failure(code, message) {
    return Object.assign(new Error(message), { code });
}

function profileFor(snapshot, profileId = PROFILE_ID) {
    return Array.isArray(snapshot?.profiles)
        ? snapshot.profiles.find((profile) => profile?.id === profileId) ?? null : null;
}

function profileComponents(profile) {
    return [
        ["model", "Diffusion model", profile?.components?.model],
        ...(profile?.components?.secondary_model?.patterns?.length ? [["second", "Second diffusion model", profile.components.secondary_model]] : []),
        ...(profile?.components?.encoders?.length ? profile.components.encoders : [null]).map((component, index) =>
            [index ? `clip${index + 1}` : "clip", index ? `Text encoder ${index + 1}` : "Text encoder", component]),
        ["vae", "VAE", profile?.components?.vae],
    ].map(([kind, label, component]) => ({
        kind, label,
        name: typeof component?.resolved === "string" ? component.resolved : "",
        status: component?.status ?? "missing",
        candidates: Array.isArray(component?.candidates) ? [...component.candidates] : [],
    }));
}

const secondOf = (components) => components.find((component) => component.kind === "second");
const encodersOf = (components) => components.filter((component) => component.kind.startsWith("clip"));

function modelSettings(profile) {
    const qwen21 = profile?.id === QWEN21_PROFILE;
    const definition = DIFFUSION_RECIPES.find((entry) => entry.profileId === profile?.id);
    const clipType = definition?.clipType ?? (qwen21 ? "qwen_image" : "krea2");
    const clipMode = definition?.clipMode ?? "single";
    const encoderCount = clipMode === "dual" ? 2 : 1;
    const settings = profile?.suggested_settings;
    const components = profileComponents(profile), second = secondOf(components), encoders = encodersOf(components);
    // The catalog is the native Comfy folder inventory. Never infer a filename
    // from a display label, take the first ambiguous candidate, or use a path
    // cached by the parent AWIW application.
    if (profile?.status !== "ready" || profile?.runtime_supported === false || !settings
        || components.some((component) => component.status !== "ready" || !component.name)) {
        return null;
    }
    if (settings.source_kind !== "diffusion" || settings.clip_mode !== clipMode
        || settings.clip_type !== clipType || settings.vae_mode !== "external"
        || (settings.secondary_diffusion_name || undefined) !== second?.name
        || settings.diffusion_name !== components[0].name
        || settings.encoder_names?.length !== encoderCount || encoders.length !== encoderCount
        || settings.encoder_names.some((name, index) => name !== encoders[index].name)
        || settings.vae_name !== components.at(-1).name) return null;
    return {
        preset_id: definition?.profileId ?? (qwen21 ? QWEN21_PROFILE : PROFILE_ID),
        source_kind: "diffusion",
        checkpoint_name: "",
        diffusion_name: settings.diffusion_name,
        clip_mode: clipMode,
        clip_name1: settings.encoder_names[0],
        clip_name2: settings.encoder_names[1] ?? "",
        vae_mode: "external",
        vae_name: settings.vae_name,
        weight_dtype: "default",
        clip_type: clipType,
        clip_device: "default",
        context_channel: "main",
        custom_channel: "",
        secondary_diffusion_name: second?.name ?? "", shift: definition?.shift ?? 0,
        preset_name: definition?.name ?? (qwen21 ? "Qwen Image 2.1" : "Krea2"),
    };
}

// Inventory establishes which file can be selected for a loader slot, not its
// tensor architecture. Keep the recipe's loader modes/types fixed and let the
// native loader report an incompatible explicit manual bundle without fallback.
function slotChoices(snapshot, asset, slot, fallback = []) {
    const inventory = snapshot?.assets?.[asset];
    const native = snapshot?.workflowOptions?.modelSlots?.[slot];
    const values = realChoices(Array.isArray(inventory) ? inventory : Array.isArray(native) ? native : fallback);
    return Array.isArray(native) ? values.filter((name) => native.includes(name)) : values;
}

function recipeLoader(recipe) {
    const definition = DIFFUSION_RECIPES.find((entry) => entry.id === recipe.id);
    return { clipMode: definition?.clipMode ?? "single",
        clipType: definition?.clipType ?? (recipe.id === QWEN21_ID ? "qwen_image" : "krea2") };
}

function bundleFields(snapshot, profile, loader) {
    const model = modelSettings(profile);
    const components = profileComponents(profile), encoders = encodersOf(components);
    const field = (kind, label, type, asset, slot, component, selected) => ({
        kind, label, type, selected: selected ?? "",
        choices: slotChoices(snapshot, asset, slot, [...(component?.candidates ?? []), component?.name]),
        recommended: realChoices(component?.candidates),
    });
    const fields = {
        modelName: field("diffusion_model", "Diffusion model", "diffusion", "diffusion_models", "diffusion", components[0], model?.diffusion_name),
        clipName1: field("text_encoder", "Text encoder", loader.clipType, "text_encoders", "clip1", encoders[0], model?.clip_name1),
    };
    if (loader.clipMode === "dual") {
        fields.clipName2 = field("text_encoder", "Text encoder 2", loader.clipType,
            "text_encoders", "clip2", encoders[1], model?.clip_name2);
    }
    fields.vaeName = field("vae", "VAE", "external", "vae", "vae", components.at(-1), model?.vae_name);
    if (loader.clipType === "moss_image") {
        for (const [key, allowed] of [["modelName", loader.modelFiles], ["clipName1", MOSS_ENCODERS], ["vaeName", MOSS_VAES]]) {
            fields[key].choices = fields[key].choices.filter((name) => allowed.includes(basename(name)));
            fields[key].recommended = fields[key].recommended.filter((name) => allowed.includes(basename(name)));
            if (!fields[key].choices.includes(fields[key].selected)) fields[key].selected = "";
        }
    }
    return fields;
}

function bundleSettings(recipe, snapshot, selections) {
    if (recipe.modelSelection) {
        if (selections.clipName1 || selections.clipName2) throw failure("invalid_model", "This checkpoint recipe uses its embedded text encoder.");
        return checkpointSettings(recipe, selections.modelName, selections.vaeName);
    }
    const resolved = modelSettings(profileFor(snapshot, recipe.profileId));
    const loader = recipeLoader(recipe);
    const model = resolved ?? {
        preset_id: "manual", preset_name: recipe.name, source_kind: "diffusion", checkpoint_name: "", diffusion_name: "",
        secondary_diffusion_name: "", clip_mode: loader.clipMode, clip_type: loader.clipType,
        clip_name1: "", clip_name2: "", vae_mode: "external", vae_name: "", weight_dtype: "default",
        clip_device: "default", context_channel: "main", custom_channel: "", shift: DIFFUSION_RECIPES.find((entry) => entry.id === recipe.id)?.shift ?? 0,
    };
    if (recipe.secondModel !== undefined) {
        if (!recipe.secondModel) throw failure("invalid_model", `${recipe.name} needs its second diffusion model as well.`);
        model.secondary_diffusion_name = recipe.secondModel;
    }
    const slots = { modelName: "diffusion_name", clipName1: "clip_name1", clipName2: "clip_name2", vaeName: "vae_name" };
    let custom = false;
    for (const [key, slot] of Object.entries(slots)) {
        const field = recipe.modelFields[key];
        if (!field) {
            if (selections[key]) throw failure("invalid_model", "This recipe does not have a second text encoder slot.");
            continue;
        }
        const name = selections[key] || field.selected;
        if (!name || !field.choices.includes(name)) throw failure("invalid_model", `Choose an installed ${field.label.toLowerCase()} from this loader's catalog.`);
        custom ||= name !== model[slot];
        model[slot] = name;
    }
    if (custom) model.preset_id = "manual";
    return model;
}

export function listRecipes(snapshot) {
    const profile = profileFor(snapshot);
    const components = profileComponents(profile);
    const available = Boolean(modelSettings(profile));
    const missing = components.filter((item) => item.status === "missing");
    const ambiguous = components.filter((item) => item.status === "ambiguous");
    const reasonCode = available ? "" : !profile ? "catalog_unavailable"
        : missing.length ? "missing_files" : ambiguous.length ? "ambiguous_files" : "incompatible_profile";
    const reason = available ? "" : !profile
        ? "Refresh the ComfyUI model catalog to check the Krea2 files."
        : missing.length
            ? `Missing ${missing.map((item) => item.label.toLowerCase()).join(", ")}. Add the required Krea2 files to ComfyUI and refresh.`
            : ambiguous.length
                ? `Multiple matches for ${ambiguous.map((item) => item.label.toLowerCase()).join(", ")}. Resolve duplicate model files in Model Studio and refresh.`
                : "The Krea2 loader profile is incomplete or incompatible. Check its files in Model Studio and refresh.";
    const options = workflowOptions(snapshot);
    const modelChoices = slotChoices(snapshot, "checkpoints", "checkpoint");
    const vaeChoices = slotChoices(snapshot, "vae", "vae", options.vaes);
    const shared = {
        dimensions: { ...DIMENSIONS }, nodeCount: NODE_NAMES.length,
        settingsVersion: 1,
        modelCompatibilityNote: "Manual files must match this recipe's model architecture, text encoder type and VAE. Installed filenames do not prove compatibility; incompatible bundles fail without an automatic fallback.",
        optionalMultilineText: true, optionalRefiner: true, optionalUpscale: true,
        nodeTypes: NODE_NAMES.map((name) => `${PREFIX}${name}`), output: "saved",
    };
    const qwenProfile = profileFor(snapshot, QWEN21_PROFILE);
    const qwenComponents = profileComponents(qwenProfile);
    const qwenAvailable = Boolean(modelSettings(qwenProfile));
    const qwenReason = qwenProfile?.runtime_supported === false
        ? "Update ComfyUI to a version with native Qwen Image 2.1 support, then restart it."
        : "Install the separate Qwen Image 2.1 diffusion model, Qwen3-VL 8B encoder and Qwen Image 2.1 VAE; resolve duplicate matches and refresh the catalog.";
    return [{
        ...shared,
        id: RECIPE_ID,
        name: "Krea2 Turbo",
        description: "AWIW wireless text-to-image workflow with an optional LoRA stack, image preview and configurable saved output.",
        profileId: PROFILE_ID,
        defaultOutputSubfolder: defaultOutputSubfolder("Krea2"),
        available,
        reasonCode,
        reason,
        components,
        defaults: { width: 1024, height: 1024, seed: 0, ...sampling(official(RECIPE_ID)) },
        supportsNegativePrompt: false, modelSelection: false, modelChoices: [], vaeChoices: [],
        modelFields: bundleFields(snapshot, profile, { clipMode: "single", clipType: "krea2" }),
    }, {
        ...shared, id: QWEN21_ID, name: "Qwen Image 2.1", profileId: QWEN21_PROFILE,
        defaultOutputSubfolder: defaultOutputSubfolder("QwenImage21"),
        description: "Native Qwen Image 2.1 text-to-image baseline using its own encoder and VAE. Image editing inputs are not part of this template.",
        available: qwenAvailable, reasonCode: qwenAvailable ? "" : qwenProfile?.runtime_supported === false ? "unsupported_runtime" : "missing_files",
        reason: qwenAvailable ? "" : qwenReason, components: qwenComponents,
        defaults: { width: 1024, height: 1024, seed: 0, ...sampling(official(QWEN21_ID)) },
        supportsNegativePrompt: true, modelSelection: false, modelChoices: [], vaeChoices: [],
        modelFields: bundleFields(snapshot, qwenProfile, { clipMode: "single", clipType: "qwen_image" }),
    }, ...CHECKPOINT_RECIPES.map((definition) => ({
        ...shared, id: definition.id, name: definition.name,
        defaultOutputSubfolder: defaultOutputSubfolder(definition.folder),
        description: "Choose a checkpoint belonging to this family, with its embedded text encoder and VAE. Model architecture is not inferred from filenames.",
        profileId: "manual", available: modelChoices.length > 0,
        reasonCode: modelChoices.length ? "" : "missing_files",
        reason: modelChoices.length ? "" : "Add a compatible checkpoint to ComfyUI and refresh the model catalog.",
        components: [], modelSelection: true, modelChoices: [...modelChoices], vaeChoices: [...vaeChoices],
        modelFields: {
            modelName: { kind: "checkpoint", label: "Checkpoint", type: "checkpoint", selected: "", choices: [...modelChoices] },
            vaeName: { kind: "vae", label: "VAE", type: "embedded", selected: "", choices: [...vaeChoices] },
        },
        supportsNegativePrompt: true,
        defaults: { width: definition.width, height: definition.height, seed: 0, ...sampling(definition) },
    })), ...DIFFUSION_RECIPES.map((definition) => {
        const profile = profileFor(snapshot, definition.profileId), components = profileComponents(profile);
        const compatible = Boolean(modelSettings(profile));
        const samplingAvailable = (!options.samplers.length || options.samplers.includes(definition.sampler))
            && (!options.schedulers.length || options.schedulers.includes(definition.scheduler));
        const available = compatible && samplingAvailable;
        const reasonCode = available ? "" : !profile ? "catalog_unavailable"
            : profile.runtime_supported === false ? "unsupported_runtime"
                : components.some((item) => item.status === "ambiguous") ? "ambiguous_files"
                    : components.some((item) => item.status === "missing") ? "missing_files"
                        : !samplingAvailable ? "unsupported_runtime" : "incompatible_profile";
        return { ...shared, id: definition.id, name: definition.name, profileId: definition.profileId,
            defaultOutputSubfolder: defaultOutputSubfolder(definition.folder),
            description: definition.description ?? `${definition.name} text-to-image baseline using its installed diffusion model, encoder${definition.clipMode === "dual" ? "s" : ""} and VAE.`,
            sourceUrl: definition.sourceUrl,
            available, reasonCode, reason: available ? "" : reasonCode === "unsupported_runtime"
                ? `Update ComfyUI to a version supporting the ${definition.name} model and sampler.`
                : `Install the complete ${definition.name} bundle and resolve any duplicate matches in Model Studio, then refresh.`,
            components, modelSelection: false, modelChoices: [], vaeChoices: [],
            modelFields: bundleFields(snapshot, profile, definition),
            supportsNegativePrompt: definition.supportsNegativePrompt ?? definition.negativeMode !== "zero_out",
            defaults: { width: 1024, height: 1024, seed: 0, ...sampling(definition) },
            ...(definition.promptFormat ? { promptFormat: definition.promptFormat } : {}),
            ...(definition.second ? { secondModel: secondOf(components)?.name ?? "" } : {}),
        };
    })].map((recipe) => {
        const fields = Object.values(recipe.modelFields);
        const capability = snapshot?.workflowOptions?.modelCapabilities;
        const loader = recipeLoader(recipe);
        const loaderReady = !capability || (capability.sourceKinds.includes(recipe.modelSelection ? "checkpoint" : "diffusion")
            && capability.clipModes.includes(recipe.modelSelection ? "embedded" : loader.clipMode)
            && capability.clipTypes.includes(recipe.modelSelection ? "stable_diffusion" : loader.clipType)
            && capability.vaeModes.includes(recipe.modelSelection ? "embedded" : "external"));
        const profile = profileFor(snapshot, recipe.profileId);
        const definition = DIFFUSION_RECIPES.find((entry) => entry.id === recipe.id);
        const samplingReady = (!options.samplers.length || options.samplers.includes(recipe.defaults.sampler))
            && (!options.schedulers.length || options.schedulers.includes(recipe.defaults.scheduler));
        const acceleratorNames = definition?.accelerator ? options.loras.filter((name) => basename(name) === definition.accelerator) : [];
        const accelerationReady = !definition?.accelerator || acceleratorNames.length === 1;
        const manualReady = recipe.secondModel !== "" && loaderReady && samplingReady && accelerationReady && profile?.runtime_supported !== false
            && fields.every((field) => field.choices.length > 0 || field.type === "embedded");
        const defaultReady = recipe.available && loaderReady && accelerationReady && (recipe.modelSelection
            || fields.every((field) => field.selected && field.choices.includes(field.selected)));
        return { ...recipe, manualReady, defaultReady,
            ...(definition?.accelerator ? { requiredLoras: [{ name: acceleratorNames.length === 1 ? acceleratorNames[0] : definition.accelerator, strengthModel: 1, strengthClip: 0 }],
                accelerator: { file: definition.accelerator, available: accelerationReady, status: "local-execution-unverified" },
                ...(!accelerationReady ? { available: false, reasonCode: acceleratorNames.length ? "ambiguous_files" : "missing_files",
                    reason: `Install exactly one ${definition.accelerator} in the ComfyUI LoRA catalog, then refresh. This accelerator is not substituted or stacked automatically.` } : {}) } : {}),
            setupRequired: !recipe.modelSelection && !defaultReady,
            setupReason: !recipe.modelSelection && !defaultReady
                ? "The preset bundle is incomplete. Choose every model, text encoder and VAE file for a compatible manual bundle." : "" };
    });
}

function settingsObject(value, keys, code) {
    if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !keys.includes(key))) {
        throw failure(code, "Use the supported workflow output and processing settings.");
    }
}

function outputSubfolder(value) {
    if (typeof value !== "string" || value.length > MAX_OUTPUT_SUBFOLDER_LENGTH) {
        throw failure("invalid_output", `Use a relative output folder of up to ${MAX_OUTPUT_SUBFOLDER_LENGTH} characters.`);
    }
    const folder = value.trim().replace(/\\/g, "/");
    if (!folder) return "";
    if (folder === ".") return ".";
    // Apply the same contract on Windows, Linux and macOS. Native Archive
    // sanitizes filenames; reject ambiguous user paths before they get there
    // so a selected directory is never silently changed during saving.
    if (folder.startsWith("/") || /[<>:"|?*%\x00-\x1f\x7f]/.test(folder)) {
        throw failure("invalid_output", "Choose a relative folder inside ComfyUI's output folder, without filename tokens or reserved characters.");
    }
    const parts = folder.split("/").filter(Boolean);
    if (parts.some(part => part === "." || part === ".." || part !== part.trim() || /[. ]$/.test(part)
        || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part))) {
        throw failure("invalid_output", "Choose folder names without parent traversal, reserved device names, or trailing dots and spaces.");
    }
    return parts.join("/");
}

function validateWorkflowSettings({ output = {}, refiner = {}, upscale = {} } = {}) {
    settingsObject(output, ["format", "quality", "pngCompression", "embedWorkflow", "subfolder"], "invalid_output");
    settingsObject(refiner, ["mode", "strength"], "invalid_refiner");
    settingsObject(upscale, ["target", "tileSize", "tileOverlap"], "invalid_upscale");
    const saved = { format: "png", quality: 95, pngCompression: 4, embedWorkflow: true, subfolder: "", ...output };
    saved.subfolder = outputSubfolder(saved.subfolder);
    if (!["png", "jpeg", "webp"].includes(saved.format)
        || !Number.isInteger(saved.quality) || saved.quality < 1 || saved.quality > 100
        || !Number.isInteger(saved.pngCompression) || saved.pngCompression < 0 || saved.pngCompression > 9
        || typeof saved.embedWorkflow !== "boolean") {
        throw failure("invalid_output", "Choose PNG, JPEG or WebP, quality from 1 to 100, PNG compression from 0 to 9 and whether to embed the workflow.");
    }
    const polish = { mode: "polish", strength: 0.55, ...refiner };
    if (polish.mode !== "polish" || typeof polish.strength !== "number" || !Number.isFinite(polish.strength)
        || polish.strength < 0 || polish.strength > 2) {
        throw failure("invalid_refiner", "Choose a Polish strength from 0 to 2. Other refinement modes can be configured in the native node.");
    }
    const enlarged = { target: "4k", ...upscale };
    if (!["2k", "4k"].includes(enlarged.target)) throw failure("invalid_upscale", "Choose a 2K or 4K longest edge.");
    if (enlarged.tileSize !== undefined && (!Number.isInteger(enlarged.tileSize) || enlarged.tileSize < 0
        || enlarged.tileSize > 4096 || enlarged.tileSize % 64 !== 0)) {
        throw failure("invalid_upscale", "Choose Auto (0) or a VAE tile size from 64 to 4096 in steps of 64.");
    }
    if (enlarged.tileOverlap !== undefined && (!Number.isInteger(enlarged.tileOverlap) || enlarged.tileOverlap < 0
        || enlarged.tileOverlap > 1024 || enlarged.tileOverlap % 8 !== 0
        || enlarged.tileSize > 0 && enlarged.tileOverlap >= enlarged.tileSize)) {
        throw failure("invalid_upscale", "Choose a VAE overlap from 0 to 1024 in steps of 8, smaller than the manual tile size.");
    }
    return { output: saved, refiner: polish, upscale: enlarged };
}

export function resolveUpscaleTarget(width, height, target) {
    const longEdge = target === "2k" ? 2048 : target === "4k" ? 4096 : 0;
    const currentEdge = Math.max(width, height);
    const scale = longEdge / currentEdge;
    if (!longEdge || !Number.isInteger(width) || !Number.isInteger(height) || Math.min(width, height) <= 0
        || !Number.isFinite(scale) || scale <= 1 || scale > 8) {
        throw failure("invalid_upscale", "Choose an output longest edge larger than the base image, with a scale no greater than 8x.");
    }
    // Matches Upscale Studio's scale plan. Output pixels retain the selected
    // aspect ratio; the generated image does not require a latent-size grid.
    return { width: Math.round(width * scale), height: Math.round(height * scale), longEdge, scale };
}

export function validateRecipeInputs({ modelName = "", clipName1 = "", clipName2 = "", vaeName = "", negativePrompt = "", generation = {}, loras = [], output, refiner, upscale } = {}) {
    const settings = validateWorkflowSettings({ output, refiner, upscale });
    if ([modelName, clipName1, clipName2, vaeName].some((name) => typeof name !== "string" || name.length > 1024 || name.includes("\0"))) {
        throw failure("invalid_model", "Choose model, text encoder and VAE filenames from the installed catalog.");
    }
    if (typeof negativePrompt !== "string" || negativePrompt.length > MAX_PROMPT_LENGTH) {
        throw failure("invalid_prompt", "The negative prompt must contain at most 262144 characters.");
    }
    if (!generation || typeof generation !== "object" || Array.isArray(generation)
        || Object.keys(generation).some((key) => !["seed", "steps", "cfg", "sampler", "scheduler"].includes(key))) {
        throw failure("invalid_generation", "Use seed, steps, CFG, sampler and scheduler controls.");
    }
    for (const [key, min, max, integer] of [["seed", 0, MAX_RECIPE_SEED, true], ["steps", 1, 1000, true], ["cfg", 0, 100, false]]) {
        const value = generation[key];
        if (Object.hasOwn(generation, key) && (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isSafeInteger(value)))) {
            throw failure("invalid_generation", `${key} must be ${integer ? "an integer" : "a number"} between ${min} and ${max}.`);
        }
    }
    for (const key of ["sampler", "scheduler"]) if (Object.hasOwn(generation, key)
        && (typeof generation[key] !== "string" || !generation[key] || generation[key].length > 100)) {
        throw failure("invalid_generation", `Choose a supported ${key}.`);
    }
    if (!Array.isArray(loras) || loras.length > 64) throw failure("invalid_loras", "Choose at most 64 LoRAs.");
    for (const row of loras) {
        if (!row || typeof row !== "object" || Array.isArray(row) || typeof row.name !== "string" || !row.name || row.name.length > 1024) {
            throw failure("invalid_loras", "Choose LoRA filenames from the installed catalog.");
        }
        for (const key of ["strengthModel", "strengthClip"]) {
            const value = row[key] === undefined ? 1 : row[key];
            if (typeof value !== "number" || !Number.isFinite(value) || value < -20 || value > 20) {
                throw failure("invalid_loras", "LoRA strengths must be between -20 and 20.");
            }
        }
    }
    return settings;
}

// Two or three installed files of this recipe with whole shares, the first being the recipe's own model. Each step mixes the next
// file into what is mixed so far, so its ratio is what the earlier ones keep: 5:3:2 is 5/8, then 8/10.
function blendSteps(recipe, blend, modelName) {
    if (blend === undefined) return [];
    const choices = recipe.modelSelection ? recipe.modelChoices : recipe.modelFields.modelName?.choices ?? [];
    if (!Array.isArray(blend) || blend.length < 2 || blend.length > 3 || blend[0]?.name !== modelName
        || blend.some((row) => !Number.isInteger(row?.share) || row.share < 0) || blend.reduce((sum, row) => sum + row.share, 0) <= 0) {
        throw failure("invalid_blend", "Mix two or three models of one family, starting with the chosen model, at whole shares.");
    }
    if (recipe.secondModel !== undefined) throw failure("invalid_blend", `${recipe.name} is made with two models of its own and cannot be mixed.`);
    if (blend.some((row) => !choices.includes(row.name))) throw failure("invalid_model", "A model of this mix is no longer installed for this recipe. Refresh the catalog.");
    let kept = blend[0].share;
    return blend.slice(1).flatMap(({ name, share }) => {
        if (!share) return [];
        const ratio = kept / (kept + share);
        kept += share;
        return [{ name, ratio }];
    });
}

// A picture can grow from the small one a person chose its ratio by: that one is drawn first, from the same seed, enlarged, and drawn
// over at a strength that keeps its composition and its feel.
const GROWN = 0.3, CELL_NODES = ["SamplerStudio#1", "VAEDecode#1", "ImageScale#1", "VAEEncode#1"];

function checkpointSettings(recipe, modelName, vaeName) {
    if (!recipe.modelChoices.includes(modelName)) throw failure("invalid_model", "Choose an installed checkpoint for this model family.");
    if (vaeName && !recipe.vaeChoices.includes(vaeName)) throw failure("invalid_model", "The selected VAE is no longer installed. Refresh the catalog.");
    return {
        preset_id: "manual", preset_name: recipe.name, source_kind: "checkpoint", checkpoint_name: modelName,
        diffusion_name: "", secondary_diffusion_name: "", clip_mode: "embedded", clip_name1: "", clip_name2: "",
        vae_mode: vaeName ? "external" : "embedded", vae_name: vaeName, weight_dtype: "default",
        clip_type: "stable_diffusion", clip_device: "default", context_channel: "main", custom_channel: "", shift: 0,
    };
}

function validateDimension(value, name) {
    if (!Number.isInteger(value) || value < DIMENSIONS.min || value > DIMENSIONS.max
        || value % DIMENSIONS.step !== 0) {
        throw failure("invalid_dimensions", `${name} must be a multiple of 64 between 512 and 2048.`);
    }
}

function writeValues(node, values) {
    for (const [name, value] of Object.entries(values)) {
        const widget = node.widgets?.find((candidate) => candidate.name === name);
        if (!widget) throw failure("incompatible_node", `${node.type} is missing its ${name} control. Update the AWIW nodes and reload the canvas.`);
        const choices = widget.awiwChoices ?? widget.options?.values;
        // (preset_id only remembers where the files came from: any name may stand there.)
        if (value !== "" && name !== "preset_id" && Array.isArray(choices) && choices.length
            && !choices.some((choice) => (typeof choice === "object" ? choice?.value : choice) === value)) {
            throw failure("incompatible_node", `${node.type} does not support the required ${name} value. Refresh the model catalog or update ComfyUI and reload the canvas.`);
        }
        // Detached nodes have no execution state to synchronize. Calling preset
        // callbacks here could fetch a mutable library and override this recipe.
        widget.value = value;
    }
}

export function recipeNodeGeometry(node) {
    let bounds;
    try { bounds = node.getBounding?.(); } catch { /* Detached nodes can lack a canvas. */ }
    const validBounds = bounds?.length >= 4 && [...bounds].slice(0, 4).every(Number.isFinite)
        && bounds[2] > 0 && bounds[3] > 0;
    let width = validBounds ? bounds[2] : (Number(node.size?.[0]) || 300);
    let height = validBounds ? bounds[3] : (Number(node.size?.[1]) || 200) + 30;
    // Nodes 2.0 can display a taller flex panel than its LiteGraph size reports.
    // offset dimensions are graph-space CSS pixels, unaffected by canvas zoom.
    for (const widget of node.widgets ?? []) {
        const element = widget.element?.closest?.("[data-node-id]");
        if (!element?.isConnected || String(element.dataset?.nodeId) !== String(node.id)) continue;
        width = Math.max(width, Number(element.offsetWidth) || 0);
        height = Math.max(height, Number(element.offsetHeight) || 0);
        break;
    }
    return {
        leftOffset: validBounds ? bounds[0] - node.pos[0] : 0,
        topOffset: validBounds ? bounds[1] - node.pos[1] : -30,
        width, height,
    };
}

const GAP = 56;

export function arrangeRecipeNodes(nodes, { resize = false } = {}) {
    // The Vue panels are measured only after the graph is attached. This same
    // layout is run again with live bounds once those panels have mounted.
    const byType = new Map(nodes.map((node) => [node.comfyClass ?? node.type, node]));
    const latent = byType.get(`${PREFIX}EmptyLatentStudio`);
    const dimension = (name) => Number(latent?.widgets?.find((widget) => widget.name === name)?.value);
    const imageWidth = dimension("manual_width");
    const imageHeight = dimension("manual_height");
    const aspect = imageWidth > 0 && imageHeight > 0 ? imageHeight / imageWidth : 1;
    // Room for the pictures is kept before the first run: Sampler shows its preview below its rows, Image Preview grows with the shape.
    // Only the first placement runs this code, so a run never moves a person's nodes.
    // A node that draws itself is as high as its rows. The heights stand for them where nothing is drawn, so they are never above them.
    const columns = [
        [["ModelStudio", 300, 200], ["EmptyLatentStudio", 300, 140], ["SeedMemory", 300, 110], ["MultilineText", 440, 320]],
        [["LoRAStudio", 340, 100], ["PromptEncoder", 400, 300]],
        [["SamplerStudio", 300, 250]],
        [["VAEDecodeStudio", 260, 76]],
        [["ImagePreview", 400, 110 + 380 * aspect]],
    ];
    const processing = [["ImageRefiner", 500, 600], ["UpscaleStudio", 300, 230]].filter(([name]) => byType.has(`${PREFIX}${name}`));
    const archive = ["GenerationArchive", 320, 210];
    if (processing.length) {
        for (const row of processing) columns.push([row]);
        columns.push([archive]);
    } else columns.at(-1).push(archive);
    let x = 80;
    for (const column of columns) {
        let y = 80;
        let width = 0;
        for (const [name, wantedWidth, wantedHeight] of column) {
            const node = byType.get(nodeTypeFor(name));
            if (!node) continue;
            if (resize) {
                const size = [
                    Math.max(wantedWidth, Number(node.size?.[0]) || 0),
                    Math.max(wantedHeight, Number(node.size?.[1]) || 0),
                ];
                if (typeof node.setSize === "function") node.setSize(size);
                else node.size = size;
            }
            const { leftOffset, topOffset, width: outerWidth, height: outerHeight } = recipeNodeGeometry(node);
            node.pos = [x - leftOffset, y - topOffset];
            width = Math.max(width, outerWidth);
            y += outerHeight + GAP;
        }
        x += width + GAP;
    }
}

export function buildRecipe({ recipeId, snapshot, createNode, width, height, prompt = "", useMultilineText = false, useRefiner = false, useUpscale = false,
    modelName = "", clipName1 = "", clipName2 = "", vaeName = "", negativePrompt = "", generation = {}, loras = [], output, refiner, upscale, blend, cell } = {}) {
    const recipe = listRecipes(snapshot).find((entry) => entry.id === recipeId);
    if (!recipe) throw failure("unknown_recipe", "This workflow template is not supported.");
    width ??= recipe.defaults.width;
    height ??= recipe.defaults.height;
    validateDimension(width, "Width");
    validateDimension(height, "Height");
    if (typeof prompt !== "string" || prompt.length > MAX_PROMPT_LENGTH) {
        throw failure("invalid_prompt", "The prompt must be text containing at most 262144 characters.");
    }
    if (typeof useMultilineText !== "boolean") throw failure("invalid_option", "Choose whether to include a Multiline Text node.");
    if (typeof useRefiner !== "boolean" || typeof useUpscale !== "boolean") throw failure("invalid_option", "Choose which processing nodes to include.");
    if (typeof createNode !== "function") throw failure("node_factory_unavailable", "ComfyUI has not finished loading its nodes.");
    const workflowSettings = validateRecipeInputs({ modelName, clipName1, clipName2, vaeName, negativePrompt, generation, loras, output, refiner, upscale });
    const upscaleSize = useUpscale ? resolveUpscaleTarget(width, height, workflowSettings.upscale.target) : null;
    const selections = { modelName, clipName1, clipName2, vaeName };
    const completeManual = recipe.manualReady && !recipe.modelSelection && Object.entries(recipe.modelFields)
        .every(([key, field]) => selections[key] && field.choices.includes(selections[key]));
    if ((!recipe.available || recipe.setupRequired) && !completeManual) throw failure("recipe_unavailable", recipe.reason || recipe.setupReason);
    if (!recipe.supportsNegativePrompt && negativePrompt) throw failure("unsupported_negative", recipeId === "flux3-image-klein"
        ? "FLUX.3 Image Klein's distilled baseline does not use a negative prompt at CFG 1."
        : `${recipe.name} uses zeroed negative conditioning. Choose a recipe supporting negative prompts.`);
    const model = bundleSettings(recipe, snapshot, selections);
    const checkpoint = model.source_kind === "checkpoint";
    const mixes = blendSteps(recipe, blend, checkpoint ? model.checkpoint_name : model.diffusion_name);
    const options = workflowOptions(snapshot);
    const settings = { ...recipe.defaults, ...generation };
    const definition = DIFFUSION_RECIPES.find((entry) => entry.id === recipeId);
    const requiredLora = recipe.requiredLoras?.[0];
    let resolvedLoras = loras.map((row) => ({ ...row }));
    if (definition?.clipType === "moss_image") {
        const suppliedAccelerators = resolvedLoras.filter((row) => MOSS_ACCELERATORS.includes(basename(row.name)));
        if (requiredLora) {
            if (Object.entries(recipe.defaults).some(([key, value]) => key !== "seed" && Object.hasOwn(generation, key) && generation[key] !== value)) {
                throw failure("invalid_generation", "The accelerator recipe requires its recorded 8-step, CFG 1, Euler/simple sampling contract. Choose ordinary Kromoss for custom sampling.");
            }
            if (suppliedAccelerators.length > 1 || suppliedAccelerators.some((row) => row.name !== requiredLora.name
                || (row.strengthModel ?? 1) !== 1 || (row.strengthClip ?? 1) !== 0)) {
                throw failure("invalid_loras", "Use only this recipe's exact accelerator at model strength 1 and text strength 0; do not stack DMD and DMD2.");
            }
            if (!suppliedAccelerators.length) resolvedLoras.unshift({ ...requiredLora });
        }
    }
    if (resolvedLoras.length > 64) throw failure("invalid_loras", "Choose at most 64 LoRAs including the recipe's accelerator.");
    for (const [key, choices] of [["sampler", options.samplers], ["scheduler", options.schedulers]]) {
        // Older direct callers lack a schema snapshot; only the known recipe
        // defaults remain allowed, with native widgets checked below.
        if (!(choices.length ? choices.includes(settings[key]) : settings[key] === recipe.defaults[key])) {
            throw failure("invalid_generation", `The selected ${key} is unavailable in this ComfyUI runtime.`);
        }
    }
    const rows = resolvedLoras.map((row, index) => {
        if (!options.loras.includes(row.name)) throw failure("invalid_loras", `The LoRA ${row.name} is no longer installed. Refresh the catalog.`);
        return { id: `recipe-lora-${index + 1}`, name: row.name, enabled: true,
            strength_model: row.strengthModel ?? 1, strength_clip: row.strengthClip ?? 1,
            trigger_text: "", selected_triggers: [] };
    });
    const customSampling = Object.keys(generation).some((key) => key !== "seed" && generation[key] !== recipe.defaults[key]);
    const krea = recipeId === RECIPE_ID;
    const qwen21 = recipeId === QWEN21_ID;
    const outputFolder = workflowSettings.output.subfolder === "." ? ""
        : `${workflowSettings.output.subfolder || recipe.defaultOutputSubfolder}/`;
    const names = [...NODE_NAMES];
    if (useMultilineText) names.splice(2, 0, "MultilineText");
    // Append optional processors so existing node IDs remain stable.
    if (useRefiner) names.push("ImageRefiner");
    if (useUpscale) names.push("UpscaleStudio");
    const blendLoader = (index) => `${checkpoint ? "CheckpointLoaderSimple" : "UNETLoader"}#${index + 1}`;
    names.push(...mixes.flatMap((_, index) => [blendLoader(index), `ModelMergeSimple#${index + 1}`]));
    if (cell) names.push(...CELL_NODES);
    const samplerValues = {
        seed_value: settings.seed, mode: "custom", preset: "builtin:comfy-default",
        steps: settings.steps, cfg: settings.cfg, sampler_name: settings.sampler, scheduler: settings.scheduler, denoise: cell ? GROWN : 1,
        preview_enabled: true, preset_name: customSampling ? "AWIW - Custom settings" : `AWIW - ${recipe.name}`,
    };
    const values = {
        ...Object.fromEntries(mixes.flatMap(({ name, ratio }, index) => [
            [blendLoader(index), checkpoint ? { ckpt_name: name } : { unet_name: name, weight_dtype: model.weight_dtype }],
            [`ModelMergeSimple#${index + 1}`, { ratio }],
        ])),
        ...(cell ? {
            "SamplerStudio#1": { ...samplerValues, steps: cell.steps, denoise: 1 },
            "VAEDecode#1": {}, "VAEEncode#1": {},
            "ImageScale#1": { upscale_method: "lanczos", width, height, crop: "center" },
        } : {}),
        ModelStudio: model,
        LoRAStudio: {
            lora_name: rows[0]?.name ?? "__awiw_no_lora_selected__", strength_model: rows[0]?.strength_model ?? 0, strength_clip: rows[0]?.strength_clip ?? 0,
            lora_stack_json: JSON.stringify({ version: 1, rows }), trigger_mode: "all",
        },
        MultilineText: { text: prompt },
        PromptEncoder: { positive_prompt: useMultilineText ? "" : prompt, negative_prompt: negativePrompt, negative_mode: definition?.negativeMode ?? (krea ? "zero_out" : "normal"), generator_enabled: useMultilineText,
            // Restored LoRAs change weights; their tags/triggers must not alter
            // the recorded prompt. This remains an explicit editable control.
            lora_prompt_enabled: rows.length === 0 },
        EmptyLatentStudio: { mode: definition?.latentMode ?? "sampler_auto", family: definition?.latentFamily ?? (qwen21 ? "qwen_image_21" : "standard_sd"), manual_width: cell?.width ?? width, manual_height: cell?.height ?? height, batch_size: 1 },
        SeedMemory: { mode: "FIXED", seed: settings.seed },
        SamplerStudio: samplerValues,
        VAEDecodeStudio: { decode_mode: "auto", tile_size: 512, overlap: 64, temporal_size: 64, temporal_overlap: 8 },
        ImagePreview: {},
        // Keep installed native model/device defaults. Polish does not redraw
        // or need an extra model; its strength is distinct from denoise.
        ImageRefiner: { detail_mode: workflowSettings.refiner.mode, refine_model_source: "source", polish_strength: workflowSettings.refiner.strength },
        UpscaleStudio: { ...(upscaleSize ? {
            scale_mode: "custom", custom_scale: upscaleSize.scale, max_edge: upscaleSize.longEdge,
            ...(workflowSettings.upscale.tileSize === undefined ? {} : { tile_size: workflowSettings.upscale.tileSize }),
            ...(workflowSettings.upscale.tileOverlap === undefined ? {} : { tile_overlap: workflowSettings.upscale.tileOverlap }),
        } : {}) },
        GenerationArchive: {
            filename_prefix: `${outputFolder}%time:HHmmss%_Generation`,
            primary_sampler_id: cell ? String(names.indexOf("SamplerStudio") + 1) : "auto", png_compress_level: workflowSettings.output.pngCompression, save_workflow: workflowSettings.output.embedWorkflow,
            save_parameters: true, image_format: workflowSettings.output.format, jpeg_quality: workflowSettings.output.quality,
            webp_quality: workflowSettings.output.quality, webp_lossless: false, keep_lora_tags: false,
            show_lora_strengths: false,
        },
    };
    const nodes = [];
    let disposed = false;
    const dispose = () => {
        if (disposed) return;
        disposed = true;
        for (const node of nodes) {
            try { node.onRemoved?.(); } catch { /* Detached panel cleanup is best effort. */ }
        }
    };
    try {
        for (const [index, name] of names.entries()) {
            const type = nodeTypeFor(name);
            const node = createNode(type);
            if (!node || typeof node.serialize !== "function") {
                throw failure("missing_node", `${name} is unavailable. Update the AWIW nodes and reload the canvas.`);
            }
            if (node.graph) throw failure("attached_node", "A template must be built separately from the current workflow.");
            nodes.push(node);
            if (String(node.comfyClass ?? node.type) !== type) {
                throw failure("incompatible_node", `ComfyUI returned a different node for ${name}. Reload the canvas and try again.`);
            }
            node.id = index + 1;
            node.mode = 0;
            node.order = index;
            writeValues(node, values[name]);
            // Seed is controlled by the user after opening, not by a previously
            // selected global seed mode during detached node creation.
            const seedControl = name.startsWith("SamplerStudio")
                ? node.widgets?.find((widget) => widget.name === "control_after_generate") : null;
            if (seedControl) seedControl.value = "fixed";
        }
        if (useRefiner || useUpscale) {
            const byName = (name) => nodes.find((node) => node.type === `${PREFIX}${name}`);
            const chooseImage = (target, source, inputName) => {
                const outputIndex = source.outputs?.findIndex((output) => output.type === "IMAGE");
                if (!(outputIndex >= 0)) throw failure("incompatible_node", `${source.type} is missing its image output. Update the AWIW nodes and reload the canvas.`);
                setImageSelection(target, { node: source, outputIndex, outputName: source.outputs[outputIndex].name }, undefined, inputName);
            };
            const preview = byName("ImagePreview");
            chooseImage(preview, byName("VAEDecodeStudio"), "images");
            let source = preview;
            for (const name of ["ImageRefiner", "UpscaleStudio"]) {
                const processor = byName(name);
                if (!processor) continue;
                chooseImage(processor, source, "image");
                source = processor;
            }
            chooseImage(byName("GenerationArchive"), source, "images");
        }
        const links = [];
        if (mixes.length || cell) {
            const byName = (name) => nodes[names.indexOf(name)];
            const connect = (source, target, name, type = "MODEL", output = undefined) => {
                const outputIndex = source.outputs?.findIndex((slot) => slot.type === type && (!output || slot.name === output));
                const inputIndex = target.inputs?.findIndex((input) => input.name === name);
                if (!(outputIndex >= 0) || !(inputIndex >= 0)) throw failure("incompatible_node", `The recipe has incompatible ${type} sockets.`);
                const id = links.length + 1;
                target.inputs[inputIndex].link = id;
                source.outputs[outputIndex].links ??= [];
                source.outputs[outputIndex].links.push(id);
                links.push([id, source.id, outputIndex, target.id, inputIndex, type]);
            };
            // LoRAs are added to the mix, never mixed in: each keeps its own strength at every ratio.
            let mixed = byName("ModelStudio");
            for (const index of mixes.keys()) {
                const merge = byName(`ModelMergeSimple#${index + 1}`);
                connect(mixed, merge, "model1");
                connect(byName(blendLoader(index)), merge, "model2");
                mixed = merge;
            }
            if (mixes.length) connect(mixed, byName("LoRAStudio"), "model");
            if (cell) {
                const [sampler, decoder, scaler, encoder] = CELL_NODES.map(byName);
                connect(byName("LoRAStudio"), sampler, "model");
                for (const side of ["positive", "negative"]) connect(byName("PromptEncoder"), sampler, side, "CONDITIONING", side);
                connect(byName("EmptyLatentStudio"), sampler, "latent_image", "LATENT");
                connect(sampler, decoder, "samples", "LATENT");
                connect(decoder, scaler, "image", "IMAGE");
                connect(scaler, encoder, "pixels", "IMAGE");
                for (const node of [decoder, encoder]) connect(byName("ModelStudio"), node, "vae", "VAE");
                connect(encoder, byName("SamplerStudio"), "latent_image", "LATENT");
                connect(byName("SamplerStudio"), byName("VAEDecodeStudio"), "samples", "LATENT");
            }
        }
        arrangeRecipeNodes(cell ? nodes.filter((_, index) => !CELL_NODES.includes(names[index])) : nodes, { resize: true });
        // The other models of a blend stand to the left, each beside the node that mixes it in.
        for (const index of mixes.keys()) for (const [step, name] of [blendLoader(index), `ModelMergeSimple#${index + 1}`].entries()) {
            nodes[names.indexOf(name)].pos = [80 - 420 * (2 - step), 80 + index * 260];
        }
        // The small picture is made below the picture itself, from left to right.
        if (cell) for (const [step, name] of CELL_NODES.entries()) nodes[names.indexOf(name)].pos = [680 + step * 420, 1500];
        const id = globalThis.crypto.randomUUID();
        const committedSettings = {
            settingsVersion: 1, output: { ...workflowSettings.output },
            loras: resolvedLoras.map((row) => ({ ...row })),
            modelName: checkpoint ? model.checkpoint_name : model.diffusion_name,
            ...(blend ? { blend: blend.map(({ name, share }) => ({ name, share })) } : {}),
            clipName1: model.clip_name1, clipName2: model.clip_name2, vaeName: model.vae_name,
            refiner: useRefiner ? { ...workflowSettings.refiner } : null,
            upscale: useUpscale ? { ...workflowSettings.upscale, width: upscaleSize.width, height: upscaleSize.height } : null,
        };
        const workflow = {
            id, revision: 0, last_node_id: nodes.length, last_link_id: links.length,
            nodes: nodes.map((node) => node.serialize()), links, groups: [], config: {},
            extra: { awiw_template: { id: recipeId, version: 7, use_multiline_text: useMultilineText, use_refiner: useRefiner, use_upscale: useUpscale, ...committedSettings,
                model_bundle: { source_kind: model.source_kind, model_name: committedSettings.modelName,
                    clip_mode: model.clip_mode, clip_type: model.clip_type,
                    encoder_names: [model.clip_name1, model.clip_name2].filter(Boolean),
                    vae_mode: model.vae_mode, vae_name: model.vae_name },
                components: [
                    { kind: checkpoint ? "checkpoint" : "diffusion_model", name: committedSettings.modelName },
                    ...(model.secondary_diffusion_name ? [{ kind: "diffusion_model", name: model.secondary_diffusion_name }] : []),
                    ...mixes.map(({ name }) => ({ kind: checkpoint ? "checkpoint" : "diffusion_model", name })),
                    ...[model.clip_name1, model.clip_name2].filter(Boolean).map((name, index) => ({ kind: "text_encoder", slot: index + 1, name })),
                    { kind: "vae", name: model.vae_name || "embedded" },
                ],
            } }, version: 0.4,
        };
        // The empty LoRA stack passes through Model Studio's model and CLIP.
        // Selecting LoRAs uses the same wireless path without changing any pins.
        return { id, name: `AWIW · ${recipe.name}`, recipeId, nodes, workflow, output: "saved", settings: committedSettings, dispose };
    } catch (error) {
        dispose();
        throw error;
    }
}

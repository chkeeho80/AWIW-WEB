import { setImageSelection } from "../_awiw_core/image_source_picker.js";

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
const CHECKPOINT_RECIPES = Object.freeze([
    { id: "sd15-checkpoint", name: "SD 1.5", folder: "SD15", width: 512, height: 512, steps: 20, cfg: 8 },
    // AWIW single-pass baseline. The bundled ComfyUI SDXL inference fixture
    // uses 1024/20/7.5/Euler/normal; this recipe does not add its refiner pass.
    { id: "sdxl-checkpoint", name: "SDXL / Pony / Illustrious", folder: "SDXL", width: 1024, height: 1024, steps: 20, cfg: 7.5 },
]);
// Text-to-image baselines audited against the official ComfyUI blueprints at
// 73c9bad4d21e7addbe1d13bc92eee0f1431b017d. Only existing Model Studio bundles
// are admitted here. Qwen's non-Lightning branch is used; no LoRA is implied.
const BLUEPRINT_ROOT = "https://github.com/comfyanonymous/ComfyUI/blob/73c9bad4d21e7addbe1d13bc92eee0f1431b017d/blueprints/";
const MOSS_WORKFLOW = "https://github.com/Comfy-Org/workflow_templates/blob/67984637eefcd4825dcf5c134e39034785be1682/templates/image_moss_image_t2i.json";
const MOSS_ENCODERS = Object.freeze(["qwen3.5_9b_bf16.safetensors"]);
const MOSS_VAES = Object.freeze(["flux2-vae_small.safetensors"]);
const MOSS_ACCELERATORS = Object.freeze(["8-steps-dmd-lora.safetensors", "8-steps-dmd2-lora.safetensors"]);
const basename = (name) => String(name ?? "").replace(/\\/g, "/").split("/").at(-1);
const DIFFUSION_RECIPES = Object.freeze([
    { id: "moss-image-sft", name: "MOSS-Image SFT", profileId: "builtin:moss-image-sft", folder: "MOSSImage",
        clipMode: "single", clipType: "moss_image", steps: 25, cfg: 2.5, sampler: "er_sde", scheduler: "simple",
        negativeMode: "normal", latentFamily: "flux2", latentMode: "manual", shift: 5,
        samplerPreset: "builtin:comfyui-native-moss-image-sft", sourceUrl: MOSS_WORKFLOW,
        modelFiles: ["moss_image_sft_bf16.safetensors", "moss_image_sft_int8_convrot.safetensors"],
        description: "Native ComfyUI MOSS-Image SFT baseline: 25 steps, CFG 2.5, ER-SDE/simple, shift 5, SLG off. A separate 9B encoder is required. Layout JSON is passed unchanged; Korean text quality is unverified." },
    { id: "flux1-dev", name: "FLUX.1 Dev", profileId: "builtin:flux1-dev", folder: "Flux1Dev",
        clipMode: "dual", clipType: "flux", steps: 20, cfg: 1, sampler: "euler", scheduler: "simple",
        negativeMode: "zero_out", latentFamily: "sd3_flux1", samplerPreset: "builtin:comfyui-official-flux1-dev",
        blueprint: "Text to Image (Flux.1 Dev).json" },
    { id: "flux3-image-klein", name: "FLUX.3 Image Klein", profileId: "builtin:flux3-image-klein", folder: "Flux3Klein",
        clipMode: "single", clipType: "flux3", steps: 16, cfg: 1, sampler: "euler", scheduler: "simple",
        // The official distilled template uses an empty encoded negative at
        // CFG 1 and a native 128-channel Flux2 latent. Keep that path explicit.
        negativeMode: "normal", supportsNegativePrompt: false, latentFamily: "flux2", latentMode: "manual",
        samplerPreset: "builtin:comfyui-official-flux3-image-klein",
        sourceUrl: "https://raw.githubusercontent.com/Comfy-Org/workflow_templates/main/templates/image_flux3_klein_distilled_t2i.json",
        description: "FLUX.3 Image Klein distilled generation. Supply a complete scene caption, including subjects, framing, background and lighting; use an LLM to expand short requests before generating." },
    { id: "qwen-image", name: "Qwen Image", profileId: "builtin:qwen-image", folder: "QwenImage",
        clipMode: "single", clipType: "qwen_image", steps: 20, cfg: 4, sampler: "euler", scheduler: "simple",
        negativeMode: "normal", latentFamily: "krea2_qwen_wan_image", shift: 3.1,
        blueprint: "Text to Image (Qwen-Image).json" },
    { id: "anima-base-v1", name: "Anima Base v1.0", profileId: "builtin:anima-base-v1", folder: "Anima",
        clipMode: "single", clipType: "stable_diffusion", steps: 30, cfg: 4, sampler: "er_sde", scheduler: "simple",
        negativeMode: "normal", latentFamily: "krea2_qwen_wan_image",
        blueprint: "Text to Image (Anima Base 1.0).json" },
    { id: "z-image-base", name: "Z-Image Base", profileId: "builtin:z-image-base", folder: "ZImageBase",
        clipMode: "single", clipType: "lumina2", steps: 25, cfg: 4, sampler: "res_multistep", scheduler: "simple",
        negativeMode: "normal", latentFamily: "sd3_flux1", shift: 3,
        blueprint: "Text to Image (Z-Image-Base).json" },
    { id: "z-image-turbo", name: "Z-Image Turbo", profileId: "builtin:z-image-turbo", folder: "ZImageTurbo",
        clipMode: "single", clipType: "lumina2", steps: 8, cfg: 1, sampler: "res_multistep", scheduler: "simple",
        negativeMode: "zero_out", latentFamily: "sd3_flux1", shift: 3,
        blueprint: "Text to Image (Z-Image-Turbo).json" },
]);
const nodeTypeFor = (name) => name === "ModelSamplingAuraFlow" ? name
    // The native nodes beside AWIW's own: those that mix a blend and those that draw its cell first; the number only tells them apart.
    : /^(?:UNETLoader|CheckpointLoaderSimple|ModelMergeSimple|KSampler|VAEDecode|ImageScale|VAEEncode)#\d$/.test(name) ? name.slice(0, -2) : `${PREFIX}${name}`;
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

function modelSettings(profile) {
    const qwen21 = profile?.id === QWEN21_PROFILE;
    const definition = DIFFUSION_RECIPES.find((entry) => entry.profileId === profile?.id);
    const clipType = definition?.clipType ?? (qwen21 ? "qwen_image" : "krea2");
    const clipMode = definition?.clipMode ?? "single";
    const encoderCount = clipMode === "dual" ? 2 : 1;
    const settings = profile?.suggested_settings;
    const components = profileComponents(profile);
    // The catalog is the native Comfy folder inventory. Never infer a filename
    // from a display label, take the first ambiguous candidate, or use a path
    // cached by the parent AWIW application.
    if (profile?.status !== "ready" || profile?.runtime_supported === false || !settings
        || components.some((component) => component.status !== "ready" || !component.name)) {
        return null;
    }
    if (settings.source_kind !== "diffusion" || settings.clip_mode !== clipMode
        || settings.clip_type !== clipType || settings.vae_mode !== "external"
        || settings.secondary_diffusion_name
        || settings.diffusion_name !== components[0].name
        || settings.encoder_names?.length !== encoderCount || components.length !== encoderCount + 2
        || settings.encoder_names.some((name, index) => name !== components[index + 1].name)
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
        secondary_diffusion_name: "",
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
    const components = profileComponents(profile);
    const field = (kind, label, type, asset, slot, component, selected) => ({
        kind, label, type, selected: selected ?? "",
        choices: slotChoices(snapshot, asset, slot, [...(component?.candidates ?? []), component?.name]),
        recommended: realChoices(component?.candidates),
    });
    const fields = {
        modelName: field("diffusion_model", "Diffusion model", "diffusion", "diffusion_models", "diffusion", components[0], model?.diffusion_name),
        clipName1: field("text_encoder", "Text encoder", loader.clipType, "text_encoders", "clip1", components[1], model?.clip_name1),
    };
    if (loader.clipMode === "dual") {
        fields.clipName2 = field("text_encoder", "Text encoder 2", loader.clipType,
            "text_encoders", "clip2", components[2], model?.clip_name2);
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
        clip_device: "default", context_channel: "main", custom_channel: "",
    };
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
        defaults: { width: 1024, height: 1024, steps: 8, cfg: 1, seed: 0, sampler: "euler", scheduler: "simple" },
        supportsNegativePrompt: false, modelSelection: false, modelChoices: [], vaeChoices: [],
        modelFields: bundleFields(snapshot, profile, { clipMode: "single", clipType: "krea2" }),
    }, {
        ...shared, id: QWEN21_ID, name: "Qwen Image 2.1", profileId: QWEN21_PROFILE,
        defaultOutputSubfolder: defaultOutputSubfolder("QwenImage21"),
        description: "Native Qwen Image 2.1 text-to-image baseline using its own encoder and VAE. Image editing inputs are not part of this template.",
        available: qwenAvailable, reasonCode: qwenAvailable ? "" : qwenProfile?.runtime_supported === false ? "unsupported_runtime" : "missing_files",
        reason: qwenAvailable ? "" : qwenReason, components: qwenComponents,
        defaults: { width: 1024, height: 1024, steps: 25, cfg: 1, seed: 0, sampler: "euler", scheduler: "simple" },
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
        defaults: { width: definition.width, height: definition.height, steps: definition.steps,
            cfg: definition.cfg, seed: 0, sampler: "euler", scheduler: "normal" },
    })), ...DIFFUSION_RECIPES.map((definition) => {
        const profile = profileFor(snapshot, definition.profileId), components = profileComponents(profile);
        const compatible = Boolean(modelSettings(profile));
        const samplingAvailable = (!options.samplers.length || options.samplers.includes(definition.sampler))
            && (!options.schedulers.length || options.schedulers.includes(definition.scheduler))
            && (definition.clipType !== "moss_image" || !definition.samplerPreset || !snapshot?.workflowOptions?.samplerPresets
                || snapshot.workflowOptions.samplerPresets.includes(definition.samplerPreset));
        const available = compatible && samplingAvailable;
        const reasonCode = available ? "" : !profile ? "catalog_unavailable"
            : profile.runtime_supported === false ? "unsupported_runtime"
                : components.some((item) => item.status === "ambiguous") ? "ambiguous_files"
                    : components.some((item) => item.status === "missing") ? "missing_files"
                        : !samplingAvailable ? "unsupported_runtime" : "incompatible_profile";
        return { ...shared, id: definition.id, name: definition.name, profileId: definition.profileId,
            defaultOutputSubfolder: defaultOutputSubfolder(definition.folder),
            description: definition.description ?? `${definition.name} text-to-image baseline using its installed diffusion model, encoder${definition.clipMode === "dual" ? "s" : ""} and VAE.`,
            sourceUrl: definition.sourceUrl ?? BLUEPRINT_ROOT + encodeURIComponent(definition.blueprint),
            available, reasonCode, reason: available ? "" : reasonCode === "unsupported_runtime"
                ? `Update ComfyUI to a version supporting the ${definition.name} model and sampler.`
                : `Install the complete ${definition.name} bundle and resolve any duplicate matches in Model Studio, then refresh.`,
            components, modelSelection: false, modelChoices: [], vaeChoices: [],
            modelFields: bundleFields(snapshot, profile, definition),
            supportsNegativePrompt: definition.supportsNegativePrompt ?? definition.negativeMode !== "zero_out",
            defaults: { width: 1024, height: 1024, steps: definition.steps, cfg: definition.cfg, seed: 0,
                sampler: definition.sampler, scheduler: definition.scheduler },
            ...(definition.shift != null ? { nodeCount: shared.nodeCount + 1, nodeTypes: [...shared.nodeTypes, "ModelSamplingAuraFlow"] } : {}),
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
        const presetReady = definition?.clipType !== "moss_image" || !definition.samplerPreset || !snapshot?.workflowOptions?.samplerPresets
            || snapshot.workflowOptions.samplerPresets.includes(definition.samplerPreset);
        const acceleratorNames = definition?.accelerator ? options.loras.filter((name) => basename(name) === definition.accelerator) : [];
        const accelerationReady = !definition?.accelerator || acceleratorNames.length === 1;
        const manualReady = loaderReady && samplingReady && presetReady && accelerationReady && profile?.runtime_supported !== false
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
const GROWN = 0.3, CELL_NODES = ["KSampler#1", "VAEDecode#1", "ImageScale#1", "VAEEncode#1"];

function checkpointSettings(recipe, modelName, vaeName) {
    if (!recipe.modelChoices.includes(modelName)) throw failure("invalid_model", "Choose an installed checkpoint for this model family.");
    if (vaeName && !recipe.vaeChoices.includes(vaeName)) throw failure("invalid_model", "The selected VAE is no longer installed. Refresh the catalog.");
    return {
        preset_id: "manual", preset_name: recipe.name, source_kind: "checkpoint", checkpoint_name: modelName,
        diffusion_name: "", secondary_diffusion_name: "", clip_mode: "embedded", clip_name1: "", clip_name2: "",
        vae_mode: vaeName ? "external" : "embedded", vae_name: vaeName, weight_dtype: "default",
        clip_type: "stable_diffusion", clip_device: "default", context_channel: "main", custom_channel: "",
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
        const choices = widget.options?.values;
        if (value !== "" && Array.isArray(choices) && choices.length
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

export function arrangeRecipeNodes(nodes, { resize = false } = {}) {
    // The Vue panels are measured only after the graph is attached. This same
    // layout is run again with live bounds once those panels have mounted.
    const byType = new Map(nodes.map((node) => [node.comfyClass ?? node.type, node]));
    const latent = byType.get(`${PREFIX}EmptyLatentStudio`);
    const dimension = (name) => Number(latent?.widgets?.find((widget) => widget.name === name)?.value);
    const imageWidth = dimension("manual_width");
    const imageHeight = dimension("manual_height");
    const aspect = imageWidth > 0 && imageHeight > 0 ? imageHeight / imageWidth : 1;
    // Reserve the generated-image area BEFORE the first run. Sampler's native
    // preview is added below its controls; Image Preview has its own flex viewer.
    // Only initial placement runs this code, so execution never moves user nodes.
    const previewHeight = Math.max(520, 300 + 500 * aspect);
    const columns = [
        [["ModelStudio", 420, 370], ["EmptyLatentStudio", 420, 260], ["MultilineText", 440, 320]],
        [["LoRAStudio", 440, 360], ["PromptEncoder", 440, 410]],
        [["ModelSamplingAuraFlow", 430, 120], ["SamplerStudio", 430, 440], ["SeedMemory", 430, 300]],
        [["VAEDecodeStudio", 430, 250]],
        [["ImagePreview", 500, previewHeight]],
    ];
    const processing = ["ImageRefiner", "UpscaleStudio"].filter((name) => byType.has(`${PREFIX}${name}`));
    if (processing.length) {
        for (const name of processing) columns.push([[name, 500, 600]]);
        columns.push([["GenerationArchive", 500, 350]]);
    } else columns.at(-1).push(["GenerationArchive", 500, 350]);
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
                if (name === "ImagePreview") {
                    // Use the panel's saved-size contract, otherwise content-fit
                    // shrinks an empty viewer again when its Vue panel mounts.
                    node.properties ??= {};
                    node.properties.awiw_content_fit_layout = {
                        version: 1, manualWidth: size[0],
                        views: { compact: { manualNodeHeight: size[1] } },
                    };
                }
            }
            const { leftOffset, topOffset, width: outerWidth, height: outerHeight } = recipeNodeGeometry(node);
            node.pos = [x - leftOffset, y - topOffset];
            width = Math.max(width, outerWidth);
            const reservedHeight = name === "SamplerStudio"
                ? Math.max(outerHeight, 560) + outerWidth * aspect
                : name === "ImagePreview"
                    ? Math.max(outerHeight, 300 + outerWidth * aspect) : outerHeight;
            y += reservedHeight + 180;
        }
        x += width + 180;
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
    const samplerPreset = definition?.samplerPreset ?? (krea ? "builtin:comfyui-official-krea2-turbo"
        : qwen21 ? "builtin:comfyui-official-qwen-image-2.1"
        : recipeId === "sd15-checkpoint" ? "builtin:comfyui-official-sd15" : "builtin:comfy-default");
    const samplerName = definition ? `AWIW - ${definition.name} blueprint baseline` : krea ? "ComfyUI Official - Krea-2 Turbo"
        : qwen21 ? "ComfyUI Official - Qwen Image 2.1"
        : recipeId === "sd15-checkpoint" ? "ComfyUI Official - SD 1.5" : "AWIW - SDXL baseline";
    const outputFolder = workflowSettings.output.subfolder === "." ? ""
        : `${workflowSettings.output.subfolder || recipe.defaultOutputSubfolder}/`;
    const names = [...NODE_NAMES];
    if (useMultilineText) names.splice(2, 0, "MultilineText");
    // Append optional processors so existing node IDs remain stable.
    if (useRefiner) names.push("ImageRefiner");
    if (useUpscale) names.push("UpscaleStudio");
    if (definition?.shift != null) names.push("ModelSamplingAuraFlow");
    const blendLoader = (index) => `${checkpoint ? "CheckpointLoaderSimple" : "UNETLoader"}#${index + 1}`;
    names.push(...mixes.flatMap((_, index) => [blendLoader(index), `ModelMergeSimple#${index + 1}`]));
    if (cell) names.push(...CELL_NODES);
    const values = {
        ...Object.fromEntries(mixes.flatMap(({ name, ratio }, index) => [
            [blendLoader(index), checkpoint ? { ckpt_name: name } : { unet_name: name, weight_dtype: model.weight_dtype }],
            [`ModelMergeSimple#${index + 1}`, { ratio }],
        ])),
        ...(cell ? {
            "KSampler#1": { seed: settings.seed, steps: cell.steps, cfg: settings.cfg, sampler_name: settings.sampler, scheduler: settings.scheduler, denoise: 1 },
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
        SamplerStudio: {
            seed_value: settings.seed, mode: customSampling || cell || recipeId === "sdxl-checkpoint" || (definition && !definition.samplerPreset) ? "custom" : "preset", preset: samplerPreset,
            steps: settings.steps, cfg: settings.cfg, sampler_name: settings.sampler, scheduler: settings.scheduler, denoise: cell ? GROWN : 1,
            preview_enabled: true, preset_name: customSampling ? "AWIW - Custom settings" : samplerName,
        },
        VAEDecodeStudio: { decode_mode: "auto", tile_size: 512, overlap: 64, temporal_size: 64, temporal_overlap: 8 },
        ImagePreview: {},
        ModelSamplingAuraFlow: { shift: definition?.shift },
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
            const seedControl = name === "SamplerStudio"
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
        if (definition?.shift != null || mixes.length || cell) {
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
            const modifier = byName("ModelSamplingAuraFlow");
            if (modifier) {
                connect(byName("LoRAStudio"), modifier, "model");
                connect(modifier, byName("SamplerStudio"), "model");
                if (useRefiner) connect(modifier, byName("ImageRefiner"), "model");
            }
            if (cell) {
                const [sampler, decoder, scaler, encoder] = CELL_NODES.map(byName);
                connect(modifier ?? byName("LoRAStudio"), sampler, "model");
                for (const side of ["positive", "negative"]) connect(byName("PromptEncoder"), sampler, side, "CONDITIONING", side);
                connect(byName("EmptyLatentStudio"), sampler, "latent_image", "LATENT");
                connect(sampler, decoder, "samples", "LATENT");
                connect(decoder, scaler, "image", "IMAGE");
                connect(scaler, encoder, "pixels", "IMAGE");
                for (const node of [decoder, encoder]) connect(byName("ModelStudio"), node, "vae", "VAE");
                connect(encoder, byName("SamplerStudio"), "latent_image", "LATENT");
            }
        }
        arrangeRecipeNodes(nodes, { resize: true });
        // The other models of a blend stand to the left, each beside the node that mixes it in.
        for (const index of mixes.keys()) for (const [step, name] of [blendLoader(index), `ModelMergeSimple#${index + 1}`].entries()) {
            nodes[names.indexOf(name)].pos = [80 - 420 * (2 - step), 80 + index * 260];
        }
        // The small picture is made below the picture itself, from left to right.
        if (cell) for (const [step, name] of CELL_NODES.entries()) nodes[names.indexOf(name)].pos = [680 + step * 420, 2000];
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

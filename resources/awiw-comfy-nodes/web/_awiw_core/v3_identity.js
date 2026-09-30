export const V3_PANEL_IDENTITIES = Object.freeze({
    generic: Object.freeze({
        key: "generic",
        iconKey: "generic",
        accentVariable: "--awiw-v3-identity-generic",
    }),
    model: Object.freeze({
        key: "model",
        iconKey: "model",
        accentVariable: "--awiw-v3-identity-model",
    }),
    sampler: Object.freeze({
        key: "sampler",
        iconKey: "sampler",
        accentVariable: "--awiw-v3-identity-sampler",
    }),
    resolution: Object.freeze({
        key: "resolution",
        iconKey: "resolution",
        accentVariable: "--awiw-v3-identity-resolution",
    }),
    latent: Object.freeze({
        key: "latent",
        iconKey: "latent-studio",
        accentVariable: "--awiw-v3-identity-latent",
    }),
    vae: Object.freeze({
        key: "vae",
        iconKey: "vae",
        accentVariable: "--awiw-v3-identity-vae",
    }),
    prompt: Object.freeze({
        key: "prompt",
        iconKey: "prompt-encoder",
        accentVariable: "--awiw-v3-identity-prompt",
    }),
    lora: Object.freeze({
        key: "lora",
        iconKey: "lora-studio",
        accentVariable: "--awiw-v3-identity-lora",
    }),
    "prompt-generator": Object.freeze({
        key: "prompt-generator",
        iconKey: "prompt-generator",
        accentVariable: "--awiw-v3-identity-prompt-generator",
    }),
    cleanup: Object.freeze({
        key: "cleanup",
        iconKey: "prompt-cleanup",
        accentVariable: "--awiw-v3-identity-cleanup",
    }),
    combiner: Object.freeze({
        key: "combiner",
        iconKey: "prompt-combiner",
        accentVariable: "--awiw-v3-identity-combiner",
    }),
    multiline: Object.freeze({
        key: "multiline",
        iconKey: "multiline-text",
        accentVariable: "--awiw-v3-identity-multiline",
    }),
    "system-prompt": Object.freeze({
        key: "system-prompt",
        iconKey: "prompt-library",
        accentVariable: "--awiw-v3-identity-system-prompt",
    }),
    seed: Object.freeze({
        key: "seed",
        iconKey: "seed-memory",
        accentVariable: "--awiw-v3-identity-seed",
    }),
    number: Object.freeze({
        key: "number",
        iconKey: "number-studio",
        accentVariable: "--awiw-v3-identity-number",
    }),
    value: Object.freeze({
        key: "value",
        iconKey: "any-value-to-text",
        accentVariable: "--awiw-v3-identity-value",
    }),
    "prompt-card-library": Object.freeze({
        key: "prompt-card-library",
        iconKey: "prompt-card-library",
        accentVariable: "--awiw-v3-identity-prompt-card-library",
    }),
    refiner: Object.freeze({
        key: "refiner",
        iconKey: "refiner",
        accentVariable: "--awiw-v3-identity-refiner",
    }),
    upscale: Object.freeze({
        key: "upscale",
        iconKey: "upscale",
        accentVariable: "--awiw-v3-identity-upscale",
    }),
    "image-preview": Object.freeze({
        key: "image-preview",
        iconKey: "preview",
        accentVariable: "--awiw-v3-identity-image-preview",
    }),
    archive: Object.freeze({
        key: "archive",
        iconKey: "archive",
        accentVariable: "--awiw-v3-identity-archive",
    }),
    "group-bypass-control": Object.freeze({
        key: "group-bypass-control",
        iconKey: "group-bypass-control",
        accentVariable: "--awiw-v3-identity-group-bypass-control",
    }),
    timer: Object.freeze({
        key: "timer",
        iconKey: "timer",
        accentVariable: "--awiw-v3-identity-timer",
    }),
});


export function resolveV3PanelIdentity(value = "generic") {
    const key = String(value ?? "").trim().toLowerCase();
    return V3_PANEL_IDENTITIES[key] ?? V3_PANEL_IDENTITIES.generic;
}

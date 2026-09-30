export const V3_PANEL_THEME_EXTENSION_NAME = "Anythingwhatiwant.V3PanelTheme";
export const V3_PANEL_THEME_SETTING_ID = "Anythingwhatiwant.V3Panel.Theme";
export const V3_PANEL_THEME_ATTRIBUTE = "awiwV3Theme";
export const V3_PANEL_THEME_MODE_ATTRIBUTE = "awiwV3ThemeMode";
export const V3_PANEL_THEME_PRESET_STYLE_ID = "awiw-v3-theme-preset-style";
export const DEFAULT_V3_PANEL_THEME = "black";


export const V3_PANEL_THEME_OPTIONS = Object.freeze([
    Object.freeze({ text: "AWIW Black", value: "black" }),
    Object.freeze({ text: "AWIW White", value: "white" }),
    Object.freeze({ text: "Native · Follow ComfyUI", value: "follow" }),
]);


export const V3_PANEL_FALLBACK_PALETTES = Object.freeze({
    light: Object.freeze({
        shellTitle: "#e7eaed",
        shellBody: "#f4f6f7",
        shellOutline: "#a8b0b8",
        surface: "#f7f8fa",
        raised: "#ffffff",
        recessed: "#eceff2",
        control: "#f4f6f8",
        controlHover: "#ffffff",
        selected: "#e7eeee",
        text: "#1b2328",
        muted: "#59636b",
        faint: "#68727d",
        disabledText: "#626c78",
        border: "#7a8792",
        borderStrong: "#596875",
        borderSubtle: "#cbd1d6",
        borderControl: "#7a8792",
        readonlySurface: "#eceff2",
        readonlyText: "#3e4650",
        readonlyBorder: "#7f8995",
        disabledSurface: "#eef0f2",
        disabledBorder: "#818b97",
        successSurface: "#e8f6f0",
        success: "#0e6e50",
        successBorder: "#508d79",
        warningSurface: "#fff3d8",
        warning: "#805400",
        warningBorder: "#a0782f",
        errorSurface: "#fcebec",
        error: "#a9212b",
        errorBorder: "#c76d74",
        infoSurface: "#e6f5fa",
        info: "#006e8e",
        infoBorder: "#4d8fa2",
        shadow: "0 8px 24px rgba(17, 24, 39, .12), inset 0 1px rgba(255, 255, 255, .95)",
        cardShadow: "0 3px 10px rgba(17, 24, 39, .08)",
    }),
    dark: Object.freeze({
        shellTitle: "#08090b",
        shellBody: "#0c0e12",
        shellOutline: "#3c424c",
        surface: "#101217",
        raised: "#171a20",
        recessed: "#090b0e",
        control: "#101318",
        controlHover: "#181c23",
        selected: "#20272b",
        text: "#f4f6f8",
        muted: "#bbc2cc",
        faint: "#929ba7",
        disabledText: "#747d89",
        border: "#414852",
        borderStrong: "#626b77",
        borderSubtle: "#2a3038",
        borderControl: "#59626f",
        readonlySurface: "#0c0f13",
        readonlyText: "#abb3be",
        readonlyBorder: "#59626f",
        disabledSurface: "#0c0e12",
        disabledBorder: "#57606c",
        successSurface: "#10251e",
        success: "#76e0b8",
        successBorder: "#2e8065",
        warningSurface: "#261e0d",
        warning: "#f3c86b",
        warningBorder: "#866824",
        errorSurface: "#2a1216",
        error: "#ff929b",
        errorBorder: "#a94b55",
        infoSurface: "#0e2128",
        info: "#75d5f1",
        infoBorder: "#2a7488",
        shadow: "0 10px 28px rgba(0, 0, 0, .38), inset 0 1px rgba(255, 255, 255, .05)",
        cardShadow: "0 4px 14px rgba(0, 0, 0, .22)",
    }),
});


export const V3_PANEL_IDENTITY_COLORS = Object.freeze({
    light: Object.freeze({
        generic: "#1d5c86",
        model: "#08736e",
        sampler: "#7450a8",
        resolution: "#277346",
        latent: "#3f5fa8",
        vae: "#17688f",
        prompt: "#8a3d00",
        lora: "#9a4600",
        "prompt-generator": "#9b2568",
        cleanup: "#0b6b55",
        combiner: "#6b3fa0",
        multiline: "#245c9f",
        "system-prompt": "#4338a8",
        seed: "#557200",
        number: "#9a5a00",
        value: "#3f6372",
        "prompt-card-library": "#8f3f5a",
        refiner: "#a23c2d",
        upscale: "#007087",
        "image-preview": "#146fa1",
        archive: "#795000",
        "group-bypass-control": "#0e6a52",
        timer: "#0b7168",
    }),
    dark: Object.freeze({
        generic: "#79bfff",
        model: "#78ded8",
        sampler: "#d7a7ff",
        resolution: "#91d4a8",
        latent: "#a8baff",
        vae: "#78c8ff",
        prompt: "#ffb27a",
        lora: "#ffad72",
        "prompt-generator": "#ff9ad1",
        cleanup: "#6ee0bd",
        combiner: "#c9a4ff",
        multiline: "#90c3ff",
        "system-prompt": "#aaa4ff",
        seed: "#c0df72",
        number: "#ffc36c",
        value: "#9ec9da",
        "prompt-card-library": "#efa0bc",
        refiner: "#ff9d8e",
        upscale: "#70dcec",
        "image-preview": "#77caff",
        archive: "#f2c16e",
        "group-bypass-control": "#76d9b4",
        timer: "#62dec8",
    }),
});


export const V3_PANEL_THEME_PRESETS = Object.freeze({
    black: Object.freeze({
        ...V3_PANEL_FALLBACK_PALETTES.dark,
        identityMode: "dark",
    }),
    white: Object.freeze({
        ...V3_PANEL_FALLBACK_PALETTES.light,
        identityMode: "light",
    }),
});


const registeredApps = new WeakSet();
const legacyRegisteredApps = new WeakSet();
const knownThemes = new Set(V3_PANEL_THEME_OPTIONS.map((entry) => entry.value));
const currentPreviewAliases = new Map([
    ["slate", "black"],
    ["ocean", "black"],
    ["paper", "white"],
]);


export function normalizeV3PanelTheme(value) {
    const candidate = String(value ?? "").trim().toLowerCase();
    return currentPreviewAliases.get(candidate)
        ?? (knownThemes.has(candidate) ? candidate : DEFAULT_V3_PANEL_THEME);
}


export function applyV3PanelTheme(value, { documentRef = globalThis.document } = {}) {
    const theme = normalizeV3PanelTheme(value);
    const root = documentRef?.documentElement ?? documentRef?.body ?? null;
    if (root?.dataset) {
        root.dataset[V3_PANEL_THEME_ATTRIBUTE] = theme;
        root.dataset[V3_PANEL_THEME_MODE_ATTRIBUTE] = theme === "follow" ? "native" : "awiw";
    } else {
        root?.setAttribute?.("data-awiw-v3-theme", theme);
        root?.setAttribute?.(
            "data-awiw-v3-theme-mode",
            theme === "follow" ? "native" : "awiw",
        );
    }
    return theme;
}


export function readV3PanelTheme(app, fallback = DEFAULT_V3_PANEL_THEME) {
    try {
        const managed = app?.extensionManager?.setting?.get?.(V3_PANEL_THEME_SETTING_ID);
        if (managed !== undefined && managed !== null) return normalizeV3PanelTheme(managed);
        const legacy = app?.ui?.settings?.getSettingValue?.(
            V3_PANEL_THEME_SETTING_ID,
            fallback,
        );
        return normalizeV3PanelTheme(legacy ?? fallback);
    } catch {
        return normalizeV3PanelTheme(fallback);
    }
}


export function createV3PanelThemeSetting({ documentRef = globalThis.document } = {}) {
    return {
        id: V3_PANEL_THEME_SETTING_ID,
        name: "Panel theme",
        category: ["Anythingwhatiwant", "V3 Panels", "Panel theme"],
        tooltip: "Use the AWIW Black or White design system, or follow the native ComfyUI theme.",
        type: "combo",
        defaultValue: DEFAULT_V3_PANEL_THEME,
        options: V3_PANEL_THEME_OPTIONS,
        onChange(value) {
            applyV3PanelTheme(value, { documentRef });
        },
    };
}


export function installV3PanelThemePresetStyles({ documentRef = globalThis.document } = {}) {
    if (!documentRef?.createElement || !documentRef?.head?.appendChild) return null;
    const existing = documentRef.getElementById?.(V3_PANEL_THEME_PRESET_STYLE_ID);
    if (existing) return existing;
    const style = documentRef.createElement("style");
    style.id = V3_PANEL_THEME_PRESET_STYLE_ID;
    style.textContent = createV3PanelThemePresetCSS();
    documentRef.head.appendChild(style);
    return style;
}


export function registerV3PanelThemeExtension(
    app,
    { documentRef = globalThis.document } = {},
) {
    installV3PanelThemePresetStyles({ documentRef });
    if (!app || typeof app !== "object" || registeredApps.has(app)) return null;
    registeredApps.add(app);
    const setting = createV3PanelThemeSetting({ documentRef });
    const applyCurrent = () => applyV3PanelTheme(readV3PanelTheme(app), { documentRef });
    const registerLegacySetting = () => {
        if (app.extensionManager?.setting?.get) return;
        if (legacyRegisteredApps.has(app) || !app.ui?.settings?.addSetting) return;
        legacyRegisteredApps.add(app);
        app.ui.settings.addSetting(setting);
    };
    const extension = {
        name: V3_PANEL_THEME_EXTENSION_NAME,
        settings: [setting],
        init() {
            registerLegacySetting();
            applyCurrent();
        },
        setup() {
            registerLegacySetting();
            applyCurrent();
        },
    };
    app.registerExtension?.(extension);
    applyCurrent();
    return extension;
}


function themeTokenDeclarations(palette) {
    const identity = V3_PANEL_IDENTITY_COLORS[palette.identityMode]
        ?? V3_PANEL_IDENTITY_COLORS.light;
    return [
        `--awiw-v3-shell-title: ${palette.shellTitle}`,
        `--awiw-v3-shell-body: ${palette.shellBody}`,
        `--awiw-v3-shell-outline: ${palette.shellOutline}`,
        `--awiw-v3-surface: ${palette.surface}`,
        `--awiw-v3-surface-raised: ${palette.raised}`,
        `--awiw-v3-surface-recessed: ${palette.recessed}`,
        `--awiw-v3-control: ${palette.control}`,
        `--awiw-v3-control-hover: ${palette.controlHover}`,
        `--awiw-v3-selected: ${palette.selected}`,
        `--awiw-v3-text: ${palette.text}`,
        `--awiw-v3-muted: ${palette.muted}`,
        `--awiw-v3-faint: ${palette.faint}`,
        `--awiw-v3-disabled-text: ${palette.disabledText}`,
        `--awiw-v3-border-base: ${palette.border}`,
        `--awiw-v3-border-strong: ${palette.borderStrong}`,
        `--awiw-v3-border-subtle: ${palette.borderSubtle}`,
        `--awiw-v3-border-control: ${palette.borderControl}`,
        `--awiw-v3-readonly-surface: ${palette.readonlySurface}`,
        `--awiw-v3-readonly-text: ${palette.readonlyText}`,
        `--awiw-v3-readonly-border: ${palette.readonlyBorder}`,
        `--awiw-v3-disabled-surface: ${palette.disabledSurface}`,
        `--awiw-v3-disabled-border: ${palette.disabledBorder}`,
        `--awiw-v3-success-surface: ${palette.successSurface}`,
        `--awiw-v3-success: ${palette.success}`,
        `--awiw-v3-success-border: ${palette.successBorder}`,
        `--awiw-v3-warning-surface: ${palette.warningSurface}`,
        `--awiw-v3-warning: ${palette.warning}`,
        `--awiw-v3-warning-border: ${palette.warningBorder}`,
        `--awiw-v3-error-surface: ${palette.errorSurface}`,
        `--awiw-v3-error: ${palette.error}`,
        `--awiw-v3-error-border: ${palette.errorBorder}`,
        `--awiw-v3-info-surface: ${palette.infoSurface}`,
        `--awiw-v3-info: ${palette.info}`,
        `--awiw-v3-info-border: ${palette.infoBorder}`,
        `--awiw-v3-shadow: ${palette.shadow}`,
        `--awiw-v3-card-shadow: ${palette.cardShadow}`,
        `--awiw-v3-identity-generic: ${identity.generic}`,
        `--awiw-v3-identity-model: ${identity.model}`,
        `--awiw-v3-identity-sampler: ${identity.sampler}`,
        `--awiw-v3-identity-resolution: ${identity.resolution}`,
        `--awiw-v3-identity-latent: ${identity.latent}`,
        `--awiw-v3-identity-vae: ${identity.vae}`,
        `--awiw-v3-identity-prompt: ${identity.prompt}`,
        `--awiw-v3-identity-lora: ${identity.lora}`,
        `--awiw-v3-identity-prompt-generator: ${identity["prompt-generator"]}`,
        `--awiw-v3-identity-cleanup: ${identity.cleanup}`,
        `--awiw-v3-identity-combiner: ${identity.combiner}`,
        `--awiw-v3-identity-multiline: ${identity.multiline}`,
        `--awiw-v3-identity-system-prompt: ${identity["system-prompt"]}`,
        `--awiw-v3-identity-seed: ${identity.seed}`,
        `--awiw-v3-identity-number: ${identity.number}`,
        `--awiw-v3-identity-value: ${identity.value}`,
        `--awiw-v3-identity-prompt-card-library: ${identity["prompt-card-library"]}`,
        `--awiw-v3-identity-refiner: ${identity.refiner}`,
        `--awiw-v3-identity-upscale: ${identity.upscale}`,
        `--awiw-v3-identity-image-preview: ${identity["image-preview"]}`,
        `--awiw-v3-identity-archive: ${identity.archive}`,
        `--awiw-v3-identity-group-bypass-control: ${identity["group-bypass-control"]}`,
        `--awiw-v3-identity-timer: ${identity.timer}`,
    ].join(";\n        ") + ";";
}


export function createV3PanelThemePresetCSS() {
    return Object.entries(V3_PANEL_THEME_PRESETS).map(([name, palette]) => {
        const declarations = themeTokenDeclarations(palette);
        return `
    [data-awiw-v3-theme="${name}"] {
        ${declarations}
    }
    [data-awiw-v3-theme="${name}"] .awiw-v3-panel {
        ${declarations}
    }`;
    }).join("\n");
}

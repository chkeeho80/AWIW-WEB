import {
    createDOMPanelHeader,
    createDOMPanelNativeWidgetBridge,
    createDOMPanelOptions,
    element,
    installStyleOnce,
    measureDOMPanelIntrinsicHeight,
    setElementText,
    setNativeWidgetValue,
} from "./dom.js";
import { createContentFitLayoutOwner } from "./content_fit_layout.js";
import { createDOMPanelHeaderIcon } from "./header_icons.js";
import { resolveV3PanelIdentity } from "./v3_identity.js";
import {
    createV3PanelThemePresetCSS,
    V3_PANEL_FALLBACK_PALETTES,
    V3_PANEL_IDENTITY_COLORS,
} from "./v3_theme.js";


export const V3_PANEL_STYLE_ID = "awiw-v3-panel-style";
export const V3_PANEL_WIDGET_NAME = "awiw_v3_panel";
export const V3_PANEL_WIDGET_TYPE = "awiw_v3_panel";
export const V3_PANEL_CONFIGURE_OPEN_PROPERTY = "awiw_v3_panel_configure_open";
export const V3_PANEL_INTEGRATED_CONFIGURE_CLASS = "awiw-v3-panel--integrated-configure";
export const V3_PANEL_UTILITY_ACTION_CLASS = "awiw-v3-panel__action--utility";
export const V3_PANEL_CONFIGURE_PRESENTATIONS = Object.freeze({
    CARDS: "cards",
    INTEGRATED: "integrated",
});


export const V3_PANEL_CSS = `
    .awiw-v3-panel,
    .awiw-v3-panel * { box-sizing: border-box; }
    .awiw-v3-panel {
        --awiw-v3-surface: var(
            --component-node-background,
            var(--node-component-surface, var(--base-background, var(--comfy-menu-bg, var(--bg-color, ${V3_PANEL_FALLBACK_PALETTES.light.surface}))))
        );
        --awiw-v3-surface-raised: var(
            --secondary-background,
            var(--node-component-surface-highlight, var(--comfy-menu-secondary-bg, ${V3_PANEL_FALLBACK_PALETTES.light.raised}))
        );
        --awiw-v3-surface-recessed: ${V3_PANEL_FALLBACK_PALETTES.light.recessed};
        --awiw-v3-control: var(
            --component-node-widget-background,
            var(--node-component-widget-input-surface, var(--input-surface, var(--comfy-input-bg, ${V3_PANEL_FALLBACK_PALETTES.light.control})))
        );
        --awiw-v3-control-hover: ${V3_PANEL_FALLBACK_PALETTES.light.controlHover};
        --awiw-v3-selected: ${V3_PANEL_FALLBACK_PALETTES.light.selected};
        --awiw-v3-text: var(
            --component-node-foreground,
            var(--text-primary, var(--base-foreground, var(--input-text, var(--fg-color, ${V3_PANEL_FALLBACK_PALETTES.light.text}))))
        );
        --awiw-v3-muted: var(
            --component-node-foreground-secondary,
            var(--text-secondary, var(--muted-foreground, var(--descrip-text, ${V3_PANEL_FALLBACK_PALETTES.light.muted})))
        );
        --awiw-v3-border-base: var(
            --component-node-border,
            var(--node-component-border, var(--border-default, var(--border-color, ${V3_PANEL_FALLBACK_PALETTES.light.border})))
        );
        --awiw-v3-border-strong: ${V3_PANEL_FALLBACK_PALETTES.light.borderStrong};
        --awiw-v3-border-subtle: var(--border-subtle, ${V3_PANEL_FALLBACK_PALETTES.light.borderSubtle});
        --awiw-v3-border-control: ${V3_PANEL_FALLBACK_PALETTES.light.borderControl};
        --awiw-v3-shell-title: ${V3_PANEL_FALLBACK_PALETTES.light.shellTitle};
        --awiw-v3-shell-body: ${V3_PANEL_FALLBACK_PALETTES.light.shellBody};
        --awiw-v3-shell-outline: ${V3_PANEL_FALLBACK_PALETTES.light.shellOutline};
        --awiw-v3-faint: ${V3_PANEL_FALLBACK_PALETTES.light.faint};
        --awiw-v3-disabled-text: ${V3_PANEL_FALLBACK_PALETTES.light.disabledText};
        --awiw-v3-readonly-surface: ${V3_PANEL_FALLBACK_PALETTES.light.readonlySurface};
        --awiw-v3-readonly-text: ${V3_PANEL_FALLBACK_PALETTES.light.readonlyText};
        --awiw-v3-readonly-border: ${V3_PANEL_FALLBACK_PALETTES.light.readonlyBorder};
        --awiw-v3-disabled-surface: ${V3_PANEL_FALLBACK_PALETTES.light.disabledSurface};
        --awiw-v3-disabled-border: ${V3_PANEL_FALLBACK_PALETTES.light.disabledBorder};
        --awiw-v3-success: ${V3_PANEL_FALLBACK_PALETTES.light.success};
        --awiw-v3-success-surface: ${V3_PANEL_FALLBACK_PALETTES.light.successSurface};
        --awiw-v3-success-border: ${V3_PANEL_FALLBACK_PALETTES.light.successBorder};
        --awiw-v3-warning: ${V3_PANEL_FALLBACK_PALETTES.light.warning};
        --awiw-v3-warning-surface: ${V3_PANEL_FALLBACK_PALETTES.light.warningSurface};
        --awiw-v3-warning-border: ${V3_PANEL_FALLBACK_PALETTES.light.warningBorder};
        --awiw-v3-error: var(--error-text, ${V3_PANEL_FALLBACK_PALETTES.light.error});
        --awiw-v3-error-surface: ${V3_PANEL_FALLBACK_PALETTES.light.errorSurface};
        --awiw-v3-error-border: ${V3_PANEL_FALLBACK_PALETTES.light.errorBorder};
        --awiw-v3-info: ${V3_PANEL_FALLBACK_PALETTES.light.info};
        --awiw-v3-info-surface: ${V3_PANEL_FALLBACK_PALETTES.light.infoSurface};
        --awiw-v3-info-border: ${V3_PANEL_FALLBACK_PALETTES.light.infoBorder};
        --awiw-v3-shadow: ${V3_PANEL_FALLBACK_PALETTES.light.shadow};
        --awiw-v3-card-shadow: ${V3_PANEL_FALLBACK_PALETTES.light.cardShadow};
        --awiw-v3-identity-generic: ${V3_PANEL_IDENTITY_COLORS.light.generic};
        --awiw-v3-identity-model: ${V3_PANEL_IDENTITY_COLORS.light.model};
        --awiw-v3-identity-sampler: ${V3_PANEL_IDENTITY_COLORS.light.sampler};
        --awiw-v3-identity-resolution: ${V3_PANEL_IDENTITY_COLORS.light.resolution};
        --awiw-v3-identity-latent: ${V3_PANEL_IDENTITY_COLORS.light.latent};
        --awiw-v3-identity-vae: ${V3_PANEL_IDENTITY_COLORS.light.vae};
        --awiw-v3-identity-prompt: ${V3_PANEL_IDENTITY_COLORS.light.prompt};
        --awiw-v3-identity-lora: ${V3_PANEL_IDENTITY_COLORS.light.lora};
        --awiw-v3-identity-prompt-generator: ${V3_PANEL_IDENTITY_COLORS.light["prompt-generator"]};
        --awiw-v3-identity-cleanup: ${V3_PANEL_IDENTITY_COLORS.light.cleanup};
        --awiw-v3-identity-combiner: ${V3_PANEL_IDENTITY_COLORS.light.combiner};
        --awiw-v3-identity-multiline: ${V3_PANEL_IDENTITY_COLORS.light.multiline};
        --awiw-v3-identity-system-prompt: ${V3_PANEL_IDENTITY_COLORS.light["system-prompt"]};
        --awiw-v3-identity-seed: ${V3_PANEL_IDENTITY_COLORS.light.seed};
        --awiw-v3-identity-number: ${V3_PANEL_IDENTITY_COLORS.light.number};
        --awiw-v3-identity-value: ${V3_PANEL_IDENTITY_COLORS.light.value};
        --awiw-v3-identity-prompt-card-library: ${V3_PANEL_IDENTITY_COLORS.light["prompt-card-library"]};
        --awiw-v3-identity-refiner: ${V3_PANEL_IDENTITY_COLORS.light.refiner};
        --awiw-v3-identity-upscale: ${V3_PANEL_IDENTITY_COLORS.light.upscale};
        --awiw-v3-identity-image-preview: ${V3_PANEL_IDENTITY_COLORS.light["image-preview"]};
        --awiw-v3-identity-archive: ${V3_PANEL_IDENTITY_COLORS.light.archive};
        --awiw-v3-identity-timer: ${V3_PANEL_IDENTITY_COLORS.light.timer};
        --awiw-v3-identity-group-bypass-control: ${V3_PANEL_IDENTITY_COLORS.light["group-bypass-control"]};
        --awiw-v3-accent: var(--awiw-v3-identity-generic);
        --awiw-v3-accent-soft: color-mix(in srgb, var(--awiw-v3-accent) 12%, transparent);
        --awiw-v3-border: color-mix(in srgb, var(--awiw-v3-accent) 16%, var(--awiw-v3-border-base));
        --awiw-v3-focus: var(--p-primary-color, var(--primary-background, var(--awiw-v3-accent)));
        --awiw-accent: var(--awiw-v3-accent);
        --awiw-text: var(--awiw-v3-text);
        --awiw-muted: var(--awiw-v3-muted);
        /*
         * Shared V3 density contract. Feature panels may opt into an explicit
         * dense variant, but ordinary controls must consume these tokens rather
         * than inventing one-off font sizes, heights, or edge spacing.
         */
        --awiw-v3-font-body: 10.5px;
        --awiw-v3-font-title: 13px;
        --awiw-v3-font-subtitle: 8.5px;
        --awiw-v3-font-control: 9.5px;
        --awiw-v3-font-action: 8.5px;
        --awiw-v3-font-label: 8.5px;
        --awiw-v3-font-meta: 8px;
        --awiw-v3-control-height: 30px;
        --awiw-v3-control-height-configure: 29px;
        --awiw-v3-control-height-compact: 28px;
        --awiw-v3-control-height-utility: 23px;
        --awiw-v3-icon-button-size: 28px;
        --awiw-v3-content-padding: 10px;
        --awiw-v3-content-gap: 8px;
        --awiw-v3-field-gap: 7px;
        --awiw-v3-configure-section-space: 9px;
        --awiw-v3-configure-bottom-space: 10px;
        color: var(--awiw-v3-text);
        background: linear-gradient(
            155deg,
            color-mix(in srgb, var(--awiw-v3-surface-raised) 56%, var(--awiw-v3-surface)),
            var(--awiw-v3-surface)
        );
        border: 1px solid var(--awiw-v3-border);
        border-radius: 13px;
        font-family: Inter, ui-sans-serif, system-ui, sans-serif;
        font-size: var(--awiw-v3-font-body);
        line-height: 1.3;
        overflow-x: hidden;
        scrollbar-color: color-mix(in srgb, var(--awiw-v3-accent) 34%, transparent) transparent;
        scrollbar-width: thin;
    }
    .awiw-v3-panel [hidden] { display: none !important; }
    .awiw-v3-panel :is(
        textarea,
        .awiw-v3-scroll-region,
        [data-awiw-v3-scroll-region]
    ) {
        overscroll-behavior: contain;
        scrollbar-color: color-mix(in srgb, var(--awiw-v3-accent) 44%, transparent) transparent;
        scrollbar-width: thin;
    }
    .awiw-v3-panel :is(.awiw-v3-scroll-region, [data-awiw-v3-scroll-region]) {
        overflow: auto;
    }
    .dark-theme .awiw-v3-panel {
        --awiw-v3-surface-recessed: ${V3_PANEL_FALLBACK_PALETTES.dark.recessed};
        --awiw-v3-control-hover: ${V3_PANEL_FALLBACK_PALETTES.dark.controlHover};
        --awiw-v3-selected: ${V3_PANEL_FALLBACK_PALETTES.dark.selected};
        --awiw-v3-border-strong: ${V3_PANEL_FALLBACK_PALETTES.dark.borderStrong};
        --awiw-v3-border-subtle: ${V3_PANEL_FALLBACK_PALETTES.dark.borderSubtle};
        --awiw-v3-border-control: ${V3_PANEL_FALLBACK_PALETTES.dark.borderControl};
        --awiw-v3-shell-title: ${V3_PANEL_FALLBACK_PALETTES.dark.shellTitle};
        --awiw-v3-shell-body: ${V3_PANEL_FALLBACK_PALETTES.dark.shellBody};
        --awiw-v3-shell-outline: ${V3_PANEL_FALLBACK_PALETTES.dark.shellOutline};
        --awiw-v3-faint: ${V3_PANEL_FALLBACK_PALETTES.dark.faint};
        --awiw-v3-disabled-text: ${V3_PANEL_FALLBACK_PALETTES.dark.disabledText};
        --awiw-v3-readonly-surface: ${V3_PANEL_FALLBACK_PALETTES.dark.readonlySurface};
        --awiw-v3-readonly-text: ${V3_PANEL_FALLBACK_PALETTES.dark.readonlyText};
        --awiw-v3-readonly-border: ${V3_PANEL_FALLBACK_PALETTES.dark.readonlyBorder};
        --awiw-v3-disabled-surface: ${V3_PANEL_FALLBACK_PALETTES.dark.disabledSurface};
        --awiw-v3-disabled-border: ${V3_PANEL_FALLBACK_PALETTES.dark.disabledBorder};
        --awiw-v3-success: ${V3_PANEL_FALLBACK_PALETTES.dark.success};
        --awiw-v3-success-surface: ${V3_PANEL_FALLBACK_PALETTES.dark.successSurface};
        --awiw-v3-success-border: ${V3_PANEL_FALLBACK_PALETTES.dark.successBorder};
        --awiw-v3-warning: ${V3_PANEL_FALLBACK_PALETTES.dark.warning};
        --awiw-v3-warning-surface: ${V3_PANEL_FALLBACK_PALETTES.dark.warningSurface};
        --awiw-v3-warning-border: ${V3_PANEL_FALLBACK_PALETTES.dark.warningBorder};
        --awiw-v3-error: var(--error-text, ${V3_PANEL_FALLBACK_PALETTES.dark.error});
        --awiw-v3-error-surface: ${V3_PANEL_FALLBACK_PALETTES.dark.errorSurface};
        --awiw-v3-error-border: ${V3_PANEL_FALLBACK_PALETTES.dark.errorBorder};
        --awiw-v3-info: ${V3_PANEL_FALLBACK_PALETTES.dark.info};
        --awiw-v3-info-surface: ${V3_PANEL_FALLBACK_PALETTES.dark.infoSurface};
        --awiw-v3-info-border: ${V3_PANEL_FALLBACK_PALETTES.dark.infoBorder};
        --awiw-v3-shadow: ${V3_PANEL_FALLBACK_PALETTES.dark.shadow};
        --awiw-v3-card-shadow: ${V3_PANEL_FALLBACK_PALETTES.dark.cardShadow};
        --awiw-v3-identity-generic: ${V3_PANEL_IDENTITY_COLORS.dark.generic};
        --awiw-v3-identity-model: ${V3_PANEL_IDENTITY_COLORS.dark.model};
        --awiw-v3-identity-sampler: ${V3_PANEL_IDENTITY_COLORS.dark.sampler};
        --awiw-v3-identity-resolution: ${V3_PANEL_IDENTITY_COLORS.dark.resolution};
        --awiw-v3-identity-latent: ${V3_PANEL_IDENTITY_COLORS.dark.latent};
        --awiw-v3-identity-vae: ${V3_PANEL_IDENTITY_COLORS.dark.vae};
        --awiw-v3-identity-prompt: ${V3_PANEL_IDENTITY_COLORS.dark.prompt};
        --awiw-v3-identity-lora: ${V3_PANEL_IDENTITY_COLORS.dark.lora};
        --awiw-v3-identity-prompt-generator: ${V3_PANEL_IDENTITY_COLORS.dark["prompt-generator"]};
        --awiw-v3-identity-cleanup: ${V3_PANEL_IDENTITY_COLORS.dark.cleanup};
        --awiw-v3-identity-combiner: ${V3_PANEL_IDENTITY_COLORS.dark.combiner};
        --awiw-v3-identity-multiline: ${V3_PANEL_IDENTITY_COLORS.dark.multiline};
        --awiw-v3-identity-system-prompt: ${V3_PANEL_IDENTITY_COLORS.dark["system-prompt"]};
        --awiw-v3-identity-seed: ${V3_PANEL_IDENTITY_COLORS.dark.seed};
        --awiw-v3-identity-number: ${V3_PANEL_IDENTITY_COLORS.dark.number};
        --awiw-v3-identity-value: ${V3_PANEL_IDENTITY_COLORS.dark.value};
        --awiw-v3-identity-prompt-card-library: ${V3_PANEL_IDENTITY_COLORS.dark["prompt-card-library"]};
        --awiw-v3-identity-refiner: ${V3_PANEL_IDENTITY_COLORS.dark.refiner};
        --awiw-v3-identity-upscale: ${V3_PANEL_IDENTITY_COLORS.dark.upscale};
        --awiw-v3-identity-image-preview: ${V3_PANEL_IDENTITY_COLORS.dark["image-preview"]};
        --awiw-v3-identity-archive: ${V3_PANEL_IDENTITY_COLORS.dark.archive};
        --awiw-v3-identity-timer: ${V3_PANEL_IDENTITY_COLORS.dark.timer};
        --awiw-v3-identity-group-bypass-control: ${V3_PANEL_IDENTITY_COLORS.dark["group-bypass-control"]};
    }
    ${createV3PanelThemePresetCSS()}
    .awiw-v3-panel__content {
        display: grid;
        width: 100%;
        min-width: 0;
        padding: var(--awiw-v3-content-padding) var(--awiw-v3-content-padding) 0;
        gap: var(--awiw-v3-content-gap);
    }
    .awiw-v3-panel[data-awiw-v3-flex-layout="true"] {
        display: flex;
        flex-direction: column;
        min-height: 0;
    }
    .awiw-v3-panel[data-awiw-v3-flex-layout="true"] > .awiw-v3-panel__content {
        display: flex;
        flex: 1 1 auto;
        flex-direction: column;
        min-height: 0;
    }
    .awiw-v3-panel[data-awiw-v3-flex-layout="true"] > .awiw-v3-panel__content > * {
        flex: 0 0 auto;
    }
    .awiw-v3-panel[data-awiw-v3-flex-layout="true"]
        > .awiw-v3-panel__content
        > [data-awiw-v3-flex-region="true"] {
        flex-grow: var(--awiw-v3-flex-grow, 1);
        min-height: 0;
    }
    .awiw-v3-panel[data-awiw-v3-flex-layout="true"][data-awiw-dom-panel-measuring="true"]
        > .awiw-v3-panel__content {
        flex: 0 0 auto;
        height: auto;
    }
    .awiw-v3-panel[data-awiw-v3-flex-layout="true"][data-awiw-dom-panel-measuring="true"]
        > .awiw-v3-panel__content
        > [data-awiw-v3-flex-region="true"] {
        flex-grow: 0;
    }
    .awiw-v3-panel .awiw-dom-panel-header__title { color: var(--awiw-v3-accent); }
    .awiw-v3-panel__primary {
        display: grid;
        width: 100%;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: end;
        gap: 7px;
    }
    .awiw-v3-panel__primary--fields-only {
        grid-template-columns: minmax(0, 1fr);
        gap: 0;
    }
    .awiw-v3-panel__primary-fields,
    .awiw-v3-panel__fields {
        display: grid;
        width: 100%;
        min-width: 0;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 7px;
    }
    .awiw-v3-panel__primary-fields > *,
    .awiw-v3-panel__field--wide { grid-column: 1 / -1; }
    .awiw-v3-panel__primary-actions {
        display: flex;
        align-items: end;
        gap: 5px;
    }
    .awiw-v3-panel__primary-actions button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 30px;
        padding: 0;
        color: var(--awiw-v3-muted);
        cursor: pointer;
    }
    .awiw-v3-panel__primary-actions button.is-active {
        border-color: color-mix(in srgb, var(--awiw-v3-accent) 60%, transparent);
        color: var(--awiw-v3-accent);
        background: var(--awiw-v3-accent-soft);
    }
    .awiw-v3-panel__primary-actions .awiw-dom-panel-header__glyph {
        width: 18px;
        height: 18px;
        font-size: 18px;
    }
    .awiw-v3-panel__field {
        display: grid;
        min-width: 0;
        gap: 4px;
    }
    .awiw-v3-panel__field[hidden] { display: none !important; }
    .awiw-v3-panel__field--label-hidden { gap: 0; }
    .awiw-v3-panel__label-row {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        min-width: 0;
        gap: 8px;
    }
    .awiw-v3-panel__label {
        min-width: 0;
        overflow: visible;
        color: color-mix(in srgb, var(--awiw-v3-muted) 88%, var(--awiw-v3-text));
        font-size: var(--awiw-v3-font-label);
        font-weight: 700;
        letter-spacing: .035em;
        overflow-wrap: anywhere;
        text-overflow: clip;
        text-transform: uppercase;
        white-space: normal;
    }
    .awiw-v3-panel__hint {
        overflow: visible;
        color: var(--awiw-v3-muted);
        font-size: var(--awiw-v3-font-meta);
        overflow-wrap: anywhere;
        text-overflow: clip;
        white-space: normal;
    }
    .awiw-v3-panel :is(select, input, textarea, button) {
        min-width: 0;
        border: 1px solid color-mix(in srgb, var(--awiw-v3-accent) 17%, var(--awiw-v3-border-base));
        border-radius: 8px;
        color: var(--awiw-v3-text);
        background: color-mix(in srgb, var(--awiw-v3-control) 94%, transparent);
        /* Never use the font shorthand here: it resets feature-level size,
         * weight and line-height and was the direct cause of clipped actions. */
        font-family: inherit;
        outline: none;
    }
    .awiw-v3-panel :is(select, input:not([type="checkbox"])) {
        width: 100%;
        height: var(--awiw-v3-control-height);
        padding: 0 9px;
        font-size: var(--awiw-v3-font-control);
    }
    .awiw-v3-panel textarea {
        width: 100%;
        min-height: 54px;
        padding: 8px 9px;
        resize: vertical;
        font-size: var(--awiw-v3-font-control);
    }
    .awiw-v3-panel :is(select, input, textarea, button):focus-visible {
        border-color: color-mix(in srgb, var(--awiw-v3-focus) 72%, var(--awiw-v3-text));
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--awiw-v3-accent) 14%, transparent);
    }
    .awiw-v3-panel :is(select, input, textarea, button):disabled { cursor: default; }
    .awiw-v3-panel__segments {
        display: grid;
        grid-auto-columns: minmax(0, 1fr);
        grid-auto-flow: column;
        gap: 4px;
    }
    .awiw-v3-panel__segments button {
        min-height: var(--awiw-v3-control-height);
        padding: 5px 6px;
        color: var(--awiw-v3-muted);
        cursor: pointer;
        font-size: var(--awiw-v3-font-action);
        font-weight: 720;
        letter-spacing: .025em;
        overflow: visible;
        overflow-wrap: anywhere;
        text-overflow: clip;
        white-space: normal;
    }
    .awiw-v3-panel__segments button.is-active {
        border-color: color-mix(in srgb, var(--awiw-v3-accent) 60%, transparent);
        color: var(--awiw-v3-text);
        background: var(--awiw-v3-accent-soft);
        box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--awiw-v3-accent) 42%, transparent);
    }
    .awiw-v3-panel__toggle {
        display: flex;
        align-items: center;
        justify-content: space-between;
        min-height: var(--awiw-v3-control-height);
        padding: 0 9px;
        border: 1px solid color-mix(in srgb, var(--awiw-v3-accent) 14%, var(--awiw-v3-border-base));
        border-radius: 8px;
        background: color-mix(in srgb, var(--awiw-v3-control) 82%, transparent);
    }
    .awiw-v3-panel__toggle input { accent-color: var(--awiw-v3-accent); }
    .awiw-v3-panel__compact-toggle {
        display: flex;
        align-items: center;
        justify-content: space-between;
        width: 100%;
        min-height: var(--awiw-v3-control-height);
        padding: 0 8px;
        color: var(--awiw-v3-muted);
        cursor: pointer;
        font-size: var(--awiw-v3-font-control);
        font-weight: 720;
        text-align: left;
    }
    .awiw-v3-panel__compact-toggle-state {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 23px;
        padding: 2px 5px;
        border-radius: 999px;
        color: var(--awiw-v3-muted);
        background: color-mix(in srgb, var(--awiw-v3-control) 72%, transparent);
        font-size: 6.8px;
        font-weight: 790;
        letter-spacing: .06em;
    }
    .awiw-v3-panel__compact-toggle[aria-pressed="true"] {
        border-color: color-mix(in srgb, var(--awiw-v3-accent) 58%, var(--awiw-v3-border-control));
        color: var(--awiw-v3-text);
        background: var(--awiw-v3-accent-soft);
    }
    .awiw-v3-panel__compact-toggle[aria-pressed="true"] .awiw-v3-panel__compact-toggle-state {
        color: var(--awiw-v3-accent);
    }
    .awiw-v3-panel__overview {
        display: grid;
        min-width: 0;
        padding: 10px;
        border: 1px solid var(--awiw-v3-border);
        border-radius: 10px;
        background: linear-gradient(
            135deg,
            color-mix(in srgb, var(--awiw-v3-control) 88%, var(--awiw-v3-surface)),
            color-mix(in srgb, var(--awiw-v3-surface-raised) 64%, var(--awiw-v3-surface))
        );
        gap: 4px;
    }
    .awiw-v3-panel__overview-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        min-width: 0;
        gap: 8px;
    }
    .awiw-v3-panel__eyebrow,
    .awiw-v3-panel__badge {
        color: var(--awiw-v3-accent);
        font-size: 7px;
        font-weight: 800;
        letter-spacing: .09em;
        text-transform: uppercase;
    }
    .awiw-v3-panel__badge {
        max-width: 42%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .awiw-v3-panel__overview-title {
        min-width: 0;
        overflow: hidden;
        color: var(--awiw-v3-text);
        font-size: 12px;
        font-weight: 750;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .awiw-v3-panel__overview-meta {
        display: flex;
        flex-wrap: wrap;
        min-width: 0;
        gap: 3px 9px;
        color: var(--awiw-v3-muted);
        font-size: 7.5px;
    }
    .awiw-v3-panel__projection-rail {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        min-width: 0;
        gap: 6px;
    }
    .awiw-v3-panel__projection-rail button {
        display: grid;
        min-height: 36px;
        padding: 5px 4px;
        color: var(--awiw-v3-muted);
        cursor: pointer;
        gap: 1px;
        text-align: center;
    }
    .awiw-v3-panel__projection-rail button.is-active {
        border-color: color-mix(in srgb, var(--awiw-v3-accent) 58%, var(--awiw-v3-border-base));
        color: var(--awiw-v3-text);
        background: var(--awiw-v3-accent-soft);
        box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--awiw-v3-accent) 42%, transparent);
    }
    .awiw-v3-panel__projection-label {
        font-size: 8px;
        font-weight: 800;
        letter-spacing: .035em;
        text-transform: uppercase;
    }
    .awiw-v3-panel__projection-value {
        overflow: hidden;
        font-size: 6.8px;
        font-variant-numeric: tabular-nums;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .awiw-v3-panel__preset-preview {
        min-width: 0;
        padding: 8px 9px;
        border: 1px solid var(--awiw-v3-border-subtle);
        border-radius: 8px;
        color: var(--awiw-v3-muted);
        background: var(--awiw-v3-readonly-surface);
        font-size: 8px;
        font-variant-numeric: tabular-nums;
    }
    .awiw-v3-panel__configure {
        min-width: 0;
        border: 0;
    }
    .awiw-v3-panel__configure > summary {
        display: flex;
        align-items: center;
        min-height: 26px;
        padding: 0 2px;
        color: var(--awiw-v3-accent);
        cursor: pointer;
        font-size: 9px;
        list-style: none;
        outline: none;
        user-select: none;
    }
    .awiw-v3-panel__configure > summary::-webkit-details-marker { display: none; }
    .awiw-v3-panel__configure > summary::after {
        margin-left: auto;
        content: "⌄";
        transition: transform 120ms ease;
    }
    .awiw-v3-panel__configure[open] > summary::after { transform: rotate(180deg); }
    .awiw-v3-panel__configure-body {
        display: grid;
        padding-top: 3px;
        gap: 8px;
    }
    .awiw-v3-panel__section {
        display: grid;
        min-width: 0;
        padding: 9px;
        border: 1px solid color-mix(in srgb, var(--awiw-v3-accent) 12%, var(--awiw-v3-border-subtle));
        border-radius: 10px;
        background: color-mix(in srgb, var(--awiw-v3-surface-raised) 52%, transparent);
        gap: 8px;
    }
    .awiw-v3-panel__section[hidden] { display: none !important; }
    .awiw-v3-panel__section-head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        min-width: 0;
        gap: 8px;
    }
    .awiw-v3-panel__section-title {
        color: var(--awiw-v3-accent);
        font-size: 7.5px;
        font-weight: 820;
        letter-spacing: .085em;
        text-transform: uppercase;
    }
    .awiw-v3-panel__section-note {
        overflow: visible;
        color: var(--awiw-v3-muted);
        font-size: 6.8px;
        text-align: right;
        overflow-wrap: anywhere;
        text-overflow: clip;
        white-space: normal;
    }
    /*
     * Opt-in Configure grammar for studios whose settings read as one
     * continuous surface.  Keep this modifier separate from the default
     * card layout so existing V3 panels do not change implicitly.
     */
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure {
        --awiw-v3-configure-control-height: var(--awiw-v3-control-height-configure);
        overflow: hidden;
        border: 1px solid var(--awiw-v3-border-subtle);
        border-radius: 9px;
        background: color-mix(in srgb, var(--awiw-v3-surface-recessed) 58%, transparent);
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure > summary {
        height: 32px;
        min-height: 32px;
        margin: 0;
        padding: 0 9px;
        border: 0;
        border-radius: 0;
        color: var(--awiw-v3-text);
        background: transparent;
        box-shadow: none;
        font-size: 9.6px;
        font-weight: 650;
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure[open] > summary {
        margin: 0;
        border-bottom: 1px solid var(--awiw-v3-border-subtle);
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure-body {
        padding:
            0
            var(--awiw-v3-content-padding)
            var(--awiw-v3-configure-bottom-space);
        gap: 0;
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure .awiw-v3-panel__section {
        padding: var(--awiw-v3-configure-section-space) 0;
        border: 0;
        border-radius: 0;
        background: transparent;
        box-shadow: none;
        gap: 6px;
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure
        .awiw-v3-panel__section:not([hidden]) ~ .awiw-v3-panel__section:not([hidden]) {
        border-top: 1px solid var(--awiw-v3-border-subtle);
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure .awiw-v3-panel__section-head {
        flex-wrap: wrap;
        min-height: 16px;
        gap: 8px;
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure
        .awiw-v3-panel__section[data-awiw-v3-note-layout="stacked"] .awiw-v3-panel__section-head {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        align-items: start;
        gap: 3px;
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure
        .awiw-v3-panel__section[data-awiw-v3-note-layout="stacked"] .awiw-v3-panel__section-note {
        width: 100%;
        text-align: left;
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure .awiw-v3-panel__section-title {
        flex: 0 1 auto;
        min-width: 0;
        font-size: var(--awiw-v3-font-label);
        font-weight: 790;
        letter-spacing: .075em;
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure .awiw-v3-panel__section-note {
        flex: 1 1 160px;
        overflow: visible;
        font-size: var(--awiw-v3-font-meta);
        font-weight: 520;
        letter-spacing: 0;
        line-height: 1.3;
        overflow-wrap: anywhere;
        text-overflow: clip;
        white-space: normal;
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure .awiw-v3-panel__fields {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--awiw-v3-field-gap);
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure
        .awiw-v3-panel__fields[data-awiw-v3-columns="1"] {
        grid-template-columns: minmax(0, 1fr);
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure
        .awiw-v3-panel__fields[data-awiw-v3-columns="3"] {
        grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure
        .awiw-v3-panel__fields[data-awiw-v3-columns="4"] {
        grid-template-columns: repeat(4, minmax(0, 1fr));
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure
        .awiw-v3-panel__fields[data-awiw-v3-columns="6"] {
        grid-template-columns: repeat(6, minmax(0, 1fr));
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure
        .awiw-v3-panel__field[data-awiw-v3-column-span="2"] { grid-column: span 2; }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure
        .awiw-v3-panel__field[data-awiw-v3-column-span="3"] { grid-column: span 3; }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure
        .awiw-v3-panel__field[data-awiw-v3-column-span="4"] { grid-column: span 4; }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure
        .awiw-v3-panel__field[data-awiw-v3-column-span="6"] { grid-column: 1 / -1; }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure .awiw-v3-panel__field {
        gap: 0;
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure .awiw-v3-panel__label-row {
        align-items: flex-start;
        flex-wrap: wrap;
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure .awiw-v3-panel__label {
        margin: 0 0 3px 1px;
        overflow: visible;
        color: var(--awiw-v3-muted);
        font-size: var(--awiw-v3-font-label);
        font-weight: 610;
        letter-spacing: 0;
        overflow-wrap: anywhere;
        text-overflow: clip;
        text-transform: none;
        white-space: normal;
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure .awiw-v3-panel__hint {
        overflow: visible;
        overflow-wrap: anywhere;
        text-overflow: clip;
        white-space: normal;
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure :is(select, input:not([type="checkbox"])) {
        height: var(--awiw-v3-configure-control-height);
        padding: 0 7px;
        font-size: var(--awiw-v3-font-control);
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure .awiw-v3-panel__segments button {
        min-height: var(--awiw-v3-configure-control-height);
        padding: 0 7px;
        font-size: var(--awiw-v3-font-action);
        line-height: 1.15;
        overflow-wrap: anywhere;
        text-overflow: clip;
        white-space: normal;
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure textarea {
        min-height: 48px;
        padding: 7px 8px;
        font-size: var(--awiw-v3-font-control);
        line-height: 1.35;
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure .awiw-v3-panel__toggle {
        min-height: var(--awiw-v3-control-height-compact);
        padding: 5px 7px;
        font-size: var(--awiw-v3-font-meta);
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure .awiw-v3-panel__preset-preview,
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure .awiw-v3-panel__notice {
        min-height: var(--awiw-v3-control-height-compact);
        padding: 6px 8px;
        font-size: var(--awiw-v3-font-meta);
        line-height: 1.35;
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure .awiw-v3-panel__actions {
        flex-wrap: wrap;
    }
    .awiw-v3-panel--integrated-configure .awiw-v3-panel__configure .awiw-v3-panel__actions button {
        min-height: var(--awiw-v3-control-height-compact);
        padding: 4px 8px;
        font-size: var(--awiw-v3-font-action);
        line-height: 1.15;
        overflow-wrap: anywhere;
        white-space: normal;
    }
    .awiw-v3-panel__notice {
        display: none;
        padding: 8px 9px;
        border: 1px solid color-mix(in srgb, var(--awiw-v3-accent) 18%, var(--awiw-v3-border-subtle));
        border-radius: 9px;
        color: var(--awiw-v3-muted);
        background: color-mix(in srgb, var(--awiw-v3-control) 82%, transparent);
        font-size: 8px;
        line-height: 1.45;
    }
    .awiw-v3-panel__notice[data-visible="true"] { display: block; }
    .awiw-v3-panel__notice[data-tone="success"] {
        border-color: color-mix(in srgb, var(--awiw-v3-success) 46%, var(--awiw-v3-border-base));
        color: var(--awiw-v3-success);
    }
    .awiw-v3-panel__notice[data-tone="warning"] {
        border-color: color-mix(in srgb, var(--awiw-v3-warning) 48%, var(--awiw-v3-border-base));
        color: var(--awiw-v3-warning);
    }
    .awiw-v3-panel__notice[data-tone="error"] {
        border-color: color-mix(in srgb, var(--awiw-v3-error) 50%, var(--awiw-v3-border-base));
        color: var(--awiw-v3-error);
    }
    .awiw-v3-panel__actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        min-width: 0;
        gap: 6px;
    }
    .awiw-v3-panel__actions button {
        min-height: 29px;
        padding: 5px 10px;
        color: var(--awiw-v3-muted);
        cursor: pointer;
        font-size: 8px;
        font-weight: 760;
    }
    .awiw-v3-panel__actions button[data-emphasis="primary"] {
        border-color: color-mix(in srgb, var(--awiw-v3-accent) 42%, var(--awiw-v3-border-base));
        color: var(--awiw-v3-text);
        background: var(--awiw-v3-accent-soft);
    }
    .awiw-v3-panel__actions button[data-emphasis="danger"] {
        border-color: color-mix(in srgb, var(--awiw-v3-error) 44%, var(--awiw-v3-border-base));
        color: var(--awiw-v3-error);
    }
    .awiw-v3-panel__footer {
        display: flex;
        align-items: center;
        gap: 7px;
        padding: 1px 1px 0;
        color: var(--awiw-v3-muted);
        font-size: 7px;
    }
    .awiw-v3-panel__footer strong {
        color: var(--awiw-v3-accent);
        font-weight: 800;
        letter-spacing: .06em;
    }

    /* Dome 2.0: the stable V3 layout owns geometry; these shared primitives own presentation. */
    [data-awiw-v3-theme-mode="awiw"] [data-testid="node-inner-wrapper"]:has(.awiw-v3-panel) {
        border-color: var(--awiw-v3-shell-outline) !important;
        background: var(--awiw-v3-shell-title) !important;
        box-shadow:
            0 7px 20px color-mix(in srgb, var(--awiw-v3-shell-title) 28%, transparent),
            inset 0 1px color-mix(in srgb, var(--awiw-v3-text) 7%, transparent);
    }
    [data-awiw-v3-theme-mode="awiw"] [data-testid="node-inner-wrapper"]:has(.awiw-v3-panel)
        [data-testid^="node-header-"] {
        border-bottom: 1px solid color-mix(in srgb, var(--awiw-v3-shell-outline) 60%, transparent);
        color: var(--awiw-v3-text) !important;
        background: linear-gradient(
            180deg,
            color-mix(in srgb, var(--awiw-v3-text) 4%, var(--awiw-v3-shell-title)),
            var(--awiw-v3-shell-title)
        ) !important;
    }
    [data-awiw-v3-theme-mode="awiw"] [data-testid="node-inner-wrapper"]:has(.awiw-v3-panel)
        [data-testid^="node-body-"] {
        color: var(--awiw-v3-text) !important;
        background: var(--awiw-v3-shell-body) !important;
    }
    [data-awiw-v3-theme-mode="awiw"] [data-testid="node-inner-wrapper"]:has(.awiw-v3-panel)
        [data-testid^="node-body-"] > :last-child {
        color: var(--awiw-v3-muted) !important;
    }
    [data-awiw-v3-theme-mode="awiw"] [data-testid="node-inner-wrapper"]:has(.awiw-v3-panel)
        [data-testid^="node-body-"] > :last-child > :first-child {
        color: var(--awiw-v3-muted) !important;
        background: var(--awiw-v3-surface-raised) !important;
        border: 1px solid var(--awiw-v3-border-subtle) !important;
        box-shadow: inset 0 1px color-mix(in srgb, var(--awiw-v3-text) 5%, transparent);
    }
    [data-awiw-v3-theme-mode="awiw"] [data-testid="node-inner-wrapper"]:has(.awiw-v3-panel)
        [data-testid^="node-body-"] > :last-child > :first-child > * {
        color: inherit !important;
        background: transparent !important;
    }

    [data-awiw-v3-theme-mode="awiw"] .awiw-v3-panel {
        background:
            radial-gradient(
                circle at 92% -18%,
                color-mix(in srgb, var(--awiw-v3-accent) 18%, transparent) 0%,
                transparent 43%
            ),
            linear-gradient(
                150deg,
                color-mix(in srgb, var(--awiw-v3-surface-raised) 88%, var(--awiw-v3-surface)) 0%,
                var(--awiw-v3-surface) 48%,
                var(--awiw-v3-shell-body) 100%
            );
        border-color: color-mix(
            in srgb,
            var(--awiw-v3-accent) 13%,
            var(--awiw-v3-shell-outline)
        );
        border-radius: 14px;
        box-shadow: var(--awiw-v3-shadow);
    }
    [data-awiw-v3-theme-mode="native"] .awiw-v3-panel {
        border-color: color-mix(in srgb, var(--awiw-v3-border-base) 78%, transparent);
        border-radius: 10px;
        background: transparent;
        box-shadow: none;
    }

    .awiw-v3-panel {
        font-size: var(--awiw-v3-font-body);
        line-height: 1.36;
        scrollbar-color: color-mix(in srgb, var(--awiw-v3-accent) 44%, transparent) transparent;
    }
    .awiw-v3-panel__content {
        padding: var(--awiw-v3-content-padding);
        gap: var(--awiw-v3-content-gap);
    }
    .awiw-v3-panel .awiw-dom-panel-header {
        min-height: 31px;
        margin: 0 0 1px;
        padding: 1px 2px 4px;
    }
    .awiw-v3-panel .awiw-dom-panel-header__title {
        color: var(--awiw-v3-text);
        font-size: var(--awiw-v3-font-title);
        font-weight: 780;
    }
    .awiw-v3-panel .awiw-dom-panel-header__subtitle {
        color: var(--awiw-v3-muted);
        font-size: var(--awiw-v3-font-subtitle);
    }
    .awiw-v3-panel .awiw-dom-panel-header__status {
        min-height: var(--awiw-v3-control-height-utility);
        border-color: color-mix(in srgb, var(--awiw-v3-accent) 48%, transparent);
        color: var(--awiw-v3-accent);
        background: color-mix(in srgb, var(--awiw-v3-accent) 12%, var(--awiw-v3-surface));
        box-shadow: inset 0 1px color-mix(in srgb, var(--awiw-v3-text) 7%, transparent);
    }

    .awiw-v3-panel__primary,
    .awiw-v3-panel__primary-fields,
    .awiw-v3-panel__fields {
        gap: var(--awiw-v3-field-gap);
    }
    .awiw-v3-panel__field {
        gap: 4px;
    }
    .awiw-v3-panel__label {
        color: var(--awiw-v3-muted);
        font-size: var(--awiw-v3-font-label);
        font-weight: 760;
        letter-spacing: .055em;
    }
    .awiw-v3-panel__hint {
        color: var(--awiw-v3-faint);
        font-size: var(--awiw-v3-font-meta);
    }
    .awiw-v3-panel :is(select, input, textarea, button) {
        border-color: var(--awiw-v3-border-control);
        border-radius: 7px;
        color: var(--awiw-v3-text);
        background: var(--awiw-v3-control);
        box-shadow: inset 0 1px color-mix(in srgb, var(--awiw-v3-text) 3%, transparent);
    }
    .awiw-v3-panel :is(select, input, textarea, button):not(:disabled):hover {
        border-color: var(--awiw-v3-border-strong);
        background: var(--awiw-v3-control-hover);
    }
    .awiw-v3-panel :is(select, input, textarea, button):focus-visible {
        border-color: var(--awiw-v3-accent);
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--awiw-v3-accent) 22%, transparent);
    }
    .awiw-v3-panel :is(select, input:not([type="checkbox"])) {
        height: var(--awiw-v3-control-height);
        padding: 0 9px;
        font-size: var(--awiw-v3-font-control);
    }
    .awiw-v3-panel textarea {
        min-height: 58px;
        padding: 8px 9px;
        font-size: var(--awiw-v3-font-control);
    }
    .awiw-v3-panel :is(select, input, textarea, button):disabled {
        border-color: var(--awiw-v3-disabled-border);
        color: var(--awiw-v3-disabled-text);
        background: var(--awiw-v3-disabled-surface);
        opacity: 1;
        cursor: default;
    }
    .awiw-v3-panel__field[data-readonly="true"] {
        opacity: 1;
    }
    .awiw-v3-panel__field[data-readonly="true"] :is(select, input, textarea, button),
    .awiw-v3-panel__field[data-readonly="true"] :is(select, input, textarea, button):disabled {
        border-color: var(--awiw-v3-readonly-border);
        color: var(--awiw-v3-readonly-text);
        background: var(--awiw-v3-readonly-surface);
        opacity: 1;
    }
    .awiw-v3-panel__field[data-readonly="true"] .awiw-v3-panel__label,
    .awiw-v3-panel__field[data-readonly="true"] .awiw-v3-panel__hint {
        color: var(--awiw-v3-readonly-text);
    }

    .awiw-v3-panel__segments {
        gap: 5px;
    }
    .awiw-v3-panel__segments button {
        min-height: var(--awiw-v3-control-height);
        color: var(--awiw-v3-muted);
        font-size: var(--awiw-v3-font-action);
        line-height: 1.15;
        overflow: visible;
        overflow-wrap: anywhere;
        text-overflow: clip;
        white-space: normal;
    }
    .awiw-v3-panel__segments button.is-active {
        border-color: color-mix(in srgb, var(--awiw-v3-accent) 72%, var(--awiw-v3-border-control));
        color: var(--awiw-v3-text);
        background: color-mix(in srgb, var(--awiw-v3-accent) 15%, var(--awiw-v3-selected));
        box-shadow:
            inset 0 -2px color-mix(in srgb, var(--awiw-v3-accent) 54%, transparent),
            inset 0 1px color-mix(in srgb, var(--awiw-v3-text) 6%, transparent);
    }
    .awiw-v3-panel__toggle {
        min-height: var(--awiw-v3-control-height);
        border-color: var(--awiw-v3-border-control);
        border-radius: 7px;
        color: var(--awiw-v3-text);
        background: var(--awiw-v3-control);
    }

    .awiw-v3-panel__overview {
        padding: 10px 11px 10px 12px;
        border-color: color-mix(in srgb, var(--awiw-v3-accent) 22%, var(--awiw-v3-border-base));
        border-radius: 10px;
        background:
            radial-gradient(
                circle at 100% 0%,
                color-mix(in srgb, var(--awiw-v3-accent) 11%, transparent),
                transparent 45%
            ),
            linear-gradient(
                145deg,
                var(--awiw-v3-surface-raised),
                color-mix(in srgb, var(--awiw-v3-surface-recessed) 42%, var(--awiw-v3-surface-raised))
            );
        box-shadow:
            inset 2px 0 var(--awiw-v3-accent),
            var(--awiw-v3-card-shadow);
        gap: 4px;
    }
    .awiw-v3-panel__eyebrow,
    .awiw-v3-panel__badge {
        font-size: var(--awiw-v3-font-meta);
        font-weight: 820;
        letter-spacing: .095em;
    }
    .awiw-v3-panel__overview-title {
        font-size: var(--awiw-v3-font-title);
        font-weight: 780;
        letter-spacing: -.01em;
    }
    .awiw-v3-panel__overview-meta {
        color: var(--awiw-v3-muted);
        font-size: var(--awiw-v3-font-meta);
        line-height: 1.35;
    }

    .awiw-v3-panel__configure > summary {
        min-height: 27px;
        padding: 0 9px;
        border: 1px solid color-mix(
            in srgb,
            var(--awiw-v3-accent) 14%,
            var(--awiw-v3-border-subtle)
        );
        border-radius: 8px;
        color: var(--awiw-v3-accent);
        background: color-mix(
            in srgb,
            var(--awiw-v3-surface-recessed) 58%,
            transparent
        );
        box-shadow: inset 0 1px color-mix(in srgb, var(--awiw-v3-text) 4%, transparent);
        font-size: 9px;
        font-weight: 620;
    }
    .awiw-v3-panel__configure > summary:hover {
        border-color: color-mix(
            in srgb,
            var(--awiw-v3-accent) 28%,
            var(--awiw-v3-border-base)
        );
        background: color-mix(
            in srgb,
            var(--awiw-v3-surface-raised) 78%,
            transparent
        );
    }
    .awiw-v3-panel__configure[open] > summary {
        margin-bottom: 5px;
        border-color: color-mix(
            in srgb,
            var(--awiw-v3-accent) 24%,
            var(--awiw-v3-border-subtle)
        );
    }
    .awiw-v3-panel__configure-body {
        padding-top: 0;
        gap: 8px;
    }
    .awiw-v3-panel__section {
        padding: 9px;
        border-color: var(--awiw-v3-border-subtle);
        border-radius: 10px;
        background: color-mix(in srgb, var(--awiw-v3-surface-raised) 94%, transparent);
        box-shadow: var(--awiw-v3-card-shadow);
        gap: 8px;
    }
    .awiw-v3-panel__section-title {
        color: var(--awiw-v3-accent);
        font-size: var(--awiw-v3-font-label);
        font-weight: 820;
        letter-spacing: .09em;
    }
    .awiw-v3-panel__section-note {
        color: var(--awiw-v3-faint);
        font-size: var(--awiw-v3-font-meta);
    }

    .awiw-v3-panel__notice {
        border-color: var(--awiw-v3-info-border);
        color: var(--awiw-v3-info);
        background: var(--awiw-v3-info-surface);
        font-size: var(--awiw-v3-font-meta);
    }
    .awiw-v3-panel__notice[data-tone="success"] {
        border-color: var(--awiw-v3-success-border);
        color: var(--awiw-v3-success);
        background: var(--awiw-v3-success-surface);
    }
    .awiw-v3-panel__notice[data-tone="warning"] {
        border-color: var(--awiw-v3-warning-border);
        color: var(--awiw-v3-warning);
        background: var(--awiw-v3-warning-surface);
    }
    .awiw-v3-panel__notice[data-tone="error"] {
        border-color: var(--awiw-v3-error-border);
        color: var(--awiw-v3-error);
        background: var(--awiw-v3-error-surface);
    }
    .awiw-v3-panel__actions button {
        min-height: var(--awiw-v3-control-height);
        font-size: var(--awiw-v3-font-action);
    }
    .awiw-v3-panel__actions button[data-emphasis="primary"] {
        border-color: color-mix(in srgb, var(--awiw-v3-accent) 62%, var(--awiw-v3-border-control));
        color: var(--awiw-v3-text);
        background: color-mix(in srgb, var(--awiw-v3-accent) 14%, var(--awiw-v3-control));
    }
    .awiw-v3-panel__actions button[data-emphasis="danger"] {
        border-color: var(--awiw-v3-error-border);
        color: var(--awiw-v3-error);
        background: var(--awiw-v3-error-surface);
    }
    /*
     * Ordinary text actions share one compact grammar across V3 panels.
     * Icon-only, segmented and explicitly dense controls intentionally do not
     * opt in.  Labels remain whole at narrow widths; surrounding rows decide
     * whether to shrink their content or wrap.
     */
    .awiw-v3-panel button.awiw-v3-panel__action--utility {
        display: inline-flex;
        flex: 0 0 auto;
        align-items: center;
        justify-content: center;
        width: auto;
        min-width: max-content;
        height: var(--awiw-v3-control-height-utility);
        min-height: var(--awiw-v3-control-height-utility);
        padding: 0 8px;
        overflow: visible;
        color: var(--awiw-v3-muted);
        background: var(--awiw-v3-control);
        font-family: inherit;
        font-size: var(--awiw-v3-font-action);
        font-weight: 760;
        line-height: 1;
        letter-spacing: .035em;
        text-align: center;
        text-overflow: clip;
        text-transform: uppercase;
        white-space: nowrap;
        overflow-wrap: normal;
        cursor: pointer;
    }
    .awiw-v3-panel button.awiw-v3-panel__action--utility:disabled {
        border-color: var(--awiw-v3-disabled-border);
        color: var(--awiw-v3-disabled-text);
        background: var(--awiw-v3-disabled-surface);
        opacity: 1;
        cursor: default;
    }
    .awiw-v3-panel__footer {
        display: none;
    }
`;


const v3PanelControllerByNode = new WeakMap();


function setCustomProperty(target, name, value) {
    if (typeof target?.style?.setProperty === "function") {
        target.style.setProperty(name, value);
    } else if (target?.style) {
        target.style[name] = value;
    }
}


function isV3ScrollRegion(target) {
    if (!target || typeof target !== "object") return false;
    if (String(target.tagName ?? "").toLowerCase() === "textarea") return true;
    if (target.classList?.contains?.("awiw-v3-scroll-region")) return true;
    return Object.prototype.hasOwnProperty.call(
        target.dataset ?? {},
        "awiwV3ScrollRegion",
    );
}


function v3ScrollRegionForTarget(target, root) {
    let current = target;
    while (current) {
        if (isV3ScrollRegion(current)) return current;
        if (current === root) break;
        current = current.parentElement ?? current.parentNode ?? null;
    }
    return null;
}


function removeCustomProperty(target, name) {
    if (typeof target?.style?.removeProperty === "function") {
        target.style.removeProperty(name);
    } else if (target?.style) {
        delete target.style[name];
    }
}


function normalizedDescriptor(field) {
    return typeof field === "string" ? { name: field } : { ...(field ?? {}) };
}


function humanLabel(value) {
    const text = String(value ?? "").replaceAll("_", " ").trim();
    return text.replace(/\b\w/gu, (letter) => letter.toUpperCase());
}


function widgetValues(widget, descriptor, values = null, node = null) {
    const configured = typeof descriptor.values === "function"
        ? safeCall(descriptor.values, widget, values, node)
        : descriptor.values;
    const source = configured ?? widget?.options?.values;
    if (typeof source === "function") {
        try { return Array.from(source(widget) ?? []); } catch { return []; }
    }
    return Array.isArray(source) ? [...source] : [];
}


function widgetOptionLabel(widget, value, descriptor = {}, values = null, node = null) {
    const configured = descriptor.optionLabel;
    if (typeof configured === "function") {
        const label = safeCall(configured, value, widget, values, node);
        if (label !== undefined && label !== null) return String(label);
    } else if (configured instanceof Map && configured.has(value)) {
        return String(configured.get(value));
    } else if (configured && typeof configured === "object") {
        const key = String(value ?? "");
        if (Object.prototype.hasOwnProperty.call(configured, key)) {
            return String(configured[key]);
        }
    }
    if (typeof value === "boolean") return value ? "ON" : "OFF";
    try {
        return String(widget?.options?.getOptionLabel?.(value) ?? value ?? "");
    } catch {
        return String(value ?? "");
    }
}


function normalizedNumberValue(rawValue, widget, descriptor = {}) {
    let value = Number(rawValue);
    if (!Number.isFinite(value)) return null;
    const options = widget?.options ?? {};
    const integer = descriptor.integer === true
        || String(widget?.type ?? "").toUpperCase() === "INT";
    if (integer) value = Math.round(value);
    const minimum = Number(descriptor.min ?? options.min);
    const maximum = Number(descriptor.max ?? options.max);
    if (Number.isFinite(minimum)) value = Math.max(minimum, value);
    if (Number.isFinite(maximum)) value = Math.min(maximum, value);
    return value;
}


function basename(value) {
    const parts = String(value ?? "").split(/[\\/]/u).filter(Boolean);
    return parts.at(-1) ?? "";
}


function controlKind(widget, descriptor) {
    if (descriptor.kind) return descriptor.kind;
    if (typeof widget?.value === "boolean") return "toggle";
    if (widgetValues(widget, descriptor).length > 0) return "select";
    if (typeof widget?.value === "number") return "number";
    return descriptor.multiline ? "textarea" : "text";
}


function nativeWidgetMap(node) {
    return new Map(
        (Array.isArray(node?.widgets) ? node.widgets : [])
            .filter((widget) => widget?.name && widget.name !== V3_PANEL_WIDGET_NAME)
            .map((widget) => [widget.name, widget]),
    );
}


function safeCall(callback, ...args) {
    if (typeof callback !== "function") return undefined;
    try { return callback(...args); } catch { return undefined; }
}


function logicalV3PanelContentHeight(content) {
    const metrics = [
        content?.scrollHeight,
        content?.offsetHeight,
        content?.clientHeight,
    ].map((value) => Math.ceil(Number(value)));
    return Math.max(
        0,
        ...metrics.filter((value) => Number.isFinite(value) && value > 0),
    );
}


export function getV3PanelController(node) {
    return v3PanelControllerByNode.get(node) ?? null;
}


export function createV3PanelSection({
    title = "Settings",
    note = "",
    className = "",
    columns = 2,
    noteLayout = "inline",
} = {}) {
    const root = element(
        "section",
        `awiw-v3-panel__section${className ? ` ${className}` : ""}`,
    );
    const head = element("div", "awiw-v3-panel__section-head");
    const titleElement = element("div", "awiw-v3-panel__section-title", title);
    const noteElement = element("div", "awiw-v3-panel__section-note", note);
    const body = element("div", "awiw-v3-panel__fields");
    root.dataset.awiwV3NoteLayout = noteLayout === "stacked" ? "stacked" : "inline";
    const normalizedColumns = Math.max(1, Math.min(6, Number.parseInt(columns, 10) || 2));
    body.dataset.awiwV3Columns = String(normalizedColumns);
    head.append(titleElement, noteElement);
    root.append(head, body);
    return { root, head, title: titleElement, note: noteElement, body };
}


export function createV3PanelNotice() {
    const root = element("div", "awiw-v3-panel__notice");
    const controller = {
        root,
        clear() {
            root.dataset.visible = "false";
            root.dataset.tone = "";
            setElementText(root, "");
        },
        set(message, tone = "info") {
            const text = String(message ?? "").trim();
            if (!text) {
                controller.clear();
                return false;
            }
            root.dataset.visible = "true";
            root.dataset.tone = String(tone ?? "info");
            setElementText(root, text);
            return true;
        },
    };
    controller.clear();
    return controller;
}


export function createV3PanelActions() {
    const root = element("div", "awiw-v3-panel__actions");
    const buttons = new Map();
    return {
        root,
        buttons,
        add(name, label, callback, { emphasis = "", title = "" } = {}) {
            const button = element("button", "", label);
            button.type = "button";
            button.dataset.action = String(name);
            button.dataset.emphasis = String(emphasis);
            if (title) button.title = String(title);
            button.addEventListener("click", (event) => {
                if (!button.disabled) callback?.(event, button);
            });
            root.append(button);
            buttons.set(String(name), button);
            return button;
        },
    };
}


export function refreshV3PanelLifecycle(target, {
    reason = "lifecycle-refresh",
} = {}) {
    const controller = v3PanelControllerByNode.get(target)
        ?? (target?.layout ? target : null);
    if (!controller || controller.disposed) return null;
    const node = controller.domWidget?.node;
    if (!node || v3PanelControllerByNode.get(node) !== controller) return null;

    // loadedGraphNode can replace both properties and renderer geometry after
    // a feature module has retained its controller in node-local state. Refresh
    // that controller in place so its feature hooks and DOM ownership survive.
    controller.layout.restoreFromProperties();
    const storedConfigureOpen = node.properties?.[V3_PANEL_CONFIGURE_OPEN_PROPERTY];
    if (typeof storedConfigureOpen === "boolean") {
        if (storedConfigureOpen) {
            // Rebuild the additive baseline from the compact DOM even when a
            // workflow-tab refresh arrives while Configure is already open.
            controller.details.open = false;
            controller.layout.setView("compact");
            controller.layout.fitNow("lifecycle-compact-baseline");
            controller.layout.prepareView("configure");
            controller.details.open = true;
            controller.layout.setView("configure");
        } else {
            controller.details.open = false;
            controller.layout.setView("compact");
        }
    }
    controller.sync();
    controller.layout.fitNow(reason);
    return controller;
}


export function mountV3Panel({
    node,
    canvas = null,
    title,
    subtitle = "",
    status = "READY",
    identity = "generic",
    accentVariable = null,
    widthClass = "standard",
    minimumWidth = undefined,
    primaryFields = [],
    primaryActions = [],
    compactBlocks = [],
    sections = [],
    overview = null,
    configureLabel = "configure",
    configurePresentation = V3_PANEL_CONFIGURE_PRESENTATIONS.CARDS,
    initialOpen = false,
    footer = "",
    isManualResizeActive = null,
    viewRelations = null,
} = {}) {
    if (!node || typeof node !== "object") return null;
    const existing = v3PanelControllerByNode.get(node);
    if (existing && !existing.disposed) {
        if (!Array.isArray(node.widgets) || node.widgets.includes(existing.domWidget)) {
            return refreshV3PanelLifecycle(existing);
        }
        existing.dispose();
    }
    const documentRef = globalThis.document;
    if (typeof documentRef?.createElement !== "function") return null;
    if (typeof node.addDOMWidget !== "function") return null;

    installStyleOnce(V3_PANEL_STYLE_ID, V3_PANEL_CSS);
    const widgets = nativeWidgetMap(node);
    const manualResizePredicate = isManualResizeActive ?? ((candidate) => (
        canvas?.resizing_node === candidate
        || canvas?.resizingNode === candidate
    ));
    const nativeWidgets = [...widgets.values()];
    const identityMetadata = resolveV3PanelIdentity(identity);
    const root = element("div", "awiw-v3-panel");
    // Nodes 2.0 forwards wheel events to LiteGraph during the TransformPane
    // capture phase.  Bubble-phase stopPropagation is therefore too late to
    // preserve native textarea/list scrolling.  This is ComfyUI's official
    // focused-widget opt-out contract; when focus is inside the panel, wheel
    // default actions reach the DOM instead of being converted to canvas zoom.
    root.dataset.captureWheel = "true";
    const normalizedConfigurePresentation = configurePresentation === V3_PANEL_CONFIGURE_PRESENTATIONS.INTEGRATED
        ? V3_PANEL_CONFIGURE_PRESENTATIONS.INTEGRATED
        : V3_PANEL_CONFIGURE_PRESENTATIONS.CARDS;
    root.dataset.awiwV3ConfigurePresentation = normalizedConfigurePresentation;
    if (normalizedConfigurePresentation === V3_PANEL_CONFIGURE_PRESENTATIONS.INTEGRATED) {
        root.classList.add(V3_PANEL_INTEGRATED_CONFIGURE_CLASS);
    }
    root.dataset.awiwV3Identity = identityMetadata.key;
    setCustomProperty(
        root,
        "--awiw-v3-accent",
        `var(${accentVariable ?? identityMetadata.accentVariable})`,
    );
    const content = element("div", "awiw-v3-panel__content");
    root.append(content);
    const header = createDOMPanelHeader({
        title,
        subtitle,
        icon: identityMetadata.iconKey,
        iconResolver: createDOMPanelHeaderIcon,
        status,
        accentVariable: "--awiw-v3-accent",
    });
    content.append(header.root);

    const controls = new Map();
    let syncing = false;
    let disposed = false;
    let layout = null;
    let domWidget = null;
    let bridge = null;
    let previousOnWidgetChanged = null;
    let onWidgetChangedWrapper = null;
    let previousOnRemoved = null;
    let onRemovedWrapper = null;
    let previousDOMWidgetOnRemove = null;
    let domWidgetOnRemoveWrapper = null;
    let handleDetailsToggle = null;
    let handleConfigureIntent = null;
    let handleScrollWheel = null;
    const wrappedCallbacks = new Map();
    const syncHooks = new Set();
    const disposeHooks = new Set();
    const sectionEntries = [];
    const primaryActionEntries = [];
    const compactBlockEntries = [];
    const flexibleRegions = new Map();

    const updateFlexibleLayoutState = (reason = "flex-region-change") => {
        root.dataset ??= {};
        if (flexibleRegions.size > 0) {
            root.dataset.awiwV3FlexLayout = "true";
        } else {
            delete root.dataset.awiwV3FlexLayout;
        }
        if (!disposed) layout?.invalidate(reason);
    };

    const registerFlexibleRegion = (region, options = {}) => {
        if (
            disposed
            || !region
            || !Array.from(content.children ?? []).includes(region)
        ) return () => false;

        const normalizedOptions = Number.isFinite(Number(options))
            ? { grow: Number(options) }
            : (options ?? {});
        const requestedGrow = Number(normalizedOptions.grow);
        const grow = Number.isFinite(requestedGrow) && requestedGrow > 0
            ? requestedGrow
            : 1;
        const existingEntry = flexibleRegions.get(region);
        if (existingEntry) {
            existingEntry.grow = grow;
            setCustomProperty(region, "--awiw-v3-flex-grow", String(grow));
            layout?.invalidate("flex-region-update");
            return existingEntry.unregister;
        }

        region.dataset ??= {};
        region.dataset.awiwV3FlexRegion = "true";
        setCustomProperty(region, "--awiw-v3-flex-grow", String(grow));
        const entry = {
            grow,
            region,
            unregister: null,
        };
        entry.unregister = () => {
            if (flexibleRegions.get(region) !== entry) return false;
            flexibleRegions.delete(region);
            delete region.dataset?.awiwV3FlexRegion;
            removeCustomProperty(region, "--awiw-v3-flex-grow");
            updateFlexibleLayoutState("flex-region-unregister");
            return true;
        };
        flexibleRegions.set(region, entry);
        updateFlexibleLayoutState("flex-region-register");
        return entry.unregister;
    };

    const measurePanelContentHeight = (candidate, { root: layoutRoot = root } = {}) => {
        const fallback = logicalV3PanelContentHeight(candidate);
        if (flexibleRegions.size === 0) return fallback;
        return measureDOMPanelIntrinsicHeight(layoutRoot ?? root, {
            fallback,
            overflowElements: [...flexibleRegions.keys()],
        });
    };

    const clearFlexibleRegions = () => {
        for (const entry of [...flexibleRegions.values()]) entry.unregister();
    };

    const valuesSnapshot = () => Object.fromEntries(
        [...widgets].map(([name, widget]) => [name, widget?.value]),
    );

    const writeWidget = (name, value) => {
        const widget = widgets.get(name);
        if (!widget || disposed) return false;
        const previous = widget.value;
        if (!setNativeWidgetValue(widget, value, { node, canvas })) {
            controller.sync();
            return false;
        }
        node.onWidgetChanged?.(name, value, previous, widget);
        node.setDirtyCanvas?.(true, true);
        controller.sync();
        return true;
    };

    // Most V3 controls are a direct view of a native widget.  A few editors,
    // however, need a real draft boundary: changing the form must not mutate
    // the serialized execution value until the user explicitly commits it.
    // Descriptors can opt into that behaviour without forking the shared panel
    // by providing readValue/writeValue adapters.
    const readControlValue = (descriptor, widget, values = valuesSnapshot()) => {
        if (typeof descriptor?.readValue === "function") {
            return safeCall(descriptor.readValue, values, node, widget, controller);
        }
        return widget?.value;
    };

    const writeControlValue = (descriptor, widget, value) => {
        if (disposed) return false;
        if (typeof descriptor?.writeValue !== "function") {
            return writeWidget(descriptor.name, value);
        }
        const previous = readControlValue(descriptor, widget);
        const result = safeCall(
            descriptor.writeValue,
            value,
            valuesSnapshot(),
            controller,
            node,
            widget,
            previous,
        );
        controller.sync();
        return result !== false;
    };

    const createControl = (field) => {
        const descriptor = normalizedDescriptor(field);
        const widget = widgets.get(descriptor.name);
        if (!widget) return null;
        const wrapper = element(
            "label",
            `awiw-v3-panel__field${descriptor.wide === false ? "" : " awiw-v3-panel__field--wide"}`,
        );
        wrapper.dataset ??= {};
        wrapper.dataset.awiwV3Field = String(descriptor.name);
        const columnSpan = Number.parseInt(descriptor.span, 10);
        if ([2, 3, 4, 6].includes(columnSpan)) {
            wrapper.dataset.awiwV3ColumnSpan = String(columnSpan);
        }
        for (const className of String(descriptor.className ?? "").split(/\s+/u).filter(Boolean)) {
            wrapper.classList.add(className);
        }
        const labelRow = element("span", "awiw-v3-panel__label-row");
        const label = element(
            "span",
            "awiw-v3-panel__label",
            descriptor.label ?? humanLabel(descriptor.name),
        );
        const hint = element("span", "awiw-v3-panel__hint", descriptor.hint ?? "");
        labelRow.append(label, hint);
        if (descriptor.hideLabel) {
            wrapper.classList.add("awiw-v3-panel__field--label-hidden");
        } else {
            wrapper.append(labelRow);
        }
        const kind = controlKind(widget, descriptor);
        let control = null;
        let syncControl = () => {};

        if (kind === "segmented") {
            control = element("span", "awiw-v3-panel__segments");
            syncControl = (values) => {
                let options = widgetValues(widget, descriptor, values, node);
                const currentValue = readControlValue(descriptor, widget, values);
                if (!options.length && typeof currentValue === "boolean") {
                    options = [false, true];
                }
                control.replaceChildren();
                for (const value of options) {
                    const button = element(
                        "button",
                        "",
                        widgetOptionLabel(widget, value, descriptor, values, node),
                    );
                    button.type = "button";
                    if (Object.is(value, currentValue) || String(value) === String(currentValue)) {
                        button.className = "is-active";
                    }
                    button.addEventListener(
                        "click",
                        () => writeControlValue(descriptor, widget, value),
                    );
                    control.append(button);
                }
            };
        } else if (kind === "select") {
            control = element("select");
            syncControl = (values) => {
                const options = widgetValues(widget, descriptor, values, node);
                const currentValue = readControlValue(descriptor, widget, values);
                control._awiwValues = options;
                control.replaceChildren();
                let selected = -1;
                options.forEach((value, index) => {
                    const option = element(
                        "option",
                        "",
                        widgetOptionLabel(widget, value, descriptor, values, node),
                    );
                    option.value = String(index);
                    if (Object.is(value, currentValue) || String(value) === String(currentValue)) {
                        selected = index;
                    }
                    control.append(option);
                });
                if (selected < 0 && currentValue !== undefined && currentValue !== null) {
                    const option = element("option", "", widgetOptionLabel(widget, currentValue));
                    option.value = String(options.length);
                    options.push(currentValue);
                    control.append(option);
                    selected = options.length - 1;
                }
                control.value = selected >= 0 ? String(selected) : "";
            };
            control.addEventListener("change", () => {
                const index = Number.parseInt(control.value, 10);
                const value = control._awiwValues?.[index];
                if (index >= 0) writeControlValue(descriptor, widget, value);
            });
        } else if (kind === "toggle") {
            control = element("span", "awiw-v3-panel__toggle");
            const copy = element("span", "", descriptor.toggleLabel ?? "Enabled");
            const input = element("input");
            input.type = "checkbox";
            input.addEventListener(
                "change",
                () => writeControlValue(descriptor, widget, input.checked),
            );
            control.append(copy, input);
            syncControl = (values) => {
                input.checked = Boolean(readControlValue(descriptor, widget, values));
            };
        } else if (kind === "compact-toggle") {
            control = element("button", "awiw-v3-panel__compact-toggle");
            control.type = "button";
            const copy = element(
                "span",
                "awiw-v3-panel__compact-toggle-label",
                descriptor.toggleLabel ?? descriptor.label ?? humanLabel(descriptor.name),
            );
            const state = element("span", "awiw-v3-panel__compact-toggle-state");
            control.append(copy, state);
            control.addEventListener("click", () => {
                if (control.disabled) return;
                const current = Boolean(readControlValue(
                    descriptor,
                    widget,
                    valuesSnapshot(),
                ));
                writeControlValue(descriptor, widget, !current);
            });
            syncControl = (values) => {
                const current = Boolean(readControlValue(descriptor, widget, values));
                setElementText(
                    copy,
                    descriptor.toggleLabel ?? descriptor.label ?? humanLabel(descriptor.name),
                );
                setElementText(state, current ? "ON" : "OFF");
                control.setAttribute?.("aria-pressed", String(current));
            };
        } else {
            control = element(kind === "textarea" ? "textarea" : "input");
            if (kind !== "textarea") control.type = kind === "number" ? "number" : "text";
            if (kind === "number") {
                for (const key of ["min", "max", "step"]) {
                    const option = descriptor[key] ?? widget.options?.[key];
                    if (Number.isFinite(Number(option))) {
                        control[key] = String(option);
                    }
                }
            }
            const commitControlValue = () => {
                const value = kind === "number"
                    ? normalizedNumberValue(control.value, widget, descriptor)
                    : control.value;
                if (kind !== "number" || value !== null) {
                    writeControlValue(descriptor, widget, value);
                }
            };
            control.addEventListener(
                descriptor.commitOnInput === true ? "input" : "change",
                commitControlValue,
            );
            syncControl = (values) => {
                control.value = String(readControlValue(descriptor, widget, values) ?? "");
            };
        }

        wrapper.append(control);
        if (descriptor.hideLabel) {
            control.setAttribute?.(
                "aria-label",
                String(descriptor.label ?? humanLabel(descriptor.name)),
            );
        }
        controls.set(descriptor.name, {
            control,
            descriptor,
            hint,
            label,
            sync: syncControl,
            widget,
            wrapper,
        });
        return wrapper;
    };

    const primary = element("div", "awiw-v3-panel__primary");
    const primaryFieldsRoot = element("div", "awiw-v3-panel__primary-fields");
    for (const field of primaryFields) {
        const control = createControl(field);
        if (control) primaryFieldsRoot.append(control);
    }
    if (primaryFieldsRoot.children.length) primary.append(primaryFieldsRoot);
    const primaryActionsRoot = element("div", "awiw-v3-panel__primary-actions");
    for (const definition of primaryActions) {
        const descriptor = normalizedDescriptor(definition);
        if (!descriptor.name) continue;
        const button = element("button");
        button.type = "button";
        button.dataset.action = String(descriptor.name);
        if (descriptor.icon) {
            try { button.append(createDOMPanelHeaderIcon(descriptor.icon)); } catch { /* optional icon */ }
        }
        if (descriptor.showLabel) {
            button.append(element("span", "", String(descriptor.label ?? humanLabel(descriptor.name))));
        }
        button.addEventListener("click", (event) => {
            if (button.disabled || disposed) return;
            safeCall(descriptor.onClick, event, controller, button, valuesSnapshot(), node);
        });
        primaryActionsRoot.append(button);
        primaryActionEntries.push({ button, descriptor });
    }
    if (primaryActionsRoot.children.length) {
        primary.append(primaryActionsRoot);
    } else if (primaryFieldsRoot.children.length) {
        primary.classList.add("awiw-v3-panel__primary--fields-only");
    }
    if (primary.children.length) content.append(primary);

    const hasOverview = typeof overview === "function";
    const overviewRoot = element("section", "awiw-v3-panel__overview");
    const overviewHead = element("div", "awiw-v3-panel__overview-head");
    const overviewEyebrow = element("div", "awiw-v3-panel__eyebrow");
    const overviewBadge = element("div", "awiw-v3-panel__badge");
    const overviewTitle = element("div", "awiw-v3-panel__overview-title");
    const overviewMeta = element("div", "awiw-v3-panel__overview-meta");
    overviewHead.append(overviewEyebrow, overviewBadge);
    overviewRoot.append(overviewHead, overviewTitle, overviewMeta);
    if (hasOverview) content.append(overviewRoot);
    else overviewRoot.hidden = true;

    for (const definition of compactBlocks) {
        const descriptor = typeof definition === "function"
            ? { create: definition }
            : { ...(definition ?? {}) };
        const created = descriptor.root
            ?? safeCall(descriptor.create, { element, node, widgets });
        const block = created?.root ?? created;
        if (!block) continue;
        content.append(block);
        const flexOptions = created?.flex ?? descriptor.flex;
        if (flexOptions) {
            registerFlexibleRegion(
                block,
                flexOptions === true ? {} : flexOptions,
            );
        }
        compactBlockEntries.push({
            descriptor,
            root: block,
            sync: created?.sync ?? descriptor.sync,
        });
    }

    const details = element("details", "awiw-v3-panel__configure");
    const storedConfigureOpen = node.properties?.[V3_PANEL_CONFIGURE_OPEN_PROPERTY];
    const requestedConfigureOpen = typeof storedConfigureOpen === "boolean"
        ? storedConfigureOpen
        : Boolean(initialOpen);
    // Establish the compact geometry before restoring an open disclosure. The
    // additive layout needs that baseline to preserve flexible/manual regions.
    details.open = false;
    const summary = element("summary");
    const configureBody = element("div", "awiw-v3-panel__configure-body");
    details.append(summary, configureBody);
    content.append(details);

    for (const sectionDefinition of sections) {
        const section = createV3PanelSection({
            title: sectionDefinition.title,
            note: sectionDefinition.note,
            className: sectionDefinition.className,
            columns: sectionDefinition.columns,
            noteLayout: sectionDefinition.noteLayout,
        });
        for (const field of sectionDefinition.fields ?? []) {
            const control = createControl(field);
            if (control) section.body.append(control);
        }
        if (section.body.children.length) {
            configureBody.append(section.root);
            sectionEntries.push({ definition: sectionDefinition, ...section });
        }
    }

    const footerRoot = footer ? element("div", "awiw-v3-panel__footer") : null;
    if (footerRoot) {
        footerRoot.append(element("strong", "", "V3"), element("span", "", footer));
        content.append(footerRoot);
    }

    const controller = {
        root,
        content,
        details,
        header,
        controls,
        widgets,
        configureBody,
        primary,
        primaryFieldsRoot,
        primaryActionsRoot,
        compactBlocks: compactBlockEntries,
        overviewRoot,
        footerRoot,
        identity: identityMetadata,
        configurePresentation: normalizedConfigurePresentation,
        get layout() { return layout; },
        get domWidget() { return domWidget; },
        get disposed() { return disposed; },
        values() { return valuesSnapshot(); },
        readWidget(name) { return widgets.get(name)?.value; },
        writeWidget,
        readControl(name) {
            const entry = controls.get(name);
            return entry
                ? readControlValue(entry.descriptor, entry.widget)
                : undefined;
        },
        writeControl(name, value) {
            const entry = controls.get(name);
            return entry
                ? writeControlValue(entry.descriptor, entry.widget, value)
                : false;
        },
        appendConfigure(...items) {
            configureBody.append(...items.filter(Boolean));
            layout?.invalidate("configure-append");
        },
        registerFlexibleRegion(region, options = {}) {
            return registerFlexibleRegion(region, options);
        },
        unregisterFlexibleRegion(region) {
            return flexibleRegions.get(region)?.unregister() ?? false;
        },
        addSyncHook(callback, { immediate = true } = {}) {
            if (typeof callback !== "function" || disposed) return () => {};
            syncHooks.add(callback);
            if (immediate) safeCall(callback, valuesSnapshot(), controller);
            return () => syncHooks.delete(callback);
        },
        addDisposeHook(callback) {
            if (typeof callback !== "function" || disposed) return () => {};
            disposeHooks.add(callback);
            return () => disposeHooks.delete(callback);
        },
        sync() {
            if (disposed || syncing) return false;
            syncing = true;
            try {
                const values = valuesSnapshot();
                for (const entry of controls.values()) {
                    const visible = typeof entry.descriptor.visible === "function"
                        ? Boolean(safeCall(entry.descriptor.visible, values, node))
                        : entry.descriptor.visible !== false;
                    entry.wrapper.hidden = !visible;
                    const label = typeof entry.descriptor.label === "function"
                        ? safeCall(entry.descriptor.label, values, node, entry.widget)
                        : entry.descriptor.label;
                    const hint = typeof entry.descriptor.hint === "function"
                        ? safeCall(entry.descriptor.hint, values, node, entry.widget)
                        : entry.descriptor.hint;
                    setElementText(entry.label, label ?? humanLabel(entry.descriptor.name));
                    setElementText(entry.hint, hint ?? "");
                    if (entry.descriptor.hideLabel) {
                        entry.control.setAttribute?.(
                            "aria-label",
                            String(label ?? humanLabel(entry.descriptor.name)),
                        );
                    }
                    entry.sync(values);
                    const descriptorDisabled = typeof entry.descriptor.disabled === "function"
                        ? Boolean(safeCall(entry.descriptor.disabled, values, node, entry.widget))
                        : Boolean(entry.descriptor.disabled);
                    const descriptorReadonly = typeof entry.descriptor.readonly === "function"
                        ? Boolean(safeCall(entry.descriptor.readonly, values, node, entry.widget))
                        : Boolean(entry.descriptor.readonly);
                    const disabled = entry.widget.disabled === true
                        || entry.widget.options?.disabled === true
                        || descriptorDisabled
                        || descriptorReadonly;
                    entry.wrapper.dataset.readonly = String(descriptorReadonly);
                    if ("disabled" in entry.control) entry.control.disabled = disabled;
                    if ("readOnly" in entry.control) entry.control.readOnly = descriptorReadonly;
                    for (const child of entry.control.children ?? []) {
                        if (child && "disabled" in child) child.disabled = disabled;
                        if (child && "readOnly" in child) child.readOnly = descriptorReadonly;
                    }
                }
                for (const entry of sectionEntries) {
                    entry.root.hidden = typeof entry.definition.visible === "function"
                        ? !Boolean(safeCall(entry.definition.visible, values, node))
                        : entry.definition.visible === false;
                }
                for (const entry of primaryActionEntries) {
                    const { button, descriptor } = entry;
                    const actionLabel = typeof descriptor.label === "function"
                        ? safeCall(descriptor.label, values, node)
                        : descriptor.label;
                    const actionTitle = typeof descriptor.title === "function"
                        ? safeCall(descriptor.title, values, node)
                        : descriptor.title;
                    const active = typeof descriptor.active === "function"
                        ? Boolean(safeCall(descriptor.active, values, node))
                        : Boolean(descriptor.active);
                    const disabled = typeof descriptor.disabled === "function"
                        ? Boolean(safeCall(descriptor.disabled, values, node))
                        : Boolean(descriptor.disabled);
                    const visible = typeof descriptor.visible === "function"
                        ? Boolean(safeCall(descriptor.visible, values, node))
                        : descriptor.visible !== false;
                    const accessibleLabel = String(actionLabel ?? humanLabel(descriptor.name));
                    button.hidden = !visible;
                    button.disabled = disabled;
                    button.classList.toggle("is-active", active);
                    button.setAttribute?.("aria-pressed", String(active));
                    button.setAttribute?.("aria-label", accessibleLabel);
                    button.title = String(actionTitle ?? accessibleLabel);
                }
                if (hasOverview) {
                    const dashboard = safeCall(overview, values, {
                        basename,
                        node,
                        widgets,
                    }) ?? {};
                    setElementText(overviewEyebrow, dashboard.eyebrow ?? "STATUS");
                    setElementText(overviewBadge, dashboard.badge ?? "");
                    setElementText(overviewTitle, dashboard.title ?? title ?? "");
                    overviewMeta.replaceChildren(
                        ...(Array.isArray(dashboard.meta) ? dashboard.meta : [])
                            .filter((value) => value !== null && value !== undefined && value !== "")
                            .map((value) => element("span", "", String(value))),
                    );
                }
                for (const entry of compactBlockEntries) {
                    const visible = typeof entry.descriptor.visible === "function"
                        ? Boolean(safeCall(entry.descriptor.visible, values, node))
                        : entry.descriptor.visible !== false;
                    entry.root.hidden = !visible;
                    safeCall(entry.sync, values, controller, entry.root, node);
                }
                const label = typeof configureLabel === "function"
                    ? safeCall(configureLabel, values, node)
                    : configureLabel;
                setElementText(summary, label ?? "configure");
                if (typeof status === "function") {
                    header.setStatus(safeCall(status, values, node) ?? "");
                }
                for (const hook of [...syncHooks]) safeCall(hook, values, controller);
            } finally {
                syncing = false;
            }
            layout?.invalidate("widget-sync");
            return true;
        },
        dispose({ invokeDOMWidgetRemove = true } = {}) {
            if (disposed) return;
            disposed = true;
            for (const hook of [...disposeHooks]) safeCall(hook, controller);
            disposeHooks.clear();
            syncHooks.clear();
            clearFlexibleRegions();
            layout?.dispose();
            bridge?.teardown();
            for (const [widget, previous] of wrappedCallbacks) {
                if (widget.callback === previous.wrapper) widget.callback = previous.callback;
            }
            wrappedCallbacks.clear();
            if (node.onWidgetChanged === onWidgetChangedWrapper) {
                node.onWidgetChanged = previousOnWidgetChanged;
            }
            if (node.onRemoved === onRemovedWrapper) {
                node.onRemoved = previousOnRemoved;
            }
            if (domWidget?.onRemove === domWidgetOnRemoveWrapper) {
                domWidget.onRemove = previousDOMWidgetOnRemove;
            }
            if (handleDetailsToggle) {
                details.removeEventListener?.("toggle", handleDetailsToggle);
                handleDetailsToggle = null;
            }
            if (handleConfigureIntent) {
                summary.removeEventListener?.("pointerdown", handleConfigureIntent, true);
                summary.removeEventListener?.("click", handleConfigureIntent, true);
                summary.removeEventListener?.("keydown", handleConfigureIntent, true);
                handleConfigureIntent = null;
            }
            if (handleScrollWheel) {
                root.removeEventListener?.("wheel", handleScrollWheel);
                handleScrollWheel = null;
            }
            const domWidgetIndex = Array.isArray(node.widgets)
                ? node.widgets.indexOf(domWidget)
                : -1;
            if (domWidgetIndex >= 0) node.widgets.splice(domWidgetIndex, 1);
            if (invokeDOMWidgetRemove) {
                safeCall(previousDOMWidgetOnRemove?.bind(domWidget));
            }
            root.remove?.();
            if (v3PanelControllerByNode.get(node) === controller) {
                v3PanelControllerByNode.delete(node);
            }
        },
    };

    try {
        domWidget = node.addDOMWidget(
            V3_PANEL_WIDGET_NAME,
            V3_PANEL_WIDGET_TYPE,
            root,
            createDOMPanelOptions(() => 1),
        );
    } catch {
        clearFlexibleRegions();
        return null;
    }
    if (!domWidget) {
        clearFlexibleRegions();
        return null;
    }
    try { domWidget.element ??= root; } catch { /* host widget owns element */ }
    try { domWidget.node ??= node; } catch { /* host widget owns node */ }

    layout = createContentFitLayoutOwner({
        node,
        root,
        content,
        widget: domWidget,
        initialView: "compact",
        widthClass,
        minimumWidth,
        documentRef,
        isManualResizeActive: manualResizePredicate,
        measureContentHeight: measurePanelContentHeight,
        viewRelations: {
            configure: { base: "compact", mode: "append" },
            ...(viewRelations && typeof viewRelations === "object" ? viewRelations : {}),
        },
    }).mount();
    layout.fitNow("initial-compact-baseline");
    if (requestedConfigureOpen) {
        layout.prepareView("configure");
        details.open = true;
        layout.setView("configure");
    }
    bridge = createDOMPanelNativeWidgetBridge({ nativeWidgets });
    if (!bridge.mount(domWidget, root, nativeWidgets)) {
        layout.dispose();
        clearFlexibleRegions();
        const domWidgetIndex = Array.isArray(node.widgets)
            ? node.widgets.indexOf(domWidget)
            : -1;
        if (domWidgetIndex >= 0) node.widgets.splice(domWidgetIndex, 1);
        safeCall(domWidget?.onRemove?.bind(domWidget));
        return null;
    }

    previousDOMWidgetOnRemove = domWidget.onRemove;
    domWidgetOnRemoveWrapper = function (...args) {
        let result;
        try {
            result = previousDOMWidgetOnRemove?.apply(this, args);
        } finally {
            controller.dispose({ invokeDOMWidgetRemove: false });
        }
        return result;
    };
    domWidget.onRemove = domWidgetOnRemoveWrapper;

    previousOnRemoved = node.onRemoved;
    onRemovedWrapper = function (...args) {
        let result;
        try {
            result = previousOnRemoved?.apply(this, args);
        } finally {
            controller.dispose();
        }
        return result;
    };
    node.onRemoved = onRemovedWrapper;

    for (const widget of nativeWidgets) {
        const previous = widget.callback;
        const wrapper = function (...args) {
            const result = previous?.apply(this, args);
            controller.sync();
            return result;
        };
        wrappedCallbacks.set(widget, { callback: previous, wrapper });
        widget.callback = wrapper;
    }
    previousOnWidgetChanged = node.onWidgetChanged;
    onWidgetChangedWrapper = function (...args) {
        const result = previousOnWidgetChanged?.apply(this, args);
        controller.sync();
        return result;
    };
    node.onWidgetChanged = onWidgetChangedWrapper;

    handleDetailsToggle = () => {
        const configureOpen = Boolean(details.open);
        node.properties ??= {};
        if (node.properties[V3_PANEL_CONFIGURE_OPEN_PROPERTY] !== configureOpen) {
            node.properties[V3_PANEL_CONFIGURE_OPEN_PROPERTY] = configureOpen;
            node.graph?.change?.();
            node.setDirtyCanvas?.(true, true);
        }
        if (details.open) {
            layout.setView("configure");
        } else if (layout.currentView === "configure") {
            layout.setView("compact");
        }
    };
    handleConfigureIntent = (event) => {
        if (details.open) return;
        if (
            event?.type === "keydown"
            && event.key !== "Enter"
            && event.key !== " "
        ) return;
        layout.prepareView("configure");
    };
    summary.addEventListener("pointerdown", handleConfigureIntent, true);
    summary.addEventListener("click", handleConfigureIntent, true);
    summary.addEventListener("keydown", handleConfigureIntent, true);
    details.addEventListener("toggle", handleDetailsToggle);
    handleScrollWheel = (event) => {
        if (!v3ScrollRegionForTarget(event?.target, root)) return;
        // Preserve native textarea/list scrolling while keeping Comfy's canvas
        // zoom and pan handlers from consuming the same wheel gesture.
        event.stopPropagation?.();
    };
    root.addEventListener("wheel", handleScrollWheel, { passive: true });
    v3PanelControllerByNode.set(node, controller);
    controller.sync();
    return controller;
}

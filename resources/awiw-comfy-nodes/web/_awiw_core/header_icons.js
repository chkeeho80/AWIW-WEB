// ComfyUI ships Material Design Icons with the frontend.  Keeping the
// semantic mapping here gives every AWIW panel a real, consistent icon while
// leaving node modules free to describe intent rather than library classes.
export const DOM_PANEL_HEADER_ICON_CLASSES = Object.freeze({
    generic: "mdi-view-dashboard-outline",
    model: "mdi-layers-triple",
    sampler: "mdi-shuffle-variant",
    vae: "mdi-image-filter-center-focus-strong-outline",
    preview: "mdi-image-outline",
    refiner: "mdi-image-edit-outline",
    upscale: "mdi-image-size-select-large",
    archive: "mdi-archive-arrow-down-outline",
    timer: "mdi-timer-outline",
    "group-bypass-control": "mdi-toggle-switch-variant",
    "lora-studio": "mdi-link-variant",
    "number-studio": "mdi-tune-variant",
    "prompt-card-library": "mdi-view-dashboard-outline",
    "prompt-cleanup": "mdi-broom",
    "prompt-encoder": "mdi-format-text",
    "prompt-generator": "mdi-auto-fix",
    "prompt-combiner": "mdi-vector-combine",
    resolution: "mdi-arrow-expand",
    swap: "mdi-swap-horizontal",
    "resource-monitor": "mdi-chip",
    "any-value-to-text": "mdi-eye-outline",
    "seed-memory": "mdi-seed-outline",
    "prompt-library": "mdi-book-open-page-variant-outline",
    "multiline-text": "mdi-text-box-outline",
    "latent-studio": "mdi-cube-outline",
});


export const DOM_PANEL_HEADER_ICON_STYLE_ID = "awiw-dom-panel-header-icons";
export const DOM_PANEL_HEADER_ICON_CSS = `
    .awiw-dom-panel-header__glyph {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        color: inherit;
        font-size: 24px;
        line-height: 1;
        text-rendering: geometricPrecision;
        transform-origin: 50% 50%;
    }
    .awiw-dom-panel-header__glyph::before { line-height: 1; }
`;


function installHeaderIconStyleOnce() {
    if (typeof document === "undefined" || document.getElementById(DOM_PANEL_HEADER_ICON_STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = DOM_PANEL_HEADER_ICON_STYLE_ID;
    style.textContent = DOM_PANEL_HEADER_ICON_CSS;
    document.head.appendChild(style);
}


export function createDOMPanelHeaderIcon(key) {
    const iconClass = DOM_PANEL_HEADER_ICON_CLASSES[String(key ?? "").trim()];
    if (!iconClass) {
        throw new RangeError(`Unknown Anythingwhatiwant header icon ${JSON.stringify(key)}`);
    }
    installHeaderIconStyleOnce();
    const icon = document.createElement("span");
    icon.className = `mdi ${iconClass} awiw-dom-panel-header__glyph`;
    return icon;
}

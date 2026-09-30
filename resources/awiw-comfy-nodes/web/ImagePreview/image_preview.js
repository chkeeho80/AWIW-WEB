import { app } from "/scripts/app.js";
import { api } from "/scripts/api.js";
import { element, installStyleOnce } from "../_awiw_core/dom.js";
import {
    mountV3Panel,
    refreshV3PanelLifecycle,
} from "../_awiw_core/v3_panel.js";
import { registerV3PanelThemeExtension } from "../_awiw_core/v3_theme.js";
import {
    createV3ImageSourcePicker,
    prioritizedImageAuto,
} from "../_awiw_core/v3_image_source.js";
import { indexLiveGraph } from "../_awiw_core/live_graph.js";
import { VAE_DECODE_NODE_IDS } from "../_awiw_core/wireless_autolink.js";


const NODE_ID = "Anythingwhatiwant_ImagePreview";
const EXTENSION_NAME = "Anythingwhatiwant.ImagePreview";
const STYLE_ID = "anythingwhatiwant-image-preview-style";
const PREVIEW_IMAGES_UI_KEY = "image_preview_images";
const PREVIEW_METADATA_UI_KEY = "image_preview_metadata";
const AUTO_IMAGE_SOURCE = prioritizedImageAuto([VAE_DECODE_NODE_IDS]);
const NODE_STATES = new WeakMap();
const ACTIVE_STATES = new Set();


registerV3PanelThemeExtension(app);


function isCanonicalNode(node) {
    return String(node?.comfyClass ?? node?.type ?? "") === NODE_ID;
}


function firstValue(output, name, fallback = null) {
    const source = output?.ui && typeof output.ui === "object" ? output.ui : output;
    const value = source?.[name];
    if (Array.isArray(value)) return value.length ? value[0] : fallback;
    return value ?? fallback;
}


function previewImagesFromOutput(output) {
    const source = output?.ui && typeof output.ui === "object" ? output.ui : output;
    const images = source?.[PREVIEW_IMAGES_UI_KEY] ?? source?.images;
    if (!Array.isArray(images)) return [];
    return images.filter((image) => (
        typeof image === "string"
        || (image && typeof image === "object" && (image.filename || image.url))
    ));
}


function previewImageURL(image, apiObject = api) {
    if (typeof image === "string") return image;
    if (typeof image?.url === "string" && image.url) return image.url;
    if (!image?.filename) return "";
    const params = new URLSearchParams();
    for (const name of ["filename", "subfolder", "type", "preview", "channel"]) {
        const value = image[name];
        if (value !== undefined && value !== null && String(value) !== "") {
            params.set(name, String(value));
        }
    }
    const path = `/view?${params.toString()}`;
    return typeof apiObject?.apiURL === "function" ? apiObject.apiURL(path) : path;
}


function previewThumbnailURL(image, apiObject = api) {
    if (!image || typeof image === "string" || image.preview) {
        return previewImageURL(image, apiObject);
    }
    return previewImageURL({ ...image, preview: "webp;75" }, apiObject);
}


function previewMetadataFromOutput(output) {
    const raw = firstValue(output, PREVIEW_METADATA_UI_KEY, null);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    return {
        status: String(raw.status ?? "unavailable"),
        sampler: raw.sampler ?? null,
        scheduler: raw.scheduler ?? null,
        steps: raw.steps ?? null,
        cfg: raw.cfg ?? null,
        seed: raw.seed ?? null,
        width: raw.width ?? null,
        height: raw.height ?? null,
        resolution: raw.resolution ?? (
            raw.width && raw.height ? `${raw.width} × ${raw.height}` : null
        ),
        reason: String(raw.reason ?? ""),
    };
}


function previewOutputSnapshot(output) {
    const images = previewImagesFromOutput(output);
    const metadata = previewMetadataFromOutput(output);
    if (!images.length && !metadata) return null;
    let signature = "";
    try {
        signature = JSON.stringify({ images, metadata });
    } catch {
        signature = [
            ...images.map((image) => previewImageURL(image)),
            metadata?.status ?? "",
            metadata?.seed ?? "",
            metadata?.resolution ?? "",
        ].join("\u001f");
    }
    return { images, metadata, signature };
}


function displayValue(value) {
    if (value === null || value === undefined || value === "") return "—";
    if (typeof value === "number" && Number.isFinite(value)) {
        return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
    }
    return String(value);
}


function installStyles() {
    installStyleOnce(STYLE_ID, `
        .awiw-v3-panel[data-awiw-v3-identity="image-preview"] {
            container-type:inline-size;
            container-name:awiw-image-preview-v3;
        }
        .awiw-image-preview-v3-viewer {
            position:relative; display:flex; align-items:stretch; justify-content:center;
            width:100%; min-width:0; min-height:150px; overflow:hidden;
            border:1px solid var(--awiw-v3-border); border-radius:10px;
            background:color-mix(in srgb,var(--awiw-v3-surface-recessed) 92%,transparent);
            outline:none;
        }
        .awiw-image-preview-v3-single {
            position:absolute; inset:0; display:flex; align-items:center; justify-content:center;
            min-width:0; min-height:0; padding:8px;
        }
        .awiw-image-preview-v3-single[hidden],
        .awiw-image-preview-v3-grid[hidden],
        .awiw-image-preview-v3-toolbar[hidden],
        .awiw-image-preview-v3-pager[hidden],
        .awiw-image-preview-v3-empty[hidden] { display:none; }
        .awiw-image-preview-v3-single img {
            display:block; width:100%; height:100%; min-width:0; min-height:0;
            object-fit:contain; background:color-mix(in srgb,var(--awiw-v3-surface-recessed) 96%,transparent);
        }
        .awiw-image-preview-v3-grid {
            position:absolute; inset:0; display:grid;
            grid-template-columns:repeat(auto-fit,minmax(min(150px,42%),1fr));
            grid-auto-rows:minmax(96px,1fr); gap:4px; align-content:stretch;
            min-width:0; min-height:0; padding:4px; overflow:auto;
        }
        .awiw-image-preview-v3-tile {
            display:flex; align-items:center; justify-content:center; min-width:0; min-height:0;
            overflow:hidden; padding:0; border:1px solid transparent; border-radius:7px;
            background:color-mix(in srgb,var(--awiw-v3-surface-recessed) 96%,transparent);
            cursor:pointer;
        }
        .awiw-image-preview-v3-tile:hover,
        .awiw-image-preview-v3-tile:focus-visible {
            border-color:var(--awiw-v3-accent); outline:none;
        }
        .awiw-image-preview-v3-tile img {
            display:block; width:100%; height:100%; min-width:0; min-height:0; object-fit:contain;
        }
        .awiw-image-preview-v3-empty {
            position:absolute; inset:0; display:flex; align-items:center; justify-content:center;
            max-width:none; padding:14px; color:var(--awiw-v3-muted);
            font-size:var(--awiw-v3-font-meta);
            line-height:1.45; text-align:center; letter-spacing:.02em;
        }
        .awiw-image-preview-v3-source-host .awiw-v3-image-source {
            padding:6px 7px; border-radius:8px; gap:4px;
            background:color-mix(in srgb,var(--awiw-v3-surface-recessed) 76%,transparent);
        }
        .awiw-image-preview-v3-source-host .awiw-v3-panel__field { gap:0; }
        .awiw-image-preview-v3-source-host select {
            height:var(--awiw-v3-control-height-compact); padding:0 8px;
            font-size:var(--awiw-v3-font-control);
        }
        .awiw-image-preview-v3-source-host .awiw-v3-panel__notice { display:none; }
        .awiw-image-preview-v3-toolbar {
            position:absolute; right:8px; top:8px; z-index:2; display:flex; gap:4px;
        }
        .awiw-image-preview-v3-tool,
        .awiw-image-preview-v3-page-button,
        .awiw-image-preview-v3-dot {
            display:inline-flex; align-items:center; justify-content:center; padding:0;
            border:1px solid var(--awiw-v3-border); color:var(--awiw-v3-text);
            background:color-mix(in srgb,var(--awiw-v3-surface) 90%,transparent); cursor:pointer;
        }
        .awiw-image-preview-v3-tool {
            width:28px; height:28px; border-radius:8px; font-size:13px; font-weight:760;
        }
        .awiw-image-preview-v3-tool:hover,
        .awiw-image-preview-v3-page-button:hover,
        .awiw-image-preview-v3-dot:hover,
        .awiw-image-preview-v3-dot.is-active {
            border-color:var(--awiw-v3-accent); color:var(--awiw-v3-accent);
        }
        .awiw-image-preview-v3-pager {
            position:absolute; left:50%; bottom:8px; z-index:2; display:flex; align-items:center;
            gap:5px; max-width:calc(100% - 16px); padding:4px 7px; border:1px solid var(--awiw-v3-border);
            border-radius:999px; background:color-mix(in srgb,var(--awiw-v3-surface) 90%,transparent);
            transform:translateX(-50%);
        }
        .awiw-image-preview-v3-page-button {
            width:19px; height:19px; border-radius:50%; font-size:9px; font-weight:820;
        }
        .awiw-image-preview-v3-page-button:disabled { opacity:.32; cursor:default; }
        .awiw-image-preview-v3-dots { display:flex; align-items:center; gap:4px; min-width:0; }
        .awiw-image-preview-v3-dot {
            width:8px; height:8px; border-radius:50%; font-size:0;
            background:color-mix(in srgb,var(--awiw-v3-muted) 48%,transparent);
        }
        .awiw-image-preview-v3-dot.is-active { background:var(--awiw-v3-accent); }
        .awiw-image-preview-v3-count {
            min-width:30px; color:var(--awiw-v3-muted);
            font-size:var(--awiw-v3-font-meta); font-weight:780;
            letter-spacing:.04em; text-align:center; white-space:nowrap;
        }
        .awiw-image-preview-v3-metadata {
            display:grid; grid-template-columns:minmax(0,1.1fr) minmax(0,1.1fr)
                minmax(38px,.52fr) minmax(38px,.52fr) minmax(0,1.22fr) minmax(0,1.12fr);
            gap:4px; min-height:38px; padding:6px;
            border:1px solid var(--awiw-v3-border-subtle); border-radius:9px;
            background:color-mix(in srgb,var(--awiw-v3-control) 72%,transparent);
        }
        .awiw-image-preview-v3-meta { min-width:0; padding:0 4px; }
        .awiw-image-preview-v3-meta + .awiw-image-preview-v3-meta {
            border-left:1px solid var(--awiw-v3-border-subtle);
        }
        .awiw-image-preview-v3-meta span { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .awiw-image-preview-v3-meta-label {
            color:var(--awiw-v3-muted); font-size:var(--awiw-v3-font-meta); font-weight:800;
            letter-spacing:.07em; text-transform:uppercase;
        }
        .awiw-image-preview-v3-meta-value {
            margin-top:2px; color:var(--awiw-v3-text);
            font-size:var(--awiw-v3-font-control); font-weight:720;
        }
        .awiw-image-preview-v3-metadata[data-state="ambiguous"] {
            border-color:var(--awiw-v3-warning-border);
        }
        @container awiw-image-preview-v3 (max-width:360px) {
            .awiw-image-preview-v3-metadata {
                grid-template-columns:repeat(3,minmax(0,1fr));
                row-gap:6px;
            }
            .awiw-image-preview-v3-meta + .awiw-image-preview-v3-meta {
                border-left:0;
            }
            .awiw-image-preview-v3-meta:not(:nth-child(3n + 1)) {
                border-left:1px solid var(--awiw-v3-border-subtle);
            }
        }
        @container awiw-image-preview-v3 (max-width:300px) {
            .awiw-image-preview-v3-metadata {
                grid-template-columns:repeat(2,minmax(0,1fr));
            }
            .awiw-image-preview-v3-meta:not(:nth-child(3n + 1)) {
                border-left:0;
            }
            .awiw-image-preview-v3-meta:nth-child(even) {
                border-left:1px solid var(--awiw-v3-border-subtle);
            }
        }
    `);
}


function createViewer(state) {
    const root = element("div", "awiw-image-preview-v3-viewer");
    root.setAttribute("tabindex", "0");
    root.setAttribute("aria-label", "Image batch preview");
    const single = element("div", "awiw-image-preview-v3-single");
    const image = element("img");
    image.alt = "Image Preview output";
    single.append(image);
    const grid = element("div", "awiw-image-preview-v3-grid");
    grid.hidden = true;
    const empty = element("div", "awiw-image-preview-v3-empty", "Run the workflow to show the final image here.");
    const toolbar = element("div", "awiw-image-preview-v3-toolbar");
    toolbar.hidden = true;
    const download = element("button", "awiw-image-preview-v3-tool", "↓");
    download.type = "button";
    download.title = "Download current image";
    download.setAttribute("aria-label", "Download current image");
    const gridButton = element("button", "awiw-image-preview-v3-tool", "▦");
    gridButton.type = "button";
    gridButton.title = "Show image grid";
    gridButton.setAttribute("aria-label", "Show image grid");
    toolbar.append(download, gridButton);

    const pager = element("div", "awiw-image-preview-v3-pager");
    pager.hidden = true;
    const previous = element("button", "awiw-image-preview-v3-page-button", "‹");
    previous.type = "button";
    previous.title = "Previous image";
    previous.setAttribute("aria-label", "Previous image");
    const dots = element("div", "awiw-image-preview-v3-dots");
    const count = element("span", "awiw-image-preview-v3-count");
    const next = element("button", "awiw-image-preview-v3-page-button", "›");
    next.type = "button";
    next.title = "Next image";
    next.setAttribute("aria-label", "Next image");
    pager.append(previous, dots, count, next);

    image.addEventListener("load", () => { root.dataset.state = "ready"; });
    image.addEventListener("error", () => {
        root.dataset.state = "error";
        single.hidden = true;
        empty.hidden = false;
        empty.textContent = "The preview file is unavailable. Run the workflow again.";
    });
    const showSingle = (index = state.imageIndex) => {
        if (!state.images.length) return;
        const count = state.images.length;
        const numericIndex = Number(index) || 0;
        state.imageIndex = ((numericIndex % count) + count) % count;
        state.viewMode = "single";
        state.panel?.sync();
        root.focus?.();
    };
    const showGrid = () => {
        if (state.images.length <= 1) return;
        state.viewMode = "grid";
        state.panel?.sync();
    };
    previous.addEventListener("click", () => showSingle(state.imageIndex - 1));
    next.addEventListener("click", () => showSingle(state.imageIndex + 1));
    gridButton.addEventListener("click", showGrid);
    download.addEventListener("click", () => {
        const descriptor = state.images[state.imageIndex] ?? null;
        const url = previewImageURL(descriptor);
        if (!url) return;
        const anchor = globalThis.document?.createElement?.("a");
        if (!anchor) return;
        anchor.href = url;
        anchor.download = String(descriptor?.filename ?? `preview-${state.imageIndex + 1}.png`);
        globalThis.document?.body?.appendChild?.(anchor);
        anchor.click?.();
        anchor.remove?.();
    });
    root.addEventListener("keydown", (event) => {
        event.stopPropagation?.();
        if (!state.images.length) return;
        if (event.key === "Escape" && state.images.length > 1) {
            event.preventDefault?.();
            showGrid();
            return;
        }
        if (state.viewMode !== "single") return;
        const destination = event.key === "ArrowLeft"
            ? state.imageIndex - 1
            : event.key === "ArrowRight"
                ? state.imageIndex + 1
                : event.key === "Home"
                    ? 0
                    : event.key === "End"
                        ? state.images.length - 1
                        : null;
        if (destination === null) return;
        event.preventDefault?.();
        showSingle(destination);
    });
    grid.addEventListener("wheel", (event) => event.stopPropagation?.());
    root.append(single, grid, empty, toolbar, pager);
    state.viewer = {
        root,
        single,
        image,
        grid,
        tiles: [],
        empty,
        toolbar,
        download,
        gridButton,
        pager,
        previous,
        next,
        dots,
        count,
        gridSignature: "",
        showSingle,
        showGrid,
    };
    return root;
}


function createMetadata(state) {
    const root = element("div", "awiw-image-preview-v3-metadata");
    const fields = {};
    for (const [name, label] of [
        ["sampler", "Sampler"], ["scheduler", "Scheduler"], ["steps", "Steps"],
        ["cfg", "CFG"], ["seed", "Seed"], ["resolution", "Resolution"],
    ]) {
        const item = element("div", "awiw-image-preview-v3-meta");
        const value = element("span", "awiw-image-preview-v3-meta-value", "—");
        item.append(
            element("span", "awiw-image-preview-v3-meta-label", label),
            value,
        );
        root.append(item);
        fields[name] = value;
    }
    state.metadataUI = { root, fields };
    return root;
}


function stateFor(node) {
    let state = NODE_STATES.get(node);
    if (state) return state;
    state = {
        node,
        panel: null,
        source: null,
        images: [],
        metadata: null,
        imageIndex: 0,
        viewMode: "single",
        outputSignature: "",
        timers: new Set(),
        executionInstalled: false,
        connectionInstalled: false,
        drawingInstalled: false,
    };
    NODE_STATES.set(node, state);
    return state;
}


function clearNativePreview(node) {
    if (!node) return;
    node.imgs = null;
    node.preview = null;
    node.imageIndex = null;
    node.animatedImages = false;
}


function suppressNativePreviewSoon(state) {
    for (const timer of state.timers) globalThis.clearTimeout?.(timer);
    state.timers.clear();
    clearNativePreview(state.node);
    for (const delay of [0, 80, 240]) {
        const timer = globalThis.setTimeout?.(() => {
            state.timers.delete(timer);
            if (!state.panel || state.panel.disposed) return;
            clearNativePreview(state.node);
            state.panel.sync();
        }, delay);
        if (timer !== undefined) state.timers.add(timer);
    }
}


function acceptExecution(state, output, { restored = false } = {}) {
    const snapshot = previewOutputSnapshot(output);
    if (!snapshot) return false;
    if (
        restored
        && state.outputSignature === snapshot.signature
        && (state.images.length || state.metadata)
    ) {
        suppressNativePreviewSoon(state);
        state.panel?.sync();
        return true;
    }
    state.images = snapshot.images;
    state.metadata = snapshot.metadata;
    state.imageIndex = 0;
    state.viewMode = snapshot.images.length > 1 ? "grid" : "single";
    state.outputSignature = snapshot.signature;
    suppressNativePreviewSoon(state);
    state.panel?.sync();
    return true;
}


function restoredOutputEntries(nodeOutputs) {
    if (nodeOutputs instanceof Map) return [...nodeOutputs.entries()];
    if (!nodeOutputs || typeof nodeOutputs !== "object") return [];
    return Object.entries(nodeOutputs);
}


function restoreImagePreviewOutputs(nodeOutputs) {
    const rootGraph = app.rootGraph ?? app.graph ?? app.canvas?.graph ?? null;
    if (!rootGraph) return 0;
    const currentNodes = new Map();
    const addLocator = (locator, record) => {
        const key = String(locator ?? "");
        if (!key) return;
        const previous = currentNodes.get(key);
        if (previous === undefined || previous === record) {
            currentNodes.set(key, record);
        } else if (previous?.node !== record.node) {
            // Never guess when a malformed graph makes two live nodes claim the
            // same execution/output locator.
            currentNodes.set(key, null);
        }
    };
    for (const record of indexLiveGraph(rootGraph)) {
        // ChangeTracker tab snapshots use the backend execution path
        // (`host:child`), while the live output store uses Comfy's stable
        // NodeLocatorId (`subgraphUuid:child`).  Both are official restore paths.
        addLocator(record.locator, record);
        const graphId = record.graph === rootGraph ? "" : String(record.graph?.id ?? "");
        addLocator(graphId ? `${graphId}:${record.node.id}` : record.node.id, record);
    }
    let restored = 0;
    for (const [locator, output] of restoredOutputEntries(nodeOutputs)) {
        const record = currentNodes.get(String(locator));
        if (!record || !isCanonicalNode(record.node)) continue;
        const state = stateFor(record.node);
        if (acceptExecution(state, output, { restored: true })) restored += 1;
    }
    return restored;
}


function installNodeHooks(node, state) {
    if (!state.executionInstalled) {
        const previous = node.onExecuted;
        state.executionWrapper = function (output, ...args) {
            const result = previous?.call(this, output, ...args);
            acceptExecution(state, output ?? {});
            return result;
        };
        node.onExecuted = state.executionWrapper;
        state.executionInstalled = true;
    }
    if (!state.connectionInstalled) {
        const previous = node.onConnectionsChange;
        state.connectionWrapper = function (...args) {
            const result = previous?.apply(this, args);
            // Graph reconstruction replays connection events when a workflow tab
            // returns.  Native previews keep their last execution across that
            // replay, so only refresh source presentation here.
            state.panel?.sync();
            return result;
        };
        node.onConnectionsChange = state.connectionWrapper;
        state.connectionInstalled = true;
    }
    if (!state.drawingInstalled) {
        const previous = node.onDrawBackground;
        state.drawingWrapper = function (...args) {
            clearNativePreview(this);
            const result = previous?.apply(this, args);
            clearNativePreview(this);
            return result;
        };
        node.onDrawBackground = state.drawingWrapper;
        state.drawingInstalled = true;
    }
}


function syncViewer(state) {
    const viewer = state.viewer;
    if (!viewer) return;
    const urls = state.images.map((descriptor) => previewImageURL(descriptor));
    if (!urls.some(Boolean)) {
        viewer.single.hidden = true;
        viewer.grid.hidden = true;
        viewer.toolbar.hidden = true;
        viewer.pager.hidden = true;
        viewer.image.removeAttribute?.("src");
        delete viewer.image.dataset.sourceUrl;
        viewer.empty.hidden = false;
        viewer.empty.textContent = "Run the workflow to show the final image here.";
        delete viewer.root.dataset?.state;
        return;
    }

    state.imageIndex = Math.max(
        0,
        Math.min(state.images.length - 1, Number(state.imageIndex) || 0),
    );
    if (state.images.length <= 1) state.viewMode = "single";
    const signature = urls.join("\u001f");
    if (viewer.gridSignature !== signature) {
        viewer.gridSignature = signature;
        viewer.tiles = state.images.map((descriptor, index) => {
            const tile = element("button", "awiw-image-preview-v3-tile");
            tile.type = "button";
            tile.title = `Show image ${index + 1} of ${state.images.length}`;
            tile.setAttribute("aria-label", tile.title);
            const tileImage = element("img");
            tileImage.alt = `Image Preview output ${index + 1}`;
            tileImage.src = previewThumbnailURL(descriptor);
            tileImage.addEventListener("load", () => { viewer.root.dataset.state = "ready"; });
            tile.addEventListener("click", () => viewer.showSingle(index));
            tile.append(tileImage);
            return tile;
        });
        viewer.grid.replaceChildren(...viewer.tiles);
    }

    viewer.empty.hidden = true;
    viewer.count.textContent = `${state.imageIndex + 1} / ${state.images.length}`;
    if (state.viewMode === "grid" && state.images.length > 1) {
        viewer.single.hidden = true;
        viewer.grid.hidden = false;
        viewer.toolbar.hidden = true;
        viewer.pager.hidden = true;
        viewer.root.dataset.mode = "grid";
        viewer.root.dataset.state = "loading";
        return;
    }

    const descriptor = state.images[state.imageIndex] ?? null;
    const url = urls[state.imageIndex] ?? previewImageURL(descriptor);
    viewer.single.hidden = false;
    viewer.grid.hidden = true;
    viewer.toolbar.hidden = false;
    viewer.gridButton.hidden = state.images.length <= 1;
    viewer.pager.hidden = state.images.length <= 1;
    viewer.previous.disabled = false;
    viewer.next.disabled = false;
    const dots = state.images.map((_, index) => {
        const dot = element("button", "awiw-image-preview-v3-dot");
        dot.type = "button";
        dot.title = `Image ${index + 1}`;
        dot.setAttribute("aria-label", `Show image ${index + 1}`);
        dot.classList.toggle("is-active", index === state.imageIndex);
        dot.addEventListener("click", () => viewer.showSingle(index));
        return dot;
    });
    viewer.dots.replaceChildren(...dots);
    if (viewer.image.dataset.sourceUrl !== url) {
        viewer.image.dataset.sourceUrl = url;
        viewer.image.src = url;
        viewer.root.dataset.state = "loading";
    }
    viewer.root.dataset.mode = "single";
}


function syncMetadata(state) {
    const ui = state.metadataUI;
    if (!ui) return;
    const metadata = state.metadata;
    ui.root.dataset.state = metadata?.status ?? "unavailable";
    const reason = metadata?.reason || "Run the workflow to inspect generation settings.";
    ui.root.title = reason;
    for (const name of ["sampler", "scheduler", "steps", "cfg", "seed", "resolution"]) {
        const value = displayValue(metadata?.[name]);
        ui.fields[name].textContent = value;
        ui.fields[name].title = value === "—" ? reason : value;
    }
}


function sourceBlocked(state) {
    return ["missing", "missing-selection", "ambiguous"].includes(
        state.source?.resolve?.()?.status ?? "missing",
    );
}


function installPreviewPanel(node) {
    if (!isCanonicalNode(node)) return null;
    if (typeof globalThis.document?.createElement !== "function") return null;
    if (typeof node.addDOMWidget !== "function") return null;
    installStyles();
    const state = stateFor(node);
    if (state.panel && !state.panel.disposed) {
        clearNativePreview(node);
        return refreshV3PanelLifecycle(state.panel);
    }
    installNodeHooks(node, state);
    const sourceHost = element("div", "awiw-image-preview-v3-source-host");
    const viewer = createViewer(state);
    const metadata = createMetadata(state);
    const panel = mountV3Panel({
        node,
        canvas: app.canvas,
        title: "Image Preview",
        subtitle: "One clean window into the final pixels.",
        identity: "image-preview",
        status: () => state.images.length
            ? `${state.images.length} SHOWN`
            : (sourceBlocked(state) ? "WAITING" : "READY"),
        compactBlocks: [
            { root: sourceHost },
            { root: viewer, flex: { grow: 1 }, sync: () => syncViewer(state) },
            { root: metadata, sync: () => syncMetadata(state) },
        ],
        configureLabel: () => "Configure",
        sections: [],
        footer: "Anythingwhatiwant",
    });
    if (!panel) return null;
    state.panel = panel;
    ACTIVE_STATES.add(state);
    state.source = createV3ImageSourcePicker({
        node,
        panel,
        appObject: app,
        inputName: "images",
        label: "Image source",
        automatic: AUTO_IMAGE_SOURCE,
        empty: "No VAE Decode image",
        // Match Comfy's native preview semantics: changing the source keeps the
        // last completed image visible until the next execution replaces it.
        onChange() {},
    });
    state.source.summary.hidden = true;
    sourceHost.replaceChildren(state.source.root);
    panel.layout.invalidate("source-picker-mounted");
    panel.details.hidden = true;
    panel.addDisposeHook(() => {
        for (const timer of state.timers) globalThis.clearTimeout?.(timer);
        state.timers.clear();
        if (state.panel === panel) state.panel = null;
        ACTIVE_STATES.delete(state);
    });
    clearNativePreview(node);
    panel.sync();
    return panel;
}


function refreshActivePanels() {
    for (const state of ACTIVE_STATES) state.panel?.sync();
}


app.registerExtension({
    name: EXTENSION_NAME,
    nodeCreated(node) {
        installPreviewPanel(node);
        refreshActivePanels();
    },
    loadedGraphNode(node) {
        installPreviewPanel(node);
        refreshActivePanels();
    },
    onNodeOutputsUpdated(nodeOutputs) {
        restoreImagePreviewOutputs(nodeOutputs);
    },
});


export {
    EXTENSION_NAME,
    NODE_ID,
    PREVIEW_IMAGES_UI_KEY,
    PREVIEW_METADATA_UI_KEY,
    acceptExecution,
    installPreviewPanel,
    previewImageURL,
    previewImagesFromOutput,
    previewMetadataFromOutput,
    restoreImagePreviewOutputs,
    stateFor as getImagePreviewV3State,
};

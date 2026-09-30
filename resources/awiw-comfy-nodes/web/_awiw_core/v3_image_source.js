import { element } from "./dom.js";
import {
    automaticImageSourceState,
    currentImageSelection,
    hasExplicitImageLink,
    imageSourceKey,
    imageSourceName,
    selectedImageSource,
    setImageSelection,
    sortedImageSources,
} from "./image_source_picker.js";
import { resolveGraphInputOrigin } from "./wireless_autolink.js";
import { subscribeLiveGraphChanges } from "./live_graph.js";


function nodeType(node) {
    return String(node?.comfyClass ?? node?.type ?? "").trim();
}


function normalizedTitle(node, fallback = "Image source") {
    const title = String(node?.title ?? "").trim();
    return title || fallback;
}


function linkedRecord(node, inputName) {
    const origin = resolveGraphInputOrigin(node, inputName);
    if (!origin?.node) return null;
    const outputIndex = Number(origin.output ?? origin.outputIndex ?? 0) || 0;
    const output = origin.outputSlot
        ?? origin.node?.outputs?.[outputIndex]
        ?? null;
    return {
        locator: String(origin.node.id ?? "?"),
        node: origin.node,
        output,
        outputIndex,
        outputName: String(output?.name ?? "image"),
    };
}


export function sourceRecordLabel(record, fallback = "Image source") {
    if (!record?.node) return fallback;
    const outputName = String(record.outputName ?? record.output?.name ?? "image").trim() || "image";
    const locator = String(record.locator ?? record.node.id ?? "?");
    return `${normalizedTitle(record.node, fallback)} · ${outputName} · #${locator}`;
}


export function prioritizedImageAuto(groups = [], { globalUnique = true } = {}) {
    const typeGroups = groups.map((group) => new Set(
        (Array.isArray(group) ? group : [group]).map(String),
    ));
    return (node, records, appObject) => {
        for (const types of typeGroups) {
            const candidates = records.filter((record) => types.has(nodeType(record?.node)));
            const state = automaticImageSourceState(
                node,
                candidates,
                appObject,
                { globalUnique },
            );
            if (state.status !== "missing") return state;
        }
        return { status: "missing", record: null, candidates: [] };
    };
}


export function resolveV3ImageSource({
    node,
    appObject,
    inputName = "images",
    includeGlobal = true,
    automatic = null,
} = {}) {
    const records = sortedImageSources(node, appObject, { includeGlobal });
    const autoState = typeof automatic === "function"
        ? automatic(node, records, appObject)
        : automaticImageSourceState(node, records, appObject, { globalUnique: includeGlobal });
    if (hasExplicitImageLink(node, inputName)) {
        return {
            status: "explicit",
            record: linkedRecord(node, inputName),
            candidates: [],
            records,
            autoState,
        };
    }
    const selection = currentImageSelection(node, appObject, inputName);
    if (selection) {
        const record = selectedImageSource(node, records, appObject, inputName);
        return {
            status: record ? "selected" : "missing-selection",
            record,
            candidates: record ? [record] : [],
            records,
            autoState,
        };
    }
    return { ...autoState, records, autoState };
}


export function v3ImageSourcePresentation(state, { empty = "No IMAGE source" } = {}) {
    const count = Number(state?.candidates?.length) || 0;
    if (state?.status === "explicit") {
        return {
            badge: "WIRED",
            label: state.record ? sourceRecordLabel(state.record) : "Wired IMAGE input",
            tone: "info",
        };
    }
    if (state?.status === "selected") {
        return {
            badge: "SELECTED",
            label: sourceRecordLabel(state.record),
            tone: "info",
        };
    }
    if (state?.status === "resolved") {
        return {
            badge: "AUTO",
            label: sourceRecordLabel(state.record),
            tone: "success",
        };
    }
    if (state?.status === "ambiguous") {
        return {
            badge: "CHOOSE",
            label: `${count} IMAGE sources · choose one`,
            tone: "warning",
        };
    }
    if (state?.status === "missing-selection") {
        return {
            badge: "MISSING",
            label: "Saved IMAGE source is unavailable",
            tone: "warning",
        };
    }
    return { badge: "WAITING", label: empty, tone: "warning" };
}


export function createV3ImageSourcePicker({
    node,
    panel,
    appObject,
    inputName = "images",
    label = "Image source",
    note = "Explicit input wires always win",
    includeGlobal = true,
    automatic = null,
    empty = "No IMAGE source",
    onChange = null,
} = {}) {
    const root = element("section", "awiw-v3-panel__section awiw-v3-image-source");
    const head = element("div", "awiw-v3-panel__section-head");
    const title = element("span", "awiw-v3-panel__section-title", label);
    const hint = element("span", "awiw-v3-panel__section-note", "WAITING");
    head.append(title, hint);
    const field = element("label", "awiw-v3-panel__field awiw-v3-panel__field--wide");
    const select = element("select");
    select.setAttribute?.("aria-label", label);
    const summary = element("div", "awiw-v3-panel__notice");
    summary.dataset.visible = "true";
    field.append(select);
    root.append(head, field, summary);

    let current = null;
    const resolve = () => resolveV3ImageSource({
        node,
        appObject,
        inputName,
        includeGlobal,
        automatic,
    });
    const sync = () => {
        current = resolve();
        const presentation = v3ImageSourcePresentation(current, { empty });
        const selected = selectedImageSource(
            node,
            current.records,
            appObject,
            inputName,
        );
        select.replaceChildren();
        const automaticOption = element("option", "", current.status === "explicit"
            ? `Wired · ${sourceRecordLabel(current.record)}`
            : current.autoState?.status === "resolved"
                ? `Auto · ${sourceRecordLabel(current.autoState.record)}`
                : current.autoState?.status === "ambiguous"
                    ? `Auto · ${current.autoState.candidates.length} IMAGE sources · choose one`
                    : `Auto · ${empty}`);
        automaticOption.value = "";
        select.append(automaticOption);
        if (current.status === "missing-selection") {
            const missing = element("option", "", "Missing · saved IMAGE source");
            missing.value = "__missing__";
            missing.disabled = true;
            select.append(missing);
        }
        for (const record of current.records) {
            const option = element("option", "", sourceRecordLabel(record));
            option.value = imageSourceKey(record);
            select.append(option);
        }
        if (current.status === "explicit") {
            select.value = "";
            select.disabled = true;
        } else {
            select.disabled = current.records.length === 0 && current.status === "missing";
            select.value = current.status === "missing-selection"
                ? "__missing__"
                : (selected ? imageSourceKey(selected) : "");
        }
        hint.textContent = presentation.badge;
        summary.textContent = [presentation.label, note].filter(Boolean).join(" · ");
        summary.dataset.tone = presentation.tone;
        return current;
    };

    select.addEventListener("change", () => {
        if (select.value === "__missing__") return;
        const record = current?.records?.find(
            (candidate) => imageSourceKey(candidate) === select.value,
        ) ?? null;
        setImageSelection(node, record, appObject, inputName);
        sync();
        onChange?.(record, current);
        panel?.sync?.();
    });
    for (const eventName of ["pointerdown", "focus"]) {
        select.addEventListener(eventName, sync);
    }

    const removePanelSync = panel?.addSyncHook?.(sync) ?? (() => {});
    const graphs = new Set([
        node?.graph,
        node?.graph?.rootGraph,
        appObject?.graph,
        appObject?.canvas?.graph,
    ].filter(Boolean));
    const refresh = () => {
        if (panel?.disposed) return;
        sync();
        panel?.sync?.();
    };
    const unwatch = [...graphs].map((graph) => subscribeLiveGraphChanges(graph, refresh));
    panel?.addDisposeHook?.(() => {
        removePanelSync();
        for (const stop of unwatch) stop();
    });
    sync();
    return {
        root,
        select,
        hint,
        summary,
        sync,
        resolve,
        get state() { return current; },
    };
}


export { imageSourceKey, imageSourceName };

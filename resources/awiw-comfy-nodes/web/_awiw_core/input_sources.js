import { currentImageSelection, selectedImageSource, sortedImageSources } from "./image_source_picker.js";
import { indexLiveGraph } from "./live_graph.js";
import { resolvedModelSource, sortedModelSources } from "./model_source_picker.js";
import { modelPath, typeOf, widgetOf } from "./preset_flow.js";
import { AWIW_WIRELESS_RULES, NODE_IDS, resolveGraphInputOrigin, wirelessProviderOutput } from "./wireless_autolink.js";
import { currentWirelessSelections, wirelessProviderChoices } from "./wireless_selection.js";

// Without a wire an input says where it will take its value from: "model · Model Studio".

const MARK = " · ";
const SECOND_MODEL = "unconditional_model";
const slotOf = (node, name) => node.inputs?.find((slot) => slot.name === name);
const wired = (node, name) => slotOf(node, name)?.link != null;


/** An input that is not linked by itself as the node stands now, the way queueing sees it. */
function closed(node, name) {
    const type = typeOf(node), off = (widget) => widgetOf(node, widget)?.value === false;
    return (type === NODE_IDS.promptEncoder && ((name === "positive_in" && off("generator_enabled")) || (name === "lora_prompt" && off("lora_prompt_enabled"))))
        || (type === NODE_IDS.upscaleStudio && name === "image" && wired(node, "video"));
}


/** Two archives that both wait for the finished picture get none: each has to be told which one. */
function otherArchive(node, app) {
    const root = node.graph?.rootGraph ?? node.graph;
    return root && indexLiveGraph(root).some((record) => record.node !== node && record.active !== false && typeOf(record.node) === NODE_IDS.generationArchive
        && !wired(record.node, "images") && !currentImageSelection(record.node, app, "images"));
}


/** What an input without a wire is given when the workflow is queued: { node }, or how many could give it. */
export function sourceOf(node, name, app) {
    if (name === "model") {
        const records = sortedModelSources(node, app)
            .filter((record) => typeOf(node) !== NODE_IDS.loraStudio || typeOf(record.node) !== NODE_IDS.loraStudio);
        const { status, record, candidates } = resolvedModelSource(node, records, app);
        return { node: record?.node, count: status === "ambiguous" ? candidates.length : 0, lost: status === "missing-selection" };
    }
    if (name === SECOND_MODEL) {
        const { node: studio, output } = modelPath(node, app).at(-1) ?? {}, value = (widget) => widgetOf(studio, widget)?.value;
        const has = studio && typeOf(studio) === NODE_IDS.modelStudio && output === 0 && value("source_kind") === "diffusion" && value("secondary_diffusion_name");
        return has ? { node: studio } : {};
    }
    const rules = AWIW_WIRELESS_RULES[typeOf(node)]?.[name] ?? [];
    if (!rules.length || closed(node, name)) return {};
    if (["image", "images"].includes(name) && currentImageSelection(node, app, name)) {
        const record = selectedImageSource(node, sortedImageSources(node, app, { includeGlobal: true }), app, name);
        return { node: record?.node, lost: !record };
    }
    const records = wirelessProviderChoices(node, rules, app), selection = currentWirelessSelections(node, app)?.[name];
    if (selection) {
        const record = records.find((row) => (selection.source_locator ? String(selection.source_locator) === String(row.locator) : String(selection.source_id) === String(row.node.id))
            && (!selection.source_type || selection.source_type === typeOf(row.node)));
        return { node: record?.node, lost: !record };
    }
    if (rules.some((rule) => rule.requireUniqueUnlinkedTarget) && otherArchive(node, app)) return { count: records.length };
    // The nearest place wins, and there the first kind of node that has one.
    for (const tier of new Set(records.map((record) => Number(record.tier) || 0))) for (const rule of rules) {
        const found = records.filter((record) => (Number(record.tier) || 0) === tier && typeOf(record.node) === rule.classType
            && !(rule.requireUnusedOutput && record.node.outputs?.[wirelessProviderOutput(rule.classType, rule.output)?.index ?? 0]?.links?.length));
        if (found.length) return found.length === 1 ? { node: found[0].node } : { count: found.length };
    }
    return {};
}


/** The node an input takes its value from, by its wire or without one. */
export const originOf = (node, name, app) => wired(node, name) ? resolveGraphInputOrigin(node, name)?.node ?? null : sourceOf(node, name, app).node ?? null;


export function labelInputs(node, app) {
    let changed = false;
    for (const name of [...Object.keys(AWIW_WIRELESS_RULES[typeOf(node)] ?? {}), SECOND_MODEL]) {
        const input = slotOf(node, name);
        // A name a person gave the input stays.
        if (!input || (input.label && input.label !== name && !input.label.startsWith(name + MARK))) continue;
        const source = input.link == null ? sourceOf(node, name, app) : {};
        const label = source.node ? name + MARK + (source.node.title || typeOf(source.node))
            : source.count ? `${name}${MARK}${source.count} found, right-click to choose` : source.lost ? `${name}${MARK}not found` : name;
        if (input.label === label) continue;
        input.label = label;
        changed = true;
    }
    if (changed) node.setDirtyCanvas?.(true, true);
}

import { resolvedModelSource, sortedModelSources } from "./model_source_picker.js";
import { typeOf } from "./preset_flow.js";
import { resolveV3SeedSource } from "./v3_seed.js";
import { AWIW_WIRELESS_RULES, NODE_IDS } from "./wireless_autolink.js";

// Without a wire an input says where it will take its value from: "model · Model Studio".

const MARK = " · ";


/** What an input without a wire is given when the workflow is queued: { node } , or how many could give it. */
function sourceOf(node, name, app) {
    if (name === "model") {
        const records = sortedModelSources(node, app)
            .filter((record) => typeOf(node) !== NODE_IDS.loraStudio || typeOf(record.node) !== NODE_IDS.loraStudio);
        const { status, record, candidates } = resolvedModelSource(node, records, app);
        return { node: record?.node, count: status === "ambiguous" ? candidates.length : 0, lost: status === "missing-selection" };
    }
    const { kind, record, count } = resolveV3SeedSource(node, typeOf(node), app, { inputName: name });
    return { node: record?.node, count: kind === "ambiguous" ? count : 0, lost: kind === "missing-selection" };
}


export function labelInputs(node, app) {
    let changed = false;
    for (const name of Object.keys(AWIW_WIRELESS_RULES[typeOf(node)] ?? {})) {
        const input = node.inputs?.find((slot) => slot.name === name);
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

import { originOf } from "../_awiw_core/input_sources.js";
import { indexLiveGraph } from "../_awiw_core/live_graph.js";
import { typeOf, widgetOf } from "../_awiw_core/preset_flow.js";
import { isImageRefinerNodeId, isUpscaleStudioNodeId } from "../_awiw_core/wireless_autolink.js";

// The samplers a picture went through, nearest first. The archive writes down the settings of one of them.

const SETTINGS = { sampler: ["sampler_name", "sampler"], scheduler: ["scheduler", "scheduler_name"], steps: ["steps", "num_steps", "step_count"] };


/** A "Get" node of the Set/Get packs has no wire: it goes on from the "Set" node of the same name. */
function setNodeOf(node, records) {
    const nameOf = (item) => String(item.widgets?.[0]?.value ?? item.properties?.previousName ?? "").trim();
    if (typeOf(node) !== "GetNode" || !nameOf(node)) return null;
    const found = records.filter((record) => record.active !== false && record.graph === node.graph && typeOf(record.node) === "SetNode" && nameOf(record.node) === nameOf(node));
    return found.length === 1 ? found[0].node : null;
}


function before(node, records, app) {
    const relay = setNodeOf(node, records);
    return [...(relay ? [relay] : []), ...(node.inputs ?? []).map((input) => originOf(node, input.name, app))].filter(Boolean);
}


function samples(node) {
    const kind = typeOf(node).toLowerCase(), has = (name) => node.inputs?.some((input) => String(input.name).toLowerCase() === name);
    if (/select|scheduler/.test(kind) && !["latent_image", "samples", "positive", "negative", "noise", "guider", "sampler"].some(has)) return false;
    const standard = ["model", "positive", "negative", "latent_image", "samples"].some(has);
    const named = (kind.includes("sampler") && !kind.includes("loader")) || ["steps", "sampler_name", "scheduler"].some(has);
    return (standard && named) || ["noise", "guider", "sampler", "sigmas"].filter(has).length >= 3;
}


/** A setting as the node has it, or as the node its input comes from has it. */
function setting(node, names, records, app, deep = 8) {
    const input = node.inputs?.find((slot) => names.includes(slot.name) && slot.link != null);
    const from = input ? originOf(node, input.name, app) : setNodeOf(node, records);
    const found = from && deep ? setting(from, [...names, "value", "number", "string"], records, app, deep - 1) : null;
    return found ?? names.map((name) => widgetOf(node, name)?.value).find((value) => ["string", "number"].includes(typeof value)) ?? null;
}


export function samplerStages(first, app) {
    const root = first?.graph?.rootGraph ?? first?.graph;
    if (!root) return [];
    const records = indexLiveGraph(root), seen = new Set([first]), found = [];
    for (let row = [first]; row.length; row = row.flatMap((node) => before(node, records, app)).filter((node) => !seen.has(node) && seen.add(node))) {
        for (const node of row.filter(samples)) {
            const ran = node._samplerStudioController?.effectivePresentation?.()?.settings;
            const says = Object.entries(SETTINGS).map(([key, names]) => ran?.[names[0]] ?? ran?.[key] ?? setting(node, names, records, app));
            const kind = typeOf(node);
            found.push({
                id: String(records.find((record) => record.node === node)?.locator ?? node.id), name: node.title || kind,
                detail: says.map((value, index) => value === null ? "" : index === 2 ? `${value} steps` : String(value)).filter(Boolean).join(", "),
                // Refining and upscaling sample too, but the picture was not made there.
                after: isImageRefinerNodeId(kind) || isUpscaleStudioNodeId(kind) || kind.toLowerCase().includes("detailer"),
            });
        }
    }
    const made = found.filter((stage) => !stage.after);
    return made.length ? made : found;
}

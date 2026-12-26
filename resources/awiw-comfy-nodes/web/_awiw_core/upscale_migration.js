// Name-based migration keeps old settings out of the new native-only positions.
const UPSCALE_NODE_ID = "Anythingwhatiwant_UpscaleStudio";
const VIDEO_UPSCALE_NODE_ID = "Anythingwhatiwant_RTXVideoUpscale";
const UPSCALE_RESELECT_VALUE = "External SeedVR2 removed - select a native model and VAE";
const OLD_WIDGETS = Object.freeze([
    "backend", "core_model", "core_vae", "external_model", "external_vae",
    "scale_mode", "custom_scale", "max_edge", "steps", "cfg", "sampler_name",
    "scheduler", "color_correction", "tile_size", "tile_overlap",
    "external_device", "external_offload_device", "cache_model",
    "blocks_to_swap", "attention_mode", "seed_value",
]);
const REMOVED_INPUTS = new Set(["backend", "external_model", "external_vae",
    "external_device", "external_offload_device", "cache_model", "blocks_to_swap", "attention_mode"]);
const CURRENT_WIDGETS = Object.freeze(OLD_WIDGETS.filter(name => !REMOVED_INPUTS.has(name)));
// Saved since: + the video chunk; + chunk, engine and RTX; without the chunk; with the upscale model.
const SAVED_LENGTHS = [0, 1, 3, 4].map(more => CURRENT_WIDGETS.length + more);

/** RTX was the only engine, on a canvas of its own size. */
function migrateVideoUpscaleNode(node) {
    if (Array.isArray(node.widgets_values) && node.widgets_values.length === 4) node.widgets_values.push("rtx-vsr", "custom");
}

/** Pictures only: the video settings go. A connected video stays visible, so the node can say where it belongs. */
function dropVideo(node) {
    const values = node.widgets_values, at = CURRENT_WIDGETS.length, outputs = node.outputs;
    if (values?.length > at && SAVED_LENGTHS.includes(values.length) && typeof values[at] !== "string") values.splice(at, 1);
    if (Array.isArray(outputs) && outputs.length === 2 && outputs[1]?.name === "video" && !outputs[1].links?.length) outputs.pop();
}

function migrateUpscaleWorkflowNode(node, graph) {
    const values = node.widgets_values;
    if (values != null && !Array.isArray(values)) {
        throw new Error("Upscale Image: unrecognized saved settings; no settings were guessed.");
    }
    if (values?.length && ![OLD_WIDGETS.length, ...SAVED_LENGTHS].includes(values.length)) {
        throw new Error("Upscale Image: unrecognized saved widget order; no settings were guessed.");
    }
    const sockets = node.inputs;
    const links = Array.isArray(graph.links) ? graph.links : Object.values(graph.links ?? {});
    if (Array.isArray(sockets) && sockets.some(socket => REMOVED_INPUTS.has(socket?.name) && socket.link != null)) {
        throw new Error("Upscale Image: a removed external setting is connected; disconnect it and select native models again.");
    }
    if (Array.isArray(sockets)) {
        const removedSlots = new Set(sockets.map((socket, index) => REMOVED_INPUTS.has(socket?.name) ? index : -1));
        for (const link of links) {
            const [target, slot] = Array.isArray(link) ? [link[3], link[4]] : [link?.target_id, link?.target_slot];
            if (String(target) === String(node.id) && removedSlots.has(slot)) {
                throw new Error("Upscale Image: a removed external setting is connected; disconnect it and select native models again.");
            }
        }
    }
    if (values?.length === OLD_WIDGETS.length) {
        const old = Object.fromEntries(OLD_WIDGETS.map((name, index) => [name, values[index]]));
        if (!["auto", "core", "external"].includes(old.backend)) {
            throw new Error("Upscale Image: unknown legacy backend; select native models again.");
        }
        if (old.backend === "external") {
            node.properties ??= {};
            node.properties.awiw_upscale_studio_reselect_required = true;
            node.properties.awiw_upscale_studio_legacy_external_settings = Object.fromEntries(
                OLD_WIDGETS.filter(name => REMOVED_INPUTS.has(name)).map(name => [name, old[name]]));
            old.core_model = old.core_vae = UPSCALE_RESELECT_VALUE;
        }
        node.widgets_values = CURRENT_WIDGETS.map(name => old[name]);
    }
    dropVideo(node);
    if (SAVED_LENGTHS.includes(node.widgets_values?.length) && node.widgets_values.slice(0, 2).includes(UPSCALE_RESELECT_VALUE)) {
        node.properties ??= {};
        node.properties.awiw_upscale_studio_reselect_required = true;
    }
    if (!Array.isArray(sockets)) return;
    const kept = sockets.map((socket, index) => [index, socket]).filter(([, socket]) => !REMOVED_INPUTS.has(socket?.name)
        && !(socket?.name === "video" && socket.link == null));
    if (kept.length === sockets.length) return;
    const slotMap = new Map(kept.map(([oldIndex], newIndex) => [oldIndex, newIndex]));
    node.inputs = kept.map(([, socket]) => socket);
    for (const link of links) {
        if (Array.isArray(link) && link.length >= 6 && String(link[3]) === String(node.id)) {
            link[4] = slotMap.get(link[4]) ?? link[4];
        } else if (link && String(link.target_id) === String(node.id)) {
            link.target_slot = slotMap.get(link.target_slot) ?? link.target_slot;
        }
    }
}

export { UPSCALE_NODE_ID, VIDEO_UPSCALE_NODE_ID, migrateVideoUpscaleNode, UPSCALE_RESELECT_VALUE, CURRENT_WIDGETS, OLD_WIDGETS, migrateUpscaleWorkflowNode };

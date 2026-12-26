"""Lossless settings migration for the native-only Upscale Image schema."""

from copy import deepcopy

NODE_ID = "Anythingwhatiwant_UpscaleStudio"
VIDEO_NODE_ID = "Anythingwhatiwant_RTXVideoUpscale"
RESELECT_VALUE = "External SeedVR2 removed - select a native model and VAE"
OLD_WIDGETS = (
    "backend", "core_model", "core_vae", "external_model", "external_vae",
    "scale_mode", "custom_scale", "max_edge", "steps", "cfg", "sampler_name",
    "scheduler", "color_correction", "tile_size", "tile_overlap",
    "external_device", "external_offload_device", "cache_model",
    "blocks_to_swap", "attention_mode", "seed_value",
)
REMOVED_INPUTS = frozenset(("backend", "external_model", "external_vae",
    "external_device", "external_offload_device", "cache_model",
    "blocks_to_swap", "attention_mode"))
CURRENT_WIDGETS = tuple(name for name in OLD_WIDGETS if name not in REMOVED_INPUTS)
# Saved since: + the video chunk; + chunk, engine and RTX; without the chunk; with the upscale model.
SAVED_LENGTHS = tuple(len(CURRENT_WIDGETS) + more for more in (0, 1, 3, 4))


def migrate_video_upscale_node(node):
    """RTX was the only engine, on a canvas of its own size."""
    values = node.get("widgets_values")
    if isinstance(values, list) and len(values) == 4:
        values.extend(("rtx-vsr", "custom"))


def _drop_video(node):
    """Pictures only: the video settings go. A connected video stays visible, so the node can say where it belongs."""
    values, at = node.get("widgets_values"), len(CURRENT_WIDGETS)
    if isinstance(values, list) and len(values) in SAVED_LENGTHS and len(values) > at and not isinstance(values[at], str):
        del values[at]
    outputs = node.get("outputs")
    if isinstance(outputs, list) and len(outputs) == 2 and outputs[1].get("name") == "video" and not outputs[1].get("links"):
        outputs.pop()


def migrate_upscale_inputs(inputs, *, reselect_required=False):
    """Keep named native inputs; block old explicit external prompts in validation."""
    backend = inputs.get("backend", "core")
    if backend not in (None, "auto", "core", "external"):
        raise ValueError("Upscale Image: unknown or connected legacy backend; select native models again.")
    result = {name: value for name, value in inputs.items() if name not in REMOVED_INPUTS}
    if backend == "external" or reselect_required:
        result.update(core_model=RESELECT_VALUE, core_vae=RESELECT_VALUE)
    return result


def migrate_upscale_workflow_node(node, graph):
    values = node.get("widgets_values")
    if values is not None and not isinstance(values, list):
        raise ValueError("Upscale Image: unrecognized saved settings; no settings were guessed.")
    if values and len(values) not in (len(OLD_WIDGETS), *SAVED_LENGTHS):
        raise ValueError("Upscale Image: unrecognized saved widget order; no settings were guessed.")
    sockets = node.get("inputs")
    links = graph.get("links", [])
    links = list(links.values()) if isinstance(links, dict) else links if isinstance(links, list) else []
    if isinstance(sockets, list):
        for socket in sockets:
            if isinstance(socket, dict) and socket.get("name") in REMOVED_INPUTS and socket.get("link") is not None:
                raise ValueError("Upscale Image: a removed external setting is connected; disconnect it and select native models again.")
        removed_slots = {index for index, socket in enumerate(sockets)
                         if isinstance(socket, dict) and socket.get("name") in REMOVED_INPUTS}
        for link in links:
            target, slot = (link[3], link[4]) if isinstance(link, list) and len(link) >= 6 else (
                (link.get("target_id"), link.get("target_slot")) if isinstance(link, dict) else (None, None))
            if str(target) == str(node.get("id")) and slot in removed_slots:
                raise ValueError("Upscale Image: a removed external setting is connected; disconnect it and select native models again.")
    if values and len(values) == len(OLD_WIDGETS):
        old = dict(zip(OLD_WIDGETS, values))
        if old["backend"] not in ("auto", "core", "external"):
            raise ValueError("Upscale Image: unknown legacy backend; select native models again.")
        current = migrate_upscale_inputs(old)
        node["widgets_values"] = [current[name] for name in CURRENT_WIDGETS]
        if old["backend"] == "external":
            properties = node.setdefault("properties", {})
            properties["awiw_upscale_studio_reselect_required"] = True
            properties["awiw_upscale_studio_legacy_external_settings"] = {
                name: deepcopy(old[name]) for name in OLD_WIDGETS if name in REMOVED_INPUTS
            }
    _drop_video(node)
    current_values = node.get("widgets_values")
    if isinstance(current_values, list) and len(current_values) in SAVED_LENGTHS and RESELECT_VALUE in current_values[:2]:
        node.setdefault("properties", {})["awiw_upscale_studio_reselect_required"] = True
    if not isinstance(sockets, list):
        return
    kept = [(index, socket) for index, socket in enumerate(sockets)
            if not isinstance(socket, dict) or socket.get("name") not in REMOVED_INPUTS
            and not (socket.get("name") == "video" and socket.get("link") is None)]
    slot_map = {old_index: new_index for new_index, (old_index, _) in enumerate(kept)}
    if len(kept) == len(sockets):
        return
    node["inputs"] = [socket for _, socket in kept]
    for link in links:
        if isinstance(link, list) and len(link) >= 6 and str(link[3]) == str(node.get("id")):
            link[4] = slot_map.get(link[4], link[4])
        elif isinstance(link, dict) and str(link.get("target_id")) == str(node.get("id")):
            link["target_slot"] = slot_map.get(link.get("target_slot"), link.get("target_slot"))

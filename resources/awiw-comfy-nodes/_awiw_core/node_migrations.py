"""Canonical node identities and compatibility-only workflow migration.

The product runtime exposes only the canonical IDs below.  Historical Mini
and temporary V3 Preview IDs live in this module solely so saved workflows and
API prompts can be upgraded without keeping duplicate product nodes visible.
"""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
import logging
from typing import Any, Mapping
import unicodedata
import uuid

from .upscale_migration import (
    NODE_ID as UPSCALE_NODE_ID,
    VIDEO_NODE_ID as VIDEO_UPSCALE_NODE_ID,
    migrate_video_upscale_node,
    migrate_upscale_inputs,
    migrate_upscale_workflow_node,
)


LOGGER = logging.getLogger(__name__)


class ResolutionPresetMaterializationError(ValueError):
    """Raised when a stable Resolution preset cannot be snapshotted safely."""


class SamplerPresetMaterializationError(ValueError):
    """Raised when a stable Sampler preset cannot be snapshotted safely."""


@dataclass(frozen=True)
class CanonicalNodeSpec:
    node_id: str
    component: str
    module_name: str
    factory_name: str
    display_name: str
    stable_ids: tuple[str, ...]
    preview_ids: tuple[str, ...]
    internal: bool = False


CANONICAL_NODE_SPECS: tuple[CanonicalNodeSpec, ...] = (
    CanonicalNodeSpec(
        "Anythingwhatiwant_ModelStudio", "ModelStudio",
        ".nodes.model_studio", "create_model_studio", "Model Studio",
        ("Anythingwhatiwant_ModelStudioMini",),
        ("Anythingwhatiwant_ModelStudioV3Preview",),
    ),
    CanonicalNodeSpec(
        "Anythingwhatiwant_ResolutionStudio", "ResolutionStudio",
        ".nodes.resolution_studio", "create_resolution_studio",
        "Resolution Studio", ("Anythingwhatiwant_ResolutionPresetMini",),
        ("Anythingwhatiwant_ResolutionPresetV3Preview",),
    ),
    CanonicalNodeSpec(
        "Anythingwhatiwant_EmptyLatentStudio", "EmptyLatentStudio",
        ".nodes.empty_latent_studio",
        "create_empty_latent_studio", "Empty Latent Studio",
        ("Anythingwhatiwant_UniversalEmptyLatentMini",),
        ("Anythingwhatiwant_UniversalEmptyLatentV3Preview",),
    ),
    CanonicalNodeSpec(
        "Anythingwhatiwant_SamplerStudio", "SamplerStudio",
        ".nodes.sampler_studio", "create_sampler_studio",
        "Sampler Studio", ("Anythingwhatiwant_SamplerStudioMini",),
        ("Anythingwhatiwant_SamplerStudioV3Preview",),
    ),
    CanonicalNodeSpec(
        "Anythingwhatiwant_VAEDecodeStudio", "VAEDecodeStudio",
        ".nodes.vae_decode_studio", "create_vae_decode_studio",
        "VAE Decode Studio", ("Anythingwhatiwant_VAEDecodeMini",),
        ("Anythingwhatiwant_VAEDecodeV3Preview",),
    ),
    CanonicalNodeSpec(
        "Anythingwhatiwant_PromptEncoder", "PromptEncoder",
        ".nodes.prompt_encoder", "create_prompt_encoder",
        "Prompt Encoder", ("Anythingwhatiwant_PromptEncoderMini",),
        ("Anythingwhatiwant_PromptEncoderV3Preview",),
    ),
    CanonicalNodeSpec(
        "Anythingwhatiwant_LoRAStudio", "LoRAStudio",
        ".nodes.lora_studio", "create_lora_studio", "LoRA Studio",
        ("Anythingwhatiwant_LoRALoaderMini",),
        ("Anythingwhatiwant_LoRALoaderV3Preview",),
    ),
    CanonicalNodeSpec(
        "Anythingwhatiwant_SeedMemory", "SeedMemory",
        ".nodes.seed_memory", "create_seed_memory", "Seed Memory",
        ("Anythingwhatiwant_SeedMemoryMini",),
        ("Anythingwhatiwant_SeedMemoryV3Preview",),
    ),
    CanonicalNodeSpec(
        "Anythingwhatiwant_UpscaleStudio", "UpscaleStudio",
        ".nodes.upscale_studio", "create_upscale_studio",
        "Upscale Image", ("Anythingwhatiwant_UpscaleStudio",),
        ("Anythingwhatiwant_UpscaleStudioV3Preview",),
    ),
    CanonicalNodeSpec(
        "Anythingwhatiwant_RTXVideoUpscale", "VideoUpscale",
        ".nodes.video_upscale", "create_video_upscale",
        "Upscale Video", (), (),
    ),
    CanonicalNodeSpec(
        "Anythingwhatiwant_ModelBlendCells", "ModelBlendCells",
        ".nodes.model_blend_cells", "create_model_blend_cells",
        "Model Blend Cells", (), (), internal=True,
    ),
    CanonicalNodeSpec(
        "Anythingwhatiwant_ImagePreview", "ImagePreview",
        ".nodes.image_preview", "create_image_preview",
        "Image Preview", ("Anythingwhatiwant_PreviewImageMini",),
        ("Anythingwhatiwant_PreviewImageV3Preview",),
    ),
    CanonicalNodeSpec(
        "Anythingwhatiwant_GenerationArchive", "GenerationArchive",
        ".nodes.generation_archive",
        "create_generation_archive", "Generation Archive",
        ("Anythingwhatiwant_GenerationArchiveMini",),
        ("Anythingwhatiwant_GenerationArchiveV3Preview",),
    ),
)


CANONICAL_NODE_IDS = tuple(spec.node_id for spec in CANONICAL_NODE_SPECS)
ALIAS_TO_SPEC: dict[str, CanonicalNodeSpec] = {
    alias: spec
    for spec in CANONICAL_NODE_SPECS
    for alias in (*spec.stable_ids, *spec.preview_ids)
    if alias != spec.node_id
}
PREVIEW_NODE_ALIASES = frozenset(
    alias for spec in CANONICAL_NODE_SPECS for alias in spec.preview_ids
)
STABLE_NODE_ALIASES = frozenset(
    alias
    for spec in CANONICAL_NODE_SPECS
    for alias in spec.stable_ids
    if alias != spec.node_id
)
CANONICAL_STATE_PROPERTY_ALIASES = {
    "awiw_resolution_preset_state": "awiw_resolution_studio_state",
    "awiw_universal_empty_latent_state": "awiw_empty_latent_studio_state",
    "awiw_lora_loader_state": "awiw_lora_studio_state",
}


def canonical_node_id(node_id: Any) -> str:
    value = str(node_id or "")
    spec = ALIAS_TO_SPEC.get(value)
    return spec.node_id if spec else value


def _move_compatibility_key(
    values: dict[str, Any], legacy_key: str, canonical_key: str
) -> None:
    """Move one legacy key without overwriting an already canonical value."""

    if legacy_key not in values:
        return
    if canonical_key not in values:
        values[canonical_key] = values[legacy_key]
    values.pop(legacy_key, None)


def _legacy_sampler_preset_id(name: Any) -> str:
    text = str(name or "").strip() or "Stored preset"
    folded = (
        unicodedata.normalize("NFC", text)
        .lower()
        .replace("ß", "ss")
        .replace("ς", "σ")
    )
    return "user:" + str(
        uuid.uuid5(
            uuid.NAMESPACE_URL,
            f"anythingwhatiwant/sampler-preset/{folded}",
        )
    )


def _resolution_preset_snapshot(name: Any) -> tuple[str, int, int, str]:
    selected = str(name or "").strip()
    try:
        try:
            from ..features.ResolutionStudio import _find_preset, _read_document
        except ImportError:
            from features.ResolutionStudio import _find_preset, _read_document

        _, record = _find_preset(_read_document(), selected)
        alignment = int(record["alignment"])
        return (
            str(record["name"]),
            int(record["width"]),
            int(record["height"]),
            "off" if alignment == 0 else str(alignment),
        )
    except (ImportError, KeyError, OSError, TypeError, ValueError) as error:
        raise ResolutionPresetMaterializationError(
            "Could not materialize legacy resolution preset "
            f"{selected or '(empty)'!r}: {error}"
        ) from error


def _sampler_preset_snapshot(
    name: Any,
) -> tuple[str, str, int, float, str, str, float]:
    selected = str(name or "").strip()
    try:
        try:
            from ..features.SamplerStudio import _library_snapshot, _record_by_name
        except ImportError:
            from features.SamplerStudio import _library_snapshot, _record_by_name

        snapshot = _library_snapshot()
        record = _record_by_name(snapshot["presets"], selected)
        if record is None:
            raise ValueError(f"Preset does not exist: {selected}")
        settings = record["settings"]
        return (
            str(record["id"]),
            str(record["name"]),
            int(settings["steps"]),
            float(settings["cfg"]),
            str(settings["sampler_name"]),
            str(settings["scheduler"]),
            float(settings["denoise"]),
        )
    except (
        ImportError,
        KeyError,
        OSError,
        RuntimeError,
        TypeError,
        ValueError,
    ) as error:
        raise SamplerPresetMaterializationError(
            "Could not materialize legacy sampler preset "
            f"{selected or '(empty)'!r}: {error}"
        ) from error


def _sampler_preset_identity(name: Any) -> tuple[str, str]:
    selected = str(name or "").strip()
    try:
        preset_id, preset_name, *_recipe = _sampler_preset_snapshot(selected)
        return preset_id, preset_name
    except SamplerPresetMaterializationError:
        return _legacy_sampler_preset_id(selected), selected


def _migrate_stable_inputs(
    old_id: str,
    inputs: Mapping[str, Any],
) -> dict[str, Any]:
    migrated = dict(inputs)

    if old_id == "Anythingwhatiwant_ModelStudioMini":
        if not str(migrated.get("preset_id") or "").strip():
            migrated["preset_id"] = "manual"
        return migrated

    if old_id == "Anythingwhatiwant_ResolutionPresetMini":
        if str(migrated.get("mode", "preset")) != "preset":
            return migrated
        preset, width, height, alignment = _resolution_preset_snapshot(
            migrated.get("preset")
        )
        migrated.update(
            preset=preset,
            custom_width=width,
            custom_height=height,
            alignment=alignment,
            draft_name=preset,
        )
        return migrated

    if old_id == "Anythingwhatiwant_SamplerStudioMini":
        preset_name = str(migrated.get("preset") or "").strip()
        if str(migrated.get("mode", "auto")) == "preset":
            (
                preset_id,
                preset_name,
                steps,
                cfg,
                sampler_name,
                scheduler,
                denoise,
            ) = _sampler_preset_snapshot(preset_name)
            migrated.update(
                preset=preset_id,
                preset_name=preset_name,
                steps=steps,
                cfg=cfg,
                sampler_name=sampler_name,
                scheduler=scheduler,
                denoise=denoise,
            )
            return migrated
        preset_id, preset_name = _sampler_preset_identity(preset_name)
        migrated["preset_name"] = preset_name
        migrated["preset"] = preset_id
        return migrated

    if old_id == "Anythingwhatiwant_UniversalEmptyLatentMini":
        sync_enabled = bool(migrated.pop("resolution_sync", False))
        migrated.pop("resolution_source", None)
        synced_width = migrated.pop("synced_width", None)
        synced_height = migrated.pop("synced_height", None)
        if sync_enabled:
            if "width" not in migrated and synced_width is not None:
                migrated["width"] = synced_width
            if "height" not in migrated and synced_height is not None:
                migrated["height"] = synced_height
        return migrated

    return migrated


def _ambiguous_legacy_lora_prompt_origins(
    prompt: Mapping[str, Any],
) -> tuple[str, ...]:
    """Return legacy LoRA nodes whose two historical text outputs are used."""

    legacy_origins = {
        str(node_number)
        for node_number, node_struct in prompt.items()
        if isinstance(node_struct, Mapping)
        and str(node_struct.get("class_type") or "")
        == "Anythingwhatiwant_LoRALoaderMini"
    }
    if not legacy_origins:
        return ()

    slots_by_origin: dict[str, set[int]] = {
        origin: set() for origin in legacy_origins
    }
    for node_struct in prompt.values():
        if not isinstance(node_struct, Mapping):
            continue
        raw_inputs = node_struct.get("inputs")
        if not isinstance(raw_inputs, Mapping):
            continue
        for value in raw_inputs.values():
            if not isinstance(value, (list, tuple)) or len(value) != 2:
                continue
            origin = str(value[0])
            if origin not in slots_by_origin or isinstance(value[1], bool):
                continue
            try:
                slot = int(value[1])
            except (TypeError, ValueError, OverflowError):
                continue
            if slot in {2, 3}:
                slots_by_origin[origin].add(slot)
    return tuple(
        origin
        for origin, slots in slots_by_origin.items()
        if {2, 3}.issubset(slots)
    )


def migrate_prompt_request(json_data: Mapping[str, Any]) -> dict[str, Any]:
    """Return a canonicalized copy of a Comfy API prompt request."""

    migrated = deepcopy(dict(json_data))
    prompt = migrated.get("prompt")
    if not isinstance(prompt, dict):
        return migrated

    ambiguous_lora_origins = _ambiguous_legacy_lora_prompt_origins(prompt)
    if ambiguous_lora_origins:
        LOGGER.error(
            "Refusing canonical LoRA prompt migration because historical "
            "outputs 2 and 3 are both connected on node(s): %s",
            ", ".join(ambiguous_lora_origins),
        )
        return migrated

    extra_data = migrated.get("extra_data")
    extra_pnginfo = (
        extra_data.get("extra_pnginfo")
        if isinstance(extra_data, dict)
        else None
    )

    workflow = extra_pnginfo.get("workflow") if isinstance(extra_pnginfo, dict) else None
    upscale_reselection_ids = set()
    upscale_subgraph_reselection = False
    if isinstance(workflow, dict):
        for graph in _workflow_graphs(workflow):
            for saved_node in graph.get("nodes", []):
                if not isinstance(saved_node, dict):
                    continue
                saved_type = canonical_node_id(str(saved_node.get("type") or ""))
                if saved_type != UPSCALE_NODE_ID:
                    continue
                # Validate before accepting the API prompt. Metadata fallback
                # must not turn an ambiguous external workflow into a core run.
                migrate_upscale_workflow_node(saved_node, graph)
                properties = saved_node.get("properties") or {}
                reselect = properties.get("awiw_upscale_studio_reselect_required")
                if reselect:
                    upscale_reselection_ids.add(str(saved_node.get("id")))
                    upscale_subgraph_reselection |= graph is not workflow

    output_maps: dict[str, dict[int, int]] = {}
    for node_number, node_struct in prompt.items():
        if not isinstance(node_struct, dict):
            continue
        old_id = str(node_struct.get("class_type") or "")
        spec = ALIAS_TO_SPEC.get(old_id)
        effective_id = spec.node_id if spec is not None else old_id
        if spec is not None:
            node_struct["class_type"] = effective_id
        raw_inputs = node_struct.get("inputs")
        if isinstance(raw_inputs, dict):
            if spec is not None and old_id in STABLE_NODE_ALIASES:
                try:
                    migrated_inputs = _migrate_stable_inputs(
                        old_id, raw_inputs
                    )
                except ResolutionPresetMaterializationError as error:
                    LOGGER.error(
                        "Refusing canonical Resolution prompt migration: %s",
                        error,
                    )
                    return deepcopy(dict(json_data))
                except SamplerPresetMaterializationError as error:
                    LOGGER.error(
                        "Refusing canonical Sampler prompt migration: %s",
                        error,
                    )
                    return deepcopy(dict(json_data))
            else:
                migrated_inputs = dict(raw_inputs)
            if effective_id == UPSCALE_NODE_ID:
                migrated_inputs = migrate_upscale_inputs(migrated_inputs,
                    reselect_required=str(node_number) in upscale_reselection_ids or upscale_subgraph_reselection)
            node_struct["inputs"] = migrated_inputs
        if old_id == "Anythingwhatiwant_LoRALoaderMini":
            output_maps[str(node_number)] = {0: 0, 1: 1, 2: 2, 3: 2}

    for node_struct in prompt.values():
        if not isinstance(node_struct, dict):
            continue
        raw_inputs = node_struct.get("inputs")
        if not isinstance(raw_inputs, dict):
            continue
        for input_id, value in tuple(raw_inputs.items()):
            if not (
                isinstance(value, list)
                and len(value) == 2
                and str(value[0]) in output_maps
                and isinstance(value[1], int)
            ):
                continue
            mapped = output_maps[str(value[0])].get(value[1])
            if mapped is not None:
                raw_inputs[input_id] = [value[0], mapped]

    workflow = (
        extra_pnginfo.get("workflow")
        if isinstance(extra_pnginfo, dict)
        else None
    )
    if isinstance(workflow, dict):
        try:
            extra_pnginfo["workflow"] = migrate_workflow_graph(workflow)
        except ValueError as error:
            LOGGER.warning(
                "Could not canonicalize embedded workflow metadata: %s",
                error,
            )

    return migrated


_MODEL_OLD_WIDGETS = (
    "source_kind", "checkpoint_name", "diffusion_name", "weight_dtype",
    "clip_mode", "clip_name1", "clip_name2", "clip_type", "clip_device",
    "vae_mode", "vae_name", "context_channel", "custom_channel",
    "preset_id", "preset_name", "secondary_diffusion_name",
)
_MODEL_CANONICAL_WIDGETS = (
    "preset_id", "source_kind", "checkpoint_name", "diffusion_name",
    "clip_mode", "clip_name1", "clip_name2", "vae_mode", "vae_name",
    "weight_dtype", "clip_type", "clip_device", "context_channel",
    "custom_channel", "secondary_diffusion_name", "preset_name",
)


def _workflow_graphs(root: dict[str, Any]):
    pending: list[Any] = [root]
    seen: set[int] = set()
    while pending:
        graph = pending.pop()
        if not isinstance(graph, dict) or id(graph) in seen:
            continue
        seen.add(id(graph))
        yield graph
        nodes = graph.get("nodes")
        if isinstance(nodes, list):
            pending.extend(
                node.get("subgraph")
                for node in nodes
                if isinstance(node, dict)
                and isinstance(node.get("subgraph"), dict)
            )
        definitions = graph.get("definitions")
        sources = [
            definitions.get("subgraphs") if isinstance(definitions, dict) else None,
            graph.get("subgraphs"),
        ]
        for source in sources:
            if isinstance(source, list):
                pending.extend(source)
            elif isinstance(source, dict):
                pending.extend(source.values())


def _rewrite_source_types(value: Any, seen: set[int] | None = None) -> None:
    if not isinstance(value, (dict, list)):
        return
    if seen is None:
        seen = set()
    if id(value) in seen:
        return
    seen.add(id(value))
    if isinstance(value, list):
        for child in value:
            _rewrite_source_types(child, seen)
        return
    for key, child in tuple(value.items()):
        if key == "source_type" and isinstance(child, str):
            value[key] = canonical_node_id(child)
        else:
            _rewrite_source_types(child, seen)


def _migrate_model_widgets(node: dict[str, Any]) -> None:
    values = node.get("widgets_values")
    if not isinstance(values, list):
        return
    named = {
        name: values[index] if index < len(values) else None
        for index, name in enumerate(_MODEL_OLD_WIDGETS)
    }
    if not str(named.get("preset_id") or "").strip():
        named["preset_id"] = "manual"
    node["widgets_values"] = [
        named.get(name) for name in _MODEL_CANONICAL_WIDGETS
    ]


def _migrate_sampler_widgets(node: dict[str, Any]) -> None:
    values = node.get("widgets_values")
    if not isinstance(values, list):
        return
    padded = [*values[:9]]
    while len(padded) < 9:
        padded.append(None)
    preset_name = str(padded[2] or "").strip()
    if str(padded[1] or "auto") == "preset":
        (
            preset_id,
            preset_name,
            steps,
            cfg,
            sampler_name,
            scheduler,
            denoise,
        ) = _sampler_preset_snapshot(preset_name)
        node["widgets_values"] = [
            padded[0], "fixed", padded[1],
            preset_id,
            steps,
            cfg,
            sampler_name,
            scheduler,
            denoise,
            padded[8],
            preset_name,
        ]
        return
    preset_id, preset_name = _sampler_preset_identity(preset_name)
    node["widgets_values"] = [
        padded[0], "fixed", padded[1],
        preset_id,
        *padded[3:],
        preset_name,
    ]


def _migrate_resolution_widgets(node: dict[str, Any]) -> None:
    values = node.get("widgets_values")
    if not isinstance(values, list):
        return
    if str(values[0] if values else "preset") != "preset":
        return
    preset, width, height, alignment = _resolution_preset_snapshot(
        values[1] if len(values) > 1 else ""
    )
    next_values = list(values)
    while len(next_values) < 8:
        next_values.append(None)
    next_values[1] = preset
    next_values[2] = width
    next_values[3] = height
    next_values[4] = alignment
    next_values[7] = preset
    node["widgets_values"] = next_values


def _input_linked(node: dict[str, Any], name: str) -> bool:
    inputs = node.get("inputs")
    if not isinstance(inputs, list):
        return False
    return any(
        isinstance(item, dict)
        and item.get("name") == name
        and item.get("link") is not None
        for item in inputs
    )


def _migrate_empty_latent_widgets(node: dict[str, Any]) -> None:
    values = node.get("widgets_values")
    if not isinstance(values, list):
        return
    next_values = [*values[:5]]
    while len(next_values) < 5:
        next_values.append(None)
    if len(values) > 5 and bool(values[5]):
        if len(values) > 7 and not _input_linked(node, "width"):
            next_values[2] = values[7]
        if len(values) > 8 and not _input_linked(node, "height"):
            next_values[3] = values[8]
    node["widgets_values"] = next_values


def _link_parts(link: Any) -> tuple[Any, Any, int | None]:
    if isinstance(link, list) and len(link) >= 3:
        try:
            slot = int(link[2])
        except (TypeError, ValueError):
            slot = None
        return link[0], link[1], slot
    if isinstance(link, dict):
        try:
            slot = int(link.get("origin_slot"))
        except (TypeError, ValueError):
            slot = None
        return link.get("id"), link.get("origin_id"), slot
    return None, None, None


def _set_link_origin_slot(link: Any, slot: int) -> None:
    if isinstance(link, list) and len(link) >= 3:
        link[2] = slot
    elif isinstance(link, dict):
        link["origin_slot"] = slot


def _migrate_lora_outputs(node: dict[str, Any], graph: dict[str, Any]) -> None:
    outputs = node.get("outputs")
    if not isinstance(outputs, list) or len(outputs) < 3:
        return
    graph_links_value = graph.get("links")
    if isinstance(graph_links_value, list):
        graph_links = graph_links_value
    elif isinstance(graph_links_value, dict):
        graph_links = list(graph_links_value.values())
    else:
        graph_links = []
    node_id = str(node.get("id") or "")

    def linked_ids(slot: int, output: Any) -> set[Any]:
        result = set(output.get("links") or []) if isinstance(output, dict) else set()
        for link in graph_links:
            link_id, origin_id, origin_slot = _link_parts(link)
            if str(origin_id or "") == node_id and origin_slot == slot:
                result.add(link_id)
        result.discard(None)
        return result

    third = outputs[2]
    fourth = outputs[3] if len(outputs) > 3 else None
    third_links = linked_ids(2, third)
    fourth_links = linked_ids(3, fourth)
    if fourth is not None and third_links and fourth_links:
        raise ValueError(
            "Legacy LoRA trigger_words and loaded_loras outputs are both "
            "connected; reconnect one branch deliberately before migration"
        )
    for link in graph_links:
        _link_id, origin_id, origin_slot = _link_parts(link)
        if str(origin_id or "") == node_id and origin_slot == 3:
            _set_link_origin_slot(link, 2)
    if isinstance(third, dict):
        third.update(
            name="lora_prompt",
            label="lora_prompt",
            type="STRING",
            links=list(dict.fromkeys([*third_links, *fourth_links])) or None,
        )
    if fourth is not None:
        outputs.pop(3)


def _migrate_workflow_node(
    node: dict[str, Any], graph: dict[str, Any]
) -> None:
    for legacy_key, canonical_key in (
        CANONICAL_STATE_PROPERTY_ALIASES.items()
    ):
        _move_compatibility_key(node, legacy_key, canonical_key)
    old_id = str(node.get("type") or "")
    spec = ALIAS_TO_SPEC.get(old_id)
    if spec is not None and old_id in STABLE_NODE_ALIASES:
        if old_id == "Anythingwhatiwant_ModelStudioMini":
            _migrate_model_widgets(node)
        elif old_id == "Anythingwhatiwant_ResolutionPresetMini":
            _migrate_resolution_widgets(node)
        elif old_id == "Anythingwhatiwant_SamplerStudioMini":
            _migrate_sampler_widgets(node)
        elif old_id == "Anythingwhatiwant_UniversalEmptyLatentMini":
            _migrate_empty_latent_widgets(node)
        elif old_id == "Anythingwhatiwant_LoRALoaderMini":
            _migrate_lora_outputs(node, graph)
    if spec is not None:
        if node.get("title") == f"{spec.display_name} V3 Preview":
            node["title"] = spec.display_name
        node["type"] = spec.node_id
    effective_id = str(node.get("type") or old_id)
    if effective_id == UPSCALE_NODE_ID:
        migrate_upscale_workflow_node(node, graph)
    elif effective_id == VIDEO_UPSCALE_NODE_ID:
        migrate_video_upscale_node(node)
    properties = node.get("properties")
    if isinstance(properties, dict):
        for legacy_key, canonical_key in (
            CANONICAL_STATE_PROPERTY_ALIASES.items()
        ):
            _move_compatibility_key(
                properties, legacy_key, canonical_key
            )
        search_name = properties.get("Node name for S&R")
        if isinstance(search_name, str):
            properties["Node name for S&R"] = canonical_node_id(search_name)
        _rewrite_source_types(properties)


def _migrate_mutable_workflow_graph(
    graph_data: dict[str, Any]
) -> dict[str, Any]:
    if not isinstance(graph_data, dict):
        return graph_data
    for graph in _workflow_graphs(graph_data):
        nodes = graph.get("nodes")
        if not isinstance(nodes, list):
            continue
        for node in nodes:
            if isinstance(node, dict):
                _migrate_workflow_node(node, graph)
    _rewrite_source_types(graph_data)
    return graph_data


def migrate_workflow_graph(
    graph_data: Mapping[str, Any]
) -> dict[str, Any]:
    """Return a canonicalized deep copy of one saved workflow graph."""

    return _migrate_mutable_workflow_graph(deepcopy(dict(graph_data)))


def migrate_workflow_graph_in_place(
    graph_data: dict[str, Any]
) -> dict[str, Any]:
    """Transactionally canonicalize a workflow while preserving root identity."""

    if not isinstance(graph_data, dict):
        return graph_data
    migrated = migrate_workflow_graph(graph_data)
    graph_data.clear()
    graph_data.update(migrated)
    return graph_data


def register_prompt_migration_handler() -> bool:
    """Install one idempotent pre-validation prompt migration handler."""

    try:
        from server import PromptServer
    except ImportError:
        return False
    server = getattr(PromptServer, "instance", None)
    if server is None:
        return False
    marker = "_anythingwhatiwant_canonical_prompt_migration_v1"
    if getattr(server, marker, False):
        return True
    server.add_on_prompt_handler(migrate_prompt_request)
    setattr(server, marker, True)
    return True


def _replacement_mapping(old_id: str) -> tuple[list[dict[str, Any]] | None, list[str] | None]:
    if old_id == "Anythingwhatiwant_ModelStudioMini":
        names = [
            "source_kind", "checkpoint_name", "diffusion_name",
            "weight_dtype", "clip_mode", "clip_name1", "clip_name2",
            "clip_type", "clip_device", "vae_mode", "vae_name",
            "context_channel", "custom_channel", "preset_id", "preset_name",
            "secondary_diffusion_name",
        ]
        return ([{"new_id": name, "old_id": name} for name in names], names)
    if old_id == "Anythingwhatiwant_UniversalEmptyLatentMini":
        names = [
            "mode", "family", "manual_width", "manual_height", "batch_size",
        ]
        return ([{"new_id": name, "old_id": name} for name in names], names)
    return None, None


async def register_node_replacements() -> int:
    """Publish compatibility hints through ComfyUI's official replacement API."""

    try:
        from comfy_api.latest import ComfyAPI, io
        from server import PromptServer
    except ImportError:
        return 0
    if getattr(PromptServer, "instance", None) is None:
        return 0
    api = ComfyAPI()
    count = 0
    for old_id, spec in ALIAS_TO_SPEC.items():
        if old_id in {
            "Anythingwhatiwant_LoRALoaderMini",
            "Anythingwhatiwant_ResolutionPresetMini",
            "Anythingwhatiwant_SamplerStudioMini",
            "Anythingwhatiwant_UpscaleStudioV3Preview",
        }:
            # These stable aliases require transactional, data-dependent
            # migration. LoRA may have two incompatible connected outputs;
            # Resolution and Sampler must snapshot the current named preset;
            # Upscale must preserve widget order and block removed backends.
            # An official replacement runs afterwards and could silently
            # canonicalize a graph the custom migrator deliberately refused.
            continue
        input_mapping, old_widget_ids = _replacement_mapping(old_id)
        await api.node_replacement.register(
            io.NodeReplace(
                new_node_id=spec.node_id,
                old_node_id=old_id,
                old_widget_ids=old_widget_ids,
                input_mapping=input_mapping,
                output_mapping=None,
            )
        )
        count += 1
    return count


__all__ = [
    "ALIAS_TO_SPEC",
    "CANONICAL_NODE_IDS",
    "CANONICAL_NODE_SPECS",
    "CanonicalNodeSpec",
    "PREVIEW_NODE_ALIASES",
    "STABLE_NODE_ALIASES",
    "canonical_node_id",
    "migrate_prompt_request",
    "migrate_workflow_graph",
    "migrate_workflow_graph_in_place",
    "register_node_replacements",
    "register_prompt_migration_handler",
]

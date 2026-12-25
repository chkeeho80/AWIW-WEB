"""Save an image together with traceable ComfyUI generation metadata."""

from __future__ import annotations

import hashlib
import json
import logging
import math
import re
import struct
import threading
from collections import deque
from copy import deepcopy
from dataclasses import asdict, dataclass
from decimal import Decimal, InvalidOperation, ROUND_CEILING, ROUND_FLOOR, ROUND_HALF_UP
from datetime import datetime
from pathlib import Path
from typing import Any, Iterable
from uuid import uuid4

import numpy as np
from PIL import Image
from PIL.PngImagePlugin import PngInfo

try:
    from ..._awiw_core.asset_names import recover_catalog_name
    from ..._awiw_core.atomic_io import atomic_replace
    from ..._awiw_core.node_migrations import (
        canonical_node_id,
        canonicalize_any_value_to_text_runtime_entry,
        migrate_any_value_to_text_workflow_node_in_place,
    )
    from ..._awiw_core.storage_migration import (
        awiw_storage_path,
        legacy_storage_path,
        resolve_storage_path,
    )
except ImportError:  # Direct package import in tests and standalone installs.
    from _awiw_core.asset_names import recover_catalog_name
    from _awiw_core.atomic_io import atomic_replace
    from _awiw_core.node_migrations import (
        canonical_node_id,
        canonicalize_any_value_to_text_runtime_entry,
        migrate_any_value_to_text_workflow_node_in_place,
    )
    from _awiw_core.storage_migration import (
        awiw_storage_path,
        legacy_storage_path,
        resolve_storage_path,
    )


NUMBER_SLIDER_NODE_ID = "Anythingwhatiwant_NumberSlider"
NUMBER_SLIDER_NODE_IDS = frozenset({NUMBER_SLIDER_NODE_ID})
_NUMBER_SLIDER_NODE_IDS_CASEFOLDED = frozenset(
    node_id.casefold() for node_id in NUMBER_SLIDER_NODE_IDS
)
NUMBER_SLIDER_COPY_STATE_KEY = "awiw_number_slider_state"
SAMPLER_STUDIO_NODE_ID = "Anythingwhatiwant_SamplerStudio"
SAMPLER_STUDIO_NODE_IDS = frozenset({SAMPLER_STUDIO_NODE_ID})
_SAMPLER_STUDIO_NODE_IDS_CASEFOLDED = frozenset(
    node_id.casefold() for node_id in SAMPLER_STUDIO_NODE_IDS
)
SAMPLER_STUDIO_COPY_STATE_KEY = "awiw_sampler_studio_state"
SAMPLER_STUDIO_WIDGET_INDICES = {
    "seed_value": 0,
    "mode": 1,
    "steps": 3,
    "cfg": 4,
    "sampler_name": 5,
    "scheduler": 6,
    "denoise": 7,
}
EMBEDDED_IMAGE_PROCESSOR_NODE_IDS = frozenset({
    "anythingwhatiwant_imagerefiner",
    "anythingwhatiwant_upscalestudio",
})
ANY_VALUE_TO_TEXT_NODE_ID = "Anythingwhatiwant_AnyValueToText"
ANY_VALUE_TO_TEXT_NODE_IDS = frozenset({ANY_VALUE_TO_TEXT_NODE_ID})
_ANY_VALUE_TO_TEXT_NODE_IDS_CASEFOLDED = frozenset(
    node_id.casefold() for node_id in ANY_VALUE_TO_TEXT_NODE_IDS
)
ANY_VALUE_TO_TEXT_COPY_STATE_KEY = "awiw_any_value_to_text_state"
ANY_VALUE_TO_TEXT_RUNTIME_KIND = "any_value_to_text"
ANY_VALUE_TO_TEXT_MAX_STORED_CHARS = 262_144
RUNTIME_METADATA_KEY = "anythingwhatiwant_runtime_v1"
RUNTIME_SCHEMA_VERSION = 1
ARCHIVE_METADATA_KEY = "anythingwhatiwant_generation_archive"
ARCHIVE_SCHEMA_VERSION = 1
AUTO_SAMPLER = "auto"
DEFAULT_FILENAME_PREFIX = (
    "Anythingwhatiwant/%date:yyyy-MM-dd%/%time:HHmmss%_Generation"
)
MAX_PREFIX_LENGTH = 240
NUMBER_SLIDER_MAX_PRECISION = 4
SAMPLER_MAX_SEED = 0xFFFFFFFFFFFFFFFF

RESOLVED_LITERAL = "RESOLVED_LITERAL"
RESOLVED_PRIMITIVE = "RESOLVED_PRIMITIVE"
RESOLVED_UPSTREAM = "RESOLVED_UPSTREAM"
RESOLVED_OVERRIDE = "RESOLVED_OVERRIDE"
UNRESOLVED_RUNTIME = "UNRESOLVED_RUNTIME"
MISSING = "MISSING"
AMBIGUOUS = "AMBIGUOUS"

LOGGER = logging.getLogger(__name__)
HASH_CACHE_VERSION = 1
HASH_CHUNK_SIZE = 8 * 1024 * 1024
_HASH_CACHE_LOCK = threading.Lock()
_HASH_CACHE_DOCUMENTS: dict[str, dict[str, Any]] = {}
_SAVE_PATH_LOCK = threading.Lock()


FIELD_ALIASES: dict[str, tuple[str, ...]] = {
    "seed": ("seed", "seed_value", "noise_seed", "random_seed"),
    "steps": ("steps", "num_steps", "step_count"),
    "cfg": ("cfg", "cfg_scale", "guidance", "guidance_scale"),
    "sampler": ("sampler_name", "sampler"),
    "scheduler": ("scheduler", "scheduler_name"),
    "denoise": ("denoise", "denoise_strength"),
}

UPSTREAM_BRANCHES: dict[str, tuple[str, ...]] = {
    "seed": ("noise", "seed", "noise_seed"),
    "steps": ("sigmas", "scheduler", "steps"),
    "cfg": ("guider", "cfg", "guidance"),
    "sampler": ("sampler", "sampler_name"),
    "scheduler": ("sigmas", "scheduler"),
    "denoise": ("sigmas", "latent_image", "samples"),
}

MODEL_INPUT_ALIASES = (
    "model",
    "model_in",
    "base_model",
    "unet",
    "diffusion_model",
    "model1",
)
MODEL_FILENAME_ALIASES = (
    "ckpt_name",
    "unet_name",
    "checkpoint_name",
    "diffusion_model_name",
    "diffusion_name",
    "model_name",
)
MODEL_STUDIO_NODE_IDS = frozenset({
    "anythingwhatiwant_modelstudio",
})
# Serialized empty catalog choices used by Model Studio's optional inputs.
MODEL_STUDIO_EMPTY_ASSETS = frozenset({
    "__awiw_no_checkpoints_found__", "__awiw_no_diffusion_models_found__",
    "__awiw_no_text_encoders_found__", "__awiw_no_vae_files_found__",
})
LORA_STUDIO_NODE_IDS = frozenset({
    "anythingwhatiwant_lorastudio",
})
PROMPT_INPUT_ALIASES = {
    "positive": ("positive", "positive_prompt", "prompt", "text"),
    "negative": ("negative", "negative_prompt", "prompt", "text"),
}
GENERIC_VALUE_ALIASES = (
    "value",
    "number",
    "int",
    "float",
    "string",
    "text",
    "input",
    "any",
)
VIRTUAL_LINEAGE_INPUT = "__anythingwhatiwant_set_get_source"

LORA_TAG_PATTERN = re.compile(r"<\s*lora\s*:\s*([^<>]+?)\s*>", re.IGNORECASE)
CIVITAI_ADDNET_NAME_INVALID = re.compile(r"[^a-zA-Z0-9_.]+")
LORA_FILE_EXTENSIONS = (
    ".safetensors",
    ".ckpt",
    ".pt",
    ".pt2",
    ".bin",
    ".pth",
    ".pkl",
    ".sft",
)


class GenerationArchiveError(ValueError):
    """A user-facing extraction or save error."""


_ANY_VALUE_TO_TEXT_DEPENDENCY_PATTERN = re.compile(
    r"^awiw_any_value_to_text_(\d+)$"
)


@dataclass(frozen=True)
class ResolvedValue:
    value: Any
    status: str
    source_node_id: str | None = None
    source_input: str | None = None
    resolver: str = "prompt_graph"
    detail: str | None = None

    @property
    def resolved(self) -> bool:
        return self.status.startswith("RESOLVED_")

    def payload(self) -> dict[str, Any]:
        return asdict(self)


def _workflow_nodes(workflow: Any) -> list[dict[str, Any]]:
    raw_nodes = workflow.get("nodes", []) if isinstance(workflow, dict) else []
    if isinstance(raw_nodes, dict):
        raw_nodes = raw_nodes.values()
    if not isinstance(raw_nodes, Iterable) or isinstance(raw_nodes, (str, bytes)):
        return []
    return [node for node in raw_nodes if isinstance(node, dict)]


def _workflow_node_locators(workflow: Any) -> list[tuple[str, dict[str, Any]]]:
    """Flatten root and instantiated subgraph nodes using API locator syntax."""

    if not isinstance(workflow, dict):
        return []
    definitions = workflow.get("definitions", {})
    raw_subgraphs = definitions.get("subgraphs", []) if isinstance(definitions, dict) else []
    subgraphs = {
        str(item.get("id")): item
        for item in raw_subgraphs
        if isinstance(item, dict) and item.get("id") is not None
    } if isinstance(raw_subgraphs, list) else {}
    flattened: list[tuple[str, dict[str, Any]]] = []

    def visit(
        nodes: Iterable[dict[str, Any]],
        prefix: str = "",
        ancestry: frozenset[str] = frozenset(),
    ) -> None:
        for node in nodes:
            if not isinstance(node, dict) or node.get("id") is None:
                continue
            locator = f"{prefix}:{node['id']}" if prefix else str(node["id"])
            flattened.append((locator, node))
            definition_id = str(node.get("type") or "")
            definition = subgraphs.get(definition_id)
            if definition is None or definition_id in ancestry:
                continue
            child_nodes = definition.get("nodes", [])
            if isinstance(child_nodes, list):
                visit(child_nodes, locator, ancestry | {definition_id})

    visit(_workflow_nodes(workflow))
    return flattened


def _workflow_node_type(node: dict[str, Any]) -> str:
    return str(node.get("type") or node.get("class_type") or "")


def _is_workflow_node_type(node: dict[str, Any], expected: str) -> bool:
    return _workflow_node_type(node).strip().casefold() == expected.casefold()


def _is_number_slider_node_type(value: Any) -> bool:
    return str(value).strip().casefold() in _NUMBER_SLIDER_NODE_IDS_CASEFOLDED


def _is_sampler_studio_node_type(value: Any) -> bool:
    return str(value).strip().casefold() in _SAMPLER_STUDIO_NODE_IDS_CASEFOLDED


def _is_any_value_to_text_node_type(value: Any) -> bool:
    return (
        canonical_node_id(value).strip().casefold()
        in _ANY_VALUE_TO_TEXT_NODE_IDS_CASEFOLDED
    )


def _set_get_key(node: dict[str, Any], prefix: str) -> str | None:
    values = node.get("widgets_values")
    candidates: list[Any] = []
    if isinstance(values, (list, tuple)):
        candidates.extend(values)
    elif isinstance(values, dict):
        for name in ("name", "value", "constant", "Constant"):
            if name in values:
                candidates.append(values[name])

    for candidate in candidates:
        if isinstance(candidate, str) and candidate.strip():
            return candidate.strip()

    properties = node.get("properties")
    if isinstance(properties, dict):
        previous_name = properties.get("previousName")
        if isinstance(previous_name, str) and previous_name.strip():
            return previous_name.strip()

    title = str(node.get("title") or "")
    expected = f"{prefix}_"
    if title.casefold().startswith(expected.casefold()):
        fallback = title[len(expected) :].strip()
        if fallback:
            return fallback
    return None


def _workflow_links(workflow: Any) -> dict[str, tuple[str, int, str, int]]:
    raw_links = workflow.get("links", []) if isinstance(workflow, dict) else []
    if isinstance(raw_links, dict):
        raw_links = raw_links.values()
    if not isinstance(raw_links, Iterable) or isinstance(raw_links, (str, bytes)):
        return {}

    links: dict[str, tuple[str, int, str, int]] = {}
    for raw in raw_links:
        link_id: Any = None
        origin_id: Any = None
        origin_slot: Any = None
        target_id: Any = None
        target_slot: Any = None
        if isinstance(raw, (list, tuple)) and len(raw) >= 5:
            link_id, origin_id, origin_slot, target_id, target_slot = raw[:5]
        elif isinstance(raw, dict):
            link_id = raw.get("id")
            origin_id = raw.get("origin_id", raw.get("originId"))
            origin_slot = raw.get("origin_slot", raw.get("originSlot"))
            target_id = raw.get("target_id", raw.get("targetId"))
            target_slot = raw.get("target_slot", raw.get("targetSlot"))
        if None in (link_id, origin_id, origin_slot, target_id, target_slot):
            continue
        if isinstance(origin_slot, bool) or isinstance(target_slot, bool):
            continue
        try:
            links[str(link_id)] = (
                str(origin_id),
                int(origin_slot),
                str(target_id),
                int(target_slot),
            )
        except (TypeError, ValueError):
            continue
    return links


def _set_get_lineage_sources(
    workflow: Any, nodes: dict[str, dict[str, Any]]
) -> dict[str, list[Any]]:
    """Resolve UI-only GetNode edges to the producer feeding the matching SetNode."""

    workflow_nodes = _workflow_nodes(workflow)
    links = _workflow_links(workflow)
    if not workflow_nodes or not links:
        return {}

    set_nodes_by_key: dict[str, list[dict[str, Any]]] = {}
    get_nodes: list[dict[str, Any]] = []
    for workflow_node in workflow_nodes:
        if _is_workflow_node_type(workflow_node, "SetNode"):
            key = _set_get_key(workflow_node, "Set")
            if key:
                set_nodes_by_key.setdefault(key, []).append(workflow_node)
        elif _is_workflow_node_type(workflow_node, "GetNode"):
            get_nodes.append(workflow_node)

    set_sources: dict[str, list[Any]] = {}
    for key, matching_sets in set_nodes_by_key.items():
        if len(matching_sets) != 1:
            continue
        set_node = matching_sets[0]
        set_id = str(set_node.get("id"))
        source: list[Any] | None = None
        inputs = set_node.get("inputs", [])
        if isinstance(inputs, list):
            for workflow_input in inputs:
                if not isinstance(workflow_input, dict):
                    continue
                link = workflow_input.get("link")
                link_data = links.get(str(link)) if link is not None else None
                if link_data is None:
                    continue
                source = [link_data[0], link_data[1]]
                break
        if source is None:
            matching_links = [
                value for value in links.values() if value[2] == set_id
            ]
            if len(matching_links) == 1:
                source = [matching_links[0][0], matching_links[0][1]]
        if source is not None and str(source[0]) in nodes:
            set_sources[key] = source

    virtual_sources: dict[str, list[Any]] = {}
    for get_node in get_nodes:
        get_id = str(get_node.get("id"))
        key = _set_get_key(get_node, "Get")
        if get_id in nodes and key in set_sources:
            virtual_sources[get_id] = list(set_sources[key])
    return virtual_sources


def _prompt_nodes(
    prompt: Any, dynprompt: Any = None, workflow: Any = None
) -> dict[str, dict[str, Any]]:
    source = prompt if isinstance(prompt, dict) else {}
    nodes = {
        str(node_id): node
        for node_id, node in source.items()
        if isinstance(node, dict)
    }
    if dynprompt is not None:
        try:
            dynamic_ids = dynprompt.all_node_ids()
        except (AttributeError, TypeError):
            dynamic_ids = ()
        for node_id in dynamic_ids:
            try:
                node = dynprompt.get_node(node_id)
            except Exception:  # DynamicPrompt implementations own their lookup errors.
                continue
            if isinstance(node, dict):
                nodes[str(node_id)] = node

    for get_id, source in _set_get_lineage_sources(workflow, nodes).items():
        augmented = dict(nodes[get_id])
        inputs = dict(_node_inputs(augmented))
        inputs[VIRTUAL_LINEAGE_INPUT] = source
        augmented["inputs"] = inputs
        nodes[get_id] = augmented
    return nodes


def _node_inputs(node: Any) -> dict[str, Any]:
    inputs = node.get("inputs", {}) if isinstance(node, dict) else {}
    return inputs if isinstance(inputs, dict) else {}


def _class_type(node: Any) -> str:
    value = node.get("class_type", "") if isinstance(node, dict) else ""
    return str(value)


def _node_title(node: Any) -> str:
    if isinstance(node, dict):
        meta = node.get("_meta")
        if isinstance(meta, dict) and meta.get("title"):
            return str(meta["title"])
    return _class_type(node) or "Unknown node"


def _casefold_inputs(node: dict[str, Any]) -> dict[str, tuple[str, Any]]:
    return {
        str(name).casefold(): (str(name), value)
        for name, value in _node_inputs(node).items()
    }


def _find_input(
    node: dict[str, Any], aliases: Iterable[str]
) -> tuple[str, Any] | None:
    indexed = _casefold_inputs(node)
    for alias in aliases:
        match = indexed.get(alias.casefold())
        if match is not None:
            return match
    return None


def _is_link(value: Any, nodes: dict[str, dict[str, Any]]) -> bool:
    return (
        isinstance(value, (list, tuple))
        and len(value) == 2
        and str(value[0]) in nodes
        and isinstance(value[1], int)
        and not isinstance(value[1], bool)
    )


def _link_node_id(value: Any, nodes: dict[str, dict[str, Any]]) -> str | None:
    return str(value[0]) if _is_link(value, nodes) else None


def _ancestor_distances(
    nodes: dict[str, dict[str, Any]], start_reference: Any
) -> dict[str, int]:
    start_id = _link_node_id(start_reference, nodes)
    if start_id is None:
        return {}

    distances: dict[str, int] = {start_id: 0}
    queue: deque[str] = deque([start_id])
    while queue:
        node_id = queue.popleft()
        next_distance = distances[node_id] + 1
        for value in _node_inputs(nodes[node_id]).values():
            upstream_id = _link_node_id(value, nodes)
            if upstream_id is None or upstream_id in distances:
                continue
            distances[upstream_id] = next_distance
            queue.append(upstream_id)
    return distances


def _runtime_number_slider_values(
    extra_pnginfo: Any,
) -> dict[str, dict[str, Any]]:
    """Validate runtime draws published by Number Slider nodes."""

    if not isinstance(extra_pnginfo, dict):
        return {}
    sidecar = extra_pnginfo.get(RUNTIME_METADATA_KEY)
    if not (
        isinstance(sidecar, dict)
        and sidecar.get("schema_version") == RUNTIME_SCHEMA_VERSION
        and isinstance(sidecar.get("nodes"), dict)
    ):
        return {}

    values: dict[str, dict[str, Any]] = {}
    for raw_node_id, raw_entry in sidecar["nodes"].items():
        if not isinstance(raw_entry, dict):
            continue
        class_type = str(raw_entry.get("class_type", "")).strip()
        if (
            raw_entry.get("kind") != "number_slider"
            or not _is_number_slider_node_type(class_type)
            or raw_entry.get("was_randomized") is not True
            or not isinstance(raw_entry.get("is_int"), bool)
        ):
            continue
        value = raw_entry.get("value")
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            continue
        try:
            numeric_value = float(value)
        except (OverflowError, TypeError, ValueError):
            continue
        if not math.isfinite(numeric_value):
            continue
        is_int = raw_entry["is_int"]
        if is_int:
            if not numeric_value.is_integer():
                continue
            value = int(value)
        else:
            value = float(value)
        values[str(raw_node_id)] = {
            "kind": "number_slider",
            "class_type": class_type,
            "value": value,
            "is_int": is_int,
            "was_randomized": True,
        }
    return values


def _runtime_sampler_studio_values(
    extra_pnginfo: Any,
) -> dict[str, dict[str, Any]]:
    """Validate effective settings published by Sampler Studio nodes."""

    if not isinstance(extra_pnginfo, dict):
        return {}
    sidecar = extra_pnginfo.get(RUNTIME_METADATA_KEY)
    if not (
        isinstance(sidecar, dict)
        and sidecar.get("schema_version") == RUNTIME_SCHEMA_VERSION
        and isinstance(sidecar.get("nodes"), dict)
    ):
        return {}

    values: dict[str, dict[str, Any]] = {}
    for raw_node_id, raw_entry in sidecar["nodes"].items():
        class_type = (
            str(raw_entry.get("class_type", "")).strip()
            if isinstance(raw_entry, dict)
            else ""
        )
        if not isinstance(raw_entry, dict) or (
            raw_entry.get("kind") != "sampler_studio"
            or not _is_sampler_studio_node_type(class_type)
        ):
            continue
        steps = raw_entry.get("steps")
        cfg = raw_entry.get("cfg")
        denoise = raw_entry.get("denoise")
        sampler_name = raw_entry.get("sampler_name")
        scheduler = raw_entry.get("scheduler")
        seed = raw_entry.get("seed")
        seed_source = raw_entry.get("seed_source")
        if (
            isinstance(steps, bool)
            or not isinstance(steps, int)
            or not 1 <= steps <= 10_000
            or isinstance(cfg, bool)
            or not isinstance(cfg, (int, float))
            or not math.isfinite(float(cfg))
            or not 0.0 <= float(cfg) <= 100.0
            or isinstance(denoise, bool)
            or not isinstance(denoise, (int, float))
            or not math.isfinite(float(denoise))
            or not 0.0 <= float(denoise) <= 1.0
            or not isinstance(sampler_name, str)
            or not sampler_name.strip()
            or not isinstance(scheduler, str)
            or not scheduler.strip()
            or (
                seed is not None
                and (
                    isinstance(seed, bool)
                    or not isinstance(seed, int)
                    or not 0 <= seed <= SAMPLER_MAX_SEED
                )
            )
            or (seed_source is not None and not isinstance(seed_source, str))
        ):
            continue
        entry = {
            "kind": "sampler_studio",
            "class_type": class_type,
            "steps": steps,
            "cfg": float(cfg),
            "sampler_name": sampler_name,
            "scheduler": scheduler,
            "denoise": float(denoise),
        }
        if seed is not None:
            entry["seed"] = seed
            entry["seed_source"] = seed_source
        for field in (
            "preset_id",
            "preset_name",
            "model_source",
            "model_source_key",
            "model_family",
            "reason",
        ):
            candidate = raw_entry.get(field)
            if candidate is None or isinstance(candidate, str):
                entry[field] = candidate
        values[str(raw_node_id)] = entry
    return values


def _runtime_any_value_to_text_values(
    extra_pnginfo: Any,
) -> dict[str, dict[str, Any]]:
    """Validate persisted plain-text snapshots published by Any Value to Text."""

    if not isinstance(extra_pnginfo, dict):
        return {}
    sidecar = extra_pnginfo.get(RUNTIME_METADATA_KEY)
    if not (
        isinstance(sidecar, dict)
        and sidecar.get("schema_version") == RUNTIME_SCHEMA_VERSION
        and isinstance(sidecar.get("nodes"), dict)
    ):
        return {}

    values: dict[str, dict[str, Any]] = {}
    for raw_node_id, raw_entry in sidecar["nodes"].items():
        entry = canonicalize_any_value_to_text_runtime_entry(raw_entry)
        class_type = (
            str(entry.get("class_type", "")).strip()
            if isinstance(entry, dict)
            else ""
        )
        if not isinstance(entry, dict) or (
            entry.get("kind") != ANY_VALUE_TO_TEXT_RUNTIME_KIND
            or not _is_any_value_to_text_node_type(class_type)
        ):
            continue
        value = entry.get("value")
        value_type = entry.get("value_type")
        truncated = entry.get("truncated", False)
        if (
            not isinstance(value, str)
            or len(value) > ANY_VALUE_TO_TEXT_MAX_STORED_CHARS
            or not isinstance(value_type, str)
            or len(value_type) > 256
            or not isinstance(truncated, bool)
        ):
            continue
        values[str(raw_node_id)] = {
            "kind": ANY_VALUE_TO_TEXT_RUNTIME_KIND,
            "class_type": class_type,
            "value": value,
            "value_type": value_type,
            "truncated": truncated,
        }
    return values


def _archive_image_ancestor_ids(
    prompt: Any,
    dynprompt: Any,
    workflow: Any,
    archive_node_id: Any,
) -> tuple[dict[str, dict[str, Any]], set[str]]:
    """Return the queued nodes that actually feed this archive's IMAGE."""

    nodes = _prompt_nodes(prompt, dynprompt, workflow)
    archive_id = str(archive_node_id)
    archive_node = nodes.get(archive_id)
    if archive_node is None:
        return nodes, set()
    image_match = _find_input(archive_node, ("images", "image"))
    if image_match is None:
        return nodes, set()
    return nodes, set(_ancestor_distances(nodes, image_match[1]))


def _selected_runtime_number_values(
    prompt: Any,
    dynprompt: Any,
    workflow: Any,
    extra_pnginfo: Any,
    archive_node_id: Any,
) -> dict[str, dict[str, Any]]:
    runtime_values = _runtime_number_slider_values(extra_pnginfo)
    if not runtime_values:
        return {}
    nodes, ancestor_ids = _archive_image_ancestor_ids(
        prompt,
        dynprompt,
        workflow,
        archive_node_id,
    )
    return {
        node_id: entry
        for node_id, entry in runtime_values.items()
        if node_id in ancestor_ids
        and node_id in nodes
        and _is_number_slider_node_type(_class_type(nodes[node_id]))
        and _node_inputs(nodes[node_id]).get("randomize") is True
        and _node_inputs(nodes[node_id]).get("is_int") is entry["is_int"]
    }


def _selected_runtime_values(
    prompt: Any,
    dynprompt: Any,
    workflow: Any,
    extra_pnginfo: Any,
    archive_node_id: Any,
) -> dict[str, dict[str, Any]]:
    """Select validated queue-local values that feed this saved IMAGE."""

    selected = _selected_runtime_number_values(
        prompt,
        dynprompt,
        workflow,
        extra_pnginfo,
        archive_node_id,
    )
    workflow_any_value_to_text_ids = {
        locator
        for locator, node in _workflow_node_locators(workflow)
        if _is_any_value_to_text_node_type(_workflow_node_type(node))
    }
    selected.update(
        {
            node_id: entry
            for node_id, entry in _runtime_any_value_to_text_values(
                extra_pnginfo
            ).items()
            if node_id in workflow_any_value_to_text_ids
        }
    )
    sampler_values = _runtime_sampler_studio_values(extra_pnginfo)
    if not sampler_values:
        return selected
    nodes, ancestor_ids = _archive_image_ancestor_ids(
        prompt,
        dynprompt,
        workflow,
        archive_node_id,
    )
    selected.update(
        {
            node_id: entry
        for node_id, entry in sampler_values.items()
        if node_id in ancestor_ids
        and node_id in nodes
        and _is_sampler_studio_node_type(_class_type(nodes[node_id]))
        }
    )
    return selected


def _apply_runtime_values_to_prompt_nodes(
    nodes: dict[str, dict[str, Any]],
    runtime_values: dict[str, dict[str, Any]],
    allowed_node_ids: set[str] | None = None,
) -> None:
    """Materialize validated values without mutating source node dictionaries."""

    allowed = allowed_node_ids if allowed_node_ids is not None else set(runtime_values)
    for node_id, entry in runtime_values.items():
        node = nodes.get(node_id)
        if node_id not in allowed or not isinstance(node, dict):
            continue
        inputs = _node_inputs(node)
        updated_inputs = dict(inputs)
        if entry.get("kind") == "number_slider":
            if (
                not _is_number_slider_node_type(_class_type(node))
                or inputs.get("randomize") is not True
                or inputs.get("is_int") is not entry["is_int"]
            ):
                continue
            updated_inputs["randomize"] = False
            updated_inputs["value"] = entry["value"]
        elif entry.get("kind") == "sampler_studio":
            if not _is_sampler_studio_node_type(_class_type(node)):
                continue
            updated_inputs.update(
                {
                    "mode": "custom",
                    "steps": entry["steps"],
                    "cfg": entry["cfg"],
                    "sampler_name": entry["sampler_name"],
                    "scheduler": entry["scheduler"],
                    "denoise": entry["denoise"],
                }
            )
            if "seed" in entry:
                updated_inputs["seed_value"] = entry["seed"]
        elif entry.get("kind") == ANY_VALUE_TO_TEXT_RUNTIME_KIND:
            if not _is_any_value_to_text_node_type(_class_type(node)):
                continue
            updated_inputs["last_value"] = entry["value"]
        else:
            continue
        updated = dict(node)
        if entry.get("kind") == ANY_VALUE_TO_TEXT_RUNTIME_KIND:
            updated["class_type"] = ANY_VALUE_TO_TEXT_NODE_ID
        updated["inputs"] = updated_inputs
        nodes[node_id] = updated


def _apply_runtime_values_to_prompt_copy(
    prompt: dict[Any, Any],
    runtime_values: dict[str, dict[str, Any]],
) -> None:
    indexed = {
        str(node_id): node_id
        for node_id, node in prompt.items()
        if isinstance(node, dict)
    }
    string_nodes = {
        node_id: prompt[raw_node_id]
        for node_id, raw_node_id in indexed.items()
    }
    _apply_runtime_values_to_prompt_nodes(string_nodes, runtime_values)
    for node_id, node in string_nodes.items():
        prompt[indexed[node_id]] = node


def _apply_runtime_values_to_workflow(
    workflow: Any,
    runtime_values: dict[str, dict[str, Any]],
) -> set[str]:
    applied: set[str] = set()
    for node_id, node in _workflow_node_locators(workflow):
        entry = runtime_values.get(node_id)
        if entry is None:
            continue

        if entry.get("kind") == ANY_VALUE_TO_TEXT_RUNTIME_KIND:
            migrate_any_value_to_text_workflow_node_in_place(node)
            if not _is_any_value_to_text_node_type(_workflow_node_type(node)):
                continue
            widget_values = node.get("widgets_values")
            if isinstance(widget_values, dict):
                updated_values = dict(widget_values)
                updated_values["last_value"] = entry["value"]
                node["widgets_values"] = updated_values
            elif isinstance(widget_values, (list, tuple)):
                updated_values = list(widget_values)
                if updated_values:
                    updated_values[0] = entry["value"]
                else:
                    updated_values.append(entry["value"])
                node["widgets_values"] = updated_values
            else:
                node["widgets_values"] = [entry["value"]]
            node[ANY_VALUE_TO_TEXT_COPY_STATE_KEY] = {
                "version": 1,
                "values": {"last_value": entry["value"]},
                "has_value": True,
                "value_type": entry["value_type"],
                "truncated": entry.get("truncated", False),
            }
            applied.add(node_id)
            continue

        if entry.get("kind") == "sampler_studio":
            node_type = _workflow_node_type(node)
            if not _is_sampler_studio_node_type(node_type):
                continue
            widget_values = node.get("widgets_values")
            values_applied = False
            if isinstance(widget_values, dict):
                updated_values = dict(widget_values)
                updated_values.update(
                    {
                        "mode": "custom",
                        "steps": entry["steps"],
                        "cfg": entry["cfg"],
                        "sampler_name": entry["sampler_name"],
                        "scheduler": entry["scheduler"],
                        "denoise": entry["denoise"],
                    }
                )
                if "seed" in entry:
                    updated_values["seed_value"] = entry["seed"]
                node["widgets_values"] = updated_values
                values_applied = True
            elif (
                isinstance(widget_values, (list, tuple))
                and len(widget_values) > max(SAMPLER_STUDIO_WIDGET_INDICES.values())
            ):
                updated_values = list(widget_values)
                current_values = {
                    "mode": "custom",
                    "steps": entry["steps"],
                    "cfg": entry["cfg"],
                    "sampler_name": entry["sampler_name"],
                    "scheduler": entry["scheduler"],
                    "denoise": entry["denoise"],
                }
                if "seed" in entry:
                    current_values["seed_value"] = entry["seed"]
                for name, value in current_values.items():
                    updated_values[SAMPLER_STUDIO_WIDGET_INDICES[name]] = value
                node["widgets_values"] = updated_values
                values_applied = True

            copy_state = node.get(SAMPLER_STUDIO_COPY_STATE_KEY)
            copy_values = (
                copy_state.get("values")
                if isinstance(copy_state, dict)
                else None
            )
            if isinstance(copy_values, dict):
                updated_copy_state = dict(copy_state)
                # Older Sampler Studio revisions serialized a transient
                # ``effective`` presentation from the previous execution.
                # The archived workflow below is deliberately materialized as
                # CUSTOM, so retaining that stale AUTO/PRESET presentation
                # would make the restored node describe a different recipe.
                updated_copy_state.pop("effective", None)
                updated_copy_values = dict(copy_values)
                updated_copy_values.update(
                    {
                        "mode": "custom",
                        "steps": entry["steps"],
                        "cfg": entry["cfg"],
                        "sampler_name": entry["sampler_name"],
                        "scheduler": entry["scheduler"],
                        "denoise": entry["denoise"],
                    }
                )
                updated_copy_state["values"] = updated_copy_values
                updated_copy_state["custom"] = {
                    name: updated_copy_values[name]
                    for name in ("steps", "cfg", "sampler_name", "scheduler", "denoise")
                }
                node[SAMPLER_STUDIO_COPY_STATE_KEY] = updated_copy_state
                applied.add(node_id)
            elif values_applied:
                applied.add(node_id)
            continue

        if (
            entry.get("kind") != "number_slider"
            or not _is_number_slider_node_type(_workflow_node_type(node))
        ):
            continue

        widget_values = node.get("widgets_values")
        if isinstance(widget_values, (list, tuple)):
            if (
                len(widget_values) < 3
                or widget_values[0] is not entry["is_int"]
                or widget_values[1] is not True
            ):
                continue
            updated_values = list(widget_values)
            updated_values[1] = False
            updated_values[2] = entry["value"]
            node["widgets_values"] = updated_values
            applied.add(node_id)
        elif isinstance(widget_values, dict):
            if (
                widget_values.get("is_int") is not entry["is_int"]
                or widget_values.get("randomize") is not True
                or "value" not in widget_values
            ):
                continue
            updated_values = dict(widget_values)
            updated_values["randomize"] = False
            updated_values["value"] = entry["value"]
            node["widgets_values"] = updated_values
            applied.add(node_id)

        # Number Slider's DOM controller also serializes a named copy-state so
        # clone/paste can restore hidden native controls reliably. ComfyUI calls
        # that controller's onConfigure hook after widgets_values are restored,
        # so leaving this state stale would turn an archived FIXED snapshot back
        # into RANDOM when a PNG/WebP is dropped onto the canvas.
        if node_id in applied:
            copy_state = node.get(NUMBER_SLIDER_COPY_STATE_KEY)
            copy_values = (
                copy_state.get("values")
                if isinstance(copy_state, dict)
                else None
            )
            if isinstance(copy_values, dict):
                updated_copy_state = dict(copy_state)
                updated_copy_values = dict(copy_values)
                updated_copy_values["is_int"] = entry["is_int"]
                updated_copy_values["randomize"] = False
                updated_copy_values["value"] = entry["value"]
                updated_copy_state["values"] = updated_copy_values
                node[NUMBER_SLIDER_COPY_STATE_KEY] = updated_copy_state
    return applied


def _materialize_runtime_snapshot(
    prompt: Any,
    dynprompt: Any,
    extra_pnginfo: Any,
    archive_node_id: Any,
) -> tuple[Any, Any, dict[str, dict[str, Any]]]:
    """Create per-save prompt/workflow copies containing actual random draws."""

    workflow = (
        extra_pnginfo.get("workflow")
        if isinstance(extra_pnginfo, dict)
        else None
    )
    runtime_values = _selected_runtime_values(
        prompt,
        dynprompt,
        workflow,
        extra_pnginfo,
        archive_node_id,
    )
    cleaned_extra = extra_pnginfo
    if isinstance(extra_pnginfo, dict) and RUNTIME_METADATA_KEY in extra_pnginfo:
        cleaned_extra = dict(extra_pnginfo)
        cleaned_extra.pop(RUNTIME_METADATA_KEY, None)
    if not runtime_values:
        return prompt, cleaned_extra, {}

    try:
        prompt_copy = deepcopy(prompt) if isinstance(prompt, dict) else prompt
        if isinstance(extra_pnginfo, dict):
            extra_copy = dict(cleaned_extra)
            workflow_copy = deepcopy(workflow)
            if workflow is not None:
                extra_copy["workflow"] = workflow_copy
        else:
            extra_copy = extra_pnginfo
            workflow_copy = None
    except (TypeError, ValueError, RecursionError):
        LOGGER.warning(
            "Generation Archive could not copy workflow metadata for runtime snapshots."
        )
        return prompt, cleaned_extra, {}

    if workflow_copy is None:
        materialized_values = runtime_values
    else:
        applied_ids = _apply_runtime_values_to_workflow(
            workflow_copy,
            runtime_values,
        )
        materialized_values = {
            node_id: entry
            for node_id, entry in runtime_values.items()
            if node_id in applied_ids
        }
        skipped_ids = set(runtime_values) - applied_ids
        if skipped_ids:
            LOGGER.warning(
                "Generation Archive skipped malformed runtime snapshot nodes: %s",
                ", ".join(sorted(skipped_ids)),
            )

    if isinstance(prompt_copy, dict):
        _apply_runtime_values_to_prompt_copy(prompt_copy, materialized_values)
    return prompt_copy, extra_copy, materialized_values


def _looks_like_sampler(node: dict[str, Any]) -> bool:
    class_name = _class_type(node).casefold()
    inputs = {str(name).casefold() for name in _node_inputs(node)}
    execution_inputs = {
        "latent_image",
        "samples",
        "positive",
        "negative",
        "noise",
        "guider",
        "sampler",
    }
    # Scheduler providers such as BasicScheduler describe the sigma schedule
    # consumed by a sampler; they are not independent sampling stages.  Some
    # custom execution nodes include "scheduler" in their class name, so retain
    # those only when they expose an actual sampling input as well.
    if "scheduler" in class_name and not inputs.intersection(execution_inputs):
        return False
    if any(token in class_name for token in ("selector", "select")):
        if not inputs.intersection(execution_inputs):
            return False

    standard_signals = inputs.intersection(
        {"model", "positive", "negative", "latent_image", "samples"}
    )
    custom_signals = inputs.intersection({"noise", "guider", "sampler", "sigmas"})
    class_signal = "ksampler" in class_name or (
        "sampler" in class_name and "loader" not in class_name
    )
    return bool(standard_signals) and (
        class_signal
        or bool(inputs.intersection({"steps", "sampler_name", "scheduler"}))
    ) or len(custom_signals) >= 3


def _is_embedded_image_processor_sampler(node: dict[str, Any]) -> bool:
    """Identify image processors whose sampler controls are implementation details.

    Impact Pack detailers expose the same steps/CFG/sampler/scheduler controls as
    a KSampler, so the generic sampler heuristic correctly notices that they do
    perform sampling.  They are not, however, a competing *primary* generation
    stage when a regular sampler is already present in the IMAGE lineage.  The
    same applies to the pack's Image Refiner and Upscale Studio.  Their canonical
    V3 names no longer contain ``detailer``, so recognize their migrated IDs
    explicitly while retaining the third-party detailer fallback.  Class type is
    used deliberately because titles are user-editable.
    """

    class_type = _class_type(node)
    canonical = canonical_node_id(class_type).strip().casefold()
    return (
        canonical in EMBEDDED_IMAGE_PROCESSOR_NODE_IDS
        or "detailer" in class_type.casefold()
    )


def _sampler_candidates(
    nodes: dict[str, dict[str, Any]], distances: dict[str, int]
) -> list[dict[str, Any]]:
    candidates = [
        {
            "node_id": node_id,
            "title": _node_title(nodes[node_id]),
            "class_type": _class_type(nodes[node_id]),
            "distance": distance,
            "embedded_image_processor": _is_embedded_image_processor_sampler(
                nodes[node_id]
            ),
        }
        for node_id, distance in distances.items()
        if _looks_like_sampler(nodes[node_id])
    ]
    if any(not item["embedded_image_processor"] for item in candidates):
        candidates = [
            item for item in candidates if not item["embedded_image_processor"]
        ]
    for item in candidates:
        item.pop("embedded_image_processor", None)
    candidates.sort(key=lambda item: (item["distance"], item["node_id"]))
    return candidates


def _select_primary_sampler(
    nodes: dict[str, dict[str, Any]],
    distances: dict[str, int],
    configured_node_id: Any,
) -> tuple[str, list[dict[str, Any]]]:
    candidates = _sampler_candidates(nodes, distances)
    configured = str(configured_node_id or AUTO_SAMPLER).strip()
    if configured.casefold() == AUTO_SAMPLER:
        if len(candidates) == 1:
            return candidates[0]["node_id"], candidates
        if not candidates:
            raise GenerationArchiveError(
                "No sampler was found in the connected IMAGE lineage."
            )
        labels = ", ".join(
            f"{candidate['title']} (#{candidate['node_id']})"
            for candidate in candidates
        )
        raise GenerationArchiveError(
            "Multiple sampler stages were found. Choose the primary sampler "
            f"in configure before saving: {labels}"
        )

    if configured not in nodes:
        raise GenerationArchiveError(
            f"Primary sampler node #{configured} no longer exists. Refresh the selection."
        )
    if configured not in distances:
        raise GenerationArchiveError(
            f"Primary sampler node #{configured} is not upstream of this IMAGE input."
        )
    candidate_ids = {candidate["node_id"] for candidate in candidates}
    if configured not in candidate_ids:
        raise GenerationArchiveError(
            f"Selected node #{configured} is not a sampler candidate."
        )
    return configured, candidates


def _literal(
    value: Any,
    *,
    source_node_id: str,
    source_input: str,
    resolver: str = "literal_input",
    status: str = RESOLVED_LITERAL,
) -> ResolvedValue:
    return ResolvedValue(
        value=value,
        status=status,
        source_node_id=source_node_id,
        source_input=source_input,
        resolver=resolver,
    )


def _unresolved(
    status: str,
    *,
    source_node_id: str | None,
    source_input: str | None,
    detail: str,
    resolver: str = "prompt_graph",
) -> ResolvedValue:
    return ResolvedValue(
        value=None,
        status=status,
        source_node_id=source_node_id,
        source_input=source_input,
        resolver=resolver,
        detail=detail,
    )


def _number_slider_value(
    node_id: str, node: dict[str, Any], field: str
) -> ResolvedValue:
    inputs = _node_inputs(node)
    if bool(inputs.get("randomize", False)):
        return _unresolved(
            UNRESOLVED_RUNTIME,
            source_node_id=node_id,
            source_input="value",
            detail=(
                f"{_node_title(node)} creates its {field} value at runtime; "
                "connect an explicit override if that exact value must be archived."
            ),
            resolver="number_slider_runtime",
        )
    value = inputs.get("value")
    minimum = inputs.get("min_value")
    maximum = inputs.get("max_value")
    is_int = inputs.get("is_int")
    precision = inputs.get("precision")
    if (
        not isinstance(value, (int, float))
        or isinstance(value, bool)
        or not isinstance(minimum, (int, float))
        or isinstance(minimum, bool)
        or not isinstance(maximum, (int, float))
        or isinstance(maximum, bool)
        or not isinstance(is_int, bool)
    ):
        return _unresolved(
            UNRESOLVED_RUNTIME,
            source_node_id=node_id,
            source_input="value",
            detail="Number Slider fixed settings are linked or unavailable in the queued prompt.",
            resolver="number_slider_fixed",
        )
    try:
        value_decimal = Decimal(str(value))
        minimum_decimal = Decimal(str(minimum))
        maximum_decimal = Decimal(str(maximum))
        if not all(
            number.is_finite()
            for number in (value_decimal, minimum_decimal, maximum_decimal)
        ):
            raise ValueError("Number Slider values must be finite")
        if is_int:
            low = int(minimum_decimal.to_integral_value(rounding=ROUND_CEILING))
            high = int(maximum_decimal.to_integral_value(rounding=ROUND_FLOOR))
            if low > high:
                raise ValueError("Number Slider range contains no integer")
            rounded = int(value_decimal.to_integral_value(rounding=ROUND_HALF_UP))
            value = min(high, max(low, rounded))
        else:
            if (
                not isinstance(precision, (int, float))
                or isinstance(precision, bool)
                or not math.isfinite(float(precision))
                or not float(precision).is_integer()
            ):
                raise ValueError("Number Slider precision is unavailable")
            digits = int(precision)
            if not 0 <= digits <= NUMBER_SLIDER_MAX_PRECISION:
                raise ValueError("Number Slider precision is out of range")
            scale = Decimal(10) ** digits
            low_tick = int(
                (minimum_decimal * scale).to_integral_value(rounding=ROUND_CEILING)
            )
            high_tick = int(
                (maximum_decimal * scale).to_integral_value(rounding=ROUND_FLOOR)
            )
            if low_tick > high_tick:
                raise ValueError("Number Slider range contains no precision tick")
            rounded_tick = int(
                (value_decimal * scale).to_integral_value(rounding=ROUND_HALF_UP)
            )
            bounded_tick = min(high_tick, max(low_tick, rounded_tick))
            value = float(Decimal(bounded_tick) / scale)
    except (InvalidOperation, TypeError, ValueError):
        return _unresolved(
            UNRESOLVED_RUNTIME,
            source_node_id=node_id,
            source_input="value",
            detail="Number Slider fixed settings could not be reconstructed safely.",
            resolver="number_slider_fixed",
        )
    return _literal(
        value,
        source_node_id=node_id,
        source_input="value",
        resolver="number_slider_fixed",
        status=RESOLVED_PRIMITIVE,
    )


def _resolve_reference(
    nodes: dict[str, dict[str, Any]],
    value: Any,
    field: str,
    *,
    owner_node_id: str,
    owner_input: str,
    visited: set[tuple[str, str]],
) -> ResolvedValue:
    if not _is_link(value, nodes):
        if isinstance(value, (str, int, float, bool)) or value is None:
            return _literal(
                value,
                source_node_id=owner_node_id,
                source_input=owner_input,
            )
        return _unresolved(
            UNRESOLVED_RUNTIME,
            source_node_id=owner_node_id,
            source_input=owner_input,
            detail=f"{field} is not a serializable scalar value.",
        )

    source_id = str(value[0])
    source_node = nodes[source_id]
    marker = (source_id, field)
    if marker in visited:
        return _unresolved(
            UNRESOLVED_RUNTIME,
            source_node_id=source_id,
            source_input=None,
            detail=f"A cycle was found while resolving {field}.",
            resolver="cycle_guard",
        )
    next_visited = set(visited)
    next_visited.add(marker)

    class_name = _class_type(source_node)
    if _is_number_slider_node_type(class_name):
        return _number_slider_value(source_id, source_node, field)

    inputs = _node_inputs(source_node)
    if bool(inputs.get("randomize", False)) or bool(inputs.get("random", False)):
        return _unresolved(
            UNRESOLVED_RUNTIME,
            source_node_id=source_id,
            source_input=None,
            detail=(
                f"{_node_title(source_node)} computes {field} at runtime and the "
                "executed result is not present in PROMPT."
            ),
            resolver="runtime_node",
        )

    aliases = (
        FIELD_ALIASES.get(field, ())
        + GENERIC_VALUE_ALIASES
        + (VIRTUAL_LINEAGE_INPUT,)
    )
    source_match = _find_input(source_node, aliases)
    if source_match is not None:
        source_input, source_value = source_match
        result = _resolve_reference(
            nodes,
            source_value,
            field,
            owner_node_id=source_id,
            owner_input=source_input,
            visited=next_visited,
        )
        if result.resolved and result.status == RESOLVED_LITERAL:
            return ResolvedValue(
                value=result.value,
                status=RESOLVED_PRIMITIVE,
                source_node_id=result.source_node_id,
                source_input=result.source_input,
                resolver=f"linked:{class_name}",
            )
        return result

    class_hint = class_name.casefold()
    if any(token in class_hint for token in ("primitive", "literal", "constant")):
        scalar_inputs = [
            (name, candidate)
            for name, candidate in inputs.items()
            if isinstance(candidate, (str, int, float, bool))
        ]
        if len(scalar_inputs) == 1:
            name, candidate = scalar_inputs[0]
            return _literal(
                candidate,
                source_node_id=source_id,
                source_input=str(name),
                resolver=f"primitive:{class_name}",
                status=RESOLVED_PRIMITIVE,
            )

    return _unresolved(
        UNRESOLVED_RUNTIME,
        source_node_id=source_id,
        source_input=None,
        detail=(
            f"The runtime output of {_node_title(source_node)} cannot be derived "
            f"from its queued inputs for {field}."
        ),
        resolver=f"unsupported:{class_name}",
    )


def _search_upstream_field(
    nodes: dict[str, dict[str, Any]], sampler_id: str, field: str
) -> ResolvedValue:
    sampler = nodes[sampler_id]
    branch_aliases = UPSTREAM_BRANCHES.get(field, ())
    roots = [
        (name, value)
        for name, value in _node_inputs(sampler).items()
        if str(name).casefold() in {alias.casefold() for alias in branch_aliases}
        and _is_link(value, nodes)
    ]
    queue: deque[tuple[str, int]] = deque(
        (str(value[0]), 1) for _name, value in roots
    )
    visited: set[str] = set()
    results: list[tuple[int, ResolvedValue]] = []
    nearest: int | None = None

    while queue:
        node_id, distance = queue.popleft()
        if node_id in visited or (nearest is not None and distance > nearest):
            continue
        visited.add(node_id)
        node = nodes[node_id]
        match = _find_input(node, FIELD_ALIASES.get(field, ()))
        if match is not None:
            input_name, raw = match
            resolved = _resolve_reference(
                nodes,
                raw,
                field,
                owner_node_id=node_id,
                owner_input=input_name,
                visited={(sampler_id, field)},
            )
            if resolved.resolved:
                nearest = distance
                results.append((distance, resolved))
                continue
        for raw in _node_inputs(node).values():
            upstream_id = _link_node_id(raw, nodes)
            if upstream_id is not None and upstream_id not in visited:
                queue.append((upstream_id, distance + 1))

    unique: dict[str, ResolvedValue] = {}
    for _distance, resolved in results:
        key = json.dumps(resolved.value, ensure_ascii=False, sort_keys=True)
        unique.setdefault(key, resolved)
    if len(unique) == 1:
        resolved = next(iter(unique.values()))
        return ResolvedValue(
            value=resolved.value,
            status=RESOLVED_UPSTREAM,
            source_node_id=resolved.source_node_id,
            source_input=resolved.source_input,
            resolver=f"upstream:{resolved.resolver}",
        )
    if len(unique) > 1:
        return _unresolved(
            AMBIGUOUS,
            source_node_id=sampler_id,
            source_input=None,
            detail=f"Several upstream values could represent {field}.",
            resolver="upstream_search",
        )
    return _unresolved(
        MISSING,
        source_node_id=sampler_id,
        source_input=None,
        detail=f"The selected sampler does not expose {field} in its queued graph.",
        resolver="upstream_search",
    )


def _resolve_sampler_field(
    nodes: dict[str, dict[str, Any]], sampler_id: str, field: str
) -> ResolvedValue:
    sampler = nodes[sampler_id]
    match = _find_input(sampler, FIELD_ALIASES[field])
    if match is None:
        return _search_upstream_field(nodes, sampler_id, field)
    input_name, value = match
    return _resolve_reference(
        nodes,
        value,
        field,
        owner_node_id=sampler_id,
        owner_input=input_name,
        visited={(sampler_id, field)},
    )


def _lora_stack_strength(value: Any, default: float = 1.0) -> float:
    """Mirror LoRA Studio's persisted-strength normalization."""

    if isinstance(value, bool):
        return default
    try:
        parsed = float(value)
    except (TypeError, ValueError, OverflowError):
        return default
    if not math.isfinite(parsed):
        return default
    parsed = min(100.0, max(-100.0, parsed))
    return 0.0 if parsed == 0 else parsed


def _lora_stack_enabled(value: Any) -> bool:
    """Mirror LoRA Studio's defensive enabled-value handling."""

    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        try:
            parsed = float(value)
        except (TypeError, ValueError, OverflowError):
            return True
        if math.isfinite(parsed):
            return parsed != 0
    if isinstance(value, str):
        normalized = value.strip().casefold()
        if normalized in {"false", "0", "off", "no", "disabled"}:
            return False
        if normalized in {"true", "1", "on", "yes", "enabled"}:
            return True
    return True


def _lora_stack_records(
    node_id: str, raw_stack: Any
) -> list[dict[str, Any]] | None:
    """Return stack rows, or ``None`` when the legacy scalar is authoritative."""

    if raw_stack is None:
        return None
    if isinstance(raw_stack, str):
        if not raw_stack.strip():
            return None
        try:
            payload = json.loads(raw_stack)
        except (json.JSONDecodeError, TypeError, ValueError, RecursionError):
            return None
    elif isinstance(raw_stack, dict):
        # Accept already-decoded payloads defensively, even though the node's
        # socketless STRING input normally reaches PROMPT as serialized JSON.
        payload = raw_stack
    else:
        return None

    if (
        not isinstance(payload, dict)
        or isinstance(payload.get("version"), bool)
        or payload.get("version") != 1
        or not isinstance(payload.get("rows"), list)
    ):
        # Unsupported or malformed state follows the runtime loader's safe
        # compatibility path. Only a valid v1 document can authoritatively
        # suppress the legacy scalar selection with an empty row list.
        return None

    records: list[dict[str, Any]] = []
    for row in payload["rows"]:
        if not isinstance(row, dict) or not _lora_stack_enabled(
            row.get("enabled", True)
        ):
            continue
        name = row.get("name")
        if not isinstance(name, str) or not (name := name.strip()):
            continue
        strength_model = _lora_stack_strength(row.get("strength_model", 1.0))
        strength_clip = _lora_stack_strength(row.get("strength_clip", 1.0))
        if strength_model == 0.0 and strength_clip == 0.0:
            continue
        records.append(
            {
                "node_id": node_id,
                "name": name,
                "strength_model": strength_model,
                "strength_clip": strength_clip,
            }
        )
    return records


def _sampler_execution_input(
    nodes: dict[str, dict[str, Any]],
    sampler_id: str,
    aliases: tuple[str, ...],
    field: str,
) -> tuple[str, str, Any] | ResolvedValue:
    """Follow the sampler's guider, never unrelated scheduler/model branches."""

    node_id = sampler_id
    visited: set[str] = set()
    while node_id not in visited:
        visited.add(node_id)
        node = nodes[node_id]
        match = _find_input(node, aliases)
        if match is not None:
            return node_id, match[0], match[1]
        class_hint = _class_type(node).casefold()
        if field == "positive" and class_hint == "basicguider":
            match = _find_input(node, ("conditioning",))
            if match is not None:
                return node_id, match[0], match[1]
        if field == "negative" and class_hint in {"basicguider", "dualmodelguider"}:
            # These native guiders allow no negative text conditioning.
            return node_id, "negative", ""
        guider = _find_input(node, ("guider", VIRTUAL_LINEAGE_INPUT))
        if guider is None or not _is_link(guider[1], nodes):
            return _unresolved(
                MISSING if node_id == sampler_id else UNRESOLVED_RUNTIME,
                source_node_id=node_id,
                source_input=guider[0] if guider is not None else None,
                detail=f"{_node_title(node)} has no traceable {field} input.",
                resolver="sampler_guider_trace",
            )
        node_id = str(guider[1][0])
    return _unresolved(
        UNRESOLVED_RUNTIME,
        source_node_id=node_id,
        source_input="guider",
        detail=f"A cycle was found while resolving the sampler's {field} input.",
        resolver="cycle_guard",
    )


def _model_studio_filename(
    node_id: str, node: dict[str, Any], output_index: int
) -> ResolvedValue:
    source_kind_match = _find_input(node, ("source_kind",))
    source_kind = (
        str(source_kind_match[1]).strip().casefold()
        if source_kind_match is not None else "checkpoint"
    )
    input_name = "checkpoint_name"
    folder = "checkpoints"
    if source_kind == "diffusion":
        input_name, folder = "diffusion_name", "diffusion_models"
        secondary = _find_input(node, ("secondary_diffusion_name",))
        secondary_name = (
            secondary[1].strip()
            if secondary is not None and isinstance(secondary[1], str) else ""
        )
        if output_index == 3 and secondary_name and secondary_name not in MODEL_STUDIO_EMPTY_ASSETS:
            input_name = "secondary_diffusion_name"
    match = _find_input(node, (input_name,))
    filename = match[1].strip() if match is not None and isinstance(match[1], str) else ""
    if output_index not in (0, 3) or not filename or filename in MODEL_STUDIO_EMPTY_ASSETS:
        return _unresolved(
            UNRESOLVED_RUNTIME,
            source_node_id=node_id,
            source_input=input_name,
            detail="The Model Studio output has no traceable model filename.",
            resolver="model_loader_trace",
        )
    try:
        import folder_paths
        available = folder_paths.get_filename_list(folder)
    except (ImportError, AttributeError, KeyError, OSError, TypeError):
        # Standalone graph inspection can run without a live model catalog.
        available = ()
    try:
        filename = recover_catalog_name(filename, available, label="Archived model")
    except ValueError as error:
        return _unresolved(
            AMBIGUOUS,
            source_node_id=node_id,
            source_input=input_name,
            detail=str(error),
            resolver="model_catalog_recovery",
        )
    return _literal(
        filename,
        source_node_id=node_id,
        source_input=input_name,
        resolver="model_loader_trace",
        status=RESOLVED_UPSTREAM,
    )


def _trace_model(
    nodes: dict[str, dict[str, Any]], sampler_id: str
) -> tuple[ResolvedValue, list[dict[str, Any]]]:
    model_match = _sampler_execution_input(
        nodes, sampler_id, MODEL_INPUT_ALIASES, "model"
    )
    if isinstance(model_match, ResolvedValue):
        return model_match, []
    owner_id, model_input, model_reference = model_match
    if not _is_link(model_reference, nodes):
        if isinstance(model_reference, str) and model_reference:
            return (
                _literal(
                    model_reference,
                    source_node_id=owner_id,
                    source_input=model_input,
                    resolver="model_literal",
                ),
                [],
            )
        return (
            _unresolved(
                UNRESOLVED_RUNTIME,
                source_node_id=owner_id,
                source_input=model_input,
                detail="The model input is not linked to a traceable loader.",
                resolver="model_trace",
            ),
            [],
        )

    queue: deque[tuple[str, int]] = deque([(str(model_reference[0]), model_reference[1])])
    visited: set[tuple[str, int]] = set()
    loras: list[dict[str, Any]] = []
    while queue:
        node_id, output_index = queue.popleft()
        marker = (node_id, output_index)
        if marker in visited:
            continue
        visited.add(marker)
        node = nodes[node_id]
        inputs = _node_inputs(node)
        class_hint = _class_type(node).casefold()

        stack_loras: list[dict[str, Any]] | None = None
        if class_hint in LORA_STUDIO_NODE_IDS:
            stack_match = _find_input(node, ("lora_stack_json",))
            stack_loras = _lora_stack_records(
                node_id,
                stack_match[1] if stack_match is not None else None,
            )
            if stack_loras is not None:
                loras.extend(stack_loras)

        lora_match = (
            _find_input(node, ("lora_name", "lora", "lora_file"))
            if stack_loras is None
            else None
        )
        if lora_match is not None and isinstance(lora_match[1], str):
            strength_model = _find_input(
                node, ("strength_model", "model_strength", "strength")
            )
            strength_clip = _find_input(node, ("strength_clip", "clip_strength"))

            def resolved_strength(
                match: tuple[str, Any] | None, field: str
            ) -> Any:
                if match is None:
                    return None
                input_name, raw = match
                resolved = _resolve_reference(
                    nodes,
                    raw,
                    field,
                    owner_node_id=node_id,
                    owner_input=input_name,
                    visited={(node_id, field)},
                )
                return resolved.value if resolved.resolved else None

            loras.append(
                {
                    "node_id": node_id,
                    "name": lora_match[1],
                    "strength_model": resolved_strength(
                        strength_model, "lora_strength_model"
                    ),
                    "strength_clip": resolved_strength(
                        strength_clip, "lora_strength_clip"
                    ),
                }
            )

        if class_hint in MODEL_STUDIO_NODE_IDS:
            return _model_studio_filename(node_id, node, output_index), loras
        filename_match = _find_input(node, MODEL_FILENAME_ALIASES)
        if (
            filename_match is not None
            and isinstance(filename_match[1], str)
            and filename_match[1]
            and any(
                token in class_hint
                for token in ("loader", "checkpoint", "unet", "diffusion")
            )
        ):
            return (
                _literal(
                    filename_match[1],
                    source_node_id=node_id,
                    source_input=filename_match[0],
                    resolver="model_loader_trace",
                    status=RESOLVED_UPSTREAM,
                ),
                loras,
            )

        followed = False
        for alias in MODEL_INPUT_ALIASES:
            match = _find_input(node, (alias,))
            if match is None:
                continue
            if _is_link(match[1], nodes):
                upstream = (str(match[1][0]), match[1][1])
                queue.append(upstream)
                followed = True
        if not followed:
            for raw in inputs.values():
                if _is_link(raw, nodes):
                    queue.append((str(raw[0]), raw[1]))

    return (
        _unresolved(
            UNRESOLVED_RUNTIME,
            source_node_id=str(model_reference[0]),
            source_input=None,
            detail="A model object was found, but its loader filename was not traceable.",
            resolver="model_trace",
        ),
        loras,
    )


def _resolve_prompt_text(
    nodes: dict[str, dict[str, Any]],
    reference: Any,
    polarity: str,
    *,
    visited: set[str],
) -> ResolvedValue:
    if not _is_link(reference, nodes):
        if isinstance(reference, str):
            return _literal(
                reference,
                source_node_id=None,
                source_input=polarity,
                resolver="prompt_literal",
            )
        return _unresolved(
            UNRESOLVED_RUNTIME,
            source_node_id=None,
            source_input=polarity,
            detail=f"The {polarity} conditioning is not a traceable text value.",
            resolver="prompt_trace",
        )

    node_id = str(reference[0])
    if node_id in visited:
        return _unresolved(
            UNRESOLVED_RUNTIME,
            source_node_id=node_id,
            source_input=None,
            detail=f"A cycle was found while resolving the {polarity} prompt.",
            resolver="cycle_guard",
        )
    next_visited = set(visited)
    next_visited.add(node_id)
    node = nodes[node_id]
    inputs = _node_inputs(node)
    class_hint = _class_type(node).casefold()

    if "conditioningcombine" in class_hint or "conditioning combine" in class_hint:
        fragments: list[str] = []
        for name, raw in inputs.items():
            if "conditioning" not in str(name).casefold():
                continue
            resolved = _resolve_prompt_text(
                nodes, raw, polarity, visited=next_visited
            )
            if not resolved.resolved:
                return resolved
            if isinstance(resolved.value, str) and resolved.value:
                fragments.append(resolved.value)
        if fragments:
            return _literal(
                "\n".join(fragments),
                source_node_id=node_id,
                source_input=None,
                resolver="conditioning_fragments",
                status=RESOLVED_UPSTREAM,
            )

    aliases = PROMPT_INPUT_ALIASES[polarity]
    direct = _find_input(node, aliases)
    if direct is not None:
        input_name, raw = direct
        if isinstance(raw, str):
            return _literal(
                raw,
                source_node_id=node_id,
                source_input=input_name,
                resolver="conditioning_text",
                status=RESOLVED_UPSTREAM,
            )
        if _is_link(raw, nodes):
            source_id = str(raw[0])
            source_node = nodes[source_id]
            source_inputs = _node_inputs(source_node)
            dynamic_hint = _class_type(source_node).casefold()
            if any(
                token in dynamic_hint
                for token in ("ollama", "llm", "chat", "translate", "wildcard")
            ):
                return _unresolved(
                    UNRESOLVED_RUNTIME,
                    source_node_id=source_id,
                    source_input=None,
                    detail=(
                        f"{_node_title(source_node)} creates the final {polarity} "
                        "text at runtime. Use the optional prompt input to archive it exactly."
                    ),
                    resolver="runtime_prompt",
                )
            source_direct = _find_input(source_node, ("text", "value", "string"))
            if source_direct is not None and isinstance(source_direct[1], str):
                return _literal(
                    source_direct[1],
                    source_node_id=source_id,
                    source_input=source_direct[0],
                    resolver="linked_prompt_literal",
                    status=RESOLVED_PRIMITIVE,
                )
            return _unresolved(
                UNRESOLVED_RUNTIME,
                source_node_id=source_id,
                source_input=None,
                detail=(
                    f"The runtime text output of {_node_title(source_node)} cannot "
                    "be reconstructed from PROMPT."
                ),
                resolver="runtime_prompt",
            )

    virtual_source = _find_input(node, (VIRTUAL_LINEAGE_INPUT,))
    if virtual_source is not None and _is_link(virtual_source[1], nodes):
        return _resolve_prompt_text(
            nodes, virtual_source[1], polarity, visited=next_visited
        )

    conditioning_links = [
        raw
        for name, raw in inputs.items()
        if polarity in str(name).casefold() and _is_link(raw, nodes)
    ]
    if len(conditioning_links) == 1:
        return _resolve_prompt_text(
            nodes, conditioning_links[0], polarity, visited=next_visited
        )

    return _unresolved(
        UNRESOLVED_RUNTIME,
        source_node_id=node_id,
        source_input=None,
        detail=(
            f"{_node_title(node)} does not expose a static {polarity} prompt in PROMPT."
        ),
        resolver="prompt_trace",
    )


def _extract_prompt(
    nodes: dict[str, dict[str, Any]],
    sampler_id: str,
    polarity: str,
    override: str | None,
) -> ResolvedValue:
    if override is not None:
        return ResolvedValue(
            value=override,
            status=RESOLVED_OVERRIDE,
            source_node_id=None,
            source_input=f"{polarity}_prompt",
            resolver="explicit_input",
        )
    match = _sampler_execution_input(
        nodes, sampler_id, (polarity, f"{polarity}_conditioning"), polarity
    )
    if isinstance(match, ResolvedValue):
        return match
    return _resolve_prompt_text(
        nodes, match[2], polarity, visited={sampler_id}
    )


def _warning_for(field: str, resolved: ResolvedValue) -> str | None:
    if resolved.resolved:
        return None
    return resolved.detail or f"{field} could not be resolved ({resolved.status})."


def _extract_generation_record(
    prompt: Any,
    *,
    dynprompt: Any = None,
    archive_node_id: Any,
    primary_sampler_id: Any,
    width: int,
    height: int,
    positive_override: str | None = None,
    negative_override: str | None = None,
    workflow: Any = None,
    runtime_number_values: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    nodes = _prompt_nodes(prompt, dynprompt, workflow)
    archive_id = str(archive_node_id)
    if archive_id not in nodes:
        raise GenerationArchiveError(
            "The archive node was not found in the queued PROMPT."
        )
    image_match = _find_input(nodes[archive_id], ("images", "image"))
    if image_match is None or not _is_link(image_match[1], nodes):
        raise GenerationArchiveError(
            "The IMAGE input is not connected in the queued PROMPT."
        )

    distances = _ancestor_distances(nodes, image_match[1])
    if runtime_number_values:
        _apply_runtime_values_to_prompt_nodes(
            nodes,
            runtime_number_values,
            set(distances),
        )
    sampler_id, candidates = _select_primary_sampler(
        nodes, distances, primary_sampler_id
    )
    fields = {
        field: _resolve_sampler_field(nodes, sampler_id, field)
        for field in FIELD_ALIASES
    }
    model, loras = _trace_model(nodes, sampler_id)
    positive = _extract_prompt(
        nodes, sampler_id, "positive", positive_override
    )
    negative = _extract_prompt(
        nodes, sampler_id, "negative", negative_override
    )

    resolutions = {
        "model": model,
        "positive_prompt": positive,
        "negative_prompt": negative,
        **fields,
    }
    warnings = [
        warning
        for field, resolved in resolutions.items()
        if (warning := _warning_for(field, resolved)) is not None
    ]
    essential = (
        "model",
        "positive_prompt",
        "seed",
        "steps",
        "cfg",
        "sampler",
        "scheduler",
    )
    complete = all(resolutions[field].resolved for field in essential)
    sampler_node = nodes[sampler_id]
    return {
        "schema_version": ARCHIVE_SCHEMA_VERSION,
        "status": "complete" if complete else "partial",
        "archive_node_id": archive_id,
        "primary_sampler": {
            "node_id": sampler_id,
            "title": _node_title(sampler_node),
            "class_type": _class_type(sampler_node),
        },
        "sampler_candidates": candidates,
        "width": int(width),
        "height": int(height),
        "fields": {
            name: resolved.payload() for name, resolved in resolutions.items()
        },
        "loras": loras,
        "warnings": warnings,
    }


def _extraction_error_record(
    *,
    archive_node_id: Any,
    primary_sampler_id: Any,
    width: int,
    height: int,
    error: GenerationArchiveError,
) -> dict[str, Any]:
    """Preserve pixels and graph metadata without pretending extraction worked."""
    return {
        "schema_version": ARCHIVE_SCHEMA_VERSION,
        "status": "error",
        "archive_node_id": str(archive_node_id),
        "requested_primary_sampler_id": str(
            primary_sampler_id or AUTO_SAMPLER
        ),
        "primary_sampler": None,
        "sampler_candidates": [],
        "width": int(width),
        "height": int(height),
        "fields": {},
        "loras": [],
        "warnings": [str(error)],
        "extraction_error": {
            "type": error.__class__.__name__,
            "message": str(error),
        },
    }


def _field_value(record: dict[str, Any], name: str) -> Any:
    field = record.get("fields", {}).get(name, {})
    return field.get("value") if isinstance(field, dict) else None


def _format_number(value: Any) -> str:
    if isinstance(value, float):
        return f"{value:.8f}".rstrip("0").rstrip(".")
    return str(value)


def _model_stem(value: Any) -> str:
    if not isinstance(value, str) or not value:
        return ""
    name = value.replace("\\", "/").rsplit("/", 1)[-1]
    return name.rsplit(".", 1)[0] if "." in name else name


def _hash_cache_path(folder_paths_module: Any) -> Path:
    owned = awiw_storage_path("GenerationArchive", "model_hash_cache.json")
    if owned is not None:
        return owned
    try:
        user_directory = folder_paths_module.get_user_directory()
    except (AttributeError, TypeError):
        user_directory = Path(__file__).resolve().parent
    storage_root = Path(user_directory) / "Anythingwhatiwant"
    official_path = (
        storage_root / "GenerationArchive" / "model_hash_cache.json"
    )
    return resolve_storage_path(
        legacy_storage_path(
            storage_root,
            "generation_archive",
            "model_hash_cache.json",
        ),
        official_path,
    )


def _migrate_default_hash_cache() -> None:
    """Migrate an existing cache as soon as ComfyUI imports this component."""

    try:
        import folder_paths
    except ImportError:
        return
    _hash_cache_path(folder_paths)


_migrate_default_hash_cache()


def _load_hash_cache(cache_path: Path) -> dict[str, Any]:
    key = str(cache_path.resolve())
    cached = _HASH_CACHE_DOCUMENTS.get(key)
    if cached is not None:
        return cached
    document: dict[str, Any] = {"version": HASH_CACHE_VERSION, "files": {}}
    try:
        raw = json.loads(cache_path.read_text(encoding="utf-8"))
        if (
            isinstance(raw, dict)
            and raw.get("version") == HASH_CACHE_VERSION
            and isinstance(raw.get("files"), dict)
        ):
            document = raw
    except (FileNotFoundError, OSError, UnicodeError, json.JSONDecodeError):
        pass
    _HASH_CACHE_DOCUMENTS[key] = document
    return document


def _write_hash_cache(cache_path: Path, document: dict[str, Any]) -> None:
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    content = json.dumps(
        document,
        ensure_ascii=False,
        indent=2,
        sort_keys=True,
    ).encode("utf-8")
    atomic_replace(cache_path, content)


def _sha256_file(path: Path, folder_paths_module: Any) -> str:
    resolved = path.resolve()
    stat = resolved.stat()
    file_key = str(resolved)
    cache_path = _hash_cache_path(folder_paths_module)
    with _HASH_CACHE_LOCK:
        document = _load_hash_cache(cache_path)
        cached = document["files"].get(file_key)
        if (
            isinstance(cached, dict)
            and cached.get("size") == stat.st_size
            and cached.get("mtime_ns") == stat.st_mtime_ns
            and isinstance(cached.get("sha256"), str)
            and len(cached["sha256"]) == 64
        ):
            return cached["sha256"].lower()

        LOGGER.info(
            "Generation Archive is hashing a model resource for its first save: %s",
            resolved,
        )
        digest = hashlib.sha256()
        with resolved.open("rb") as handle:
            for chunk in iter(lambda: handle.read(HASH_CHUNK_SIZE), b""):
                digest.update(chunk)
        sha256 = digest.hexdigest().lower()
        LOGGER.info(
            "Generation Archive cached resource hash %s for %s",
            sha256[:10],
            resolved,
        )
        document["files"][file_key] = {
            "size": stat.st_size,
            "mtime_ns": stat.st_mtime_ns,
            "sha256": sha256,
        }
        try:
            _write_hash_cache(cache_path, document)
        except OSError as error:
            LOGGER.warning("Could not persist Generation Archive hash cache: %s", error)
        return sha256


def _find_model_path(
    folder_paths_module: Any,
    filename: str,
    source_input: Any,
) -> tuple[str, Path] | None:
    input_name = str(source_input or "").casefold()
    if input_name in {"unet_name", "diffusion_model_name", "diffusion_name", "secondary_diffusion_name"}:
        folders = ("diffusion_models",)
    elif input_name in {"ckpt_name", "checkpoint_name"}:
        folders = ("checkpoints",)
    else:
        folders = ("checkpoints", "diffusion_models")
    for folder in folders:
        try:
            full_path = folder_paths_module.get_full_path(folder, filename)
        except (AttributeError, KeyError, TypeError):
            continue
        if full_path:
            return folder, Path(full_path)
    return None


def _normalize_lora_lookup_name(value: str) -> str:
    normalized = value.strip().replace("\\", "/")
    while "//" in normalized:
        normalized = normalized.replace("//", "/")
    while normalized.startswith("./"):
        normalized = normalized[2:]
    return normalized.casefold()


def _without_lora_extension(value: str) -> str:
    folded = value.casefold()
    for extension in LORA_FILE_EXTENSIONS:
        if folded.endswith(extension):
            return value[: -len(extension)]
    return value


def _parse_lora_strength(value: str) -> float | None:
    try:
        parsed = float(value.strip())
    except (TypeError, ValueError):
        return None
    return parsed if math.isfinite(parsed) else None


def _parse_prompt_lora_tags(text: Any) -> list[dict[str, Any]]:
    if not isinstance(text, str) or not text:
        return []
    tags: list[dict[str, Any]] = []
    for match in LORA_TAG_PATTERN.finditer(text):
        raw = match.group(0)
        parts = [part.strip() for part in match.group(1).split(":")]
        entry: dict[str, Any] = {
            "raw": raw,
            "name": parts[0] if parts else "",
            "status": "pending",
        }
        if len(parts) not in (2, 3) or not parts[0]:
            entry.update(
                status="invalid",
                detail="Expected <lora:name:model_strength[:clip_strength]>.",
            )
            tags.append(entry)
            continue
        strength_model = _parse_lora_strength(parts[1])
        strength_clip = (
            _parse_lora_strength(parts[2]) if len(parts) == 3 else strength_model
        )
        if strength_model is None or strength_clip is None:
            entry.update(
                status="invalid",
                detail="LoRA strengths must be finite numbers.",
            )
            tags.append(entry)
            continue
        entry.update(
            strength_model=strength_model,
            strength_clip=strength_clip,
        )
        tags.append(entry)
    return tags


def _available_lora_filenames(folder_paths_module: Any) -> list[str]:
    try:
        raw_filenames = folder_paths_module.get_filename_list("loras")
    except (AttributeError, KeyError, OSError, TypeError):
        return []
    if not isinstance(raw_filenames, Iterable) or isinstance(
        raw_filenames, (str, bytes)
    ):
        return []
    return sorted(
        {
            str(filename)
            for filename in raw_filenames
            if isinstance(filename, (str, Path)) and str(filename).strip()
        },
        key=str.casefold,
    )


def _resolve_prompt_lora_filename(
    folder_paths_module: Any,
    tag_name: str,
    available_filenames: list[str] | None = None,
) -> tuple[str | None, list[str]]:
    filenames = (
        _available_lora_filenames(folder_paths_module)
        if available_filenames is None
        else available_filenames
    )
    tag_full = _normalize_lora_lookup_name(tag_name)
    tag_stem = _without_lora_extension(tag_full)
    tag_basename = tag_full.rsplit("/", 1)[-1]
    tag_basename_stem = _without_lora_extension(tag_basename)
    tag_has_known_extension = tag_stem != tag_full

    if filenames:
        normalized = [
            (
                filename,
                _normalize_lora_lookup_name(filename),
            )
            for filename in filenames
        ]
        tiers = [lambda full, _base: full == tag_full]
        if not tag_has_known_extension:
            tiers.append(
                lambda full, _base: _without_lora_extension(full) == tag_stem
            )
        tiers.append(lambda _full, base: base == tag_basename)
        if not tag_has_known_extension:
            tiers.append(
                lambda _full, base: _without_lora_extension(base)
                == tag_basename_stem
            )
        for predicate in tiers:
            matches = sorted(
                {
                    filename
                    for filename, full in normalized
                    if predicate(full, full.rsplit("/", 1)[-1])
                },
                key=str.casefold,
            )
            if len(matches) == 1:
                return matches[0], []
            if len(matches) > 1:
                return None, matches

    probes = [tag_name.strip()]
    if _without_lora_extension(tag_full) == tag_full:
        probes.extend(f"{tag_name.strip()}{extension}" for extension in LORA_FILE_EXTENSIONS)
    located: dict[str, str] = {}
    for probe in probes:
        try:
            full_path = folder_paths_module.get_full_path("loras", probe)
        except (AttributeError, KeyError, OSError, TypeError):
            continue
        if full_path:
            path_key = str(Path(full_path).resolve()).casefold()
            located.setdefault(path_key, probe)
    if len(located) == 1:
        return next(iter(located.values())), []
    if len(located) > 1:
        return None, sorted(located.values(), key=str.casefold)
    return None, []


def _hashed_resource(
    *,
    resource_type: str,
    filename: str,
    folder: str,
    path: Path,
    folder_paths_module: Any,
    source_node_id: Any,
    strength_model: Any = None,
    strength_clip: Any = None,
) -> dict[str, Any]:
    sha256 = _sha256_file(path, folder_paths_module)
    return {
        "type": resource_type,
        "name": _model_stem(filename),
        "filename": filename,
        "folder": folder,
        "source_node_id": str(source_node_id) if source_node_id is not None else None,
        "strength_model": strength_model,
        "strength_clip": strength_clip,
        "hashes": {
            "SHA256": sha256,
            "AutoV2": sha256[:10],
        },
    }


def _enrich_resource_hashes(
    record: dict[str, Any], folder_paths_module: Any
) -> None:
    resources: list[dict[str, Any]] = []
    warnings = record.setdefault("warnings", [])
    model_field = record.get("fields", {}).get("model", {})
    model_filename = model_field.get("value") if isinstance(model_field, dict) else None
    if isinstance(model_filename, str) and model_filename:
        located = _find_model_path(
            folder_paths_module,
            model_filename,
            model_field.get("source_input"),
        )
        if located is None:
            warnings.append(
                f"Model hash unavailable: {model_filename} was not found in "
                "ComfyUI checkpoints or diffusion_models paths."
            )
        else:
            folder, path = located
            try:
                resources.append(
                    _hashed_resource(
                        resource_type="model",
                        filename=model_filename,
                        folder=folder,
                        path=path,
                        folder_paths_module=folder_paths_module,
                        source_node_id=model_field.get("source_node_id"),
                    )
                )
            except OSError as error:
                warnings.append(
                    f"Model hash unavailable for {model_filename}: {error}"
                )

    available_loras = _available_lora_filenames(folder_paths_module)
    prompt_lora_tags = _parse_prompt_lora_tags(
        _field_value(record, "positive_prompt")
    )
    prompt_loras: list[dict[str, Any]] = []
    for tag in prompt_lora_tags:
        if tag.get("status") == "invalid":
            warnings.append(
                f"LoRA tag was left in the saved prompt because it is invalid: "
                f"{tag.get('raw', '')}"
            )
            continue
        filename, ambiguous_matches = _resolve_prompt_lora_filename(
            folder_paths_module,
            str(tag.get("name") or ""),
            available_loras,
        )
        if filename is None:
            if ambiguous_matches:
                tag.update(
                    status="ambiguous",
                    candidates=ambiguous_matches,
                    detail="More than one LoRA file has this name.",
                )
                warnings.append(
                    f"LoRA tag is ambiguous and was left in the saved prompt: "
                    f"{tag['name']} matches {', '.join(ambiguous_matches)}."
                )
            else:
                tag.update(
                    status="missing",
                    detail="No matching file was found in ComfyUI lora paths.",
                )
                warnings.append(
                    f"LoRA tag was left in the saved prompt because no matching "
                    f"file was found: {tag['name']}."
                )
            continue
        tag.update(status="matched", filename=filename)
        prompt_loras.append(
            {
                "node_id": None,
                "name": filename,
                "strength_model": tag.get("strength_model"),
                "strength_clip": tag.get("strength_clip"),
                "source": "positive_prompt_tag",
                "tag_name": tag.get("name"),
            }
        )
    record["prompt_lora_tags"] = prompt_lora_tags

    graph_loras = [
        lora
        for lora in record.get("loras", [])
        if isinstance(lora, dict)
    ]
    combined_loras: list[dict[str, Any]] = []
    seen_declared_names: set[str] = set()
    for lora in (*graph_loras, *prompt_loras):
        filename = lora.get("name")
        if not isinstance(filename, str) or not filename:
            continue
        identity = _normalize_lora_lookup_name(filename)
        if identity in seen_declared_names:
            continue
        seen_declared_names.add(identity)
        combined_loras.append(lora)
    record["loras"] = combined_loras

    seen_lora_paths: set[str] = set()
    hashed_lora_names: set[str] = set()
    for lora in combined_loras:
        filename = lora.get("name") if isinstance(lora, dict) else None
        if not isinstance(filename, str) or not filename:
            continue
        try:
            full_path = folder_paths_module.get_full_path("loras", filename)
        except (AttributeError, KeyError, OSError, TypeError):
            full_path = None
        if not full_path:
            resolved_filename, ambiguous_matches = _resolve_prompt_lora_filename(
                folder_paths_module,
                filename,
                available_loras,
            )
            if resolved_filename is not None:
                filename = resolved_filename
                lora["resolved_name"] = resolved_filename
                try:
                    full_path = folder_paths_module.get_full_path(
                        "loras", resolved_filename
                    )
                except (AttributeError, KeyError, OSError, TypeError):
                    full_path = None
            if not full_path:
                suffix = (
                    f" Candidates: {', '.join(ambiguous_matches)}."
                    if ambiguous_matches
                    else ""
                )
                warnings.append(
                    f"LoRA hash unavailable: {filename} was not found uniquely in "
                    f"ComfyUI lora paths.{suffix}"
                )
                continue
        path = Path(full_path)
        path_identity = str(path.resolve()).casefold()
        filename_identity = _normalize_lora_lookup_name(filename)
        if path_identity in seen_lora_paths:
            hashed_lora_names.add(filename_identity)
            continue
        try:
            resources.append(
                _hashed_resource(
                    resource_type="lora",
                    filename=filename,
                    folder="loras",
                    path=path,
                    folder_paths_module=folder_paths_module,
                    source_node_id=lora.get("node_id"),
                    strength_model=lora.get("strength_model"),
                    strength_clip=lora.get("strength_clip"),
                )
            )
            seen_lora_paths.add(path_identity)
            hashed_lora_names.add(filename_identity)
        except OSError as error:
            warnings.append(f"LoRA hash unavailable for {filename}: {error}")

    for tag in prompt_lora_tags:
        if tag.get("status") != "matched":
            continue
        filename = str(tag.get("filename") or "")
        if _normalize_lora_lookup_name(filename) in hashed_lora_names:
            tag["status"] = "resolved"
        else:
            tag.update(
                status="hash_unavailable",
                detail="The LoRA file was matched but could not be hashed.",
            )

    record["resources"] = resources
    if warnings and record.get("status") == "complete":
        record["status"] = "partial"


def _strip_resolved_lora_tags(
    text: str, prompt_lora_tags: Any
) -> str:
    if not isinstance(prompt_lora_tags, list):
        return text
    resolved_raw = {
        str(tag.get("raw"))
        for tag in prompt_lora_tags
        if isinstance(tag, dict)
        and tag.get("status") == "resolved"
        and tag.get("raw")
    }
    if not resolved_raw:
        return text
    stripped = LORA_TAG_PATTERN.sub(
        lambda match: "" if match.group(0) in resolved_raw else match.group(0),
        text,
    )
    stripped = re.sub(r"[ \t]{2,}", " ", stripped)
    stripped = re.sub(r"[ \t]+,", ",", stripped)
    stripped = re.sub(r",[ \t]*,+", ",", stripped)
    stripped = re.sub(r"^(?:[ \t]*,[ \t]*)+", "", stripped)
    stripped = re.sub(r"(?:[ \t]*,[ \t]*)+$", "", stripped)
    stripped = re.sub(r"[ \t]+(?=\n)", "", stripped)
    stripped = re.sub(r"(?<=\n)[ \t]+", "", stripped)
    return stripped.strip()


def _finite_lora_strength(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    return _parse_lora_strength(str(value))


def _lora_resource_strength(
    resource: dict[str, Any], prompt_lora_tags: Any = None
) -> float | None:
    resource_strength = _finite_lora_strength(resource.get("strength_model"))
    traced_loader = resource.get("source_node_id") is not None
    if traced_loader:
        # The applied loader is authoritative. A prompt tag may be descriptive
        # or stale, so an unresolved loader must not borrow its weight.
        return resource_strength

    # Prompt-only resources can be declared more than once. Refuse to collapse
    # conflicting weights into one Civitai resource badge.
    filename = resource.get("filename")
    if not isinstance(filename, str) or not isinstance(prompt_lora_tags, list):
        return resource_strength
    identity = _normalize_lora_lookup_name(filename)
    prompt_strengths = [
        strength
        for tag in prompt_lora_tags
        if isinstance(tag, dict)
        and tag.get("status") == "resolved"
        and isinstance(tag.get("filename"), str)
        and _normalize_lora_lookup_name(tag["filename"]) == identity
        and (strength := _finite_lora_strength(tag.get("strength_model")))
        is not None
    ]
    if not prompt_strengths:
        return resource_strength
    first = prompt_strengths[0]
    return first if all(strength == first for strength in prompt_strengths[1:]) else None


def _civitai_addnet_name(value: Any, index: int) -> str:
    safe = CIVITAI_ADDNET_NAME_INVALID.sub("_", str(value or "")).strip("._")
    return safe or f"lora_{index}"


def _lora_hash_key(
    hashes: dict[str, str], resource: dict[str, Any], sha256: str
) -> str:
    base = f"lora:{resource.get('name') or 'lora'}"
    if base not in hashes or hashes[base] == sha256:
        return base
    filename = str(resource.get("filename") or resource.get("name") or "lora")
    path_name = _without_lora_extension(filename.replace("\\", "/"))
    candidate = f"lora:{path_name}"
    suffix = 2
    while candidate in hashes and hashes[candidate] != sha256:
        candidate = f"lora:{path_name}#{suffix}"
        suffix += 1
    return candidate


def _build_parameters(
    record: dict[str, Any], *, keep_lora_tags: bool = False,
    show_lora_strengths: bool = False,
) -> str:
    positive = _field_value(record, "positive_prompt")
    negative = _field_value(record, "negative_prompt")
    lines: list[str] = []
    if isinstance(positive, str):
        if not keep_lora_tags:
            positive = _strip_resolved_lora_tags(
                positive, record.get("prompt_lora_tags")
            )
        lines.append(positive)
    if isinstance(negative, str) and negative:
        lines.append(f"Negative prompt: {negative}")

    resources = record.get("resources", [])
    model_resource = next(
        (
            resource
            for resource in resources
            if isinstance(resource, dict) and resource.get("type") == "model"
        ),
        None,
    )
    model_hash = (
        model_resource.get("hashes", {}).get("AutoV2")
        if isinstance(model_resource, dict)
        else None
    )
    lora_resources = [
        resource
        for resource in resources
        if isinstance(resource, dict) and resource.get("type") == "lora"
    ]
    fields: list[tuple[str, Any]] = [
        ("Steps", _field_value(record, "steps")),
        ("Sampler", _field_value(record, "sampler")),
        ("Schedule type", _field_value(record, "scheduler")),
        ("CFG scale", _field_value(record, "cfg")),
        ("Seed", _field_value(record, "seed")),
        ("Size", f"{record['width']}x{record['height']}"),
        ("Model hash", model_hash),
        ("Model", _model_stem(_field_value(record, "model"))),
        ("Denoising strength", _field_value(record, "denoise")),
    ]
    addnet_resources: list[tuple[dict[str, Any], float]] = []
    if show_lora_strengths:
        for resource in lora_resources:
            strength = _lora_resource_strength(
                resource, record.get("prompt_lora_tags")
            )
            if strength is not None:
                addnet_resources.append((resource, strength))
    if addnet_resources:
        fields.append(("AddNet Enabled", "True"))
        for index, (resource, strength) in enumerate(addnet_resources, 1):
            fields.extend(
                (
                    (f"AddNet Module {index}", "LoRA"),
                    (
                        f"AddNet Model {index}",
                        f"{_civitai_addnet_name(resource.get('name'), index)}"
                        f"({resource['hashes']['SHA256']})",
                    ),
                    (f"AddNet Weight {index}", strength),
                )
            )
    hashes: dict[str, str] = {}
    if isinstance(model_resource, dict):
        model_sha256 = model_resource.get("hashes", {}).get("SHA256")
        if model_sha256:
            hashes["model"] = model_sha256
    for resource in lora_resources:
        lora_sha256 = resource.get("hashes", {}).get("SHA256")
        if lora_sha256:
            hashes[_lora_hash_key(hashes, resource, lora_sha256)] = lora_sha256
    if hashes:
        fields.append(
            (
                "Hashes",
                json.dumps(hashes, ensure_ascii=False, separators=(",", ":")),
            )
        )
    rendered = [
        f"{label}: {_format_number(value)}"
        for label, value in fields
        if value is not None and value != ""
    ]
    if rendered:
        lines.append(", ".join(rendered))
    return "\n".join(lines)


_DATE_TOKEN = re.compile(r"%date(?::([^%]+))?%")
_TIME_FORMAT_TOKEN = re.compile(r"%time_format<([^>]*)>%?")
_TIME_FRIENDLY_TOKEN = re.compile(r"%time:([^%]+)%")
_TIME_BARE_TOKEN = re.compile(r"%time(?=$|[\\/_.\s-])")
_ILLEGAL_FILENAME = re.compile(r"[<>:\"|?*\x00-\x1f]")


def _date_format(value: str | None) -> str:
    if not value:
        return "%Y%m%d%H%M%S"
    replacements = {
        "yyyy": "%Y",
        "yy": "%y",
        "MM": "%m",
        "dd": "%d",
        "HH": "%H",
        "hh": "%H",
        "mm": "%M",
        "ss": "%S",
    }
    return re.sub(
        "|".join(sorted(replacements, key=len, reverse=True)),
        lambda match: replacements[match.group(0)],
        value,
    )


def _safe_token(value: Any, fallback: str = "unknown") -> str:
    text = str(value) if value not in (None, "") else fallback
    text = text.replace("\\", "_").replace("/", "_")
    text = _ILLEGAL_FILENAME.sub("_", text).strip(" .")
    return text or fallback


def _render_prefix(
    prefix: str,
    record: dict[str, Any],
    *,
    now: datetime | None = None,
) -> str:
    captured_now = now or datetime.now()
    rendered = _DATE_TOKEN.sub(
        lambda match: captured_now.strftime(_date_format(match.group(1))),
        prefix,
    )
    rendered = _TIME_FORMAT_TOKEN.sub(
        lambda match: captured_now.strftime(match.group(1)),
        rendered,
    )
    rendered = _TIME_FRIENDLY_TOKEN.sub(
        lambda match: captured_now.strftime(_date_format(match.group(1))),
        rendered,
    )
    legacy_time = captured_now.strftime("%Y-%m-%d-%H%M%S")
    rendered = rendered.replace("%time%", legacy_time)
    rendered = _TIME_BARE_TOKEN.sub(legacy_time, rendered)
    replacements = {
        "%seed%": _safe_token(_field_value(record, "seed")),
        "%model%": _safe_token(_model_stem(_field_value(record, "model"))),
        "%sampler%": _safe_token(_field_value(record, "sampler")),
        "%scheduler%": _safe_token(_field_value(record, "scheduler")),
        "%width%": str(record["width"]),
        "%height%": str(record["height"]),
    }
    for token, value in replacements.items():
        rendered = rendered.replace(token, value)

    parts: list[str] = []
    for raw_part in rendered.replace("\\", "/").split("/"):
        part = raw_part.strip()
        if not part or part == ".":
            continue
        if part == "..":
            raise GenerationArchiveError("filename_prefix cannot leave the output folder")
        sanitized = _ILLEGAL_FILENAME.sub("_", part).strip(" .")
        if sanitized:
            parts.append(sanitized)
    if not parts:
        raise GenerationArchiveError("filename_prefix cannot be empty")
    return "/".join(parts)


def _metadata_is_disabled() -> bool:
    try:
        from comfy.cli_args import args

        return bool(args.disable_metadata)
    except (ImportError, AttributeError):
        return False


def _png_metadata(
    *,
    prompt: Any,
    extra_pnginfo: Any,
    record: dict[str, Any],
    parameters: str,
    save_workflow: bool,
    save_parameters: bool,
) -> PngInfo | None:
    if _metadata_is_disabled():
        return None
    metadata = PngInfo()
    if save_workflow:
        if prompt is not None:
            metadata.add_text(
                "prompt", json.dumps(prompt, ensure_ascii=False, separators=(",", ":"))
            )
        if isinstance(extra_pnginfo, dict):
            for key, value in extra_pnginfo.items():
                metadata.add_text(
                    str(key),
                    json.dumps(value, ensure_ascii=False, separators=(",", ":")),
                )
    if save_parameters and parameters:
        metadata.add_text("parameters", parameters)
    metadata.add_text(
        ARCHIVE_METADATA_KEY,
        json.dumps(record, ensure_ascii=False, separators=(",", ":")),
    )
    return metadata


_IMAGE_FORMAT_ALIASES = {
    "png": "png",
    "jpg": "jpeg",
    "jpeg": "jpeg",
    "webp": "webp",
}
_IMAGE_FORMAT_EXTENSIONS = {
    "png": ".png",
    "jpeg": ".jpg",
    "webp": ".webp",
}
_IMAGE_FORMAT_LABELS = {
    "png": "PNG",
    "jpeg": "JPEG",
    "webp": "WebP",
}
_SUPPORTED_IMAGE_EXTENSION = re.compile(r"\.(?:png|jpe?g|webp)$", re.IGNORECASE)
_EXIF_MODEL = 0x0110
_EXIF_MAKE = 0x010F
_EXIF_IMAGE_DESCRIPTION = 0x010E
_EXIF_ARTIST = 0x013B
_EXIF_IFD = 0x8769
_EXIF_USER_COMMENT = 0x9286
_JPEG_EXIF_LIMIT = 65_533


def _normalize_image_format(value: Any) -> str:
    if not isinstance(value, str):
        raise GenerationArchiveError("image_format must be PNG, JPEG, or WebP")
    normalized = _IMAGE_FORMAT_ALIASES.get(value.strip().casefold())
    if normalized is None:
        raise GenerationArchiveError("image_format must be PNG, JPEG, or WebP")
    return normalized


def _format_label(image_format: str) -> str:
    return _IMAGE_FORMAT_LABELS[_normalize_image_format(image_format)]


def _compact_json(value: Any, *, ascii_only: bool) -> str:
    return json.dumps(
        value,
        ensure_ascii=ascii_only,
        separators=(",", ":"),
    )


def _append_record_warning(record: dict[str, Any], warning: str) -> None:
    warnings = record.setdefault("warnings", [])
    if warning not in warnings:
        warnings.append(warning)
    if record.get("status") == "complete":
        record["status"] = "partial"


def _build_exif_metadata(
    *,
    prompt: Any,
    extra_pnginfo: Any,
    record: dict[str, Any],
    parameters: str,
    include_workflow: bool,
    include_archive: bool,
    include_parameters: bool,
) -> bytes:
    """Build ComfyUI-compatible IFD0 tags plus A1111 UserComment."""

    exif = Image.Exif()
    if include_workflow:
        # ComfyUI's WebP reader expects these ASCII IFD0 values. Keeping the
        # default JSON ASCII escaping also makes Korean and emoji safe here.
        if prompt is not None:
            exif[_EXIF_MODEL] = f"prompt:{_compact_json(prompt, ascii_only=True)}"
        if isinstance(extra_pnginfo, dict):
            workflow = extra_pnginfo.get("workflow")
            if workflow is not None:
                exif[_EXIF_MAKE] = (
                    f"workflow:{_compact_json(workflow, ascii_only=True)}"
                )
            remaining = {
                str(key): value
                for key, value in extra_pnginfo.items()
                if str(key) != "workflow"
            }
            if remaining:
                # Descending arbitrary EXIF tag IDs eventually reach numeric
                # fields such as FillOrder and make Pillow abort the save.
                # Preserve all non-workflow extras together in one text-safe
                # tag instead.
                exif[_EXIF_IMAGE_DESCRIPTION] = (
                    "extra_pnginfo:"
                    f"{_compact_json(remaining, ascii_only=True)}"
                )
    if include_archive:
        exif[_EXIF_ARTIST] = (
            f"{ARCHIVE_METADATA_KEY}:"
            f"{_compact_json(record, ascii_only=True)}"
        )
    if include_parameters and parameters:
        # A1111/piexif convention: Unicode text in the standard nested ExifIFD
        # UserComment tag, not a similarly numbered tag in IFD0.
        exif[_EXIF_IFD] = {
            _EXIF_USER_COMMENT: (
                b"UNICODE\x00" + parameters.encode("utf-16-be")
            )
        }
    return exif.tobytes()


def _exif_metadata(
    *,
    image_format: str,
    prompt: Any,
    extra_pnginfo: Any,
    record: dict[str, Any],
    parameters: str,
    save_workflow: bool,
    save_parameters: bool,
) -> bytes | None:
    if _metadata_is_disabled():
        return None

    normalized = _normalize_image_format(image_format)
    metadata = _build_exif_metadata(
        prompt=prompt,
        extra_pnginfo=extra_pnginfo,
        record=record,
        parameters=parameters,
        include_workflow=save_workflow,
        include_archive=True,
        include_parameters=save_parameters,
    )
    if normalized != "jpeg" or len(metadata) <= _JPEG_EXIF_LIMIT:
        return metadata

    if save_workflow:
        _append_record_warning(
            record,
            "JPEG EXIF exceeded 64 KiB; full ComfyUI workflow metadata was omitted.",
        )
        metadata = _build_exif_metadata(
            prompt=prompt,
            extra_pnginfo=extra_pnginfo,
            record=record,
            parameters=parameters,
            include_workflow=False,
            include_archive=True,
            include_parameters=save_parameters,
        )
        if len(metadata) <= _JPEG_EXIF_LIMIT:
            return metadata

    _append_record_warning(
        record,
        "JPEG EXIF exceeded 64 KiB; the normalized archive record was omitted.",
    )
    metadata = _build_exif_metadata(
        prompt=prompt,
        extra_pnginfo=extra_pnginfo,
        record=record,
        parameters=parameters,
        include_workflow=False,
        include_archive=False,
        include_parameters=save_parameters,
    )
    if len(metadata) <= _JPEG_EXIF_LIMIT:
        return metadata

    _append_record_warning(
        record,
        "JPEG EXIF exceeded 64 KiB; Civitai parameters were omitted while pixels were saved.",
    )
    return None


def _to_pil(image: Any) -> Image.Image:
    tensor = image.detach() if hasattr(image, "detach") else image
    tensor = tensor.cpu() if hasattr(tensor, "cpu") else tensor
    array = tensor.numpy() if hasattr(tensor, "numpy") else np.asarray(tensor)
    array = np.clip(np.asarray(array) * 255.0, 0, 255).astype(np.uint8)
    if array.ndim != 3:
        raise GenerationArchiveError("Each IMAGE batch item must have HWC dimensions")
    if array.shape[-1] == 1:
        return Image.fromarray(array[..., 0], mode="L")
    if array.shape[-1] not in (3, 4):
        raise GenerationArchiveError("Image saving supports one, three, or four channels")
    return Image.fromarray(array, mode="RGB" if array.shape[-1] == 3 else "RGBA")


def _jpeg_ready_image(image: Image.Image) -> Image.Image:
    if image.mode == "RGBA":
        background = Image.new("RGB", image.size, (255, 255, 255))
        background.paste(image, mask=image.getchannel("A"))
        return background
    if image.mode in ("L", "RGB"):
        return image
    return image.convert("RGB")


def _atomic_image_save(
    image: Image.Image,
    destination: Path,
    options: dict[str, Any],
) -> None:
    """Encode beside a reserved target, then atomically publish the archive."""

    temporary = destination.with_name(
        f".{destination.name}.{uuid4().hex}.tmp"
    )
    try:
        image.save(temporary, **options)
        temporary.replace(destination)
    finally:
        temporary.unlink(missing_ok=True)


def _reserve_output_path(destination: Path) -> Path:
    """Atomically reserve a sibling path without replacing an archive.

    Two output nodes can legitimately render the same second-based prefix.
    Keeping the first requested name and suffixing later collisions preserves
    both results without forcing counters into every normal filename.
    Exclusive file creation also prevents separate cooperating worker
    processes from choosing the same path. Callers must remove the reservation
    if publishing the encoded image fails.
    """

    index = 1
    while True:
        candidate = (
            destination
            if index == 1
            else destination.with_name(
                f"{destination.stem}_{index}{destination.suffix}"
            )
        )
        try:
            candidate.touch(exist_ok=False)
        except FileExistsError:
            index += 1
        else:
            return candidate


def _output_filename(
    filename: str,
    batch_number: int,
    batch_count: int,
    image_format: str,
) -> str:
    normalized = _normalize_image_format(image_format)
    stem = _SUPPORTED_IMAGE_EXTENSION.sub("", filename)
    if "%batch_num%" in stem:
        stem = stem.replace("%batch_num%", str(batch_number))
    elif batch_count > 1 and batch_number > 0:
        stem = f"{stem}_{batch_number + 1}"
    return f"{stem}{_IMAGE_FORMAT_EXTENSIONS[normalized]}"


def _png_output_filename(
    filename: str, batch_number: int, batch_count: int
) -> str:
    """Backward-compatible wrapper retained for existing workflows and tests."""

    return _output_filename(filename, batch_number, batch_count, "png")


def _validate_generation_archive_inputs(
    filename_prefix: Any,
    primary_sampler_id: Any,
    png_compress_level: Any,
    save_workflow: Any,
    save_parameters: Any,
    image_format: Any = "png",
    jpeg_quality: Any = 95,
    webp_quality: Any = 95,
    webp_lossless: Any = False,
    keep_lora_tags: Any = False,
    show_lora_strengths: Any = False,
    **_kwargs: Any,
) -> bool | str:
    """Validate archive controls without depending on a registered node class."""

    if not isinstance(filename_prefix, str) or not filename_prefix.strip():
        return "filename_prefix must be non-empty text"
    if len(filename_prefix) > MAX_PREFIX_LENGTH:
        return f"filename_prefix cannot exceed {MAX_PREFIX_LENGTH} characters"
    if not isinstance(primary_sampler_id, str):
        return "primary_sampler_id must be text"
    if (
        isinstance(png_compress_level, bool)
        or not isinstance(png_compress_level, int)
        or not 0 <= png_compress_level <= 9
    ):
        return "png_compress_level must be an integer from 0 to 9"
    if not isinstance(save_workflow, bool) or not isinstance(save_parameters, bool):
        return "save_workflow and save_parameters must be booleans"
    try:
        _normalize_image_format(image_format)
    except GenerationArchiveError as error:
        return str(error)
    if (
        isinstance(jpeg_quality, bool)
        or not isinstance(jpeg_quality, int)
        or not 1 <= jpeg_quality <= 100
    ):
        return "jpeg_quality must be an integer from 1 to 100"
    if (
        isinstance(webp_quality, bool)
        or not isinstance(webp_quality, int)
        or not 0 <= webp_quality <= 100
    ):
        return "webp_quality must be an integer from 0 to 100"
    if not isinstance(webp_lossless, bool):
        return "webp_lossless must be a boolean"
    if not isinstance(keep_lora_tags, bool):
        return "keep_lora_tags must be a boolean"
    if not isinstance(show_lora_strengths, bool):
        return "show_lora_strengths must be a boolean"
    try:
        _render_prefix(
            filename_prefix,
            {
                "width": 1,
                "height": 1,
                "fields": {},
            },
        )
    except GenerationArchiveError as error:
        return str(error)
    return True


def _execute_generation_archive(
    images: Any = None,
    filename_prefix: str = DEFAULT_FILENAME_PREFIX,
    primary_sampler_id: str = AUTO_SAMPLER,
    png_compress_level: int = 4,
    save_workflow: bool = True,
    save_parameters: bool = True,
    positive_prompt: str | None = None,
    negative_prompt: str | None = None,
    prompt: Any = None,
    dynprompt: Any = None,
    extra_pnginfo: Any = None,
    unique_id: Any = None,
    image_format: str = "png",
    jpeg_quality: int = 95,
    webp_quality: int = 95,
    webp_lossless: bool = False,
    keep_lora_tags: bool = False,
    show_lora_strengths: bool = False,
    **_wireless_dependencies: Any,
) -> dict[str, Any]:
    """Save one IMAGE batch through the shared stable/native archive service."""

    # These links exist only to order runtime-value providers before this output node.
    del _wireless_dependencies
    validation = _validate_generation_archive_inputs(
        filename_prefix=filename_prefix,
        primary_sampler_id=primary_sampler_id,
        png_compress_level=png_compress_level,
        save_workflow=save_workflow,
        save_parameters=save_parameters,
        image_format=image_format,
        jpeg_quality=jpeg_quality,
        webp_quality=webp_quality,
        webp_lossless=webp_lossless,
        keep_lora_tags=keep_lora_tags,
        show_lora_strengths=show_lora_strengths,
    )
    if validation is not True:
        raise GenerationArchiveError(str(validation))
    normalized_format = _normalize_image_format(image_format)
    format_label = _format_label(normalized_format)

    if images is None:
        summary = f"No IMAGE source selected · {format_label} archive skipped"
        idle_record = {
            "schema_version": ARCHIVE_SCHEMA_VERSION,
            "status": "idle",
            "primary_sampler": None,
            "sampler_candidates": [],
            "fields": {},
            "loras": [],
            "warnings": [],
        }
        return {
            "ui": {
                "generation_archive_files": [],
                "generation_archive_status": ["idle"],
                "generation_archive_summary": [summary],
                "generation_archive_record": [
                    json.dumps(
                        idle_record,
                        ensure_ascii=False,
                        separators=(",", ":"),
                    )
                ],
                "generation_archive_parameters": [""],
                "generation_archive_metadata_disabled": [
                    _metadata_is_disabled()
                ],
                "generation_archive_format": [normalized_format],
            }
        }

    shape = getattr(images, "shape", None)
    if shape is None or len(shape) != 4 or int(shape[0]) < 1:
        raise GenerationArchiveError("images must be a non-empty BHWC IMAGE batch")
    height, width = int(shape[1]), int(shape[2])
    saved_prompt, saved_extra_pnginfo, runtime_number_values = (
        _materialize_runtime_snapshot(
            prompt,
            dynprompt,
            extra_pnginfo,
            unique_id,
        )
    )
    workflow = (
        saved_extra_pnginfo.get("workflow")
        if isinstance(saved_extra_pnginfo, dict)
        else None
    )
    try:
        record = _extract_generation_record(
            saved_prompt,
            dynprompt=dynprompt,
            archive_node_id=unique_id,
            primary_sampler_id=primary_sampler_id,
            width=width,
            height=height,
            positive_override=positive_prompt,
            negative_override=negative_prompt,
            workflow=workflow,
            runtime_number_values=runtime_number_values,
        )
    except GenerationArchiveError as error:
        record = _extraction_error_record(
            archive_node_id=unique_id,
            primary_sampler_id=primary_sampler_id,
            width=width,
            height=height,
            error=error,
        )

    try:
        import folder_paths
    except ImportError as error:
        raise GenerationArchiveError(
            "ComfyUI folder_paths is unavailable; this node must run inside ComfyUI."
        ) from error

    metadata_disabled = _metadata_is_disabled()
    if record["status"] != "error" and not metadata_disabled:
        _enrich_resource_hashes(record, folder_paths)
    parameters = (
        _build_parameters(
            record,
            keep_lora_tags=keep_lora_tags,
            show_lora_strengths=show_lora_strengths,
        )
        if record["status"] != "error"
        else ""
    )
    rendered_prefix = _render_prefix(filename_prefix, record)

    output_dir = folder_paths.get_output_directory()
    (
        full_output_folder,
        filename,
        _counter,
        subfolder,
        _resolved_prefix,
    ) = folder_paths.get_save_image_path(
        rendered_prefix,
        output_dir,
        width,
        height,
    )
    Path(full_output_folder).mkdir(parents=True, exist_ok=True)
    try:
        if normalized_format == "png":
            metadata: PngInfo | bytes | None = _png_metadata(
                prompt=saved_prompt,
                extra_pnginfo=saved_extra_pnginfo,
                record=record,
                parameters=parameters,
                save_workflow=save_workflow,
                save_parameters=save_parameters,
            )
        else:
            metadata = _exif_metadata(
                image_format=normalized_format,
                prompt=saved_prompt,
                extra_pnginfo=saved_extra_pnginfo,
                record=record,
                parameters=parameters,
                save_workflow=save_workflow,
                save_parameters=save_parameters,
            )
    except (OverflowError, TypeError, ValueError, struct.error) as error:
        _append_record_warning(
            record,
            f"{format_label} metadata encoding failed; pixels were saved without embedded metadata.",
        )
        LOGGER.warning(
            "Generation Archive could not encode %s metadata: %s",
            format_label,
            error,
        )
        metadata = None

    results: list[dict[str, str]] = []
    batch_count = int(shape[0])
    explicit_batch_names = "%batch_num%" in _SUPPORTED_IMAGE_EXTENSION.sub(
        "", filename
    )
    collision_root = Path(full_output_folder) / _output_filename(
        filename,
        0,
        1,
        normalized_format,
    )
    for batch_number, image in enumerate(images):
        file = _output_filename(
            filename,
            batch_number,
            batch_count,
            normalized_format,
        )
        requested_path = Path(full_output_folder) / file
        pil_image = _to_pil(image)
        if normalized_format == "png":
            save_image = pil_image
            options: dict[str, Any] = {
                "format": "PNG",
                "compress_level": png_compress_level,
            }
            metadata_option = "pnginfo"
        elif normalized_format == "jpeg":
            save_image = _jpeg_ready_image(pil_image)
            options = {
                "format": "JPEG",
                "quality": jpeg_quality,
                "subsampling": 0,
                "optimize": True,
                "progressive": True,
            }
            metadata_option = "exif"
        else:
            save_image = pil_image
            options = {
                "format": "WEBP",
                "lossless": webp_lossless,
                "quality": webp_quality,
                "method": 4,
                "exact": pil_image.mode == "RGBA",
            }
            if not webp_lossless:
                options["alpha_quality"] = 100
            metadata_option = "exif"
        if metadata is not None:
            options[metadata_option] = metadata
        with _SAVE_PATH_LOCK:
            # Implicit batches belong to one filename family. Always scan
            # from its unsuffixed root so repeated saves continue as
            # ``name_3``, ``name_4`` instead of producing ``name_2_2``.
            # An explicit %batch_num% token defines independent names.
            path = _reserve_output_path(
                requested_path if explicit_batch_names else collision_root
            )
            file = path.name
            published = False
            try:
                try:
                    _atomic_image_save(save_image, path, options)
                except (OverflowError, TypeError, ValueError, struct.error) as error:
                    if metadata is None or metadata_option not in options:
                        raise
                    _append_record_warning(
                        record,
                        f"{format_label} rejected embedded metadata; pixels were saved without it.",
                    )
                    LOGGER.warning(
                        "Generation Archive retried %s without metadata: %s",
                        format_label,
                        error,
                    )
                    metadata = None
                    options.pop(metadata_option, None)
                    _atomic_image_save(save_image, path, options)
                published = True
            finally:
                if not published:
                    path.unlink(missing_ok=True)
        results.append(
            {"filename": file, "subfolder": subfolder, "type": "output"}
        )

    # Explicit None checks keep zero as a real value in the compact UI summary.
    if record["status"] == "error":
        summary = (
            f"{format_label} saved · metadata needs attention · "
            f"{width} × {height}"
        )
    else:
        steps_value = _field_value(record, "steps")
        cfg_value = _field_value(record, "cfg")
        summary = (
            f"{_model_stem(_field_value(record, 'model')) or 'unknown model'} · "
            f"{steps_value if steps_value is not None else '—'} steps · "
            f"CFG {cfg_value if cfg_value is not None else '—'} · "
            f"{width} × {height}"
        )
    return {
        "ui": {
            # An `images` payload makes ComfyUI allocate its native canvas
            # preview area and resize the node after our compact DOM panel
            # has already settled. Expose the saved-file manifest only
            # under our own key so old and new frontends both skip it.
            "generation_archive_files": results,
            "generation_archive_status": [record["status"]],
            "generation_archive_summary": [summary],
            "generation_archive_record": [
                json.dumps(record, ensure_ascii=False, separators=(",", ":"))
            ],
            "generation_archive_parameters": [parameters],
            "generation_archive_metadata_disabled": [metadata_disabled],
            "generation_archive_format": [normalized_format],
        }
    }

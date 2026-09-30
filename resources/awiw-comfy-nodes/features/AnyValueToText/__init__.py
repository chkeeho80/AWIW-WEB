"""Persistently preview any ComfyUI value as bounded plain text."""

from __future__ import annotations

import json
import math
from itertools import islice
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any

try:
    from ..._awiw_core.node_migrations import (
        migrate_any_value_to_text_workflow_node_in_place,
    )
except ImportError:  # Direct package import in tests and standalone installs.
    from _awiw_core.node_migrations import (
        migrate_any_value_to_text_workflow_node_in_place,
    )


NODE_ID = "Anythingwhatiwant_AnyValueToText"
DISPLAY_NAME = "Any Value to Text"
COPY_STATE_KEY = "awiw_any_value_to_text_state"
RUNTIME_METADATA_KEY = "anythingwhatiwant_runtime_v1"
RUNTIME_SCHEMA_VERSION = 1
RUNTIME_KIND = "any_value_to_text"
MAX_STORED_CHARS = 262_144
MAX_COLLECTION_ITEMS = 4_096
MAX_NESTING_DEPTH = 8
MAX_LEAF_CHARS = 32_768
MAX_AGGREGATE_CHARS = 196_608
MAX_TENSOR_DIMS = 16


class AnyType(str):
    """Legacy ComfyUI wildcard whose comparisons accept every socket type."""

    def __ne__(self, value: object) -> bool:
        del value
        return False


ANY_TYPE = AnyType("*")
_SOURCE_UNSET = object()


def _truncate(value: str, limit: int = MAX_STORED_CHARS) -> tuple[str, bool]:
    text = str(value)
    limit = max(0, int(limit))
    if len(text) <= limit:
        return text, False
    marker = f"\n\n… [truncated {len(text) - limit:,} characters]"
    if len(marker) >= limit:
        return "…"[:limit], True
    keep = limit - len(marker)
    return text[:keep] + marker, True


def _safe_repr(value: Any) -> str:
    try:
        return repr(value)
    except Exception as error:  # pragma: no cover - exceptionally hostile object
        return f"<{type(value).__name__}: repr failed ({type(error).__name__})>"


def _safe_text(value: Any) -> str:
    try:
        return str(value)
    except Exception:
        return _safe_repr(value)


def _decode_bytes(value: bytes, limit: int) -> tuple[str, bool]:
    """Decode at most enough UTF-8 bytes to produce ``limit`` code points."""

    # A UTF-8 code point uses at most four bytes.  Slicing first prevents a
    # multi-gigabyte bytes object from being copied and decoded in full.
    sample_limit = max(0, int(limit)) * 4 + 4
    sample = value[:sample_limit]
    decoded = sample.decode("utf-8", errors="replace")
    truncated = len(value) > len(sample) or len(decoded) > limit
    return decoded[:limit], truncated


def _tensor_summary(value: Any) -> str | None:
    """Avoid expanding image/latent tensors into millions of scalar values."""

    try:
        shape_value = getattr(value, "shape")
        dtype_value = getattr(value, "dtype")
    except (AttributeError, TypeError):
        return None
    except Exception as error:
        return f"<{type(value).__name__}: tensor metadata failed ({type(error).__name__})>"

    try:
        iterator = iter(shape_value)
        dimensions = list(islice(iterator, MAX_TENSOR_DIMS + 1))
        overflow = len(dimensions) > MAX_TENSOR_DIMS
        shape_items = [str(int(item)) for item in dimensions[:MAX_TENSOR_DIMS]]
        if overflow:
            shape_items.append("…")
        shape = f"({', '.join(shape_items)})"
    except Exception as error:
        shape = f"<unavailable: {type(error).__name__}>"

    dtype = _truncate(_safe_text(dtype_value), 256)[0]
    try:
        device_value = getattr(value, "device", None)
        device = _truncate(_safe_text(device_value), 256)[0] if device_value is not None else None
    except Exception as error:
        device = f"<unavailable: {type(error).__name__}>"
    suffix = f", device={device}" if device is not None else ""
    return f"<{type(value).__name__} shape={shape}, dtype={dtype}{suffix}>"


@dataclass
class _CollectionBudget:
    remaining: int = MAX_COLLECTION_ITEMS
    remaining_chars: int = MAX_AGGREGATE_CHARS
    truncated: bool = False

    def take(self) -> bool:
        if self.remaining <= 0:
            self.truncated = True
            return False
        self.remaining -= 1
        return True

    def text(self, value: str, limit: int) -> str:
        if self.remaining_chars <= 0:
            self.truncated = True
            return ""
        allowed = min(max(0, int(limit)), self.remaining_chars)
        text, truncated = _truncate(value, allowed)
        if truncated:
            self.truncated = True
        self.remaining_chars -= len(text)
        return text

    @property
    def exhausted(self) -> bool:
        return self.remaining <= 0 or self.remaining_chars <= 0


def _json_ready(
    value: Any,
    *,
    budget: _CollectionBudget,
    depth: int = 0,
    seen: set[int] | None = None,
) -> Any:
    if value is None or isinstance(value, (bool, int)):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else str(value)
    if isinstance(value, str):
        return budget.text(value, MAX_LEAF_CHARS)
    if isinstance(value, bytes):
        decoded, truncated = _decode_bytes(value, min(MAX_LEAF_CHARS, budget.remaining_chars))
        budget.truncated = budget.truncated or truncated
        return budget.text(decoded, MAX_LEAF_CHARS)

    tensor = _tensor_summary(value)
    if tensor is not None:
        return tensor
    if depth >= MAX_NESTING_DEPTH:
        return f"<{type(value).__name__}: maximum nesting depth reached>"

    seen = set() if seen is None else seen
    identity = id(value)
    if identity in seen:
        return f"<{type(value).__name__}: circular reference>"

    if isinstance(value, Mapping):
        seen.add(identity)
        converted: dict[str, Any] = {}
        try:
            for key, item in value.items():
                if budget.exhausted:
                    budget.truncated = True
                    converted["…"] = "collection budget reached"
                    break
                if not budget.take():
                    converted["…"] = "collection item limit reached"
                    break
                key_text = key if isinstance(key, str) else _safe_repr(key)
                converted[budget.text(key_text, 512)] = _json_ready(
                    item,
                    budget=budget,
                    depth=depth + 1,
                    seen=seen,
                )
        finally:
            seen.discard(identity)
        return converted

    if isinstance(value, (list, tuple, set, frozenset)):
        seen.add(identity)
        converted = []
        items = value
        if isinstance(value, (set, frozenset)):
            sample = list(islice(iter(value), max(0, budget.remaining) + 1))
            if len(sample) > budget.remaining:
                budget.truncated = True
                sample = sample[: budget.remaining]
            try:
                items = sorted(sample, key=_safe_repr)
            except Exception:
                items = sample
        try:
            for item in items:
                if budget.exhausted:
                    budget.truncated = True
                    converted.append("… collection budget reached")
                    break
                if not budget.take():
                    converted.append("… collection item limit reached")
                    break
                converted.append(
                    _json_ready(
                        item,
                        budget=budget,
                        depth=depth + 1,
                        seen=seen,
                    )
                )
        finally:
            seen.discard(identity)
        return converted

    if isinstance(value, Sequence):
        # Third-party sequence types can be expensive or side-effectful to walk.
        return _safe_repr(value)
    return _safe_repr(value)


def stringify_value(value: Any) -> tuple[str, bool]:
    """Return readable, deterministic and size-bounded plain text."""

    if isinstance(value, str):
        return _truncate(value)
    if isinstance(value, bytes):
        decoded, decoded_truncated = _decode_bytes(value, MAX_STORED_CHARS)
        rendered, rendered_truncated = _truncate(decoded)
        return rendered, decoded_truncated or rendered_truncated

    tensor = _tensor_summary(value)
    if tensor is not None:
        return _truncate(tensor)

    if isinstance(value, (Mapping, list, tuple, set, frozenset)):
        budget = _CollectionBudget()
        try:
            prepared = _json_ready(value, budget=budget)
            rendered = json.dumps(prepared, ensure_ascii=False, indent=2)
        except Exception:
            rendered = _safe_repr(value)
        rendered, rendered_truncated = _truncate(rendered)
        return rendered, budget.truncated or rendered_truncated

    if value is None:
        return "None", False
    if isinstance(value, bool):
        return ("true" if value else "false"), False
    return _truncate(str(value) if isinstance(value, (int, float)) else _safe_repr(value))


def _workflow_nodes(workflow: Any):
    if not isinstance(workflow, dict):
        return ()
    nodes = workflow.get("nodes", ())
    if isinstance(nodes, dict):
        nodes = nodes.values()
    if not isinstance(nodes, Iterable) or isinstance(nodes, (str, bytes)):
        return ()
    return (node for node in nodes if isinstance(node, dict))


def _locate_workflow_node(workflow: Any, locator: Any) -> dict[str, Any] | None:
    if not isinstance(workflow, dict):
        return None
    parts = [part for part in str(locator or "").split(":") if part]
    if not parts:
        return None
    definitions = workflow.get("definitions", {})
    subgraphs = definitions.get("subgraphs", []) if isinstance(definitions, dict) else []
    if not isinstance(subgraphs, list):
        subgraphs = []
    nodes = list(_workflow_nodes(workflow))
    found: dict[str, Any] | None = None
    for index, part in enumerate(parts):
        found = next((node for node in nodes if str(node.get("id")) == part), None)
        if found is None:
            return None
        if index == len(parts) - 1:
            return found
        definition = next(
            (
                item
                for item in subgraphs
                if isinstance(item, dict) and str(item.get("id")) == str(found.get("type"))
            ),
            None,
        )
        if not isinstance(definition, dict):
            return None
        raw_nodes = definition.get("nodes", [])
        nodes = [node for node in raw_nodes if isinstance(node, dict)] if isinstance(raw_nodes, list) else []
    return found


def _patch_workflow_snapshot(
    extra_pnginfo: Any,
    unique_id: Any,
    text: str,
    value_type: str,
    truncated: bool,
    class_type: str = NODE_ID,
) -> bool:
    """Patch the queued workflow copy so image metadata restores this value."""

    if not isinstance(extra_pnginfo, dict) or unique_id is None:
        return False
    node_id = str(unique_id).strip()
    if not node_id:
        return False

    node = _locate_workflow_node(extra_pnginfo.get("workflow"), node_id)
    if not isinstance(node, dict):
        return False
    migrate_any_value_to_text_workflow_node_in_place(node)
    node_type = str(node.get("type") or node.get("class_type") or "")
    if node_type.casefold() != class_type.casefold():
        return False

    values = node.get("widgets_values")
    if isinstance(values, dict):
        updated_values = dict(values)
        updated_values["last_value"] = text
        node["widgets_values"] = updated_values
    elif isinstance(values, (list, tuple)):
        updated_values = list(values)
        if updated_values:
            updated_values[0] = text
        else:
            updated_values.append(text)
        node["widgets_values"] = updated_values
    else:
        node["widgets_values"] = [text]

    node[COPY_STATE_KEY] = {
        "version": 1,
        "values": {"last_value": text},
        "has_value": True,
        "value_type": value_type,
        "truncated": bool(truncated),
    }
    return True


def _record_runtime_value(
    extra_pnginfo: Any,
    unique_id: Any,
    text: str,
    value_type: str,
    truncated: bool,
    class_type: str = NODE_ID,
) -> None:
    if not isinstance(extra_pnginfo, dict) or unique_id is None:
        return
    node_id = str(unique_id).strip()
    if not node_id:
        return
    sidecar = extra_pnginfo.get(RUNTIME_METADATA_KEY)
    if not (
        isinstance(sidecar, dict)
        and sidecar.get("schema_version") == RUNTIME_SCHEMA_VERSION
        and isinstance(sidecar.get("nodes"), dict)
    ):
        sidecar = {"schema_version": RUNTIME_SCHEMA_VERSION, "nodes": {}}
        extra_pnginfo[RUNTIME_METADATA_KEY] = sidecar
    sidecar["nodes"][node_id] = {
        "kind": RUNTIME_KIND,
        "class_type": class_type,
        "value": text,
        "value_type": value_type,
        "truncated": bool(truncated),
    }

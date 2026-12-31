"""What each Sampler Studio really used, for a picture saved while the sampler itself came out of ComfyUI's cache."""

from __future__ import annotations

from collections import OrderedDict
from typing import Any

NAMES = ("mode", "preset", "steps", "cfg", "sampler_name", "scheduler", "denoise", "seed_value")
_KEPT: OrderedDict[tuple[Any, ...], dict[str, Any] | None] = OrderedDict()
_MAX_KEPT = 256


def _key(node_id: Any, inputs: dict[str, Any]) -> tuple[Any, ...] | None:
    values = [inputs.get(name) for name in NAMES]
    if any(not isinstance(value, (str, int, float)) for value in values):
        return None  # a wired value is not known before the run
    return (str(node_id), *values)


def remember(node_id: Any, inputs: dict[str, Any], entry: dict[str, Any]) -> None:
    key = _key(node_id, inputs)
    if key is None:
        return
    before = _KEPT.get(key, entry)
    # Two models gave this same node two different answers: which of them a cached picture had cannot be told.
    # A wired seed changes nothing about the rest, so only the seed is left out.
    if before is not None and before != entry:
        rest = [{name: value for name, value in item.items() if name not in ("seed", "seed_source")} for item in (before, entry)]
        entry = rest[1] if rest[0] == rest[1] else None
    elif before is None:
        entry = None
    _KEPT[key] = entry
    _KEPT.move_to_end(key)
    while len(_KEPT) > _MAX_KEPT:
        _KEPT.popitem(last=False)


def recall(node_id: Any, inputs: dict[str, Any]) -> dict[str, Any] | None:
    key = _key(node_id, inputs)
    return _KEPT.get(key) if key is not None else None

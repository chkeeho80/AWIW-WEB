"""A compact seed source with queue-safe randomization and recent history."""

from __future__ import annotations

from numbers import Integral
from typing import Any


NODE_ID = "Anythingwhatiwant_SeedMemory"
MODE_FIXED = "FIXED"
MODE_RANDOM = "RANDOM EACH RUN"
MODES = (MODE_FIXED, MODE_RANDOM)
MAX_SEED = 1_125_899_906_842_624  # 2**50; exactly representable in JavaScript.
HISTORY_LIMIT = 5
STATE_KEY = "awiw_seed_memory_state"
STATE_VERSION = 1


def _seed_value(value: Any, *, allow_random_sentinel: bool = True) -> int:
    """Return a JSON/JavaScript-safe integer seed."""

    if isinstance(value, bool) or not isinstance(value, Integral):
        raise ValueError("seed must be an integer")
    seed = int(value)
    minimum = -1 if allow_random_sentinel else 0
    if not minimum <= seed <= MAX_SEED:
        raise ValueError(f"seed must be between {minimum} and {MAX_SEED}")
    return seed


def _history_values(value: Any) -> list[int]:
    if not isinstance(value, list):
        return []
    history: list[int] = []
    for item in value:
        try:
            seed = _seed_value(item, allow_random_sentinel=False)
        except ValueError:
            continue
        history.append(seed)
        if len(history) == HISTORY_LIMIT:
            break
    return history


def _append_history(history: Any, seed: int) -> list[int]:
    """Add newest-first while collapsing only consecutive duplicates."""

    normalized = _history_values(history)
    if normalized and normalized[0] == seed:
        return normalized
    return [seed, *normalized][:HISTORY_LIMIT]


def _workflow_node(workflow: Any, locator: Any) -> dict[str, Any] | None:
    """Resolve root or nested ComfyUI execution locators such as ``5:12:3``."""

    if not isinstance(workflow, dict) or locator is None:
        return None
    parts = [part for part in str(locator).split(":") if part]
    if not parts:
        return None

    nodes = workflow.get("nodes")
    definitions = workflow.get("definitions", {})
    subgraphs = definitions.get("subgraphs", []) if isinstance(definitions, dict) else []
    if not isinstance(nodes, list):
        return None

    found: dict[str, Any] | None = None
    for index, part in enumerate(parts):
        found = next(
            (
                candidate
                for candidate in nodes
                if isinstance(candidate, dict)
                and str(candidate.get("id")) == part
            ),
            None,
        )
        if found is None:
            return None
        if index == len(parts) - 1:
            return found

        subgraph_type = found.get("type")
        definition = next(
            (
                candidate
                for candidate in subgraphs
                if isinstance(candidate, dict)
                and str(candidate.get("id")) == str(subgraph_type)
            ),
            None,
        )
        if not isinstance(definition, dict) or not isinstance(definition.get("nodes"), list):
            return None
        nodes = definition["nodes"]

    return found


def _patch_workflow_metadata(
    extra_pnginfo: Any,
    *,
    unique_id: Any,
    seed: int,
    node_id: str = NODE_ID,
) -> None:
    """Make an image-loaded workflow reproduce this execution as a fixed seed."""

    if not isinstance(extra_pnginfo, dict):
        return
    node = _workflow_node(extra_pnginfo.get("workflow"), unique_id)
    if node is None or node.get("type") != node_id:
        return

    widgets_values = node.get("widgets_values")
    if not isinstance(widgets_values, list):
        widgets_values = []
        node["widgets_values"] = widgets_values
    while len(widgets_values) < 2:
        widgets_values.append(None)
    widgets_values[0] = MODE_FIXED
    widgets_values[1] = seed

    state = node.get(STATE_KEY)
    prior_history = state.get("history") if isinstance(state, dict) else []
    node[STATE_KEY] = {
        "version": STATE_VERSION,
        "mode": MODE_FIXED,
        "seed": seed,
        "history": _append_history(prior_history, seed),
    }


def _patch_api_prompt(prompt: Any, *, unique_id: Any, seed: int) -> None:
    if not isinstance(prompt, dict) or unique_id is None:
        return
    node = prompt.get(str(unique_id))
    if not isinstance(node, dict) or not isinstance(node.get("inputs"), dict):
        return
    node["inputs"]["mode"] = MODE_FIXED
    node["inputs"]["seed"] = seed

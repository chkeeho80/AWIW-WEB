"""Native ComfyUI V3 node for Seed Memory."""

from __future__ import annotations

import secrets
from typing import Any

if __package__ == "nodes":
    from features.SeedMemory import (
        MAX_SEED,
        MODE_FIXED,
        MODE_RANDOM,
        MODES,
        _patch_api_prompt,
        _patch_workflow_metadata,
        _seed_value,
    )
else:
    from ..features.SeedMemory import (
        MAX_SEED,
        MODE_FIXED,
        MODE_RANDOM,
        MODES,
        _patch_api_prompt,
        _patch_workflow_metadata,
        _seed_value,
    )


NODE_ID = "Anythingwhatiwant_SeedMemory"
DISPLAY_NAME = "Seed Memory"


def _validate_seed_inputs(mode: Any, seed: Any) -> bool | str:
    if mode not in MODES:
        return f"mode must be one of: {', '.join(MODES)}"
    try:
        _seed_value(seed)
    except ValueError as error:
        return str(error)
    return True


def _resolved_seed(mode: Any, seed: Any) -> int:
    validation = _validate_seed_inputs(mode, seed)
    if validation is not True:
        raise ValueError(validation)
    prepared = _seed_value(seed)
    if mode == MODE_RANDOM or prepared == -1:
        return secrets.randbelow(MAX_SEED + 1)
    return prepared


def _hidden_value(node_class: type, name: str) -> Any:
    holder = getattr(node_class, "hidden", None)
    return getattr(holder, name, None) if holder is not None else None


def create_seed_memory(api: Any) -> type:
    """Create the direct ``io.ComfyNode`` Seed Memory class."""

    io = api.io

    class SeedMemory(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "SeedMemory"

        @classmethod
        def define_schema(cls):
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Values",
                description=(
                    "Seed source. FIXED emits the entered "
                    "seed; RANDOM EACH RUN draws one backend seed shared by every "
                    "connected consumer."
                ),
                inputs=[
                    io.Combo.Input(
                        "mode",
                        display_name="Mode",
                        options=list(MODES),
                        default=MODE_FIXED,
                        socketless=True,
                    ),
                    io.Int.Input(
                        "seed",
                        display_name="Fixed seed",
                        default=0,
                        min=-1,
                        max=MAX_SEED,
                        step=1,
                        # Seed Memory owns randomization through its explicit
                        # mode input. Disable ComfyUI's independent seed
                        # controller so FIXED cannot silently advance and
                        # RANDOM EACH RUN draws exactly once in the backend.
                        control_after_generate=False,
                        socketless=True,
                        tooltip=(
                            "Used in FIXED mode. RANDOM EACH RUN generates a fresh "
                            "backend value regardless of this field."
                        ),
                    ),
                ],
                outputs=[io.Int.Output("seed")],
                hidden=[
                    io.Hidden.prompt,
                    io.Hidden.extra_pnginfo,
                    io.Hidden.unique_id,
                ],
            )

        @classmethod
        def validate_inputs(cls, mode=None, seed=None, **_kwargs):
            return _validate_seed_inputs(mode, seed)

        @classmethod
        def fingerprint_inputs(cls, mode=None, seed=None, **_kwargs):
            if mode == MODE_RANDOM:
                return float("nan")
            try:
                value = _seed_value(seed)
            except ValueError:
                return float("nan")
            return float("nan") if value == -1 else value

        @classmethod
        def execute(cls, mode=MODE_FIXED, seed=0):
            actual = _resolved_seed(mode, seed)
            unique_id = _hidden_value(cls, "unique_id")
            _patch_workflow_metadata(
                _hidden_value(cls, "extra_pnginfo"),
                unique_id=unique_id,
                seed=actual,
                node_id=NODE_ID,
            )
            _patch_api_prompt(
                _hidden_value(cls, "prompt"),
                unique_id=unique_id,
                seed=actual,
            )
            return io.NodeOutput(
                actual,
                ui={"seed_memory_value": [actual]},
            )

    SeedMemory.__name__ = "SeedMemory"
    SeedMemory.__qualname__ = "SeedMemory"
    return SeedMemory


__all__ = [
    "DISPLAY_NAME",
    "NODE_ID",
    "create_seed_memory",
]

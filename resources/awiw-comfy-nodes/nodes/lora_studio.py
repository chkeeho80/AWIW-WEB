"""Native ComfyUI V3 node for LoRA Studio."""

from __future__ import annotations

import threading
from collections import OrderedDict
from typing import Any

if __package__ == "nodes":
    from features.LoRAStudio import (
        _MAX_STRENGTH,
        _MIN_STRENGTH,
        _NO_LORA_SELECTED,
        _execute_lora_stack,
        _lora_cache_fingerprint,
        _lora_choices,
        _validate_lora_inputs,
    )
else:
    from ..features.LoRAStudio import (
        _MAX_STRENGTH,
        _MIN_STRENGTH,
        _NO_LORA_SELECTED,
        _execute_lora_stack,
        _lora_cache_fingerprint,
        _lora_choices,
        _validate_lora_inputs,
    )


NODE_ID = "Anythingwhatiwant_LoRAStudio"
DISPLAY_NAME = "LoRA Studio"
_MAX_RUNTIME_STATES = 128
# This bounds only this node's optional raw-weight reuse references. ComfyUI
# owns the live patched outputs and their memory policy independently.
_MAX_CACHED_WEIGHT_BYTES = 1024 * 1024 * 1024
_ANONYMOUS_RUNTIME_KEY = "__awiw_lora_v3_anonymous__"


class _LoRARuntimeState:
    """Mutable per-node cache state for the classmethod-based V3 executor."""

    def __init__(self) -> None:
        self.loaded_lora: tuple[str, Any, Any] | tuple[str, Any] | None = None
        self.loaded_lora_cache: dict[str, tuple[Any, Any]] = {}
        self.loaded_lora_signatures: dict[str, tuple[int, int, int, int, int]] = {}
        self.cached_sizes: dict[str, tuple[Any, int]] = {}

    def retained_bytes(self) -> int:
        for path in list(self.cached_sizes):
            if path not in self.loaded_lora_cache:
                del self.cached_sizes[path]
        total = 0
        for path, entry in self.loaded_lora_cache.items():
            previous = self.cached_sizes.get(path)
            if previous is None or previous[0] is not entry:
                size = _weight_bytes(entry[0], self.loaded_lora_signatures.get(path, (0,))[0])
                self.cached_sizes[path] = (entry, size)
            total += self.cached_sizes[path][1]
        return total

    def clear(self) -> None:
        self.loaded_lora = None
        self.loaded_lora_cache.clear()
        self.loaded_lora_signatures.clear()
        self.cached_sizes.clear()


def _weight_bytes(weights: Any, file_bytes: int) -> int:
    """Account storage once on cache insertion without copying tensor data."""

    pending = [weights]
    seen: set[int] = set()
    storages: set[tuple[Any, ...]] = set()
    total = 0
    while pending:
        value = pending.pop()
        if id(value) in seen:
            continue
        seen.add(id(value))
        if isinstance(value, dict):
            pending.extend(value.values())
        elif isinstance(value, (list, tuple)):
            pending.extend(value)
        elif callable(getattr(value, "untyped_storage", None)):
            try:
                storage = value.untyped_storage()
                size = int(storage.nbytes())
                key = (str(storage.device), storage.data_ptr(), size)
            except (AttributeError, RuntimeError, TypeError, ValueError, OSError):
                continue
            if key not in storages:
                storages.add(key)
                total += size
    # Unknown payloads still cost at least their on-disk weight size. Real
    # tensor storage also covers views and compressed checkpoint expansion.
    return max(int(file_bytes), total)


def create_lora_studio(api: Any) -> type:
    """Create the direct ``io.ComfyNode`` class for the loaded V3 API."""

    io = api.io
    runtime_lock = threading.RLock()
    runtime_states: OrderedDict[str, _LoRARuntimeState] = OrderedDict()

    def runtime_state(unique_id: Any) -> _LoRARuntimeState:
        key = str(unique_id).strip() if unique_id is not None else ""
        key = key or _ANONYMOUS_RUNTIME_KEY
        state = runtime_states.get(key)
        if state is None:
            state = _LoRARuntimeState()
            runtime_states[key] = state
        else:
            runtime_states.move_to_end(key)
        while len(runtime_states) > _MAX_RUNTIME_STATES:
            runtime_states.popitem(last=False)
        return state

    def trim_weight_cache() -> None:
        sizes = [(state, state.retained_bytes()) for state in runtime_states.values()]
        total = sum(size for _state, size in sizes)
        for state, size in sizes:
            if total <= _MAX_CACHED_WEIGHT_BYTES:
                break
            state.clear()
            total -= size

    class LoRAStudio(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "LoRAStudio"
        _awiw_runtime_states = runtime_states

        @classmethod
        def define_schema(cls):
            loras = _lora_choices()
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Model",
                description=(
                    "LoRA Studio. Model and CLIP can be "
                    "supplied wirelessly at queue time."
                ),
                inputs=[
                    io.Model.Input("model"),
                    io.Clip.Input("clip"),
                    io.Combo.Input(
                        "lora_name",
                        display_name="LoRA",
                        options=loras,
                        default=_NO_LORA_SELECTED,
                        socketless=True,
                        tooltip="Select one LoRA for the LoRA stack.",
                    ),
                    io.Float.Input(
                        "strength_model",
                        display_name="Model strength",
                        default=1.0,
                        min=_MIN_STRENGTH,
                        max=_MAX_STRENGTH,
                        step=0.01,
                        round=0.01,
                        socketless=True,
                    ),
                    io.Float.Input(
                        "strength_clip",
                        display_name="CLIP strength",
                        default=1.0,
                        min=_MIN_STRENGTH,
                        max=_MAX_STRENGTH,
                        step=0.01,
                        round=0.01,
                        socketless=True,
                    ),
                    io.String.Input(
                        "lora_stack_json",
                        display_name="Serialized LoRA stack",
                        default="",
                        multiline=False,
                        dynamic_prompts=False,
                        socketless=True,
                        advanced=True,
                        tooltip=(
                            "Concrete version-1 stack data used for multi-LoRA "
                            "execution."
                        ),
                    ),
                    io.Combo.Input(
                        "trigger_mode",
                        display_name="Trigger words",
                        options=["all", "selected", "none"],
                        default="all",
                        socketless=True,
                    ),
                ],
                outputs=[
                    io.Model.Output("model"),
                    io.Clip.Output("clip"),
                    io.String.Output("lora_prompt"),
                ],
                hidden=[io.Hidden.unique_id],
            )

        @classmethod
        def validate_inputs(cls, **kwargs):
            return _validate_lora_inputs(**kwargs)

        @classmethod
        def fingerprint_inputs(cls, **kwargs):
            return _lora_cache_fingerprint(**kwargs)

        @classmethod
        def execute(cls, **kwargs):
            values = dict(kwargs)
            unique_id = values.pop("unique_id", None)
            if unique_id is None:
                unique_id = getattr(getattr(cls, "hidden", None), "unique_id", None)
            with runtime_lock:
                state = runtime_state(unique_id)
                # Do not keep a second stale weight reference if loading fails.
                state.loaded_lora = None
                try:
                    result, state.loaded_lora = _execute_lora_stack(
                        **values,
                        loaded_lora_cache=state.loaded_lora_cache,
                        loaded_lora_signatures=state.loaded_lora_signatures,
                    )
                finally:
                    # Also enforce the budget after a partial stack failure.
                    trim_weight_cache()
            return io.NodeOutput(*result)

    LoRAStudio.__name__ = "LoRAStudio"
    LoRAStudio.__qualname__ = "LoRAStudio"
    return LoRAStudio


__all__ = [
    "DISPLAY_NAME",
    "NODE_ID",
    "create_lora_studio",
]

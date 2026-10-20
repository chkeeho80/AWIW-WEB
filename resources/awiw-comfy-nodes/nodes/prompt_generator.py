"""Native ComfyUI V3 nodes for Prompt Generator."""

from __future__ import annotations

from typing import Any

if __package__ == "nodes":
    from features.PromptGenerator import (
        MAX_SEED,
        _DEVICES,
        _MODES,
        _PROVIDERS,
        _clip_schema_choices,
        _clip_type_options,
        _execute_prompt_generator,
        _finalize_prompt_generation,
        _validate_prompt_generator_inputs,
    )
else:
    from ..features.PromptGenerator import (
        MAX_SEED,
        _DEVICES,
        _MODES,
        _PROVIDERS,
        _clip_schema_choices,
        _clip_type_options,
        _execute_prompt_generator,
        _finalize_prompt_generation,
        _validate_prompt_generator_inputs,
    )


NODE_ID = "Anythingwhatiwant_PromptGenerator"
FINALIZER_NODE_ID = "Anythingwhatiwant_PromptGeneratorFinalize"
DISPLAY_NAME = "Prompt Generator"
FINALIZER_DISPLAY_NAME = "Prompt Generator Finalize"


def _hidden_value(node_class: type, kwargs: dict[str, Any], name: str) -> Any:
    """Read normalized V3 hidden inputs, with direct-call test compatibility."""

    fallback = kwargs.pop(name, None)
    holder = getattr(node_class, "hidden", None)
    return getattr(holder, name, None) if holder is not None else fallback


def create_prompt_generator(api: Any) -> type:
    """Create the public native ``io.ComfyNode`` Prompt Generator class."""

    io = api.io

    class PromptGenerator(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "PromptGenerator"

        @classmethod
        def define_schema(cls):
            clip_types = _clip_type_options()
            clip_names, clip_name_default, clip_type_default = (
                _clip_schema_choices(clip_types)
            )
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Text",
                description=(
                    "Prompt Generator. Built-in mode "
                    "expands only through core ComfyUI nodes and a native V3 "
                    "finalizer."
                ),
                enable_expand=True,
                inputs=[
                    io.Combo.Input(
                        "mode",
                        display_name="Mode",
                        options=list(_MODES),
                        default="generate",
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "clip_name",
                        display_name="Text encoder",
                        options=clip_names,
                        default=clip_name_default,
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "clip_type",
                        display_name="CLIP type",
                        options=clip_types,
                        default=clip_type_default,
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "device",
                        display_name="Device",
                        options=list(_DEVICES),
                        default="default",
                        socketless=True,
                        advanced=True,
                    ),
                    io.Int.Input(
                        "max_length",
                        display_name="Maximum length",
                        default=1024,
                        min=1,
                        max=32768,
                        step=1,
                        socketless=True,
                    ),
                    io.Boolean.Input(
                        "sampling_enabled",
                        display_name="Sampling",
                        default=True,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Float.Input(
                        "temperature",
                        display_name="Temperature",
                        default=0.7,
                        min=0.01,
                        max=2.0,
                        step=0.000001,
                        round=0.000001,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Int.Input(
                        "top_k",
                        display_name="Top K",
                        default=64,
                        min=0,
                        max=1000,
                        step=1,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Float.Input(
                        "top_p",
                        display_name="Top P",
                        default=0.95,
                        min=0.0,
                        max=1.0,
                        step=0.01,
                        round=0.01,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Float.Input(
                        "min_p",
                        display_name="Min P",
                        default=0.05,
                        min=0.0,
                        max=1.0,
                        step=0.01,
                        round=0.01,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Float.Input(
                        "repetition_penalty",
                        display_name="Repetition penalty",
                        default=1.05,
                        min=0.0,
                        max=5.0,
                        step=0.01,
                        round=0.01,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Int.Input(
                        "seed_value",
                        display_name="Seed",
                        default=0,
                        min=0,
                        max=MAX_SEED,
                        step=1,
                        control_after_generate=True,
                        socketless=True,
                    ),
                    io.Float.Input(
                        "presence_penalty",
                        display_name="Presence penalty",
                        default=0.0,
                        min=0.0,
                        max=5.0,
                        step=0.01,
                        round=0.01,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Boolean.Input(
                        "thinking",
                        display_name="Thinking",
                        default=False,
                        socketless=True,
                    ),
                    io.Boolean.Input(
                        "use_default_template",
                        display_name="Use default template",
                        tooltip="Apply the model's chat template. Supported native models receive system instructions separately; raw templates keep the combined input.",
                        default=True,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Boolean.Input(
                        "strip_reasoning",
                        display_name="Remove inline reasoning",
                        tooltip="Remove embedded <think> and <thinking> blocks. Reasoning returned separately by ComfyUI is always excluded from the final prompt.",
                        default=True,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Boolean.Input(
                        "trim_output",
                        display_name="Trim output",
                        default=True,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Boolean.Input(
                        "cleanup_output",
                        display_name="Cleanup output",
                        default=False,
                        socketless=True,
                    ),
                    io.String.Input(
                        "replacement_rules",
                        display_name="Replacement rules",
                        default="",
                        multiline=True,
                        dynamic_prompts=False,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Boolean.Input(
                        "match_case",
                        display_name="Match case",
                        default=False,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Boolean.Input(
                        "whole_words",
                        display_name="Whole words",
                        default=True,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Boolean.Input(
                        "sort_longest",
                        display_name="Prefer longest rules",
                        default=True,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Combo.Input(
                        "newline_mode",
                        display_name="Newlines",
                        options=["comma", "space", "keep"],
                        default="comma",
                        socketless=True,
                        advanced=True,
                    ),
                    io.Boolean.Input(
                        "normalize_spaces",
                        display_name="Normalize spaces",
                        default=True,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Boolean.Input(
                        "clean_commas",
                        display_name="Clean commas",
                        default=True,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Boolean.Input(
                        "remove_invisible",
                        display_name="Remove invisible characters",
                        default=True,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Combo.Input(
                        "unicode_form",
                        display_name="Unicode normalization",
                        options=["NFC", "NFKC", "off"],
                        default="NFC",
                        socketless=True,
                        advanced=True,
                    ),
                    io.Boolean.Input(
                        "trim_edges",
                        display_name="Trim edges",
                        default=True,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Combo.Input(
                        "provider",
                        display_name="Provider",
                        options=list(_PROVIDERS),
                        default="builtin",
                        socketless=True,
                    ),
                    io.String.Input(
                        "ollama_model",
                        display_name="Ollama model",
                        default="",
                        socketless=True,
                    ),
                    io.String.Input(
                        "system_prompt",
                        display_name="System prompt",
                        optional=True,
                        force_input=True,
                    ),
                    io.String.Input(
                        "user_prompt",
                        display_name="User prompt",
                        optional=True,
                        force_input=True,
                    ),
                    io.Int.Input(
                        "seed",
                        display_name="Seed override",
                        optional=True,
                        force_input=True,
                    ),
                ],
                outputs=[io.String.Output("prompt")],
                hidden=[io.Hidden.extra_pnginfo, io.Hidden.unique_id],
            )

        @classmethod
        def validate_inputs(cls, **kwargs):
            return _validate_prompt_generator_inputs(**kwargs)

        @classmethod
        def execute(cls, **kwargs):
            extra_pnginfo = _hidden_value(cls, kwargs, "extra_pnginfo")
            unique_id = _hidden_value(cls, kwargs, "unique_id")
            payload = _execute_prompt_generator(
                **kwargs,
                extra_pnginfo=extra_pnginfo,
                unique_id=unique_id,
                finalizer_node_id=FINALIZER_NODE_ID,
            )
            return io.NodeOutput(
                *payload["result"],
                ui=payload.get("ui"),
                expand=payload.get("expand"),
            )

    PromptGenerator.__name__ = "PromptGenerator"
    PromptGenerator.__qualname__ = "PromptGenerator"
    return PromptGenerator


def create_prompt_generator_finalizer(api: Any) -> type:
    """Create the internal native V3 finalizer used by the expansion graph."""

    io = api.io

    class PromptGeneratorFinalizer(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "PromptGenerator"

        @classmethod
        def define_schema(cls):
            return io.Schema(
                node_id=FINALIZER_NODE_ID,
                display_name=FINALIZER_DISPLAY_NAME,
                category="_internal/Anythingwhatiwant",
                description="Internal native V3 Prompt Generator finalizer.",
                is_dev_only=True,
                inputs=[
                    io.String.Input("generated_text", force_input=True),
                    io.String.Input("user_prompt", default=""),
                    io.Boolean.Input("strip_reasoning", default=True),
                    io.Boolean.Input("trim_output", default=True),
                    io.Boolean.Input("cleanup_output", default=False),
                    io.String.Input("replacement_rules", default=""),
                    io.Boolean.Input("match_case", default=False),
                    io.Boolean.Input("whole_words", default=True),
                    io.Boolean.Input("sort_longest", default=True),
                    io.Combo.Input(
                        "newline_mode",
                        options=["comma", "space", "keep"],
                        default="comma",
                    ),
                    io.Boolean.Input("normalize_spaces", default=True),
                    io.Boolean.Input("clean_commas", default=True),
                    io.Boolean.Input("remove_invisible", default=True),
                    io.Combo.Input(
                        "unicode_form",
                        options=["NFC", "NFKC", "off"],
                        default="NFC",
                    ),
                    io.Boolean.Input("trim_edges", default=True),
                    io.Boolean.Input("default_system_used", default=False),
                    io.Int.Input("seed", default=0, min=0, max=MAX_SEED),
                    io.Combo.Input(
                        "seed_source",
                        options=["local", "linked"],
                        default="local",
                    ),
                    io.String.Input("parent_unique_id", default=""),
                    io.String.Input(
                        "generated_reasoning", default="", optional=True, force_input=True
                    ),
                ],
                outputs=[io.String.Output("prompt")],
                hidden=[io.Hidden.extra_pnginfo],
            )

        @classmethod
        def execute(cls, **kwargs):
            extra_pnginfo = _hidden_value(cls, kwargs, "extra_pnginfo")
            payload = _finalize_prompt_generation(
                **kwargs,
                extra_pnginfo=extra_pnginfo,
            )
            return io.NodeOutput(*payload["result"], ui=payload["ui"])

    PromptGeneratorFinalizer.__name__ = "PromptGeneratorFinalizer"
    PromptGeneratorFinalizer.__qualname__ = "PromptGeneratorFinalizer"
    return PromptGeneratorFinalizer


__all__ = [
    "DISPLAY_NAME",
    "FINALIZER_DISPLAY_NAME",
    "FINALIZER_NODE_ID",
    "NODE_ID",
    "create_prompt_generator",
    "create_prompt_generator_finalizer",
]

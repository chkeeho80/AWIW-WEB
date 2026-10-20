"""Native ComfyUI V3 node for Prompt Encoder."""

from __future__ import annotations

from typing import Any

if __package__ == "nodes":
    from features.PromptEncoder import NEGATIVE_MODES, _execute_prompt_encoder
else:
    from ..features.PromptEncoder import NEGATIVE_MODES, _execute_prompt_encoder


NODE_ID = "Anythingwhatiwant_PromptEncoder"
DISPLAY_NAME = "Prompt Encoder"


def create_prompt_encoder(api: Any) -> type:
    """Create the direct ``io.ComfyNode`` class for the loaded V3 API."""

    io = api.io

    class PromptEncoder(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "PromptEncoder"

        @classmethod
        def define_schema(cls):
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Conditioning",
                description=(
                    "Prompt encoder. A unique Model, "
                    "Prompt Generator, Multiline Text, or LoRA source can be "
                    "supplied wirelessly at queue time."
                ),
                inputs=[
                    io.Clip.Input("clip"),
                    io.String.Input(
                        "positive_prompt",
                        display_name="Positive prompt",
                        default="",
                        multiline=True,
                        dynamic_prompts=True,
                        socketless=True,
                    ),
                    io.String.Input(
                        "negative_prompt",
                        display_name="Negative prompt",
                        default="",
                        multiline=True,
                        dynamic_prompts=True,
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "negative_mode",
                        display_name="Negative mode",
                        options=list(NEGATIVE_MODES),
                        default="normal",
                        socketless=True,
                    ),
                    io.Boolean.Input(
                        "generator_enabled",
                        display_name="Use prompt source",
                        default=True,
                        socketless=True,
                        tooltip=(
                            "Use one unambiguous Prompt Generator, or fall back "
                            "to one Multiline Text source."
                        ),
                    ),
                    io.String.Input(
                        "positive_in",
                        display_name="Positive text override",
                        optional=True,
                        force_input=True,
                    ),
                    io.String.Input(
                        "negative_in",
                        display_name="Negative text override",
                        optional=True,
                        force_input=True,
                    ),
                    io.String.Input(
                        "lora_prompt",
                        display_name="LoRA prompt",
                        optional=True,
                        force_input=True,
                    ),
                    io.Boolean.Input(
                        "lora_prompt_enabled",
                        display_name="Include LoRA prompt",
                        default=True,
                        optional=True,
                        socketless=True,
                        tooltip=(
                            "Append LoRA trigger words and tags to the positive "
                            "prompt. Turn off to preserve restored prompt text; "
                            "LoRA model and CLIP weights still apply."
                        ),
                    ),
                ],
                outputs=[
                    io.Conditioning.Output("positive"),
                    io.Conditioning.Output("negative"),
                    io.String.Output("positive_text"),
                    io.String.Output("negative_text"),
                ],
            )

        @classmethod
        def execute(cls, **kwargs):
            payload = _execute_prompt_encoder(**kwargs)
            return io.NodeOutput(*payload["result"], ui=payload["ui"])

    PromptEncoder.__name__ = "PromptEncoder"
    PromptEncoder.__qualname__ = "PromptEncoder"
    return PromptEncoder


__all__ = [
    "DISPLAY_NAME",
    "NODE_ID",
    "create_prompt_encoder",
]

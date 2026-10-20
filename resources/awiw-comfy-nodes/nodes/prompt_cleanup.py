"""Native ComfyUI V3 node for Prompt Cleanup."""

from __future__ import annotations

from typing import Any

if __package__ == "nodes":
    from features.PromptCleanup import (
        _NEWLINE_MODES,
        _UNICODE_FORMS,
        _execute_prompt_cleanup,
    )
else:
    from ..features.PromptCleanup import (
        _NEWLINE_MODES,
        _UNICODE_FORMS,
        _execute_prompt_cleanup,
    )


NODE_ID = "Anythingwhatiwant_PromptCleanup"
DISPLAY_NAME = "Prompt Cleanup"


def create_prompt_cleanup(api: Any) -> type:
    """Create the direct ``io.ComfyNode`` class for the loaded V3 API."""

    io = api.io

    class PromptCleanup(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "PromptCleanup"

        @classmethod
        def define_schema(cls):
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Text",
                description=(
                    "Prompt cleanup. Normalizes pasted "
                    "text and applies literal replacement rules."
                ),
                inputs=[
                    io.String.Input(
                        "text",
                        display_name="Text",
                        force_input=True,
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
                        display_name="Longest rule first",
                        default=True,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Combo.Input(
                        "newline_mode",
                        display_name="Newlines",
                        options=list(_NEWLINE_MODES),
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
                        options=list(_UNICODE_FORMS),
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
                ],
                outputs=[io.String.Output("cleaned_text")],
            )

        @classmethod
        def execute(cls, **kwargs):
            payload = _execute_prompt_cleanup(**kwargs)
            return io.NodeOutput(*payload["result"], ui=payload["ui"])

    PromptCleanup.__name__ = "PromptCleanup"
    PromptCleanup.__qualname__ = "PromptCleanup"
    return PromptCleanup


__all__ = [
    "DISPLAY_NAME",
    "NODE_ID",
    "create_prompt_cleanup",
]

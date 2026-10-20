"""Native ComfyUI V3 node for Prompt Combiner."""

from __future__ import annotations

from typing import Any

if __package__ == "nodes":
    from features.PromptCombiner import (
        _NEWLINE_MODES,
        _SEPARATOR_MODES,
        _UNICODE_FORMS,
        _execute_prompt_combiner,
    )
else:
    from ..features.PromptCombiner import (
        _NEWLINE_MODES,
        _SEPARATOR_MODES,
        _UNICODE_FORMS,
        _execute_prompt_combiner,
    )


NODE_ID = "Anythingwhatiwant_PromptCombiner"
DISPLAY_NAME = "Prompt Combiner"
AUTOGROW_INPUT_ID = "texts"
AUTOGROW_INPUT_NAMES = tuple(f"text_{index}" for index in range(1, 101))


def create_prompt_combiner(api: Any) -> type:
    """Create the direct ``io.ComfyNode`` class for the loaded V3 API."""

    io = api.io

    class PromptCombiner(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "PromptCombiner"

        @classmethod
        def define_schema(cls):
            text_template = io.String.Input(
                "text",
                optional=True,
                force_input=True,
            )
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Text",
                description=(
                    "Prompt combiner with native "
                    "Autogrow text sockets."
                ),
                accept_all_inputs=True,
                inputs=[
                    io.Combo.Input(
                        "separator_mode",
                        display_name="Separator",
                        options=list(_SEPARATOR_MODES),
                        default="comma",
                        socketless=True,
                    ),
                    io.String.Input(
                        "custom_separator",
                        display_name="Custom separator",
                        default=", ",
                        socketless=True,
                    ),
                    io.Boolean.Input(
                        "skip_empty",
                        display_name="Skip empty inputs",
                        default=True,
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
                    io.Autogrow.Input(
                        AUTOGROW_INPUT_ID,
                        display_name="Text inputs",
                        optional=True,
                        template=io.Autogrow.TemplateNames(
                            text_template,
                            names=list(AUTOGROW_INPUT_NAMES),
                            min=2,
                        ),
                    ),
                ],
                outputs=[io.String.Output("prompt")],
            )

        @classmethod
        def execute(cls, texts=None, **kwargs):
            if texts is not None and not isinstance(texts, dict):
                raise ValueError("texts must be an Autogrow input dictionary")
            values = dict(kwargs)
            for name, value in (texts or {}).items():
                if name in values:
                    raise ValueError(f"dynamic input {name!r} was provided twice")
                values[name] = value
            payload = _execute_prompt_combiner(**values)
            return io.NodeOutput(*payload["result"], ui=payload["ui"])

    PromptCombiner.__name__ = "PromptCombiner"
    PromptCombiner.__qualname__ = "PromptCombiner"
    return PromptCombiner


__all__ = [
    "AUTOGROW_INPUT_ID",
    "AUTOGROW_INPUT_NAMES",
    "DISPLAY_NAME",
    "NODE_ID",
    "create_prompt_combiner",
]

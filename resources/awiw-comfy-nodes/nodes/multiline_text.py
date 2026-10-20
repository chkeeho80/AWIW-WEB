"""Native ComfyUI V3 node for Multiline Text."""

from __future__ import annotations

from typing import Any

if __package__ == "nodes":
    from features.MultilineText import _execute_multiline_text
else:
    from ..features.MultilineText import _execute_multiline_text


NODE_ID = "Anythingwhatiwant_MultilineText"
DISPLAY_NAME = "Multiline Text"


def create_multiline_text(api: Any) -> type:
    """Create the direct ``io.ComfyNode`` class for the loaded V3 API."""

    io = api.io

    class MultilineText(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "MultilineText"

        @classmethod
        def define_schema(cls):
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Text",
                description=(
                    "Reusable multiline text source. Linked text "
                    "overrides the saved local editor value."
                ),
                inputs=[
                    io.String.Input(
                        "text",
                        display_name="Text",
                        default="",
                        multiline=True,
                        dynamic_prompts=True,
                        socketless=True,
                    ),
                    io.String.Input(
                        "text_in",
                        display_name="Text override",
                        optional=True,
                        force_input=True,
                    ),
                ],
                outputs=[io.String.Output("text")],
            )

        @classmethod
        def execute(cls, **kwargs):
            payload = _execute_multiline_text(**kwargs)
            return io.NodeOutput(*payload["result"], ui=payload["ui"])

    MultilineText.__name__ = "MultilineText"
    MultilineText.__qualname__ = "MultilineText"
    return MultilineText


__all__ = [
    "DISPLAY_NAME",
    "NODE_ID",
    "create_multiline_text",
]

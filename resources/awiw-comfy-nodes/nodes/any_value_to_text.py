"""Native ComfyUI V3 node for Any Value to Text."""

from __future__ import annotations

from typing import Any

if __package__ == "nodes":
    from features.AnyValueToText import (
        _SOURCE_UNSET,
        _patch_workflow_snapshot,
        _record_runtime_value,
        stringify_value,
    )
else:
    from ..features.AnyValueToText import (
        _SOURCE_UNSET,
        _patch_workflow_snapshot,
        _record_runtime_value,
        stringify_value,
    )


NODE_ID = "Anythingwhatiwant_AnyValueToText"
DISPLAY_NAME = "Any Value to Text"


def _hidden_value(node_class: type, name: str) -> Any:
    holder = getattr(node_class, "hidden", None)
    return getattr(holder, name, None) if holder is not None else None


def create_any_value_to_text(api: Any) -> type:
    """Create the direct ``io.ComfyNode`` Any Value to Text class."""

    io = api.io

    class AnyValueToText(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "AnyValueToText"

        @classmethod
        def define_schema(cls):
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Text",
                description=(
                    "Value viewer. Converts any connected "
                    "source into bounded readable text and remembers the latest result."
                ),
                is_output_node=True,
                inputs=[
                    io.String.Input(
                        "last_value",
                        display_name="Last value",
                        default="",
                        multiline=True,
                        socketless=True,
                    ),
                    io.AnyType.Input(
                        "source",
                        display_name="Source",
                        optional=True,
                        extra_dict={"forceInput": True},
                    ),
                ],
                outputs=[io.String.Output("text")],
                hidden=[io.Hidden.extra_pnginfo, io.Hidden.unique_id],
            )

        @classmethod
        def execute(cls, last_value="", source=_SOURCE_UNSET):
            if source is _SOURCE_UNSET:
                return io.NodeOutput(str(last_value or ""))

            text, truncated = stringify_value(source)
            value_type = type(source).__name__
            extra_pnginfo = _hidden_value(cls, "extra_pnginfo")
            unique_id = _hidden_value(cls, "unique_id")
            _patch_workflow_snapshot(
                extra_pnginfo,
                unique_id,
                text,
                value_type,
                truncated,
                class_type=NODE_ID,
            )
            _record_runtime_value(
                extra_pnginfo,
                unique_id,
                text,
                value_type,
                truncated,
                class_type=NODE_ID,
            )
            return io.NodeOutput(
                text,
                ui={
                    "any_value_to_text_text": [text],
                    "any_value_to_text_type": [value_type],
                    "any_value_to_text_truncated": [truncated],
                },
            )

    AnyValueToText.__name__ = "AnyValueToText"
    AnyValueToText.__qualname__ = "AnyValueToText"
    return AnyValueToText


__all__ = [
    "DISPLAY_NAME",
    "NODE_ID",
    "create_any_value_to_text",
]

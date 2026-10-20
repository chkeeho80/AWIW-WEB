"""Native ComfyUI V3 node for Resolution Studio."""

from __future__ import annotations

import logging
from typing import Any

if __package__ == "nodes":
    from features.ResolutionStudio import (
        ALIGNMENT_OPTIONS,
        ASPECT_RATIO_OPTIONS,
        DEFAULT_ASPECT_RATIO,
        DEFAULT_DRAFT_ALIGNMENT,
        DEFAULT_DRAFT_HEIGHT,
        DEFAULT_DRAFT_NAME,
        DEFAULT_DRAFT_WIDTH,
        EMPTY_PRESET_OPTION,
        MAX_DIMENSION,
        MIN_DIMENSION,
        MODES,
        OUTPUT_SCALE_OPTIONS,
        RESIZE_FITS,
        RESIZE_POLICIES,
        _execute_resolution,
        _fingerprint_resolution_inputs,
        _library_snapshot,
        _resolve_concrete_dimensions,
        _validate_resolution_inputs,
    )
else:
    from ..features.ResolutionStudio import (
        ALIGNMENT_OPTIONS,
        ASPECT_RATIO_OPTIONS,
        DEFAULT_ASPECT_RATIO,
        DEFAULT_DRAFT_ALIGNMENT,
        DEFAULT_DRAFT_HEIGHT,
        DEFAULT_DRAFT_NAME,
        DEFAULT_DRAFT_WIDTH,
        EMPTY_PRESET_OPTION,
        MAX_DIMENSION,
        MIN_DIMENSION,
        MODES,
        OUTPUT_SCALE_OPTIONS,
        RESIZE_FITS,
        RESIZE_POLICIES,
        _execute_resolution,
        _fingerprint_resolution_inputs,
        _library_snapshot,
        _resolve_concrete_dimensions,
        _validate_resolution_inputs,
    )


LOGGER = logging.getLogger(__name__)
NODE_ID = "Anythingwhatiwant_ResolutionStudio"
DISPLAY_NAME = "Resolution Studio"


def _schema_preset_state() -> tuple[list[dict[str, Any]], str, dict[str, Any] | None]:
    try:
        snapshot = _library_snapshot()
    except ValueError as error:
        LOGGER.error("Could not load resolution presets for Resolution Studio: %s", error)
        snapshot = {"presets": [], "recent": None}
    records = [dict(record) for record in snapshot["presets"]]
    options = [record["name"] for record in records] or [EMPTY_PRESET_OPTION]
    selected = next(
        (record for record in records if record["name"] == snapshot["recent"]),
        records[0] if records else None,
    )
    default = selected["name"] if selected else options[0]
    return records, default, selected


def create_resolution_studio(api: Any) -> type:
    """Create the direct ``io.ComfyNode`` class for the loaded V3 API."""

    io = api.io

    class ResolutionStudio(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "ResolutionStudio"

        @classmethod
        def define_schema(cls):
            preset_records, default_preset, selected = _schema_preset_state()
            default_width = selected["width"] if selected else DEFAULT_DRAFT_WIDTH
            default_height = selected["height"] if selected else DEFAULT_DRAFT_HEIGHT
            default_alignment = (
                "off"
                if selected and selected["alignment"] == 0
                else str(selected["alignment"])
                if selected
                else DEFAULT_DRAFT_ALIGNMENT
            )
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Values",
                description=(
                    "Resolution Studio. Presets copy "
                    "concrete dimensions into the saved workflow."
                ),
                inputs=[
                    io.Combo.Input(
                        "mode",
                        display_name="Mode",
                        options=list(MODES),
                        default="preset" if selected else "custom",
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "preset",
                        display_name="Preset",
                        options=[record["name"] for record in preset_records]
                        or [EMPTY_PRESET_OPTION],
                        default=default_preset,
                        socketless=True,
                        tooltip=(
                            "Selecting a preset copies its dimensions into the "
                            "native width and height widgets."
                        ),
                        extra_dict={
                            "awiw_resolution_preset_options": preset_records,
                        },
                    ),
                    io.Int.Input(
                        "custom_width",
                        display_name="Width",
                        default=default_width,
                        min=MIN_DIMENSION,
                        max=MAX_DIMENSION,
                        step=1,
                        socketless=True,
                    ),
                    io.Int.Input(
                        "custom_height",
                        display_name="Height",
                        default=default_height,
                        min=MIN_DIMENSION,
                        max=MAX_DIMENSION,
                        step=1,
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "alignment",
                        display_name="Alignment",
                        options=list(ALIGNMENT_OPTIONS),
                        default=default_alignment,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Boolean.Input(
                        "swapped",
                        display_name="Swap width / height",
                        default=False,
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "aspect_ratio",
                        display_name="Aspect ratio template",
                        options=list(ASPECT_RATIO_OPTIONS),
                        default=DEFAULT_ASPECT_RATIO,
                        socketless=True,
                        advanced=True,
                    ),
                    io.String.Input(
                        "draft_name",
                        display_name="Draft name",
                        default=selected["name"] if selected else DEFAULT_DRAFT_NAME,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Combo.Input(
                        "output_scale",
                        display_name="Output scale",
                        options=list(OUTPUT_SCALE_OPTIONS),
                        default="base",
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "resize_policy",
                        display_name="Resize policy",
                        options=list(RESIZE_POLICIES),
                        default="downscale_only",
                        socketless=True,
                        advanced=True,
                    ),
                    io.Combo.Input(
                        "resize_fit",
                        display_name="Resize fit",
                        options=list(RESIZE_FITS),
                        default="center_crop",
                        socketless=True,
                        advanced=True,
                    ),
                    io.Image.Input(
                        "image",
                        display_name="Image",
                        optional=True,
                    ),
                ],
                outputs=[
                    io.Int.Output("width"),
                    io.Int.Output("height"),
                    io.Image.Output("resized_image"),
                ],
            )

        @classmethod
        def validate_inputs(cls, **kwargs):
            return _validate_resolution_inputs(
                **kwargs,
                dimension_resolver=_resolve_concrete_dimensions,
            )

        @classmethod
        def fingerprint_inputs(cls, **kwargs):
            return _fingerprint_resolution_inputs(
                **kwargs,
                dimension_resolver=_resolve_concrete_dimensions,
            )

        @classmethod
        def execute(cls, **kwargs):
            payload = _execute_resolution(
                **kwargs,
                dimension_resolver=_resolve_concrete_dimensions,
                remember_preset=False,
            )
            return io.NodeOutput(*payload["result"], ui=payload["ui"])

    ResolutionStudio.__name__ = "ResolutionStudio"
    ResolutionStudio.__qualname__ = "ResolutionStudio"
    return ResolutionStudio


__all__ = [
    "DISPLAY_NAME",
    "NODE_ID",
    "create_resolution_studio",
]

"""Native ComfyUI V3 node for Empty Latent Studio."""

from __future__ import annotations

from typing import Any

if __package__ == "nodes":
    from features.EmptyLatentStudio import (
        FAMILIES,
        FAMILY_STANDARD_SD,
        MAX_BATCH_SIZE,
        MAX_DIMENSION,
        MIN_DIMENSION,
        MODES,
        MODE_SAMPLER_AUTO,
        _create_empty_latent,
        _validate_empty_latent_inputs,
    )
else:
    from ..features.EmptyLatentStudio import (
        FAMILIES,
        FAMILY_STANDARD_SD,
        MAX_BATCH_SIZE,
        MAX_DIMENSION,
        MIN_DIMENSION,
        MODES,
        MODE_SAMPLER_AUTO,
        _create_empty_latent,
        _validate_empty_latent_inputs,
    )


NODE_ID = "Anythingwhatiwant_EmptyLatentStudio"
DISPLAY_NAME = "Empty Latent Studio"


def create_empty_latent_studio(api: Any) -> type:
    """Create the direct ``io.ComfyNode`` class for the loaded V3 API."""

    io = api.io

    class EmptyLatentStudio(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "EmptyLatentStudio"

        @classmethod
        def define_schema(cls):
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Latent",
                description=(
                    "Empty latent source. A unique "
                    "Resolution Studio can supply width and height wirelessly."
                ),
                inputs=[
                    io.Combo.Input(
                        "mode",
                        display_name="Mode",
                        options=list(MODES),
                        default=MODE_SAMPLER_AUTO,
                        socketless=True,
                        tooltip=(
                            "Sampler Auto emits ComfyUI's canonical empty latent; "
                            "Manual requests a specific family shape."
                        ),
                    ),
                    io.Combo.Input(
                        "family",
                        display_name="Model family",
                        options=list(FAMILIES),
                        default=FAMILY_STANDARD_SD,
                        socketless=True,
                    ),
                    io.Int.Input(
                        "manual_width",
                        display_name="Manual width",
                        default=1024,
                        min=MIN_DIMENSION,
                        max=MAX_DIMENSION,
                        step=8,
                        socketless=True,
                    ),
                    io.Int.Input(
                        "manual_height",
                        display_name="Manual height",
                        default=1024,
                        min=MIN_DIMENSION,
                        max=MAX_DIMENSION,
                        step=8,
                        socketless=True,
                    ),
                    io.Int.Input(
                        "batch_size",
                        display_name="Batch size",
                        default=1,
                        min=1,
                        max=MAX_BATCH_SIZE,
                        step=1,
                        socketless=True,
                    ),
                    io.Int.Input(
                        "width",
                        display_name="Width",
                        optional=True,
                        force_input=True,
                        tooltip="Optional Resolution Studio width override.",
                    ),
                    io.Int.Input(
                        "height",
                        display_name="Height",
                        optional=True,
                        force_input=True,
                        tooltip="Optional Resolution Studio height override.",
                    ),
                ],
                outputs=[io.Latent.Output("latent")],
            )

        @classmethod
        def validate_inputs(cls, **kwargs):
            return _validate_empty_latent_inputs(**kwargs)

        @classmethod
        def execute(cls, **kwargs):
            payload = _create_empty_latent(**kwargs)
            return io.NodeOutput(*payload["result"], ui=payload["ui"])

    EmptyLatentStudio.__name__ = "EmptyLatentStudio"
    EmptyLatentStudio.__qualname__ = "EmptyLatentStudio"
    return EmptyLatentStudio


__all__ = [
    "DISPLAY_NAME",
    "NODE_ID",
    "create_empty_latent_studio",
]

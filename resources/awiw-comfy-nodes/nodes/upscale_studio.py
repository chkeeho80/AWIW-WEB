"""Native ComfyUI V3 node for Upscale Image."""

from __future__ import annotations

from typing import Any

if __package__ == "nodes":
    from features.UpscaleStudio import (
        COLOR_CORRECTION_METHODS,
        DEFAULT_TILE_SIZE,
        MAX_SEED,
        SCALE_MODES,
        UPSCALE_ENGINES,
        RTX_QUALITY_OPTIONS,
        _core_model_options,
        _core_vae_options,
        _expand_upscale_studio,
        _preferred_default,
        _sampler_options,
        _upscale_model_options,
    )
else:
    from ..features.UpscaleStudio import (
        COLOR_CORRECTION_METHODS,
        DEFAULT_TILE_SIZE,
        MAX_SEED,
        SCALE_MODES,
        UPSCALE_ENGINES,
        RTX_QUALITY_OPTIONS,
        _core_model_options,
        _core_vae_options,
        _expand_upscale_studio,
        _preferred_default,
        _sampler_options,
        _upscale_model_options,
    )


NODE_ID = "Anythingwhatiwant_UpscaleStudio"
DISPLAY_NAME = "Upscale Image"


def create_upscale_studio(api: Any) -> type:
    """Create the public direct ``io.ComfyNode`` Upscale Image class."""

    io = api.io

    class UpscaleStudio(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "UpscaleStudio"

        @classmethod
        def define_schema(cls):
            core_models = _core_model_options()
            core_vaes = _core_vae_options()
            upscale_models = _upscale_model_options()
            samplers, schedulers = _sampler_options()
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Image",
                search_aliases=["upscale studio", "seedvr2", "esrgan", "image upscale"],
                description=(
                    "Enlarge pictures with SeedVR2, an installed upscale model or the official RTX node. "
                    "Models are never downloaded automatically."
                ),
                enable_expand=True,
                inputs=[
                    io.Image.Input(
                        "image",
                        optional=True,
                        extra_dict={"forceInput": True},
                    ),
                    io.Combo.Input(
                        "core_model",
                        display_name="Core model",
                        options=core_models,
                        default=core_models[0],
                        optional=True,
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "core_vae",
                        display_name="Core VAE",
                        options=core_vaes,
                        default=core_vaes[0],
                        optional=True,
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "scale_mode",
                        display_name="Scale",
                        options=list(SCALE_MODES),
                        default="4x",
                        optional=True,
                        socketless=True,
                    ),
                    io.Float.Input(
                        "custom_scale",
                        display_name="Custom scale",
                        default=4.0,
                        min=1.0,
                        max=8.0,
                        step=0.05,
                        round=0.01,
                        optional=True,
                        socketless=True,
                    ),
                    io.Int.Input(
                        "max_edge",
                        display_name="Maximum edge",
                        default=4096,
                        min=0,
                        max=32768,
                        step=64,
                        optional=True,
                        socketless=True,
                    ),
                    io.Int.Input(
                        "steps",
                        display_name="Steps",
                        default=1,
                        min=1,
                        max=1000,
                        step=1,
                        optional=True,
                        socketless=True,
                    ),
                    io.Float.Input(
                        "cfg",
                        display_name="CFG",
                        default=1.0,
                        min=0.0,
                        max=100.0,
                        step=0.1,
                        round=0.01,
                        optional=True,
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "sampler_name",
                        display_name="Sampler",
                        options=samplers,
                        default=_preferred_default(samplers, "euler"),
                        optional=True,
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "scheduler",
                        display_name="Scheduler",
                        options=schedulers,
                        default=_preferred_default(schedulers, "simple"),
                        optional=True,
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "color_correction",
                        display_name="Color correction",
                        options=list(COLOR_CORRECTION_METHODS),
                        default="lab",
                        optional=True,
                        socketless=True,
                    ),
                    io.Int.Input(
                        "tile_size",
                        display_name="VAE tile size",
                        default=DEFAULT_TILE_SIZE,
                        min=0,
                        max=4096,
                        step=64,
                        tooltip=(
                            "0 = Auto: let ComfyUI select VAE memory handling. "
                            "Use 64 or more for manual tiled encoding and decoding."
                        ),
                        optional=True,
                        socketless=True,
                    ),
                    io.Int.Input(
                        "tile_overlap",
                        display_name="Tile overlap",
                        default=128,
                        min=0,
                        max=1024,
                        step=8,
                        tooltip="Used only with a manual VAE tile size; ignored in Auto mode.",
                        optional=True,
                        socketless=True,
                    ),
                    io.Int.Input(
                        "seed_value",
                        display_name="Local seed",
                        default=0,
                        min=0,
                        max=MAX_SEED,
                        step=1,
                        optional=True,
                        socketless=True,
                    ),
                    io.Int.Input(
                        "seed",
                        display_name="Seed override",
                        min=0,
                        max=MAX_SEED,
                        optional=True,
                        force_input=True,
                    ),
                    io.Combo.Input(
                        "engine",
                        display_name="Engine",
                        options=list(UPSCALE_ENGINES),
                        default="seedvr2",
                        optional=True,
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "rtx_quality",
                        display_name="RTX quality",
                        options=list(RTX_QUALITY_OPTIONS),
                        default="ULTRA",
                        optional=True,
                        socketless=True,
                    ),
                    io.Float.Input(
                        "rtx_strength",
                        display_name="RTX strength",
                        default=1.0,
                        min=0.0,
                        max=1.0,
                        step=0.01,
                        optional=True,
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "upscale_model",
                        display_name="Upscale model",
                        options=upscale_models,
                        default=upscale_models[0],
                        optional=True,
                        socketless=True,
                    ),
                ],
                outputs=[io.Image.Output("image")],
            )

        @classmethod
        def execute(cls, **kwargs):
            payload = _expand_upscale_studio(**kwargs)
            return io.NodeOutput(
                payload["result"][0],
                ui=payload.get("ui"),
                expand=payload.get("expand"),
            )

    UpscaleStudio.__name__ = "UpscaleStudio"
    UpscaleStudio.__qualname__ = "UpscaleStudio"
    return UpscaleStudio


__all__ = [
    "DISPLAY_NAME",
    "NODE_ID",
    "create_upscale_studio",
]

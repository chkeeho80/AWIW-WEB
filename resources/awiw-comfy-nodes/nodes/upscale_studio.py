"""Native ComfyUI V3 node for Upscale Studio."""

from __future__ import annotations

from typing import Any

if __package__ == "nodes":
    from features.UpscaleStudio import (
        BACKENDS,
        COLOR_CORRECTION_METHODS,
        DEFAULT_TILE_SIZE,
        EXTERNAL_ATTENTION_MODES,
        MAX_SEED,
        SCALE_MODES,
        _core_model_options,
        _core_vae_options,
        _expand_upscale_studio,
        _external_attention_default,
        _external_model_options,
        _external_physical_files,
        _external_vae_options,
        _preferred_default,
        _runtime_input_options,
        _sampler_options,
    )
else:
    from ..features.UpscaleStudio import (
        BACKENDS,
        COLOR_CORRECTION_METHODS,
        DEFAULT_TILE_SIZE,
        EXTERNAL_ATTENTION_MODES,
        MAX_SEED,
        SCALE_MODES,
        _core_model_options,
        _core_vae_options,
        _expand_upscale_studio,
        _external_attention_default,
        _external_model_options,
        _external_physical_files,
        _external_vae_options,
        _preferred_default,
        _runtime_input_options,
        _sampler_options,
    )


NODE_ID = "Anythingwhatiwant_UpscaleStudio"
DISPLAY_NAME = "Upscale Studio"


def create_upscale_studio(api: Any) -> type:
    """Create the public direct ``io.ComfyNode`` Upscale Studio class."""

    io = api.io

    class UpscaleStudio(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "UpscaleStudio"

        @classmethod
        def define_schema(cls):
            core_models = _core_model_options()
            core_vaes = _core_vae_options()
            external_files = _external_physical_files()
            external_models = _external_model_options(external_files)
            external_vaes = _external_vae_options(external_files)
            samplers, schedulers = _sampler_options()
            devices = _runtime_input_options(
                "SeedVR2LoadDiTModel",
                "device",
                ["cuda:0", "cpu"],
            )
            offload_devices = _runtime_input_options(
                "SeedVR2LoadDiTModel",
                "offload_device",
                ["none", "cpu"],
            )
            attention_modes = _runtime_input_options(
                "SeedVR2LoadDiTModel",
                "attention_mode",
                list(EXTERNAL_ATTENTION_MODES),
            )
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Image",
                description=(
                    "Upscale Studio. AUTO prefers the "
                    "installed native SeedVR2 path, then the installed external "
                    "path. Models are never downloaded automatically."
                ),
                enable_expand=True,
                inputs=[
                    io.Image.Input(
                        "image",
                        extra_dict={"forceInput": True},
                    ),
                    io.Combo.Input(
                        "backend",
                        display_name="Backend",
                        options=list(BACKENDS),
                        default="auto",
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "core_model",
                        display_name="Core model",
                        options=core_models,
                        default=core_models[0],
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "core_vae",
                        display_name="Core VAE",
                        options=core_vaes,
                        default=core_vaes[0],
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "external_model",
                        display_name="External model",
                        options=external_models,
                        default=external_models[0],
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "external_vae",
                        display_name="External VAE",
                        options=external_vaes,
                        default=external_vaes[0],
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "scale_mode",
                        display_name="Scale",
                        options=list(SCALE_MODES),
                        default="4x",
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
                        socketless=True,
                    ),
                    io.Int.Input(
                        "max_edge",
                        display_name="Maximum edge",
                        default=4096,
                        min=0,
                        max=32768,
                        step=64,
                        socketless=True,
                    ),
                    io.Int.Input(
                        "steps",
                        display_name="Steps",
                        default=1,
                        min=1,
                        max=1000,
                        step=1,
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
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "sampler_name",
                        display_name="Sampler",
                        options=samplers,
                        default=_preferred_default(samplers, "euler"),
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "scheduler",
                        display_name="Scheduler",
                        options=schedulers,
                        default=_preferred_default(schedulers, "simple"),
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "color_correction",
                        display_name="Color correction",
                        options=list(COLOR_CORRECTION_METHODS),
                        default="lab",
                        socketless=True,
                    ),
                    io.Int.Input(
                        "tile_size",
                        display_name="Tile size",
                        default=DEFAULT_TILE_SIZE,
                        min=64,
                        max=4096,
                        step=64,
                        socketless=True,
                    ),
                    io.Int.Input(
                        "tile_overlap",
                        display_name="Tile overlap",
                        default=128,
                        min=0,
                        max=1024,
                        step=8,
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "external_device",
                        display_name="External device",
                        options=devices,
                        default=_preferred_default(devices, "cuda:0"),
                        socketless=True,
                        advanced=True,
                    ),
                    io.Combo.Input(
                        "external_offload_device",
                        display_name="External offload device",
                        options=offload_devices,
                        default=_preferred_default(offload_devices, "cpu"),
                        socketless=True,
                        advanced=True,
                    ),
                    io.Boolean.Input(
                        "cache_model",
                        display_name="Cache external model",
                        default=False,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Int.Input(
                        "blocks_to_swap",
                        display_name="Blocks to swap",
                        default=32,
                        min=0,
                        max=36,
                        step=1,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Combo.Input(
                        "attention_mode",
                        display_name="External attention",
                        options=attention_modes,
                        default=_external_attention_default(attention_modes),
                        socketless=True,
                        advanced=True,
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
                ],
                outputs=[io.Image.Output("image")],
            )

        @classmethod
        def execute(cls, **kwargs):
            payload = _expand_upscale_studio(**kwargs)
            return io.NodeOutput(
                *payload["result"],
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

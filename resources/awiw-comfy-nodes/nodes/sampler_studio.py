"""Native ComfyUI V3 node for Sampler Studio."""

from __future__ import annotations

from typing import Any

if __package__ == "nodes":
    from features.SamplerStudio import (
        BUILTIN_ID,
        BUILTIN_NAME,
        MAX_SEED,
        MODES,
        _execute_sampler_studio,
        _library_snapshot,
        _runtime_samplers,
        _runtime_schedulers,
        _validate_sampler_inputs,
    )
else:
    from ..features.SamplerStudio import (
        BUILTIN_ID,
        BUILTIN_NAME,
        MAX_SEED,
        MODES,
        _execute_sampler_studio,
        _library_snapshot,
        _runtime_samplers,
        _runtime_schedulers,
        _validate_sampler_inputs,
    )


NODE_ID = "Anythingwhatiwant_SamplerStudio"
DISPLAY_NAME = "Sampler Studio"


def create_sampler_studio(api: Any) -> type:
    """Create the direct ``io.ComfyNode`` class for the loaded V3 API."""

    io = api.io

    class SamplerStudio(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "SamplerStudio"

        @classmethod
        def define_schema(cls):
            records = _library_snapshot()["presets"]
            samplers = list(_runtime_samplers())
            schedulers = list(_runtime_schedulers())
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Sampling",
                description=(
                    "Sample a latent as KSampler does. A preset chosen on Model Studio "
                    "puts its steps, CFG, sampler and scheduler here."
                ),
                inputs=[
                    io.Model.Input("model"),
                    io.Conditioning.Input("positive"),
                    io.Conditioning.Input("negative"),
                    io.Latent.Input("latent_image"),
                    io.Int.Input(
                        "seed_value",
                        display_name="Seed",
                        default=0,
                        min=0,
                        max=MAX_SEED,
                        control_after_generate=True,
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "mode",
                        display_name="Mode",
                        options=list(MODES),
                        default="custom",
                        socketless=True,
                        advanced=True,
                        tooltip=(
                            "custom samples with the values below. auto takes the maker's "
                            "values for the model that arrives, where they are known."
                        ),
                    ),
                    io.Combo.Input(
                        "preset",
                        display_name="Preset",
                        options=[record["id"] for record in records] or [BUILTIN_ID],
                        default=BUILTIN_ID,
                        socketless=True,
                    ),
                    io.Int.Input(
                        "steps",
                        display_name="Steps",
                        default=20,
                        min=1,
                        max=10_000,
                        step=1,
                        socketless=True,
                    ),
                    io.Float.Input(
                        "cfg",
                        display_name="CFG",
                        default=8.0,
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
                        default=samplers[0],
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "scheduler",
                        display_name="Scheduler",
                        options=schedulers,
                        default=schedulers[0],
                        socketless=True,
                    ),
                    io.Float.Input(
                        "denoise",
                        display_name="Denoise",
                        default=1.0,
                        min=0.0,
                        max=1.0,
                        step=0.01,
                        round=0.01,
                        socketless=True,
                    ),
                    io.Boolean.Input(
                        "preview_enabled",
                        display_name="Latent preview",
                        default=True,
                        socketless=True,
                        advanced=True,
                    ),
                    io.String.Input(
                        "preset_name",
                        display_name="Stored preset name",
                        default=BUILTIN_NAME,
                        socketless=True,
                        advanced=True,
                        tooltip="Serialized preset provenance; execution uses the concrete recipe.",
                    ),
                    io.Int.Input(
                        "seed",
                        display_name="Seed override",
                        optional=True,
                        force_input=True,
                    ),
                    io.Model.Input(
                        "unconditional_model",
                        optional=True,
                        tooltip=(
                            "A second model for the negative side, as Ideogram 4 has one. "
                            "Without a wire it is the second model of the Model Studio this model comes from."
                        ),
                    ),
                    io.Sigmas.Input(
                        "sigmas",
                        optional=True,
                        tooltip="The steps of any scheduler node. They take the place of steps, scheduler and denoise here.",
                    ),
                ],
                outputs=[io.Latent.Output("latent")],
                hidden=[io.Hidden.extra_pnginfo, io.Hidden.unique_id],
            )

        @classmethod
        def validate_inputs(cls, **kwargs):
            return _validate_sampler_inputs(
                **kwargs,
                concrete_preset=True,
            )

        @classmethod
        def execute(cls, **kwargs):
            values = dict(kwargs)
            preset_name = values.pop("preset_name", None)
            payload = _execute_sampler_studio(
                **values,
                preset_name=preset_name,
                concrete_preset=True,
                class_type=NODE_ID,
            )
            return io.NodeOutput(*payload["result"], ui=payload["ui"])

    SamplerStudio.__name__ = "SamplerStudio"
    SamplerStudio.__qualname__ = "SamplerStudio"
    return SamplerStudio


__all__ = [
    "DISPLAY_NAME",
    "NODE_ID",
    "create_sampler_studio",
]

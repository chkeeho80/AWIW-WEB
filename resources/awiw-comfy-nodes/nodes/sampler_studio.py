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
        _sampler_cache_fingerprint,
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
        _sampler_cache_fingerprint,
        _validate_sampler_inputs,
    )


NODE_ID = "Anythingwhatiwant_SamplerStudio"
DISPLAY_NAME = "Sampler Studio"


def _preset_options(snapshot: dict[str, Any]) -> list[dict[str, Any]]:
    return [
        {
            "id": record["id"],
            "name": record["name"],
            "settings": dict(record["settings"]),
        }
        for record in snapshot["presets"]
    ]


def create_sampler_studio(api: Any) -> type:
    """Create the direct ``io.ComfyNode`` class for the loaded V3 API."""

    io = api.io

    class SamplerStudio(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "SamplerStudio"

        @classmethod
        def define_schema(cls):
            snapshot = _library_snapshot()
            records = _preset_options(snapshot)
            selected = next(
                (
                    record
                    for record in records
                    if record["name"] == snapshot["recent"]
                ),
                records[0] if records else None,
            )
            samplers = list(_runtime_samplers())
            schedulers = list(_runtime_schedulers())
            default_settings = (
                selected["settings"]
                if selected
                else {
                    "steps": 20,
                    "cfg": 8.0,
                    "sampler_name": samplers[0],
                    "scheduler": schedulers[0],
                    "denoise": 1.0,
                }
            )
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Sampling",
                description=(
                    "Sampler Studio. Presets store a "
                    "concrete sampler recipe in the workflow."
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
                        default="auto",
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "preset",
                        display_name="Preset",
                        options=[record["id"] for record in records] or [BUILTIN_ID],
                        default=selected["id"] if selected else BUILTIN_ID,
                        socketless=True,
                        extra_dict={"awiw_sampler_preset_options": records},
                    ),
                    io.Int.Input(
                        "steps",
                        display_name="Steps",
                        default=default_settings["steps"],
                        min=1,
                        max=10_000,
                        step=1,
                        socketless=True,
                    ),
                    io.Float.Input(
                        "cfg",
                        display_name="CFG",
                        default=default_settings["cfg"],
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
                        default=default_settings["sampler_name"],
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "scheduler",
                        display_name="Scheduler",
                        options=schedulers,
                        default=default_settings["scheduler"],
                        socketless=True,
                    ),
                    io.Float.Input(
                        "denoise",
                        display_name="Denoise",
                        default=default_settings["denoise"],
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
                    ),
                    io.String.Input(
                        "preset_name",
                        display_name="Stored preset name",
                        default=selected["name"] if selected else BUILTIN_NAME,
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
        def fingerprint_inputs(cls, mode=None, **_kwargs):
            return _sampler_cache_fingerprint(mode, concrete_preset=True)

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

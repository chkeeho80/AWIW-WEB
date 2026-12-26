"""Native ComfyUI V3 node for Model Studio."""

from __future__ import annotations

from typing import Any

if __package__ == "nodes":
    from features.ModelStudio import (
        CLIP_DEVICES,
        CLIP_MODES,
        CONTEXT_CHANNELS,
        MODEL_STUDIO_MANUAL_PRESET_ID,
        SOURCE_KINDS,
        VAE_MODES,
        _checkpoint_choices,
        _catalog_read_scope,
        _clip_devices,
        _clip_types,
        _diffusion_choices,
        _execute_model_studio,
        _prepare_bundle_settings,
        _text_encoder_choices,
        _vae_choices,
        _weight_dtypes,
    )
else:
    from ..features.ModelStudio import (
        CLIP_DEVICES,
        CLIP_MODES,
        CONTEXT_CHANNELS,
        MODEL_STUDIO_MANUAL_PRESET_ID,
        SOURCE_KINDS,
        VAE_MODES,
        _checkpoint_choices,
        _catalog_read_scope,
        _clip_devices,
        _clip_types,
        _diffusion_choices,
        _execute_model_studio,
        _prepare_bundle_settings,
        _text_encoder_choices,
        _vae_choices,
        _weight_dtypes,
    )


NODE_ID = "Anythingwhatiwant_ModelStudio"
DISPLAY_NAME = "Model Studio"


def _manual_settings(values: dict[str, Any]) -> dict[str, Any]:
    return {
        "source_kind": values["source_kind"],
        "checkpoint_name": values["checkpoint_name"],
        "diffusion_name": values["diffusion_name"],
        "secondary_diffusion_name": values["secondary_diffusion_name"],
        "weight_dtype": values["weight_dtype"],
        "clip_mode": values["clip_mode"],
        "clip_name1": values["clip_name1"],
        "clip_name2": values["clip_name2"],
        "clip_type": values["clip_type"],
        "clip_device": values["clip_device"],
        "vae_mode": values["vae_mode"],
        "vae_name": values["vae_name"],
        "context_channel": values["context_channel"],
        "custom_channel": values["custom_channel"],
    }


def _selected_identity(values: dict[str, Any]) -> tuple[str, str]:
    """Read serialized preset metadata without consulting the live library."""

    preset_id = str(values["preset_id"])
    preset_name = str(values["preset_name"])
    if preset_id == MODEL_STUDIO_MANUAL_PRESET_ID:
        return "", preset_name or "Custom bundle"
    return preset_id, preset_name or preset_id


def create_model_studio(api: Any) -> type:
    """Create the direct ``io.ComfyNode`` class for the loaded V3 API."""

    io = api.io

    class ModelStudio(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "ModelStudio"

        @classmethod
        @_catalog_read_scope()
        def define_schema(cls):
            checkpoints = _checkpoint_choices()
            diffusion_models = _diffusion_choices()
            encoders = _text_encoder_choices()
            vaes = _vae_choices()
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Model",
                description=(
                    "Load one checkpoint or diffusion model stack with CLIP, "
                    "VAE, and saved presets."
                ),
                inputs=[
                    io.Combo.Input(
                        "preset_id",
                        display_name="Preset",
                        options=[MODEL_STUDIO_MANUAL_PRESET_ID],
                        default=MODEL_STUDIO_MANUAL_PRESET_ID,
                        socketless=True,
                        tooltip="Which preset these files came from; loading uses the files named here.",
                    ),
                    io.Combo.Input(
                        "source_kind",
                        display_name="Model source",
                        options=list(SOURCE_KINDS),
                        default="checkpoint",
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "checkpoint_name",
                        display_name="Checkpoint",
                        options=list(checkpoints),
                        default=checkpoints[0],
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "diffusion_name",
                        display_name="Diffusion model",
                        options=list(diffusion_models),
                        default=diffusion_models[0],
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "clip_mode",
                        display_name="CLIP source",
                        options=list(CLIP_MODES),
                        default="embedded",
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "clip_name1",
                        display_name="CLIP / text encoder 1",
                        options=list(encoders),
                        default=encoders[0],
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "clip_name2",
                        display_name="CLIP / text encoder 2",
                        options=list(encoders),
                        default=encoders[0],
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "vae_mode",
                        display_name="VAE source",
                        options=list(VAE_MODES),
                        default="embedded",
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "vae_name",
                        display_name="VAE",
                        options=list(vaes),
                        default=vaes[0],
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "weight_dtype",
                        display_name="Weight dtype",
                        options=list(_weight_dtypes()),
                        default="default",
                        socketless=True,
                        advanced=True,
                        tooltip=(
                            "Diffusion models only. Default keeps ComfyUI's native "
                            "precision and checkpoint quantization detection. "
                            "FP8 options override floating-point weight loading; "
                            "FP8 fast is a separate compute preference."
                        ),
                    ),
                    io.Combo.Input(
                        "clip_type",
                        display_name="CLIP type",
                        options=list(_clip_types()),
                        default="stable_diffusion",
                        socketless=True,
                        advanced=True,
                        tooltip="Applies only to an external text encoder.",
                    ),
                    io.Combo.Input(
                        "clip_device",
                        display_name="CLIP device",
                        options=list(_clip_devices() or CLIP_DEVICES),
                        default="default",
                        socketless=True,
                        advanced=True,
                        tooltip="Applies only to an external text encoder.",
                    ),
                    io.Combo.Input(
                        "context_channel",
                        display_name="AWIW context channel",
                        options=list(CONTEXT_CHANNELS),
                        default="main",
                        socketless=True,
                        advanced=True,
                    ),
                    io.String.Input(
                        "custom_channel",
                        display_name="Custom context channel",
                        default="",
                        socketless=True,
                        advanced=True,
                    ),
                    io.Combo.Input(
                        "secondary_diffusion_name",
                        display_name="Secondary diffusion model",
                        options=["", *diffusion_models],
                        default="",
                        socketless=True,
                        advanced=True,
                    ),
                    io.String.Input(
                        "preset_name",
                        display_name="Stored preset name",
                        default="Custom bundle",
                        socketless=True,
                        advanced=True,
                        tooltip=(
                            "Serialized display metadata. Model loading always "
                            "uses the concrete controls stored in this workflow."
                        ),
                    ),
                    io.Float.Input(
                        "shift",
                        default=0.0,
                        min=0.0,
                        max=100.0,
                        step=0.01,
                        socketless=True,
                        optional=True,
                        advanced=True,
                        tooltip=(
                            "The shift of the steps, as ModelSamplingAuraFlow sets it. 0 leaves the model's own. "
                            "A model family has one, so it is not kept with a preset."
                        ),
                    ),
                ],
                outputs=[
                    io.Model.Output("model"),
                    io.Clip.Output("clip"),
                    io.Vae.Output("vae"),
                    io.Model.Output(
                        "unconditional_model",
                        display_name="secondary model",
                    ),
                ],
            )

        @classmethod
        def validate_inputs(cls, **kwargs):
            try:
                _prepare_bundle_settings(
                    _manual_settings(kwargs),
                    strict_assets=True,
                )
            except ValueError as error:
                return str(error)
            return True

        @classmethod
        def execute(cls, **kwargs):
            preset_id, preset_name = _selected_identity(kwargs)
            result, context = _execute_model_studio(
                _manual_settings(kwargs),
                preset_id=preset_id,
                preset_name=preset_name,
            )
            if kwargs.get("shift"):
                import nodes

                shifted = nodes.NODE_CLASS_MAPPINGS["ModelSamplingAuraFlow"]().patch_aura(result[0], kwargs["shift"])
                result = (*shifted, *result[1:])
            return io.NodeOutput(
                *result,
                ui={"model_studio_context": [context]},
            )

    ModelStudio.__name__ = "ModelStudio"
    ModelStudio.__qualname__ = "ModelStudio"
    return ModelStudio


__all__ = [
    "DISPLAY_NAME",
    "NODE_ID",
    "create_model_studio",
]

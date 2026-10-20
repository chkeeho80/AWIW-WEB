"""Native ComfyUI V3 nodes for Image Refiner."""

from __future__ import annotations

from typing import Any

if __package__ == "nodes":
    from features.ImageRefiner import (
        MAX_SEED,
        PIPELINE_MODES,
        REFINE_MODEL_SOURCES,
        REFINE_WEIGHT_DTYPES,
        SAMPLING_SOURCES,
        _checkpoint_options,
        _depth_controlnet_options,
        _expand_image_refiner,
        _finalize_image_refiner,
        _lotus_model_options,
        _lotus_vae_options,
        _refine_checkpoint_options,
        _refine_diffusion_options,
        _sampler_options,
        _validate_image_refiner_inputs,
    )
else:
    from ..features.ImageRefiner import (
        MAX_SEED,
        PIPELINE_MODES,
        REFINE_MODEL_SOURCES,
        REFINE_WEIGHT_DTYPES,
        SAMPLING_SOURCES,
        _checkpoint_options,
        _depth_controlnet_options,
        _expand_image_refiner,
        _finalize_image_refiner,
        _lotus_model_options,
        _lotus_vae_options,
        _refine_checkpoint_options,
        _refine_diffusion_options,
        _sampler_options,
        _validate_image_refiner_inputs,
    )


NODE_ID = "Anythingwhatiwant_ImageRefiner"
FINALIZER_NODE_ID = "Anythingwhatiwant_ImageRefinerFinalize"
DISPLAY_NAME = "Image Refiner"
FINALIZER_DISPLAY_NAME = "Image Refiner Finalize"


def create_image_refiner(api: Any) -> type:
    """Create the public direct ``io.ComfyNode`` Image Refiner class."""

    io = api.io

    class ImageRefiner(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "ImageRefiner"

        @classmethod
        def define_schema(cls):
            samplers, schedulers = _sampler_options()
            sam3_checkpoints = _checkpoint_options()
            refine_checkpoints = _refine_checkpoint_options()
            refine_diffusion_models = _refine_diffusion_options()
            lotus_models = _lotus_model_options()
            lotus_vaes = _lotus_vae_options()
            depth_controlnets = _depth_controlnet_options()
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Image",
                description=(
                    "Image Refiner. It expands through "
                    "core ComfyUI nodes and a native V3 source-safe finalizer."
                ),
                enable_expand=True,
                inputs=[
                    io.Image.Input("image", extra_dict={"forceInput": True}),
                    io.Model.Input("model", extra_dict={"forceInput": True}),
                    io.Conditioning.Input(
                        "positive", extra_dict={"forceInput": True}
                    ),
                    io.Conditioning.Input(
                        "negative", extra_dict={"forceInput": True}
                    ),
                    io.Vae.Input("vae", extra_dict={"forceInput": True}),
                    io.String.Input(
                        "targets_json",
                        display_name="Targets",
                        default='["FACE"]',
                        dynamic_prompts=False,
                        socketless=True,
                        advanced=True,
                    ),
                    io.String.Input(
                        "custom_target",
                        display_name="Custom target",
                        default="",
                        dynamic_prompts=False,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Combo.Input(
                        "detail_mode",
                        display_name="Mode",
                        options=list(PIPELINE_MODES),
                        default="polish",
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "sam3_checkpoint",
                        display_name="SAM3 checkpoint",
                        options=sam3_checkpoints,
                        default=sam3_checkpoints[0],
                        socketless=True,
                        advanced=True,
                    ),
                    io.Float.Input(
                        "threshold",
                        display_name="Detection threshold",
                        default=0.4,
                        min=0.0,
                        max=1.0,
                        step=0.01,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Int.Input(
                        "refine_iterations",
                        display_name="Mask refine iterations",
                        default=1,
                        min=0,
                        max=5,
                        step=1,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Int.Input(
                        "max_regions",
                        display_name="Maximum regions",
                        default=8,
                        min=1,
                        max=64,
                        step=1,
                        socketless=True,
                        advanced=True,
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
                        display_name="Change amount",
                        default=0.28,
                        min=0.0,
                        max=1.0,
                        step=0.01,
                        socketless=True,
                    ),
                    io.Int.Input(
                        "guide_size",
                        display_name="Guide size",
                        default=512,
                        min=64,
                        max=8192,
                        step=8,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Int.Input(
                        "max_size",
                        display_name="Maximum size",
                        default=1024,
                        min=64,
                        max=16_384,
                        step=8,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Int.Input(
                        "crop_padding",
                        display_name="Crop padding",
                        default=72,
                        min=0,
                        max=2048,
                        step=1,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Int.Input(
                        "mask_grow",
                        display_name="Mask grow",
                        default=0,
                        min=0,
                        max=2048,
                        step=1,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Int.Input(
                        "feather",
                        display_name="Feather",
                        default=20,
                        min=0,
                        max=2048,
                        step=1,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Combo.Input(
                        "refine_model_source",
                        display_name="Refinement model source",
                        options=list(REFINE_MODEL_SOURCES),
                        default="source",
                        socketless=True,
                        advanced=True,
                    ),
                    io.Combo.Input(
                        "refine_checkpoint",
                        display_name="Refinement checkpoint",
                        options=refine_checkpoints,
                        default=refine_checkpoints[0],
                        socketless=True,
                        advanced=True,
                    ),
                    io.Combo.Input(
                        "refine_diffusion_model",
                        display_name="Refinement diffusion model",
                        options=refine_diffusion_models,
                        default=refine_diffusion_models[0],
                        socketless=True,
                        advanced=True,
                    ),
                    io.Combo.Input(
                        "refine_weight_dtype",
                        display_name="Refinement weight dtype",
                        options=list(REFINE_WEIGHT_DTYPES),
                        default="default",
                        socketless=True,
                        advanced=True,
                    ),
                    io.Boolean.Input(
                        "enhance_preview",
                        display_name="Sampling preview",
                        default=False,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Combo.Input(
                        "sampling_source",
                        display_name="Sampling recipe",
                        options=list(SAMPLING_SOURCES),
                        default="auto",
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "lotus_model",
                        display_name="Lotus-D model",
                        options=lotus_models,
                        default=lotus_models[0],
                        socketless=True,
                        advanced=True,
                    ),
                    io.Combo.Input(
                        "lotus_vae",
                        display_name="Lotus VAE",
                        options=lotus_vaes,
                        default=lotus_vaes[0],
                        socketless=True,
                        advanced=True,
                    ),
                    io.Combo.Input(
                        "depth_controlnet",
                        display_name="Depth ControlNet",
                        options=depth_controlnets,
                        default=depth_controlnets[0],
                        socketless=True,
                        advanced=True,
                    ),
                    io.Float.Input(
                        "control_strength",
                        display_name="Depth lock strength",
                        default=0.8,
                        min=0.0,
                        max=10.0,
                        step=0.01,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Float.Input(
                        "control_start",
                        display_name="Depth lock start",
                        default=0.0,
                        min=0.0,
                        max=1.0,
                        step=0.01,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Float.Input(
                        "control_end",
                        display_name="Depth lock end",
                        default=1.0,
                        min=0.0,
                        max=1.0,
                        step=0.01,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Float.Input(
                        "polish_strength",
                        display_name="Polish strength",
                        default=0.55,
                        min=0.0,
                        max=2.0,
                        step=0.01,
                        socketless=True,
                    ),
                    io.Float.Input(
                        "refine_strength",
                        display_name="Detail amount",
                        default=0.90,
                        min=0.0,
                        max=2.0,
                        step=0.01,
                        socketless=True,
                    ),
                    io.Float.Input(
                        "structure_lock",
                        display_name="Structure lock",
                        default=0.80,
                        min=0.0,
                        max=1.0,
                        step=0.01,
                        socketless=True,
                    ),
                    io.Int.Input(
                        "seed",
                        display_name="Seed",
                        optional=True,
                        force_input=True,
                        min=0,
                        max=MAX_SEED,
                    ),
                ],
                outputs=[
                    io.Image.Output("image"),
                    io.Mask.Output("mask"),
                ],
            )

        @classmethod
        def validate_inputs(cls, **kwargs):
            # **kwargs keeps validation under the component's mode-aware
            # catalog recovery instead of Comfy's live Combo membership check.
            return _validate_image_refiner_inputs(**kwargs)

        @classmethod
        def execute(cls, **kwargs):
            payload = _expand_image_refiner(
                **kwargs,
                finalizer_node_id=FINALIZER_NODE_ID,
            )
            return io.NodeOutput(
                *payload["result"],
                ui=payload.get("ui"),
                expand=payload.get("expand"),
            )

    ImageRefiner.__name__ = "ImageRefiner"
    ImageRefiner.__qualname__ = "ImageRefiner"
    return ImageRefiner


def create_image_refiner_finalizer(api: Any) -> type:
    """Create the internal direct V3 finalizer used by the expansion graph."""

    io = api.io

    class ImageRefinerFinalizer(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "ImageRefiner"

        @classmethod
        def define_schema(cls):
            samplers, schedulers = _sampler_options()
            return io.Schema(
                node_id=FINALIZER_NODE_ID,
                display_name=FINALIZER_DISPLAY_NAME,
                category="_internal/Anythingwhatiwant",
                description="Internal native V3 Image Refiner finalizer.",
                is_dev_only=True,
                inputs=[
                    io.Image.Input("image", extra_dict={"forceInput": True}),
                    io.Model.Input("model", extra_dict={"forceInput": True}),
                    io.Conditioning.Input(
                        "positive", extra_dict={"forceInput": True}
                    ),
                    io.Conditioning.Input(
                        "negative", extra_dict={"forceInput": True}
                    ),
                    io.Vae.Input("vae", extra_dict={"forceInput": True}),
                    io.Int.Input("seed", default=0, min=0, max=MAX_SEED),
                    io.Combo.Input(
                        "detail_mode",
                        options=list(PIPELINE_MODES),
                        default="polish",
                    ),
                    io.String.Input("targets_json", default='["ALL"]'),
                    io.String.Input("refinement_label", default="source"),
                    io.String.Input("setup_error", default=""),
                    io.Int.Input("steps", default=20, min=1, max=10_000),
                    io.Float.Input("cfg", default=8.0, min=0.0, max=100.0),
                    io.Combo.Input(
                        "sampler_name",
                        options=samplers,
                        default=samplers[0],
                    ),
                    io.Combo.Input(
                        "scheduler",
                        options=schedulers,
                        default=schedulers[0],
                    ),
                    io.Float.Input("denoise", default=0.28, min=0.0, max=1.0),
                    io.Boolean.Input("enhance_preview", default=False),
                    io.Int.Input("guide_size", default=512, min=64, max=8192),
                    io.Int.Input("max_size", default=1024, min=64, max=16_384),
                    io.Int.Input("crop_padding", default=72, min=0, max=2048),
                    io.Int.Input("mask_grow", default=0, min=0, max=2048),
                    io.Int.Input("feather", default=20, min=0, max=2048),
                    io.Int.Input("max_regions", default=8, min=1, max=64),
                    io.Combo.Input(
                        "sampling_source",
                        options=list(SAMPLING_SOURCES),
                        default="auto",
                    ),
                    io.Float.Input("polish_strength", default=0.55, min=0.0, max=2.0),
                    io.Float.Input("control_strength", default=0.8, min=0.0, max=10.0),
                    io.Float.Input("control_start", default=0.0, min=0.0, max=1.0),
                    io.Float.Input("control_end", default=1.0, min=0.0, max=1.0),
                    io.Float.Input("refine_strength", default=0.90, min=0.0, max=2.0),
                    io.Float.Input("structure_lock", default=0.80, min=0.0, max=1.0),
                    io.String.Input(
                        "depth_guidance_status",
                        default="Depth lock disabled",
                    ),
                    io.Combo.Input(
                        "seed_source",
                        options=["local", "linked"],
                        default="local",
                        optional=True,
                    ),
                    io.Image.Input(
                        "structure_guide",
                        optional=True,
                        extra_dict={"forceInput": True},
                    ),
                    io.ControlNet.Input(
                        "control_net",
                        optional=True,
                        extra_dict={"forceInput": True},
                    ),
                    io.Mask.Input(
                        "detected_masks",
                        optional=True,
                        extra_dict={"forceInput": True},
                    ),
                ],
                outputs=[
                    io.Image.Output("image"),
                    io.Mask.Output("mask"),
                ],
            )

        @classmethod
        def execute(cls, **kwargs):
            payload = _finalize_image_refiner(**kwargs)
            return io.NodeOutput(*payload["result"], ui=payload.get("ui"))

    ImageRefinerFinalizer.__name__ = (
        "ImageRefinerFinalizer"
    )
    ImageRefinerFinalizer.__qualname__ = (
        "ImageRefinerFinalizer"
    )
    return ImageRefinerFinalizer


__all__ = [
    "DISPLAY_NAME",
    "FINALIZER_DISPLAY_NAME",
    "FINALIZER_NODE_ID",
    "NODE_ID",
    "create_image_refiner",
    "create_image_refiner_finalizer",
]

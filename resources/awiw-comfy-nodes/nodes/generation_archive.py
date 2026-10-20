"""Native ComfyUI V3 node for Generation Archive."""

from __future__ import annotations

from typing import Any

if __package__ == "nodes":
    from features.GenerationArchive import (
        AUTO_SAMPLER,
        DEFAULT_FILENAME_PREFIX,
        _execute_generation_archive,
        _validate_generation_archive_inputs,
    )
else:
    from ..features.GenerationArchive import (
        AUTO_SAMPLER,
        DEFAULT_FILENAME_PREFIX,
        _execute_generation_archive,
        _validate_generation_archive_inputs,
    )


NODE_ID = "Anythingwhatiwant_GenerationArchive"
DISPLAY_NAME = "Generation Archive"


def _hidden_value(node_class: type, name: str) -> Any:
    holder = getattr(node_class, "hidden", None)
    return getattr(holder, name, None) if holder is not None else None


def create_generation_archive(api: Any) -> type:
    """Create the direct ``io.ComfyNode`` Generation Archive class."""

    io = api.io

    class GenerationArchive(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "GenerationArchive"

        @classmethod
        def define_schema(cls):
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Image",
                description=(
                    "Image archive. Saves PNG, JPEG, "
                    "or WebP while tracing the selected image lineage and "
                    "embedding the current generation metadata."
                ),
                is_output_node=True,
                not_idempotent=True,
                accept_all_inputs=True,
                inputs=[
                    io.String.Input(
                        "filename_prefix",
                        display_name="Filename prefix",
                        default=DEFAULT_FILENAME_PREFIX,
                        socketless=True,
                    ),
                    io.String.Input(
                        "primary_sampler_id",
                        display_name="Primary sampler ID",
                        default=AUTO_SAMPLER,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Int.Input(
                        "png_compress_level",
                        display_name="PNG compression",
                        default=4,
                        min=0,
                        max=9,
                        step=1,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Boolean.Input(
                        "save_workflow",
                        display_name="Embed workflow",
                        default=True,
                        socketless=True,
                    ),
                    io.Boolean.Input(
                        "save_parameters",
                        display_name="Embed parameters",
                        default=True,
                        socketless=True,
                    ),
                    io.Combo.Input(
                        "image_format",
                        display_name="Format",
                        options=["png", "jpeg", "webp"],
                        default="png",
                        socketless=True,
                    ),
                    io.Int.Input(
                        "jpeg_quality",
                        display_name="JPEG quality",
                        default=95,
                        min=1,
                        max=100,
                        step=1,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Int.Input(
                        "webp_quality",
                        display_name="WebP quality",
                        default=95,
                        min=0,
                        max=100,
                        step=1,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Boolean.Input(
                        "webp_lossless",
                        display_name="Lossless WebP",
                        default=False,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Boolean.Input(
                        "keep_lora_tags",
                        display_name="Keep LoRA tags",
                        default=False,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Boolean.Input(
                        "show_lora_strengths",
                        display_name="Show LoRA strengths",
                        default=False,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Image.Input(
                        "images",
                        display_name="Images",
                        optional=True,
                        extra_dict={"forceInput": True},
                    ),
                    io.String.Input(
                        "positive_prompt",
                        display_name="Positive prompt override",
                        optional=True,
                        extra_dict={"forceInput": True},
                    ),
                    io.String.Input(
                        "negative_prompt",
                        display_name="Negative prompt override",
                        optional=True,
                        extra_dict={"forceInput": True},
                    ),
                ],
                outputs=[],
                hidden=[
                    io.Hidden.prompt,
                    io.Hidden.dynprompt,
                    io.Hidden.extra_pnginfo,
                    io.Hidden.unique_id,
                ],
            )

        @classmethod
        def validate_inputs(cls, **kwargs):
            return _validate_generation_archive_inputs(**kwargs)

        @classmethod
        def fingerprint_inputs(cls, **_kwargs):
            return float("nan")

        @classmethod
        def execute(
            cls,
            filename_prefix=DEFAULT_FILENAME_PREFIX,
            primary_sampler_id=AUTO_SAMPLER,
            png_compress_level=4,
            save_workflow=True,
            save_parameters=True,
            image_format="png",
            jpeg_quality=95,
            webp_quality=95,
            webp_lossless=False,
            keep_lora_tags=False,
            show_lora_strengths=False,
            images=None,
            positive_prompt=None,
            negative_prompt=None,
            **wireless_dependencies,
        ):
            payload = _execute_generation_archive(
                images=images,
                filename_prefix=filename_prefix,
                primary_sampler_id=primary_sampler_id,
                png_compress_level=png_compress_level,
                save_workflow=save_workflow,
                save_parameters=save_parameters,
                positive_prompt=positive_prompt,
                negative_prompt=negative_prompt,
                prompt=_hidden_value(cls, "prompt"),
                dynprompt=_hidden_value(cls, "dynprompt"),
                extra_pnginfo=_hidden_value(cls, "extra_pnginfo"),
                unique_id=_hidden_value(cls, "unique_id"),
                image_format=image_format,
                jpeg_quality=jpeg_quality,
                webp_quality=webp_quality,
                webp_lossless=webp_lossless,
                keep_lora_tags=keep_lora_tags,
                show_lora_strengths=show_lora_strengths,
                **wireless_dependencies,
            )
            return io.NodeOutput(ui=payload.get("ui"))

    GenerationArchive.__name__ = "GenerationArchive"
    GenerationArchive.__qualname__ = "GenerationArchive"
    return GenerationArchive


__all__ = [
    "DISPLAY_NAME",
    "NODE_ID",
    "create_generation_archive",
]

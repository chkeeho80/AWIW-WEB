"""A compact, pass-through image preview built on ComfyUI's native viewer."""

from __future__ import annotations

from importlib import import_module
from typing import Any


PREVIEW_IMAGES_UI_KEY = "image_preview_images"
PREVIEW_METADATA_UI_KEY = "image_preview_metadata"


def _native_preview_node() -> Any:
    nodes = import_module("nodes")
    preview_type = getattr(nodes, "PreviewImage", None)
    if preview_type is None:
        raise RuntimeError(
            "This ComfyUI build does not expose the native PreviewImage node."
        )
    return preview_type()


def _generation_metadata(
    images: Any,
    prompt: Any,
    dynprompt: Any,
    extra_pnginfo: Any,
    unique_id: Any,
) -> dict[str, Any]:
    """Resolve a small, execution-accurate sampler summary for the preview.

    Generation Archive already owns the pack's conservative lineage resolver.
    Reusing it here keeps both nodes in agreement and, importantly, refuses to
    pick a sampler when more than one upstream stage is plausible.
    """

    width = 0
    height = 0
    try:
        shape = getattr(images, "shape", None)
        if shape is not None and len(shape) >= 3:
            height = int(shape[1])
            width = int(shape[2])
    except (IndexError, TypeError, ValueError):
        # Shape metadata is optional. A symbolic or unusual third-party IMAGE
        # object must never prevent the pixels themselves from being previewed.
        width = 0
        height = 0
    dimensions = {
        "width": width or None,
        "height": height or None,
        "resolution": f"{width} × {height}" if width and height else None,
    }

    try:
        try:
            from ..GenerationArchive import (
                _extract_generation_record,
                _field_value,
                _materialize_runtime_snapshot,
            )
        except ImportError:  # Direct component imports in tests/tools.
            from features.GenerationArchive import (
                _extract_generation_record,
                _field_value,
                _materialize_runtime_snapshot,
            )

        saved_prompt, saved_extra, runtime_values = _materialize_runtime_snapshot(
            prompt,
            dynprompt,
            extra_pnginfo,
            unique_id,
        )
        workflow = (
            saved_extra.get("workflow")
            if isinstance(saved_extra, dict)
            else None
        )
        record = _extract_generation_record(
            saved_prompt,
            dynprompt=dynprompt,
            archive_node_id=unique_id,
            primary_sampler_id="auto",
            width=width,
            height=height,
            workflow=workflow,
            runtime_number_values=runtime_values,
        )
        values = {
            name: _field_value(record, name)
            for name in ("sampler", "scheduler", "steps", "cfg", "seed")
        }
        resolved = all(value is not None and value != "" for value in values.values())
        return {
            "status": "ready" if resolved else "partial",
            **values,
            **dimensions,
            "reason": "" if resolved else "Some sampler settings are unavailable.",
        }
    except Exception as error:  # Metadata is ancillary; never sacrifice pixels.
        # Previewing pixels must never fail just because lineage metadata is
        # unavailable in an unusual third-party graph.
        message = str(error)
        return {
            "status": "ambiguous" if "Multiple sampler stages" in message else "unavailable",
            "sampler": None,
            "scheduler": None,
            "steps": None,
            "cfg": None,
            "seed": None,
            **dimensions,
            "reason": message or f"Generation metadata unavailable: {type(error).__name__}",
        }


def _preview_images(
    images: Any = None,
    *,
    prompt: Any = None,
    dynprompt: Any = None,
    extra_pnginfo: Any = None,
    unique_id: Any = None,
    preview_factory: Any = None,
    scoped_images_ui: bool = True,
) -> dict[str, Any] | Any:
    """Run ComfyUI's current temp-image service and add AWIW metadata."""

    if images is None:
        return {"result": (None,)}

    factory = preview_factory or _native_preview_node
    result = factory().save_images(
        images,
        "Anythingwhatiwant_Preview",
        prompt,
        extra_pnginfo,
    )
    if not isinstance(result, dict):
        return result
    ui = result.setdefault("ui", {})
    if isinstance(ui, dict):
        if scoped_images_ui:
            native_images = ui.pop("images", None)
            if native_images is not None:
                ui[PREVIEW_IMAGES_UI_KEY] = native_images
        ui[PREVIEW_METADATA_UI_KEY] = [
            _generation_metadata(
                images,
                prompt,
                dynprompt,
                extra_pnginfo,
                unique_id,
            )
        ]
    return result

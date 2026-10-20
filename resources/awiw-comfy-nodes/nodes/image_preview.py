"""Native ComfyUI V3 node for Image Preview."""

from __future__ import annotations

from collections import OrderedDict
from typing import Any

if __package__ == "nodes":
    from features.ImagePreview import (
        PREVIEW_IMAGES_UI_KEY,
        PREVIEW_METADATA_UI_KEY,
        _native_preview_node,
        _preview_images,
    )
else:
    from ..features.ImagePreview import (
        PREVIEW_IMAGES_UI_KEY,
        PREVIEW_METADATA_UI_KEY,
        _native_preview_node,
        _preview_images,
    )


NODE_ID = "Anythingwhatiwant_ImagePreview"
DISPLAY_NAME = "Image Preview"
_NATIVE_PREVIEW_CACHE_LIMIT = 128


def _hidden_value(node_class: type, name: str) -> Any:
    holder = getattr(node_class, "hidden", None)
    return getattr(holder, name, None) if holder is not None else None


def create_image_preview(api: Any) -> type:
    """Create the direct ``io.ComfyNode`` Image Preview class."""

    io = api.io
    native_previews: OrderedDict[str, Any] = OrderedDict()

    def cached_native_preview(unique_id: Any) -> Any:
        key = str(unique_id).strip() or "__anonymous__"
        preview = native_previews.get(key)
        if preview is None:
            preview = _native_preview_node()
            native_previews[key] = preview
            while len(native_previews) > _NATIVE_PREVIEW_CACHE_LIMIT:
                native_previews.popitem(last=False)
        else:
            native_previews.move_to_end(key)
        return preview

    class ImagePreview(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "ImagePreview"

        @classmethod
        def define_schema(cls):
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Image",
                description=(
                    "Image viewer. The optional IMAGE "
                    "input passes through unchanged and uses ComfyUI's current "
                    "temporary preview service."
                ),
                is_output_node=True,
                inputs=[
                    io.Image.Input(
                        "images",
                        display_name="Images",
                        optional=True,
                        extra_dict={
                            "forceInput": True,
                            "tooltip": (
                                "Images to preview. An explicit wire always "
                                "overrides wireless selection. Leaving multiple "
                                "wireless candidates unselected keeps the viewer idle."
                            ),
                        },
                    ),
                ],
                outputs=[io.Image.Output("image")],
                hidden=[
                    io.Hidden.prompt,
                    io.Hidden.dynprompt,
                    io.Hidden.extra_pnginfo,
                    io.Hidden.unique_id,
                ],
            )

        @classmethod
        def execute(cls, images=None):
            unique_id = _hidden_value(cls, "unique_id")
            payload = _preview_images(
                images,
                prompt=_hidden_value(cls, "prompt"),
                dynprompt=_hidden_value(cls, "dynprompt"),
                extra_pnginfo=_hidden_value(cls, "extra_pnginfo"),
                unique_id=unique_id,
                preview_factory=lambda: cached_native_preview(unique_id),
                scoped_images_ui=True,
            )
            return io.NodeOutput(
                *payload["result"],
                ui=payload.get("ui"),
            )

    ImagePreview.__name__ = "ImagePreview"
    ImagePreview.__qualname__ = "ImagePreview"
    return ImagePreview


__all__ = [
    "DISPLAY_NAME",
    "NODE_ID",
    "PREVIEW_IMAGES_UI_KEY",
    "PREVIEW_METADATA_UI_KEY",
    "create_image_preview",
]

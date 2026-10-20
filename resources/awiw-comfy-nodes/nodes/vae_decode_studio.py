"""Native ComfyUI V3 node for VAE Decode Studio."""

from __future__ import annotations

from typing import Any

if __package__ == "nodes":
    from features.VAEDecodeStudio import DECODE_MODES, MODE_AUTO, _execute_vae_decode
else:
    from ..features.VAEDecodeStudio import DECODE_MODES, MODE_AUTO, _execute_vae_decode


NODE_ID = "Anythingwhatiwant_VAEDecodeStudio"
DISPLAY_NAME = "VAE Decode Studio"


def create_vae_decode_studio(api: Any) -> type:
    """Create the direct ``io.ComfyNode`` class for the loaded V3 API."""

    io = api.io

    class VAEDecodeStudio(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "VAEDecodeStudio"

        @classmethod
        def define_schema(cls):
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Image",
                description=(
                    "VAE decoder. AUTO uses ComfyUI's "
                    "memory-managed decode; TILED starts tiled decoding immediately."
                ),
                inputs=[
                    io.Latent.Input(
                        "samples",
                        tooltip="The latent samples to decode.",
                    ),
                    io.Vae.Input(
                        "vae",
                        tooltip="The VAE model used for decoding.",
                    ),
                    io.Combo.Input(
                        "decode_mode",
                        display_name="Decode mode",
                        options=list(DECODE_MODES),
                        default=MODE_AUTO,
                        socketless=True,
                    ),
                    io.Int.Input(
                        "tile_size",
                        display_name="Tile size",
                        default=512,
                        min=64,
                        max=4096,
                        step=32,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Int.Input(
                        "overlap",
                        display_name="Overlap",
                        default=64,
                        min=0,
                        max=4096,
                        step=32,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Int.Input(
                        "temporal_size",
                        display_name="Temporal size",
                        default=64,
                        min=8,
                        max=4096,
                        step=4,
                        socketless=True,
                        advanced=True,
                        tooltip="Video VAEs only: number of frames decoded at once.",
                    ),
                    io.Int.Input(
                        "temporal_overlap",
                        display_name="Temporal overlap",
                        default=8,
                        min=4,
                        max=4096,
                        step=4,
                        socketless=True,
                        advanced=True,
                        tooltip="Video VAEs only: overlapping frames.",
                    ),
                ],
                outputs=[io.Image.Output("image")],
            )

        @classmethod
        def execute(cls, **kwargs):
            payload = _execute_vae_decode(**kwargs)
            return io.NodeOutput(*payload["result"], ui=payload["ui"])

    VAEDecodeStudio.__name__ = "VAEDecodeStudio"
    VAEDecodeStudio.__qualname__ = "VAEDecodeStudio"
    return VAEDecodeStudio


__all__ = [
    "DISPLAY_NAME",
    "NODE_ID",
    "create_vae_decode_studio",
]

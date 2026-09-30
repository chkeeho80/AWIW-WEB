"""A compact latent decoder with ComfyUI's native decode semantics."""

from __future__ import annotations

from typing import Any



MODE_AUTO = "auto"
MODE_TILED = "tiled"
DECODE_MODES = (MODE_AUTO, MODE_TILED)


def _first_latent(samples: dict[str, Any]):
    """Return the same latent tensor selected by ComfyUI's regular decoder."""

    latent = samples["samples"]
    if latent.is_nested:
        latent = latent.unbind()[0]
    return latent


def _flatten_image_batches(images):
    """Combine video/batched decoder output exactly like the core VAE nodes."""

    if len(images.shape) == 5:
        return images.reshape(
            -1,
            images.shape[-3],
            images.shape[-2],
            images.shape[-1],
        )
    return images


def _tiled_arguments(
    vae,
    tile_size: int,
    overlap: int,
    temporal_size: int,
    temporal_overlap: int,
) -> dict[str, Any]:
    """Translate pixel controls to the arguments expected by ``decode_tiled``.

    These conversions intentionally mirror ComfyUI's native ``VAEDecodeTiled``
    node.  Keeping the conversion here avoids importing ``nodes`` while that
    module may still be registering custom nodes.
    """

    if tile_size < overlap * 4:
        overlap = tile_size // 4
    if temporal_size < temporal_overlap * 2:
        temporal_overlap = temporal_overlap // 2

    temporal_compression = vae.temporal_compression_decode()
    if temporal_compression is not None:
        temporal_size = max(2, temporal_size // temporal_compression)
        temporal_overlap = max(
            1,
            min(
                temporal_size // 2,
                temporal_overlap // temporal_compression,
            ),
        )
    else:
        temporal_size = None
        temporal_overlap = None

    compression = vae.spacial_compression_decode()
    return {
        "tile_x": tile_size // compression,
        "tile_y": tile_size // compression,
        "overlap": overlap // compression,
        "tile_t": temporal_size,
        "overlap_t": temporal_overlap,
    }


def _image_status(shape) -> tuple[int, int, int]:
    """Return width, height, and flattened image count from decoder output."""

    if len(shape) == 5:
        return int(shape[-2]), int(shape[-3]), int(shape[0]) * int(shape[1])
    return int(shape[-2]), int(shape[-3]), int(shape[0])


def _execute_vae_decode(
    vae: Any,
    samples: dict[str, Any],
    decode_mode: str = MODE_AUTO,
    tile_size: int = 512,
    overlap: int = 64,
    temporal_size: int = 64,
    temporal_overlap: int = 8,
) -> dict[str, Any]:
    """Run the shared VAE decode service used by stable and native V3 nodes."""

    if decode_mode not in DECODE_MODES:
        raise ValueError(f"Unsupported VAE decode mode: {decode_mode!r}")

    latent = _first_latent(samples)
    if decode_mode == MODE_TILED:
        tiled_args = _tiled_arguments(
            vae,
            int(tile_size),
            int(overlap),
            int(temporal_size),
            int(temporal_overlap),
        )
        images = vae.decode_tiled(latent, **tiled_args)
    else:
        # This remains the exact core VAEDecode path.  The VAE itself owns
        # memory-aware batching and its recognized-OOM tiled fallback.
        images = vae.decode(latent)

    decoded_shape = images.shape
    width, height, count = _image_status(decoded_shape)
    images = _flatten_image_batches(images)

    return {
        "ui": {
            "vae_decode_mode": [decode_mode],
            "vae_decode_width": [width],
            "vae_decode_height": [height],
            "vae_decode_count": [count],
            "vae_decode_tile_size": [int(tile_size)],
            "vae_decode_overlap": [int(overlap)],
            "vae_decode_temporal_size": [int(temporal_size)],
            "vae_decode_temporal_overlap": [int(temporal_overlap)],
        },
        "result": (images,),
    }

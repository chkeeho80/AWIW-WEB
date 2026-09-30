"""A compact, image-only empty latent source for common model families."""

from __future__ import annotations

from dataclasses import dataclass
from numbers import Integral
from typing import Any


MODE_SAMPLER_AUTO = "sampler_auto"
MODE_MANUAL = "manual"
MODES = (MODE_SAMPLER_AUTO, MODE_MANUAL)

FAMILY_STANDARD_SD = "standard_sd"
FAMILY_SD3_FLUX1 = "sd3_flux1"
FAMILY_FLUX2 = "flux2"
FAMILY_KREA2_QWEN_WAN_IMAGE = "krea2_qwen_wan_image"
FAMILY_QWEN_IMAGE_21 = "qwen_image_21"
FAMILY_HUNYUAN_IMAGE = "hunyuan_image"
FAMILY_RGB_PIXEL_SPACE = "rgb_pixel_space"
FAMILIES = (
    FAMILY_STANDARD_SD,
    FAMILY_SD3_FLUX1,
    FAMILY_FLUX2,
    FAMILY_KREA2_QWEN_WAN_IMAGE,
    FAMILY_QWEN_IMAGE_21,
    FAMILY_HUNYUAN_IMAGE,
    FAMILY_RGB_PIXEL_SPACE,
)

MIN_DIMENSION = 16
MAX_DIMENSION = 16384
MAX_BATCH_SIZE = 4096


@dataclass(frozen=True)
class _FamilySpec:
    channels: int
    spatial_ratio: int
    temporal_size: int | None = None
    temporal_ratio: int | None = None
    minimum_dimension: int = MIN_DIMENSION

    def shape(self, width: int, height: int, batch_size: int) -> tuple[int, ...]:
        spatial = (
            batch_size,
            self.channels,
            height // self.spatial_ratio,
            width // self.spatial_ratio,
        )
        if self.temporal_size is None:
            return spatial
        return spatial[:2] + (self.temporal_size,) + spatial[2:]

    def metadata(self) -> dict[str, int]:
        metadata = {"downscale_ratio_spacial": self.spatial_ratio}
        if self.temporal_ratio is not None:
            metadata["downscale_ratio_temporal"] = self.temporal_ratio
        return metadata


_GENERIC_SPEC = _FamilySpec(channels=4, spatial_ratio=8)
_FAMILY_SPECS = {
    FAMILY_STANDARD_SD: _GENERIC_SPEC,
    FAMILY_SD3_FLUX1: _FamilySpec(channels=16, spatial_ratio=8),
    FAMILY_FLUX2: _FamilySpec(channels=128, spatial_ratio=16),
    FAMILY_QWEN_IMAGE_21: _FamilySpec(channels=64, spatial_ratio=16),
    FAMILY_KREA2_QWEN_WAN_IMAGE: _FamilySpec(
        channels=16,
        spatial_ratio=8,
        temporal_size=1,
        temporal_ratio=4,
    ),
    FAMILY_HUNYUAN_IMAGE: _FamilySpec(
        channels=64,
        spatial_ratio=32,
        minimum_dimension=64,
    ),
    FAMILY_RGB_PIXEL_SPACE: _FamilySpec(channels=3, spatial_ratio=1),
}


def _integer(name: str, value: Any, minimum: int, maximum: int) -> int:
    if isinstance(value, bool) or not isinstance(value, Integral):
        raise ValueError(f"{name} must be an integer")
    number = int(value)
    if not minimum <= number <= maximum:
        raise ValueError(f"{name} must be between {minimum} and {maximum}")
    return number


def _boolean(name: str, value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, Integral) and value in (0, 1):
        return bool(value)
    raise ValueError(f"{name} must be true or false")


def _source_label(value: Any) -> str:
    if value is None:
        return ""
    if not isinstance(value, str):
        raise ValueError("resolution_source must be text")
    return value.strip()


def _selection(mode: Any, family: Any) -> tuple[str, str, _FamilySpec]:
    if mode not in MODES:
        raise ValueError(f"mode must be one of: {', '.join(MODES)}")
    if family not in FAMILIES:
        raise ValueError(f"family must be one of: {', '.join(FAMILIES)}")
    selected_family = FAMILY_STANDARD_SD if mode == MODE_SAMPLER_AUTO else family
    spec = _GENERIC_SPEC if mode == MODE_SAMPLER_AUTO else _FAMILY_SPECS[family]
    return mode, selected_family, spec


def _validated_settings(
    mode: Any,
    family: Any,
    manual_width: Any,
    manual_height: Any,
    batch_size: Any,
    width: Any = None,
    height: Any = None,
    resolution_sync: Any = False,
    resolution_source: Any = "",
    synced_width: Any = 1024,
    synced_height: Any = 1024,
) -> tuple[
    str,
    str,
    int,
    int,
    int,
    _FamilySpec,
    str,
    str,
    str,
]:
    selected_mode, selected_family, spec = _selection(mode, family)
    wireless = _boolean("resolution_sync", resolution_sync)
    source_label = _source_label(resolution_source)
    if wireless and not source_label:
        raise ValueError(
            "resolution_source cannot be empty when resolution_sync is enabled"
        )

    width_source = "linked" if width is not None else "wireless" if wireless else "manual"
    height_source = "linked" if height is not None else "wireless" if wireless else "manual"
    resolved_width = _integer(
        "width",
        width if width is not None else synced_width if wireless else manual_width,
        MIN_DIMENSION,
        MAX_DIMENSION,
    )
    resolved_height = _integer(
        "height",
        height if height is not None else synced_height if wireless else manual_height,
        MIN_DIMENSION,
        MAX_DIMENSION,
    )
    resolved_batch = _integer("batch_size", batch_size, 1, MAX_BATCH_SIZE)
    if (
        resolved_width < spec.minimum_dimension
        or resolved_height < spec.minimum_dimension
    ):
        raise ValueError(
            f"{selected_family} requires width and height of at least "
            f"{spec.minimum_dimension}"
        )
    return (
        selected_mode,
        selected_family,
        resolved_width,
        resolved_height,
        resolved_batch,
        spec,
        width_source,
        height_source,
        source_label,
    )


def _zeros(shape: tuple[int, ...]):
    """Allocate through ComfyUI when available, while remaining import-safe."""

    import torch

    kwargs: dict[str, Any] = {}
    try:
        import comfy.model_management as model_management
    except ImportError:
        model_management = None

    if model_management is not None:
        kwargs["device"] = model_management.intermediate_device()
        intermediate_dtype = getattr(model_management, "intermediate_dtype", None)
        if callable(intermediate_dtype):
            kwargs["dtype"] = intermediate_dtype()
    return torch.zeros(shape, **kwargs)


def _validate_empty_latent_inputs(
    mode: Any,
    family: Any,
    manual_width: Any,
    manual_height: Any,
    batch_size: Any,
    width: Any = None,
    height: Any = None,
    resolution_sync: Any = False,
    resolution_source: Any = "",
    synced_width: Any = 1024,
    synced_height: Any = 1024,
) -> bool | str:
    try:
        _validated_settings(
            mode,
            family,
            manual_width,
            manual_height,
            batch_size,
            width,
            height,
            resolution_sync,
            resolution_source,
            synced_width,
            synced_height,
        )
    except ValueError as error:
        return str(error)
    return True


def _create_empty_latent(
    mode: str = MODE_SAMPLER_AUTO,
    family: str = FAMILY_STANDARD_SD,
    manual_width: int = 1024,
    manual_height: int = 1024,
    batch_size: int = 1,
    width: int | None = None,
    height: int | None = None,
    resolution_sync: bool = False,
    resolution_source: str = "",
    synced_width: int = 1024,
    synced_height: int = 1024,
) -> dict[str, Any]:
    (
        selected_mode,
        selected_family,
        resolved_width,
        resolved_height,
        resolved_batch,
        spec,
        width_source,
        height_source,
        source_label,
    ) = _validated_settings(
        mode,
        family,
        manual_width,
        manual_height,
        batch_size,
        width,
        height,
        resolution_sync,
        resolution_source,
        synced_width,
        synced_height,
    )

    shape = spec.shape(resolved_width, resolved_height, resolved_batch)
    latent = {"samples": _zeros(shape), **spec.metadata()}
    resolution_mode = width_source if width_source == height_source else "mixed"
    adaptation_status = (
        "core_sampler_decides_final_format"
        if selected_mode == MODE_SAMPLER_AUTO
        else "manual_shape_requested_sampler_may_adapt"
    )
    return {
        "ui": {
            "empty_latent_studio_mode": [selected_mode],
            "empty_latent_studio_family": [selected_family],
            "empty_latent_studio_width": [resolved_width],
            "empty_latent_studio_height": [resolved_height],
            "empty_latent_studio_batch_size": [resolved_batch],
            "empty_latent_studio_shape": [" × ".join(map(str, shape))],
            "empty_latent_studio_width_source": [width_source],
            "empty_latent_studio_height_source": [height_source],
            "empty_latent_studio_resolution_mode": [resolution_mode],
            "empty_latent_studio_resolution_source": [
                source_label if "wireless" in (width_source, height_source) else ""
            ],
            "empty_latent_studio_adaptation_status": [adaptation_status],
        },
        "result": (latent,),
    }

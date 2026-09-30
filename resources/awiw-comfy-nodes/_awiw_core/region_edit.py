"""Pure tensor helpers for region-based image editing.

The helpers in this module intentionally know nothing about ComfyUI nodes.  They
operate on ComfyUI's usual ``IMAGE`` layout (``B,H,W,C``) and common ``MASK``
layouts, making the crop/mask/composite path reusable by both Image Refiner
and future inpaint-style nodes.
"""

from __future__ import annotations

from dataclasses import dataclass
import math
from typing import Any, Iterable, Sequence


def _torch_modules():
    """Import torch only when a tensor operation is actually requested."""

    try:
        import torch
        import torch.nn.functional as functional
    except ImportError as error:  # pragma: no cover - ComfyUI always ships torch
        raise RuntimeError("Region editing requires PyTorch.") from error
    return torch, functional


@dataclass(frozen=True)
class RegionBox:
    """Clamped pixel-space box using exclusive right/bottom coordinates."""

    left: int
    top: int
    right: int
    bottom: int

    @property
    def width(self) -> int:
        return self.right - self.left

    @property
    def height(self) -> int:
        return self.bottom - self.top

    def as_tuple(self) -> tuple[int, int, int, int]:
        return self.left, self.top, self.right, self.bottom


@dataclass(frozen=True)
class CropPlan:
    """The source crop and its model-facing resize dimensions."""

    box: RegionBox
    image_width: int
    image_height: int
    target_width: int
    target_height: int

    @property
    def source_width(self) -> int:
        return self.box.width

    @property
    def source_height(self) -> int:
        return self.box.height


@dataclass(frozen=True)
class PreparedRegion:
    """A resized image crop and its equally-sized soft blend mask."""

    image: Any
    mask: Any
    plan: CropPlan


def _number_list(values: Any) -> list[float]:
    if isinstance(values, RegionBox):
        return [float(value) for value in values.as_tuple()]
    if hasattr(values, "detach"):
        values = values.detach().cpu().reshape(-1).tolist()
    elif hasattr(values, "tolist"):
        values = values.tolist()
    if isinstance(values, Sequence) and not isinstance(values, (str, bytes)):
        flattened: list[Any] = []
        for value in values:
            if isinstance(value, Sequence) and not isinstance(value, (str, bytes)):
                flattened.extend(value)
            else:
                flattened.append(value)
        if len(flattened) != 4:
            raise ValueError("A bounding box must contain exactly four values.")
        return [float(value) for value in flattened]
    raise TypeError("A bounding box must be a four-value sequence.")


def normalize_bbox(
    bbox: Any,
    image_width: int,
    image_height: int,
    *,
    padding: int = 0,
    normalized: bool = False,
    minimum_size: int = 1,
) -> RegionBox | None:
    """Order, pad and clamp an ``(x0,y0,x1,y1)`` bounding box.

    ``normalized=True`` interprets coordinates in the 0..1 range.  Degenerate
    or non-finite boxes return ``None`` instead of producing an invalid crop.
    """

    width = int(image_width)
    height = int(image_height)
    if width <= 0 or height <= 0:
        raise ValueError("Image dimensions must be positive.")

    x0, y0, x1, y1 = _number_list(bbox)
    if not all(math.isfinite(value) for value in (x0, y0, x1, y1)):
        return None
    if normalized:
        x0, x1 = x0 * width, x1 * width
        y0, y1 = y0 * height, y1 * height

    x0, x1 = sorted((x0, x1))
    y0, y1 = sorted((y0, y1))
    pad = max(0, int(padding))
    left = max(0, min(width, math.floor(x0) - pad))
    top = max(0, min(height, math.floor(y0) - pad))
    right = max(0, min(width, math.ceil(x1) + pad))
    bottom = max(0, min(height, math.ceil(y1) + pad))
    if right <= left or bottom <= top:
        return None

    minimum = max(1, int(minimum_size))
    if minimum > width or minimum > height:
        return None

    def expand(low: int, high: int, limit: int) -> tuple[int, int]:
        missing = minimum - (high - low)
        if missing <= 0:
            return low, high
        before = missing // 2
        after = missing - before
        low = max(0, low - before)
        high = min(limit, high + after)
        if high - low < minimum:
            if low == 0:
                high = min(limit, minimum)
            else:
                low = max(0, limit - minimum)
        return low, high

    left, right = expand(left, right, width)
    top, bottom = expand(top, bottom, height)
    return RegionBox(left, top, right, bottom)


def as_mask_batch(mask: Any):
    """Return a float ``B,H,W`` mask from common ComfyUI mask layouts."""

    torch, _ = _torch_modules()
    if not torch.is_tensor(mask):
        mask = torch.as_tensor(mask)
    if mask.ndim == 2:
        mask = mask.unsqueeze(0)
    elif mask.ndim == 3:
        pass
    elif mask.ndim == 4 and mask.shape[1] == 1:
        mask = mask[:, 0]
    elif mask.ndim == 4 and mask.shape[-1] == 1:
        mask = mask[..., 0]
    else:
        raise ValueError("MASK must use HW, BHW, B1HW, or BHW1 layout.")
    # Detector extensions are not equally strict about their tensor payloads.
    # In particular, a failed decoder can leave NaN/Inf values in an otherwise
    # correctly-shaped mask.  Treat those pixels as inactive instead of letting
    # them poison mask unions, interpolation, or the final composite.
    mask = mask.to(dtype=torch.float32)
    mask = torch.nan_to_num(mask, nan=0.0, posinf=0.0, neginf=0.0)
    return mask.clamp(0.0, 1.0)


def image_is_usable(
    image: Any,
    reference: Any | None = None,
    *,
    require_same_shape: bool = False,
    black_epsilon: float = 1.0e-6,
) -> bool:
    """Return whether an edited IMAGE is safe to hand to the next stage.

    Region samplers occasionally return a correctly-shaped tensor containing
    only zeroes (or non-finite values) after an incompatible model/VAE pair or
    an out-of-memory recovery.  Compositing that result would silently replace
    a valid source image with black pixels.  This deliberately conservative
    guard accepts genuinely dark output when the reference is also dark, while
    rejecting an all-black regression when the source had visible content.
    """

    torch, _ = _torch_modules()
    if not torch.is_tensor(image) or image.ndim != 4:
        return False
    if any(int(dimension) <= 0 for dimension in image.shape):
        return False
    if not bool(torch.isfinite(image).all().item()):
        return False

    if reference is None:
        return True
    if not torch.is_tensor(reference) or reference.ndim != 4:
        return False
    if any(int(dimension) <= 0 for dimension in reference.shape):
        return False
    if not bool(torch.isfinite(reference).all().item()):
        return False
    if int(image.shape[-1]) != int(reference.shape[-1]):
        return False
    if int(image.shape[0]) not in {1, int(reference.shape[0])}:
        return False
    if require_same_shape and tuple(image.shape) != tuple(reference.shape):
        return False

    epsilon = max(0.0, float(black_epsilon))
    source_visible = float(reference.detach().abs().amax().item()) > epsilon * 8.0
    output_black = float(image.detach().abs().amax().item()) <= epsilon
    return not (source_visible and output_black)


def bbox_from_mask(mask: Any, *, threshold: float = 0.0) -> RegionBox | None:
    """Find the union bounding box of every non-empty mask in a batch."""

    torch, _ = _torch_modules()
    masks = as_mask_batch(mask)
    active = masks > float(threshold)
    coordinates = torch.nonzero(active.any(dim=0), as_tuple=False)
    if coordinates.numel() == 0:
        return None
    top = int(coordinates[:, 0].min().item())
    bottom = int(coordinates[:, 0].max().item()) + 1
    left = int(coordinates[:, 1].min().item())
    right = int(coordinates[:, 1].max().item()) + 1
    return RegionBox(left, top, right, bottom)


def union_masks(masks: Any | Iterable[Any]):
    """Combine mask tensors into a single clamped ``B,H,W`` mask."""

    torch, _ = _torch_modules()
    if torch.is_tensor(masks):
        batch = as_mask_batch(masks)
        if batch.shape[0] == 1:
            return batch
        return batch.amax(dim=0, keepdim=True)

    items = [as_mask_batch(mask) for mask in masks]
    if not items:
        raise ValueError("At least one mask is required.")
    height, width = items[0].shape[-2:]
    batch = max(mask.shape[0] for mask in items)
    normalized = []
    for mask in items:
        if mask.shape[-2:] != (height, width):
            raise ValueError("All masks must have the same spatial dimensions.")
        if mask.shape[0] == 1 and batch > 1:
            mask = mask.expand(batch, -1, -1)
        elif mask.shape[0] != batch:
            raise ValueError("Mask batch sizes must match or be one.")
        normalized.append(mask)
    return torch.stack(normalized, dim=0).amax(dim=0).clamp(0.0, 1.0)


def grow_mask(mask: Any, pixels: int):
    """Dilate a mask by ``pixels`` using a square max filter."""

    _, functional = _torch_modules()
    masks = as_mask_batch(mask)
    radius = max(0, int(pixels))
    if radius == 0:
        return masks.clone()
    expanded = functional.max_pool2d(
        masks.unsqueeze(1), kernel_size=radius * 2 + 1, stride=1, padding=radius
    )
    return expanded[:, 0].clamp(0.0, 1.0)


def feather_mask(mask: Any, pixels: int):
    """Gaussian-feather a mask while preserving the ``B,H,W`` layout."""

    torch, functional = _torch_modules()
    masks = as_mask_batch(mask)
    radius = max(0, int(pixels))
    if radius == 0:
        return masks.clone()
    sigma = max(radius / 3.0, 0.5)
    axis = torch.arange(
        -radius, radius + 1, device=masks.device, dtype=masks.dtype
    )
    kernel = torch.exp(-(axis * axis) / (2.0 * sigma * sigma))
    kernel = kernel / kernel.sum()
    values = masks.unsqueeze(1)
    values = functional.conv2d(values, kernel.view(1, 1, 1, -1), padding=(0, radius))
    values = functional.conv2d(values, kernel.view(1, 1, -1, 1), padding=(radius, 0))
    return values[:, 0].clamp(0.0, 1.0)


def prepare_blend_mask(mask: Any, *, grow: int = 0, feather: int = 0):
    """Apply the standard grow-then-feather region mask pipeline."""

    return feather_mask(grow_mask(mask, grow), feather)


def _aligned_dimension(value: float, multiple: int, maximum: int | None) -> int:
    aligned = max(multiple, int(round(value / multiple)) * multiple)
    if maximum is not None:
        aligned = min(aligned, max(multiple, (maximum // multiple) * multiple))
    return aligned


def make_crop_plan(
    bbox: Any,
    image_width: int,
    image_height: int,
    *,
    padding: int = 0,
    guide_size: int = 512,
    max_size: int = 1024,
    multiple: int = 8,
) -> CropPlan:
    """Create a padded crop and an aspect-preserving model resize plan.

    The crop's shorter side is guided toward ``guide_size`` while the longer
    side is capped by ``max_size``.  Both target dimensions are aligned to the
    requested latent multiple.
    """

    alignment = max(1, int(multiple))
    box = normalize_bbox(
        bbox,
        image_width,
        image_height,
        padding=padding,
        minimum_size=1,
    )
    if box is None:
        raise ValueError("Cannot create a crop plan from an empty bounding box.")

    source_width = box.width
    source_height = box.height
    shorter = min(source_width, source_height)
    target_guide = max(alignment, int(guide_size))
    scale = target_guide / shorter
    target_width = source_width * scale
    target_height = source_height * scale

    cap = max(alignment, int(max_size)) if int(max_size) > 0 else None
    if cap is not None and max(target_width, target_height) > cap:
        cap_scale = cap / max(target_width, target_height)
        target_width *= cap_scale
        target_height *= cap_scale

    return CropPlan(
        box=box,
        image_width=int(image_width),
        image_height=int(image_height),
        target_width=_aligned_dimension(target_width, alignment, cap),
        target_height=_aligned_dimension(target_height, alignment, cap),
    )


def _validate_image(image: Any):
    torch, _ = _torch_modules()
    if not torch.is_tensor(image) or image.ndim != 4:
        raise ValueError("IMAGE must be a B,H,W,C torch tensor.")
    return image


def _resize_bhwc(image: Any, height: int, width: int):
    _, functional = _torch_modules()
    if image.shape[1:3] == (height, width):
        return image.clone()
    channels_first = image.movedim(-1, 1)
    resized = functional.interpolate(
        channels_first,
        size=(height, width),
        mode="bilinear",
        align_corners=False,
        antialias=True,
    )
    return resized.movedim(1, -1)


def _resize_mask(mask: Any, height: int, width: int):
    _, functional = _torch_modules()
    masks = as_mask_batch(mask)
    if masks.shape[-2:] == (height, width):
        return masks.clone()
    return functional.interpolate(
        masks.unsqueeze(1),
        size=(height, width),
        mode="bilinear",
        align_corners=False,
    )[:, 0].clamp(0.0, 1.0)


def prepare_region(
    image: Any,
    mask: Any,
    *,
    bbox: Any | None = None,
    threshold: float = 0.0,
    crop_padding: int = 0,
    grow: int = 0,
    feather: int = 0,
    guide_size: int = 512,
    max_size: int = 1024,
    multiple: int = 8,
) -> PreparedRegion | None:
    """Crop and resize an image plus its soft blend mask.

    ``None`` is returned for an empty mask, which lets callers implement the
    no-detection path without manufacturing a dummy region.
    """

    image = _validate_image(image)
    height, width = image.shape[1:3]
    masks = as_mask_batch(mask)
    if masks.shape[-2:] != (height, width):
        raise ValueError("The mask must match the source image dimensions.")
    if masks.shape[0] == 1 and image.shape[0] > 1:
        masks = masks.expand(image.shape[0], -1, -1)
    elif masks.shape[0] != image.shape[0]:
        raise ValueError("The mask batch must match the image batch or be one.")

    detected_box = bbox_from_mask(masks, threshold=threshold)
    if bbox is not None:
        # Detector boxes are advisory.  A malformed/clipped detector box must
        # not abort the whole detail pass when the corresponding mask is valid.
        normalized_box = normalize_bbox(bbox, width, height)
        if normalized_box is not None:
            detected_box = normalized_box
    if detected_box is None:
        return None
    plan = make_crop_plan(
        detected_box,
        width,
        height,
        padding=crop_padding,
        guide_size=guide_size,
        max_size=max_size,
        multiple=multiple,
    )
    # Comfy normally keeps IMAGE and MASK tensors on the same intermediate
    # device, but this is not guaranteed by every detector/backend.  Native
    # VAEEncodeForInpaint combines both tensors directly, so normalize here.
    masks = masks.to(device=image.device)
    blend = prepare_blend_mask(masks, grow=grow, feather=feather)
    left, top, right, bottom = plan.box.as_tuple()
    image_crop = image[:, top:bottom, left:right, :]
    mask_crop = blend[:, top:bottom, left:right]
    return PreparedRegion(
        image=_resize_bhwc(image_crop, plan.target_height, plan.target_width),
        mask=_resize_mask(mask_crop, plan.target_height, plan.target_width),
        plan=plan,
    )


def composite_region(
    base_image: Any,
    edited_region: Any,
    plan: CropPlan,
    blend_mask: Any,
):
    """Resize an edited crop back and alpha-composite it into ``base_image``."""

    base = _validate_image(base_image)
    edited = _validate_image(edited_region)
    if base.shape[-1] != edited.shape[-1]:
        raise ValueError("Base and edited images must have the same channel count.")
    if edited.shape[0] == 1 and base.shape[0] > 1:
        edited = edited.expand(base.shape[0], -1, -1, -1)
    elif edited.shape[0] != base.shape[0]:
        raise ValueError("Edited image batch must match the base batch or be one.")

    left, top, right, bottom = plan.box.as_tuple()
    crop_height = bottom - top
    crop_width = right - left
    edited = _resize_bhwc(edited, crop_height, crop_width)

    mask = as_mask_batch(blend_mask)
    if mask.shape[-2:] == base.shape[1:3]:
        mask = mask[:, top:bottom, left:right]
    mask = _resize_mask(mask, crop_height, crop_width)
    if mask.shape[0] == 1 and base.shape[0] > 1:
        mask = mask.expand(base.shape[0], -1, -1)
    elif mask.shape[0] != base.shape[0]:
        raise ValueError("Blend mask batch must match the base batch or be one.")

    result = base.clone()
    original_crop = result[:, top:bottom, left:right, :]
    alpha = mask.unsqueeze(-1).to(device=base.device, dtype=base.dtype)
    edited = edited.to(device=base.device, dtype=base.dtype)
    result[:, top:bottom, left:right, :] = original_crop * (1.0 - alpha) + edited * alpha
    return result


__all__ = [
    "CropPlan",
    "PreparedRegion",
    "RegionBox",
    "as_mask_batch",
    "bbox_from_mask",
    "composite_region",
    "feather_mask",
    "grow_mask",
    "image_is_usable",
    "make_crop_plan",
    "normalize_bbox",
    "prepare_blend_mask",
    "prepare_region",
    "union_masks",
]

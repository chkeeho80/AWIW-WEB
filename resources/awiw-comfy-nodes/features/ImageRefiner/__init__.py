"""Image Refiner - source-safe polish and structure-guided refinement."""

from __future__ import annotations

import importlib
import json
from pathlib import Path
from typing import Any

import torch
import torch.nn.functional as torch_functional

try:
    from ..._awiw_core.asset_names import recover_catalog_name
    from ..._awiw_core.model_paths import auxiliary_model_roots
    from ..._awiw_core.region_edit import (
        as_mask_batch,
        composite_region,
        image_is_usable,
        prepare_region,
        union_masks,
    )
except ImportError:  # Direct component imports used by tests and standalone tooling.
    from _awiw_core.asset_names import recover_catalog_name
    from _awiw_core.model_paths import auxiliary_model_roots
    from _awiw_core.region_edit import (
        as_mask_batch,
        composite_region,
        image_is_usable,
        prepare_region,
        union_masks,
    )


NODE_ID = "Anythingwhatiwant_ImageRefiner"
FINALIZER_NODE_ID = "Anythingwhatiwant_ImageRefinerFinalize"
MAX_SEED = 0xFFFFFFFFFFFFFFFF
PIPELINE_MODES = ("polish", "guided_refine", "object_fix")
REFINE_MODEL_SOURCES = ("source", "checkpoint", "diffusion")
SAMPLING_SOURCES = ("auto", "manual")
REFINE_WEIGHT_DTYPES = (
    "default",
    "fp8_e4m3fn",
    "fp8_e4m3fn_fast",
    "fp8_e5m2",
)
TARGET_ORDER = ("PERSON", "FACE", "HANDS", "EYES", "CUSTOM")
TARGET_PROMPTS = {
    "PERSON": "person:4",
    "FACE": "face:8",
    "HANDS": "hand:16",
    "EYES": "eye:16",
}
ALL_PROMPTS = tuple(TARGET_PROMPTS[name] for name in TARGET_ORDER if name != "CUSTOM")
MISSING_CHECKPOINT = "SAM3 checkpoint not installed"
NO_REFINE_CHECKPOINT = "No refinement checkpoint installed"
NO_REFINE_DIFFUSION = "No refinement diffusion model installed"
MISSING_LOTUS_MODEL = "Native Lotus-D model not installed"
MISSING_LOTUS_VAE = "Lotus VAE not installed"
MISSING_DEPTH_CONTROLNET = "Depth ControlNet not installed"
RECOMMENDED_LOTUS_D_MODEL = "lotus-depth-d-v1-1.safetensors"
RECOMMENDED_LOTUS_VAE = "vae-ft-mse-840000-ema-pruned.safetensors"


def _graph_builder_class() -> type:
    module = importlib.import_module("comfy_execution.graph_utils")
    return module.GraphBuilder


def _runtime_nodes_available(*names: str) -> bool:
    try:
        mappings = getattr(importlib.import_module("nodes"), "NODE_CLASS_MAPPINGS", {})
    except Exception:
        return False
    return all(name in mappings for name in names)


def _sampler_options() -> tuple[list[str], list[str]]:
    try:
        module = importlib.import_module("comfy.samplers")
        sampler = module.KSampler
        return list(sampler.SAMPLERS), list(sampler.SCHEDULERS)
    except Exception:
        return ["euler"], ["simple"]


def _installed_options(category: str, sentinel: str) -> list[str]:
    try:
        folder_paths = importlib.import_module("folder_paths")
        installed = list(folder_paths.get_filename_list(category))
    except Exception:
        installed = []
    return sorted(dict.fromkeys(str(name) for name in installed)) or [sentinel]


def _register_sam3_checkpoint_paths() -> None:
    """Let core CheckpointLoaderSimple see configured ``sam3`` installs.

    ComfyUI's current SAM3 blueprint loads the official multiplex checkpoint as
    a normal checkpoint.  Earlier releases, however, instructed
    users to place it in ``models/sam3``. Registering every matching sibling
    below ComfyUI's built-in models root and ``extra_model_paths.yaml`` bases
    keeps the official loader path while avoiding a multi-gigabyte duplicate.
    """

    try:
        folder_paths = importlib.import_module("folder_paths")
        for sam3_dir in auxiliary_model_roots(folder_paths, "sam3"):
            folder_paths.add_model_folder_path(
                "checkpoints",
                str(sam3_dir),
                is_default=False,
            )
    except Exception:
        # Schema discovery must stay usable even in direct tests or older
        # ComfyUI builds that do not expose add_model_folder_path.
        return


def _checkpoint_options() -> list[str]:
    _register_sam3_checkpoint_paths()
    installed = _installed_options("checkpoints", MISSING_CHECKPOINT)
    sam3 = [
        name
        for name in installed
        if "sam3" in name.casefold() and Path(name).suffix.casefold() == ".safetensors"
    ]
    return sorted(
        dict.fromkeys(sam3),
        key=lambda name: (
            0 if "multiplex" in name.casefold() else 1,
            0 if "fp16" in name.casefold() else 1,
            name.casefold(),
        ),
    ) or [MISSING_CHECKPOINT]


def _refine_checkpoint_options() -> list[str]:
    return _installed_options("checkpoints", NO_REFINE_CHECKPOINT)


def _refine_diffusion_options() -> list[str]:
    return _installed_options("diffusion_models", NO_REFINE_DIFFUSION)


def _preferred_options(category: str, sentinel: str, predicate, preference) -> list[str]:
    installed = _installed_options(category, sentinel)
    matches = [name for name in installed if name != sentinel and predicate(name.casefold())]
    return sorted(dict.fromkeys(matches), key=lambda name: (preference(name.casefold()), name.casefold())) or [sentinel]


def _catalog_basename(value: Any) -> str:
    return str(value or "").strip().replace("\\", "/").rsplit("/", 1)[-1].casefold()


def _is_native_lotus_d_model(value: Any) -> bool:
    """Return whether a catalog entry is compatible with the native D graph."""

    return _catalog_basename(value).startswith("lotus-depth-d")


def _lotus_model_compatibility_error(value: Any) -> str:
    """Explain incompatible saved Lotus choices without rejecting the sentinel."""

    name = str(value or "").strip()
    if not name or name == MISSING_LOTUS_MODEL or _is_native_lotus_d_model(name):
        return ""
    family = "Lotus-G" if "depth-g" in name.casefold() else "The selected Lotus model"
    return (
        f"{family} ({name}) is not compatible with Object Fix's native "
        f"Lotus-D graph. Install and choose {RECOMMENDED_LOTUS_D_MODEL}."
    )


def _lotus_model_options() -> list[str]:
    return _preferred_options(
        "diffusion_models",
        MISSING_LOTUS_MODEL,
        _is_native_lotus_d_model,
        lambda name: 0 if _catalog_basename(name) == RECOMMENDED_LOTUS_D_MODEL else 1,
    )


def _lotus_vae_options() -> list[str]:
    return _preferred_options(
        "vae",
        MISSING_LOTUS_VAE,
        lambda name: "vae-ft-mse" in name or "840000" in name or "lotus" in name,
        lambda name: 0 if "840000" in name else 1,
    )


def _depth_controlnet_options() -> list[str]:
    return _preferred_options(
        "controlnet",
        MISSING_DEPTH_CONTROLNET,
        lambda name: "depth" in name,
        lambda name: 0 if "diffusers_xl_depth_full" in name else 1,
    )


def _resolve_optional_catalog_name(
    requested: Any,
    available: list[str],
    *,
    label: str,
    strict: bool = False,
) -> str:
    value = str(requested or "").strip()
    if not value:
        return value
    return recover_catalog_name(value, available, label=label, strict=strict)


def _resolve_detailer_catalog_names(
    *,
    detail_mode: Any,
    refine_model_source: Any,
    refine_checkpoint: Any,
    refine_diffusion_model: Any,
    sam3_checkpoint: Any,
    lotus_model: Any,
    lotus_vae: Any,
    depth_controlnet: Any,
    strict: bool = False,
) -> dict[str, str]:
    """Resolve saved catalog-relative names against the current ComfyUI catalog.

    Folder names are organization, not identity.  A workflow saved with
    ``Krea2/model.safetensors`` therefore follows a unique installed
    ``KR2/model.safetensors`` after the user reorganizes model folders.
    """

    mode = _normalize_detail_mode(detail_mode)
    source = str(refine_model_source or "source").strip().lower()
    resolved = {
        "refine_checkpoint": str(refine_checkpoint or "").strip(),
        "refine_diffusion_model": str(refine_diffusion_model or "").strip(),
        "sam3_checkpoint": str(sam3_checkpoint or "").strip(),
        "lotus_model": str(lotus_model or "").strip(),
        "lotus_vae": str(lotus_vae or "").strip(),
        "depth_controlnet": str(depth_controlnet or "").strip(),
    }
    if mode == "polish":
        return resolved

    if source == "checkpoint":
        resolved["refine_checkpoint"] = _resolve_optional_catalog_name(
            refine_checkpoint,
            _refine_checkpoint_options(),
            label="refinement checkpoint",
            strict=strict,
        )
    elif source == "diffusion":
        resolved["refine_diffusion_model"] = _resolve_optional_catalog_name(
            refine_diffusion_model,
            _refine_diffusion_options(),
            label="refinement diffusion model",
            strict=strict,
        )

    if mode == "object_fix":
        resolved["lotus_model"] = _resolve_optional_catalog_name(
            lotus_model,
            _lotus_model_options(),
            label="Lotus model",
            strict=False,
        )
        resolved["lotus_vae"] = _resolve_optional_catalog_name(
            lotus_vae,
            _lotus_vae_options(),
            label="Lotus VAE",
            strict=False,
        )
        resolved["depth_controlnet"] = _resolve_optional_catalog_name(
            depth_controlnet,
            _depth_controlnet_options(),
            label="depth ControlNet",
            strict=False,
        )
        resolved["sam3_checkpoint"] = _resolve_optional_catalog_name(
            sam3_checkpoint,
            _checkpoint_options(),
            label="SAM3 checkpoint",
            strict=strict,
        )
    return resolved


def _normalize_detail_mode(value: Any) -> str:
    mode = str(value)
    if mode not in PIPELINE_MODES:
        supported = ", ".join(PIPELINE_MODES)
        raise ValueError(
            f"Unsupported Image Refiner mode {value!r}; choose one of: {supported}."
        )
    return mode


def _normalize_refine_source(value: Any) -> str:
    source = str(value or "").strip().lower()
    return source if source in REFINE_MODEL_SOURCES else "source"


def _normalize_sampling_source(value: Any) -> str:
    source = str(value or "").strip().lower()
    return source if source in SAMPLING_SOURCES else "auto"


def _sampler_studio_module():
    """Import the sibling component in both ComfyUI and direct-test layouts."""

    if __package__ and "." in __package__:
        try:
            return importlib.import_module("..SamplerStudio", package=__package__)
        except (ImportError, ValueError):
            pass
    return importlib.import_module("features.SamplerStudio")


def _resolve_sampling_settings(
    *,
    model: Any,
    refinement_label: Any,
    sampling_source: Any,
    steps: Any,
    cfg: Any,
    sampler_name: Any,
    scheduler: Any,
    denoise: Any,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Resolve a model-aware refinement recipe while keeping local edit strength.

    AUTO is intentionally limited to the upstream SOURCE model.  A separately
    loaded refinement model may not match the incoming conditioning or VAE, so
    its sampling recipe remains explicitly local.  Missing, ambiguous, or
    unavailable Sampler Studio data also fails closed to the visible controls.
    """

    local = {
        "steps": int(steps),
        "cfg": float(cfg),
        "sampler_name": str(sampler_name),
        "scheduler": str(scheduler),
        "denoise": float(denoise),
    }
    source = _normalize_sampling_source(sampling_source)
    metadata = {
        "source": "manual",
        "profile": "Local recipe",
        "reason": "MANUAL uses the Image Refiner values",
        "status": "manual",
        "settings": dict(local),
    }
    if source != "auto":
        return local, metadata
    if str(refinement_label or "source") != "source":
        metadata.update(
            source="local_fallback",
            reason="AUTO is available only when the upstream SOURCE model is used",
            status="refinement_override",
        )
        return local, metadata

    try:
        effective = _sampler_studio_module().resolve_effective_settings_for_model(
            model,
            steps=local["steps"],
            cfg=local["cfg"],
            sampler_name=local["sampler_name"],
            scheduler=local["scheduler"],
            # The resolver needs a complete valid recipe, but Detailer keeps
            # this local img2img strength even when a T2I profile is matched.
            denoise=local["denoise"],
            preview_enabled=False,
        )
    except (ImportError, RuntimeError, TypeError, ValueError, AttributeError) as error:
        metadata.update(
            source="local_fallback",
            reason=f"Sampler Studio AUTO unavailable ({type(error).__name__})",
            status="unavailable",
        )
        return local, metadata

    if not isinstance(effective, dict) or effective.get("status") == "fallback":
        metadata.update(
            source="local_fallback",
            reason=str(
                effective.get("reason", "AUTO found no reliable model recipe")
                if isinstance(effective, dict)
                else "AUTO returned no usable model recipe"
            ),
            status="fallback",
        )
        return local, metadata

    inherited = dict(local)
    for name in ("steps", "cfg", "sampler_name", "scheduler"):
        inherited[name] = effective[name]
    # Never import the Sampler Studio T2I denoise (normally 1.0).  Every
    # detailer mode is img2img, so the visible local denoise remains the edit
    # strength for both full-frame and masked refinement.
    inherited["denoise"] = local["denoise"]
    metadata.update(
        source="sampler_studio",
        profile=str(effective.get("profile") or "Sampler Studio AUTO"),
        reason=str(effective.get("reason") or "Matched the upstream model"),
        status=str(effective.get("status") or "matched"),
        settings=dict(inherited),
    )
    return inherited, metadata


def _runtime_model_family(model: Any, refinement_label: Any = "source") -> str:
    """Best-effort family name used only to guard architecture-specific CNs."""

    label = str(refinement_label or "source")
    if label != "source":
        return label
    inner_model = getattr(model, "model", None)
    model_config = getattr(inner_model, "model_config", None)
    if model_config is not None:
        return type(model_config).__name__
    if inner_model is not None:
        return type(inner_model).__name__
    return type(model).__name__ if model is not None else "Unknown"


def _depth_guidance_decision(
    *,
    model: Any,
    refinement_label: Any,
    lotus_model: Any,
    lotus_vae: Any,
    depth_controlnet: Any,
) -> tuple[bool, str]:
    """Enable a depth ControlNet only when its model family is provably safe."""

    lotus_name = str(lotus_model or "").strip()
    vae_name = str(lotus_vae or "").strip()
    control_name = str(depth_controlnet or "").strip()
    if (
        not lotus_name
        or lotus_name == MISSING_LOTUS_MODEL
        or not vae_name
        or vae_name == MISSING_LOTUS_VAE
        or not control_name
        or control_name == MISSING_DEPTH_CONTROLNET
    ):
        return False, "Depth lock unavailable; using source-latent mask repair"
    if lotus_name not in _lotus_model_options():
        return False, "Selected Lotus-D model is not installed; using source-latent mask repair"
    if vae_name not in _lotus_vae_options():
        return False, "Selected Lotus VAE is not installed; using source-latent mask repair"
    if control_name not in _depth_controlnet_options():
        return False, "Selected depth ControlNet is not installed; using source-latent mask repair"
    compatibility_error = _lotus_model_compatibility_error(lotus_name)
    if compatibility_error:
        return False, f"Depth lock disabled ({compatibility_error})"
    if not _runtime_nodes_available(
        "UNETLoader",
        "VAELoader",
        "VAEEncode",
        "VAEDecode",
        "LotusConditioning",
        "DisableNoise",
        "KSamplerSelect",
        "BasicGuider",
        "BasicScheduler",
        "SetFirstSigma",
        "SamplerCustomAdvanced",
        "ImageInvert",
        "ControlNetLoader",
        "ControlNetApplyAdvanced",
    ):
        return False, "Depth lock nodes unavailable; using source-latent mask repair"

    control_probe = _catalog_basename(control_name)
    family_probe = _runtime_model_family(model, refinement_label).casefold()
    if "sdxl" in control_probe or "xl_depth" in control_probe or "depth_full" in control_probe:
        compatible = any(token in family_probe for token in ("sdxl", "pony", "illustrious"))
        required = "SDXL"
    elif "sd15" in control_probe or "sd1.5" in control_probe or "control_v11" in control_probe:
        compatible = "sd15" in family_probe
        required = "SD 1.5"
    elif "flux" in control_probe:
        # A filename alone cannot distinguish Flux.1 ControlNets from newer,
        # incompatible Flux-family architectures (for example Flux2). Keep the
        # optional depth graph out until ComfyUI exposes a reliable compatibility
        # contract for the loaded model and ControlNet pair.
        return False, "Flux depth ControlNet compatibility is unverified; using source-latent mask repair"
    else:
        return False, "Unknown depth ControlNet family; using source-latent mask repair"

    if not compatible:
        return (
            False,
            f"{required} depth ControlNet is incompatible with "
            f"{_runtime_model_family(model, refinement_label)}; using source-latent mask repair",
        )
    return True, f"Compatible {required} Lotus depth lock enabled"


def _parse_targets(value: Any) -> list[str]:
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except (TypeError, ValueError, json.JSONDecodeError):
            value = [part.strip() for part in value.split(",")]
    if not isinstance(value, (list, tuple, set)):
        value = ["FACE"]
    selected = {
        str(item).strip().upper()
        for item in value
        if str(item).strip().upper() in {"ALL", *TARGET_ORDER}
    }
    if not selected:
        selected = {"FACE"}
    if "ALL" in selected:
        return ["ALL"]
    return [name for name in TARGET_ORDER if name in selected]


def _compile_target_prompt(targets_json: Any, custom_target: str = "") -> tuple[str, list[str]]:
    targets = _parse_targets(targets_json)
    prompts = list(ALL_PROMPTS) if targets == ["ALL"] else [
        TARGET_PROMPTS[name] for name in targets if name in TARGET_PROMPTS
    ]
    custom = str(custom_target or "").strip()
    if "CUSTOM" in targets and custom:
        prompts.extend(part.strip() for part in custom.split(",") if part.strip())
    if not prompts:
        prompts = [TARGET_PROMPTS["FACE"]]
        targets = ["FACE"]
    return ", ".join(dict.fromkeys(prompts)), targets


def _status_payload(
    *,
    status: str,
    actual_seed: int,
    seed_source: str,
    region_count: int,
    processed: int,
    skipped: int,
    targets: list[str],
    mode: str,
    message: str,
    batch_size: int = 1,
    checkpoint: str = "",
    sampling: dict[str, Any] | None = None,
    effect: dict[str, Any] | None = None,
) -> dict[str, list[dict[str, Any]]]:
    sampling = sampling if isinstance(sampling, dict) else {}
    entry = {
        "status": status,
        "actual_seed": int(actual_seed),
        "seed_source": "linked" if str(seed_source).lower() == "linked" else "local",
        "region_count": int(region_count),
        "processed": int(processed),
        "skipped": int(skipped),
        "targets": list(targets),
        "mode": mode,
        "message": message,
        "batch_size": max(1, int(batch_size)),
        "checkpoint": checkpoint,
        "sampling_profile": str(sampling.get("profile") or ""),
        "sampling_reason": str(sampling.get("reason") or ""),
        "sampling_source": str(sampling.get("source") or ""),
        "sampling_status": str(sampling.get("status") or ""),
        "sampling_settings": dict(sampling.get("settings") or {}),
    }
    if isinstance(effect, dict):
        entry.update(effect)
    return {
        "image_refiner_status": [entry]
    }


def _active_region_masks(detected_masks: Any, max_regions: int) -> list[Any]:
    masks = as_mask_batch(detected_masks)
    active = [mask.unsqueeze(0) for mask in masks if bool((mask > 0).any().item())]
    return active[: max(1, int(max_regions))]


def _aligned_detection_mask_batch(
    detected_masks: Any,
    image_batch: int,
    max_regions: int,
) -> tuple[Any, int, int]:
    """Return one frame-aligned mask per source image.

    SAM3's ``individual_masks`` output intentionally flattens every detected
    object across the image batch, so it cannot retain which source frame an
    object belongs to.  The expansion therefore requests individual masks only
    for a singleton IMAGE.  For a real image batch SAM3 returns one union mask
    per frame and this helper preserves that BHW ordering.  A singleton mask
    supplied directly to the internal finalizer is a normal Comfy broadcast;
    any other batch mismatch is rejected before sampling or compositing.
    """

    batch_size = int(image_batch)
    if batch_size < 1:
        raise ValueError("Image Refiner requires a non-empty IMAGE batch.")
    masks = as_mask_batch(detected_masks)
    if batch_size == 1:
        active = _active_region_masks(masks, max_regions)
        if not active:
            return masks.new_zeros((1, *masks.shape[-2:])), 0, 0
        return union_masks(active), len(active), 1

    if int(masks.shape[0]) == 1:
        masks = masks.expand(batch_size, -1, -1)
    elif int(masks.shape[0]) != batch_size:
        raise ValueError(
            "The detection mask batch must match the image batch or be one."
        )
    active_frames = (masks > 0).flatten(1).any(dim=1)
    active_count = int(active_frames.sum().item())
    return masks, active_count, active_count


def _aligned_optional_image_batch(image: Any, image_batch: int, label: str) -> Any:
    """Broadcast a singleton optional IMAGE or require exact batch ownership."""

    if getattr(image, "ndim", None) != 4:
        raise ValueError(f"{label} must be an IMAGE tensor.")
    batch_size = int(image_batch)
    source_batch = int(image.shape[0])
    if source_batch == 1 and batch_size > 1:
        return image.expand(batch_size, -1, -1, -1)
    if source_batch != batch_size:
        raise ValueError(f"{label} batch must match the image batch or be one.")
    return image


def _box_blur(tensor: Any, radius: int) -> Any:
    """Apply a shape-preserving box blur to a channels-first tensor."""

    radius = max(0, int(radius))
    if radius == 0:
        return tensor
    height, width = (int(tensor.shape[-2]), int(tensor.shape[-1]))
    padding_mode = "reflect" if height > radius and width > radius else "replicate"
    padded = torch_functional.pad(
        tensor,
        (radius, radius, radius, radius),
        mode=padding_mode,
    )
    kernel = radius * 2 + 1
    return torch_functional.avg_pool2d(padded, kernel_size=kernel, stride=1)


def _luminance(channels_first: Any) -> Any:
    """Return one perceptual-lightness channel without changing device."""

    channels = int(channels_first.shape[1])
    if channels >= 3:
        return (
            channels_first[:, 0:1] * 0.2126
            + channels_first[:, 1:2] * 0.7152
            + channels_first[:, 2:3] * 0.0722
        )
    return channels_first.mean(dim=1, keepdim=True)


def _add_luminance_delta(channels_first: Any, delta: Any) -> Any:
    """Add achromatic detail while retaining the source chroma and alpha."""

    output = channels_first.clone()
    color_channels = min(3, int(output.shape[1]))
    output[:, :color_channels] = output[:, :color_channels] + delta
    return output.clamp(0.0, 1.0)


def _tone_protection(luma: Any) -> Any:
    """Reduce sharpening near clipping while retaining some endpoint detail."""

    distance = ((luma - 0.5).abs() / 0.5).clamp(0.0, 1.0)
    return 0.28 + 0.72 * (1.0 - distance.square())


def _polish_image(image: Any, strength: float) -> Any:
    """Apply source-safe multi-scale luminance polish without redraw.

    The previous implementation sharpened every RGB channel with one 3x3 box
    blur.  This version separates fine and medium detail, keeps the source
    chroma, suppresses flat-area amplification, protects highlights/shadows,
    and softly limits halos. It is not a denoiser.
    """

    amount = max(0.0, min(2.0, float(strength)))
    if amount <= 0.0:
        return image.clone()
    source = image.float().movedim(-1, 1)
    luma = _luminance(source)
    soft_fine = _box_blur(luma, 1)
    soft_medium = _box_blur(luma, 4)
    fine = luma - soft_fine
    medium = soft_fine - soft_medium

    activity = _box_blur(fine.abs(), 1)
    texture_gate = 0.22 + 0.78 * (activity * 72.0).clamp(0.0, 1.0)
    raw_delta = (fine * 0.72 + medium * 0.42) * amount
    raw_delta = raw_delta * texture_gate * _tone_protection(luma)

    # About 7/255 at the new default (0.55), with a soft rather than hard edge
    # so a high setting remains useful without producing obvious white rims.
    limit = 0.015 + 0.025 * min(amount, 1.0) + 0.020 * max(amount - 1.0, 0.0)
    delta = torch.tanh(raw_delta / max(limit, 1e-6)) * limit
    polished = _add_luminance_delta(source, delta)
    return polished.movedim(1, -1).to(dtype=image.dtype)


def _gradient_components(image: Any) -> tuple[Any, Any]:
    horizontal = torch_functional.pad(image[..., 1:] - image[..., :-1], (0, 1, 0, 0))
    vertical = torch_functional.pad(image[..., 1:, :] - image[..., :-1, :], (0, 0, 0, 1))
    return horizontal, vertical


def _additional_detail(candidate_band: Any, source_band: Any) -> Any:
    """Keep only newly added/reinforced detail, never candidate blur."""

    source_magnitude = source_band.abs()
    candidate_magnitude = candidate_band.abs()
    same_direction = candidate_band * source_band >= 0.0
    reinforced = candidate_band.sign() * (candidate_magnitude - source_magnitude).clamp_min(0.0)
    # Where the source already has a meaningful band, an opposite-sign
    # candidate usually means a shifted edge or redraw. In genuinely smooth
    # source areas the candidate may propose new fine texture.
    existing = source_magnitude > (0.75 / 255.0)
    return torch.where(existing, torch.where(same_direction, reinforced, 0.0), candidate_band)


def _aggregate_fusion_metrics(
    rows: list[dict[str, float]],
    *,
    total_rows: int | None = None,
) -> dict[str, float]:
    """Average row diagnostics without allowing one row to drive another.

    ``total_rows`` may exceed ``len(rows)`` when unsafe rows took a fallback.
    Missing fallback diagnostics intentionally contribute zero so the returned
    transfer metrics describe the whole output batch rather than only the
    successful subset.
    """

    denominator = max(1, int(total_rows if total_rows is not None else len(rows)))
    keys = {key for row in rows for key, value in row.items() if isinstance(value, (int, float))}
    aggregated: dict[str, float] = {}
    for key in keys:
        value = sum(float(row.get(key, 0.0)) for row in rows) / denominator
        aggregated[key] = round(value, 2 if key.endswith("_percent") else 3)
    return aggregated


def _fuse_generated_detail(
    source_image: Any,
    candidate_image: Any,
    detail_strength: float,
    structure_lock: float,
) -> tuple[Any, dict[str, float]]:
    """Transfer generated detail while retaining source tone, color and shape.

    A full img2img result is useful as a *detail proposal*, but returning it
    directly lets low-frequency color and composition drift.  This fusion keeps
    the source pixels as the base and accepts only candidate fine/mid-frequency
    luminance changes in areas whose low-frequency structure still agrees.
    """

    if getattr(source_image, "ndim", None) != 4 or getattr(candidate_image, "ndim", None) != 4:
        raise ValueError("Generated detail fusion expects IMAGE tensors.")
    if tuple(source_image.shape) != tuple(candidate_image.shape):
        raise ValueError("Generated candidate shape does not match the source image.")
    batch_size = int(source_image.shape[0])
    if batch_size < 1:
        raise ValueError("Generated detail fusion requires a non-empty IMAGE batch.")
    if batch_size > 1:
        fused_rows: list[Any] = []
        row_metrics: list[dict[str, float]] = []
        for index in range(batch_size):
            fused, diagnostics = _fuse_generated_detail(
                source_image[index:index + 1],
                candidate_image[index:index + 1],
                detail_strength,
                structure_lock,
            )
            fused_rows.append(fused)
            row_metrics.append(diagnostics)
        return torch.cat(fused_rows, dim=0), _aggregate_fusion_metrics(
            row_metrics,
            total_rows=batch_size,
        )

    gain = max(0.0, min(2.0, float(detail_strength)))
    lock = max(0.0, min(1.0, float(structure_lock)))
    source = source_image.float().movedim(-1, 1)
    candidate = candidate_image.float().movedim(-1, 1)
    source_luma = _luminance(source)
    candidate_luma = _luminance(candidate)

    source_fine_base = _box_blur(source_luma, 1)
    candidate_fine_base = _box_blur(candidate_luma, 1)
    source_low = _box_blur(source_luma, 4)
    candidate_low = _box_blur(candidate_luma, 4)
    source_fine = source_luma - source_fine_base
    candidate_fine = candidate_luma - candidate_fine_base
    source_medium = source_fine_base - source_low
    candidate_medium = candidate_fine_base - candidate_low
    safe_addition = _additional_detail(candidate_fine, source_fine)
    safe_addition = safe_addition + _additional_detail(candidate_medium, source_medium) * 0.55
    high_residual = (candidate_fine - source_fine)
    high_residual = high_residual + (candidate_medium - source_medium) * 0.55
    source_activity = _box_blur(
        source_fine.abs() + source_medium.abs() * 0.55,
        1,
    )
    candidate_activity = _box_blur(
        candidate_fine.abs() + candidate_medium.abs() * 0.55,
        1,
    )
    source_activity_mean = float(source_activity.mean().item())
    candidate_activity_mean = float(candidate_activity.mean().item())
    low_drift = (candidate_low - source_low).abs()
    drift_mean = float(low_drift.mean().item())
    if (
        source_activity_mean > 1e-6
        and candidate_activity_mean < source_activity_mean * 0.97
    ):
        return source_image.clone(), {
            "candidate_drift_mean_8bit": round(drift_mean * 255.0, 3),
            "detail_gate_percent": 0.0,
            "detail_transfer_mean_8bit": 0.0,
        }
    # The v5 fusion required candidate detail to be both stronger and aligned,
    # then multiplied that result by another hard activity-advantage gate. On a
    # real Krea2 Visible run this discarded nearly all of a valid candidate:
    # 14.346/255 candidate drift became only 0.386/255 transferred detail.
    # Keep reinforced/new detail as the safest base, but also admit a limited
    # high-band residual when the candidate has not locally lost texture.
    activity_epsilon = 1.0 / 255.0
    activity_ratio = (
        (candidate_activity + activity_epsilon)
        / (source_activity + activity_epsilon)
    )
    addition_confidence = 0.35 + 0.65 * (
        (activity_ratio - 0.75) / 0.50
    ).clamp(0.0, 1.0)
    residual_confidence = (
        (activity_ratio - 0.88) / 0.24
    ).clamp(0.0, 1.0)
    residual_mix = 0.25 + 0.75 * (1.0 - lock)
    residual_novelty = high_residual - safe_addition
    innovation = (
        safe_addition * addition_confidence
        + residual_novelty * residual_confidence * residual_mix
    )

    catastrophic_limit = 0.20 - 0.08 * lock
    if drift_mean > catastrophic_limit:
        raise ValueError(
            f"Generated candidate drifted too far from the source ({drift_mean * 255.0:.2f}/255)"
        )

    # Low frequencies are never copied into the result, so agreement can be
    # less punitive than the original v5 gate while the catastrophic-drift
    # rejection and per-pixel soft limit continue to protect composition.
    tolerance = 0.055 + 0.180 * (1.0 - lock)
    agreement = torch.exp(-low_drift / max(tolerance, 1e-6))

    source_x, source_y = _gradient_components(source_fine_base)
    candidate_x, candidate_y = _gradient_components(candidate_fine_base)
    source_magnitude = torch.sqrt(source_x.square() + source_y.square() + 1e-8)
    candidate_magnitude = torch.sqrt(candidate_x.square() + candidate_y.square() + 1e-8)
    cosine = (
        (source_x * candidate_x + source_y * candidate_y)
        / (source_magnitude * candidate_magnitude).clamp_min(1e-6)
    ).clamp(-1.0, 1.0)
    edge_alignment = ((cosine + 1.0) * 0.5).clamp(0.0, 1.0)
    edge_alignment = torch.where(
        source_magnitude > 0.008,
        0.20 + 0.80 * edge_alignment,
        torch.ones_like(edge_alignment),
    )
    gate = agreement * edge_alignment * _tone_protection(source_luma)

    raw_delta = innovation * gain * gate
    limit = 0.018 + 0.045 * (1.0 - lock) + 0.035 * min(gain, 1.0)
    delta = torch.tanh(raw_delta / max(limit, 1e-6)) * limit
    fused = _add_luminance_delta(source, delta)
    result = fused.movedim(1, -1).to(dtype=source_image.dtype)
    diagnostics = {
        "candidate_drift_mean_8bit": round(drift_mean * 255.0, 3),
        "candidate_source_activity_ratio": round(
            candidate_activity_mean / max(source_activity_mean, 1e-8),
            3,
        ),
        "detail_confidence_mean": round(
            float((addition_confidence * gate).mean().item()),
            3,
        ),
        "detail_gate_percent": round(
            float(
                (
                    (innovation.abs() > (0.25 / 255.0))
                    & (gate > 0.25)
                ).float().mean().item()
                * 100.0
            ),
            2,
        ),
        "detail_innovation_mean_8bit": round(
            float(innovation.abs().mean().item() * 255.0),
            3,
        ),
        "detail_transfer_mean_8bit": round(float(delta.abs().mean().item() * 255.0), 3),
    }
    return result, diagnostics


def _effect_metrics(source: Any, result: Any) -> dict[str, float]:
    """Summarize the visible pixel delta without retaining another image tensor."""

    try:
        if getattr(source, "shape", None) != getattr(result, "shape", None):
            return {}
        delta = (result.float() - source.float()).abs()
        pixel_delta = delta.amax(dim=-1)
        return {
            "effect_mean_8bit": round(float(delta.mean().item() * 255.0), 3),
            "effect_changed_percent": round(
                float((pixel_delta > (1.0 / 255.0)).float().mean().item() * 100.0),
                2,
            ),
        }
    except Exception:
        return {}


def _refiner_image_batch_is_usable(
    image: Any,
    reference: Any,
    *,
    black_epsilon: float = 1.0e-6,
) -> bool:
    """Apply the source-safe image guard independently to every batch item.

    The shared guard deliberately accepts singleton edited tensors for generic
    compositing.  A sampler result inside Image Refiner has a stricter
    contract: it must preserve the exact source batch and no visible source
    row may turn entirely black merely because another row remains valid.
    """

    if not image_is_usable(image, reference, require_same_shape=True):
        return False
    try:
        epsilon = max(0.0, float(black_epsilon))
        source_rows = reference.detach().abs().reshape(int(reference.shape[0]), -1)
        output_rows = image.detach().abs().reshape(int(image.shape[0]), -1)
        source_visible = source_rows.amax(dim=1) > epsilon * 8.0
        output_black = output_rows.amax(dim=1) <= epsilon
        return not bool((source_visible & output_black).any().item())
    except Exception:
        return False


def _has_exact_image_batch_shape(image: Any, reference: Any) -> bool:
    """Check sampler tensor ownership without globally judging row pixels."""

    return bool(
        torch.is_tensor(image)
        and torch.is_tensor(reference)
        and image.ndim == 4
        and reference.ndim == 4
        and tuple(image.shape) == tuple(reference.shape)
        and all(int(dimension) > 0 for dimension in image.shape)
    )


def _guided_fallback_strength(detail_strength: Any) -> float:
    return max(
        0.35,
        min(0.75, 0.30 + max(0.0, min(2.0, float(detail_strength))) * 0.35),
    )


def _safe_polish_row(source_row: Any, strength: float) -> tuple[Any, bool]:
    """Polish one row, retaining that source row if fallback itself fails."""

    try:
        polished = _polish_image(source_row, strength)
        if not _refiner_image_batch_is_usable(polished, source_row):
            raise ValueError("Polish fallback returned invalid pixels")
        return polished, True
    except Exception:
        return source_row.clone(), False


def _polish_batch_rows(image: Any, strength: float) -> tuple[Any, Any, int, int]:
    """Apply deterministic fallback independently so one bad row is contained."""

    outputs: list[Any] = []
    masks: list[Any] = []
    polished_count = 0
    source_count = 0
    height, width = int(image.shape[1]), int(image.shape[2])
    for index in range(int(image.shape[0])):
        source_row = image[index:index + 1]
        output_row, polished = _safe_polish_row(source_row, strength)
        outputs.append(output_row)
        masks.append(
            image.new_ones((1, height, width))
            if polished
            else image.new_zeros((1, height, width))
        )
        polished_count += int(polished)
        source_count += int(not polished)
    return (
        torch.cat(outputs, dim=0),
        torch.cat(masks, dim=0),
        polished_count,
        source_count,
    )


def _fuse_guided_detail_rows(
    source_image: Any,
    candidate_image: Any,
    detail_strength: float,
    structure_lock: float,
) -> tuple[Any, Any, dict[str, float], dict[str, int]]:
    """Fuse and validate each generated row without cross-row coupling."""

    if not _has_exact_image_batch_shape(candidate_image, source_image):
        raise ValueError("Generated candidate shape does not match the source image.")
    batch_size = int(source_image.shape[0])
    height, width = int(source_image.shape[1]), int(source_image.shape[2])
    fallback_strength = _guided_fallback_strength(detail_strength)
    outputs: list[Any] = []
    masks: list[Any] = []
    safe_metrics: list[dict[str, float]] = []
    safe_count = 0
    fallback_count = 0
    source_count = 0

    for index in range(batch_size):
        source_row = source_image[index:index + 1]
        candidate_row = candidate_image[index:index + 1]
        fused_row = None
        try:
            if not _refiner_image_batch_is_usable(candidate_row, source_row):
                raise ValueError("Generated candidate row returned invalid pixels")
            fused_row, diagnostics = _fuse_generated_detail(
                source_row,
                candidate_row,
                detail_strength,
                structure_lock,
            )
            if not _refiner_image_batch_is_usable(fused_row, source_row):
                raise ValueError("Generated detail row returned invalid pixels")
            if (
                float(detail_strength) > 0.0
                and float(diagnostics.get("detail_transfer_mean_8bit", 0.0)) < 0.02
            ):
                raise ValueError("Generated row contained no safe transferable detail")
            safe_metrics.append(diagnostics)
        except Exception:
            fused_row, row_processed = _safe_polish_row(source_row, fallback_strength)
            fallback_count += int(row_processed)
            source_count += int(not row_processed)
        else:
            row_processed = True
            safe_count += 1

        outputs.append(fused_row)
        masks.append(
            source_image.new_ones((1, height, width))
            if row_processed
            else source_image.new_zeros((1, height, width))
        )

    metrics = _aggregate_fusion_metrics(safe_metrics, total_rows=batch_size)
    counts = {
        "safe": safe_count,
        "fallback": fallback_count,
        "source": source_count,
        "total": batch_size,
    }
    return torch.cat(outputs, dim=0), torch.cat(masks, dim=0), metrics, counts


def _apply_depth_control(
    *,
    positive: Any,
    negative: Any,
    control_net: Any,
    guide: Any,
    strength: float,
    start_percent: float,
    end_percent: float,
    vae: Any,
) -> tuple[Any, Any]:
    core_nodes = importlib.import_module("nodes")
    start = max(0.0, min(1.0, float(start_percent)))
    end = max(start, min(1.0, float(end_percent)))
    return core_nodes.ControlNetApplyAdvanced().apply_controlnet(
        positive,
        negative,
        control_net,
        guide,
        max(0.0, float(strength)),
        start,
        end,
        vae=vae,
    )


def _lotus_guide_output(graph: Any, image: Any, model_name: str, vae_name: str) -> Any:
    """Build ComfyUI's official one-step native Lotus-D depth graph."""

    lotus_model = graph.node(
        "UNETLoader",
        id="lotus_model_loader",
        unet_name=model_name,
        weight_dtype="default",
    )
    lotus_vae = graph.node("VAELoader", id="lotus_vae_loader", vae_name=vae_name)
    latent = graph.node("VAEEncode", id="lotus_encode", pixels=image, vae=lotus_vae.out(0))
    conditioning = graph.node("LotusConditioning", id="lotus_conditioning")
    noise = graph.node("DisableNoise", id="lotus_disable_noise")
    sampler = graph.node("KSamplerSelect", id="lotus_sampler", sampler_name="euler")
    guider = graph.node(
        "BasicGuider",
        id="lotus_guider",
        model=lotus_model.out(0),
        conditioning=conditioning.out(0),
    )
    sigmas = graph.node(
        "BasicScheduler",
        id="lotus_scheduler",
        model=lotus_model.out(0),
        scheduler="normal",
        steps=1,
        denoise=1.0,
    )
    first_sigma = graph.node(
        "SetFirstSigma",
        id="lotus_first_sigma",
        sigmas=sigmas.out(0),
        sigma=999.0000000000002,
    )
    sampled = graph.node(
        "SamplerCustomAdvanced",
        id="lotus_sample",
        noise=noise.out(0),
        guider=guider.out(0),
        sampler=sampler.out(0),
        sigmas=first_sigma.out(0),
        latent_image=latent.out(0),
    )
    decoded = graph.node(
        "VAEDecode",
        id="lotus_decode",
        samples=sampled.out(0),
        vae=lotus_vae.out(0),
    )
    inverted = graph.node("ImageInvert", id="lotus_invert", image=decoded.out(0))
    return inverted.out(0)


def _run_inpaint_sample(
    *,
    prepared: Any,
    model: Any,
    positive: Any,
    negative: Any,
    vae: Any,
    seed: int,
    steps: int,
    cfg: float,
    sampler_name: str,
    scheduler: str,
    denoise: float,
    preview: bool,
) -> Any:
    core_nodes = importlib.import_module("nodes")
    # Image Refiner refines existing pixels; it is not a hole-filling
    # inpaint node.  ComfyUI's VAEEncodeForInpaint deliberately replaces the
    # masked pixels with 50% gray before encoding.  With detailer-strength
    # denoise values that gray can survive sampling and then be composited
    # back into the source image.  Preserve the source latent and restrict
    # sampling with a latent noise mask instead.
    latent = core_nodes.VAEEncode().encode(vae, prepared.image)[0]
    latent = core_nodes.SetLatentNoiseMask().set_mask(latent, prepared.mask)[0]
    if bool(preview):
        sampled = core_nodes.KSampler().sample(
            model,
            int(seed),
            int(steps),
            float(cfg),
            sampler_name,
            scheduler,
            positive,
            negative,
            latent,
            denoise=float(denoise),
        )[0]
    else:
        sampled = _sample_latent_without_preview(
            model=model,
            seed=int(seed),
            steps=int(steps),
            cfg=float(cfg),
            sampler_name=sampler_name,
            scheduler=scheduler,
            positive=positive,
            negative=negative,
            latent=latent,
            denoise=float(denoise),
        )
    return core_nodes.VAEDecode().decode(vae, sampled)[0]


def _sample_latent_without_preview(
    *,
    model: Any,
    seed: int,
    steps: int,
    cfg: float,
    sampler_name: str,
    scheduler: str,
    positive: Any,
    negative: Any,
    latent: Any,
    denoise: float,
) -> Any:
    """Sample one latent while preserving progress but emitting no preview bytes.

    ComfyUI's native ``nodes.common_ksampler`` always installs
    ``latent_preview.prepare_callback``.  That callback is responsible for the
    intermediate JPEG/PNG frames shown on the canvas. PREVIEW OFF needs the
    same sampling semantics and progress reporting without
    mutating ComfyUI's process-wide preview setting, so this is a deliberately
    local equivalent of ``common_ksampler`` with a progress-only callback.
    """

    core_sample = importlib.import_module("comfy.sample")
    comfy_utils = importlib.import_module("comfy.utils")

    latent_image = latent["samples"]
    latent_image = core_sample.fix_empty_latent_channels(
        model,
        latent_image,
        latent.get("downscale_ratio_spacial", None),
        latent.get("downscale_ratio_temporal", None),
    )
    batch_inds = latent.get("batch_index", None)
    noise = core_sample.prepare_noise(latent_image, int(seed), batch_inds)
    noise_mask = latent.get("noise_mask", None)

    progress = comfy_utils.ProgressBar(int(steps))

    def progress_only_callback(step, _x0, _x, total_steps):
        progress.update_absolute(step + 1, total_steps, None)

    samples = core_sample.sample(
        model,
        noise,
        int(steps),
        float(cfg),
        sampler_name,
        scheduler,
        positive,
        negative,
        latent_image,
        denoise=float(denoise),
        disable_noise=False,
        start_step=None,
        last_step=None,
        force_full_denoise=False,
        noise_mask=noise_mask,
        callback=progress_only_callback,
        disable_pbar=not comfy_utils.PROGRESS_BAR_ENABLED,
        seed=int(seed),
    )
    output = latent.copy()
    output.pop("downscale_ratio_spacial", None)
    output.pop("downscale_ratio_temporal", None)
    output["samples"] = samples
    return output


def _run_full_sample(
    *,
    image: Any,
    model: Any,
    positive: Any,
    negative: Any,
    vae: Any,
    seed: int,
    steps: int,
    cfg: float,
    sampler_name: str,
    scheduler: str,
    denoise: float,
    preview: bool,
) -> Any:
    """Run one ordinary full-frame img2img pass without a detector."""

    core_nodes = importlib.import_module("nodes")
    latent = core_nodes.VAEEncode().encode(vae, image)[0]
    if bool(preview):
        sampled = core_nodes.KSampler().sample(
            model,
            int(seed),
            int(steps),
            float(cfg),
            sampler_name,
            scheduler,
            positive,
            negative,
            latent,
            denoise=float(denoise),
        )[0]
    else:
        sampled = _sample_latent_without_preview(
            model=model,
            seed=int(seed),
            steps=int(steps),
            cfg=float(cfg),
            sampler_name=sampler_name,
            scheduler=scheduler,
            positive=positive,
            negative=negative,
            latent=latent,
            denoise=float(denoise),
        )
    return core_nodes.VAEDecode().decode(vae, sampled)[0]


def _refinement_model_output(
    graph: Any,
    source_model: Any,
    refine_model_source: Any,
    refine_checkpoint: Any,
    refine_diffusion_model: Any,
    refine_weight_dtype: Any,
) -> tuple[Any, str]:
    """Resolve the detailer-local MODEL while retaining native Comfy loaders.

    Only the MODEL is replaced.  Positive/negative conditioning and the VAE
    remain the node inputs, so users should choose a compatible checkpoint or
    diffusion model.  Runtime incompatibility is contained by the finalizer's
    source-preserving fail-safe instead of replacing the image with corrupt
    pixels.
    """

    source = _normalize_refine_source(refine_model_source)
    if source == "source":
        return source_model, "source"
    if source == "checkpoint":
        checkpoint = str(refine_checkpoint or "").strip()
        if not checkpoint or checkpoint in {MISSING_CHECKPOINT, NO_REFINE_CHECKPOINT}:
            raise ValueError("Choose an installed refinement checkpoint or use SOURCE.")
        loaded = graph.node(
            "CheckpointLoaderSimple",
            id="refinement_checkpoint_loader",
            ckpt_name=checkpoint,
        )
        return loaded.out(0), f"checkpoint:{checkpoint}"

    diffusion = str(refine_diffusion_model or "").strip()
    if not diffusion or diffusion == NO_REFINE_DIFFUSION:
        raise ValueError("Choose an installed refinement diffusion model or use SOURCE.")
    dtype = str(refine_weight_dtype or "default").strip()
    if dtype not in REFINE_WEIGHT_DTYPES:
        dtype = "default"
    loaded = graph.node(
        "UNETLoader",
        id="refinement_diffusion_loader",
        unet_name=diffusion,
        weight_dtype=dtype,
    )
    return loaded.out(0), f"diffusion:{diffusion}"


class _ImageRefinerExecutionEngine:
    """Stateless source-safe execution used by the canonical finalizer."""

    @staticmethod
    def _response(image, mask, *, status, actual_seed, seed_source, mode, targets, message,
                  refinement_label, sampling=None, effect=None, region_count=0, processed=0,
                  skipped=0, batch_size=1):
        return {
            "ui": _status_payload(
                status=status,
                actual_seed=actual_seed,
                seed_source=seed_source,
                region_count=region_count,
                processed=processed,
                skipped=skipped,
                targets=targets,
                mode=mode,
                message=message,
                batch_size=batch_size,
                checkpoint=str(refinement_label or "source"),
                sampling=sampling,
                effect=effect,
            ),
            "result": (image, mask),
        }

    @classmethod
    def _finalize_payload(
        cls,
        image,
        model,
        positive,
        negative,
        vae,
        seed,
        detail_mode,
        targets_json,
        refinement_label,
        setup_error,
        steps,
        cfg,
        sampler_name,
        scheduler,
        denoise,
        enhance_preview,
        guide_size,
        max_size,
        crop_padding,
        mask_grow,
        feather,
        max_regions,
        sampling_source,
        polish_strength,
        control_strength,
        control_start,
        control_end,
        refine_strength=0.90,
        structure_lock=0.80,
        depth_guidance_status="Depth lock disabled",
        structure_guide=None,
        control_net=None,
        detected_masks=None,
        seed_source="local",
    ):
        if getattr(image, "ndim", None) != 4:
            raise ValueError("Image Refiner expects an IMAGE tensor.")
        batch_size = int(image.shape[0])
        if batch_size < 1:
            raise ValueError("Image Refiner requires a non-empty IMAGE batch.")

        actual_seed = max(0, min(MAX_SEED, int(seed)))
        actual_seed_source = "linked" if str(seed_source).lower() == "linked" else "local"

        def response(image_value, mask_value, **response_kwargs):
            return cls._response(
                image_value,
                mask_value,
                actual_seed=actual_seed,
                seed_source=actual_seed_source,
                batch_size=batch_size,
                **response_kwargs,
            )

        mode = _normalize_detail_mode(detail_mode)
        targets = _parse_targets(targets_json)
        zero_mask = image.new_zeros(
            (batch_size, int(image.shape[1]), int(image.shape[2]))
        )
        if str(setup_error or "").strip():
            return response(
                image,
                zero_mask,
                status="missing_dependency",
                mode=mode,
                targets=targets,
                message=f"Setup incomplete; source image kept. {str(setup_error).strip()}",
                refinement_label=refinement_label,
                skipped=batch_size,
            )

        if mode == "polish":
            sampling = {
                "source": "deterministic",
                "profile": "Source-safe POLISH",
                "reason": "No diffusion sampling or redraw",
                "status": "polish",
                "settings": {"strength": float(polish_strength)},
            }
            try:
                polished = _polish_image(image, polish_strength)
            except Exception as error:
                return response(
                    image,
                    zero_mask,
                    status="failed_safe",
                    mode=mode,
                    targets=targets,
                    message=f"Polish failed; source image kept ({type(error).__name__}).",
                    refinement_label=refinement_label,
                    sampling=sampling,
                    skipped=batch_size,
                )
            full_mask = image.new_ones(
                (batch_size, int(image.shape[1]), int(image.shape[2]))
            )
            return response(
                polished,
                full_mask,
                status="complete",
                mode=mode,
                targets=targets,
                message="Applied source-safe multi-scale luminance polish without diffusion redraw.",
                refinement_label=refinement_label,
                sampling=sampling,
                effect=_effect_metrics(image, polished),
                region_count=batch_size,
                processed=batch_size,
            )

        if mode == "guided_refine":
            detail_amount = float(refine_strength)
            change_amount = float(denoise)
            if detail_amount <= 0.0 or change_amount <= 0.0:
                disabled_control = "Detail amount" if detail_amount <= 0.0 else "Change amount"
                sampling = {
                    "source": "disabled",
                    "profile": "REFINE disabled",
                    "reason": f"{disabled_control} is zero; no sampler was run",
                    "status": "disabled",
                    "settings": {
                        "denoise": change_amount,
                        "detail_strength": detail_amount,
                        "structure_lock": float(structure_lock),
                    },
                }
                return response(
                    image,
                    zero_mask,
                    status="disabled",
                    mode=mode,
                    targets=targets,
                    message=f"{disabled_control} is zero; source image kept without sampling.",
                    refinement_label=refinement_label,
                    sampling=sampling,
                    effect=_effect_metrics(image, image),
                )
            effective, sampling = _resolve_sampling_settings(
                model=model,
                refinement_label=refinement_label,
                sampling_source=sampling_source,
                steps=steps,
                cfg=cfg,
                sampler_name=sampler_name,
                scheduler=scheduler,
                denoise=denoise,
            )
            sampling["settings"] = {
                **dict(sampling.get("settings") or effective),
                "detail_strength": float(refine_strength),
                "structure_lock": float(structure_lock),
                "fusion": "source_locked_detail",
            }
            candidate_failure = ""
            fusion_metrics: dict[str, float] = {}
            try:
                candidate = _run_full_sample(
                    image=image,
                    model=model,
                    positive=positive,
                    negative=negative,
                    vae=vae,
                    seed=actual_seed,
                    steps=effective["steps"],
                    cfg=effective["cfg"],
                    sampler_name=effective["sampler_name"],
                    scheduler=effective["scheduler"],
                    denoise=effective["denoise"],
                    preview=bool(enhance_preview),
                )
                edited, result_mask, fusion_metrics, row_counts = _fuse_guided_detail_rows(
                    image,
                    candidate,
                    refine_strength,
                    structure_lock,
                )
            except Exception as error:
                candidate_failure = type(error).__name__
                fallback_strength = _guided_fallback_strength(refine_strength)
                edited, result_mask, fallback_count, source_count = _polish_batch_rows(
                    image,
                    fallback_strength,
                )
                row_counts = {
                    "safe": 0,
                    "fallback": fallback_count,
                    "source": source_count,
                    "total": batch_size,
                }

            safe_count = int(row_counts["safe"])
            fallback_count = int(row_counts["fallback"])
            source_count = int(row_counts["source"])
            processed_count = safe_count + fallback_count
            skipped_count = fallback_count + source_count
            fallback_strength = _guided_fallback_strength(refine_strength)
            sampling["settings"] = {
                **dict(sampling.get("settings") or {}),
                "batch_safe_rows": safe_count,
                "batch_fallback_rows": fallback_count,
                "batch_source_rows": source_count,
                "batch_total_rows": batch_size,
                "fusion_metric_scope": "all_rows_zero_for_fallback",
            }
            if fallback_count:
                sampling["settings"]["fallback_strength"] = fallback_strength

            effect = {**_effect_metrics(image, edited), **fusion_metrics}
            low_effect = (
                skipped_count == 0
                and float(refine_strength) >= 0.75
                and float(effect.get("effect_mean_8bit", 0.0)) < 0.50
            )
            if processed_count == 0:
                result_status = "failed_safe"
                sampling["status"] = result_status
                sampling["reason"] = (
                    "Generated candidate and deterministic row fallbacks failed; "
                    "source rows were kept"
                )
                sampling["settings"]["fusion"] = "source_passthrough"
                message = "Generated refinement failed safely; source batch kept."
            elif skipped_count == 0:
                result_status = "low_effect" if low_effect else "complete"
                message = (
                    "Generated detail was safe but remained subtle; raise Change or "
                    "Detail Amount for a stronger result."
                    if low_effect
                    else "Generated one full-frame detail candidate per batch row and "
                    "fused source-compatible fine detail."
                )
            elif safe_count == 0 and source_count == 0:
                result_status = "fallback_polish"
                sampling["status"] = result_status
                sampling["reason"] = (
                    f"Generated batch was unsafe ({candidate_failure or 'row validation'}); "
                    "applied deterministic multi-scale polish per row"
                )
                sampling["settings"]["fusion"] = "polish_fallback"
                message = (
                    "Generated candidates were unsafe; applied source-safe "
                    "multi-scale polish to the batch."
                )
            else:
                result_status = "partial_fallback"
                sampling["status"] = result_status
                sampling["reason"] = (
                    "Safe generated rows were retained; unsafe rows used isolated "
                    "deterministic fallback or source passthrough"
                )
                sampling["settings"]["fusion"] = "row_isolated_fusion"
                message = (
                    f"Kept generated detail for {safe_count}/{batch_size} image(s); "
                    f"polished {fallback_count} fallback row(s) and kept "
                    f"{source_count} source row(s)."
                )
            return response(
                edited,
                result_mask,
                status=result_status,
                mode=mode,
                targets=targets,
                message=message,
                refinement_label=refinement_label,
                sampling=sampling,
                effect=effect,
                region_count=processed_count,
                processed=processed_count,
                skipped=skipped_count,
            )

        effective, sampling = _resolve_sampling_settings(
            model=model,
            refinement_label=refinement_label,
            sampling_source=sampling_source,
            steps=steps,
            cfg=cfg,
            sampler_name=sampler_name,
            scheduler=scheduler,
            denoise=denoise,
        )
        sampling["settings"] = {
            **dict(sampling.get("settings") or effective),
            "depth_guidance": str(depth_guidance_status or "Depth lock disabled"),
        }

        try:
            merged_mask, region_count, active_count = _aligned_detection_mask_batch(
                detected_masks,
                batch_size,
                max_regions,
            )
        except Exception as error:
            return response(
                image,
                zero_mask,
                status="failed_safe",
                mode=mode,
                targets=targets,
                message=f"SAM3 masks were invalid; source image kept ({type(error).__name__}).",
                refinement_label=refinement_label,
                sampling=sampling,
                skipped=batch_size,
            )
        if active_count == 0:
            return response(
                image,
                zero_mask,
                status="no_detection",
                mode=mode,
                targets=targets,
                message="No matching SAM3 target was found; source image kept.",
                refinement_label=refinement_label,
                sampling=sampling,
            )

        try:
            prepared = prepare_region(
                image,
                merged_mask,
                bbox=None,
                crop_padding=int(crop_padding),
                grow=int(mask_grow),
                feather=int(feather),
                guide_size=int(guide_size),
                max_size=int(max_size),
            )
            if prepared is None:
                raise ValueError("No usable merged target crop")
            depth_fallback = ""
            edited = None
            if structure_guide is not None and control_net is not None:
                try:
                    aligned_guide = _aligned_optional_image_batch(
                        structure_guide,
                        batch_size,
                        "Structure guide",
                    )
                    prepared_guide = prepare_region(
                        aligned_guide,
                        merged_mask,
                        bbox=None,
                        crop_padding=int(crop_padding),
                        grow=int(mask_grow),
                        feather=int(feather),
                        guide_size=int(guide_size),
                        max_size=int(max_size),
                    )
                    if prepared_guide is None:
                        raise ValueError("No usable depth-guide crop")
                    controlled_positive, controlled_negative = _apply_depth_control(
                        positive=positive,
                        negative=negative,
                        control_net=control_net,
                        guide=prepared_guide.image,
                        strength=control_strength,
                        start_percent=control_start,
                        end_percent=control_end,
                        vae=vae,
                    )
                    edited = _run_inpaint_sample(
                        prepared=prepared,
                        model=model,
                        positive=controlled_positive,
                        negative=controlled_negative,
                        vae=vae,
                        seed=actual_seed,
                        steps=effective["steps"],
                        cfg=effective["cfg"],
                        sampler_name=effective["sampler_name"],
                        scheduler=effective["scheduler"],
                        denoise=effective["denoise"],
                        preview=bool(enhance_preview),
                    )
                    if not _refiner_image_batch_is_usable(edited, prepared.image):
                        raise ValueError("Depth-guided refinement returned invalid pixels")
                except Exception as error:
                    depth_fallback = type(error).__name__
                    edited = None
            if edited is None:
                edited = _run_inpaint_sample(
                    prepared=prepared,
                    model=model,
                    positive=positive,
                    negative=negative,
                    vae=vae,
                    seed=actual_seed,
                    steps=effective["steps"],
                    cfg=effective["cfg"],
                    sampler_name=effective["sampler_name"],
                    scheduler=effective["scheduler"],
                    denoise=effective["denoise"],
                    preview=bool(enhance_preview),
                )
                if depth_fallback:
                    sampling["settings"]["depth_guidance"] = (
                        f"Depth lock failed ({depth_fallback}); source-latent fallback succeeded"
                    )
            if not _refiner_image_batch_is_usable(edited, prepared.image):
                raise ValueError("Refinement returned invalid or black pixels")
            result = composite_region(image, edited, prepared.plan, prepared.mask)
            if not _refiner_image_batch_is_usable(result, image):
                raise ValueError("Composite returned invalid or black pixels")
        except Exception as error:
            return response(
                image,
                zero_mask,
                status="failed_safe",
                mode=mode,
                targets=targets,
                message=f"Object repair failed; source image kept ({type(error).__name__}).",
                refinement_label=refinement_label,
                sampling=sampling,
                region_count=region_count,
                skipped=batch_size,
            )
        skipped_count = max(0, batch_size - active_count)
        message = (
            f"Repaired targets in {active_count}/{batch_size} batch image(s)."
            if batch_size > 1
            else f"Repaired one merged SAM3 mask from {region_count} detected region(s)."
        )
        return response(
            result,
            merged_mask,
            status="complete",
            mode=mode,
            targets=targets,
            message=message,
            refinement_label=refinement_label,
            sampling=sampling,
            effect=_effect_metrics(image, result),
            region_count=region_count,
            processed=active_count,
            skipped=skipped_count,
        )


def _finalize_image_refiner(**kwargs: Any) -> dict[str, Any]:
    """Execute one final refinement through the stateless domain engine."""

    return _ImageRefinerExecutionEngine._finalize_payload(**kwargs)


def _validate_image_refiner_inputs(
    *,
    detail_mode: Any,
    refine_model_source: Any,
    refine_checkpoint: Any,
    refine_diffusion_model: Any,
    sam3_checkpoint: Any,
    lotus_model: Any,
    lotus_vae: Any,
    depth_controlnet: Any,
    denoise: Any = 0.28,
    refine_strength: Any = 0.90,
    **_kwargs: Any,
) -> bool | str:
    """Validate active catalog references without legacy-node delegation."""

    try:
        if (
            _normalize_detail_mode(detail_mode) == "guided_refine"
            and (float(denoise) <= 0.0 or float(refine_strength) <= 0.0)
        ):
            # A disabled REFINE is an exact passthrough. Do not reject a stale
            # optional model choice that will never be loaded or executed.
            return True
        _resolve_detailer_catalog_names(
            detail_mode=detail_mode,
            refine_model_source=refine_model_source,
            refine_checkpoint=refine_checkpoint,
            refine_diffusion_model=refine_diffusion_model,
            sam3_checkpoint=sam3_checkpoint,
            lotus_model=lotus_model,
            lotus_vae=lotus_vae,
            depth_controlnet=depth_controlnet,
            strict=True,
        )
    except (TypeError, ValueError) as error:
        return str(error)
    return True


class _ImageRefinerExpansionEngine:
    """Stateless graph-expansion engine used by the canonical public node."""

    @staticmethod
    def _expand_payload(
        image,
        model,
        positive,
        negative,
        vae,
        targets_json,
        custom_target,
        detail_mode,
        sam3_checkpoint,
        threshold,
        refine_iterations,
        max_regions,
        steps,
        cfg,
        sampler_name,
        scheduler,
        denoise,
        guide_size,
        max_size,
        crop_padding,
        mask_grow,
        feather,
        refine_model_source,
        refine_checkpoint,
        refine_diffusion_model,
        refine_weight_dtype,
        enhance_preview,
        sampling_source,
        lotus_model,
        lotus_vae,
        depth_controlnet,
        control_strength,
        control_start,
        control_end,
        polish_strength,
        refine_strength=0.90,
        structure_lock=0.80,
        seed=None,
        *,
        finalizer_node_id=FINALIZER_NODE_ID,
    ):
        if getattr(image, "ndim", None) != 4:
            raise ValueError("Image Refiner expects an IMAGE tensor.")
        batch_size = int(image.shape[0])
        if batch_size < 1:
            raise ValueError("Image Refiner requires a non-empty IMAGE batch.")
        mode = _normalize_detail_mode(detail_mode)
        refine_disabled = (
            mode == "guided_refine"
            and (float(denoise) <= 0.0 or float(refine_strength) <= 0.0)
        )
        target_prompt, targets = _compile_target_prompt(targets_json, custom_target)
        actual_seed = 0 if seed is None else max(0, min(MAX_SEED, int(seed)))
        seed_source = "local" if seed is None else "linked"
        if not refine_disabled:
            resolved_catalog = _resolve_detailer_catalog_names(
                detail_mode=mode,
                refine_model_source=refine_model_source,
                refine_checkpoint=refine_checkpoint,
                refine_diffusion_model=refine_diffusion_model,
                sam3_checkpoint=sam3_checkpoint,
                lotus_model=lotus_model,
                lotus_vae=lotus_vae,
                depth_controlnet=depth_controlnet,
            )
            refine_checkpoint = resolved_catalog["refine_checkpoint"]
            refine_diffusion_model = resolved_catalog["refine_diffusion_model"]
            sam3_checkpoint = resolved_catalog["sam3_checkpoint"]
            lotus_model = resolved_catalog["lotus_model"]
            lotus_vae = resolved_catalog["lotus_vae"]
            depth_controlnet = resolved_catalog["depth_controlnet"]

        graph = _graph_builder_class()()
        refinement_model = model
        refinement_label = "source"
        setup_errors: list[str] = []
        if mode != "polish" and not refine_disabled:
            try:
                refinement_model, refinement_label = _refinement_model_output(
                    graph,
                    model,
                    refine_model_source,
                    refine_checkpoint,
                    refine_diffusion_model,
                    refine_weight_dtype,
                )
            except (TypeError, ValueError, RuntimeError) as error:
                setup_errors.append(str(error))
            if mode == "object_fix":
                if not sam3_checkpoint or sam3_checkpoint == MISSING_CHECKPOINT:
                    setup_errors.append(
                        "OBJECT FIX requires the official SAM3.1 multiplex safetensors in "
                        "a configured checkpoints folder or its sibling sam3 folder."
                    )
                if not _runtime_nodes_available(
                    "CheckpointLoaderSimple",
                    "CLIPTextEncode",
                    "SAM3_Detect",
                ):
                    setup_errors.append("This ComfyUI build does not expose the core SAM3 detection nodes.")

        finalizer_inputs = {
            "image": image,
            "model": refinement_model,
            "positive": positive,
            "negative": negative,
            "vae": vae,
            "seed": actual_seed,
            "seed_source": seed_source,
            "detail_mode": mode,
            "targets_json": json.dumps(targets),
            "refinement_label": refinement_label,
            "setup_error": " ".join(dict.fromkeys(setup_errors)),
            "steps": int(steps),
            "cfg": float(cfg),
            "sampler_name": sampler_name,
            "scheduler": scheduler,
            "denoise": float(denoise),
            "enhance_preview": bool(enhance_preview),
            "guide_size": int(guide_size),
            "max_size": int(max_size),
            "crop_padding": int(crop_padding),
            "mask_grow": int(mask_grow),
            "feather": int(feather),
            "max_regions": int(max_regions),
            "sampling_source": _normalize_sampling_source(sampling_source),
            "polish_strength": float(polish_strength),
            "control_strength": float(control_strength),
            "control_start": float(control_start),
            "control_end": float(control_end),
            "refine_strength": float(refine_strength),
            "structure_lock": float(structure_lock),
            "depth_guidance_status": "Depth lock is not used by this mode",
        }
        if mode != "object_fix" or setup_errors:
            finalize = graph.node(
                finalizer_node_id,
                id="finalize",
                **finalizer_inputs,
            )
            return {
                "result": (finalize.out(0), finalize.out(1)),
                "expand": graph.finalize(),
            }

        depth_enabled, depth_status = _depth_guidance_decision(
            model=model,
            refinement_label=refinement_label,
            lotus_model=lotus_model,
            lotus_vae=lotus_vae,
            depth_controlnet=depth_controlnet,
        )
        finalizer_inputs["depth_guidance_status"] = depth_status
        if depth_enabled:
            structure_guide = _lotus_guide_output(
                graph,
                image,
                str(lotus_model),
                str(lotus_vae),
            )
            finalizer_inputs.update(structure_guide=structure_guide)
            control_loader = graph.node(
                "ControlNetLoader",
                id="depth_controlnet_loader",
                control_net_name=str(depth_controlnet),
            )
            finalizer_inputs.update(control_net=control_loader.out(0))
        sam3_loader = graph.node(
            "CheckpointLoaderSimple",
            id="sam3_loader",
            ckpt_name=sam3_checkpoint,
        )
        target_conditioning = graph.node(
            "CLIPTextEncode",
            id="target_conditioning",
            text=target_prompt,
            clip=sam3_loader.out(1),
        )
        detect = graph.node(
            "SAM3_Detect",
            id="sam3_detect",
            model=sam3_loader.out(0),
            image=image,
            conditioning=target_conditioning.out(0),
            threshold=float(threshold),
            refine_iterations=int(refine_iterations),
            # Individual SAM3 masks are flattened across a multi-image input
            # and lose their source-frame association.  Keep the richer object
            # count for one image, but request one frame-aligned union mask for
            # every item in a real batch.
            individual_masks=batch_size == 1,
        )
        finalizer_inputs.update(detected_masks=detect.out(0))
        finalize = graph.node(finalizer_node_id, id="finalize", **finalizer_inputs)
        return {
            "result": (finalize.out(0), finalize.out(1)),
            "expand": graph.finalize(),
        }


def _expand_image_refiner(
    *,
    finalizer_node_id: str = FINALIZER_NODE_ID,
    **kwargs: Any,
) -> dict[str, Any]:
    """Build one refinement expansion through the stateless domain engine."""

    return _ImageRefinerExpansionEngine._expand_payload(
        finalizer_node_id=finalizer_node_id,
        **kwargs,
    )

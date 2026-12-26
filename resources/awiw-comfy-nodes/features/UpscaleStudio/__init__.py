"""Enlarging with ComfyUI's own nodes: SeedVR2, an upscale model, or NVIDIA's RTX node.

It builds a native execution graph from installed models and never imports an
optional external SeedVR2 extension or downloads model files. Upscale Video
uses the SeedVR2 part for its frames.
"""

from __future__ import annotations

import importlib
import json
import math
from pathlib import Path
from typing import Any


MAX_SEED = 0xFFFFFFFFFFFFFFFF
REMOVED_EXTERNAL_SELECTION = "External SeedVR2 removed - select a native model and VAE"
EXTERNAL_REMOVED_MESSAGE = (
    "External SeedVR2 was removed from Upscale Image. "
    "Select an installed native SeedVR2 model and VAE before running "
    "this workflow again."
)

SCALE_MODES = ("2x", "4x", "custom")
COLOR_CORRECTION_METHODS = ("lab", "wavelet", "adain", "none")
UPSCALE_ENGINES = ("seedvr2", "upscale-model", "rtx-vsr")
RTX_QUALITY_OPTIONS = ("ULTRA", "HIGHBITRATE_ULTRA")
RTX_NODE_ID = "RTXVideoSuperResolution"
DEFAULT_TILE_SIZE = 0  # Native automatic VAE memory handling for new nodes.

NO_CORE_MODEL = "No native SeedVR2 diffusion model installed"
NO_CORE_VAE = "No native SeedVR2 VAE installed"
NO_UPSCALE_MODEL = "No upscale model installed"
UPSCALE_MODEL_NODE_IDS = ("UpscaleModelLoader", "ImageUpscaleWithModel", "ImageScale")

CORE_NODE_IDS = (
    "UNETLoader",
    "VAELoader",
    "ImageScaleBy",
    "ImageFromBatch",
    "ImageBatch",
    "SeedVR2Preprocess",
    "SeedVR2Conditioning",
    "KSampler",
    "SeedVR2PostProcessing",
)
CORE_AUTO_VAE_NODE_IDS = ("VAEEncode", "VAEDecode")
CORE_TILED_VAE_NODE_IDS = ("VAEEncodeTiled", "VAEDecodeTiled")
CORE_VIDEO_NODE_IDS = ("CreateVideo",)
CORE_VIDEO_CHUNK_NODE_IDS = ("SeedVR2TemporalChunk", "SeedVR2TemporalMerge")

_MODEL_SUFFIXES = {".safetensors", ".sft", ".pt", ".pth", ".bin", ".gguf"}

# Native execution uses ComfyUI's compatible FP8-storage/BF16-compute path.  On the tested
# SeedVR2 7B checkpoint it removed the process-cold FP16 staging penalty while
# preserving the baseline first-run pixels exactly.  ``fp8_e4m3fn_fast`` is
# intentionally not selected automatically: one SeedVR2 projection falls back
# after a shape error and the small extra speedup does not justify a different
# numerical path.  Keep benchmarks free to compare it without making it the
# public product policy.
_CORE_FP8_E4M3_AUTO_VALUES = ("fp8_e4m3fn",)
_SAFETENSORS_HEADER_LIMIT = 16 * 1024 * 1024
_SAFETENSORS_FP8_BYTE_MAJORITY = 0.99
_CORE_FP8_AUXILIARY_TENSORS = {
    "negative_conditioning",
    "positive_conditioning",
}
_UNET_PRECISION_FLAGS = (
    "force_fp32",
    "force_fp16",
    "fp64_unet",
    "fp32_unet",
    "bf16_unet",
    "fp16_unet",
    "fp8_e4m3fn_unet",
    "fp8_e5m2_unet",
    "fp8_e8m0fnu_unet",
)


def _graph_builder_class() -> type:
    module = importlib.import_module("comfy_execution.graph_utils")
    return module.GraphBuilder


def _runtime_node_mappings() -> dict[str, Any]:
    try:
        mappings = getattr(importlib.import_module("nodes"), "NODE_CLASS_MAPPINGS", {})
    except Exception:
        return {}
    return mappings if isinstance(mappings, dict) else {}


def _runtime_nodes_available(*names: str) -> bool:
    mappings = _runtime_node_mappings()
    return all(name in mappings for name in names)


def _missing_runtime_nodes(names: tuple[str, ...]) -> list[str]:
    """Return missing node ids after one runtime registry lookup.

    Capability checks run for every expanded execution.  Looking up the
    registry once keeps that check cheap and, more importantly, avoids
    repeatedly invoking adapters around V3 node registries.
    """

    mappings = _runtime_node_mappings()
    return [name for name in names if name not in mappings]


def _sampler_options() -> tuple[list[str], list[str]]:
    try:
        module = importlib.import_module("comfy.samplers")
        samplers = [str(value) for value in module.KSampler.SAMPLERS if str(value)]
        schedulers = [str(value) for value in module.KSampler.SCHEDULERS if str(value)]
    except Exception:
        samplers, schedulers = [], []
    return samplers or ["euler"], schedulers or ["simple"]


def _installed_options(category: str) -> list[str]:
    try:
        folder_paths = importlib.import_module("folder_paths")
        values = folder_paths.get_filename_list(category)
    except Exception:
        values = []
    return sorted(
        dict.fromkeys(str(value) for value in values if str(value).strip()),
        key=str.casefold,
    )


def _core_model_options() -> list[str]:
    models = [
        name
        for name in _installed_options("diffusion_models")
        if "seedvr" in name.casefold()
        and Path(name).suffix.casefold() in _MODEL_SUFFIXES - {".gguf"}
    ]
    return sorted(
        dict.fromkeys(models),
        key=lambda name: (
            0 if "fp16" in name.casefold() else 1,
            0 if "7b" in name.casefold() else 1,
            name.casefold(),
        ),
    ) or [NO_CORE_MODEL]


def _core_vae_options() -> list[str]:
    vaes = [
        name
        for name in _installed_options("vae")
        if (
            "seedvr" in name.casefold()
            or "ema_vae" in Path(name).name.casefold()
        )
        and Path(name).suffix.casefold() in _MODEL_SUFFIXES - {".gguf"}
    ]
    return sorted(
        dict.fromkeys(vaes),
        key=lambda name: (
            0 if "fp16" in name.casefold() else 1,
            name.casefold(),
        ),
    ) or [NO_CORE_VAE]


def _upscale_model_options() -> list[str]:
    return _installed_options("upscale_models") or [NO_UPSCALE_MODEL]


def _folder_paths_module() -> Any | None:
    try:
        return importlib.import_module("folder_paths")
    except Exception:
        return None


def _runtime_input_options(
    node_id: str,
    input_name: str,
    fallback: list[str],
) -> list[str]:
    node_class = _runtime_node_mappings().get(node_id)
    input_types = getattr(node_class, "INPUT_TYPES", None)
    if callable(input_types):
        try:
            schema = input_types()
        except Exception:
            schema = {}
        if isinstance(schema, dict):
            for section in ("required", "optional"):
                values = schema.get(section)
                if not isinstance(values, dict) or input_name not in values:
                    continue
                spec = values[input_name]
                choices = None
                if isinstance(spec, (list, tuple)) and spec:
                    if isinstance(spec[0], (list, tuple)):
                        choices = spec[0]
                    elif len(spec) > 1 and isinstance(spec[1], dict):
                        choices = spec[1].get("options")
                if isinstance(choices, (list, tuple)):
                    normalized = [str(value) for value in choices if str(value)]
                    if normalized:
                        return normalized
    return list(fallback)


def _core_model_path(core_model: Any) -> Path | None:
    """Resolve a native diffusion model through ComfyUI's configured roots."""

    folder_paths = _folder_paths_module()
    if folder_paths is None:
        return None
    name = str(core_model or "").strip()
    if not name:
        return None
    for getter_name in ("get_full_path", "get_full_path_or_raise"):
        getter = getattr(folder_paths, getter_name, None)
        if not callable(getter):
            continue
        try:
            value = getter("diffusion_models", name)
        except Exception:
            continue
        if not value:
            continue
        path = Path(value)
        try:
            if path.is_file():
                return path
        except OSError:
            continue
    return None


def _safetensors_majority_dtype(path: Path | None) -> str | None:
    """Read only the bounded safetensors header and return its dominant dtype.

    Filename hints are deliberately ignored.  SeedVR2 checkpoints can contain
    a few BF16 tensors alongside overwhelmingly FP8 weights, so a strong byte
    majority plus an auxiliary-key allowlist is safer than filename guessing.
    """

    if path is None or path.suffix.casefold() not in {".safetensors", ".sft"}:
        return None
    try:
        file_size = path.stat().st_size
        if file_size < 10:
            return None
        with path.open("rb") as handle:
            header_size_bytes = handle.read(8)
            if len(header_size_bytes) != 8:
                return None
            header_size = int.from_bytes(header_size_bytes, "little", signed=False)
            if (
                header_size < 2
                or header_size > _SAFETENSORS_HEADER_LIMIT
                or header_size > file_size - 8
            ):
                return None
            header_bytes = handle.read(header_size)
        if len(header_bytes) != header_size:
            return None
        header = json.loads(header_bytes.decode("utf-8"))
    except (OSError, UnicodeError, ValueError, TypeError):
        return None
    if not isinstance(header, dict):
        return None

    byte_counts: dict[str, int] = {}
    tensor_dtypes: list[tuple[str, str]] = []
    payload_size = file_size - 8 - header_size
    for name, entry in header.items():
        if name == "__metadata__" or not isinstance(entry, dict):
            continue
        raw_dtype = entry.get("dtype")
        if not isinstance(raw_dtype, str) or not raw_dtype.strip():
            return None
        offsets = entry.get("data_offsets")
        if (
            not isinstance(offsets, (list, tuple))
            or len(offsets) != 2
            or not all(isinstance(value, int) for value in offsets)
        ):
            return None
        start, end = offsets
        if start < 0 or end <= start or end > payload_size:
            return None
        dtype = raw_dtype.strip().upper()
        byte_counts[dtype] = byte_counts.get(dtype, 0) + end - start
        tensor_dtypes.append((str(name), dtype))
    total_bytes = sum(byte_counts.values())
    if total_bytes == 0:
        return None
    dtype, byte_count = max(byte_counts.items(), key=lambda item: item[1])
    if byte_count / total_bytes < _SAFETENSORS_FP8_BYTE_MAJORITY:
        return None
    if dtype in {"F8_E4M3", "F8_E4M3FN", "F8_E5M2"}:
        for name, tensor_dtype in tensor_dtypes:
            if tensor_dtype == dtype:
                continue
            leaf_name = name.rsplit(".", 1)[-1]
            if (
                tensor_dtype != "BF16"
                or leaf_name not in _CORE_FP8_AUXILIARY_TENSORS
            ):
                return None
    return dtype


def _global_unet_precision_flags() -> tuple[str, ...]:
    """Return active process-wide precision flags without mutating them."""

    try:
        args = getattr(importlib.import_module("comfy.cli_args"), "args", None)
    except Exception:
        return ()
    if args is None:
        return ()
    return tuple(
        name for name in _UNET_PRECISION_FLAGS if bool(getattr(args, name, False))
    )


def _supports_core_fp8_compute() -> bool:
    """Ask ComfyUI whether its current inference device supports FP8 ops."""

    try:
        management = importlib.import_module("comfy.model_management")
        checker = getattr(management, "supports_fp8_compute", None)
        if not callable(checker):
            return False
        device_getter = getattr(management, "get_torch_device", None)
        device = device_getter() if callable(device_getter) else None
        return bool(checker(device))
    except Exception:
        return False


def _global_precision_allows_local_fp8(
    checkpoint_dtype: str | None,
    global_flags: tuple[str, ...],
) -> bool:
    """Respect explicit UNET precision choices except the global FP16 case.

    ComfyUI turns ``--force-fp16`` into the pair ``force_fp16`` and
    ``fp16_unet``.  Upscale Image may override that known process-wide policy
    for a verified FP8 SeedVR2 checkpoint.  Direct model-specific precision
    choices, conflicting FP8 formats, and force-FP32 remain authoritative.
    """

    flags = set(global_flags)
    if not flags:
        return True
    if "force_fp16" in flags:
        return flags <= {"force_fp16", "fp16_unet"}
    if checkpoint_dtype in {"F8_E4M3", "F8_E4M3FN"}:
        return flags == {"fp8_e4m3fn_unet"}
    if checkpoint_dtype == "F8_E5M2":
        return flags == {"fp8_e5m2_unet"}
    return False


def _core_weight_dtype_decision(core_model: Any) -> dict[str, Any]:
    """Choose a local UNETLoader dtype for native SeedVR2 execution.

    A recognized FP8 checkpoint is overridden locally only when ComfyUI itself
    reports native FP8 compute support and advertises the corresponding loader
    value.  All unknown, mixed, old-runtime, and unsupported-device cases keep
    ComfyUI's ``default`` behavior.
    """

    checkpoint_dtype = _safetensors_majority_dtype(_core_model_path(core_model))
    global_flags = _global_unet_precision_flags()
    options = _runtime_input_options("UNETLoader", "weight_dtype", ["default"])
    fp8_compute = _supports_core_fp8_compute()

    candidates: tuple[str, ...] = ()
    if checkpoint_dtype in {"F8_E4M3", "F8_E4M3FN"}:
        if set(global_flags) == {"fp8_e4m3fn_unet"}:
            # A global storage-dtype request is not consent to the distinct
            # fast matrix-multiplication path.  Preserve its compatible mode.
            candidates = ("fp8_e4m3fn",)
        else:
            candidates = _CORE_FP8_E4M3_AUTO_VALUES
    elif checkpoint_dtype == "F8_E5M2":
        candidates = ("fp8_e5m2",)

    precision_allows_fp8 = _global_precision_allows_local_fp8(
        checkpoint_dtype,
        global_flags,
    )
    selected = "default"
    if fp8_compute and precision_allows_fp8:
        selected = next((value for value in candidates if value in options), "default")

    if selected != "default":
        reason = f"native {checkpoint_dtype} checkpoint uses local {selected}"
        if global_flags:
            reason += "; bypassed global " + ", ".join(global_flags)
    elif not precision_allows_fp8:
        reason = "explicit global precision retained through ComfyUI default"
    elif not candidates:
        reason = "checkpoint is not a verified native FP8 layout; ComfyUI default retained"
    elif not fp8_compute:
        reason = "native FP8 compute is unavailable; ComfyUI default retained"
    else:
        reason = "this ComfyUI UNETLoader has no compatible FP8 option; default retained"
    if selected == "default" and global_flags:
        reason += "; active global " + ", ".join(global_flags)
    return {
        "weight_dtype": selected,
        "checkpoint_dtype": checkpoint_dtype,
        "fp8_compute": fp8_compute,
        "global_flags": global_flags,
        "available_loader_values": tuple(options),
        "reason": reason,
    }


def _core_weight_dtype(core_model: Any) -> str:
    return str(_core_weight_dtype_decision(core_model)["weight_dtype"])


def _preferred_default(options: list[str], preferred: str) -> str:
    return preferred if preferred in options else options[0]


def _core_attention_backend() -> str:
    """Describe the process-wide attention backend used by ComfyUI Core."""

    try:
        management = importlib.import_module("comfy.model_management")
    except Exception:
        return "ComfyUI global default"

    checks = (
        ("sage_attention_enabled", "SageAttention2 · ComfyUI global"),
        ("flash_attention_enabled", "FlashAttention · ComfyUI global"),
        ("xformers_enabled", "xFormers · ComfyUI global"),
        ("pytorch_attention_enabled", "SDPA · ComfyUI global"),
    )
    for function_name, label in checks:
        checker = getattr(management, function_name, None)
        if not callable(checker):
            continue
        try:
            if checker():
                return label
        except Exception:
            continue
    return "ComfyUI optimized default"


def _selection_available(value: Any, options: list[str], sentinel: str) -> bool:
    selected = str(value or "").strip().replace("\\", "/")
    return bool(selected) and selected != sentinel and selected in {
        option.replace("\\", "/") for option in options if option != sentinel
    }


def _core_capability(
    core_model: Any, core_vae: Any, tile_size: int = DEFAULT_TILE_SIZE,
) -> tuple[bool, str]:
    vae_nodes = CORE_AUTO_VAE_NODE_IDS if tile_size == 0 else CORE_TILED_VAE_NODE_IDS
    missing_nodes = _missing_runtime_nodes(CORE_NODE_IDS + vae_nodes)
    reasons: list[str] = []
    if missing_nodes:
        reasons.append("missing native nodes: " + ", ".join(missing_nodes))
    if not _selection_available(core_model, _core_model_options(), NO_CORE_MODEL):
        reasons.append("no selected native SeedVR2 diffusion model is installed")
    if not _selection_available(core_vae, _core_vae_options(), NO_CORE_VAE):
        reasons.append("no selected native SeedVR2 VAE is installed")
    return (not reasons, "; ".join(reasons) or "native SeedVR2 is ready")


def _legacy_backend(backend: Any = None) -> str:
    """Accept native legacy choices without reviving the removed engine."""

    requested = "core" if backend is None else str(backend).strip().casefold()
    if requested == "external":
        raise ValueError(EXTERNAL_REMOVED_MESSAGE)
    if requested not in {"auto", "core"}:
        raise ValueError("Upscale Image supports only the native SeedVR2 backend.")
    return requested


def _reject_removed_selection(core_model: Any, core_vae: Any) -> None:
    # A migrated external workflow keeps this invalid choice until the user
    # explicitly selects its native files. Do not let execution skip that step.
    if any(str(value).strip() == REMOVED_EXTERNAL_SELECTION for value in (core_model, core_vae)):
        raise ValueError(EXTERNAL_REMOVED_MESSAGE)


def _resolve_backend(
    backend: Any,
    core_model: Any,
    core_vae: Any,
    tile_size: int = DEFAULT_TILE_SIZE,
) -> tuple[str, str]:
    _legacy_backend(backend)
    _reject_removed_selection(core_model, core_vae)
    core_ready, core_reason = _core_capability(core_model, core_vae, tile_size)
    if not core_ready:
        raise RuntimeError(
            "The native SeedVR2 backend is unavailable: "
            f"{core_reason}. Install the required files manually; "
            "Models are never downloaded automatically."
        )
    return "core", "The installed native SeedVR2 backend is used"


def _requested_scale(scale_mode: Any, custom_scale: Any) -> float:
    mode = str(scale_mode or "").strip().casefold()
    if mode == "2x":
        return 2.0
    if mode == "4x":
        return 4.0
    if mode != "custom":
        raise ValueError(f"scale_mode must be one of: {', '.join(SCALE_MODES)}")
    try:
        scale = float(custom_scale)
    except (TypeError, ValueError) as error:
        raise ValueError("custom_scale must be a number") from error
    if not math.isfinite(scale) or not 1.0 <= scale <= 8.0:
        raise ValueError("custom_scale must be between 1 and 8")
    return scale


def _scale_plan(
    image: Any,
    scale_mode: Any,
    custom_scale: Any,
    max_edge: Any,
) -> dict[str, Any]:
    if getattr(image, "ndim", None) != 4:
        raise ValueError("Upscale Image expects an IMAGE tensor.")
    shape = getattr(image, "shape", ())
    if len(shape) != 4:
        raise ValueError("Upscale Image expects an IMAGE tensor.")
    batch_size = int(shape[0])
    if batch_size < 1:
        raise ValueError("Upscale Image received an empty image batch.")
    height, width = int(shape[1]), int(shape[2])
    if height <= 0 or width <= 0:
        raise ValueError("Upscale Image received an empty image.")
    try:
        edge_limit = int(max_edge)
    except (TypeError, ValueError) as error:
        raise ValueError("max_edge must be an integer") from error
    if edge_limit < 0:
        raise ValueError("max_edge must be zero or greater")

    requested = _requested_scale(scale_mode, custom_scale)
    effective = requested
    if edge_limit > 0:
        effective = min(requested, edge_limit / float(max(height, width)))
    if not math.isfinite(effective) or effective <= 0.0:
        raise ValueError("The requested scale produced an invalid output size.")
    target_height = max(1, round(height * effective))
    target_width = max(1, round(width * effective))
    # Native postprocessing crops the resized reference to even dimensions.
    # Report the resulting image size, and reject dimensions that would vanish.
    target_height -= target_height % 2
    target_width -= target_width % 2
    if target_height < 2 or target_width < 2:
        raise ValueError("The requested output must be at least 2 pixels on each side.")
    return {
        "batch_size": batch_size,
        "input_height": height,
        "input_width": width,
        "requested_scale": requested,
        "effective_scale": effective,
        "target_height": target_height,
        "target_width": target_width,
        "short_edge_resolution": max(1, round(min(height, width) * effective)),
        "max_edge": edge_limit,
    }


def _core_graph(
    graph: Any,
    *,
    image: Any,
    core_model: str,
    core_vae: str,
    plan: dict[str, Any],
    seed: int,
    steps: int,
    cfg: float,
    sampler_name: str,
    scheduler: str,
    color_correction: str,
    tile_size: int,
    tile_overlap: int,
    weight_dtype: str | None = None,
    loaded_model: Any | None = None,
    loaded_vae: Any | None = None,
    id_prefix: str = "",
    video_chunk_frames: int | None = None,
    video_mode: bool = False,
) -> Any:
    node_id = lambda value: f"{id_prefix}{value}" if id_prefix else value
    if loaded_model is None:
        loaded_model = graph.node(
            "UNETLoader",
            id=node_id("core_model_loader"),
            unet_name=core_model,
            weight_dtype=weight_dtype or _core_weight_dtype(core_model),
        ).out(0)
    if loaded_vae is None:
        loaded_vae = graph.node(
            "VAELoader",
            id=node_id("core_vae_loader"),
            vae_name=core_vae,
        ).out(0)
    resized = graph.node(
        "ImageScaleBy",
        id=node_id("core_resize"),
        image=image,
        upscale_method="lanczos",
        scale_by=float(plan["effective_scale"]),
    )
    preprocessed = graph.node(
        "SeedVR2Preprocess",
        id=node_id("core_preprocess"),
        resized_images=resized.out(0),
    )
    # Preserve the legacy manual graph's required generic temporal arguments.
    # SeedVR2 ignores them and keeps its own causal slicing; only spatial
    # controls are user-adjustable here. Auto forwards none of these arguments.
    vae_tile_inputs = {
        "tile_size": tile_size, "overlap": tile_overlap,
        "temporal_size": 64 if video_mode else 4096, "temporal_overlap": 8,
    } if tile_size else {}
    encoded = graph.node(
        "VAEEncodeTiled" if tile_size else "VAEEncode",
        id=node_id("core_encode"),
        pixels=preprocessed.out(0),
        vae=loaded_vae,
        **vae_tile_inputs,
    )
    latent = encoded.out(0)
    temporal_chunks = None
    if video_chunk_frames is not None:
        temporal_chunks = graph.node(
            "SeedVR2TemporalChunk",
            id=node_id("core_temporal_chunks"),
            latent=latent,
            temporal_overlap=1,
            chunking_mode="manual",
            **{"chunking_mode.frames_per_chunk": video_chunk_frames},
        )
        latent = temporal_chunks.out(0)
    conditioned = graph.node(
        "SeedVR2Conditioning",
        id=node_id("core_conditioning"),
        model=loaded_model,
        vae_conditioning=latent,
    )
    sampled = graph.node(
        "KSampler",
        id=node_id("core_sampler"),
        model=loaded_model,
        seed=seed,
        steps=steps,
        cfg=cfg,
        sampler_name=sampler_name,
        scheduler=scheduler,
        positive=conditioned.out(0),
        negative=conditioned.out(1),
        latent_image=latent,
        denoise=1.0,
    )
    sampled_latent = sampled.out(0)
    if temporal_chunks is not None:
        sampled_latent = graph.node(
            "SeedVR2TemporalMerge",
            id=node_id("core_temporal_merge"),
            latents=sampled_latent,
            temporal_overlap=temporal_chunks.out(1),
        ).out(0)
    decoded = graph.node(
        "VAEDecodeTiled" if tile_size else "VAEDecode",
        id=node_id("core_decode"),
        samples=sampled_latent,
        vae=loaded_vae,
        **vae_tile_inputs,
    )
    return graph.node(
        "SeedVR2PostProcessing",
        id=node_id("core_postprocess"),
        images=decoded.out(0),
        original_resized_images=resized.out(0),
        color_correction_method=color_correction,
    ).out(0)


def _core_image_batch_graph(
    graph: Any,
    *,
    image: Any,
    batch_size: int,
    core_model: str,
    core_vae: str,
    plan: dict[str, Any],
    seed: int,
    steps: int,
    cfg: float,
    sampler_name: str,
    scheduler: str,
    color_correction: str,
    tile_size: int,
    tile_overlap: int,
    weight_dtype: str | None = None,
) -> Any:
    """Upscale unrelated IMAGE batch rows without temporal cross-contamination.

    Native SeedVR2 interprets a four-dimensional IMAGE tensor as the temporal
    axis of one video.  A normal ComfyUI image batch can contain unrelated
    generations, so each row must enter the native pipeline as a one-frame
    sequence.  The heavy model and VAE loaders remain shared, and every row
    keeps the same public base seed.
    """

    loaded_model = graph.node(
        "UNETLoader",
        id="core_model_loader",
        unet_name=core_model,
        weight_dtype=weight_dtype or _core_weight_dtype(core_model),
    ).out(0)
    loaded_vae = graph.node(
        "VAELoader",
        id="core_vae_loader",
        vae_name=core_vae,
    ).out(0)

    outputs: list[Any] = []
    for index in range(batch_size):
        selected = graph.node(
            "ImageFromBatch",
            id=f"core_batch_{index}_input",
            image=image,
            batch_index=index,
            length=1,
        ).out(0)
        outputs.append(
            _core_graph(
                graph,
                image=selected,
                core_model=core_model,
                core_vae=core_vae,
                plan=plan,
                seed=seed,
                steps=steps,
                cfg=cfg,
                sampler_name=sampler_name,
                scheduler=scheduler,
                color_correction=color_correction,
                tile_size=tile_size,
                tile_overlap=tile_overlap,
                loaded_model=loaded_model,
                loaded_vae=loaded_vae,
                id_prefix=f"core_batch_{index}_",
            )
        )

    combined = outputs[0]
    for index, current in enumerate(outputs[1:], start=1):
        combined = graph.node(
            "ImageBatch",
            id=f"core_batch_{index}_merge",
            image1=combined,
            image2=current,
        ).out(0)
    return combined


def _expand_model_upscale(*, image: Any, plan: dict[str, Any], model: Any) -> dict[str, Any]:
    """An upscale model enlarges by its own factor; the result is brought to the size that was asked for."""
    if not _selection_available(model, _upscale_model_options(), NO_UPSCALE_MODEL):
        raise RuntimeError("Choose an installed upscale model. Upscale models belong in ComfyUI's models/upscale_models folder.")
    missing = _missing_runtime_nodes(UPSCALE_MODEL_NODE_IDS)
    if missing:
        raise RuntimeError("Update ComfyUI: these nodes are missing: " + ", ".join(missing))
    graph = _graph_builder_class()()
    loaded = graph.node("UpscaleModelLoader", id="upscale_model_loader", model_name=str(model)).out(0)
    enlarged = graph.node("ImageUpscaleWithModel", id="upscale_model", upscale_model=loaded, image=image).out(0)
    output = graph.node("ImageScale", id="upscale_model_size", image=enlarged, upscale_method="lanczos",
        width=plan["target_width"], height=plan["target_height"], crop="disabled").out(0)
    status = {"status": "prepared", "backend": "upscale-model", "engine": "upscale-model", "media_type": "image",
        "batch_size": plan["batch_size"], "model": str(model), "vae": "Not used", "actual_seed": None, "seed_source": "not-used",
        "requested_scale": round(float(plan["requested_scale"]), 4), "effective_scale": round(float(plan["effective_scale"]), 4),
        "max_edge": plan["max_edge"], "input_size": f"{plan['input_width']} x {plan['input_height']}",
        "target_size": f"{plan['target_width']} x {plan['target_height']}",
        "message": "The upscale model enlarges the picture; SeedVR2 and its seed are not used."}
    return {"ui": {"upscale_studio_status": [status]}, "result": (output, None), "expand": graph.finalize()}


def _expand_rtx_upscale(*, image: Any, plan: dict[str, Any], quality: Any, strength: Any) -> dict[str, Any]:
    """Delegate to an already installed official RTX node, without importing its SDK."""
    if RTX_NODE_ID not in _runtime_node_mappings():
        raise RuntimeError("RTX Video Super Resolution is unavailable. Install the official ComfyUI Nvidia VFX Nodes and its runtime in this Comfy environment; SeedVR2 remains available separately.")
    selected_quality = str(quality)
    if selected_quality not in RTX_QUALITY_OPTIONS or selected_quality not in _runtime_input_options(RTX_NODE_ID, "quality", []):
        raise ValueError("Choose an installed RTX upscaling quality: ULTRA or HIGHBITRATE_ULTRA.")
    if "8-bit RGB" not in _runtime_input_options(RTX_NODE_ID, "image_encoding", []):
        raise RuntimeError("The installed RTX node does not provide the required 8-bit RGB input contract.")
    actual_strength = float(strength)
    if not math.isfinite(actual_strength) or not 0 <= actual_strength <= 1:
        raise ValueError("rtx_strength must be between 0 and 1.")
    width, height = int(plan["target_width"]), int(plan["target_height"])
    if not 1 <= plan["effective_scale"] <= 4 or min(width, height) < 8 or max(width, height) > 8192 or width % 8 or height % 8:
        raise ValueError("RTX upscaling needs a 1–4× effective scale and output dimensions divisible by 8, between 8 and 8192 pixels. Choose a compatible size; output is not silently rounded or resized.")
    graph = _graph_builder_class()()
    output = graph.node(RTX_NODE_ID, id="rtx_super_resolution", images=image,
        resize_type="scale by multiplier", quality=selected_quality, strength=actual_strength,
        image_encoding="8-bit RGB", **{"resize_type.scale": float(plan["effective_scale"])}).out(0)
    status = {"status": "prepared", "backend": "rtx-vsr", "engine": "rtx-vsr",
        "media_type": "image", "batch_size": int(plan["batch_size"]),
        "model": "RTX Video Super Resolution", "vae": "Not used", "vae_mode": "not-used",
        "quality": selected_quality, "strength": actual_strength, "image_encoding": "8-bit RGB",
        "actual_seed": None, "seed_source": "not-used", "attention": "NVIDIA Video Effects",
        "scale_mode": "custom" if plan["requested_scale"] not in (2, 4) else f"{int(plan['requested_scale'])}x",
        "requested_scale": round(float(plan["requested_scale"]), 4), "effective_scale": round(float(plan["effective_scale"]), 4),
        "max_edge": int(plan["max_edge"]), "input_size": f"{plan['input_width']} x {plan['input_height']}",
        "target_size": f"{width} x {height}",
        "message": "The installed official RTX node processes the source frames. SeedVR2 models, VAE, and seed are not used."}
    return {"ui": {"upscale_studio_status": [status]}, "result": (output, None), "expand": graph.finalize()}


def _expand_upscale_studio(
    *,
    image: Any = None,
    core_model: Any = None,
    core_vae: Any = None,
    scale_mode: Any = "4x",
    custom_scale: Any = 4.0,
    max_edge: Any = 4096,
    steps: Any = 1,
    cfg: Any = 1.0,
    sampler_name: Any = "euler",
    scheduler: Any = "simple",
    color_correction: Any = "lab",
    tile_size: Any = DEFAULT_TILE_SIZE,
    tile_overlap: Any = 128,
    seed_value: Any = 0,
    seed: Any | None = None,
    backend: Any = None,
    video: Any = None,
    video_chunk_frames: Any = 0,
    engine: Any = "seedvr2",
    rtx_quality: Any = "ULTRA",
    rtx_strength: Any = 1.0,
    upscale_model: Any = None,
    **legacy_inputs: Any,
) -> dict[str, Any]:
    """Build the native graph; old native-only inputs remain compatible."""

    # API prompts saved before removal may still carry these obsolete fields.
    # Never inspect their paths, devices, extension schemas or model contents.
    selected_engine = str(engine or "seedvr2").strip().casefold()
    if selected_engine not in UPSCALE_ENGINES:
        raise ValueError("engine must be one of: " + ", ".join(UPSCALE_ENGINES))
    if selected_engine == "seedvr2":
        _legacy_backend(backend)
        _reject_removed_selection(core_model, core_vae)
    obsolete = {
        "external_model", "external_vae", "external_device",
        "external_offload_device", "cache_model", "blocks_to_swap", "attention_mode",
    }
    unknown = set(legacy_inputs) - obsolete
    if unknown:
        raise TypeError("Unsupported Upscale Image input: " + ", ".join(sorted(unknown)))

    if image is None and video is None:
        raise ValueError("Connect an image. A video goes to Upscale Video.")
    video_components = None
    if video is not None:
        chunk_frames = int(video_chunk_frames)
        if (isinstance(video_chunk_frames, float) and not video_chunk_frames.is_integer()) or (
            chunk_frames != 0 and (not 5 <= chunk_frames <= 129 or (chunk_frames - 1) % 4)
        ):
            raise ValueError("video_chunk_frames must be 0 (whole clip) or 4n+1 from 5 to 129 (5, 9, 13, …).")
        video_nodes = CORE_VIDEO_NODE_IDS + (CORE_VIDEO_CHUNK_NODE_IDS if chunk_frames else ())
        missing_video_nodes = _missing_runtime_nodes(video_nodes)
        if missing_video_nodes:
            raise RuntimeError("Upscale Video requires native ComfyUI nodes: " + ", ".join(missing_video_nodes))
        video_components = video.get_components()
        image = video_components.images
        frame_rate = float(video_components.frame_rate)
        if not math.isfinite(frame_rate) or not 1 <= frame_rate <= 120:
            raise ValueError("Upscale Video frame rate must be between 1 and 120 FPS.")
    plan = _scale_plan(image, scale_mode, custom_scale, max_edge)
    batch_size = int(plan.get("batch_size", 1))
    if selected_engine == "rtx-vsr":
        return _expand_rtx_upscale(image=image, plan=plan, quality=rtx_quality, strength=rtx_strength)
    if selected_engine == "upscale-model":
        return _expand_model_upscale(image=image, plan=plan, model=upscale_model)
    actual_seed = max(
        0,
        min(MAX_SEED, int(seed_value if seed is None else seed)),
    )
    local_tile_size = int(tile_size)
    local_overlap = int(tile_overlap)
    if local_tile_size != 0 and local_tile_size < 64:
        raise ValueError("tile_size must be 0 (Auto) or at least 64")
    if local_overlap < 0 or (local_tile_size and local_overlap >= local_tile_size):
        raise ValueError("tile_overlap must be zero or less than tile_size")
    if color_correction not in COLOR_CORRECTION_METHODS:
        raise ValueError(
            "color_correction must be one of: "
            + ", ".join(COLOR_CORRECTION_METHODS)
        )

    resolved_backend, reason = _resolve_backend(backend, core_model, core_vae, local_tile_size)
    weight_dtype_decision = _core_weight_dtype_decision(core_model)
    graph = _graph_builder_class()()
    core_arguments = {
        "image": image,
        "core_model": str(core_model),
        "core_vae": str(core_vae),
        "plan": plan,
        "seed": actual_seed,
        "steps": int(steps),
        "cfg": float(cfg),
        "sampler_name": str(sampler_name),
        "scheduler": str(scheduler),
        "color_correction": str(color_correction),
        "tile_size": local_tile_size,
        "tile_overlap": local_overlap,
        "weight_dtype": str(weight_dtype_decision["weight_dtype"]),
    }
    if video is not None:
        output = _core_graph(graph, video_mode=True, video_chunk_frames=chunk_frames or None, **core_arguments)
        video_inputs = {"images": output, "fps": frame_rate}
        if video_components.audio is not None:
            video_inputs["audio"] = video_components.audio
        output_video = graph.node("CreateVideo", id="core_video", **video_inputs).out(0)
    elif batch_size > 1:
        output = _core_image_batch_graph(graph, batch_size=batch_size, **core_arguments)
    else:
        output = _core_graph(graph, **core_arguments)

    limited = plan["effective_scale"] < plan["requested_scale"] - 1e-9
    status = {
        "status": "prepared",
        "backend": resolved_backend,
        "batch_size": batch_size,
        "media_type": "video" if video is not None else "image",
        **({"frame_count": batch_size, "fps": frame_rate, "video_chunk_frames": chunk_frames,
            "temporal_mode": "manual" if chunk_frames else "whole",
            "audio_preserved": video_components.audio is not None} if video is not None else {}),
        "actual_seed": actual_seed,
        "backend_seed": actual_seed,
        "seed_source": "local" if seed is None else "linked",
        "model": str(core_model),
        "vae": str(core_vae),
        "vae_mode": "tiled" if local_tile_size else "auto",
        "attention": _core_attention_backend(),
        "weight_dtype": str(weight_dtype_decision["weight_dtype"]),
        "checkpoint_dtype": weight_dtype_decision["checkpoint_dtype"],
        "weight_dtype_reason": str(weight_dtype_decision["reason"]),
        "scale_mode": str(scale_mode),
        "requested_scale": round(float(plan["requested_scale"]), 4),
        "effective_scale": round(float(plan["effective_scale"]), 4),
        "max_edge": int(plan["max_edge"]),
        "input_size": f"{plan['input_width']} x {plan['input_height']}",
        "target_size": f"{plan['target_width']} x {plan['target_height']}",
        "message": (
            f"{reason}. "
            + (
                "The requested scale was limited by max_edge."
                if limited
                else "The requested scale is used without limiting."
            )
            + (
                (f" Video preserves {batch_size} frames, source FPS and audio; "
                 + (f"manual temporal sampling uses up to {chunk_frames} frames per chunk."
                    if chunk_frames else "the complete clip is sampled together without temporal chunks."))
                if video is not None else f" The {batch_size}-image batch preserves source order."
                if batch_size > 1
                else ""
            )
        ),
    }
    return {
        "ui": {"upscale_studio_status": [status]},
        "result": (output, output_video if video is not None else None),
        "expand": graph.finalize(),
    }

"""One-node SeedVR2 image upscaling with native and extension backends.

Upscale Studio deliberately builds an execution graph instead of importing the
optional SeedVR2 extension.  This keeps the public node usable with ComfyUI's
native SeedVR2 nodes, allows a compatible installed extension to be selected as
a fallback, and never causes a model download as a side effect of execution.
"""

from __future__ import annotations

import importlib
import json
import math
from pathlib import Path
from typing import Any


MAX_SEED = 0xFFFFFFFFFFFFFFFF
EXTERNAL_MAX_SEED = 0xFFFFFFFF

BACKENDS = ("auto", "core", "external")
SCALE_MODES = ("2x", "4x", "custom")
COLOR_CORRECTION_METHODS = ("lab", "wavelet", "adain", "none")
EXTERNAL_ATTENTION_MODES = (
    "sdpa",
    "flash_attn_2",
    "flash_attn_3",
    "sageattn_2",
    "sageattn_3",
)
DEFAULT_TILE_SIZE = 1024

NO_CORE_MODEL = "No native SeedVR2 diffusion model installed"
NO_CORE_VAE = "No native SeedVR2 VAE installed"
NO_EXTERNAL_MODEL = "No external SeedVR2 model installed"
NO_EXTERNAL_VAE = "No external SeedVR2 VAE installed"

CORE_NODE_IDS = (
    "UNETLoader",
    "VAELoader",
    "ImageScaleBy",
    "ImageFromBatch",
    "ImageBatch",
    "SeedVR2Preprocess",
    "VAEEncodeTiled",
    "SeedVR2Conditioning",
    "KSampler",
    "VAEDecodeTiled",
    "SeedVR2PostProcessing",
)
EXTERNAL_NODE_IDS = (
    "SeedVR2LoadDiTModel",
    "SeedVR2LoadVAEModel",
    "SeedVR2VideoUpscaler",
)

_MODEL_SUFFIXES = {".safetensors", ".sft", ".pt", ".pth", ".bin", ".gguf"}

# AUTO uses ComfyUI's compatible FP8-storage/BF16-compute path.  On the tested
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


def _folder_paths_module() -> Any | None:
    try:
        return importlib.import_module("folder_paths")
    except Exception:
        return None


def _external_roots(folder_paths: Any | None = None) -> list[Path]:
    folder_paths = folder_paths if folder_paths is not None else _folder_paths_module()
    roots: list[Path] = []
    if folder_paths is not None:
        getter = getattr(folder_paths, "get_folder_paths", None)
        if callable(getter):
            for category in ("seedvr2", "SEEDVR2"):
                try:
                    roots.extend(Path(value) for value in getter(category))
                except Exception:
                    pass
        models_dir = getattr(folder_paths, "models_dir", None)
        if models_dir:
            roots.append(Path(models_dir) / "SEEDVR2")
    unique: list[Path] = []
    seen: set[str] = set()
    for root in roots:
        key = str(root).casefold()
        if key not in seen:
            seen.add(key)
            unique.append(root)
    return unique


def _external_physical_files() -> dict[str, Path]:
    """Return only files already present on disk.

    The optional extension advertises downloadable registry entries in its
    combo schema.  Upscale Studio must not expose those entries because merely
    executing the extension loader can otherwise initiate a download.
    """

    folder_paths = _folder_paths_module()
    result: dict[str, Path] = {}
    if folder_paths is not None:
        get_names = getattr(folder_paths, "get_filename_list", None)
        get_full_path = getattr(folder_paths, "get_full_path", None)
        if callable(get_names) and callable(get_full_path):
            for category in ("seedvr2", "SEEDVR2"):
                try:
                    names = get_names(category)
                except Exception:
                    names = []
                for raw_name in names:
                    name = str(raw_name)
                    try:
                        full_path = get_full_path(category, name)
                    except Exception:
                        full_path = None
                    if full_path:
                        path = Path(full_path)
                        if path.is_file() and path.suffix.casefold() in _MODEL_SUFFIXES:
                            result[name.replace("\\", "/")] = path

    for root in _external_roots(folder_paths):
        if not root.is_dir():
            continue
        try:
            files = root.rglob("*")
            for path in files:
                if not path.is_file() or path.suffix.casefold() not in _MODEL_SUFFIXES:
                    continue
                try:
                    name = path.relative_to(root).as_posix()
                except ValueError:
                    name = path.name
                result.setdefault(name, path)
        except OSError:
            continue
    return result


def _external_model_options(
    physical_files: dict[str, Path] | None = None,
) -> list[str]:
    physical_files = (
        physical_files
        if physical_files is not None
        else _external_physical_files()
    )
    models = [
        name
        for name in physical_files
        if "vae" not in Path(name).name.casefold()
        and "seedvr" in Path(name).name.casefold()
    ]
    return sorted(
        dict.fromkeys(models),
        key=lambda name: (
            0 if "q8_0" in name.casefold() else 1,
            0 if "7b" in name.casefold() else 1,
            0 if "q4" in name.casefold() else 1,
            name.casefold(),
        ),
    ) or [NO_EXTERNAL_MODEL]


def _external_vae_options(
    physical_files: dict[str, Path] | None = None,
) -> list[str]:
    physical_files = (
        physical_files
        if physical_files is not None
        else _external_physical_files()
    )
    vaes = [
        name
        for name in physical_files
        if "vae" in Path(name).name.casefold()
    ]
    return sorted(
        dict.fromkeys(vaes),
        key=lambda name: (
            0 if "ema_vae" in name.casefold() else 1,
            0 if "fp16" in name.casefold() else 1,
            name.casefold(),
        ),
    ) or [NO_EXTERNAL_VAE]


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
    ``fp16_unet``.  Upscale Studio may override that known process-wide policy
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
    """Choose a local UNETLoader dtype for native SeedVR2 AUTO execution.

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


def _external_sage2_available() -> bool:
    """Return whether the external SeedVR2 SageAttention2 entry point exists."""

    try:
        module = importlib.import_module("sageattention")
    except Exception:
        return False
    return callable(getattr(module, "sageattn_varlen", None))


def _external_attention_default(options: list[str]) -> str:
    """Prefer SageAttention2 only when the external engine can really call it."""

    if "sageattn_2" in options and _external_sage2_available():
        return "sageattn_2"
    return _preferred_default(options, "sdpa")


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


def _core_capability(core_model: Any, core_vae: Any) -> tuple[bool, str]:
    missing_nodes = _missing_runtime_nodes(CORE_NODE_IDS)
    reasons: list[str] = []
    if missing_nodes:
        reasons.append("missing native nodes: " + ", ".join(missing_nodes))
    if not _selection_available(core_model, _core_model_options(), NO_CORE_MODEL):
        reasons.append("no selected native SeedVR2 diffusion model is installed")
    if not _selection_available(core_vae, _core_vae_options(), NO_CORE_VAE):
        reasons.append("no selected native SeedVR2 VAE is installed")
    return (not reasons, "; ".join(reasons) or "native SeedVR2 is ready")


def _external_capability(
    external_model: Any,
    external_vae: Any,
) -> tuple[bool, str]:
    missing_nodes = _missing_runtime_nodes(EXTERNAL_NODE_IDS)
    physical_files = _external_physical_files()
    reasons: list[str] = []
    if missing_nodes:
        reasons.append("missing extension nodes: " + ", ".join(missing_nodes))
    if not _selection_available(
        external_model,
        _external_model_options(physical_files),
        NO_EXTERNAL_MODEL,
    ):
        reasons.append("no selected external SeedVR2 model is installed")
    if not _selection_available(
        external_vae,
        _external_vae_options(physical_files),
        NO_EXTERNAL_VAE,
    ):
        reasons.append("no selected external SeedVR2 VAE is installed")
    return (not reasons, "; ".join(reasons) or "external SeedVR2 is ready")


def _resolve_backend(
    backend: Any,
    core_model: Any,
    core_vae: Any,
    external_model: Any,
    external_vae: Any,
) -> tuple[str, str]:
    requested = str(backend or "").strip().casefold()
    if requested not in BACKENDS:
        raise ValueError(f"backend must be one of: {', '.join(BACKENDS)}")

    if requested == "core":
        core_ready, core_reason = _core_capability(core_model, core_vae)
        if not core_ready:
            raise RuntimeError(
                "Upscale Studio core backend is unavailable: "
                f"{core_reason}. Install the required files manually; "
                "Upscale Studio never downloads models automatically."
            )
        return "core", "CORE was selected explicitly"
    if requested == "external":
        external_ready, external_reason = _external_capability(
            external_model,
            external_vae,
        )
        if not external_ready:
            raise RuntimeError(
                "Upscale Studio external backend is unavailable: "
                f"{external_reason}. Install the required files manually; "
                "Upscale Studio never downloads models automatically."
            )
        return "external", "EXTERNAL was selected explicitly"

    # AUTO is deliberately ordered.  The native path is preferred, so there
    # is no reason to scan extension inventories or schemas when it is ready.
    core_ready, core_reason = _core_capability(core_model, core_vae)
    if core_ready:
        return "core", "AUTO selected the installed native SeedVR2 backend"
    external_ready, external_reason = _external_capability(
        external_model,
        external_vae,
    )
    if external_ready:
        return "external", "AUTO selected the installed external SeedVR2 backend"
    raise RuntimeError(
        "Upscale Studio found no usable SeedVR2 backend. "
        f"Core: {core_reason}. External: {external_reason}. "
        "Install the required files manually; Upscale Studio never downloads "
        "models automatically."
    )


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
        raise ValueError("Upscale Studio expects an IMAGE tensor.")
    shape = getattr(image, "shape", ())
    if len(shape) != 4:
        raise ValueError("Upscale Studio expects an IMAGE tensor.")
    batch_size = int(shape[0])
    if batch_size < 1:
        raise ValueError("Upscale Studio received an empty image batch.")
    height, width = int(shape[1]), int(shape[2])
    if height <= 0 or width <= 0:
        raise ValueError("Upscale Studio received an empty image.")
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
    encoded = graph.node(
        "VAEEncodeTiled",
        id=node_id("core_encode"),
        pixels=preprocessed.out(0),
        vae=loaded_vae,
        tile_size=tile_size,
        overlap=tile_overlap,
        temporal_size=4096,
        temporal_overlap=8,
    )
    conditioned = graph.node(
        "SeedVR2Conditioning",
        id=node_id("core_conditioning"),
        model=loaded_model,
        vae_conditioning=encoded.out(0),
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
        latent_image=encoded.out(0),
        denoise=1.0,
    )
    decoded = graph.node(
        "VAEDecodeTiled",
        id=node_id("core_decode"),
        samples=sampled.out(0),
        vae=loaded_vae,
        tile_size=tile_size,
        overlap=tile_overlap,
        temporal_size=4096,
        temporal_overlap=8,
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
    keeps the same public base seed, matching the external backend's one-frame
    chunk behavior.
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


def _external_backend_seed(seed: Any) -> int:
    """Fold AWIW's public uint64 seed to the external node's uint32 range."""

    return int(seed) % (EXTERNAL_MAX_SEED + 1)


def _external_graph(
    graph: Any,
    *,
    image: Any,
    external_model: str,
    external_vae: str,
    plan: dict[str, Any],
    seed: int,
    color_correction: str,
    tile_size: int,
    tile_overlap: int,
    external_device: str,
    external_offload_device: str,
    cache_model: bool,
    blocks_to_swap: int,
    attention_mode: str,
) -> Any:
    if cache_model and external_offload_device == "none":
        raise ValueError(
            "External cache_model requires an offload device; choose CPU or "
            "disable model caching."
        )
    if int(blocks_to_swap) > 0 and (
        external_offload_device == "none"
        or external_offload_device == external_device
    ):
        raise ValueError(
            "External BlockSwap requires an offload device different from the "
            "inference device; choose CPU or another device, or set blocks_to_swap to 0."
        )
    dit = graph.node(
        "SeedVR2LoadDiTModel",
        id="external_dit_loader",
        model=external_model,
        device=external_device,
        offload_device=external_offload_device,
        cache_model=cache_model,
        blocks_to_swap=blocks_to_swap,
        swap_io_components=False,
        attention_mode=attention_mode,
    )
    vae = graph.node(
        "SeedVR2LoadVAEModel",
        id="external_vae_loader",
        model=external_vae,
        device=external_device,
        offload_device=external_offload_device,
        cache_model=cache_model,
        encode_tiled=True,
        encode_tile_size=tile_size,
        encode_tile_overlap=tile_overlap,
        decode_tiled=True,
        decode_tile_size=tile_size,
        decode_tile_overlap=tile_overlap,
        tile_debug="false",
    )
    return graph.node(
        "SeedVR2VideoUpscaler",
        id="external_upscale",
        image=image,
        dit=dit.out(0),
        vae=vae.out(0),
        # The optional SeedVR2 v2.5 node validates seeds as uint32 while
        # AWIW's public seed socket follows ComfyUI's uint64 range. Fold only
        # at this backend boundary so native KSampler keeps the full seed.
        seed=_external_backend_seed(seed),
        resolution=int(plan["short_edge_resolution"]),
        max_resolution=(
            int(plan["max_edge"])
            if int(plan["max_edge"]) > 0
            else max(int(plan["target_width"]), int(plan["target_height"]))
        ),
        # The extension's batch_size is frames per processing chunk, not the
        # number of input IMAGE rows.  One-frame chunks keep unrelated ComfyUI
        # batch images independent while retaining their original order.
        batch_size=1,
        uniform_batch_size=False,
        temporal_overlap=0,
        prepend_frames=0,
        color_correction=color_correction,
        input_noise_scale=0.0,
        latent_noise_scale=0.0,
        offload_device=external_offload_device,
        enable_debug=False,
    ).out(0)


def _expand_upscale_studio(
    *,
    image: Any,
    backend: Any,
    core_model: Any,
    core_vae: Any,
    external_model: Any,
    external_vae: Any,
    scale_mode: Any,
    custom_scale: Any,
    max_edge: Any,
    steps: Any,
    cfg: Any,
    sampler_name: Any,
    scheduler: Any,
    color_correction: Any,
    tile_size: Any,
    tile_overlap: Any,
    external_device: Any,
    external_offload_device: Any,
    cache_model: Any,
    blocks_to_swap: Any,
    attention_mode: Any,
    seed_value: Any = 0,
    seed: Any | None = None,
) -> dict[str, Any]:
    """Build the current Upscale Studio graph for every public API surface."""

    plan = _scale_plan(image, scale_mode, custom_scale, max_edge)
    batch_size = int(plan.get("batch_size", 1))
    actual_seed = max(
        0,
        min(MAX_SEED, int(seed_value if seed is None else seed)),
    )
    local_tile_size = int(tile_size)
    local_overlap = int(tile_overlap)
    if local_tile_size < 64:
        raise ValueError("tile_size must be at least 64")
    if local_overlap < 0 or local_overlap >= local_tile_size:
        raise ValueError("tile_overlap must be zero or less than tile_size")
    if color_correction not in COLOR_CORRECTION_METHODS:
        raise ValueError(
            "color_correction must be one of: "
            + ", ".join(COLOR_CORRECTION_METHODS)
        )

    resolved_backend, reason = _resolve_backend(
        backend,
        core_model,
        core_vae,
        external_model,
        external_vae,
    )
    backend_seed = (
        actual_seed
        if resolved_backend == "core"
        else _external_backend_seed(actual_seed)
    )
    weight_dtype_decision: dict[str, Any] | None = None
    if resolved_backend == "core":
        weight_dtype_decision = _core_weight_dtype_decision(core_model)

    graph = _graph_builder_class()()
    if resolved_backend == "core":
        assert weight_dtype_decision is not None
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
        if batch_size > 1:
            output = _core_image_batch_graph(
                graph,
                batch_size=batch_size,
                **core_arguments,
            )
        else:
            output = _core_graph(graph, **core_arguments)
        selected_model, selected_vae = str(core_model), str(core_vae)
        selected_attention = _core_attention_backend()
        selected_weight_dtype = str(weight_dtype_decision["weight_dtype"])
        checkpoint_dtype = weight_dtype_decision["checkpoint_dtype"]
        weight_dtype_reason = str(weight_dtype_decision["reason"])
    else:
        output = _external_graph(
            graph,
            image=image,
            external_model=str(external_model),
            external_vae=str(external_vae),
            plan=plan,
            seed=actual_seed,
            color_correction=str(color_correction),
            tile_size=local_tile_size,
            tile_overlap=local_overlap,
            external_device=str(external_device),
            external_offload_device=str(external_offload_device),
            cache_model=bool(cache_model),
            blocks_to_swap=int(blocks_to_swap),
            attention_mode=str(attention_mode),
        )
        selected_model, selected_vae = str(external_model), str(external_vae)
        selected_attention = f"{attention_mode} · external"
        selected_weight_dtype = "external-managed"
        checkpoint_dtype = None
        weight_dtype_reason = "The external engine manages model precision."

    limited = plan["effective_scale"] < plan["requested_scale"] - 1e-9
    status = {
        "status": "complete",
        "backend": resolved_backend,
        "batch_size": batch_size,
        "actual_seed": actual_seed,
        "backend_seed": backend_seed,
        "seed_source": "local" if seed is None else "linked",
        "model": selected_model,
        "vae": selected_vae,
        "attention": selected_attention,
        "weight_dtype": selected_weight_dtype,
        "checkpoint_dtype": checkpoint_dtype,
        "weight_dtype_reason": weight_dtype_reason,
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
                f" The {batch_size}-image batch preserves source order."
                if batch_size > 1
                else ""
            )
        ),
    }
    return {
        "ui": {"upscale_studio_status": [status]},
        "result": (output,),
        "expand": graph.finalize(),
    }

"""Unified ComfyUI model, text encoder, and VAE loading.

The component intentionally delegates actual loading to ComfyUI's native
loader nodes.  This keeps device placement, model caching, and future loader
fixes inside ComfyUI while Model Studio owns only selection and reusable bundle
metadata.
"""

from __future__ import annotations

import asyncio
import copy
import fnmatch
import hashlib
import inspect
import importlib.util
import json
import threading
import uuid
from collections.abc import Mapping
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path
from typing import Any

try:
    from ..._awiw_core.asset_names import recover_catalog_name
    from ..._awiw_core.atomic_io import atomic_replace
    from ..._awiw_core.http import request_json_object
    from ..._awiw_core.model_paths import auxiliary_model_roots
    from ..._awiw_core.storage_migration import (
        awiw_storage_path,
        legacy_storage_path,
        resolve_storage_path,
    )
except ImportError:  # Direct imports used by tests and standalone tooling.
    from _awiw_core.asset_names import recover_catalog_name
    from _awiw_core.atomic_io import atomic_replace
    from _awiw_core.http import request_json_object
    from _awiw_core.model_paths import auxiliary_model_roots
    from _awiw_core.storage_migration import (
        awiw_storage_path,
        legacy_storage_path,
        resolve_storage_path,
    )


API_BASE = "/anythingwhatiwant/model-studio"
PRESET_API = f"{API_BASE}/presets"
DOCUMENT_VERSION = 1
PROFILE_SCHEMA_VERSION = 2
CONTEXT_SCHEMA_VERSION = 2
MODEL_STUDIO_MANUAL_PRESET_ID = "manual"

SOURCE_KINDS = ("checkpoint", "diffusion")
WEIGHT_DTYPES = ("default", "fp8_e4m3fn", "fp8_e4m3fn_fast", "fp8_e5m2")
CLIP_MODES = ("embedded", "single", "dual")
FUTURE_CLIP_MODES = (*CLIP_MODES, "triple", "quadruple")
VAE_MODES = ("embedded", "external")
CONTEXT_CHANNELS = ("main", "refiner", "upscale", "custom")
CLIP_DEVICES = ("default", "cpu")

SINGLE_CLIP_TYPES = (
    "stable_diffusion",
    "stable_cascade",
    "sd3",
    "stable_audio",
    "mochi",
    "ltxv",
    "pixart",
    "cosmos",
    "lumina2",
    "wan",
    "hidream",
    "chroma",
    "ace",
    "omnigen2",
    "qwen_image",
    "hunyuan_image",
    "flux2",
    "flux3",
    "ovis",
    "longcat_image",
    "cogvideox",
    "lens",
    "pixeldit",
    "ideogram4",
    "boogu",
    "krea2",
    "moss_image",
)
DUAL_CLIP_TYPES = (
    "sdxl",
    "sd3",
    "flux",
    "hunyuan_video",
    "hidream",
    "hunyuan_image",
    "hunyuan_video_15",
    "kandinsky5",
    "kandinsky5_image",
    "ltxv",
    "newbie",
    "ace",
)
CLIP_TYPES = tuple(dict.fromkeys((*SINGLE_CLIP_TYPES, *DUAL_CLIP_TYPES)))

NO_CHECKPOINT = "__awiw_no_checkpoints_found__"
NO_DIFFUSION_MODEL = "__awiw_no_diffusion_models_found__"
NO_TEXT_ENCODER = "__awiw_no_text_encoders_found__"
NO_VAE = "__awiw_no_vae_files_found__"
SENTINELS = {NO_CHECKPOINT, NO_DIFFUSION_MODEL, NO_TEXT_ENCODER, NO_VAE}

_LOCK = threading.RLock()
_CATALOG_READS: ContextVar[dict[tuple[str, str], Any] | None] = ContextVar(
    "model_studio_catalog_reads", default=None
)


@contextmanager
def _catalog_read_scope():
    """Reuse catalog/schema reads within one operation, never across requests."""

    if _CATALOG_READS.get() is not None:
        yield
        return
    token = _CATALOG_READS.set({})
    try:
        yield
    finally:
        _CATALOG_READS.reset(token)


def _catalog_read(kind: str, name: str, read):
    cache = _CATALOG_READS.get()
    if cache is None:
        return read()
    key = (kind, name)
    if key not in cache:
        cache[key] = read()
    return cache[key]
web = None


def _exact_filename_patterns(*filenames: str) -> list[str]:
    """Match exact basenames at the root or below either path separator."""

    return [
        pattern
        for filename in filenames
        for pattern in (filename, f"*/{filename}", f"*\\{filename}")
    ]


BUILTIN_PROFILE_SPECS: tuple[dict[str, Any], ...] = (
    *(
        {
            "id": f"builtin:{identity}",
            "name": label,
            "family_hint": "MOSS-Image",
            "runtime_module": "comfy.ldm.moss_image.model",
            "source_kind": "diffusion",
            "model": {
                "asset": "diffusion_models",
                "patterns": _exact_filename_patterns(*filenames),
                "pattern_groups": [_exact_filename_patterns(filename) for filename in filenames],
            },
            "clip": {
                "mode": "single", "type": "moss_image",
                "encoders": [{"patterns": _exact_filename_patterns("qwen3.5_9b_bf16.safetensors")}],
            },
            "vae": {"mode": "external", "patterns": _exact_filename_patterns("flux2-vae_small.safetensors")},
            "description": "Native MOSS-Image bundle: BF16 or INT8 diffusion, separate Qwen3.5 9B BF16 encoder and FLUX.2 small VAE. File size is not a VRAM requirement; other formats need separate validation.",
        }
        for identity, label, filenames in (
            ("moss-image-sft", "MOSS-Image SFT", ("moss_image_sft_bf16.safetensors", "moss_image_sft_int8_convrot.safetensors")),
        )
    ),
    {
        "id": "builtin:generic-checkpoint",
        "name": "Generic Checkpoint",
        "family_hint": "Checkpoint",
        "source_kind": "checkpoint",
        "model": {"asset": "checkpoints", "patterns": ["*.safetensors", "*.ckpt", "*.pt"]},
        "clip": {"mode": "embedded", "type": "stable_diffusion", "encoders": []},
        "vae": {"mode": "embedded", "patterns": []},
        "description": "Use a checkpoint's embedded MODEL, CLIP, and VAE when available.",
    },
    {
        "id": "builtin:krea2",
        "name": "Krea2",
        "family_hint": "Krea2",
        "source_kind": "diffusion",
        "model": {
            "asset": "diffusion_models",
            "patterns": ["*krea2_turbo_bf16.safetensors"],
        },
        "clip": {
            "mode": "single",
            "type": "krea2",
            "encoders": [
                {
                    "patterns": [
                        "*qwen3vl_4b_bf16.safetensors",
                        "*qwen3vl_4b_fp8_scaled.safetensors",
                    ],
                    # Prefer the official BF16 encoder when both variants are
                    # installed, but accept the commonly shipped FP8-scaled
                    # encoder instead of marking the whole profile missing.
                    "pattern_groups": [
                        ["*qwen3vl_4b_bf16.safetensors"],
                        ["*qwen3vl_4b_fp8_scaled.safetensors"],
                    ],
                },
            ],
        },
        "vae": {
            "mode": "external",
            "patterns": ["*qwen_image_vae.safetensors"],
        },
        "description": "Krea2 diffusion-model bundle candidates; review every ambiguous match.",
    },
    {
        "id": "builtin:chroma",
        "name": "Chroma",
        "family_hint": "Chroma",
        "source_kind": "diffusion",
        "model": {
            "asset": "diffusion_models",
            "patterns": ["*chroma_v10hd.safetensors"],
        },
        "clip": {
            "mode": "single",
            "type": "chroma",
            "encoders": [
                {"patterns": ["*t5xxl_fp16.safetensors"]},
            ],
        },
        "vae": {
            "mode": "external",
            "patterns": ["*diffusion_pytorch_model.safetensors"],
        },
        "description": "Chroma diffusion-model candidates with an external encoder and VAE.",
    },
    {
        "id": "builtin:flux1-dev",
        "name": "Flux.1 Dev",
        "family_hint": "Flux.1",
        "source_kind": "diffusion",
        "model": {
            "asset": "diffusion_models",
            "patterns": ["*flux_dev.safetensors", "*flux1-dev.safetensors"],
        },
        "clip": {
            "mode": "dual",
            "type": "flux",
            "encoders": [
                {"patterns": ["*clip_l.safetensors"]},
                {"patterns": ["*t5xxl_fp16.safetensors"]},
            ],
        },
        "vae": {
            "mode": "external",
            "patterns": ["ae.safetensors", "*/ae.safetensors", "*\\ae.safetensors"],
        },
        "description": "Flux.1 Dev with CLIP-L, T5XXL FP16, and the Flux AE.",
    },
    {
        "id": "builtin:flux2-klein-9b",
        "name": "Flux.2 Klein 9B",
        "family_hint": "Flux.2",
        "source_kind": "diffusion",
        "model": {
            "asset": "diffusion_models",
            "patterns": ["*flux2klein_9b.safetensors", "*flux2-klein-9b.safetensors"],
        },
        "clip": {
            "mode": "single",
            "type": "flux2",
            "encoders": [
                {"patterns": ["*qwen_3_8b.safetensors"]},
            ],
        },
        "vae": {
            "mode": "external",
            "patterns": ["*flux2-vae.safetensors"],
        },
        "description": "Flux.2 Klein 9B with its Qwen 3 8B encoder and Flux.2 VAE.",
    },
    {
        "id": "builtin:flux3-image-klein",
        "name": "FLUX.3 Image Klein",
        "family_hint": "Flux.3",
        "runtime_module": "comfy.ldm.flux3.model",
        "source_kind": "diffusion",
        "model": {
            "asset": "diffusion_models",
            # Exact distilled filenames only: base checkpoints need a different
            # sampling baseline. Prefer the broadly compatible INT8 variant.
            "patterns": _exact_filename_patterns(
                "flux3-image-klein-int8-convrot.safetensors",
                "flux3-image-klein-bf16.safetensors",
                "flux3-image-klein-nvfp4.safetensors",
            ),
            "pattern_groups": [
                _exact_filename_patterns("flux3-image-klein-int8-convrot.safetensors"),
                _exact_filename_patterns("flux3-image-klein-bf16.safetensors"),
                _exact_filename_patterns("flux3-image-klein-nvfp4.safetensors"),
            ],
        },
        "clip": {
            "mode": "single",
            "type": "flux3",
            "encoders": [{
                "patterns": _exact_filename_patterns(
                    "qwen3vl_4b_int8_convrot.safetensors",
                    "qwen3vl_4b_bf16.safetensors",
                ),
                "pattern_groups": [
                    _exact_filename_patterns("qwen3vl_4b_int8_convrot.safetensors"),
                    _exact_filename_patterns("qwen3vl_4b_bf16.safetensors"),
                ],
            }],
        },
        "vae": {
            "mode": "external",
            "patterns": _exact_filename_patterns("flux2-vae.safetensors"),
        },
        "description": "Official FLUX.3 Image Klein distilled bundle with Qwen3-VL 4B and Flux.2 VAE. NVFP4 requires a Blackwell GPU; use INT8 for broader GPU support.",
    },
    {
        "id": "builtin:anima-base-v1",
        "name": "Anima Base v1.0",
        "family_hint": "Anima",
        "source_kind": "diffusion",
        "model": {
            "asset": "diffusion_models",
            "patterns": _exact_filename_patterns(
                "anima-base-v1.0.safetensors",
                "anima_baseV10.safetensors",
            ),
        },
        "clip": {
            "mode": "single",
            "type": "stable_diffusion",
            "encoders": [
                {"patterns": _exact_filename_patterns("qwen_3_06b_base.safetensors")},
            ],
        },
        "vae": {
            "mode": "external",
            "patterns": _exact_filename_patterns("qwen_image_vae.safetensors"),
        },
        "description": "Official Anima Base v1.0 split-file loader bundle.",
    },
    {
        "id": "builtin:z-image-base",
        "name": "Z-Image Base",
        "family_hint": "Z-Image Base",
        "source_kind": "diffusion",
        "model": {
            "asset": "diffusion_models",
            "patterns": _exact_filename_patterns(
                "z_image_bf16.safetensors",
                "zImageBase_base.safetensors",
            ),
        },
        "clip": {
            "mode": "single",
            "type": "lumina2",
            "encoders": [
                {"patterns": _exact_filename_patterns("qwen_3_4b.safetensors")},
            ],
        },
        "vae": {
            "mode": "external",
            "patterns": _exact_filename_patterns("ae.safetensors"),
        },
        "description": "Official Z-Image Base split-file loader bundle.",
    },
    {
        "id": "builtin:z-image-turbo",
        "name": "Z-Image Turbo",
        "family_hint": "Z-Image Turbo",
        "source_kind": "diffusion",
        "model": {
            "asset": "diffusion_models",
            "patterns": _exact_filename_patterns(
                "z_image_turbo_bf16.safetensors",
                "zImageTurbo_turbo.safetensors",
            ),
        },
        "clip": {
            "mode": "single",
            "type": "lumina2",
            "encoders": [
                {"patterns": _exact_filename_patterns("qwen_3_4b.safetensors")},
            ],
        },
        "vae": {
            "mode": "external",
            "patterns": _exact_filename_patterns("ae.safetensors"),
        },
        "description": "Official Z-Image Turbo split-file loader bundle.",
    },
    {
        "id": "builtin:qwen-image-2.1",
        "name": "Qwen Image 2.1",
        "family_hint": "Qwen Image 2.1",
        "source_kind": "diffusion",
        "runtime_module": "comfy.text_encoders.qwen_image21",
        "model": {
            "asset": "diffusion_models",
            "patterns": _exact_filename_patterns(
                "qwen_image_2.1_int8_convrot.safetensors",
                "qwen_image_2.1_bf16.safetensors",
            ),
            "pattern_groups": [
                _exact_filename_patterns("qwen_image_2.1_int8_convrot.safetensors"),
                _exact_filename_patterns("qwen_image_2.1_bf16.safetensors"),
            ],
        },
        "clip": {"mode": "single", "type": "qwen_image", "encoders": [
            {
                "patterns": _exact_filename_patterns(
                    "qwen3vl_8b_int8_convrot.safetensors",
                    "qwen3vl_8b_bf16.safetensors",
                ),
                "pattern_groups": [
                    _exact_filename_patterns("qwen3vl_8b_int8_convrot.safetensors"),
                    _exact_filename_patterns("qwen3vl_8b_bf16.safetensors"),
                ],
            }
        ]},
        "vae": {"mode": "external", "patterns": _exact_filename_patterns("qwen_image_2.1_vae_bf16.safetensors")},
        "description": "Official Qwen Image 2.1 bundle. Requires ComfyUI with native Qwen Image 2.1 support; earlier Qwen encoders and VAEs are not interchangeable.",
        "source_url": "https://raw.githubusercontent.com/Comfy-Org/workflow_templates/main/templates/image_qwen_image_2_1_t2i.json",
    },
    {
        "id": "builtin:qwen-image",
        "name": "Qwen Image",
        "family_hint": "Qwen Image",
        "source_kind": "diffusion",
        "model": {
            "asset": "diffusion_models",
            "patterns": _exact_filename_patterns("qwen_image_fp8_e4m3fn.safetensors"),
        },
        "clip": {
            "mode": "single",
            "type": "qwen_image",
            "encoders": [
                {
                    "patterns": _exact_filename_patterns(
                        "qwen_2.5_vl_7b_fp8_scaled.safetensors"
                    )
                },
            ],
        },
        "vae": {
            "mode": "external",
            "patterns": _exact_filename_patterns("qwen_image_vae.safetensors"),
        },
        "description": "Official Qwen Image split-file loader bundle.",
    },
    {
        "id": "builtin:ideogram4",
        "name": "Ideogram 4",
        "family_hint": "Ideogram 4",
        "source_kind": "diffusion",
        "model": {
            "asset": "diffusion_models",
            "patterns": _exact_filename_patterns("ideogram4_fp8_scaled.safetensors"),
        },
        "secondary_model": {
            "asset": "diffusion_models",
            "role": "unconditional",
            "patterns": _exact_filename_patterns(
                "ideogram4_unconditional_fp8_scaled.safetensors"
            ),
        },
        "clip": {
            "mode": "single",
            "type": "ideogram4",
            "encoders": [
                {
                    "patterns": _exact_filename_patterns(
                        "qwen3vl_8b_fp8_scaled.safetensors"
                    )
                },
            ],
        },
        "vae": {
            "mode": "external",
            "patterns": _exact_filename_patterns("flux2-vae.safetensors"),
        },
        "description": (
            "Official Ideogram 4 bundle with separate primary and secondary "
            "diffusion models; use ComfyUI's native dual-model "
            "Ideogram sampling path."
        ),
    },
)
_RESERVED_PROFILE_NAMES = {
    spec["name"].casefold(): spec["name"] for spec in BUILTIN_PROFILE_SPECS
}


class PresetExistsError(ValueError):
    def __init__(self, preset: str):
        super().__init__(f"Preset already exists: {preset}")
        self.preset = preset


class PresetRevisionError(ValueError):
    def __init__(self, current_revision: str):
        super().__init__("Model bundle library changed; refresh and try again")
        self.current_revision = current_revision


class PresetRevisionRequiredError(ValueError):
    def __init__(self):
        super().__init__("expected_revision is required")


def _default_library_path() -> Path:
    owned = awiw_storage_path("ModelStudio", "model_presets.json")
    if owned is not None:
        return owned
    try:
        import folder_paths

        getter = getattr(folder_paths, "get_user_directory", None)
        directory = getter() if callable(getter) else getattr(folder_paths, "user_directory", None)
        if directory:
            storage_root = Path(directory) / "Anythingwhatiwant"
            official_path = storage_root / "ModelStudio" / "model_presets.json"
            return resolve_storage_path(
                legacy_storage_path(
                    storage_root,
                    "model_studio",
                    "model_presets.json",
                ),
                official_path,
            )
    except (ImportError, OSError, TypeError):
        pass
    return Path(__file__).resolve().parent / "data" / "model_presets.json"


LIBRARY_PATH = _default_library_path()


def _clean_text(value: Any, field: str, maximum: int, *, required: bool = True) -> str:
    if not isinstance(value, str):
        raise ValueError(f"{field} must be text")
    cleaned = " ".join(value.strip().split()) if field != "description" else value.strip()
    if required and not cleaned:
        raise ValueError(f"{field} must not be empty")
    if len(cleaned) > maximum or any(ord(character) < 32 and character not in "\n\t" for character in cleaned):
        raise ValueError(f"{field} must be {maximum} characters or fewer")
    return cleaned


def _clean_optional_asset(value: Any, field: str) -> str:
    if value is None:
        return ""
    if not isinstance(value, str):
        raise ValueError(f"{field} must be text")
    # Folder-relative asset names are identities. Preserve internal whitespace
    # exactly instead of normalizing it into a potentially different filename.
    cleaned = value.strip()
    if len(cleaned) > 500 or any(ord(character) < 32 for character in cleaned):
        raise ValueError(f"{field} must be a valid file identity")
    if cleaned in SENTINELS:
        return ""
    return cleaned


def _clean_enum(value: Any, field: str, choices: tuple[str, ...]) -> str:
    if value not in choices:
        raise ValueError(f"{field} must be one of: {', '.join(choices)}")
    return str(value)


def _mode_encoder_count(mode: str) -> int:
    return {"embedded": 0, "single": 1, "dual": 2, "triple": 3, "quadruple": 4}[mode]


def _asset_basename(value: str) -> str:
    return value.replace("\\", "/").rsplit("/", 1)[-1].casefold()


def _requires_secondary_diffusion(diffusion_name: str) -> bool:
    return _asset_basename(diffusion_name) == "ideogram4_fp8_scaled.safetensors"


@_catalog_read_scope()
def _normalize_bundle(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise ValueError("settings must be an object")
    source_kind = _clean_enum(value.get("source_kind"), "source_kind", SOURCE_KINDS)
    weight_dtype = _clean_enum(
        value.get("weight_dtype", "default"), "weight_dtype", _weight_dtypes()
    )
    clip_mode = _clean_enum(value.get("clip_mode"), "clip_mode", FUTURE_CLIP_MODES)
    vae_mode = _clean_enum(value.get("vae_mode"), "vae_mode", VAE_MODES)
    context_channel = _clean_enum(
        value.get("context_channel", "main"), "context_channel", CONTEXT_CHANNELS
    )
    clip_device = _clean_enum(
        value.get("clip_device", "default"), "clip_device", _clip_devices()
    )
    clip_type = _clean_text(value.get("clip_type", "stable_diffusion"), "clip_type", 80)

    checkpoint_name = _clean_optional_asset(value.get("checkpoint_name"), "checkpoint_name")
    diffusion_name = _clean_optional_asset(value.get("diffusion_name"), "diffusion_name")
    secondary_diffusion_name = _clean_optional_asset(
        value.get("secondary_diffusion_name"), "secondary_diffusion_name"
    )
    vae_name = _clean_optional_asset(value.get("vae_name"), "vae_name")
    custom_channel = _clean_text(
        value.get("custom_channel", ""), "custom_channel", 80, required=False
    )

    raw_encoders = value.get("encoder_names")
    if raw_encoders is None:
        raw_encoders = [value.get(f"clip_name{index}", "") for index in range(1, 5)]
    if not isinstance(raw_encoders, (list, tuple)):
        raise ValueError("encoder_names must be an array")
    encoder_names = [
        _clean_optional_asset(item, f"clip_name{index}")
        for index, item in enumerate(raw_encoders[:4], start=1)
    ]
    encoder_names.extend([""] * (4 - len(encoder_names)))
    count = _mode_encoder_count(clip_mode)

    if source_kind == "checkpoint" and not checkpoint_name:
        raise ValueError("checkpoint_name is required for checkpoint source")
    if source_kind == "diffusion" and not diffusion_name:
        raise ValueError("diffusion_name is required for diffusion source")
    if source_kind == "checkpoint" and secondary_diffusion_name:
        raise ValueError("secondary_diffusion_name is available only for diffusion sources")
    if _requires_secondary_diffusion(diffusion_name) and not secondary_diffusion_name:
        raise ValueError(
            "Ideogram 4 requires its secondary diffusion model"
        )
    if secondary_diffusion_name and secondary_diffusion_name.casefold() == diffusion_name.casefold():
        raise ValueError("secondary_diffusion_name must differ from diffusion_name")
    if source_kind == "diffusion" and clip_mode == "embedded":
        raise ValueError("Diffusion models do not contain an embedded CLIP; choose single or dual")
    if source_kind == "diffusion" and vae_mode == "embedded":
        raise ValueError("Diffusion models do not contain an embedded VAE; choose external")
    if count and any(not encoder_names[index] for index in range(count)):
        raise ValueError(f"{clip_mode} CLIP mode requires {count} text encoder file(s)")
    if vae_mode == "external" and not vae_name:
        raise ValueError("vae_name is required for external VAE mode")
    if context_channel == "custom" and not custom_channel:
        raise ValueError("custom_channel is required when context_channel is custom")

    return {
        "source_kind": source_kind,
        "checkpoint_name": checkpoint_name,
        "diffusion_name": diffusion_name,
        "secondary_diffusion_name": secondary_diffusion_name,
        "weight_dtype": weight_dtype,
        "clip_mode": clip_mode,
        "clip_type": clip_type,
        "clip_device": clip_device,
        "encoder_names": encoder_names[:count],
        "clip_name1": encoder_names[0],
        "clip_name2": encoder_names[1],
        "clip_name3": encoder_names[2],
        "clip_name4": encoder_names[3],
        "vae_mode": vae_mode,
        "vae_name": vae_name,
        "context_channel": context_channel,
        "custom_channel": custom_channel,
    }


def _normalize_record(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise ValueError("preset must be an object")
    preset_id = _clean_text(value.get("id"), "id", 120)
    if not preset_id.startswith("custom:"):
        raise ValueError("custom preset id must start with 'custom:'")
    return {
        "id": preset_id,
        "name": _clean_text(value.get("name"), "name", 80),
        "description": _clean_text(
            value.get("description", ""), "description", 500, required=False
        ),
        "settings": _normalize_bundle(value.get("settings")),
        "builtin": False,
    }


def _empty_document() -> dict[str, Any]:
    return {"version": DOCUMENT_VERSION, "recent": None, "presets": []}


@_catalog_read_scope()
def _normalize_document(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict) or value.get("version") != DOCUMENT_VERSION:
        raise ValueError(f"preset library version must be {DOCUMENT_VERSION}")
    raw_presets = value.get("presets", [])
    if not isinstance(raw_presets, list):
        raise ValueError("presets must be an array")
    presets: list[dict[str, Any]] = []
    names: set[str] = set()
    ids: set[str] = set()
    for raw in raw_presets:
        record = _normalize_record(raw)
        name_key = record["name"].casefold()
        if name_key in _RESERVED_PROFILE_NAMES:
            raise ValueError(
                f"Custom preset name is reserved: {_RESERVED_PROFILE_NAMES[name_key]}"
            )
        if name_key in names:
            raise ValueError(f"Duplicate preset name: {record['name']}")
        if record["id"] in ids:
            raise ValueError(f"Duplicate preset id: {record['id']}")
        names.add(name_key)
        ids.add(record["id"])
        presets.append(record)
    recent = value.get("recent")
    if recent is not None:
        recent = _clean_text(recent, "recent", 120)
        if recent not in ids:
            recent = None
    return {"version": DOCUMENT_VERSION, "recent": recent, "presets": presets}


def _read_document() -> dict[str, Any]:
    with _LOCK:
        if not LIBRARY_PATH.exists():
            return _empty_document()
        try:
            return _normalize_document(json.loads(LIBRARY_PATH.read_text(encoding="utf-8")))
        except (OSError, UnicodeError, json.JSONDecodeError) as error:
            raise ValueError(f"Could not read model preset library: {error}") from error


def _revision(document: dict[str, Any]) -> str:
    encoded = json.dumps(
        document, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _write_document(document: dict[str, Any]) -> None:
    normalized = _normalize_document(document)
    LIBRARY_PATH.parent.mkdir(parents=True, exist_ok=True)
    atomic_replace(
        LIBRARY_PATH,
        (json.dumps(normalized, ensure_ascii=False, indent=2, sort_keys=True) + "\n").encode("utf-8"),
    )


def _filename_list(category: str, sentinel: str) -> tuple[str, ...]:
    try:
        import folder_paths

        values = _catalog_read("filenames", category, lambda: folder_paths.get_filename_list(category))
    except (ImportError, AttributeError, KeyError, OSError, TypeError, ValueError):
        values = []
    result = tuple(str(value) for value in values if isinstance(value, str) and value.strip())
    return result or (sentinel,)


def _outside_sam3_folders(names: tuple[str, ...]) -> tuple[str, ...]:
    """Drop checkpoint names that physically live in a ``sam3`` model folder.

    Image Refiner registers those folders as extra checkpoint roots so the
    official SAM3 loader finds older installs. They hold segmentation weights,
    not image checkpoints; the folder decides, never the file name.
    """
    try:
        import folder_paths

        roots = [Path(root) for root in auxiliary_model_roots(folder_paths, "sam3")]
        if not roots:
            return names
        kept = []
        for name in names:
            full = folder_paths.get_full_path("checkpoints", name)
            try:
                resolved = Path(full).resolve() if full else None
            except (OSError, RuntimeError, ValueError):
                resolved = None
            if resolved is not None and any(resolved.is_relative_to(root) for root in roots):
                continue
            kept.append(name)
        return tuple(kept) or (NO_CHECKPOINT,)
    except (ImportError, AttributeError, KeyError, OSError, TypeError, ValueError):
        return names


def _checkpoint_choices() -> tuple[str, ...]:
    return _outside_sam3_folders(_filename_list("checkpoints", NO_CHECKPOINT))


def _diffusion_choices() -> tuple[str, ...]:
    return _merged_filename_choices(
        ("diffusion_models", "unet"),
        NO_DIFFUSION_MODEL,
    )


def _text_encoder_choices() -> tuple[str, ...]:
    return _merged_filename_choices(
        ("text_encoders", "clip"),
        NO_TEXT_ENCODER,
    )


def _merged_filename_choices(
    categories: tuple[str, ...],
    sentinel: str,
) -> tuple[str, ...]:
    """Merge Comfy's canonical category and legacy alias without duplicates."""

    seen: set[str] = set()
    result: list[str] = []
    for category in categories:
        for value in _filename_list(category, sentinel):
            if value == sentinel:
                continue
            key = value.casefold()
            if key in seen:
                continue
            seen.add(key)
            result.append(value)
    return tuple(result) or (sentinel,)


def _vae_choices() -> tuple[str, ...]:
    try:
        import nodes

        loader = nodes.VAELoader
        values = _catalog_read("vae", "native", lambda: loader.vae_list(loader))
        result = tuple(str(value) for value in values if isinstance(value, str) and value.strip())
        if result:
            return result
    except (ImportError, AttributeError, KeyError, OSError, TypeError, ValueError):
        pass
    return _filename_list("vae", NO_VAE)


@_catalog_read_scope()
def _resolve_bundle_asset_names(
    settings: dict[str, Any],
    *,
    strict: bool = False,
) -> dict[str, Any]:
    """Rebind saved catalog names after a root move or subfolder rename."""

    resolved = dict(settings)
    if resolved["source_kind"] == "checkpoint":
        resolved["checkpoint_name"] = recover_catalog_name(
            resolved["checkpoint_name"],
            _checkpoint_choices(),
            label="Checkpoint",
            strict=strict,
        )
    else:
        resolved["diffusion_name"] = recover_catalog_name(
            resolved["diffusion_name"],
            _diffusion_choices(),
            label="Diffusion model",
            strict=strict,
        )
        if resolved["secondary_diffusion_name"]:
            resolved["secondary_diffusion_name"] = recover_catalog_name(
                resolved["secondary_diffusion_name"],
                _diffusion_choices(),
                label="Secondary diffusion model",
                strict=strict,
            )

    encoder_names = list(resolved.get("encoder_names", ()))
    for index, name in enumerate(encoder_names):
        encoder_names[index] = recover_catalog_name(
            name,
            _text_encoder_choices(),
            label=f"CLIP {index + 1}",
            strict=strict,
        )
    resolved["encoder_names"] = encoder_names
    for index in range(4):
        resolved[f"clip_name{index + 1}"] = (
            encoder_names[index] if index < len(encoder_names) else ""
        )

    if resolved["vae_mode"] == "external":
        resolved["vae_name"] = recover_catalog_name(
            resolved["vae_name"],
            _vae_choices(),
            label="VAE",
            strict=strict,
        )
    return resolved


def _native_loader_choices(
    loader_name: str,
    input_name: str,
    fallback: tuple[str, ...],
) -> tuple[str, ...]:
    """Read a native loader combo without making ComfyUI an import-time dependency."""
    try:
        import nodes

        loader = getattr(nodes, loader_name)
        schema = _catalog_read("loader_schema", loader_name, loader.INPUT_TYPES)
        for section in ("required", "optional"):
            spec = schema.get(section, {}).get(input_name)
            if isinstance(spec, (tuple, list)) and spec:
                values = spec[0]
                if isinstance(values, (tuple, list)):
                    normalized = tuple(
                        str(value)
                        for value in values
                        if isinstance(value, str) and value
                    )
                    if normalized:
                        return normalized
    except (ImportError, AttributeError, KeyError, TypeError, ValueError):
        pass
    return fallback


def _single_clip_types() -> tuple[str, ...]:
    return _native_loader_choices("CLIPLoader", "type", SINGLE_CLIP_TYPES)


def _dual_clip_types() -> tuple[str, ...]:
    return _native_loader_choices("DualCLIPLoader", "type", DUAL_CLIP_TYPES)


def _clip_types() -> tuple[str, ...]:
    return tuple(dict.fromkeys((*_single_clip_types(), *_dual_clip_types())))


def _weight_dtypes() -> tuple[str, ...]:
    return _native_loader_choices("UNETLoader", "weight_dtype", WEIGHT_DTYPES)


def _clip_devices() -> tuple[str, ...]:
    single = _native_loader_choices("CLIPLoader", "device", CLIP_DEVICES)
    dual = _native_loader_choices("DualCLIPLoader", "device", CLIP_DEVICES)
    return tuple(dict.fromkeys((*single, *dual)))


def _assets_snapshot() -> dict[str, list[str]]:
    def real(values: tuple[str, ...]) -> list[str]:
        return [value for value in values if value not in SENTINELS]

    return {
        "checkpoints": real(_checkpoint_choices()),
        "diffusion_models": real(_diffusion_choices()),
        "text_encoders": real(_text_encoder_choices()),
        "vae": real(_vae_choices()),
    }


def _candidate_state(
    patterns: list[str],
    installed: list[str],
    pattern_groups: list[list[str]] | None = None,
) -> dict[str, Any]:
    groups = pattern_groups or [patterns]
    matches: list[str] = []
    active_patterns: list[str] = []
    for group in groups:
        group_matches = sorted(
            {
                filename
                for filename in installed
                if any(
                    fnmatch.fnmatch(filename.casefold(), pattern.casefold())
                    for pattern in group
                )
            },
            key=str.casefold,
        )
        if group_matches:
            matches = group_matches
            active_patterns = list(group)
            break
    status = "missing" if not matches else "ready" if len(matches) == 1 else "ambiguous"
    return {
        "patterns": list(patterns),
        "active_patterns": active_patterns,
        "candidates": matches,
        "status": status,
        "resolved": matches[0] if status == "ready" else None,
    }


def _profile_snapshot(spec: dict[str, Any], assets: dict[str, list[str]]) -> dict[str, Any]:
    profile = copy.deepcopy(spec)
    model_state = _candidate_state(
        spec["model"]["patterns"],
        assets[spec["model"]["asset"]],
        spec["model"].get("pattern_groups"),
    )
    secondary_spec = spec.get("secondary_model")
    secondary_state = (
        _candidate_state(
            secondary_spec["patterns"], assets[secondary_spec["asset"]]
        )
        if isinstance(secondary_spec, dict)
        else {
            "patterns": [],
            "candidates": [],
            "status": "not_required",
            "resolved": None,
        }
    )
    encoder_states = [
        _candidate_state(
            encoder["patterns"],
            assets["text_encoders"],
            encoder.get("pattern_groups"),
        )
        for encoder in spec["clip"]["encoders"]
    ]
    vae_state = (
        {"patterns": [], "candidates": [], "status": "embedded", "resolved": None}
        if spec["vae"]["mode"] == "embedded"
        else _candidate_state(spec["vae"]["patterns"], assets["vae"])
    )
    states = [model_state["status"], *(state["status"] for state in encoder_states)]
    if secondary_state["status"] != "not_required":
        states.append(secondary_state["status"])
    if vae_state["status"] != "embedded":
        states.append(vae_state["status"])
    status = "missing" if "missing" in states else "ambiguous" if "ambiguous" in states else "ready"
    runtime_module = spec.get("runtime_module")
    if runtime_module:
        try:
            runtime_supported = importlib.util.find_spec(runtime_module) is not None
        except (ImportError, ValueError):
            runtime_supported = False
        profile["runtime_supported"] = runtime_supported
        if not runtime_supported:
            status = "unsupported_runtime"
    profile.update(
        {
            "builtin": True,
            "status": status,
            "components": {
                "model": model_state,
                "secondary_model": secondary_state,
                "encoders": encoder_states,
                "vae": vae_state,
            },
            "suggested_settings": (
                {
                    "source_kind": spec["source_kind"],
                    "checkpoint_name": model_state["resolved"] if spec["source_kind"] == "checkpoint" else "",
                    "diffusion_name": model_state["resolved"] if spec["source_kind"] == "diffusion" else "",
                    "secondary_diffusion_name": secondary_state["resolved"] or "",
                    "weight_dtype": "default",
                    "clip_mode": spec["clip"]["mode"],
                    "clip_type": spec["clip"]["type"],
                    "clip_device": "default",
                    "encoder_names": [state["resolved"] for state in encoder_states],
                    "vae_mode": spec["vae"]["mode"],
                    "vae_name": vae_state["resolved"] or "",
                    "context_channel": "main",
                    "custom_channel": "",
                }
                if status == "ready"
                else None
            ),
        }
    )
    return profile


@_catalog_read_scope()
def _library_snapshot(document: dict[str, Any] | None = None) -> dict[str, Any]:
    with _LOCK:
        source = _read_document() if document is None else _normalize_document(document)
        assets = _assets_snapshot()
        return {
            "version": DOCUMENT_VERSION,
            "schema": {
                "profile_schema_version": PROFILE_SCHEMA_VERSION,
                "encoder_count": {"minimum": 1, "maximum": 4},
                "ui_clip_modes": list(CLIP_MODES),
                "stored_clip_modes": list(FUTURE_CLIP_MODES),
                "secondary_diffusion_model": {
                    "optional": True,
                    "output_role": "unconditional_model",
                },
            },
            "assets": assets,
            "profiles": [_profile_snapshot(spec, assets) for spec in BUILTIN_PROFILE_SPECS],
            "presets": copy.deepcopy(source["presets"]),
            "recent": source["recent"],
            "revision": _revision(source),
        }


def _model_studio_preset_options(
    snapshot: Mapping[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Return stable preset identities, labels, and copyable settings.

    The native V3 schema stores only the stable ``id`` as the selection value.
    A Preview frontend may copy ``settings`` into the concrete native widgets
    when a user selects a ready record.  Execution intentionally uses those
    serialized widget values rather than resolving this library again.
    """

    source = _library_snapshot() if snapshot is None else snapshot
    options: list[dict[str, Any]] = [
        {
            "id": MODEL_STUDIO_MANUAL_PRESET_ID,
            "name": "Manual bundle",
            "description": "Use the native manual loader controls.",
            "builtin": False,
            "status": "manual",
        }
    ]
    for profile in source.get("profiles", ()):
        if not isinstance(profile, Mapping):
            continue
        option = {
            "id": str(profile.get("id", "")),
            "name": str(profile.get("name", "")),
            "description": str(profile.get("description", "")),
            "builtin": True,
            "status": str(profile.get("status", "missing")),
        }
        suggested = profile.get("suggested_settings")
        if isinstance(suggested, Mapping):
            option["settings"] = copy.deepcopy(dict(suggested))
        options.append(option)
    for preset in source.get("presets", ()):
        if not isinstance(preset, Mapping):
            continue
        option = {
            "id": str(preset.get("id", "")),
            "name": str(preset.get("name", "")),
            "description": str(preset.get("description", "")),
            "builtin": False,
            "status": "ready",
        }
        settings = preset.get("settings")
        if isinstance(settings, Mapping):
            option["settings"] = copy.deepcopy(dict(settings))
        options.append(option)
    if any(not option["id"] for option in options):
        raise ValueError("Model Studio preset library contains an empty id")
    if len({option["id"] for option in options}) != len(options):
        raise ValueError("Model Studio preset library contains duplicate ids")
    return options


def _settings_for_model_studio_selection(
    preset_id: str,
    manual_settings: Mapping[str, Any],
    snapshot: Mapping[str, Any] | None = None,
) -> tuple[dict[str, Any], str, str]:
    """Resolve a stable preset ID to executable settings.

    Built-in profiles execute only after every asset resolves uniquely.  A
    custom preset reuses its persisted settings.  Manual mode returns the
    caller's data untouched so the shared validation boundary remains the one
    source of truth.
    """

    clean_id = _clean_text(preset_id, "preset_id", 120)
    if clean_id == MODEL_STUDIO_MANUAL_PRESET_ID:
        if not isinstance(manual_settings, Mapping):
            raise ValueError("manual settings must be an object")
        return dict(manual_settings), "", "Custom bundle"

    source = _library_snapshot() if snapshot is None else snapshot
    for profile in source.get("profiles", ()):
        if not isinstance(profile, Mapping) or profile.get("id") != clean_id:
            continue
        status = str(profile.get("status", "missing"))
        suggested = profile.get("suggested_settings")
        if status != "ready" or not isinstance(suggested, Mapping):
            name = str(profile.get("name") or clean_id)
            raise ValueError(
                f"Built-in preset {name} is {status}; resolve its asset matches first"
            )
        return dict(suggested), clean_id, str(profile.get("name") or clean_id)

    for preset in source.get("presets", ()):
        if not isinstance(preset, Mapping) or preset.get("id") != clean_id:
            continue
        settings = preset.get("settings")
        if not isinstance(settings, Mapping):
            raise ValueError(f"Custom preset {clean_id} has invalid settings")
        return dict(settings), clean_id, str(preset.get("name") or clean_id)

    raise ValueError(f"Model Studio preset does not exist: {clean_id}")


@_catalog_read_scope()
def _save_preset(
    name: Any,
    description: Any,
    settings: Any,
    *,
    overwrite: bool = False,
    expected_revision: str | None = None,
    preset_id: Any = None,
) -> dict[str, Any]:
    with _LOCK:
        document = _read_document()
        current_revision = _revision(document)
        if expected_revision is None:
            raise PresetRevisionRequiredError()
        if not isinstance(expected_revision, str):
            raise ValueError("expected_revision must be text")
        if expected_revision != current_revision:
            raise PresetRevisionError(current_revision)
        clean_name = _clean_text(name, "name", 80)
        reserved_name = _RESERVED_PROFILE_NAMES.get(clean_name.casefold())
        if reserved_name is not None:
            raise PresetExistsError(reserved_name)
        clean_description = _clean_text(description or "", "description", 500, required=False)
        normalized_settings = _normalize_bundle(settings)
        existing_by_name = next(
            (record for record in document["presets"] if record["name"].casefold() == clean_name.casefold()),
            None,
        )
        if not overwrite:
            if existing_by_name is not None:
                raise PresetExistsError(existing_by_name["name"])
            record = {
                "id": f"custom:{uuid.uuid4().hex}",
                "name": clean_name,
                "description": clean_description,
                "settings": normalized_settings,
                "builtin": False,
            }
            document["presets"].append(record)
        else:
            clean_id = _clean_text(preset_id, "preset_id", 120)
            index = next(
                (index for index, record in enumerate(document["presets"]) if record["id"] == clean_id),
                None,
            )
            if index is None:
                raise ValueError("Preset does not exist")
            if existing_by_name is not None and existing_by_name["id"] != clean_id:
                raise PresetExistsError(existing_by_name["name"])
            record = {
                "id": clean_id,
                "name": clean_name,
                "description": clean_description,
                "settings": normalized_settings,
                "builtin": False,
            }
            document["presets"][index] = record
        document["recent"] = record["id"]
        _write_document(document)
        result = _library_snapshot(document)
        result.update({"selected": record["id"], "record": copy.deepcopy(record)})
        return result


@_catalog_read_scope()
def _delete_preset(preset_id: Any, *, expected_revision: str | None) -> dict[str, Any]:
    with _LOCK:
        document = _read_document()
        current_revision = _revision(document)
        if expected_revision is None:
            raise PresetRevisionRequiredError()
        if not isinstance(expected_revision, str):
            raise ValueError("expected_revision must be text")
        if expected_revision != current_revision:
            raise PresetRevisionError(current_revision)
        clean_id = _clean_text(preset_id, "preset_id", 120)
        index = next(
            (index for index, record in enumerate(document["presets"]) if record["id"] == clean_id),
            None,
        )
        if index is None:
            raise ValueError("Preset does not exist")
        deleted = document["presets"].pop(index)
        if document["recent"] == clean_id:
            document["recent"] = document["presets"][0]["id"] if document["presets"] else None
        _write_document(document)
        result = _library_snapshot(document)
        result.update({"deleted": deleted["id"], "selected": document["recent"]})
        return result


def _require_loaded(value: Any, label: str) -> Any:
    if value is None:
        raise ValueError(f"{label} loader returned no usable value")
    return value


def _supports_keyword(callable_value: Any, name: str) -> bool:
    try:
        parameters = inspect.signature(callable_value).parameters.values()
    except (TypeError, ValueError):
        return True
    return any(
        parameter.kind is inspect.Parameter.VAR_KEYWORD
        or (
            parameter.name == name
            and parameter.kind in (
                inspect.Parameter.POSITIONAL_OR_KEYWORD,
                inspect.Parameter.KEYWORD_ONLY,
            )
        )
        for parameter in parameters
    )


def _load_checkpoint_components(settings: Mapping[str, Any], native_nodes: Any) -> Any:
    """Let the native loader omit embedded components replaced by external files."""

    output_clip = settings["clip_mode"] == "embedded"
    output_vae = settings["vae_mode"] == "embedded"
    if not (output_clip and output_vae):
        try:
            import comfy.sd as native_sd
            import folder_paths
        except ImportError:
            pass  # Older runtimes may expose only the native loader node.
        else:
            loader = getattr(native_sd, "load_checkpoint_guess_config", None)
            resolve_path = getattr(folder_paths, "get_full_path_or_raise", None)
            embedding_paths = getattr(folder_paths, "get_folder_paths", None)
            if (
                callable(loader)
                and callable(resolve_path)
                and callable(embedding_paths)
                and all(
                    _supports_keyword(loader, keyword)
                    for keyword in ("output_clip", "output_vae", "embedding_directory")
                )
            ):
                # This is the same native service and path resolution used by
                # CheckpointLoaderSimple. Keep quantization, dynamic patchers,
                # dtype selection and native reload factories in ComfyUI.
                return loader(
                    resolve_path("checkpoints", settings["checkpoint_name"]),
                    output_clip=output_clip,
                    output_vae=output_vae,
                    embedding_directory=embedding_paths("embeddings"),
                )
    return native_nodes.CheckpointLoaderSimple().load_checkpoint(
        settings["checkpoint_name"]
    )


def _load_bundle(settings: dict[str, Any]) -> tuple[Any, Any, Any, Any | None]:
    if settings["clip_mode"] not in CLIP_MODES:
        raise ValueError(
            f"{settings['clip_mode']} CLIP presets are stored for forward compatibility "
            "but Model Studio currently executes only single or dual CLIP"
        )
    try:
        import nodes
    except ImportError as error:
        raise RuntimeError("ComfyUI native loaders are unavailable") from error

    source_kind = settings["source_kind"]
    unconditional_model = None
    if source_kind == "checkpoint":
        loaded = _load_checkpoint_components(settings, nodes)
        if not isinstance(loaded, (tuple, list)) or len(loaded) < 3:
            raise ValueError("Checkpoint loader did not return MODEL, CLIP, and VAE")
        model, embedded_clip, embedded_vae = loaded[:3]
        model = _require_loaded(model, "Checkpoint MODEL")
    else:
        unet_loader = nodes.UNETLoader()
        loaded = unet_loader.load_unet(
            settings["diffusion_name"], settings["weight_dtype"]
        )
        if not isinstance(loaded, (tuple, list)) or not loaded:
            raise ValueError("Diffusion loader did not return MODEL")
        model = _require_loaded(loaded[0], "Diffusion MODEL")
        if settings["secondary_diffusion_name"]:
            secondary_loaded = unet_loader.load_unet(
                settings["secondary_diffusion_name"], settings["weight_dtype"]
            )
            unconditional_model = _require_loaded(
                (
                    secondary_loaded[0]
                    if isinstance(secondary_loaded, (tuple, list))
                    and secondary_loaded
                    else None
                ),
                "Unconditional diffusion MODEL",
            )
        embedded_clip = embedded_vae = None

    if settings["clip_mode"] == "embedded":
        clip = _require_loaded(embedded_clip, "Embedded CLIP")
    elif settings["clip_mode"] == "single":
        loader = nodes.CLIPLoader()
        kwargs = {"type": settings["clip_type"]}
        if _supports_keyword(loader.load_clip, "device"):
            kwargs["device"] = settings["clip_device"]
        loaded = loader.load_clip(settings["clip_name1"], **kwargs)
        clip = _require_loaded(loaded[0] if isinstance(loaded, (tuple, list)) and loaded else None, "External CLIP")
    elif settings["clip_mode"] == "dual":
        loader = nodes.DualCLIPLoader()
        kwargs = {}
        if _supports_keyword(loader.load_clip, "device"):
            kwargs["device"] = settings["clip_device"]
        loaded = loader.load_clip(
            settings["clip_name1"],
            settings["clip_name2"],
            settings["clip_type"],
            **kwargs,
        )
        clip = _require_loaded(loaded[0] if isinstance(loaded, (tuple, list)) and loaded else None, "External dual CLIP")
    else:  # Guarded above; retained as a defensive invariant.
        raise AssertionError("Unsupported CLIP mode reached the native loader")

    if settings["vae_mode"] == "embedded":
        vae = _require_loaded(embedded_vae, "Embedded VAE")
    else:
        loaded = nodes.VAELoader().load_vae(settings["vae_name"])
        vae = _require_loaded(loaded[0] if isinstance(loaded, (tuple, list)) and loaded else None, "External VAE")
    # Keep the appended MODEL output safe for ordinary single-model profiles.
    # A user who connects it accidentally still receives a valid model, while
    # Ideogram 4 replaces it with its distinct unconditional network.
    return model, clip, vae, (
        unconditional_model if unconditional_model is not None else model
    )


def _family_hint(settings: dict[str, Any], preset_id: str, preset_name: str) -> tuple[str, str]:
    source = (
        settings["checkpoint_name"]
        if settings["source_kind"] == "checkpoint"
        else settings["diffusion_name"]
    )
    probe = f"{source} {settings['clip_type']} {preset_name}".casefold()
    if "moss_image" in probe or "moss-image" in probe or "kromoss" in probe:
        return "MOSS-Image", preset_id or "builtin:moss-image-sft"
    if "ideogram4" in probe or "ideogram 4" in probe:
        return "Ideogram 4", preset_id or "builtin:ideogram4"
    if "anima-base" in probe or "anima base" in probe:
        return "Anima", preset_id or "builtin:anima-base-v1"
    if "z_image_turbo" in probe or "z-image turbo" in probe:
        return "Z-Image Turbo", preset_id or "builtin:z-image-turbo"
    if "z_image" in probe or "z-image base" in probe:
        return "Z-Image Base", preset_id or "builtin:z-image-base"
    if any(value in probe for value in ("qwen_image_2.1", "qwen_image21", "qwen image 2.1", "qwen-image-2.1")):
        return "Qwen Image 2.1", preset_id or "builtin:qwen-image-2.1"
    if "qwen_image" in probe or "qwen image" in probe:
        return "Qwen Image", preset_id or "builtin:qwen-image"
    if "krea2" in probe or "krea-2" in probe:
        return "Krea2", preset_id or "builtin:krea2"
    if "chroma" in probe:
        return "Chroma", preset_id or "builtin:chroma"
    if "flux2" in probe or "flux.2" in probe:
        return "Flux.2", preset_id or "builtin:flux2-klein-9b"
    if "flux3" in probe or "flux.3" in probe:
        return "Flux.3", preset_id or "builtin:flux3-image-klein"
    if "flux" in probe:
        return "Flux.1", preset_id or "builtin:flux1-dev"
    return ("Checkpoint" if settings["source_kind"] == "checkpoint" else "Diffusion"), preset_id


@_catalog_read_scope()
def _prepare_bundle_settings(
    raw: Mapping[str, Any],
    *,
    strict_assets: bool,
) -> dict[str, Any]:
    """Normalize one bundle and apply the installed loader capabilities.

    This is the canonical execution boundary. It deliberately accepts plain
    data and never depends on a registered node instance or schema object.
    """

    if not isinstance(raw, Mapping):
        raise ValueError("settings must be an object")
    settings = _resolve_bundle_asset_names(
        _normalize_bundle(dict(raw)),
        strict=strict_assets,
    )
    clip_mode = settings["clip_mode"]
    clip_type = settings["clip_type"]
    if clip_mode == "single" and clip_type not in _single_clip_types():
        raise ValueError(
            f"{clip_type} is not supported by ComfyUI's single CLIP loader"
        )
    if clip_mode == "dual" and clip_type not in _dual_clip_types():
        raise ValueError(
            f"{clip_type} is not supported by ComfyUI's dual CLIP loader"
        )
    return settings


def _validate_model_studio_inputs(raw: Mapping[str, Any]) -> bool | str:
    """Return the ComfyUI validation contract for one Model Studio bundle."""

    try:
        _prepare_bundle_settings(raw, strict_assets=True)
    except ValueError as error:
        return str(error)
    return True


def _build_model_studio_context(
    settings: Mapping[str, Any],
    *,
    preset_id: str = "",
    preset_name: str = "",
) -> dict[str, Any]:
    """Build the stable AWIW model-context payload from normalized settings."""

    clean_preset_id = _clean_text(
        preset_id or "", "preset_id", 120, required=False
    )
    clean_preset_name = _clean_text(
        preset_name or "", "preset_name", 80, required=False
    )
    family, profile_hint = _family_hint(
        dict(settings), clean_preset_id, clean_preset_name
    )
    channel = (
        settings["custom_channel"]
        if settings["context_channel"] == "custom"
        else settings["context_channel"]
    )
    source = (
        settings["checkpoint_name"]
        if settings["source_kind"] == "checkpoint"
        else settings["diffusion_name"]
    )
    source_namespace = (
        "checkpoint"
        if settings["source_kind"] == "checkpoint"
        else "diffusion_model"
    )
    return {
        "schema_version": CONTEXT_SCHEMA_VERSION,
        "source": source,
        "source_kind": settings["source_kind"],
        "source_key": f"{source_namespace}:{source.casefold()}",
        "secondary_source": settings["secondary_diffusion_name"] or None,
        "secondary_source_key": (
            f"diffusion_model:{settings['secondary_diffusion_name'].casefold()}"
            if settings["secondary_diffusion_name"]
            else None
        ),
        "weight_dtype": settings["weight_dtype"],
        "clip_mode": settings["clip_mode"],
        "clip_type": settings["clip_type"],
        "clip_names": list(settings["encoder_names"]),
        "clip_device": settings["clip_device"],
        "vae_mode": settings["vae_mode"],
        "vae_name": (
            settings["vae_name"]
            if settings["vae_mode"] == "external"
            else "embedded"
        ),
        "channel": channel,
        "context_channel": settings["context_channel"],
        "family_hint": family,
        "profile_hint": profile_hint,
        "preset_id": clean_preset_id,
        "preset_name": clean_preset_name,
    }


def _execute_model_studio(
    raw: Mapping[str, Any],
    *,
    preset_id: str = "",
    preset_name: str = "",
) -> tuple[tuple[Any, Any, Any, Any], dict[str, Any]]:
    """Execute one canonical bundle through the shared loader services."""

    settings = _prepare_bundle_settings(raw, strict_assets=False)
    result = _load_bundle(settings)
    context = _build_model_studio_context(
        settings,
        preset_id=preset_id,
        preset_name=preset_name,
    )
    return result, context


_request_json = request_json_object


def _error_payload(error: Exception, code: str) -> dict[str, Any]:
    payload: dict[str, Any] = {"error": str(error), "code": code}
    if getattr(error, "preset", None) is not None:
        payload["preset"] = error.preset
    if getattr(error, "current_revision", None) is not None:
        payload["current_revision"] = error.current_revision
    return payload


async def _route_snapshot(_request):
    try:
        return web.json_response(await asyncio.to_thread(_library_snapshot))
    except (RuntimeError, ValueError) as error:
        return web.json_response(_error_payload(error, "invalid_library"), status=500)


async def _route_save(request):
    try:
        payload = await _request_json(request)
        overwrite = payload.get("overwrite", False)
        if not isinstance(overwrite, bool):
            raise ValueError("overwrite must be true or false")
        result = await asyncio.to_thread(
            _save_preset,
            payload.get("name"),
            payload.get("description"),
            payload.get("settings"),
            overwrite=overwrite,
            expected_revision=payload.get("expected_revision"),
            preset_id=payload.get("preset_id"),
        )
        return web.json_response(result, status=200 if overwrite else 201)
    except PresetExistsError as error:
        return web.json_response(_error_payload(error, "preset_exists"), status=409)
    except PresetRevisionRequiredError as error:
        return web.json_response(_error_payload(error, "revision_required"), status=400)
    except PresetRevisionError as error:
        return web.json_response(_error_payload(error, "stale_revision"), status=409)
    except OSError as error:
        return web.json_response(_error_payload(error, "storage_error"), status=500)
    except (RuntimeError, ValueError) as error:
        return web.json_response(_error_payload(error, "invalid_request"), status=400)


async def _route_delete(request):
    try:
        payload = await _request_json(request)
        result = await asyncio.to_thread(
            _delete_preset,
            payload.get("preset_id"),
            expected_revision=payload.get("expected_revision"),
        )
        return web.json_response(result)
    except PresetRevisionRequiredError as error:
        return web.json_response(_error_payload(error, "revision_required"), status=400)
    except PresetRevisionError as error:
        return web.json_response(_error_payload(error, "stale_revision"), status=409)
    except OSError as error:
        return web.json_response(_error_payload(error, "storage_error"), status=500)
    except (RuntimeError, ValueError) as error:
        return web.json_response(_error_payload(error, "invalid_request"), status=400)


def _register_routes() -> bool:
    try:
        from aiohttp import web as aiohttp_web
        from server import PromptServer
    except ImportError:
        return False
    server = getattr(PromptServer, "instance", None)
    routes = getattr(server, "routes", None) if server is not None else None
    if routes is None:
        return False
    marker = "_anythingwhatiwant_model_studio_routes_v1"
    if getattr(server, marker, False):
        return True
    global web
    web = aiohttp_web
    routes.get(API_BASE)(_route_snapshot)
    routes.post(f"{API_BASE}/presets")(_route_save)
    routes.delete(f"{API_BASE}/presets")(_route_delete)
    setattr(server, marker, True)
    return True


_register_routes()

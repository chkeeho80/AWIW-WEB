"""ComfyUI model-path discovery shared by Anythingwhatiwant components.

ComfyUI merges its built-in ``models`` directory and every entry from
``extra_model_paths.yaml`` into ``folder_paths``.  Consumers should therefore
read the resolved catalog roots from that module instead of parsing the YAML
again or constructing paths below ``models_dir`` themselves.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Iterable


MODEL_CATALOG_LEAF_NAMES = frozenset(
    {
        "audio_encoders",
        "background_removal",
        "checkpoints",
        "classifiers",
        "clip",
        "clip_vision",
        "configs",
        "controlnet",
        "detection",
        "diffusion_models",
        "embeddings",
        "frame_interpolation",
        "geometry_estimation",
        "hypernetworks",
        "latent_upscale_models",
        "loras",
        "model_patches",
        "optical_flow",
        "photomaker",
        "sam3",
        "text_encoders",
        "unet",
        "upscale_models",
        "vae",
    }
)


def _identity(path: Path) -> str:
    return os.path.normcase(os.path.normpath(str(path)))


def configured_roots(
    folder_paths: Any,
    catalog: str,
    *,
    existing_only: bool = True,
) -> tuple[Path, ...]:
    """Return every root ComfyUI resolved for one model catalog."""

    getter = getattr(folder_paths, "get_folder_paths", None)
    try:
        raw = getter(catalog) if callable(getter) else None
    except Exception:
        raw = None
    if isinstance(raw, (str, os.PathLike)):
        raw = [raw]

    roots: list[Path] = []
    seen: set[str] = set()
    for value in raw if isinstance(raw, (list, tuple, set)) else []:
        try:
            root = Path(value).expanduser().resolve(strict=False)
        except (OSError, RuntimeError, TypeError, ValueError):
            continue
        if existing_only and not root.is_dir():
            continue
        identity = _identity(root)
        if identity in seen:
            continue
        seen.add(identity)
        roots.append(root)
    return tuple(roots)


def default_models_root(folder_paths: Any) -> Path | None:
    """Return ComfyUI's built-in models root when the module exposes it."""

    value = getattr(folder_paths, "models_dir", None)
    if not value:
        return None
    try:
        return Path(value).expanduser().resolve(strict=False)
    except (OSError, RuntimeError, TypeError, ValueError):
        return None


def storage_base(root: Path, catalog: str) -> Path:
    """Collapse a catalog leaf to the storage base used by Asset Studio."""

    leaf = root.name.casefold()
    if leaf == str(catalog or "").casefold() or leaf in MODEL_CATALOG_LEAF_NAMES:
        return root.parent
    return root


def configured_model_bases(
    folder_paths: Any,
    catalogs: Iterable[str],
) -> tuple[Path, ...]:
    """Infer default and external model bases from ComfyUI catalog roots."""

    bases: list[Path] = []
    default_root = default_models_root(folder_paths)
    if default_root is not None:
        bases.append(default_root)
    for catalog in catalogs:
        bases.extend(storage_base(root, catalog) for root in configured_roots(folder_paths, catalog))

    result: list[Path] = []
    seen: set[str] = set()
    for base in bases:
        identity = _identity(base)
        if identity in seen:
            continue
        seen.add(identity)
        result.append(base)
    return tuple(result)


def auxiliary_model_roots(
    folder_paths: Any,
    folder_name: str,
    *,
    infer_from: Iterable[str] = ("checkpoints", "diffusion_models", "vae", "loras"),
) -> tuple[Path, ...]:
    """Find an auxiliary folder such as ``sam3`` in all configured stores.

    An explicit catalog in ``extra_model_paths.yaml`` wins naturally.  For
    older setups that only declare ordinary model catalogs, sibling folders
    below the same ``base_path`` are also recognized.
    """

    candidates = list(configured_roots(folder_paths, folder_name))
    candidates.extend(
        base / folder_name
        for base in configured_model_bases(folder_paths, infer_from)
    )
    result: list[Path] = []
    seen: set[str] = set()
    for candidate in candidates:
        try:
            path = candidate.expanduser().resolve(strict=True)
        except (OSError, RuntimeError, TypeError, ValueError):
            continue
        identity = _identity(path)
        if not path.is_dir() or identity in seen:
            continue
        seen.add(identity)
        result.append(path)
    return tuple(result)

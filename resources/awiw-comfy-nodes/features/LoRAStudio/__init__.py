"""A compact ComfyUI LoRA stack loader with bounded file caching."""

from __future__ import annotations

import asyncio
import json
import math
import os
import struct
import threading
import time
from collections import OrderedDict
from datetime import datetime, timezone
from importlib import import_module
from pathlib import Path, PurePosixPath, PureWindowsPath
from typing import Any
from urllib import error as urllib_error
from urllib import parse as urllib_parse
from urllib import request as urllib_request

try:
    from ..._awiw_core.asset_names import recover_catalog_name
except ImportError:
    from _awiw_core.asset_names import recover_catalog_name


ASSET_API_ROUTE = "/anythingwhatiwant/lora-assets"
ASSET_PREVIEW_ROUTE = f"{ASSET_API_ROUTE}/preview"
ASSET_RESOLVE_ROUTE = f"{ASSET_API_ROUTE}/resolve"
CIVITAI_API_ROUTE = f"{ASSET_API_ROUTE}/civitai"
_RUNTIME_UNAVAILABLE_CHOICE = "__comfyui_runtime_unavailable__"
_NO_LORA_SELECTED = "__awiw_no_lora_selected__"
_STACK_VERSION = 1
_MIN_STRENGTH = -100.0
_MAX_STRENGTH = 100.0
_MAX_TRIGGER_WORDS = 64
_MAX_TRIGGER_WORD_LENGTH = 160
_MAX_TRIGGER_TEXT_LENGTH = 4096
_MAX_LORA_STACK_ROWS = 128
_MAX_LORA_STACK_JSON_LENGTH = 2 * 1024 * 1024
_MAX_LORA_NAME_LENGTH = 1024
_LOCAL_ASSET_MAX_ITEMS = 2_000
# A sequential refresh must fit its previous catalog's compact metadata;
# otherwise the scan evicts every later entry before it can reuse it.
_METADATA_CACHE_LIMIT = _LOCAL_ASSET_MAX_ITEMS
_LOCAL_CATALOG_SCAN_MAX_NAMES = 10_000
_LOCAL_METADATA_READ_BUDGET_BYTES = 32 * 1024 * 1024
_LOCAL_CATALOG_SNAPSHOT_TTL_SECONDS = 10.0
_PREVIEW_MAX_BYTES = 32 * 1024 * 1024
_SIDECAR_MAX_BYTES = 1024 * 1024
_SAFETENSORS_HEADER_MAX_BYTES = 2 * 1024 * 1024
_CIVITAI_RESPONSE_MAX_BYTES = 2 * 1024 * 1024
_CIVITAI_TIMEOUT_SECONDS = 8.0
_CIVITAI_RETRY_DELAY_SECONDS = 0.1
_CIVITAI_MAX_LIMIT = 40
_CIVITAI_DEFAULT_LIMIT = 20
_CIVITAI_ENDPOINT = "https://civitai.com/api/v1/models"
_CIVITAI_USER_AGENT = "Anythingwhatiwant-LoRA-Assets/1.0"

web = None
_metadata_cache_lock = threading.RLock()
_metadata_cache: OrderedDict[str, tuple[tuple[Any, ...], dict[str, Any]]] = (
    OrderedDict()
)
_catalog_snapshot_lock = threading.RLock()
_catalog_snapshot_key: tuple[str, ...] | None = None
_catalog_snapshot_at = 0.0
_catalog_snapshot: dict[str, Any] | None = None


def _lora_choices() -> list[str]:
    """Expose real LoRAs in ComfyUI and stay importable in tooling/tests."""

    try:
        folder_paths = import_module("folder_paths")
    except ModuleNotFoundError:
        return [_NO_LORA_SELECTED, _RUNTIME_UNAVAILABLE_CHOICE]
    choices = list(folder_paths.get_filename_list("loras"))
    return [_NO_LORA_SELECTED, *choices]


def _strength(value: Any, default: float = 1.0) -> float:
    """Coerce a persisted strength to a finite value inside the public range."""

    if isinstance(value, bool):
        return default
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError):
        return default
    if not math.isfinite(number):
        return default
    number = min(_MAX_STRENGTH, max(_MIN_STRENGTH, number))
    return 0.0 if number == 0 else number


def _enabled(value: Any) -> bool:
    """Read the versioned boolean defensively without disabling unknown rows."""

    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        try:
            number = float(value)
        except (TypeError, ValueError, OverflowError):
            return True
        if math.isfinite(number):
            return number != 0
    if isinstance(value, str):
        normalized = value.strip().lower()
        if normalized in {"false", "0", "off", "no", "disabled"}:
            return False
        if normalized in {"true", "1", "on", "yes", "enabled"}:
            return True
    return True


def _clean_name(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    name = value.strip()[:_MAX_LORA_NAME_LENGTH]
    if name in {_NO_LORA_SELECTED, _RUNTIME_UNAVAILABLE_CHOICE}:
        return ""
    return name


def _clean_trigger(value: Any) -> str:
    return ", ".join(_trigger_words(value))


def _trigger_words(value: Any) -> list[str]:
    """Normalize a comma-delimited trigger list without changing its order."""

    candidates: list[Any]
    if isinstance(value, str):
        candidates = value.split(",")
    elif isinstance(value, (list, tuple)):
        candidates = []
        for item in value:
            if isinstance(item, str):
                candidates.extend(item.split(","))
            else:
                candidates.append(item)
    else:
        return []

    words: list[str] = []
    seen: set[str] = set()
    remaining = _MAX_TRIGGER_TEXT_LENGTH
    for candidate in candidates:
        if len(words) >= _MAX_TRIGGER_WORDS or remaining <= 0:
            break
        if not isinstance(candidate, str):
            continue
        word = " ".join(candidate.split()).strip()[:_MAX_TRIGGER_WORD_LENGTH]
        word = word[:remaining]
        if not word:
            continue
        key = word.casefold()
        if key in seen:
            continue
        seen.add(key)
        words.append(word)
        remaining -= len(word)
    return words


def _selected_trigger_words(row: dict[str, Any], available: list[str]) -> list[str]:
    """Return selected triggers; legacy rows select every available word."""

    raw_selected = row.get("selected_triggers")
    if not isinstance(raw_selected, (list, tuple, str)):
        return list(available)
    selected_keys = {word.casefold() for word in _trigger_words(raw_selected)}
    return [word for word in available if word.casefold() in selected_keys]


def _trigger_mode(value: Any) -> str:
    mode = str(value or "all").strip().lower()
    if mode in {"selected", "picked", "custom"}:
        return "selected"
    if mode in {"none", "off", "disabled"}:
        return "none"
    return "all"


def _stack_rows(
    lora_stack_json: Any,
    lora_name: Any,
    strength_model: Any,
    strength_clip: Any,
) -> list[dict[str, Any]]:
    """Return normalized rows, falling back when no valid stack document exists."""

    legacy_row = [
        {
            "name": _clean_name(lora_name),
            "enabled": True,
            "strength_model": _strength(strength_model),
            "strength_clip": _strength(strength_clip),
            "trigger_text": "",
            "selected_triggers": [],
        }
    ]
    if lora_stack_json is None or (
        isinstance(lora_stack_json, str) and not lora_stack_json.strip()
    ):
        return legacy_row

    if not isinstance(lora_stack_json, str):
        return legacy_row
    if len(lora_stack_json) > _MAX_LORA_STACK_JSON_LENGTH:
        return []
    try:
        payload = json.loads(lora_stack_json)
    except (json.JSONDecodeError, TypeError, ValueError):
        return legacy_row
    if (
        not isinstance(payload, dict)
        or type(payload.get("version")) is not int
        or payload["version"] != _STACK_VERSION
        or not isinstance(payload.get("rows"), list)
    ):
        return legacy_row

    normalized: list[dict[str, Any]] = []
    for row in payload["rows"][:_MAX_LORA_STACK_ROWS]:
        if not isinstance(row, dict):
            continue
        trigger_text = _clean_trigger(row.get("trigger_text", ""))
        available_triggers = _trigger_words(trigger_text)
        normalized.append(
            {
                "name": _clean_name(row.get("name")),
                "enabled": _enabled(row.get("enabled", True)),
                "strength_model": _strength(row.get("strength_model", 1.0)),
                "strength_clip": _strength(row.get("strength_clip", 1.0)),
                "trigger_text": trigger_text,
                "selected_triggers": _selected_trigger_words(
                    row,
                    available_triggers,
                ),
            }
        )
    return normalized


def _lora_tag(name: str, strength_model: float, strength_clip: float) -> str:
    basename = os.path.splitext(os.path.basename(name.replace("\\", "/")))[0]
    model_text = _format_strength(strength_model)
    if strength_clip == strength_model:
        return f"<lora:{basename}:{model_text}>"
    return f"<lora:{basename}:{model_text}:{_format_strength(strength_clip)}>"


def _format_strength(value: float) -> str:
    return format(value, ".15g")


class AssetRequestError(ValueError):
    """A safe client-facing asset browser request error."""


class CivitaiUpstreamError(RuntimeError):
    """A bounded Civitai request failed or returned an invalid document."""


class _ReadBudget:
    def __init__(self, maximum: int):
        self.maximum = max(0, int(maximum))
        self.remaining = self.maximum
        self.exhausted = False

    @property
    def used(self) -> int:
        return self.maximum - self.remaining

    def reserve(self, amount: int) -> bool:
        amount = max(0, int(amount))
        if amount > self.remaining:
            self.exhausted = True
            return False
        self.remaining -= amount
        return True


def _normalize_asset_name(value: Any) -> str:
    if not isinstance(value, str):
        raise AssetRequestError("A LoRA name is required.")
    normalized = value.strip().replace("\\", "/")
    if not normalized or "\x00" in normalized:
        raise AssetRequestError("A valid relative LoRA name is required.")
    if len(normalized) > 512:
        raise AssetRequestError("The relative LoRA name is too long.")
    windows_path = PureWindowsPath(normalized)
    if normalized.startswith("/") or windows_path.drive or windows_path.root:
        raise AssetRequestError("LoRA names must be relative paths.")
    parts = PurePosixPath(normalized).parts
    if not parts or any(part in {"", ".", ".."} for part in parts):
        raise AssetRequestError("LoRA path traversal is not allowed.")
    return "/".join(parts)


def _configured_lora_roots(folder_paths_module: Any) -> tuple[Path, ...]:
    raw_roots: Any = None
    getter = getattr(folder_paths_module, "get_folder_paths", None)
    if callable(getter):
        try:
            raw_roots = getter("loras")
        except Exception:
            raw_roots = None
    if raw_roots is None:
        configured = getattr(folder_paths_module, "folder_names_and_paths", None)
        entry = configured.get("loras") if isinstance(configured, dict) else None
        if isinstance(entry, (list, tuple)) and entry:
            raw_roots = entry[0]
    if isinstance(raw_roots, (str, os.PathLike)):
        raw_roots = [raw_roots]
    if not isinstance(raw_roots, (list, tuple, set)):
        raise RuntimeError("Configured ComfyUI LoRA roots are unavailable.")

    roots: list[Path] = []
    seen: set[str] = set()
    for raw_root in raw_roots:
        try:
            root = Path(raw_root).expanduser().resolve(strict=True)
        except (OSError, RuntimeError, TypeError, ValueError):
            continue
        identity = str(root).casefold()
        if root.is_dir() and identity not in seen:
            seen.add(identity)
            roots.append(root)
    if not roots:
        raise RuntimeError("No usable ComfyUI LoRA roots are configured.")
    return tuple(roots)


def _is_within_roots(path: Path, roots: tuple[Path, ...]) -> bool:
    for root in roots:
        try:
            path.relative_to(root)
        except ValueError:
            continue
        return True
    return False


def _resolve_lora_path(
    name: Any,
    folder_paths_module: Any | None = None,
    roots: tuple[Path, ...] | None = None,
) -> tuple[str, Path]:
    normalized = _normalize_asset_name(name)
    module = folder_paths_module or import_module("folder_paths")
    allowed_roots = roots or _configured_lora_roots(module)
    resolver = getattr(module, "get_full_path_or_raise", None)
    if not callable(resolver):
        raise FileNotFoundError(normalized)
    try:
        full_path = resolver("loras", normalized)
    except Exception as error:
        raise FileNotFoundError(normalized) from error
    if not full_path:
        raise FileNotFoundError(normalized)
    try:
        path = Path(full_path).expanduser().resolve(strict=True)
    except (OSError, RuntimeError) as error:
        raise FileNotFoundError(normalized) from error
    if not path.is_file():
        raise FileNotFoundError(normalized)
    if not _is_within_roots(path, allowed_roots):
        raise FileNotFoundError(normalized)
    return normalized, path


def _resolve_lora_asset_file(
    value: Any, folder_paths_module: Any | None = None
) -> dict[str, Any]:
    """Match one local file to the live catalog's winning path, without reading it."""
    if not isinstance(value, str) or not value or len(value) > 32768 or "\x00" in value:
        raise AssetRequestError("An absolute LoRA file path is required.")
    selected = Path(value)
    if not selected.is_absolute():
        raise AssetRequestError("An absolute LoRA file path is required.")
    module = folder_paths_module or import_module("folder_paths")
    roots = _configured_lora_roots(module)
    # Reject paths outside the configured roots before inspecting their files.
    if not _is_within_roots(selected, roots):
        raise FileNotFoundError("The LoRA file is outside the configured roots.")
    selected = selected.resolve(strict=True)
    if not selected.is_file() or not _is_within_roots(selected, roots):
        raise FileNotFoundError("The LoRA file is unavailable.")
    candidates = set()
    for root in roots:
        try:
            candidates.add(os.path.normcase(selected.relative_to(root).as_posix()))
        except ValueError:
            continue
    names = module.get_filename_list("loras")
    if not isinstance(names, (list, tuple, set)):
        raise RuntimeError("The ComfyUI LoRA catalog is unavailable.")
    for name in sorted(names, key=lambda item: str(item)):
        try:
            normalized = _normalize_asset_name(name)
            if os.path.normcase(normalized) not in candidates:
                continue
            _, resolved = _resolve_lora_path(name, module, roots)
        except (AssetRequestError, FileNotFoundError, OSError):
            continue
        # A name shadowed by an earlier root must never select another file.
        if resolved != selected:
            continue
        info = resolved.stat()
        return {"name": name, "path": str(resolved), "size_bytes": info.st_size,
                "modified_ns": str(info.st_mtime_ns)}
    raise FileNotFoundError("The ComfyUI catalog does not resolve this exact LoRA file.")


def _safe_existing_sibling(
    candidate: Path, parent: Path, roots: tuple[Path, ...]
) -> Path | None:
    try:
        resolved = candidate.resolve(strict=True)
    except (OSError, RuntimeError):
        return None
    if (
        resolved.parent != parent
        or not resolved.is_file()
        or not _is_within_roots(resolved, roots)
    ):
        return None
    return resolved


def _preview_candidates(lora_path: Path) -> tuple[Path, ...]:
    stem = lora_path.stem
    names = (
        f"{stem}.preview.png",
        f"{stem}.preview.jpg",
        f"{stem}.preview.jpeg",
        f"{stem}.preview.webp",
        f"{stem}.png",
        f"{stem}.jpg",
        f"{stem}.jpeg",
        f"{stem}.webp",
    )
    return tuple(lora_path.with_name(name) for name in names)


def _find_preview(lora_path: Path, roots: tuple[Path, ...]) -> Path | None:
    parent = lora_path.parent
    for candidate in _preview_candidates(lora_path):
        preview = _safe_existing_sibling(candidate, parent, roots)
        if preview is None:
            continue
        try:
            if preview.stat().st_size <= _PREVIEW_MAX_BYTES:
                return preview
        except OSError:
            continue
    return None


def _sidecar_candidates(lora_path: Path) -> tuple[Path, ...]:
    candidates = (
        lora_path.with_suffix(".json"),
        Path(f"{lora_path}.json"),
        lora_path.with_suffix(".civitai.info"),
        Path(f"{lora_path}.civitai.info"),
    )
    unique: list[Path] = []
    seen: set[str] = set()
    for candidate in candidates:
        identity = str(candidate).casefold()
        if identity not in seen:
            seen.add(identity)
            unique.append(candidate)
    return tuple(unique)


def _existing_sidecars(
    lora_path: Path, roots: tuple[Path, ...]
) -> tuple[Path, ...]:
    parent = lora_path.parent
    return tuple(
        sidecar
        for candidate in _sidecar_candidates(lora_path)
        if (sidecar := _safe_existing_sibling(candidate, parent, roots)) is not None
    )


def _read_json_file(
    path: Path, byte_limit: int, budget: _ReadBudget | None = None
) -> dict[str, Any] | None:
    try:
        size = path.stat().st_size
        if size > byte_limit:
            return {}
        if budget is not None and not budget.reserve(size):
            return None
        with path.open("rb") as handle:
            raw = handle.read(byte_limit + 1)
        if len(raw) > byte_limit:
            return {}
        payload = json.loads(raw.decode("utf-8-sig"))
    except (
        OSError,
        UnicodeError,
        json.JSONDecodeError,
        RecursionError,
        TypeError,
        ValueError,
    ):
        return {}
    return payload if isinstance(payload, dict) else {}


def _read_safetensors_metadata(
    path: Path, budget: _ReadBudget | None = None
) -> dict[str, Any] | None:
    if path.suffix.casefold() != ".safetensors":
        return {}
    try:
        with path.open("rb") as handle:
            raw_length = handle.read(8)
            if len(raw_length) != 8:
                return {}
            header_length = struct.unpack("<Q", raw_length)[0]
            if header_length <= 1 or header_length > _SAFETENSORS_HEADER_MAX_BYTES:
                return {}
            if budget is not None and not budget.reserve(8 + header_length):
                return None
            raw_header = handle.read(header_length)
        if len(raw_header) != header_length:
            return {}
        header = json.loads(raw_header.decode("utf-8"))
    except (
        OSError,
        UnicodeError,
        json.JSONDecodeError,
        RecursionError,
        struct.error,
        TypeError,
        ValueError,
    ):
        return {}
    metadata = header.get("__metadata__") if isinstance(header, dict) else None
    return metadata if isinstance(metadata, dict) else {}


def _mapping_value(mapping: Any, *names: str) -> Any:
    if not isinstance(mapping, dict):
        return None
    indexed = {str(key).casefold(): value for key, value in mapping.items()}
    for name in names:
        if name.casefold() in indexed:
            return indexed[name.casefold()]
    return None


def _safe_text(value: Any, *, maximum: int = 256) -> str | None:
    if not isinstance(value, str):
        return None
    text = value.strip()
    return text[:maximum] if text else None


def _safe_identifier(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value >= 0 else None
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip())
    return None


def _trained_words(value: Any) -> list[str]:
    raw_values: list[Any]
    if isinstance(value, (list, tuple)):
        raw_values = list(value)
    elif isinstance(value, str):
        raw_values = [value]
    else:
        return []
    words: list[str] = []
    seen: set[str] = set()
    for raw in raw_values:
        word = _safe_text(raw, maximum=160)
        identity = word.casefold() if word else None
        if word and identity not in seen:
            seen.add(identity)
            words.append(word)
        if len(words) >= 64:
            break
    return words


def _tag_frequency_words(value: Any) -> list[str]:
    if isinstance(value, str) and len(value) <= _SIDECAR_MAX_BYTES:
        try:
            value = json.loads(value)
        except (json.JSONDecodeError, RecursionError, TypeError, ValueError):
            return []
    if not isinstance(value, dict):
        return []
    totals: dict[str, float] = {}
    for frequencies in value.values():
        if not isinstance(frequencies, dict):
            continue
        for tag, count in frequencies.items():
            text = _safe_text(tag, maximum=160)
            if text is None or isinstance(count, bool):
                continue
            try:
                number = float(count)
            except (TypeError, ValueError, OverflowError):
                continue
            if math.isfinite(number):
                totals[text] = totals.get(text, 0.0) + number
    ranked = sorted(totals, key=lambda tag: (-totals[tag], tag.casefold()))
    return ranked[:64]


def _normalized_metadata_source(source: dict[str, Any]) -> dict[str, Any]:
    model = _mapping_value(source, "model")
    model_version = _mapping_value(source, "modelVersion", "model_version")
    base_model = _safe_text(
        _mapping_value(
            source,
            "baseModel",
            "base_model",
            "ss_base_model_version",
            "ss_base_model",
            "ss_sd_model_name",
            "modelspec.architecture",
        )
    ) or _safe_text(_mapping_value(model_version, "baseModel", "base_model"))

    words_value = _mapping_value(source, "trainedWords", "trained_words")
    if words_value is None:
        words_value = _mapping_value(model_version, "trainedWords", "trained_words")
    trained = _trained_words(words_value)
    if not trained:
        trained = _trained_words(
            _mapping_value(
                source,
                "modelspec.trigger_phrase",
                "trigger_phrase",
                "activation_text",
            )
        )
    if not trained:
        trained = _tag_frequency_words(_mapping_value(source, "ss_tag_frequency"))

    model_id_value = _mapping_value(
        source, "modelId", "model_id", "civitai_model_id"
    )
    if model_id_value is None:
        model_id_value = _mapping_value(model, "id")
    model_id = _safe_identifier(model_id_value)

    version_id_value = _mapping_value(
        source,
        "modelVersionId",
        "versionId",
        "version_id",
        "civitai_version_id",
    )
    if version_id_value is None:
        version_id_value = _mapping_value(model_version, "id")
    if version_id_value is None and model_id is not None:
        version_id_value = _mapping_value(source, "id")
    return {
        "base_model": base_model,
        "trained_words": trained,
        "civitai_model_id": model_id,
        "civitai_version_id": _safe_identifier(version_id_value),
    }


def _empty_asset_metadata() -> dict[str, Any]:
    return {
        "base_model": None,
        "trained_words": [],
        "civitai_model_id": None,
        "civitai_version_id": None,
    }


def _merge_asset_metadata(
    current: dict[str, Any], source: dict[str, Any]
) -> None:
    normalized = _normalized_metadata_source(source)
    for field in ("base_model", "civitai_model_id", "civitai_version_id"):
        if normalized[field] is not None:
            current[field] = normalized[field]
    if normalized["trained_words"]:
        current["trained_words"] = normalized["trained_words"]


def _metadata_signature(
    lora_path: Path, lora_stat: os.stat_result, sidecars: tuple[Path, ...]
) -> tuple[Any, ...]:
    sidecar_signatures: list[tuple[str, int, int]] = []
    for path in sidecars:
        try:
            stat = path.stat()
        except OSError:
            continue
        sidecar_signatures.append((path.name, stat.st_size, stat.st_mtime_ns))
    return (lora_stat.st_size, lora_stat.st_mtime_ns, tuple(sidecar_signatures))


def _clone_asset_metadata(metadata: dict[str, Any]) -> dict[str, Any]:
    return {
        "base_model": metadata.get("base_model"),
        "trained_words": list(metadata.get("trained_words") or []),
        "civitai_model_id": metadata.get("civitai_model_id"),
        "civitai_version_id": metadata.get("civitai_version_id"),
    }


def _asset_metadata(
    lora_path: Path,
    lora_stat: os.stat_result,
    roots: tuple[Path, ...],
    budget: _ReadBudget,
) -> dict[str, Any]:
    sidecars = _existing_sidecars(lora_path, roots)
    signature = _metadata_signature(lora_path, lora_stat, sidecars)
    cache_key = str(lora_path)
    with _metadata_cache_lock:
        cached = _metadata_cache.get(cache_key)
        if cached is not None and cached[0] == signature:
            _metadata_cache.move_to_end(cache_key)
            return _clone_asset_metadata(cached[1])

    metadata = _empty_asset_metadata()
    complete = True
    safetensors_metadata = _read_safetensors_metadata(lora_path, budget)
    if safetensors_metadata is None:
        complete = False
    else:
        _merge_asset_metadata(metadata, safetensors_metadata)
    for sidecar in sidecars:
        sidecar_metadata = _read_json_file(sidecar, _SIDECAR_MAX_BYTES, budget)
        if sidecar_metadata is None:
            complete = False
        else:
            _merge_asset_metadata(metadata, sidecar_metadata)

    if complete:
        with _metadata_cache_lock:
            _metadata_cache[cache_key] = (signature, _clone_asset_metadata(metadata))
            _metadata_cache.move_to_end(cache_key)
            while len(_metadata_cache) > _METADATA_CACHE_LIMIT:
                _metadata_cache.popitem(last=False)
    return metadata


def _reset_asset_cache_for_tests() -> None:
    global _catalog_snapshot_key, _catalog_snapshot_at, _catalog_snapshot
    with _catalog_snapshot_lock:
        _catalog_snapshot_key = None
        _catalog_snapshot_at = 0.0
        _catalog_snapshot = None
        with _metadata_cache_lock:
            _metadata_cache.clear()


def _modified_at(stat: os.stat_result) -> str | None:
    try:
        value = datetime.fromtimestamp(stat.st_mtime, timezone.utc)
    except (OSError, OverflowError, ValueError):
        return None
    return value.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _asset_record(
    name: Any,
    folder_paths_module: Any,
    roots: tuple[Path, ...],
    budget: _ReadBudget,
) -> dict[str, Any]:
    normalized, lora_path = _resolve_lora_path(
        name, folder_paths_module, roots
    )
    stat = lora_path.stat()
    relative = PurePosixPath(normalized)
    folder = relative.parent.as_posix()
    preview = _find_preview(lora_path, roots)
    return {
        "name": normalized,
        "filename": relative.name,
        "folder": "" if folder == "." else folder,
        "size_bytes": stat.st_size,
        "modified_at": _modified_at(stat),
        "preview_url": (
            f"{ASSET_PREVIEW_ROUTE}?name="
            f"{urllib_parse.quote(normalized, safe='')}"
            if preview is not None
            else None
        ),
        "metadata": _asset_metadata(lora_path, stat, roots, budget),
    }


def _list_lora_assets(
    folder_paths_module: Any | None = None, *, force_refresh: bool = False
) -> dict[str, Any]:
    global _catalog_snapshot_key, _catalog_snapshot_at, _catalog_snapshot
    module = folder_paths_module or import_module("folder_paths")
    roots = _configured_lora_roots(module)
    snapshot_key = tuple(str(root).casefold() for root in roots)
    with _catalog_snapshot_lock:
        now = time.monotonic()
        if (
            not force_refresh
            and _catalog_snapshot is not None
            and _catalog_snapshot_key == snapshot_key
            and now - _catalog_snapshot_at
            < _LOCAL_CATALOG_SNAPSHOT_TTL_SECONDS
        ):
            return _catalog_snapshot
        try:
            raw_names = module.get_filename_list("loras")
        except Exception as error:
            raise RuntimeError("The ComfyUI LoRA catalog is unavailable.") from error
        if not isinstance(raw_names, (list, tuple, set)):
            raise RuntimeError("The ComfyUI LoRA catalog is invalid.")

        normalized_names: set[str] = set()
        raw_count = len(raw_names)
        for index, raw_name in enumerate(raw_names):
            if index >= _LOCAL_CATALOG_SCAN_MAX_NAMES:
                break
            try:
                normalized_names.add(_normalize_asset_name(raw_name))
            except AssetRequestError:
                continue

        ordered_names = sorted(normalized_names, key=str.casefold)
        selected_names = ordered_names[:_LOCAL_ASSET_MAX_ITEMS]
        budget = _ReadBudget(_LOCAL_METADATA_READ_BUDGET_BYTES)
        items: list[dict[str, Any]] = []
        for name in selected_names:
            try:
                items.append(_asset_record(name, module, roots, budget))
            except (AssetRequestError, FileNotFoundError, OSError, RuntimeError):
                continue
        payload = {
            "items": items,
            "total": (
                raw_count
                if raw_count > _LOCAL_CATALOG_SCAN_MAX_NAMES
                else len(ordered_names)
            ),
            "truncated": (
                raw_count > _LOCAL_CATALOG_SCAN_MAX_NAMES
                or len(ordered_names) > len(selected_names)
            ),
            "metadata_budget": {
                "used_bytes": budget.used,
                "max_bytes": budget.maximum,
                "exhausted": budget.exhausted,
            },
        }
        _catalog_snapshot_key = snapshot_key
        _catalog_snapshot_at = time.monotonic()
        _catalog_snapshot = payload
        return payload


def _published_timestamp(value: Any) -> float:
    if not isinstance(value, str) or not value.strip():
        return float("-inf")
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed.timestamp()
    except (OverflowError, ValueError):
        return float("-inf")


def _latest_civitai_version(model: dict[str, Any]) -> dict[str, Any] | None:
    versions = model.get("modelVersions")
    if not isinstance(versions, list):
        return None
    candidates = [version for version in versions if isinstance(version, dict)]
    if not candidates:
        return None
    return max(
        candidates,
        key=lambda version: (
            _published_timestamp(version.get("publishedAt")),
            _safe_identifier(version.get("id")) or -1,
        ),
    )


def _https_url(value: Any) -> str | None:
    text = _safe_text(value, maximum=2048)
    if text is None:
        return None
    parsed = urllib_parse.urlsplit(text)
    hostname = (parsed.hostname or "").casefold()
    trusted_host = hostname == "civitai.com" or hostname.endswith(".civitai.com")
    return text if parsed.scheme.casefold() == "https" and trusted_host else None


def _representative_image(
    model: dict[str, Any], version: dict[str, Any] | None
) -> dict[str, Any] | None:
    candidates: list[Any] = []
    if isinstance(version, dict) and isinstance(version.get("images"), list):
        candidates.extend(version["images"])
    if isinstance(model.get("images"), list):
        candidates.extend(model["images"])
    for image in candidates:
        if not isinstance(image, dict):
            continue
        url = _https_url(image.get("url"))
        if url is not None:
            return {
                "url": url,
                "type": _safe_text(image.get("type"), maximum=32),
            }
    return None


def _safe_stat_number(value: Any) -> int | float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    if not math.isfinite(number):
        return None
    return int(number) if number.is_integer() else number


def _compact_civitai_item(model: Any) -> dict[str, Any] | None:
    if not isinstance(model, dict):
        return None
    model_id = _safe_identifier(model.get("id"))
    version = _latest_civitai_version(model)
    version_id = _safe_identifier(version.get("id")) if version else None
    creator = model.get("creator")
    creator_name = (
        _safe_text(_mapping_value(creator, "username", "name"))
        if isinstance(creator, dict)
        else _safe_text(creator)
    )
    nsfw_value = model.get("nsfw")
    if isinstance(nsfw_value, bool):
        nsfw = nsfw_value
    else:
        nsfw_level = _safe_stat_number(model.get("nsfwLevel"))
        nsfw = bool(nsfw_level is not None and nsfw_level > 1)

    model_page_url = None
    if model_id is not None:
        model_page_url = f"https://civitai.com/models/{model_id}"
        if version_id is not None:
            model_page_url += f"?modelVersionId={version_id}"

    stats = model.get("stats") if isinstance(model.get("stats"), dict) else {}
    return {
        "id": model_id,
        "name": _safe_text(model.get("name")),
        "creator": creator_name,
        "nsfw": nsfw,
        "model_page_url": model_page_url,
        "version": (
            {
                "id": version_id,
                "name": _safe_text(version.get("name")) if version else None,
                "base_model": (
                    _safe_text(version.get("baseModel")) if version else None
                ),
                "trained_words": (
                    _trained_words(version.get("trainedWords")) if version else []
                ),
            }
            if version is not None
            else None
        ),
        "image": _representative_image(model, version),
        "stats": {
            "download_count": _safe_stat_number(stats.get("downloadCount")),
            "favorite_count": _safe_stat_number(stats.get("favoriteCount")),
            "comment_count": _safe_stat_number(stats.get("commentCount")),
            "rating_count": _safe_stat_number(stats.get("ratingCount")),
            "rating": _safe_stat_number(stats.get("rating")),
        },
    }


def _civitai_query_args(
    q: Any, cursor: Any, limit: Any
) -> tuple[str, str, int]:
    query = q.strip() if isinstance(q, str) else ""
    cursor_text = cursor.strip() if isinstance(cursor, str) else ""
    if len(query) > 200:
        raise AssetRequestError("The Civitai query is too long.")
    if len(cursor_text) > 512:
        raise AssetRequestError("The Civitai cursor is too long.")
    try:
        parsed_limit = int(limit)
    except (TypeError, ValueError, OverflowError) as error:
        raise AssetRequestError("limit must be an integer from 1 to 40.") from error
    if parsed_limit < 1 or parsed_limit > _CIVITAI_MAX_LIMIT:
        raise AssetRequestError("limit must be an integer from 1 to 40.")
    return query, cursor_text, parsed_limit


def _retryable_civitai_status(value: Any) -> bool:
    return isinstance(value, int) and (value == 429 or 500 <= value <= 599)


def _decode_civitai_response(response: Any) -> dict[str, Any]:
    content_length = None
    headers = getattr(response, "headers", None)
    if headers is not None:
        try:
            content_length = int(headers.get("Content-Length", ""))
        except (TypeError, ValueError, OverflowError):
            content_length = None
    if content_length is not None and content_length > _CIVITAI_RESPONSE_MAX_BYTES:
        raise CivitaiUpstreamError("Civitai returned an oversized response.")
    raw = response.read(_CIVITAI_RESPONSE_MAX_BYTES + 1)
    if len(raw) > _CIVITAI_RESPONSE_MAX_BYTES:
        raise CivitaiUpstreamError("Civitai returned an oversized response.")
    try:
        payload = json.loads(raw.decode("utf-8"))
    except (
        UnicodeError,
        json.JSONDecodeError,
        RecursionError,
        TypeError,
        ValueError,
    ) as error:
        raise CivitaiUpstreamError("Civitai returned an invalid response.") from error
    if not isinstance(payload, dict):
        raise CivitaiUpstreamError("Civitai returned an invalid response.")
    return payload


def _request_civitai_document(request: Any) -> dict[str, Any]:
    for attempt in range(2):
        response = None
        retry = False
        try:
            response = urllib_request.urlopen(
                request, timeout=_CIVITAI_TIMEOUT_SECONDS
            )
            status = getattr(response, "status", 200)
            if isinstance(status, int) and status >= 400:
                if attempt == 0 and _retryable_civitai_status(status):
                    retry = True
                else:
                    raise CivitaiUpstreamError(
                        "Civitai returned an HTTP error."
                    )
            else:
                return _decode_civitai_response(response)
        except urllib_error.HTTPError as error:
            close_error = getattr(error, "close", None)
            if callable(close_error):
                close_error()
            if attempt == 0 and _retryable_civitai_status(error.code):
                retry = True
            else:
                raise CivitaiUpstreamError(
                    "The Civitai request failed."
                ) from error
        except CivitaiUpstreamError:
            raise
        except (
            urllib_error.URLError,
            TimeoutError,
            OSError,
            TypeError,
            ValueError,
        ) as error:
            raise CivitaiUpstreamError("The Civitai request failed.") from error
        finally:
            close = getattr(response, "close", None)
            if callable(close):
                close()
        if retry:
            time.sleep(_CIVITAI_RETRY_DELAY_SECONDS)
    raise CivitaiUpstreamError("The Civitai request failed.")


def _fetch_civitai_assets(
    q: Any = "", cursor: Any = "", limit: Any = _CIVITAI_DEFAULT_LIMIT
) -> dict[str, Any]:
    query, cursor_text, parsed_limit = _civitai_query_args(q, cursor, limit)
    parameters = [
        ("types", "LORA"),
        ("limit", str(parsed_limit)),
        ("sort", "Most Downloaded"),
        ("nsfw", "false"),
        ("primaryFileOnly", "true"),
    ]
    if query:
        parameters.append(("query", query))
    if cursor_text:
        parameters.append(("cursor", cursor_text))
    url = f"{_CIVITAI_ENDPOINT}?{urllib_parse.urlencode(parameters)}"
    request = urllib_request.Request(
        url,
        headers={"Accept": "application/json", "User-Agent": _CIVITAI_USER_AGENT},
        method="GET",
    )
    payload = _request_civitai_document(request)

    if not isinstance(payload, dict) or not isinstance(payload.get("items"), list):
        raise CivitaiUpstreamError("Civitai returned an invalid response.")
    items = [
        compact
        for item in payload["items"]
        if (compact := _compact_civitai_item(item)) is not None
    ]
    metadata = payload.get("metadata")
    next_cursor = (
        _safe_text(_mapping_value(metadata, "nextCursor"), maximum=512)
        if isinstance(metadata, dict)
        else None
    )
    return {"items": items, "next_cursor": next_cursor}


def _request_query(request: Any) -> Any:
    rel_url = getattr(request, "rel_url", None)
    query = getattr(rel_url, "query", None)
    return query if query is not None else {}


def _json_error(code: str, message: str, status: int):
    return web.json_response(
        {"error": code, "message": message},
        status=status,
        headers={"Cache-Control": "no-store"},
    )


async def _route_lora_resolve(request: Any):
    if getattr(request, "content_type", "") != "application/json":
        return _json_error("invalid_request", "Send a JSON file reference.", 400)
    if (getattr(request, "content_length", 0) or 0) > 65536:
        return _json_error("invalid_request", "The file reference is too large.", 400)
    try:
        body = await request.json()
        if not isinstance(body, dict):
            raise AssetRequestError("A file reference is required.")
        payload = await asyncio.to_thread(_resolve_lora_asset_file, body.get("path"))
    except (AssetRequestError, ValueError, TypeError):
        return _json_error("invalid_request", "A valid absolute LoRA file path is required.", 400)
    except (FileNotFoundError, OSError):
        return _json_error("lora_file_unmatched", "ComfyUI does not resolve this exact LoRA file.", 409)
    except Exception:
        return _json_error("asset_resolve_failed", "The live LoRA catalog could not be read.", 500)
    return web.json_response(payload, headers={"Cache-Control": "no-store"})


async def _route_lora_assets(request: Any):
    query = _request_query(request)
    refresh_value = str(query.get("refresh", "")).strip().casefold()
    force_refresh = refresh_value in {"1", "true", "yes"}
    try:
        payload = await asyncio.to_thread(
            _list_lora_assets,
            force_refresh=force_refresh,
        )
    except Exception:
        return _json_error(
            "asset_scan_failed",
            "The local LoRA catalog could not be read.",
            500,
        )
    return web.json_response(payload, headers={"Cache-Control": "no-store"})


def _preview_for_asset(name: str) -> Path | None:
    module = import_module("folder_paths")
    roots = _configured_lora_roots(module)
    _, lora_path = _resolve_lora_path(name, module, roots)
    preview = _find_preview(lora_path, roots)
    if preview is None:
        return None
    allowed_names = {candidate.name.casefold() for candidate in _preview_candidates(lora_path)}
    if preview.name.casefold() not in allowed_names:
        return None
    return _safe_existing_sibling(preview, lora_path.parent, roots)


async def _route_lora_preview(request: Any):
    query = _request_query(request)
    try:
        normalized = _normalize_asset_name(query.get("name"))
    except (AssetRequestError, AttributeError):
        return _json_error("invalid_name", "A valid LoRA name is required.", 400)
    try:
        preview = await asyncio.to_thread(_preview_for_asset, normalized)
    except (FileNotFoundError, OSError, RuntimeError):
        preview = None
    if preview is None:
        return _json_error("preview_not_found", "No preview was found.", 404)
    return web.FileResponse(
        path=preview,
        headers={
            "Cache-Control": "private, max-age=3600",
            "Cross-Origin-Resource-Policy": "same-origin",
            "X-Content-Type-Options": "nosniff",
        },
    )


async def _route_civitai_assets(request: Any):
    query = _request_query(request)
    try:
        payload = await asyncio.to_thread(
            _fetch_civitai_assets,
            query.get("q", ""),
            query.get("cursor", ""),
            query.get("limit", str(_CIVITAI_DEFAULT_LIMIT)),
        )
    except AssetRequestError as error:
        return _json_error("invalid_request", str(error), 400)
    except Exception:
        return _json_error(
            "civitai_upstream_error",
            "The Civitai catalog is temporarily unavailable.",
            502,
        )
    return web.json_response(payload, headers={"Cache-Control": "no-store"})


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
    global web
    web = aiohttp_web
    asset_marker = "_anythingwhatiwant_lora_asset_routes_v1"
    if not getattr(server, asset_marker, False):
        routes.get(ASSET_API_ROUTE)(_route_lora_assets)
        routes.get(f"{ASSET_API_ROUTE}/preview")(_route_lora_preview)
        routes.get(f"{ASSET_API_ROUTE}/civitai")(_route_civitai_assets)
        setattr(server, asset_marker, True)
    resolve_marker = "_anythingwhatiwant_lora_resolve_routes_v1"
    if not getattr(server, resolve_marker, False):
        routes.post(f"{ASSET_API_ROUTE}/resolve")(_route_lora_resolve)
        setattr(server, resolve_marker, True)
    return True


def _validate_lora_inputs(
    lora_name: str,
    lora_stack_json: str = "",
    strength_model: float = 1.0,
    strength_clip: float = 1.0,
    **_kwargs: Any,
) -> bool | str:
    """Validate the serialized stack shared by stable and direct V3 nodes."""

    rows = _stack_rows(
        lora_stack_json,
        lora_name,
        strength_model,
        strength_clip,
    )
    available = _lora_choices()
    try:
        for row in rows:
            if (
                row["name"]
                and row["enabled"]
                and not (
                    row["strength_model"] == 0
                    and row["strength_clip"] == 0
                )
            ):
                recover_catalog_name(
                    row["name"],
                    available,
                    label="LoRA",
                    strict=True,
                )
    except ValueError as error:
        return str(error)
    return True


def _lora_file_signature(path: str) -> tuple[int, int, int, int, int]:
    """Identify replacements and in-place edits without reading model weights."""

    info = os.stat(path)
    return (
        info.st_size,
        info.st_mtime_ns,
        info.st_ctime_ns,
        info.st_ino,
        info.st_dev,
    )


def _active_lora_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [
        row for row in rows
        if row["name"] and row["enabled"]
        and (row["strength_model"] != 0 or row["strength_clip"] != 0)
    ]


def _resolved_lora_rows(rows: list[dict[str, Any]]) -> list[tuple[dict[str, Any], str]]:
    folder_paths = import_module("folder_paths")
    available_loras = _lora_choices()
    resolved: list[tuple[dict[str, Any], str]] = []
    for row in rows:
        name = recover_catalog_name(row["name"], available_loras, label="LoRA")
        current_row = row if name == row["name"] else {**row, "name": name}
        resolved.append((current_row, folder_paths.get_full_path_or_raise("loras", name)))
    return resolved


def _lora_cache_fingerprint(
    lora_name: str,
    strength_model: float,
    strength_clip: float,
    lora_stack_json: str = "",
    **_kwargs: Any,
) -> str:
    """Invalidate Comfy's node output cache when an active weight file changes."""

    rows = _active_lora_rows(_stack_rows(
        lora_stack_json, lora_name, strength_model, strength_clip
    ))
    if not rows:
        return "lora-studio:empty:v1"
    files: dict[str, tuple[int, int, int, int, int]] = {}
    for _row, path in _resolved_lora_rows(rows):
        if path not in files:
            files[path] = _lora_file_signature(path)
    return json.dumps(files, sort_keys=True, separators=(",", ":"))


def _execute_lora_stack(
    model: Any,
    clip: Any,
    lora_name: str,
    strength_model: float,
    strength_clip: float,
    lora_stack_json: str = "",
    trigger_mode: str = "all",
    *,
    loaded_lora_cache: dict[str, tuple[Any, Any]],
    loaded_lora: tuple[str, Any, Any] | tuple[str, Any] | None = None,
    loaded_lora_signatures: dict[str, tuple[int, int, int, int, int]] | None = None,
) -> tuple[
    tuple[Any, Any, str],
    tuple[str, Any, Any] | tuple[str, Any] | None,
]:
    """Apply a LoRA stack while keeping cache ownership outside the service."""

    rows = _stack_rows(
        lora_stack_json,
        lora_name,
        strength_model,
        strength_clip,
    )
    active_rows = _active_lora_rows(rows)
    signatures = loaded_lora_signatures if loaded_lora_signatures is not None else {}

    if not active_rows:
        loaded_lora_cache.clear()
        signatures.clear()
        return (model, clip, ""), None

    comfy_utils = import_module("comfy.utils")
    comfy_sd = import_module("comfy.sd")

    resolved_rows = _resolved_lora_rows(active_rows)

    referenced_paths = {path for _, path in resolved_rows}
    for cached_path in list(loaded_lora_cache):
        if cached_path not in referenced_paths:
            del loaded_lora_cache[cached_path]
    for cached_path in list(signatures):
        if cached_path not in referenced_paths:
            del signatures[cached_path]

    current_model = model
    current_clip = clip
    mode = _trigger_mode(trigger_mode)
    triggers: list[str] = []
    trigger_keys: set[str] = set()
    tags: list[str] = []
    latest_loaded_lora = None
    for row, path in resolved_rows:
        signature = _lora_file_signature(path)
        cached = loaded_lora_cache.get(path)
        if signatures.get(path) != signature:
            loaded_lora_cache.pop(path, None)
            signatures.pop(path, None)
            cached = None
        if cached is None:
            lora, metadata = comfy_utils.load_torch_file(
                path,
                safe_load=True,
                return_metadata=True,
            )
            if _lora_file_signature(path) != signature:
                raise ValueError("LoRA file changed while loading; queue the workflow again.")
            cached = (lora, metadata)
            loaded_lora_cache[path] = cached
            signatures[path] = signature
        lora, metadata = cached
        latest_loaded_lora = (path, lora, metadata)
        current_model, current_clip = comfy_sd.load_lora_for_models(
            current_model,
            current_clip,
            lora,
            row["strength_model"],
            row["strength_clip"],
            lora_metadata=metadata,
        )
        available_triggers = _trigger_words(row["trigger_text"])
        if mode == "selected":
            emitted_triggers = row["selected_triggers"]
        elif mode == "none":
            emitted_triggers = []
        else:
            emitted_triggers = available_triggers
        for trigger in emitted_triggers:
            key = trigger.casefold()
            if key in trigger_keys:
                continue
            trigger_keys.add(key)
            triggers.append(trigger)
        tags.append(
            _lora_tag(
                row["name"],
                row["strength_model"],
                row["strength_clip"],
            )
        )

    trigger_text = ", ".join(triggers)
    tag_text = " ".join(tags)
    lora_prompt = ", ".join(part for part in (trigger_text, tag_text) if part)
    return (current_model, current_clip, lora_prompt), latest_loaded_lora


_register_routes()

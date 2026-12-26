"""Compact resolution presets with exact custom values for ComfyUI."""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import stat
import threading
from math import gcd
from pathlib import Path
from typing import Any

try:
    from ..._awiw_core.atomic_io import atomic_replace
    from ..._awiw_core.http import request_json_object
    from ..._awiw_core.storage_migration import awiw_storage_path
except ImportError:
    from _awiw_core.atomic_io import atomic_replace
    from _awiw_core.http import request_json_object
    from _awiw_core.storage_migration import awiw_storage_path


FEATURE_DIRECTORY = Path(__file__).resolve().parent
PACKAGE_ROOT = FEATURE_DIRECTORY.parents[1]
SHIPPED_PRESET_FILE = FEATURE_DIRECTORY / "presets.json"
LEGACY_PRESET_FILE = PACKAGE_ROOT / "ResolutionStudio" / "presets.json"
LAYOUT_MIGRATION_VERSION = 1


def _default_preset_path() -> Path:
    """Resolve writable presets outside the installed custom-node package."""
    owned = awiw_storage_path("ResolutionStudio", "presets.json")
    if owned is not None:
        return owned

    try:
        import folder_paths  # type: ignore

        getter = getattr(folder_paths, "get_user_directory", None)
        user_directory = getter() if callable(getter) else None
        if not user_directory:
            user_directory = getattr(folder_paths, "user_directory", None)
        if user_directory:
            return (
                Path(user_directory)
                / "Anythingwhatiwant"
                / "ResolutionStudio"
                / "presets.json"
            )
    except (ImportError, OSError, TypeError):
        pass

    # Portable imports do not have ComfyUI's folder_paths module. Keep their
    # writable fallback out of the source/install tree as well.
    return (
        Path.home()
        / ".comfyui"
        / "Anythingwhatiwant"
        / "ResolutionStudio"
        / "presets.json"
    )


PRESET_FILE = _default_preset_path()
API_BASE = "/anythingwhatiwant/resolution-presets"
EMPTY_PRESET_OPTION = "(no saved presets)"
ALIGNMENTS = (0, 8, 16, 32, 64)
ALIGNMENT_OPTIONS = ("off", "8", "16", "32", "64")
MODES = ("preset", "custom")
PRESET_DOCUMENT_VERSION = 2
ASPECT_RATIO_OPTIONS = (
    "square_1_1",
    "portrait_2_3",
    "portrait_3_4",
    "portrait_4_5",
    "portrait_9_16",
    "landscape_3_2",
    "landscape_4_3",
    "landscape_5_4",
    "wide_16_9",
    # Appended so workflows saved with the original positional combo retain
    # their selected index when ComfyUI restores widgets_values.
    "portrait_1_2",
    "portrait_5_7",
    "landscape_7_5",
    "wide_2_1",
    "ultrawide_21_9",
)
OUTPUT_SCALE_OPTIONS = ("base", "2x", "3x", "4x")
OUTPUT_SCALE_MULTIPLIERS = {"base": 1, "2x": 2, "3x": 3, "4x": 4}
RESIZE_POLICIES = ("downscale_only", "allow_enlarge")
RESIZE_FITS = ("center_crop", "stretch")
DEFAULT_ASPECT_RATIO = "portrait_2_3"
DEFAULT_DRAFT_WIDTH = 1024
DEFAULT_DRAFT_HEIGHT = 1536
DEFAULT_DRAFT_ALIGNMENT = "8"
DEFAULT_DRAFT_NAME = "Portrait 2:3 · 1024 × 1536"
MIN_DIMENSION = 1
MAX_DIMENSION = 65536
MAX_NAME_LENGTH = 80
MAX_IMAGE_DIMENSION = 16384
MAX_IMAGE_TOTAL_PIXELS = 64 * 1024 * 1024

LEGACY_DEFAULT_PRESETS = (
    {"name": "Square 1:1", "width": 1024, "height": 1024, "alignment": 8},
    {"name": "Portrait 2:3", "width": 1024, "height": 1536, "alignment": 8},
    {"name": "Landscape 3:2", "width": 1536, "height": 1024, "alignment": 8},
    {"name": "Wide 16:9", "width": 1536, "height": 864, "alignment": 8},
)

# These are the only records introduced by the v1 -> v2 migration. Keeping
# them separate from the legacy defaults means a preset intentionally deleted
# by the user before upgrading is not silently recreated.
V2_DEFAULT_PRESET_ADDITIONS = (
    {"name": "Portrait 3:4", "width": 960, "height": 1280, "alignment": 8},
    {"name": "Portrait 4:5", "width": 1024, "height": 1280, "alignment": 8},
    {"name": "Portrait 9:16", "width": 864, "height": 1536, "alignment": 8},
    {"name": "Landscape 4:3", "width": 1280, "height": 960, "alignment": 8},
    {"name": "Landscape 5:4", "width": 1280, "height": 1024, "alignment": 8},
)

DEFAULT_PRESETS = LEGACY_DEFAULT_PRESETS + V2_DEFAULT_PRESET_ADDITIONS

LOGGER = logging.getLogger(__name__)
_LIBRARY_LOCK = threading.RLock()
web = None


class PresetExistsError(FileExistsError):
    """Raised when a save would replace a preset without confirmation."""

    def __init__(self, preset: str, current_revision: str):
        super().__init__(f"Resolution preset '{preset}' already exists")
        self.preset = preset
        self.current_revision = current_revision


class PresetRevisionError(ValueError):
    """Raised when the preset library changed after the editor loaded it."""

    def __init__(self, current_revision: str):
        super().__init__("Resolution presets changed. Refresh before continuing.")
        self.current_revision = current_revision


def _default_document() -> dict[str, Any]:
    return {
        "version": PRESET_DOCUMENT_VERSION,
        "recent": "Portrait 2:3",
        "presets": [dict(record) for record in DEFAULT_PRESETS],
    }


def _normalize_name(value: Any) -> str:
    if not isinstance(value, str):
        raise ValueError("preset name must be text")
    if any(ord(character) < 32 or ord(character) == 127 for character in value):
        raise ValueError("preset name cannot contain control characters")
    name = " ".join(value.strip().split())
    if not name:
        raise ValueError("preset name cannot be empty")
    if len(name) > MAX_NAME_LENGTH:
        raise ValueError(f"preset name cannot exceed {MAX_NAME_LENGTH} characters")
    return name


def _dimension(value: Any, field: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"{field} must be an integer")
    if value < MIN_DIMENSION or value > MAX_DIMENSION:
        raise ValueError(
            f"{field} must be between {MIN_DIMENSION} and {MAX_DIMENSION}"
        )
    return value


def _alignment(value: Any) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value not in ALIGNMENTS:
        raise ValueError("alignment must be one of: 0, 8, 16, 32, 64")
    return value


def _widget_alignment(value: Any) -> int:
    if value == "off":
        return 0
    if isinstance(value, str) and value in ALIGNMENT_OPTIONS[1:]:
        return int(value)
    raise ValueError("alignment must be off, 8, 16, 32, or 64")


def _aspect_ratio(value: Any) -> str:
    if not isinstance(value, str) or value not in ASPECT_RATIO_OPTIONS:
        raise ValueError("aspect_ratio must be a supported ratio template")
    return value


def _output_scale(value: Any) -> str:
    if not isinstance(value, str):
        raise ValueError("output_scale must be base, 2x, 3x, or 4x")
    normalized = value.strip().casefold().replace("×", "x")
    if normalized not in OUTPUT_SCALE_OPTIONS:
        raise ValueError("output_scale must be base, 2x, 3x, or 4x")
    return normalized


def _resize_policy(value: Any) -> str:
    if not isinstance(value, str) or value not in RESIZE_POLICIES:
        raise ValueError("resize_policy must be downscale_only or allow_enlarge")
    return value


def _resize_fit(value: Any) -> str:
    if not isinstance(value, str) or value not in RESIZE_FITS:
        raise ValueError("resize_fit must be center_crop or stretch")
    return value


def _draft_name(value: Any) -> str:
    if not isinstance(value, str):
        raise ValueError("draft_name must be text")
    return value


def _as_bool(value: Any, field: str) -> bool:
    if isinstance(value, bool):
        return value
    if value in (0, 1):
        return bool(value)
    if isinstance(value, str):
        lowered = value.strip().casefold()
        if lowered == "true":
            return True
        if lowered == "false":
            return False
    raise ValueError(f"{field} must be true or false")


def _snap_dimension(value: int, alignment: int) -> int:
    """Snap to the nearest grid with exact half-way values rounding upward."""

    value = _dimension(value, "dimension")
    alignment = _alignment(alignment)
    if alignment == 0:
        return value
    snapped = ((value + alignment // 2) // alignment) * alignment
    return min(MAX_DIMENSION, max(alignment, snapped))


def _normalize_record(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise ValueError("each resolution preset must be an object")
    return {
        "name": _normalize_name(value.get("name")),
        "width": _dimension(value.get("width"), "width"),
        "height": _dimension(value.get("height"), "height"),
        "alignment": _alignment(value.get("alignment", 0)),
    }


def _normalize_document(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise ValueError("resolution preset file must contain a JSON object")
    version = value.get("version", 1)
    if (
        isinstance(version, bool)
        or not isinstance(version, int)
        or version not in (1, PRESET_DOCUMENT_VERSION)
    ):
        raise ValueError("unsupported resolution preset file version")

    raw_presets = value.get("presets")
    if not isinstance(raw_presets, list):
        raise ValueError("resolution preset file must contain a presets list")

    presets: list[dict[str, Any]] = []
    seen: set[str] = set()
    for raw_record in raw_presets:
        record = _normalize_record(raw_record)
        key = record["name"].casefold()
        if key in seen:
            raise ValueError(f"duplicate resolution preset name: {record['name']}")
        seen.add(key)
        presets.append(record)

    recent_value = value.get("recent")
    recent = None
    if isinstance(recent_value, str):
        recent_key = recent_value.casefold()
        recent = next(
            (record["name"] for record in presets if record["name"].casefold() == recent_key),
            None,
        )
    if recent is None and presets:
        recent = presets[0]["name"]

    return {"version": version, "recent": recent, "presets": presets}


def _migrate_document(document: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    """Upgrade an old library once without replacing user-owned records."""

    if document["version"] == PRESET_DOCUMENT_VERSION:
        return document, False
    if document["version"] != 1:
        raise ValueError("unsupported resolution preset file version")

    migrated = {
        "version": PRESET_DOCUMENT_VERSION,
        "recent": document["recent"],
        "presets": [dict(record) for record in document["presets"]],
    }
    seen = {record["name"].casefold() for record in migrated["presets"]}
    for default_record in V2_DEFAULT_PRESET_ADDITIONS:
        if default_record["name"].casefold() not in seen:
            migrated["presets"].append(dict(default_record))
            seen.add(default_record["name"].casefold())
    if migrated["recent"] is None and migrated["presets"]:
        migrated["recent"] = migrated["presets"][0]["name"]
    return migrated, True


def _read_document_file(path: Path) -> tuple[dict[str, Any], bool]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    return _migrate_document(_normalize_document(payload))


def _record_values_equal(left: dict[str, Any], right: dict[str, Any]) -> bool:
    """Compare records while treating preset-name casing as one identity."""

    return (
        left["name"].casefold() == right["name"].casefold()
        and left["width"] == right["width"]
        and left["height"] == right["height"]
        and left["alignment"] == right["alignment"]
    )


def _is_shipped_default_document(document: dict[str, Any]) -> bool:
    default = _default_document()
    if document["version"] != default["version"]:
        return False
    if document["recent"] != default["recent"]:
        return False
    if len(document["presets"]) != len(default["presets"]):
        return False
    return all(
        _record_values_equal(current, expected)
        for current, expected in zip(document["presets"], default["presets"])
    )


def _layout_migration_marker() -> Path:
    return PRESET_FILE.parent / "layout_migration_v1.json"


def _layout_migration_is_complete() -> bool:
    marker = _layout_migration_marker()
    try:
        payload = json.loads(marker.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return False
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        LOGGER.warning("Could not read Resolution Studio migration marker %s: %s", marker, error)
        return False
    return (
        isinstance(payload, dict)
        and payload.get("version") == LAYOUT_MIGRATION_VERSION
    )


def _migration_sources() -> tuple[tuple[str, Path], ...]:
    """Return old writable locations in deterministic conflict precedence."""

    return (
        ("pre-layout", LEGACY_PRESET_FILE),
        ("feature-local", SHIPPED_PRESET_FILE),
    )


def _is_reparse_point(path_stat: os.stat_result) -> bool:
    """Recognize symlinks and Windows junction/reparse entries via lstat."""

    attributes = int(getattr(path_stat, "st_file_attributes", 0) or 0)
    reparse_flag = int(getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x0400))
    return stat.S_ISLNK(path_stat.st_mode) or bool(attributes & reparse_flag)


def _ordinary_migration_source_stat(
    path: Path,
) -> tuple[os.stat_result | None, bool, str | None]:
    """Validate every lexical pack-root component without following reparse entries.

    The boolean is true only when the source does not exist. Other failures are
    returned as a reason so callers can fail closed while preserving the path.
    """

    try:
        relative = path.relative_to(PACKAGE_ROOT)
    except ValueError:
        return None, False, "source path escapes the package root"

    current = PACKAGE_ROOT
    candidates = [current]
    for part in relative.parts:
        current /= part
        candidates.append(current)

    final_index = len(candidates) - 1
    for index, candidate in enumerate(candidates):
        try:
            inspected = candidate.lstat()
        except FileNotFoundError:
            return None, True, None
        except OSError as error:
            return None, False, f"could not inspect {candidate}: {error}"
        if _is_reparse_point(inspected):
            return None, False, f"link or Windows reparse point: {candidate}"
        if index == final_index:
            if not stat.S_ISREG(inspected.st_mode):
                return None, False, f"source is not a regular file: {candidate}"
            return inspected, False, None
        if not stat.S_ISDIR(inspected.st_mode):
            return None, False, f"parent is not an ordinary directory: {candidate}"
    return None, True, None


def _lexical_path_identity(path: Path) -> str:
    """Normalize a path for de-duplication without resolving links/junctions."""

    return os.path.normcase(os.path.abspath(os.fspath(path)))


def _migration_source_document(
    label: str,
    path: Path,
) -> tuple[dict[str, Any] | None, bool]:
    """Read a regular legacy file; the boolean reports inspection failure."""

    _entry, missing, unsafe_reason = _ordinary_migration_source_stat(path)
    if missing:
        return None, False
    if unsafe_reason is not None:
        LOGGER.warning(
            "Refusing to migrate unsafe %s Resolution Studio preset entry %s; "
            "source kept (%s)",
            label,
            path,
            unsafe_reason,
        )
        return None, True
    try:
        document, _changed = _read_document_file(path)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError, ValueError) as error:
        LOGGER.warning(
            "Could not read %s Resolution Studio presets %s; source kept: %s",
            label,
            path,
            error,
        )
        return None, True
    if _is_shipped_default_document(document):
        return None, False
    return document, False


def _merge_migration_document(
    target: dict[str, Any],
    source: dict[str, Any],
    *,
    source_label: str,
) -> bool:
    """Merge user-owned source records without replacing canonical conflicts."""

    changed = False
    default_by_name = {
        record["name"].casefold(): record for record in _default_document()["presets"]
    }
    target_by_name = {
        record["name"].casefold(): index
        for index, record in enumerate(target["presets"])
    }
    for source_record in source["presets"]:
        key = source_record["name"].casefold()
        shipped_record = default_by_name.get(key)
        if shipped_record is not None and _record_values_equal(source_record, shipped_record):
            continue

        target_index = target_by_name.get(key)
        if target_index is None:
            target["presets"].append(dict(source_record))
            target_by_name[key] = len(target["presets"]) - 1
            changed = True
            continue

        target_record = target["presets"][target_index]
        if _record_values_equal(target_record, source_record):
            continue
        # A migrated customization may replace an untouched bundled default,
        # but never another user-owned record at the canonical destination.
        if shipped_record is not None and _record_values_equal(target_record, shipped_record):
            target["presets"][target_index] = dict(source_record)
            changed = True
            continue
        LOGGER.warning(
            "Resolution preset %r from %s conflicts case-insensitively with canonical "
            "preset %r; canonical value kept and source file preserved",
            source_record["name"],
            source_label,
            target_record["name"],
        )
    return changed


def _write_layout_migration_marker(source_labels: list[str]) -> None:
    marker = _layout_migration_marker()
    payload = {
        "version": LAYOUT_MIGRATION_VERSION,
        "sources": source_labels,
    }
    try:
        _atomic_write_json(marker, payload)
    except OSError as error:
        # The canonical copy is already durable. Without a marker the merge is
        # safely retried and remains idempotent; every source is still present.
        LOGGER.warning("Could not write Resolution Studio migration marker %s: %s", marker, error)


def _migrate_layout_storage() -> None:
    """Copy old in-package user presets into canonical ComfyUI user storage.

    Old files are deliberately never deleted or rewritten. This keeps both
    ambiguous case-insensitive conflicts and failed migrations recoverable.
    """

    if _layout_migration_is_complete():
        return

    candidates: list[tuple[str, Path, dict[str, Any]]] = []
    inspection_failed = False
    target_identity = _lexical_path_identity(PRESET_FILE)
    seen_paths: set[str] = set()
    for label, source_path in _migration_sources():
        source_identity = _lexical_path_identity(source_path)
        if source_identity == target_identity or source_identity in seen_paths:
            continue
        seen_paths.add(source_identity)
        document, failed = _migration_source_document(label, source_path)
        inspection_failed = inspection_failed or failed
        if document is not None:
            candidates.append((label, source_path, document))

    if not candidates:
        if inspection_failed and not PRESET_FILE.exists():
            raise ValueError(
                "Could not safely inspect old Resolution Studio presets; "
                "the source was preserved and no canonical file was written"
            )
        return

    target_exists = PRESET_FILE.exists()
    target_needs_upgrade = False
    if target_exists:
        try:
            target, target_needs_upgrade = _read_document_file(PRESET_FILE)
        except (OSError, UnicodeDecodeError, json.JSONDecodeError, ValueError) as error:
            raise ValueError(f"Could not read resolution presets: {error}") from error
        merge_candidates = candidates
    else:
        first_label, _first_path, first_document = candidates[0]
        target = {
            "version": PRESET_DOCUMENT_VERSION,
            "recent": first_document["recent"],
            "presets": [dict(record) for record in first_document["presets"]],
        }
        merge_candidates = candidates[1:]
        LOGGER.info("Migrating Resolution Studio presets from %s storage", first_label)

    changed = target_needs_upgrade or not target_exists
    for label, _path, document in merge_candidates:
        changed = (
            _merge_migration_document(target, document, source_label=label)
            or changed
        )

    if changed:
        try:
            _atomic_write_document(target)
        except OSError as error:
            raise ValueError(
                "Could not migrate old Resolution Studio presets; source files "
                f"were preserved: {error}"
            ) from error

    if not inspection_failed:
        _write_layout_migration_marker([label for label, _path, _doc in candidates])


def _read_document() -> dict[str, Any]:
    _migrate_layout_storage()
    try:
        document, changed = _read_document_file(PRESET_FILE)
    except FileNotFoundError:
        return _default_document()
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ValueError(f"Could not read resolution presets: {error}") from error
    if changed:
        try:
            _atomic_write_document(document)
        except OSError as error:
            raise ValueError(f"Could not upgrade resolution presets: {error}") from error
    return document


def _revision(document: dict[str, Any]) -> str:
    encoded = json.dumps(
        document["presets"],
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    encoded = json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8") + b"\n"

    def warn_cleanup(temporary_path: Path, _error: OSError) -> None:
        LOGGER.warning("Could not remove temporary preset file %s", temporary_path)

    atomic_replace(path, encoded, on_cleanup_error=warn_cleanup)


def _atomic_write_document(document: dict[str, Any]) -> None:
    _atomic_write_json(PRESET_FILE, document)


def _library_snapshot(document: dict[str, Any] | None = None) -> dict[str, Any]:
    with _LIBRARY_LOCK:
        normalized = document if document is not None else _read_document()
        return {
            "presets": [dict(record) for record in normalized["presets"]],
            "recent": normalized["recent"],
            "revision": _revision(normalized),
            "shipped": [dict(record) for record in DEFAULT_PRESETS],
        }


def _find_preset(document: dict[str, Any], name: Any) -> tuple[int, dict[str, Any]]:
    normalized_name = _normalize_name(name)
    key = normalized_name.casefold()
    for index, record in enumerate(document["presets"]):
        if record["name"].casefold() == key:
            return index, record
    raise ValueError(f"Resolution preset '{normalized_name}' was not found")


def _check_revision(document: dict[str, Any], expected_revision: str | None) -> None:
    if expected_revision is not None and expected_revision != _revision(document):
        raise PresetRevisionError(_revision(document))


def _save_preset(
    name: Any,
    width: Any,
    height: Any,
    alignment: Any,
    *,
    overwrite: bool = False,
    expected_revision: str | None = None,
) -> dict[str, Any]:
    with _LIBRARY_LOCK:
        document = _read_document()
        if overwrite and expected_revision is None:
            raise PresetRevisionError(_revision(document))
        _check_revision(document, expected_revision)
        normalized_name = _normalize_name(name)
        normalized_alignment = _alignment(alignment)
        record = {
            "name": normalized_name,
            "width": _snap_dimension(_dimension(width, "width"), normalized_alignment),
            "height": _snap_dimension(_dimension(height, "height"), normalized_alignment),
            "alignment": normalized_alignment,
        }

        key = normalized_name.casefold()
        existing_index = next(
            (
                index
                for index, candidate in enumerate(document["presets"])
                if candidate["name"].casefold() == key
            ),
            None,
        )
        if existing_index is not None and not overwrite:
            existing = document["presets"][existing_index]
            raise PresetExistsError(existing["name"], _revision(document))
        if existing_index is None and overwrite:
            raise ValueError(
                f"Resolution preset '{normalized_name}' was not found for update"
            )
        if existing_index is None:
            document["presets"].append(record)
        else:
            document["presets"][existing_index] = record

        document["recent"] = record["name"]
        _atomic_write_document(document)
        return {**_library_snapshot(document), "selected": record["name"], "record": dict(record)}


def _delete_preset(
    name: Any,
    *,
    expected_revision: str | None = None,
) -> dict[str, Any]:
    with _LIBRARY_LOCK:
        document = _read_document()
        if expected_revision is None:
            raise PresetRevisionError(_revision(document))
        _check_revision(document, expected_revision)
        index, removed = _find_preset(document, name)
        document["presets"].pop(index)
        if document["presets"]:
            fallback_index = min(index, len(document["presets"]) - 1)
            document["recent"] = document["presets"][fallback_index]["name"]
        else:
            document["recent"] = None
        _atomic_write_document(document)
        return {
            **_library_snapshot(document),
            "selected": document["recent"],
            "deleted": removed["name"],
        }


def _set_recent(name: Any) -> dict[str, Any]:
    with _LIBRARY_LOCK:
        document = _read_document()
        if name is None:
            if document["presets"]:
                raise ValueError("preset must be a selected preset name")
            selected = None
        else:
            _, record = _find_preset(document, name)
            selected = record["name"]
        if document["recent"] == selected:
            return _library_snapshot(document)
        document["recent"] = selected
        _atomic_write_document(document)
        return _library_snapshot(document)


def _resolve_dimensions(
    mode: Any,
    preset: Any,
    custom_width: Any,
    custom_height: Any,
    swapped: Any,
) -> tuple[int, int]:
    if mode not in MODES:
        raise ValueError("mode must be preset or custom")
    swap = _as_bool(swapped, "swapped")
    if mode == "preset":
        document = _read_document()
        _, record = _find_preset(document, preset)
        width, height = record["width"], record["height"]
    else:
        width = _dimension(custom_width, "custom_width")
        height = _dimension(custom_height, "custom_height")
    return (height, width) if swap else (width, height)


def _resolve_concrete_dimensions(
    mode: Any,
    preset: Any,
    custom_width: Any,
    custom_height: Any,
    swapped: Any,
) -> tuple[int, int]:
    """Resolve only serialized dimensions without consulting the preset library."""

    if mode not in MODES:
        raise ValueError("mode must be preset or custom")
    del preset
    width = _dimension(custom_width, "custom_width")
    height = _dimension(custom_height, "custom_height")
    return (height, width) if _as_bool(swapped, "swapped") else (width, height)


def _scaled_dimensions(width: int, height: int, output_scale: Any) -> tuple[int, int]:
    scale = _output_scale(output_scale)
    multiplier = OUTPUT_SCALE_MULTIPLIERS[scale]
    scaled_width = width * multiplier
    scaled_height = height * multiplier
    if scaled_width > MAX_DIMENSION or scaled_height > MAX_DIMENSION:
        raise ValueError(
            f"{scale} output would be {scaled_width} x {scaled_height}, exceeding "
            f"the supported maximum dimension of {MAX_DIMENSION}"
        )
    return scaled_width, scaled_height


def _resize_image_to_dimensions(
    image: Any,
    width: int,
    height: int,
    resize_policy: Any,
    resize_fit: Any,
) -> tuple[Any, dict[str, Any]]:
    """Resize a ComfyUI BHWC IMAGE tensor to the active output dimensions."""

    policy = _resize_policy(resize_policy)
    fit = _resize_fit(resize_fit)
    if image is None:
        return None, {
            "status": "not_connected",
            "method": "none",
            "source_width": None,
            "source_height": None,
        }

    shape = getattr(image, "shape", None)
    if shape is None or len(shape) != 4:
        raise ValueError("image must be a ComfyUI IMAGE tensor in BHWC layout")
    try:
        batch, source_height, source_width, channels = (int(value) for value in shape)
    except (TypeError, ValueError) as error:
        raise ValueError("image has an invalid tensor shape") from error
    if min(batch, source_width, source_height, channels) < 1:
        raise ValueError("image tensor dimensions must all be positive")

    # An exact-size IMAGE needs no allocation or interpolation. Keep this path
    # ahead of resize-only safety limits so a large, already-correct tensor can
    # still pass through unchanged.
    if width == source_width and height == source_height:
        return image, {
            "status": "unchanged",
            "method": "none",
            "source_width": source_width,
            "source_height": source_height,
        }

    if width > MAX_IMAGE_DIMENSION or height > MAX_IMAGE_DIMENSION:
        raise ValueError(
            f"IMAGE resize target {width} x {height} exceeds the safe axis limit "
            f"of {MAX_IMAGE_DIMENSION}"
        )
    total_pixels = batch * width * height
    if total_pixels > MAX_IMAGE_TOTAL_PIXELS:
        raise ValueError(
            f"IMAGE resize target contains {total_pixels:,} batch pixels, exceeding "
            f"the safety limit of {MAX_IMAGE_TOTAL_PIXELS:,}"
        )

    needs_enlargement = width > source_width or height > source_height
    if needs_enlargement and policy == "downscale_only":
        raise ValueError(
            f"IMAGE is {source_width} x {source_height}, but the active target is "
            f"{width} x {height}. Select allow_enlarge or choose a smaller target."
        )

    method = "bicubic" if needs_enlargement else "area"
    crop = "center" if fit == "center_crop" else "disabled"
    try:
        from comfy.utils import common_upscale
    except ImportError as error:
        raise RuntimeError("ComfyUI image resize utilities are unavailable") from error

    resized = common_upscale(
        image.movedim(-1, 1),
        width,
        height,
        method,
        crop,
    ).movedim(1, -1)
    return resized, {
        "status": "enlarged" if needs_enlargement else "downscaled",
        "method": method,
        "source_width": source_width,
        "source_height": source_height,
    }


def _resolution_metadata(width: int, height: int) -> tuple[str, str]:
    divisor = gcd(width, height)
    ratio = f"{width // divisor}:{height // divisor}"
    if width == height:
        orientation = "SQUARE"
    elif width > height:
        orientation = "HORIZONTAL"
    else:
        orientation = "VERTICAL"
    return orientation, ratio


def _validate_resolution_inputs(
    mode: Any,
    preset: Any,
    aspect_ratio: Any,
    custom_width: Any,
    custom_height: Any,
    alignment: Any,
    draft_name: Any,
    swapped: Any,
    output_scale: Any = "base",
    resize_policy: Any = "downscale_only",
    resize_fit: Any = "center_crop",
    image: Any = None,
    *,
    dimension_resolver: Any = _resolve_dimensions,
) -> bool | str:
    del image
    try:
        _aspect_ratio(aspect_ratio)
        _widget_alignment(alignment)
        _draft_name(draft_name)
        _resize_policy(resize_policy)
        _resize_fit(resize_fit)
        width, height = dimension_resolver(
            mode, preset, custom_width, custom_height, swapped
        )
        _scaled_dimensions(width, height, output_scale)
    except ValueError as error:
        return str(error)
    return True


def _fingerprint_resolution_inputs(
    mode: Any,
    preset: Any,
    aspect_ratio: Any,
    custom_width: Any,
    custom_height: Any,
    alignment: Any,
    draft_name: Any,
    swapped: Any,
    output_scale: Any = "base",
    resize_policy: Any = "downscale_only",
    resize_fit: Any = "center_crop",
    image: Any = None,
    *,
    dimension_resolver: Any = _resolve_dimensions,
) -> str:
    del image
    try:
        _aspect_ratio(aspect_ratio)
        _widget_alignment(alignment)
        _draft_name(draft_name)
        policy = _resize_policy(resize_policy)
        fit = _resize_fit(resize_fit)
        base_width, base_height = dimension_resolver(
            mode, preset, custom_width, custom_height, swapped
        )
        width, height = _scaled_dimensions(base_width, base_height, output_scale)
    except ValueError as error:
        return f"error:{error}"
    preset_identity = preset if mode == "preset" else ""
    return hashlib.sha256(
        (
            f"{mode}\0{preset_identity}\0{width}\0{height}\0"
            f"{_output_scale(output_scale)}\0{policy}\0{fit}"
        ).encode("utf-8")
    ).hexdigest()


def _execute_resolution(
    mode: Any,
    preset: Any,
    aspect_ratio: Any,
    custom_width: Any,
    custom_height: Any,
    alignment: Any,
    draft_name: Any,
    swapped: Any,
    output_scale: Any = "base",
    resize_policy: Any = "downscale_only",
    resize_fit: Any = "center_crop",
    image: Any = None,
    *,
    dimension_resolver: Any = _resolve_dimensions,
    remember_preset: bool = True,
) -> dict[str, Any]:
    _aspect_ratio(aspect_ratio)
    _widget_alignment(alignment)
    _draft_name(draft_name)
    policy = _resize_policy(resize_policy)
    fit = _resize_fit(resize_fit)
    base_width, base_height = dimension_resolver(
        mode, preset, custom_width, custom_height, swapped
    )
    scale = _output_scale(output_scale)
    width, height = _scaled_dimensions(base_width, base_height, scale)
    resized_image, resize_details = _resize_image_to_dimensions(
        image,
        width,
        height,
        policy,
        fit,
    )
    if remember_preset and mode == "preset":
        try:
            _set_recent(preset)
        except (OSError, ValueError) as error:
            LOGGER.warning("Could not remember recent resolution preset: %s", error)
    orientation, ratio = _resolution_metadata(width, height)
    return {
        "ui": {
            "resolution_width": [width],
            "resolution_height": [height],
            "resolution_orientation": [orientation],
            "resolution_ratio": [ratio],
            "resolution_base_width": [base_width],
            "resolution_base_height": [base_height],
            "resolution_output_scale": [scale],
            "resolution_resize_status": [resize_details["status"]],
            "resolution_resize_method": [resize_details["method"]],
            "resolution_source_width": [resize_details["source_width"]],
            "resolution_source_height": [resize_details["source_height"]],
        },
        "result": (width, height, resized_image),
    }


_request_json = request_json_object


def _error_payload(error: Exception, code: str) -> dict[str, Any]:
    payload: dict[str, Any] = {"error": str(error), "code": code}
    preset = getattr(error, "preset", None)
    current_revision = getattr(error, "current_revision", None)
    if preset is not None:
        payload["preset"] = preset
    if current_revision is not None:
        payload["current_revision"] = current_revision
    return payload


async def _route_library(_request):
    try:
        return web.json_response(await asyncio.to_thread(_library_snapshot))
    except ValueError as error:
        return web.json_response(_error_payload(error, "invalid_library"), status=500)


async def _route_save(request):
    try:
        payload = await _request_json(request)
        overwrite = payload.get("overwrite", False)
        expected_revision = payload.get("expected_revision")
        if not isinstance(overwrite, bool):
            raise ValueError("overwrite must be true or false")
        if expected_revision is not None and not isinstance(expected_revision, str):
            raise ValueError("expected_revision must be text or null")
        result = await asyncio.to_thread(
            _save_preset,
            payload.get("name"),
            payload.get("width"),
            payload.get("height"),
            payload.get("alignment"),
            overwrite=overwrite,
            expected_revision=expected_revision,
        )
        return web.json_response(result, status=200 if overwrite else 201)
    except PresetExistsError as error:
        return web.json_response(_error_payload(error, "preset_exists"), status=409)
    except PresetRevisionError as error:
        return web.json_response(_error_payload(error, "stale_revision"), status=409)
    except ValueError as error:
        return web.json_response(_error_payload(error, "invalid_request"), status=400)


async def _route_delete(request):
    try:
        payload = await _request_json(request)
        expected_revision = payload.get("expected_revision")
        if expected_revision is not None and not isinstance(expected_revision, str):
            raise ValueError("expected_revision must be text or null")
        result = await asyncio.to_thread(
            _delete_preset,
            payload.get("preset"),
            expected_revision=expected_revision,
        )
        return web.json_response(result)
    except PresetRevisionError as error:
        return web.json_response(_error_payload(error, "stale_revision"), status=409)
    except ValueError as error:
        return web.json_response(_error_payload(error, "invalid_request"), status=400)


async def _route_recent(request):
    try:
        payload = await _request_json(request)
        result = await asyncio.to_thread(_set_recent, payload.get("preset"))
        return web.json_response(result)
    except ValueError as error:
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

    marker = "_anythingwhatiwant_resolution_preset_routes_v1"
    if getattr(server, marker, False):
        return True

    global web
    web = aiohttp_web
    routes.get(API_BASE)(_route_library)
    routes.post(f"{API_BASE}/save")(_route_save)
    routes.post(f"{API_BASE}/delete")(_route_delete)
    routes.post(f"{API_BASE}/recent")(_route_recent)
    setattr(server, marker, True)
    return True


_register_routes()

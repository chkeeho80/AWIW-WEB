"""KSampler-compatible sampling with explicit, reusable local profiles."""

from __future__ import annotations

import asyncio
import copy
import hashlib
import json
import math
import sys
import threading
import uuid
from numbers import Integral, Real
from pathlib import Path
from typing import Any

try:
    from ..._awiw_core.atomic_io import atomic_replace
    from ..._awiw_core.http import request_json_object
    from ..._awiw_core.storage_migration import (
        awiw_storage_path,
        legacy_storage_path,
        resolve_storage_path,
    )
except ImportError:  # Support direct component imports in tests and ComfyUI tools.
    from _awiw_core.atomic_io import atomic_replace
    from _awiw_core.http import request_json_object
    from _awiw_core.storage_migration import (
        awiw_storage_path,
        legacy_storage_path,
        resolve_storage_path,
    )


NODE_ID = "Anythingwhatiwant_SamplerStudio"
API_BASE = "/anythingwhatiwant/sampler-presets"
DOCUMENT_VERSION = 2
LEGACY_DOCUMENT_VERSION = 1
RUNTIME_METADATA_KEY = "anythingwhatiwant_runtime_v1"
RUNTIME_SCHEMA_VERSION = 1
BUILTIN_ID = "builtin:comfy-default"
BUILTIN_NAME = "ComfyUI Default"
MAX_SEED = 0xFFFFFFFFFFFFFFFF
MODES = ("auto", "preset", "custom")
_RUNTIME_UNAVAILABLE_CHOICE = "__comfyui_runtime_unavailable__"

OFFICIAL_BUILTIN_SPECS = (
    {
        "id": "builtin:comfyui-native-moss-image-sft",
        "name": "ComfyUI Native - MOSS-Image SFT",
        "settings": {"steps": 25, "cfg": 2.5, "sampler_name": "er_sde", "scheduler": "simple", "denoise": 1.0},
        "match": {"exact_sources": ["moss_image_sft_bf16.safetensors", "moss_image_sft_int8_convrot.safetensors"], "families": []},
        "source_url": "https://github.com/Comfy-Org/workflow_templates/blob/67984637eefcd4825dcf5c134e39034785be1682/templates/image_moss_image_t2i.json",
        "notes": "Current native Comfy template baseline with SLG disabled. It differs from OpenMOSS's 50-step CFG 3 Euler plugin example. Native MOSS shift defaults to 5; never substitute the plugin ModelSamplingSD3 multiplier.",
    },
    {
        "id": "builtin:comfyui-official-flux3-image-klein",
        "name": "ComfyUI Official - FLUX.3 Image Klein",
        "settings": {"steps": 16, "cfg": 1.0, "sampler_name": "euler", "scheduler": "simple", "denoise": 1.0},
        "match": {"exact_sources": [
            "flux3-image-klein-int8-convrot.safetensors",
            "flux3-image-klein-bf16.safetensors",
            "flux3-image-klein-nvfp4.safetensors",
        ], "families": []},
        "source_url": "https://raw.githubusercontent.com/Comfy-Org/workflow_templates/main/templates/image_flux3_klein_distilled_t2i.json",
        "notes": "Official distilled flow-map baseline. Exact-source matching excludes FLUX.3 base checkpoints, which use a different sampler baseline.",
    },
    {
        "id": "builtin:comfyui-official-qwen-image-2.1",
        "name": "ComfyUI Official - Qwen Image 2.1",
        "settings": {"steps": 25, "cfg": 1.0, "sampler_name": "euler", "scheduler": "simple", "denoise": 1.0},
        "match": {"exact_sources": ["qwen_image_2.1_int8_convrot.safetensors", "qwen_image_2.1_bf16.safetensors"], "families": []},
        "source_url": "https://raw.githubusercontent.com/Comfy-Org/workflow_templates/main/templates/image_qwen_image_2_1_t2i.json",
        "notes": "Official Qwen Image 2.1 text-to-image baseline. Exact-source matching keeps older Qwen Image settings unchanged.",
    },
    {
        "id": "builtin:comfyui-official-sd15",
        "name": "ComfyUI Official - SD 1.5",
        "settings": {"steps": 20, "cfg": 8.0, "sampler_name": "euler", "scheduler": "normal", "denoise": 1.0},
        "match": {"exact_sources": [], "families": ["SD15"]},
        "source_url": "https://raw.githubusercontent.com/Comfy-Org/workflow_templates/main/templates/default.json",
        "notes": "Values reproduced from the official ComfyUI SD 1.5 workflow template.",
    },
    {
        "id": "builtin:comfyui-official-flux1-dev",
        "name": "ComfyUI Official - FLUX.1 dev",
        "settings": {"steps": 20, "cfg": 1.0, "sampler_name": "euler", "scheduler": "simple", "denoise": 1.0},
        "match": {
            "exact_sources": [
                "flux1-dev.safetensors",
                "flux1-dev-fp8.safetensors",
                "flux1-dev-fp8-e4m3fn.safetensors",
            ],
            "families": ["Flux"],
        },
        "source_url": "https://raw.githubusercontent.com/Comfy-Org/workflow_templates/main/templates/flux_dev_full_text_to_image.json",
        "notes": "Values reproduced from the official ComfyUI FLUX.1 dev workflow template.",
    },
    {
        "id": "builtin:comfyui-official-flux1-schnell",
        "name": "ComfyUI Official - FLUX.1 schnell",
        "settings": {"steps": 4, "cfg": 1.0, "sampler_name": "euler", "scheduler": "simple", "denoise": 1.0},
        "match": {
            "exact_sources": [
                "flux1-schnell.safetensors",
                "flux1-schnell-fp8.safetensors",
            ],
            "families": ["FluxSchnell"],
        },
        "source_url": "https://raw.githubusercontent.com/Comfy-Org/workflow_templates/main/templates/flux_schnell.json",
        "notes": "Values reproduced from the official ComfyUI FLUX.1 schnell workflow templates, including flux_schnell_full_text_to_image.json.",
    },
    {
        "id": "builtin:comfyui-official-krea2-turbo",
        "name": "ComfyUI Official - Krea-2 Turbo",
        "settings": {"steps": 8, "cfg": 1.0, "sampler_name": "euler", "scheduler": "simple", "denoise": 1.0},
        "match": {
            "exact_sources": ["krea2_turbo_bf16.safetensors"],
            "families": [],
        },
        "source_url": "https://raw.githubusercontent.com/Comfy-Org/workflow_templates/main/templates/image_krea2_turbo_t2i.json",
        "notes": "Values reproduced from the official ComfyUI Krea-2 Turbo workflow template; exact-source matching only.",
    },
)

_RESERVED_BUILTIN_NAMES = {
    BUILTIN_NAME.casefold(): BUILTIN_NAME,
    **{spec["name"].casefold(): spec["name"] for spec in OFFICIAL_BUILTIN_SPECS},
}
_RESERVED_BUILTIN_IDS = {BUILTIN_ID, *(spec["id"] for spec in OFFICIAL_BUILTIN_SPECS)}

_LOCK = threading.RLock()
web = None


class PresetExistsError(ValueError):
    def __init__(self, preset: str):
        super().__init__(f"Preset already exists: {preset}")
        self.preset = preset


class PresetRevisionError(ValueError):
    def __init__(self, current_revision: str):
        super().__init__("Preset library changed; refresh and try again")
        self.current_revision = current_revision


class PresetRevisionRequiredError(ValueError):
    def __init__(self):
        super().__init__("expected_revision is required when overwrite is true")


def _default_library_path() -> Path:
    owned = awiw_storage_path("SamplerStudio", "sampler_presets.json")
    if owned is not None:
        return owned
    try:
        import folder_paths

        getter = getattr(folder_paths, "get_user_directory", None)
        user_directory = (
            getter() if callable(getter) else getattr(folder_paths, "user_directory", None)
        )
        if user_directory:
            storage_root = Path(user_directory) / "Anythingwhatiwant"
            official_path = (
                storage_root / "SamplerStudio" / "sampler_presets.json"
            )
            return resolve_storage_path(
                legacy_storage_path(
                    storage_root,
                    "sampler_studio",
                    "sampler_presets.json",
                ),
                official_path,
            )
    except (ImportError, OSError, TypeError):
        pass
    return Path(__file__).resolve().parent / "data" / "sampler_presets.json"


LIBRARY_PATH = _default_library_path()


def _runtime_choices(attribute: str) -> tuple[str, ...]:
    try:
        import comfy.samplers

    except ImportError:
        # Keep schema introspection usable in standalone tooling and unit tests.
        # A real ComfyUI process always takes the live branch below.
        return (_RUNTIME_UNAVAILABLE_CHOICE,)
    try:
        values = getattr(comfy.samplers.KSampler, attribute)
    except AttributeError as error:
        raise RuntimeError("ComfyUI sampler choices are unavailable") from error
    result = tuple(str(value) for value in values if str(value))
    if not result:
        raise RuntimeError(f"ComfyUI returned no {attribute.lower()}")
    return result


def _runtime_samplers() -> tuple[str, ...]:
    return _runtime_choices("SAMPLERS")


def _runtime_schedulers() -> tuple[str, ...]:
    return _runtime_choices("SCHEDULERS")


def _builtin_record() -> dict[str, Any]:
    """Return a conservative starting point, not a vendor recommendation."""

    return {
        "id": BUILTIN_ID,
        "name": BUILTIN_NAME,
        "description": (
            "Conservative ComfyUI starting point. This is not a model-vendor "
            "recommendation."
        ),
        "settings": {
            "steps": 20,
            "cfg": 8.0,
            "sampler_name": _runtime_samplers()[0],
            "scheduler": _runtime_schedulers()[0],
            "denoise": 1.0,
        },
        "match": {"exact_sources": [], "families": []},
        "source_url": None,
        "notes": "Fallback values mirror the basic ComfyUI KSampler defaults.",
        "builtin": True,
    }


def _builtin_records() -> list[dict[str, Any]]:
    """Return every canonical built-in, independent of today's runtime.

    Runtime availability belongs to the snapshot/effective-value layer.  The
    durable identity layer must stay stable so an override can rescue a preset
    whose official default depends on a sampler or scheduler that is currently
    missing.
    """

    records = [_builtin_record()]
    for spec in OFFICIAL_BUILTIN_SPECS:
        record = copy.deepcopy(spec)
        record["description"] = spec["notes"]
        record["builtin"] = True
        records.append(record)
    return records


def _empty_document() -> dict[str, Any]:
    return {
        "version": DOCUMENT_VERSION,
        "recent": BUILTIN_NAME,
        "presets": [],
        "bindings": {},
        "builtin_overrides": {},
    }


def _clean_name(value: Any) -> str:
    if not isinstance(value, str):
        raise ValueError("name must be text")
    name = " ".join(value.strip().split())
    if not name:
        raise ValueError("name must not be empty")
    if len(name) > 80 or any(ord(character) < 32 for character in name):
        raise ValueError("name must be 80 characters or fewer")
    return name


def _clean_description(value: Any) -> str:
    if value is None:
        return ""
    if not isinstance(value, str):
        raise ValueError("description must be text")
    description = value.strip()
    if len(description) > 500:
        raise ValueError("description must be 500 characters or fewer")
    return description


def _clean_optional_text(value: Any, field: str, maximum: int) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError(f"{field} must be text or null")
    cleaned = value.strip()
    if len(cleaned) > maximum:
        raise ValueError(f"{field} must be {maximum} characters or fewer")
    return cleaned or None


def _clean_integer(value: Any, field: str, minimum: int, maximum: int) -> int:
    if isinstance(value, bool) or not isinstance(value, Real):
        raise ValueError(f"{field} must be an integer")
    if isinstance(value, Integral):
        # Native seeds are uint64; a float round-trip would change valid integers.
        integer = int(value)
    else:
        number = float(value)
        if not math.isfinite(number) or not number.is_integer():
            raise ValueError(f"{field} must be an integer")
        integer = int(number)
    if not minimum <= integer <= maximum:
        raise ValueError(f"{field} must be between {minimum} and {maximum}")
    return integer


def _clean_number(value: Any, field: str, minimum: float, maximum: float) -> float:
    if isinstance(value, bool) or not isinstance(value, Real):
        raise ValueError(f"{field} must be a number")
    number = float(value)
    if not math.isfinite(number) or not minimum <= number <= maximum:
        raise ValueError(f"{field} must be between {minimum:g} and {maximum:g}")
    return number


def _clean_choice(value: Any, field: str, choices: tuple[str, ...]) -> str:
    if not isinstance(value, str) or value not in choices:
        raise ValueError(f"{field} is not available in this ComfyUI runtime")
    return value


def _clean_stored_choice(value: Any, field: str) -> str:
    """Validate a durable choice without requiring it in today's runtime.

    Samplers and schedulers can disappear when ComfyUI or an extension changes.
    Keeping the original text lets the library expose the record as unavailable
    without deleting user data or making every other preset unreadable.
    """

    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{field} must be non-empty text")
    cleaned = value.strip()
    if len(cleaned) > 200 or any(ord(character) < 32 for character in cleaned):
        raise ValueError(f"{field} must be 200 characters or fewer")
    return cleaned


def _normalize_settings(
    value: Any, *, require_available: bool = True
) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise ValueError("settings must be an object")
    sampler_name = _clean_stored_choice(value.get("sampler_name"), "sampler_name")
    scheduler = _clean_stored_choice(value.get("scheduler"), "scheduler")
    if require_available:
        sampler_name = _clean_choice(
            sampler_name, "sampler_name", _runtime_samplers()
        )
        scheduler = _clean_choice(
            scheduler, "scheduler", _runtime_schedulers()
        )
    return {
        "steps": _clean_integer(value.get("steps"), "steps", 1, 10_000),
        "cfg": _clean_number(value.get("cfg"), "cfg", 0.0, 100.0),
        "sampler_name": sampler_name,
        "scheduler": scheduler,
        "denoise": _clean_number(value.get("denoise"), "denoise", 0.0, 1.0),
    }


def _normalize_string_list(value: Any, field: str) -> list[str]:
    if value is None:
        return []
    if not isinstance(value, list):
        raise ValueError(f"{field} must be an array")
    result: list[str] = []
    seen: set[str] = set()
    for item in value:
        if not isinstance(item, str) or not item.strip():
            raise ValueError(f"{field} values must be non-empty text")
        cleaned = item.strip()
        if len(cleaned) > 260:
            raise ValueError(f"{field} values must be 260 characters or fewer")
        key = cleaned.casefold()
        if key not in seen:
            seen.add(key)
            result.append(cleaned)
    return result


def _normalize_match(value: Any) -> dict[str, list[str]]:
    if value is None:
        value = {}
    if not isinstance(value, dict):
        raise ValueError("match must be an object")
    return {
        "exact_sources": _normalize_string_list(
            value.get("exact_sources"), "match.exact_sources"
        ),
        "families": _normalize_string_list(value.get("families"), "match.families"),
    }


def _legacy_preset_id(name: str) -> str:
    return "user:" + str(
        uuid.uuid5(uuid.NAMESPACE_URL, f"anythingwhatiwant/sampler-preset/{name.casefold()}")
    )


def _normalize_record(
    value: Any, *, require_available: bool = True
) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise ValueError("Each preset must be an object")
    name = _clean_name(value.get("name"))
    reserved_name = _RESERVED_BUILTIN_NAMES.get(name.casefold())
    if reserved_name is not None:
        raise ValueError(f"{reserved_name} is reserved")
    preset_id = value.get("id")
    if preset_id is None:
        preset_id = _legacy_preset_id(name)
    if not isinstance(preset_id, str) or not preset_id.strip():
        raise ValueError("preset id must be non-empty text")
    return {
        "id": preset_id.strip(),
        "name": name,
        "description": _clean_description(value.get("description")),
        "settings": _normalize_settings(
            value.get("settings"), require_available=require_available
        ),
        "match": _normalize_match(value.get("match")),
        "source_url": _clean_optional_text(value.get("source_url"), "source_url", 2_048),
        "notes": _clean_optional_text(value.get("notes"), "notes", 2_000),
        "builtin": False,
    }


def _normalize_source_key(value: Any) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError("source key must be non-empty text")
    key = value.strip().casefold()
    if len(key) > 300:
        raise ValueError("source key must be 300 characters or fewer")
    return key


def _normalize_builtin_id(value: Any) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError("builtin override id must be non-empty text")
    builtin_id = value.strip()
    if (
        not builtin_id.startswith("builtin:")
        or len(builtin_id) > 200
        or any(ord(character) < 32 for character in builtin_id)
    ):
        raise ValueError("builtin override id is invalid")
    return builtin_id


def _normalize_builtin_overrides(value: Any) -> dict[str, dict[str, Any]]:
    if value is None:
        return {}
    if not isinstance(value, dict):
        raise ValueError("builtin_overrides must be an object")
    result: dict[str, dict[str, Any]] = {}
    for raw_id, raw_override in value.items():
        builtin_id = _normalize_builtin_id(raw_id)
        if not isinstance(raw_override, dict):
            raise ValueError("Each builtin override must be an object")
        result[builtin_id] = {
            "description": _clean_description(raw_override.get("description")),
            "settings": _normalize_settings(
                raw_override.get("settings"), require_available=False
            ),
        }
    return result


def _normalize_document(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise ValueError("Preset library must be a JSON object")
    version = value.get("version")
    if version not in (LEGACY_DOCUMENT_VERSION, DOCUMENT_VERSION):
        raise ValueError(f"Unsupported preset library version: {value.get('version')!r}")
    raw_presets = value.get("presets", [])
    if not isinstance(raw_presets, list):
        raise ValueError("presets must be an array")

    presets: list[dict[str, Any]] = []
    # All reserved built-ins remain valid durable references even if the
    # current ComfyUI runtime cannot expose one of them today.
    names: dict[str, str] = dict(_RESERVED_BUILTIN_NAMES)
    ids: set[str] = set(_RESERVED_BUILTIN_IDS)
    for raw_record in raw_presets:
        record = _normalize_record(raw_record, require_available=False)
        key = record["name"].casefold()
        if key in _RESERVED_BUILTIN_NAMES or key in names:
            raise ValueError(f"Duplicate preset name: {record['name']}")
        if record["id"] in _RESERVED_BUILTIN_IDS or record["id"] in ids:
            raise ValueError(f"Duplicate preset id: {record['id']}")
        names[key] = record["name"]
        ids.add(record["id"])
        presets.append(record)

    raw_bindings = value.get("bindings", {})
    if not isinstance(raw_bindings, dict):
        raise ValueError("bindings must be an object")
    bindings: dict[str, str] = {}
    for raw_key, raw_name in raw_bindings.items():
        source_key = _normalize_source_key(raw_key)
        preset_name = _clean_name(raw_name)
        canonical_name = names.get(preset_name.casefold())
        if canonical_name is None:
            raise ValueError(f"Binding references an unknown preset: {preset_name}")
        bindings[source_key] = canonical_name

    recent = value.get("recent")
    if recent is not None:
        recent_name = _clean_name(recent)
        recent = names.get(recent_name.casefold())
        if recent is None:
            raise ValueError(f"Recent preset does not exist: {recent_name}")

    return {
        "version": DOCUMENT_VERSION,
        "recent": recent,
        "presets": presets,
        "bindings": bindings,
        "builtin_overrides": _normalize_builtin_overrides(
            value.get("builtin_overrides") if version == DOCUMENT_VERSION else None
        ),
    }


def _read_document() -> dict[str, Any]:
    with _LOCK:
        if not LIBRARY_PATH.exists():
            return _empty_document()
        try:
            raw = json.loads(LIBRARY_PATH.read_text(encoding="utf-8"))
        except (OSError, UnicodeError, json.JSONDecodeError) as error:
            raise ValueError(f"Could not read preset library: {error}") from error
        return _normalize_document(raw)


def _revision(document: dict[str, Any]) -> str:
    durable = {
        "version": document["version"],
        "presets": document["presets"],
        "bindings": document["bindings"],
        "builtin_overrides": document["builtin_overrides"],
    }
    encoded = json.dumps(
        durable, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _write_document(document: dict[str, Any]) -> None:
    normalized = _normalize_document(document)
    LIBRARY_PATH.parent.mkdir(parents=True, exist_ok=True)
    content = (
        json.dumps(normalized, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    ).encode("utf-8")
    atomic_replace(LIBRARY_PATH, content)


def _library_snapshot(document: dict[str, Any] | None = None) -> dict[str, Any]:
    with _LOCK:
        source = _read_document() if document is None else _normalize_document(document)
        available_records: list[dict[str, Any]] = []
        unavailable_records: list[dict[str, Any]] = []
        samplers = set(_runtime_samplers())
        schedulers = set(_runtime_schedulers())
        for stored_record in source["presets"]:
            record = copy.deepcopy(stored_record)
            missing: list[str] = []
            sampler_name = record["settings"]["sampler_name"]
            scheduler = record["settings"]["scheduler"]
            if sampler_name not in samplers:
                missing.append(f"sampler '{sampler_name}'")
            if scheduler not in schedulers:
                missing.append(f"scheduler '{scheduler}'")
            if missing:
                record["available"] = False
                record["unavailable_reason"] = (
                    "Unavailable in this ComfyUI runtime: " + ", ".join(missing)
                )
                unavailable_records.append(record)
            else:
                record["available"] = True
                record["unavailable_reason"] = None
                available_records.append(record)

        available_builtin_records: list[dict[str, Any]] = []
        unavailable_builtin_records: list[dict[str, Any]] = []
        for record in _builtin_records():
            default_settings = copy.deepcopy(record["settings"])
            default_description = record["description"]
            override = source["builtin_overrides"].get(record["id"])
            default_missing: list[str] = []
            if default_settings["sampler_name"] not in samplers:
                default_missing.append(
                    f"sampler '{default_settings['sampler_name']}'"
                )
            if default_settings["scheduler"] not in schedulers:
                default_missing.append(
                    f"scheduler '{default_settings['scheduler']}'"
                )
            record["default_settings"] = default_settings
            record["default_description"] = default_description
            record["default_available"] = not default_missing
            record["default_unavailable_reason"] = (
                None
                if not default_missing
                else "Built-in defaults are unavailable in this ComfyUI runtime: "
                + ", ".join(default_missing)
            )
            record["overridden"] = override is not None
            record["override_active"] = False
            record["override_unavailable_reason"] = None
            record["override_settings"] = (
                copy.deepcopy(override["settings"]) if override is not None else None
            )
            record["override_description"] = (
                override["description"] if override is not None else None
            )
            record["effective_source"] = None
            if override is not None:
                missing: list[str] = []
                sampler_name = override["settings"]["sampler_name"]
                scheduler = override["settings"]["scheduler"]
                if sampler_name not in samplers:
                    missing.append(f"sampler '{sampler_name}'")
                if scheduler not in schedulers:
                    missing.append(f"scheduler '{scheduler}'")
                if missing:
                    record["override_unavailable_reason"] = (
                        "Saved override is unavailable in this ComfyUI runtime: "
                        + ", ".join(missing)
                        + (
                            ". Using the built-in defaults."
                            if record["default_available"]
                            else ". The built-in defaults are also unavailable."
                        )
                    )
                else:
                    record["settings"] = copy.deepcopy(override["settings"])
                    record["description"] = override["description"]
                    record["override_active"] = True
                    record["effective_source"] = "override"
            if record["override_active"]:
                record["available"] = True
                record["unavailable_reason"] = None
            elif record["default_available"]:
                record["available"] = True
                record["unavailable_reason"] = None
                record["effective_source"] = "default"
            else:
                record["available"] = False
                record["unavailable_reason"] = record[
                    "default_unavailable_reason"
                ]
            if record["available"]:
                available_builtin_records.append(record)
            else:
                unavailable_builtin_records.append(record)
        selectable_records = [*available_builtin_records, *available_records]
        unavailable_records = [*unavailable_builtin_records, *unavailable_records]
        selectable_names = {record["name"].casefold() for record in selectable_records}
        recent = source["recent"] or BUILTIN_NAME
        if recent.casefold() not in selectable_names:
            recent = BUILTIN_NAME
        return {
            "version": DOCUMENT_VERSION,
            "presets": selectable_records,
            "unavailable_presets": unavailable_records,
            "bindings": dict(source["bindings"]),
            "recent": recent,
            "revision": _revision(source),
        }


def _record_by_name(records: list[dict[str, Any]], name: Any) -> dict[str, Any] | None:
    if not isinstance(name, str):
        return None
    key = name.strip().casefold()
    return next((record for record in records if record["name"].casefold() == key), None)


def _record_by_id(records: list[dict[str, Any]], preset_id: Any) -> dict[str, Any] | None:
    if not isinstance(preset_id, str):
        return None
    key = preset_id.strip()
    return next((record for record in records if record["id"] == key), None)


def _builtin_target(name: str, preset_id: Any = None) -> dict[str, Any] | None:
    records = _builtin_records()
    by_name = _record_by_name(records, name)
    by_id = _record_by_id(records, preset_id) if preset_id is not None else None
    if preset_id is not None:
        if by_id is None:
            raise ValueError("Built-in preset does not exist")
        if by_name is None or by_name["id"] != by_id["id"]:
            raise ValueError("Built-in preset id and name do not match")
        return by_id
    return by_name


def _save_preset(
    name: Any,
    description: Any,
    settings: Any,
    match: Any,
    *,
    source_url: Any = None,
    notes: Any = None,
    overwrite: bool = False,
    expected_revision: str | None = None,
    bind_source: str | None = None,
    preset_id: Any = None,
) -> dict[str, Any]:
    with _LOCK:
        document = _read_document()
        current_revision = _revision(document)
        if overwrite and expected_revision is None:
            raise PresetRevisionRequiredError()
        if expected_revision is not None and expected_revision != current_revision:
            raise PresetRevisionError(current_revision)

        clean_name = _clean_name(name)
        reserved_name = _RESERVED_BUILTIN_NAMES.get(clean_name.casefold())
        if reserved_name is not None:
            if not overwrite:
                raise PresetExistsError(reserved_name)
            builtin = _builtin_target(reserved_name, preset_id)
            if builtin is None:
                raise ValueError(
                    f"{reserved_name} is unavailable in this ComfyUI runtime"
                )
            existing_override = document["builtin_overrides"].get(builtin["id"])
            override = {
                "description": _clean_description(
                    (
                        existing_override["description"]
                        if description is None and existing_override is not None
                        else (
                            builtin["description"]
                            if description is None
                            else description
                        )
                    )
                ),
                "settings": _normalize_settings(settings),
            }
            document["builtin_overrides"][builtin["id"]] = override
            if bind_source is not None:
                document["bindings"][_normalize_source_key(bind_source)] = builtin["name"]
            document["recent"] = builtin["name"]
            _write_document(document)
            result = _library_snapshot(document)
            record = _record_by_id(
                [*result["presets"], *result["unavailable_presets"]],
                builtin["id"],
            )
            if record is None:
                raise RuntimeError("Updated built-in preset is missing")
            result.update(
                {"selected": record["name"], "record": copy.deepcopy(record)}
            )
            return result
        if preset_id is not None and str(preset_id).strip() in _RESERVED_BUILTIN_IDS:
            raise ValueError("Built-in preset id and name do not match")
        existing_index = next(
            (
                index
                for index, record in enumerate(document["presets"])
                if record["name"].casefold() == clean_name.casefold()
            ),
            None,
        )
        if existing_index is not None and not overwrite:
            raise PresetExistsError(document["presets"][existing_index]["name"])
        if existing_index is None and overwrite:
            raise ValueError(f"Preset does not exist: {clean_name}")

        existing = document["presets"][existing_index] if existing_index is not None else None
        if (
            preset_id is not None
            and existing is not None
            and str(preset_id).strip() != existing["id"]
        ):
            raise ValueError("Preset id and name do not match")
        record = _normalize_record(
            {
                "id": existing["id"] if existing else f"user:{uuid.uuid4()}",
                "name": clean_name,
                "description": (
                    existing["description"]
                    if description is None and existing is not None
                    else description
                ),
                "settings": settings,
                "match": existing["match"] if match is None and existing else match,
                "source_url": (
                    existing["source_url"]
                    if source_url is None and existing is not None
                    else source_url
                ),
                "notes": (
                    existing["notes"]
                    if notes is None and existing is not None
                    else notes
                ),
            }
        )
        if existing_index is None:
            document["presets"].append(record)
        else:
            document["presets"][existing_index] = record
        if bind_source is not None:
            document["bindings"][_normalize_source_key(bind_source)] = record["name"]
        document["recent"] = record["name"]
        _write_document(document)
        result = _library_snapshot(document)
        result.update({"selected": record["name"], "record": copy.deepcopy(record)})
        return result


def _delete_preset(
    name: Any,
    *,
    expected_revision: str | None,
    preset_id: Any = None,
) -> dict[str, Any]:
    with _LOCK:
        document = _read_document()
        current_revision = _revision(document)
        if expected_revision is None:
            raise ValueError("expected_revision is required")
        if expected_revision != current_revision:
            raise PresetRevisionError(current_revision)
        clean_name = _clean_name(name)
        reserved_name = _RESERVED_BUILTIN_NAMES.get(clean_name.casefold())
        if reserved_name is not None:
            builtin = _builtin_target(reserved_name, preset_id)
            if builtin is None:
                raise ValueError(
                    f"{reserved_name} is unavailable in this ComfyUI runtime"
                )
            if builtin["id"] not in document["builtin_overrides"]:
                raise ValueError(f"{reserved_name} has no saved override to reset")
            document["builtin_overrides"].pop(builtin["id"])
            document["recent"] = builtin["name"]
            _write_document(document)
            result = _library_snapshot(document)
            record = _record_by_id(
                [*result["presets"], *result["unavailable_presets"]],
                builtin["id"],
            )
            if record is None:
                raise RuntimeError("Reset built-in preset is missing")
            result.update(
                {
                    "selected": record["name"],
                    "reset": record["name"],
                    "record": copy.deepcopy(record),
                }
            )
            return result
        if preset_id is not None and str(preset_id).strip() in _RESERVED_BUILTIN_IDS:
            raise ValueError("Built-in preset id and name do not match")
        index = next(
            (
                index
                for index, record in enumerate(document["presets"])
                if record["name"].casefold() == clean_name.casefold()
            ),
            None,
        )
        if index is None:
            raise ValueError(f"Preset does not exist: {clean_name}")
        if preset_id is not None and str(preset_id).strip() != document["presets"][index]["id"]:
            raise ValueError("Preset id and name do not match")
        deleted = document["presets"].pop(index)
        document["bindings"] = {
            key: value
            for key, value in document["bindings"].items()
            if value.casefold() != deleted["name"].casefold()
        }
        if document["presets"]:
            selected = document["presets"][min(index, len(document["presets"]) - 1)]["name"]
        else:
            selected = BUILTIN_NAME
        document["recent"] = selected
        _write_document(document)
        result = _library_snapshot(document)
        result.update({"selected": selected, "deleted": deleted["name"]})
        return result


def _manual_settings(
    steps: Any, cfg: Any, sampler_name: Any, scheduler: Any, denoise: Any
) -> dict[str, Any]:
    return _normalize_settings(
        {
            "steps": steps,
            "cfg": cfg,
            "sampler_name": sampler_name,
            "scheduler": scheduler,
            "denoise": denoise,
        }
    )


def _relative_model_source(raw_path: str | Path, source_kind: str) -> str:
    """Prefer ComfyUI-root-relative identity, with basename as a safe fallback."""

    path = Path(str(raw_path))
    basename = path.name
    folder_names = {
        "checkpoint": ("checkpoints",),
        "diffusion_model": ("diffusion_models", "unet"),
    }.get(source_kind, ())
    try:
        import folder_paths

        getter = getattr(folder_paths, "get_folder_paths", None)
        if not callable(getter):
            return basename
        resolved_path = path.resolve()
        for folder_name in folder_names:
            try:
                roots = getter(folder_name)
            except (KeyError, OSError, TypeError, ValueError):
                continue
            if not isinstance(roots, (list, tuple)):
                continue
            for root in roots:
                try:
                    relative = resolved_path.relative_to(Path(root).resolve())
                except (OSError, TypeError, ValueError):
                    continue
                normalized = relative.as_posix().strip("/")
                if normalized and normalized != ".":
                    return normalized
    except (ImportError, OSError, TypeError, ValueError):
        pass
    return basename


def _descriptor_binding_keys(descriptor: dict[str, str | None]) -> tuple[str, ...]:
    """Return the collision-safe key followed by its legacy basename key."""

    source_key = descriptor.get("source_key")
    if not isinstance(source_key, str) or not source_key.strip():
        return ()
    normalized = source_key.strip().casefold()
    keys = [normalized]
    source_kind, separator, _identity = normalized.partition(":")
    source = descriptor.get("source")
    if separator and isinstance(source, str) and source.strip():
        basename = source.replace("\\", "/").rsplit("/", 1)[-1].casefold()
        legacy = f"{source_kind}:{basename}"
        if legacy not in keys:
            keys.append(legacy)
    return tuple(keys)


def _model_descriptor(model: Any) -> dict[str, str | None]:
    family = None
    inner_model = getattr(model, "model", None)
    model_config = getattr(inner_model, "model_config", None)
    if model_config is not None:
        family = type(model_config).__name__
    elif inner_model is not None:
        family = type(inner_model).__name__
    if not family:
        family = type(model).__name__ if model is not None else "Unknown"

    source = None
    source_key = None
    initializer = getattr(model, "cached_patcher_init", None)
    if isinstance(initializer, tuple) and len(initializer) >= 2:
        factory, arguments = initializer[0], initializer[1]
        factory_name = getattr(factory, "__name__", "")
        source_kind = {
            "load_checkpoint_guess_config": "checkpoint",
            "load_checkpoint_guess_config_model_only": "checkpoint",
            "load_diffusion_model": "diffusion_model",
        }.get(factory_name)
        if source_kind and isinstance(arguments, (tuple, list)) and arguments:
            raw_path = arguments[0]
            if isinstance(raw_path, (str, Path)) and str(raw_path).strip():
                source = _relative_model_source(raw_path, source_kind)
                source_key = f"{source_kind}:{source.casefold()}"
    return {"source": source, "source_key": source_key, "family": family}


def _resolve_profile(
    *,
    mode: Any,
    preset: Any,
    manual: dict[str, Any],
    descriptor: dict[str, str | None],
    preview_enabled: bool,
) -> dict[str, Any]:
    if mode not in MODES:
        raise ValueError(f"mode must be one of: {', '.join(MODES)}")
    snapshot = None
    records: list[dict[str, Any]] = []
    auto_records: list[dict[str, Any]] = []
    if mode != "custom":
        snapshot = _library_snapshot()
        records = snapshot["presets"]
        auto_records = [record for record in records if not record["builtin"]] + [
            record for record in records if record["builtin"]
        ]
    selected = None
    reason = ""
    status = ""

    if mode == "custom":
        reason = "CUSTOM mode uses the node values"
        status = "custom"
    elif mode == "preset":
        assert snapshot is not None
        selected = _record_by_name(records, preset)
        if selected is None:
            unavailable = _record_by_name(
                snapshot.get("unavailable_presets", []), preset
            )
            if unavailable is not None:
                raise ValueError(
                    f"Preset is unavailable: {unavailable['name']}. "
                    f"{unavailable['unavailable_reason']}"
                )
            raise ValueError(f"Preset does not exist: {preset}")
        reason = f"PRESET mode selected {selected['name']}"
        status = "preset"
    else:
        assert snapshot is not None
        binding_keys = _descriptor_binding_keys(descriptor)
        for binding_index, source_key in enumerate(binding_keys):
            bound_name = snapshot["bindings"].get(source_key)
            selected = _record_by_name(records, bound_name)
            if selected is not None:
                reason = f"AUTO source binding matched {source_key}"
                status = (
                    "source_binding" if binding_index == 0 else "legacy_source_binding"
                )
                break

        source_candidates = {
            candidate.casefold()
            for candidate in (
                descriptor["source"],
                *binding_keys,
                (
                    descriptor["source"].replace("\\", "/").rsplit("/", 1)[-1]
                    if descriptor["source"]
                    else None
                ),
            )
            if candidate
        }
        if selected is None and source_candidates:
            selected = next(
                (
                    record
                    for record in auto_records
                    if source_candidates
                    & {
                        value.strip().casefold()
                        for value in record["match"]["exact_sources"]
                    }
                ),
                None,
            )
            if selected is not None:
                reason = f"AUTO exact source matched {descriptor['source']}"
                status = "exact_source"

        if selected is None and descriptor["family"]:
            family_key = descriptor["family"].casefold()
            selected = next(
                (
                    record
                    for record in auto_records
                    if family_key
                    in {
                        value.strip().casefold()
                        for value in record["match"]["families"]
                    }
                ),
                None,
            )
            if selected is not None:
                reason = f"AUTO runtime family matched {descriptor['family']}"
                status = "runtime_family"

        if selected is None:
            reason = "AUTO found no reliable match; using the node values"
            status = "fallback"

    settings = copy.deepcopy(selected["settings"] if selected else manual)
    return {
        "mode": mode,
        "profile": selected["name"] if selected else "Custom",
        "preset_id": selected["id"] if selected else None,
        "preset_name": selected["name"] if selected else None,
        "reason": reason,
        "status": status,
        "source": descriptor["source"],
        "source_key": descriptor["source_key"],
        "family": descriptor["family"],
        **settings,
        "preview_enabled": bool(preview_enabled),
    }


def resolve_effective_settings_for_model(
    model: Any,
    *,
    steps: Any,
    cfg: Any,
    sampler_name: Any,
    scheduler: Any,
    denoise: Any,
    preview_enabled: bool = False,
) -> dict[str, Any]:
    """Resolve Sampler Studio's AUTO recipe for another AWIW component.

    This is the deliberately small public seam used by components such as
    Image Refiner.  It keeps model-source matching, user bindings, built-in
    overrides, and runtime availability in one place instead of duplicating
    Sampler Studio's private matching rules.  Callers remain responsible for
    deciding which fields are appropriate to inherit; an img2img consumer, for
    example, normally keeps its own denoise strength.
    """

    if not isinstance(preview_enabled, bool):
        raise ValueError("preview_enabled must be true or false")
    manual = _manual_settings(steps, cfg, sampler_name, scheduler, denoise)
    return _resolve_profile(
        mode="auto",
        preset=BUILTIN_NAME,
        manual=manual,
        descriptor=_model_descriptor(model),
        preview_enabled=preview_enabled,
    )


def _sampler_preview_callback(model: Any, steps: int):
    """Use native RGB previews when this node opts in to a default-off launch."""

    import comfy.utils
    import latent_preview

    method = latent_preview.args.preview_method
    method = getattr(method, "value", method)
    arguments = sys.argv[1:]
    explicitly_disabled = any(
        argument == "--preview-method=none"
        or (
            argument == "--preview-method"
            and index + 1 < len(arguments)
            and arguments[index + 1] == "none"
        )
        for index, argument in enumerate(arguments)
    )
    latent_format = model.model.latent_format
    factors = getattr(latent_format, "latent_rgb_factors", None)
    if method != "none" or explicitly_disabled or factors is None:
        return latent_preview.prepare_callback(model, steps)

    # Construct ComfyUI's previewer directly: changing its process-wide args
    # would also alter other nodes and the user's selected preview policy.
    previewer = latent_preview.Latent2RGBPreviewer(
        factors,
        getattr(latent_format, "latent_rgb_factors_bias", None),
        getattr(latent_format, "latent_rgb_factors_reshape", None),
    )
    progress = comfy.utils.ProgressBar(steps)

    def callback(step, x0, _x, total_steps):
        if getattr(x0, "is_nested", False):
            x0 = x0.tensors[0]
        preview = previewer.decode_latent_to_preview_image("JPEG", x0)
        progress.update_absolute(step + 1, total_steps, preview)

    return callback


def _native_ksampler(
    model: Any,
    positive: Any,
    negative: Any,
    latent: dict[str, Any],
    seed: int,
    settings: dict[str, Any],
    preview_enabled: bool,
) -> dict[str, Any]:
    """Mirror ComfyUI's basic KSampler while making preview per-node."""

    import torch
    import comfy.sample
    import comfy.utils

    latent_image = latent["samples"]
    latent_image = comfy.sample.fix_empty_latent_channels(
        model,
        latent_image,
        latent.get("downscale_ratio_spacial"),
        latent.get("downscale_ratio_temporal"),
    )
    batch_indices = latent.get("batch_index")
    noise = comfy.sample.prepare_noise(latent_image, seed, batch_indices)
    noise_mask = latent.get("noise_mask")

    if preview_enabled:
        callback = _sampler_preview_callback(model, settings["steps"])
    else:
        progress = comfy.utils.ProgressBar(settings["steps"])

        def callback(step, _x0, _x, total_steps):
            progress.update_absolute(step + 1, total_steps, None)

    samples = comfy.sample.sample(
        model,
        noise,
        settings["steps"],
        settings["cfg"],
        settings["sampler_name"],
        settings["scheduler"],
        positive,
        negative,
        latent_image,
        denoise=settings["denoise"],
        disable_noise=False,
        start_step=None,
        last_step=None,
        force_full_denoise=False,
        noise_mask=noise_mask,
        callback=callback,
        disable_pbar=not comfy.utils.PROGRESS_BAR_ENABLED,
        seed=seed,
    )
    output = latent.copy()
    output.pop("downscale_ratio_spacial", None)
    output.pop("downscale_ratio_temporal", None)
    output["samples"] = samples
    return output


def _sampler_cache_fingerprint(
    mode: Any,
    *,
    concrete_preset: bool = False,
) -> str:
    if mode == "custom" or (concrete_preset and mode == "preset"):
        return f"sampler-studio:{mode}:serialized:v1"
    if mode not in ("auto", "preset"):
        return f"sampler-studio:error:invalid-mode:{mode!r}"
    try:
        revision = _library_snapshot()["revision"]
    except (RuntimeError, ValueError) as error:
        return f"sampler-studio:error:{type(error).__name__}:{error}"
    return f"sampler-studio:{mode}:library:{revision}"


def _record_sampler_runtime_metadata(
    extra_pnginfo: Any,
    unique_id: Any,
    effective: dict[str, Any],
    *,
    class_type: str = NODE_ID,
) -> None:
    if not isinstance(extra_pnginfo, dict) or unique_id is None:
        return
    node_id = str(unique_id).strip()
    if not node_id:
        return
    sidecar = extra_pnginfo.get(RUNTIME_METADATA_KEY)
    if not (
        isinstance(sidecar, dict)
        and sidecar.get("schema_version") == RUNTIME_SCHEMA_VERSION
        and isinstance(sidecar.get("nodes"), dict)
    ):
        sidecar = {"schema_version": RUNTIME_SCHEMA_VERSION, "nodes": {}}
        extra_pnginfo[RUNTIME_METADATA_KEY] = sidecar
    sidecar["nodes"][node_id] = {
        "kind": "sampler_studio",
        "class_type": class_type,
        "steps": effective["steps"],
        "cfg": effective["cfg"],
        "sampler_name": effective["sampler_name"],
        "scheduler": effective["scheduler"],
        "denoise": effective["denoise"],
        "preset_id": effective["preset_id"],
        "preset_name": effective["preset_name"],
        "model_source": effective["source"],
        "model_source_key": effective["source_key"],
        "model_family": effective["family"],
        "reason": effective["reason"],
        "seed": effective["seed"],
        "seed_source": effective["seed_source"],
    }


def _execute_sampler_studio(
    model: Any,
    positive: Any,
    negative: Any,
    latent_image: dict[str, Any],
    seed_value: Any,
    mode: Any,
    preset: Any,
    steps: Any,
    cfg: Any,
    sampler_name: Any,
    scheduler: Any,
    denoise: Any,
    preview_enabled: Any,
    extra_pnginfo: Any = None,
    unique_id: Any = None,
    seed: Any = None,
    *,
    preset_name: Any = None,
    concrete_preset: bool = False,
    class_type: str = NODE_ID,
) -> dict[str, Any]:
    local_seed = _clean_integer(seed_value, "seed_value", 0, MAX_SEED)
    actual_seed = _clean_integer(
        local_seed if seed is None else seed,
        "seed",
        0,
        MAX_SEED,
    )
    if not isinstance(preview_enabled, bool):
        raise ValueError("preview_enabled must be true or false")
    manual = _manual_settings(steps, cfg, sampler_name, scheduler, denoise)
    descriptor = _model_descriptor(model)
    if concrete_preset and mode == "preset":
        preset_id = _clean_optional_text(preset, "preset", 200)
        stored_name = _clean_optional_text(preset_name, "preset_name", 200)
        profile = stored_name or preset_id or "Stored preset"
        effective = {
            "mode": mode,
            "profile": profile,
            "preset_id": preset_id,
            "preset_name": stored_name or profile,
            "reason": f"PRESET mode uses serialized settings for {profile}",
            "status": "preset_snapshot",
            "source": descriptor["source"],
            "source_key": descriptor["source_key"],
            "family": descriptor["family"],
            **manual,
            "preview_enabled": preview_enabled,
        }
    else:
        lookup_name = preset_name if concrete_preset else preset
        effective = _resolve_profile(
            mode=mode,
            preset=lookup_name or BUILTIN_NAME,
            manual=manual,
            descriptor=descriptor,
            preview_enabled=preview_enabled,
        )
    effective = {
        **effective,
        "seed": actual_seed,
        "seed_source": "local" if seed is None else "linked",
    }
    output = _native_ksampler(
        model,
        positive,
        negative,
        latent_image,
        actual_seed,
        effective,
        preview_enabled,
    )
    _record_sampler_runtime_metadata(
        extra_pnginfo,
        unique_id,
        effective,
        class_type=class_type,
    )
    return {
        "ui": {
            "sampler_studio_effective": [effective],
            "sampler_studio_profile": [effective["profile"]],
            "sampler_studio_reason": [effective["reason"]],
            "sampler_studio_status": [effective["status"]],
            "sampler_studio_seed": [actual_seed],
            "sampler_studio_seed_source": [effective["seed_source"]],
        },
        "result": (output,),
    }


def _validate_sampler_inputs(
    mode: Any = None,
    preset: Any = None,
    steps: Any = None,
    cfg: Any = None,
    sampler_name: Any = None,
    scheduler: Any = None,
    denoise: Any = None,
    preview_enabled: Any = None,
    seed_value: Any = None,
    seed: Any = None,
    *,
    preset_name: Any = None,
    concrete_preset: bool = False,
    **_kwargs: Any,
) -> bool | str:
    try:
        if mode is not None and mode not in MODES:
            return f"mode must be one of: {', '.join(MODES)}"
        if seed_value is not None:
            _clean_integer(seed_value, "seed_value", 0, MAX_SEED)
        if seed is not None:
            _clean_integer(seed, "seed", 0, MAX_SEED)
        if all(
            value is not None
            for value in (steps, cfg, sampler_name, scheduler, denoise)
        ):
            _manual_settings(steps, cfg, sampler_name, scheduler, denoise)
        if preview_enabled is not None and not isinstance(preview_enabled, bool):
            return "preview_enabled must be true or false"
        if mode == "preset" and concrete_preset:
            _clean_optional_text(preset, "preset", 200)
            _clean_optional_text(preset_name, "preset_name", 200)
        elif mode == "preset":
            snapshot = _library_snapshot()
            if _record_by_name(snapshot["presets"], preset) is None:
                unavailable = _record_by_name(
                    snapshot.get("unavailable_presets", []), preset
                )
                if unavailable is not None:
                    return (
                        f"Preset is unavailable: {unavailable['name']}. "
                        f"{unavailable['unavailable_reason']}"
                    )
                return f"Preset does not exist: {preset}"
    except (RuntimeError, ValueError) as error:
        return str(error)
    return True


_request_json = request_json_object


def _error_payload(error: Exception, code: str) -> dict[str, Any]:
    payload: dict[str, Any] = {"error": str(error), "code": code}
    if getattr(error, "preset", None) is not None:
        payload["preset"] = error.preset
    if getattr(error, "current_revision", None) is not None:
        payload["current_revision"] = error.current_revision
    return payload


async def _route_library(_request):
    try:
        return web.json_response(await asyncio.to_thread(_library_snapshot))
    except (RuntimeError, ValueError) as error:
        return web.json_response(_error_payload(error, "invalid_library"), status=500)


async def _route_save(request):
    try:
        payload = await _request_json(request)
        overwrite = payload.get("overwrite", False)
        expected_revision = payload.get("expected_revision")
        bind_source = payload.get("bind_source")
        preset_id = payload.get("preset_id")
        if not isinstance(overwrite, bool):
            raise ValueError("overwrite must be true or false")
        if expected_revision is not None and not isinstance(expected_revision, str):
            raise ValueError("expected_revision must be text or null")
        if bind_source is not None and not isinstance(bind_source, str):
            raise ValueError("bind_source must be text or null")
        if preset_id is not None and not isinstance(preset_id, str):
            raise ValueError("preset_id must be text or null")
        result = await asyncio.to_thread(
            _save_preset,
            payload.get("name"),
            payload.get("description"),
            payload.get("settings"),
            payload.get("match"),
            source_url=payload.get("source_url"),
            notes=payload.get("notes"),
            overwrite=overwrite,
            expected_revision=expected_revision,
            bind_source=bind_source,
            preset_id=preset_id,
        )
        return web.json_response(result, status=200 if overwrite else 201)
    except PresetExistsError as error:
        return web.json_response(_error_payload(error, "preset_exists"), status=409)
    except PresetRevisionRequiredError as error:
        return web.json_response(
            _error_payload(error, "revision_required"), status=400
        )
    except PresetRevisionError as error:
        return web.json_response(_error_payload(error, "stale_revision"), status=409)
    except (RuntimeError, ValueError) as error:
        return web.json_response(_error_payload(error, "invalid_request"), status=400)


async def _route_delete(request):
    try:
        payload = await _request_json(request)
        expected_revision = payload.get("expected_revision")
        preset_id = payload.get("preset_id")
        if expected_revision is not None and not isinstance(expected_revision, str):
            raise ValueError("expected_revision must be text or null")
        if preset_id is not None and not isinstance(preset_id, str):
            raise ValueError("preset_id must be text or null")
        result = await asyncio.to_thread(
            _delete_preset,
            payload.get("name"),
            expected_revision=expected_revision,
            preset_id=preset_id,
        )
        return web.json_response(result)
    except PresetRevisionError as error:
        return web.json_response(_error_payload(error, "stale_revision"), status=409)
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
    marker = "_anythingwhatiwant_sampler_preset_routes_v1"
    if getattr(server, marker, False):
        return True
    global web
    web = aiohttp_web
    routes.get(API_BASE)(_route_library)
    routes.post(API_BASE)(_route_save)
    routes.delete(API_BASE)(_route_delete)
    setattr(server, marker, True)
    return True


_register_routes()

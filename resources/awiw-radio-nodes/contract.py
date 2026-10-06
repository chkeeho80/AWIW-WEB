"""Local-only speech inputs and installation checks, using the standard library."""

import json
import math
import re
from pathlib import Path

MODEL_NAME = "Qwen3-TTS-12Hz-1.7B-CustomVoice"
SETUP_PLACEHOLDER = "[Setup required: install Radio speech runtime and model]"
SPEAKERS = ("vivian", "serena", "uncle_fu", "dylan", "eric", "ryan", "aiden", "ono_anna", "sohee")
LANGUAGES = ("Korean", "English")
MAX_LINES = 60
MAX_CHARACTERS = 12000
MAX_SECONDS = 600
SAMPLE_RATE = 24000
REQUIRED_JSON = ("config.json", "generation_config.json", "preprocessor_config.json", "tokenizer_config.json", "vocab.json",
                 "speech_tokenizer/config.json", "speech_tokenizer/configuration.json", "speech_tokenizer/preprocessor_config.json")
REQUIRED_WEIGHTS = ("model.safetensors", "speech_tokenizer/model.safetensors")
RUNTIME_VERSIONS = {"qwen_tts": "0.1.1", "transformers": "4.57.3", "accelerate": "1.12.0", "huggingface_hub": "0.36.2", "sox": "1.5.0"}


def _text(value, label, maximum, required=True):
    if not isinstance(value, str) or len(value) > maximum or required and not value.strip() or re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", value):
        raise ValueError(f"{label} must be {'nonempty ' if required else ''}text of at most {maximum} characters.")
    return value.strip()


def _id(value, label):
    result = _text(value, label, 80)
    if not re.fullmatch(r"[A-Za-z0-9_-]+", result):
        raise ValueError(f"{label} must contain only letters, digits, underscores or hyphens.")
    return result


def validate_script(script_json, language, seed):
    if language not in LANGUAGES:
        raise ValueError("Radio language must be Korean or English.")
    if not isinstance(seed, int) or isinstance(seed, bool) or not 0 <= seed <= 2**63 - 1:
        raise ValueError("Radio seed must be an integer between 0 and 2^63-1.")
    if not isinstance(script_json, str) or len(script_json) > 64000:
        raise ValueError("Radio script must be a JSON string of at most 64,000 characters.")
    try:
        script = json.loads(script_json)
    except (ValueError, RecursionError) as error:
        raise ValueError("Radio script is not valid JSON.") from error
    if not isinstance(script, dict) or not isinstance(script.get("cast"), list) or not 1 <= len(script["cast"]) <= 8:
        raise ValueError("Radio script needs between 1 and 8 cast members.")
    if not isinstance(script.get("lines"), list) or not 1 <= len(script["lines"]) <= MAX_LINES:
        raise ValueError("Radio script needs between 1 and 60 dialogue lines.")
    cast, cast_ids = [], set()
    for role in script["cast"]:
        if not isinstance(role, dict):
            raise ValueError("Every cast member must be an object.")
        role_id = _id(role.get("id"), "Cast ID")
        if role_id in cast_ids:
            raise ValueError("Cast IDs must be unique.")
        cast_ids.add(role_id)
        speaker = role.get("speaker")
        if not isinstance(speaker, str) or speaker not in SPEAKERS:
            raise ValueError("Choose one of the installed CustomVoice speaker IDs.")
        member = {"id": role_id, "name": _text(role.get("name"), "Cast name", 120), "speaker": speaker,
                  "instruct": _text(role.get("instruct", ""), "Voice direction", 500, required=False)}
        if "role" in role:
            if role["role"] not in ("character", "narrator"):
                raise ValueError("Cast role must be character or narrator.")
            member["role"] = role["role"]
        cast.append(member)
    lines, line_ids, characters, pauses = [], set(), 0, 0.0
    for line in script["lines"]:
        if not isinstance(line, dict):
            raise ValueError("Every dialogue line must be an object.")
        line_id, cast_id = _id(line.get("id"), "Line ID"), _id(line.get("castId"), "Line cast ID")
        if line_id in line_ids or cast_id not in cast_ids:
            raise ValueError("Line IDs must be unique and each line must refer to an existing cast member.")
        line_ids.add(line_id)
        text = _text(line.get("text"), "Dialogue", 1000)
        characters += len(text)
        pause = line.get("pause", 0.35)
        if not isinstance(pause, (int, float)) or isinstance(pause, bool) or not math.isfinite(pause) or not 0 <= pause <= 5:
            raise ValueError("A line pause must be between 0 and 5 seconds.")
        pauses += pause
        spoken = {"id": line_id, "castId": cast_id, "text": text, "pause": float(pause)}
        for key, label, maximum in (("note", "Scene note", 500), ("instruct", "Line delivery instruction", 250)):
            if key in line:
                spoken[key] = _text(line[key], label, maximum, required=False)
        lines.append(spoken)
    if characters > MAX_CHARACTERS or pauses >= MAX_SECONDS:
        raise ValueError("Radio script exceeds the 12,000-character or 600-second limit.")
    return {"cast": cast, "lines": lines}


def _read_json(path):
    if not path.is_file() or not 0 < path.stat().st_size <= 8 * 1024 * 1024:
        raise ValueError("Missing or invalid model configuration.")
    value = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(value, dict):
        raise ValueError("Model configuration must be an object.")
    return value


def _complete_safetensors(path):
    """Reject LFS pointers and truncated downloads without reading large weights."""
    size = path.stat().st_size
    with path.open("rb") as stream:
        header_size = int.from_bytes(stream.read(8), "little")
        if not 2 <= header_size <= 64 * 1024 * 1024 or 8 + header_size >= size:
            return False
        tensors = json.loads(stream.read(header_size))
    offsets = [entry.get("data_offsets") for key, entry in tensors.items() if key != "__metadata__" and isinstance(entry, dict)]
    return bool(offsets) and all(isinstance(pair, list) and len(pair) == 2 and all(type(n) is int for n in pair) and 0 <= pair[0] < pair[1] <= size - 8 - header_size for pair in offsets) and max(pair[1] for pair in offsets) == size - 8 - header_size


def model_complete(path):
    try:
        config = _read_json(path / "config.json")
        if config.get("model_type") != "qwen3_tts" or config.get("tts_model_type") != "custom_voice" or config.get("tts_model_size") != "1b7" or config.get("tokenizer_type") != "qwen3_tts_tokenizer_12hz":
            return False
        for name in REQUIRED_JSON:
            _read_json(path / name)
        if not (path / "merges.txt").is_file() or (path / "merges.txt").stat().st_size == 0:
            return False
        return all(_complete_safetensors(path / name) for name in REQUIRED_WEIGHTS)
    except (OSError, ValueError, TypeError, AttributeError, RecursionError):
        return False


def runtime_python(comfy_root):
    venv = Path(comfy_root) / ".awiw-radio" / "venv"
    return venv / ("Scripts/python.exe" if (venv / "Scripts").is_dir() else "bin/python")


def runtime_ready(comfy_root):
    python = runtime_python(comfy_root)
    venv = python.parent.parent
    if not python.is_file():
        return False
    try:
        sites = [venv / "Lib/site-packages", *venv.glob("lib/python*/site-packages")]
        # A venv created from another venv inherits the base interpreter, not
        # the parent's packages. The explicit .pth links the Comfy GPU runtime.
        inherited = []
        for site in sites:
            link = site / "awiw_comfy_runtime.pth"
            if link.is_file():
                for line in link.read_text(encoding="utf-8-sig").splitlines():
                    value = line.strip()
                    if value and not value.startswith("#"):
                        if value.startswith("import ") or not Path(value).is_absolute():
                            return False
                        inherited.append(Path(value))
        if not any((site / "torch").is_dir() and (site / "torchaudio").is_dir() for site in [*sites, *inherited]):
            return False
        for package, version in RUNTIME_VERSIONS.items():
            if not any((site / f"{package}-{version}.dist-info" / "METADATA").is_file() and (site / package).is_dir() for site in sites):
                return False
        return True
    except OSError:
        return False


def model_roots(folder_paths):
    roots = [Path(folder_paths.models_dir) / "tts"]
    try:
        roots.extend(Path(value) for value in folder_paths.get_folder_paths("tts"))
    except KeyError:
        pass
    return list(dict.fromkeys(path.resolve() for path in roots))


def installed_models(folder_paths):
    if not runtime_ready(folder_paths.base_path):
        return {}
    result, ambiguous = {}, set()
    for root in model_roots(folder_paths):
        if not root.is_dir():
            continue
        for config in root.rglob("config.json"):
            candidate = config.parent.resolve()
            if not candidate.is_relative_to(root) or not model_complete(candidate):
                continue
            name = candidate.relative_to(root).as_posix()
            if name == "." or name in ambiguous:
                continue
            if name in result and result[name] != candidate:
                result.pop(name)
                ambiguous.add(name)
            else:
                result[name] = candidate
    return dict(sorted(result.items(), key=lambda item: item[0].casefold()))


def resolve_model(name, folder_paths):
    if not isinstance(name, str) or not name or "\\" in name or any(piece in {"", ".", ".."} for piece in name.split("/")) or Path(name).is_absolute() or ":" in name:
        raise ValueError("Choose a model folder within the registered tts model paths.")
    models = installed_models(folder_paths)
    if name not in models:
        raise ValueError("Radio speech runtime or complete 1.7B CustomVoice model is missing. See the AWIW Radio setup guide.")
    return models[name]

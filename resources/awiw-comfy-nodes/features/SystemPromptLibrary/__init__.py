"""File-backed system prompt selector for Anythingwhatiwant."""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import shutil
import stat
import threading
from pathlib import Path, PurePosixPath

try:
    from ..._awiw_core.atomic_io import atomic_replace
    from ..._awiw_core.http import request_json_object
    from ..._awiw_core.storage_migration import legacy_storage_path, awiw_storage_path
except ImportError:
    from _awiw_core.atomic_io import atomic_replace
    from _awiw_core.http import request_json_object
    from _awiw_core.storage_migration import legacy_storage_path, awiw_storage_path


MODULE_DIR = Path(__file__).resolve().parent
PACKAGE_ROOT = MODULE_DIR.parents[1]
PROMPTS_DIR = awiw_storage_path("SystemPromptLibrary", "prompts") or MODULE_DIR / "prompts"
LEGACY_PROMPTS_DIR = legacy_storage_path(
    PACKAGE_ROOT,
    "system_prompt_library",
    "prompts",
)
PRE_LAYOUT_PROMPTS_DIR = PACKAGE_ROOT / "SystemPromptLibrary" / "prompts"
EMPTY_PROMPT_OPTION = "(no prompt files found)"
MAX_PROMPT_BYTES = 1 * 1024 * 1024
MAX_PROMPT_NAME_LENGTH = 240
STATE_FILE_NAME = ".library_state.json"
API_BASE = "/anythingwhatiwant/system-prompt-library"

LOGGER = logging.getLogger(__name__)
_STATE_LOCK = threading.RLock()
web = None
_WINDOWS_RESERVED_NAMES = {
    "CON",
    "PRN",
    "AUX",
    "NUL",
    *(f"COM{number}" for number in range(1, 10)),
    *(f"LPT{number}" for number in range(1, 10)),
}
_INVALID_NAME_CHARACTERS = set('<>:"|?*')


def _is_regular_file_without_symlinks(path: Path) -> bool:
    """Return whether *path* is a regular file and not a symbolic link."""

    try:
        path_stat = path.lstat()
    except OSError:
        return False
    return not stat.S_ISLNK(path_stat.st_mode) and stat.S_ISREG(path_stat.st_mode)


def _ensure_migration_directory(root: Path, relative: Path) -> Path:
    """Create a destination directory without traversing symbolic links."""

    current = root
    for part in relative.parts:
        current /= part
        try:
            current_stat = current.lstat()
        except FileNotFoundError:
            try:
                current.mkdir()
            except FileExistsError:
                current_stat = current.lstat()
                if stat.S_ISLNK(current_stat.st_mode) or not stat.S_ISDIR(
                    current_stat.st_mode
                ):
                    raise ValueError(
                        f"Migration destination is not a regular directory: {current}"
                    )
        else:
            if stat.S_ISLNK(current_stat.st_mode) or not stat.S_ISDIR(
                current_stat.st_mode
            ):
                raise ValueError(
                    f"Migration destination is not a regular directory: {current}"
                )
    return current


def _migration_destination(directory: Path, file_name: str) -> Path:
    """Choose a case-insensitively unique destination for a legacy file."""

    occupied_names = {entry.name.casefold() for entry in directory.iterdir()}
    direct_target = directory / file_name
    if file_name.casefold() not in occupied_names:
        return direct_target

    original = Path(file_name)
    suffix = original.suffix
    stem = original.name[: -len(suffix)] if suffix else original.name
    number = 1
    while True:
        marker = f" (legacy {number})"
        # Keep the generated component comfortably below common filesystem limits.
        max_stem_length = max(1, 240 - len(marker) - len(suffix))
        candidate_name = f"{stem[:max_stem_length]}{marker}{suffix}"
        if candidate_name.casefold() not in occupied_names:
            return directory / candidate_name
        number += 1


def _copy_then_remove_legacy_file(source: Path, destination: Path) -> None:
    """Move one file while preserving the source if any operation fails."""

    created_destination = False
    try:
        source_stat = source.lstat()
        if stat.S_ISLNK(source_stat.st_mode) or not stat.S_ISREG(
            source_stat.st_mode
        ):
            raise ValueError("legacy source is not a regular non-symlink file")

        with source.open("rb") as source_handle:
            opened_stat = os.fstat(source_handle.fileno())
            if (
                not stat.S_ISREG(opened_stat.st_mode)
                or opened_stat.st_dev != source_stat.st_dev
                or opened_stat.st_ino != source_stat.st_ino
            ):
                raise ValueError("legacy source changed while it was being migrated")

            with destination.open("xb") as destination_handle:
                created_destination = True
                shutil.copyfileobj(source_handle, destination_handle)
                destination_handle.flush()
                os.fsync(destination_handle.fileno())

        try:
            source.unlink()
        except OSError:
            try:
                destination.unlink()
                created_destination = False
            except OSError as cleanup_error:
                LOGGER.warning(
                    "Could not roll back copied legacy prompt %s: %s",
                    destination,
                    cleanup_error,
                )
            raise
    except Exception:
        if created_destination:
            try:
                destination.unlink()
            except OSError as cleanup_error:
                LOGGER.warning(
                    "Could not remove partial legacy prompt copy %s: %s",
                    destination,
                    cleanup_error,
                )
        raise


def _legacy_migration_files(root: Path) -> list[Path]:
    """Collect migratable files without following legacy symlinks."""

    files: list[Path] = []

    def warn_walk_error(error: OSError) -> None:
        LOGGER.warning("Could not inspect legacy system prompt directory: %s", error)

    for current_dir, directory_names, file_names in os.walk(
        root,
        topdown=True,
        followlinks=False,
        onerror=warn_walk_error,
    ):
        current_path = Path(current_dir)
        safe_directories: list[str] = []
        for directory_name in sorted(
            directory_names,
            key=lambda name: (name.casefold(), name),
        ):
            candidate = current_path / directory_name
            try:
                candidate_stat = candidate.lstat()
            except OSError as error:
                LOGGER.warning(
                    "Could not inspect legacy system prompt directory %s: %s",
                    candidate,
                    error,
                )
                continue
            if stat.S_ISLNK(candidate_stat.st_mode):
                LOGGER.warning(
                    "Skipped symbolic link in legacy system prompts: %s",
                    candidate,
                )
                continue
            if stat.S_ISDIR(candidate_stat.st_mode):
                safe_directories.append(directory_name)
        directory_names[:] = safe_directories

        for file_name in sorted(
            file_names,
            key=lambda name: (name.casefold(), name),
        ):
            candidate = current_path / file_name
            is_state = current_path == root and file_name == STATE_FILE_NAME
            is_prompt = Path(file_name).suffix.casefold() == ".txt"
            if not (is_state or is_prompt):
                continue
            if not _is_regular_file_without_symlinks(candidate):
                LOGGER.warning(
                    "Skipped non-regular or symbolic-link legacy system prompt: %s",
                    candidate,
                )
                continue
            files.append(candidate)

    return files


def _remove_empty_legacy_directories(root: Path) -> None:
    """Remove only empty, non-symlink directories left by migration."""

    for current_dir, _, _ in os.walk(root, topdown=False, followlinks=False):
        current_path = Path(current_dir)
        try:
            current_stat = current_path.lstat()
            if stat.S_ISLNK(current_stat.st_mode) or not stat.S_ISDIR(
                current_stat.st_mode
            ):
                continue
            current_path.rmdir()
        except OSError:
            # Non-empty and inaccessible legacy directories must remain untouched.
            continue


def _migrate_legacy_prompt_library(
    legacy_root: Path | None = None,
    destination_root: Path | None = None,
) -> None:
    """Safely merge prompt data left behind by the former module folder."""

    source_root = Path(legacy_root) if legacy_root is not None else LEGACY_PROMPTS_DIR
    target_root = (
        Path(destination_root) if destination_root is not None else PROMPTS_DIR
    )

    try:
        source_stat = source_root.lstat()
    except FileNotFoundError:
        return
    except OSError as error:
        LOGGER.warning(
            "Could not inspect legacy system prompt library %s: %s",
            source_root,
            error,
        )
        return

    if stat.S_ISLNK(source_stat.st_mode) or not stat.S_ISDIR(source_stat.st_mode):
        LOGGER.warning(
            "Skipped unsafe legacy system prompt library path: %s",
            source_root,
        )
        return

    try:
        try:
            target_stat = target_root.lstat()
        except FileNotFoundError:
            target_root.mkdir(parents=True)
            target_stat = target_root.lstat()
        if stat.S_ISLNK(target_stat.st_mode) or not stat.S_ISDIR(
            target_stat.st_mode
        ):
            raise ValueError(
                f"Migration destination is not a regular directory: {target_root}"
            )
    except (OSError, ValueError) as error:
        LOGGER.warning(
            "Could not prepare the System Prompt Library migration target %s: %s",
            target_root,
            error,
        )
        return

    for source in _legacy_migration_files(source_root):
        try:
            relative = source.relative_to(source_root)
            destination_dir = _ensure_migration_directory(
                target_root,
                relative.parent,
            )
            destination = _migration_destination(destination_dir, source.name)
            _copy_then_remove_legacy_file(source, destination)
        except (OSError, ValueError) as error:
            LOGGER.warning(
                "Could not migrate legacy system prompt %s; source was kept: %s",
                source,
                error,
            )

    _remove_empty_legacy_directories(source_root)


if awiw_storage_path() is None:
    _migrate_legacy_prompt_library(PRE_LAYOUT_PROMPTS_DIR)
    _migrate_legacy_prompt_library()
else:
    # Seed shipped examples without moving any existing external user files.
    PROMPTS_DIR.mkdir(parents=True, exist_ok=True)
    for example in (MODULE_DIR / "prompts").glob("*.txt"):
        if _is_regular_file_without_symlinks(example):
            try:
                with (PROMPTS_DIR / example.name).open("xb") as target:
                    target.write(example.read_bytes())
            except FileExistsError:
                pass


class PromptRevisionError(ValueError):
    """Raised when a prompt changed after it was loaded in the editor."""

    def __init__(self, prompt: str, current_revision: str | None):
        change = "was removed" if current_revision is None else "changed"
        super().__init__(
            f"System prompt '{prompt}' {change} on disk. Reload it before continuing."
        )
        self.prompt = prompt
        self.current_revision = current_revision


class PromptExistsError(FileExistsError):
    """Raised when saving would replace an existing prompt without confirmation."""

    def __init__(self, prompt: str, current_revision: str):
        super().__init__(f"System prompt '{prompt}' already exists")
        self.prompt = prompt
        self.current_revision = current_revision


def _prompt_entries() -> dict[str, Path]:
    """Return safe prompt paths keyed by stable, relative POSIX paths."""

    try:
        root = PROMPTS_DIR.resolve(strict=True)
    except (FileNotFoundError, OSError):
        return {}

    if not root.is_dir():
        return {}

    entries: dict[str, Path] = {}

    for current_dir, directory_names, file_names in os.walk(root, followlinks=False):
        current_path = Path(current_dir)
        directory_names[:] = sorted(
            (
                name
                for name in directory_names
                if not name.startswith(".")
                and not (current_path / name).is_symlink()
            ),
            key=lambda name: (name.casefold(), name),
        )

        for file_name in sorted(file_names, key=lambda name: (name.casefold(), name)):
            if file_name.startswith(".") or Path(file_name).suffix.casefold() != ".txt":
                continue

            candidate = current_path / file_name
            if candidate.is_symlink() or not candidate.is_file():
                continue

            try:
                resolved = candidate.resolve(strict=True)
                relative = resolved.relative_to(root).as_posix()
            except (FileNotFoundError, OSError, ValueError):
                continue

            entries[relative] = resolved

    return dict(
        sorted(entries.items(), key=lambda item: (item[0].casefold(), item[0]))
    )


def _ensure_prompt_root() -> Path:
    PROMPTS_DIR.mkdir(parents=True, exist_ok=True)
    root = PROMPTS_DIR.resolve(strict=True)
    if not root.is_dir():
        raise ValueError(f"Prompt library path is not a directory: {PROMPTS_DIR}")
    return root


def _state_path() -> Path:
    return PROMPTS_DIR / STATE_FILE_NAME


def _atomic_write_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    encoded = content.encode("utf-8")

    def warn_cleanup(temporary_path: Path, _error: OSError) -> None:
        LOGGER.warning("Could not remove temporary prompt file %s", temporary_path)

    atomic_replace(path, encoded, on_cleanup_error=warn_cleanup)


def _load_state() -> dict:
    with _STATE_LOCK:
        try:
            data = json.loads(_state_path().read_text(encoding="utf-8"))
        except (FileNotFoundError, OSError, UnicodeDecodeError, json.JSONDecodeError):
            return {}
        return data if isinstance(data, dict) else {}


def _write_state(recent_prompt: str | None) -> None:
    with _STATE_LOCK:
        _ensure_prompt_root()
        payload = {
            "version": 1,
            "recent_prompt": recent_prompt,
        }
        _atomic_write_text(
            _state_path(),
            json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        )


def _recent_prompt(entries: dict[str, Path] | None = None) -> str | None:
    prompt_entries = entries if entries is not None else _prompt_entries()
    recent = _load_state().get("recent_prompt")
    return recent if isinstance(recent, str) and recent in prompt_entries else None


def _set_recent(prompt: str | None) -> None:
    with _STATE_LOCK:
        entries = _prompt_entries()
        if prompt is not None and prompt not in entries:
            raise ValueError(f"System prompt '{prompt}' was not found in the prompts folder")

        current = _load_state().get("recent_prompt")
        if current != prompt:
            _write_state(prompt)


def _prompt_options() -> list[str]:
    options = list(_prompt_entries())
    return options or [EMPTY_PROMPT_OPTION]


def _library_snapshot() -> dict:
    entries = _prompt_entries()
    return {
        "prompts": list(entries),
        "recent": _recent_prompt(entries),
    }


def _normalize_prompt_name(name: str) -> str:
    if not isinstance(name, str):
        raise ValueError("Prompt name must be text")

    if "\\" in name:
        raise ValueError("Prompt name must use / instead of backslashes")

    normalized = name.strip()
    if not normalized:
        raise ValueError("Prompt name cannot be empty")
    if len(normalized) > MAX_PROMPT_NAME_LENGTH:
        raise ValueError(
            f"Prompt name must be {MAX_PROMPT_NAME_LENGTH} characters or fewer"
        )

    raw_parts = normalized.split("/")
    if any(not part for part in raw_parts):
        raise ValueError("Prompt name cannot contain an empty folder name")

    if raw_parts[-1].casefold().endswith(".txt"):
        raw_parts[-1] = raw_parts[-1][:-4]
    if not raw_parts[-1]:
        raise ValueError("Prompt name must include a file name")
    if raw_parts[-1].endswith((" ", ".")):
        raise ValueError("Prompt name cannot end with a space or period")
    raw_parts[-1] = f"{raw_parts[-1]}.txt"

    for part in raw_parts:
        if part in {".", ".."} or part.startswith("."):
            raise ValueError("Prompt name cannot use hidden or parent paths")
        if part.endswith((" ", ".")):
            raise ValueError("Prompt name cannot end with a space or period")
        if any(character in _INVALID_NAME_CHARACTERS for character in part):
            raise ValueError('Prompt name cannot contain < > : " | ? or *')
        if any(ord(character) < 32 for character in part):
            raise ValueError("Prompt name cannot contain control characters")
        if len(part) > 100:
            raise ValueError("Each prompt name section must be 100 characters or fewer")

        reserved_stem = part.split(".", 1)[0].upper()
        if reserved_stem in _WINDOWS_RESERVED_NAMES:
            raise ValueError(f"'{reserved_stem}' is a reserved file name")

    return PurePosixPath(*raw_parts).as_posix()


def _prompt_target(name: str) -> tuple[str, Path]:
    relative = _normalize_prompt_name(name)
    parts = PurePosixPath(relative).parts
    root = _ensure_prompt_root()

    cursor = root
    for part in parts[:-1]:
        cursor /= part
        if cursor.is_symlink():
            raise ValueError("Prompt folders cannot be symbolic links")

    lexical_target = root.joinpath(*parts)
    if lexical_target.is_symlink():
        raise ValueError("Prompt files cannot be symbolic links")

    resolved_target = lexical_target.resolve(strict=False)
    try:
        resolved_target.relative_to(root)
    except ValueError as error:
        raise ValueError("Prompt name must stay inside the prompts folder") from error

    return relative, lexical_target


def _path_revision(path: Path) -> str:
    try:
        if path.stat().st_size > MAX_PROMPT_BYTES:
            raise ValueError(
                f"System prompt '{path.name}' is larger than the 1 MiB safety limit"
            )
        data = path.read_bytes()
    except ValueError:
        raise
    except OSError as error:
        raise ValueError(f"Could not read system prompt '{path.name}': {error}") from error

    if len(data) > MAX_PROMPT_BYTES:
        raise ValueError(
            f"System prompt '{path.name}' is larger than the 1 MiB safety limit"
        )
    return hashlib.sha256(data).hexdigest()


def _canonical_existing_entry(path: Path) -> tuple[str, Path] | None:
    """Return the library's case-preserving key for an existing prompt path."""

    try:
        for prompt, entry in _prompt_entries().items():
            try:
                if os.path.samefile(path, entry):
                    return prompt, entry
            except OSError:
                continue
    except OSError:
        return None
    return None


def _save_prompt(
    name: str,
    content: str,
    *,
    overwrite: bool = False,
    expected_revision: str | None = None,
) -> str:
    if not isinstance(content, str):
        raise ValueError("Prompt content must be text")
    if len(content.encode("utf-8")) > MAX_PROMPT_BYTES:
        raise ValueError("Prompt content is larger than the 1 MiB safety limit")

    with _STATE_LOCK:
        relative, target = _prompt_target(name)
        if target.exists():
            if target.is_symlink() or not target.is_file():
                raise ValueError("The prompt name does not point to a regular file")
            canonical_entry = _canonical_existing_entry(target)
            if canonical_entry is not None:
                relative, target = canonical_entry
            current_revision = _path_revision(target)
            if not overwrite:
                raise PromptExistsError(relative, current_revision)
            if expected_revision != current_revision:
                raise PromptRevisionError(relative, current_revision)
        elif overwrite and expected_revision is not None:
            raise PromptRevisionError(relative, None)

        target.parent.mkdir(parents=True, exist_ok=True)
        root = _ensure_prompt_root()
        try:
            target.parent.resolve(strict=True).relative_to(root)
        except (FileNotFoundError, OSError, ValueError) as error:
            raise ValueError("Prompt name must stay inside the prompts folder") from error

        _atomic_write_text(target, content)
        canonical_entry = _canonical_existing_entry(target)
        if canonical_entry is not None:
            relative, _ = canonical_entry
        _write_state(relative)
        return relative


def _delete_prompt(prompt: str, *, expected_revision: str | None = None) -> str | None:
    with _STATE_LOCK:
        path = _resolve_prompt(prompt)
        current_revision = _path_revision(path)
        if expected_revision != current_revision:
            raise PromptRevisionError(prompt, current_revision)
        try:
            path.unlink()
        except OSError as error:
            raise ValueError(f"Could not delete system prompt '{prompt}': {error}") from error

        root = _ensure_prompt_root()
        parent = path.parent
        while parent != root:
            try:
                parent.rmdir()
            except OSError:
                break
            parent = parent.parent

        entries = _prompt_entries()
        recent = _recent_prompt(entries)
        if recent is None:
            recent = next(iter(entries), None)
        _write_state(recent)
        return recent


def _resolve_prompt(prompt: str) -> Path:
    if not isinstance(prompt, str) or not prompt:
        raise ValueError("prompt must be a selected prompt file")
    if prompt == EMPTY_PROMPT_OPTION:
        raise ValueError(
            f"No prompt files were found. Add a UTF-8 .txt file to: {PROMPTS_DIR}"
        )

    path = _prompt_entries().get(prompt)
    if path is None:
        raise ValueError(
            f"System prompt '{prompt}' was not found in the prompts folder"
        )
    return path


def _read_prompt_bytes(prompt: str) -> bytes:
    path = _resolve_prompt(prompt)

    try:
        size = path.stat().st_size
        if size > MAX_PROMPT_BYTES:
            raise ValueError(
                f"System prompt '{prompt}' is larger than the 1 MiB safety limit"
            )
        data = path.read_bytes()
        if len(data) > MAX_PROMPT_BYTES:
            raise ValueError(
                f"System prompt '{prompt}' is larger than the 1 MiB safety limit"
            )
        return data
    except ValueError:
        raise
    except OSError as error:
        raise ValueError(f"Could not read system prompt '{prompt}': {error}") from error


def _read_prompt(prompt: str) -> str:
    data = _read_prompt_bytes(prompt)
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise ValueError(
            f"System prompt '{prompt}' must be saved as UTF-8 text"
        ) from error


def _read_prompt_record(prompt: str) -> dict:
    data = _read_prompt_bytes(prompt)
    try:
        content = data.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise ValueError(
            f"System prompt '{prompt}' must be saved as UTF-8 text"
        ) from error

    return {
        "prompt": prompt,
        "content": content,
        "revision": hashlib.sha256(data).hexdigest(),
        "bytes": len(data),
    }


_request_json = request_json_object


def _error_payload(error: Exception, code: str) -> dict:
    payload = {
        "error": str(error),
        "code": code,
    }
    prompt = getattr(error, "prompt", None)
    revision = getattr(error, "current_revision", None)
    if prompt is not None:
        payload["prompt"] = prompt
    if revision is not None:
        payload["current_revision"] = revision
    return payload


async def _route_library(_request):
    return web.json_response(await asyncio.to_thread(_library_snapshot))


async def _route_read(request):
    try:
        prompt = request.rel_url.query.get("prompt")
        record = await asyncio.to_thread(_read_prompt_record, prompt)
        return web.json_response(record)
    except ValueError as error:
        return web.json_response(_error_payload(error, "invalid_prompt"), status=400)


async def _route_save(request):
    try:
        payload = await _request_json(request)
        name = payload.get("name")
        content = payload.get("content")
        overwrite = payload.get("overwrite", False)
        expected_revision = payload.get("expected_revision")
        if not isinstance(overwrite, bool):
            raise ValueError("overwrite must be true or false")
        if expected_revision is not None and not isinstance(expected_revision, str):
            raise ValueError("expected_revision must be text or null")

        selected = await asyncio.to_thread(
            _save_prompt,
            name,
            content,
            overwrite=overwrite,
            expected_revision=expected_revision,
        )
        record = await asyncio.to_thread(_read_prompt_record, selected)
        snapshot = await asyncio.to_thread(_library_snapshot)
        return web.json_response(
            {**snapshot, "selected": selected, "record": record},
            status=200 if overwrite else 201,
        )
    except PromptExistsError as error:
        return web.json_response(_error_payload(error, "prompt_exists"), status=409)
    except PromptRevisionError as error:
        return web.json_response(_error_payload(error, "stale_revision"), status=409)
    except ValueError as error:
        return web.json_response(_error_payload(error, "invalid_request"), status=400)


async def _route_delete(request):
    try:
        payload = await _request_json(request)
        prompt = payload.get("prompt")
        expected_revision = payload.get("expected_revision")
        if expected_revision is not None and not isinstance(expected_revision, str):
            raise ValueError("expected_revision must be text or null")

        selected = await asyncio.to_thread(
            _delete_prompt,
            prompt,
            expected_revision=expected_revision,
        )
        snapshot = await asyncio.to_thread(_library_snapshot)
        return web.json_response({**snapshot, "selected": selected})
    except PromptRevisionError as error:
        return web.json_response(_error_payload(error, "stale_revision"), status=409)
    except ValueError as error:
        return web.json_response(_error_payload(error, "invalid_request"), status=400)


async def _route_recent(request):
    try:
        payload = await _request_json(request)
        prompt = payload.get("prompt")
        if prompt is not None and not isinstance(prompt, str):
            raise ValueError("prompt must be text or null")
        await asyncio.to_thread(_set_recent, prompt)
        return web.json_response(await asyncio.to_thread(_library_snapshot))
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

    marker = "_anythingwhatiwant_system_prompt_library_routes_v1"
    if getattr(server, marker, False):
        return True

    global web
    web = aiohttp_web
    routes.get(API_BASE)(_route_library)
    routes.get(f"{API_BASE}/prompt")(_route_read)
    routes.post(f"{API_BASE}/save")(_route_save)
    routes.post(f"{API_BASE}/delete")(_route_delete)
    routes.post(f"{API_BASE}/recent")(_route_recent)
    setattr(server, marker, True)
    return True


_register_routes()

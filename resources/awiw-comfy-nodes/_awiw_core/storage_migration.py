"""Safe one-time migration for renamed Anythingwhatiwant storage files."""

from __future__ import annotations

import logging
import os
import shutil
import stat
import tempfile
from pathlib import Path


LOGGER = logging.getLogger(__name__)


def awiw_storage_path(*relative_parts: str) -> Path | None:
    """Use the app-owned data root for nodes launched by AWIW.

    Standalone Comfy launches retain their existing storage. Importing nodes
    never moves data out of an external installation.
    """
    value = os.environ.get("AWIW_NODE_DATA_DIR", "").strip()
    if not value:
        return None
    root = Path(value)
    if not root.is_absolute():
        raise ValueError("AWIW_NODE_DATA_DIR must be an absolute path")
    for part in relative_parts:
        suffix = Path(part)
        if suffix.is_absolute() or ".." in suffix.parts:
            raise ValueError("AWIW storage suffix must be a safe relative path")
        root /= suffix
    return root


# Historical on-disk directory names live only in this compatibility catalog.
# Product modules address them through canonical component keys so old storage
# can be migrated without reintroducing legacy node naming into runtime code.
_LEGACY_STORAGE_DIRECTORIES = {
    "generation_archive": "GenerationArchiveMini",
    "model_studio": "ModelStudioMini",
    "prompt_card_library": "PromptBoardMini",
    "sampler_studio": "SamplerStudioMini",
    "system_prompt_library": "SystemPromptLibraryMini",
}


def legacy_storage_path(
    storage_root: str | os.PathLike[str],
    component: str,
    *relative_parts: str | os.PathLike[str],
) -> Path:
    """Resolve a frozen pre-canonical path by canonical component key."""

    try:
        directory = _LEGACY_STORAGE_DIRECTORIES[component]
    except KeyError as error:
        raise ValueError(f"unknown legacy storage component: {component}") from error
    path = Path(storage_root) / directory
    for part in relative_parts:
        relative = Path(part)
        if relative.is_absolute() or ".." in relative.parts:
            raise ValueError("legacy storage suffix must be a safe relative path")
        path /= relative
    return path


def _entry_stat(path: Path) -> os.stat_result | None:
    """Return an entry's own stat without following symlinks."""

    try:
        return path.lstat()
    except FileNotFoundError:
        return None


def migrate_legacy_file(
    legacy_path: str | os.PathLike[str],
    official_path: str | os.PathLike[str],
) -> bool:
    """Move one legacy user-data file without overwriting official data.

    The source is copied into a synced temporary file beside the official
    target, installed with an atomic no-overwrite hard link, and only then
    removed.  Any conflict or failure leaves the legacy source untouched.
    """

    legacy = Path(legacy_path)
    official = Path(official_path)

    try:
        legacy_stat = _entry_stat(legacy)
    except OSError as error:
        LOGGER.warning("Could not inspect legacy storage %s: %s", legacy, error)
        return False
    if legacy_stat is None:
        return False
    if stat.S_ISLNK(legacy_stat.st_mode) or not stat.S_ISREG(legacy_stat.st_mode):
        LOGGER.warning(
            "Refusing to migrate unsafe legacy storage entry %s", legacy
        )
        return False

    try:
        official_stat = _entry_stat(official)
    except OSError as error:
        LOGGER.warning("Could not inspect official storage %s: %s", official, error)
        return False
    if official_stat is not None:
        LOGGER.warning(
            "Legacy storage was not migrated because official storage already "
            "exists: %s (legacy source kept at %s)",
            official,
            legacy,
        )
        return False

    temporary: Path | None = None
    source_descriptor: int | None = None
    destination_descriptor: int | None = None
    installed = False
    try:
        official.parent.mkdir(parents=True, exist_ok=True)

        source_flags = os.O_RDONLY | getattr(os, "O_BINARY", 0)
        source_flags |= getattr(os, "O_NOFOLLOW", 0)
        source_descriptor = os.open(legacy, source_flags)
        opened_stat = os.fstat(source_descriptor)
        if (
            not stat.S_ISREG(opened_stat.st_mode)
            or (opened_stat.st_dev, opened_stat.st_ino)
            != (legacy_stat.st_dev, legacy_stat.st_ino)
        ):
            LOGGER.warning(
                "Refusing to migrate legacy storage that changed during inspection: %s",
                legacy,
            )
            return False

        destination_descriptor, temporary_name = tempfile.mkstemp(
            prefix=f".{official.name}.",
            suffix=".migration.tmp",
            dir=official.parent,
        )
        temporary = Path(temporary_name)
        with (
            os.fdopen(source_descriptor, "rb") as source,
            os.fdopen(destination_descriptor, "wb") as destination,
        ):
            source_descriptor = None
            destination_descriptor = None
            shutil.copyfileobj(source, destination)
            destination.flush()
            os.fsync(destination.fileno())

        try:
            os.link(temporary, official)
        except FileExistsError:
            LOGGER.warning(
                "Legacy storage was not migrated because official storage "
                "appeared during migration: %s (legacy source kept at %s)",
                official,
                legacy,
            )
            return False
        installed = True

        current_stat = _entry_stat(legacy)
        if current_stat is None or (
            current_stat.st_dev,
            current_stat.st_ino,
        ) != (legacy_stat.st_dev, legacy_stat.st_ino):
            LOGGER.warning(
                "Legacy storage changed during migration; official copy was kept "
                "but no source entry was removed: %s",
                legacy,
            )
            return False

        legacy.unlink()
        try:
            if not any(legacy.parent.iterdir()):
                legacy.parent.rmdir()
        except OSError as error:
            LOGGER.warning(
                "Migrated legacy storage but could not remove its empty directory "
                "%s: %s",
                legacy.parent,
                error,
            )
        return True
    except OSError as error:
        LOGGER.warning(
            "Could not migrate legacy storage %s to %s; legacy source was kept: %s",
            legacy,
            official,
            error,
        )
        return False
    finally:
        if source_descriptor is not None:
            try:
                os.close(source_descriptor)
            except OSError:
                pass
        if destination_descriptor is not None:
            try:
                os.close(destination_descriptor)
            except OSError:
                pass
        if temporary is not None:
            try:
                temporary.unlink(missing_ok=True)
            except OSError as error:
                LOGGER.warning(
                    "Could not remove migration temporary file %s: %s",
                    temporary,
                    error,
                )
        if installed and not official.exists():
            LOGGER.warning(
                "Legacy storage migration did not leave an official target at %s",
                official,
            )


def resolve_storage_path(
    legacy_path: str | os.PathLike[str],
    official_path: str | os.PathLike[str],
) -> Path:
    """Migrate when possible while keeping readable legacy data available."""

    legacy = Path(legacy_path)
    official = Path(official_path)
    if migrate_legacy_file(legacy, official):
        return official

    try:
        if _entry_stat(official) is not None:
            return official
        legacy_stat = _entry_stat(legacy)
    except OSError as error:
        LOGGER.warning(
            "Could not resolve storage path between %s and %s: %s",
            legacy,
            official,
            error,
        )
        return official
    if (
        legacy_stat is not None
        and not stat.S_ISLNK(legacy_stat.st_mode)
        and stat.S_ISREG(legacy_stat.st_mode)
    ):
        return legacy
    return official


__all__ = ["legacy_storage_path", "migrate_legacy_file", "resolve_storage_path"]

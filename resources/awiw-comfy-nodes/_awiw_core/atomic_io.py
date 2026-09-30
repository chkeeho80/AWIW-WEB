"""Atomic file-replacement primitive for shared persistence code."""

from __future__ import annotations

import os
from collections.abc import Callable
from pathlib import Path
from typing import TypeAlias

import tempfile


_CleanupErrorHandler: TypeAlias = Callable[[Path, OSError], None]


def atomic_replace(
    path: str | os.PathLike[str],
    content: bytes,
    *,
    on_cleanup_error: _CleanupErrorHandler | None = None,
) -> None:
    """Replace ``path`` with bytes written and synced in the same directory.

    The target directory must already exist. Any write, sync, or replace error
    is propagated after a best-effort removal of the temporary file.

    ``on_cleanup_error`` keeps feature-specific cleanup reporting outside this
    primitive. It is called only when removing a temporary file raises
    :class:`OSError` and should not raise an exception itself.
    """

    target = Path(path)

    descriptor: int | None = None
    temporary_path: Path | None = None
    try:
        descriptor, temporary_name = tempfile.mkstemp(
            prefix=f".{target.name}.",
            suffix=".tmp",
            dir=target.parent,
        )
        temporary_path = Path(temporary_name)

        with os.fdopen(descriptor, "wb") as handle:
            descriptor = None
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())

        os.replace(temporary_path, target)
        temporary_path = None
    finally:
        if descriptor is not None:
            try:
                os.close(descriptor)
            except OSError:
                pass
        if temporary_path is not None:
            try:
                temporary_path.unlink(missing_ok=True)
            except OSError as error:
                if on_cleanup_error is not None:
                    on_cleanup_error(temporary_path, error)

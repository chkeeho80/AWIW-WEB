"""Resolve saved ComfyUI asset names against the current model catalog.

ComfyUI serializes model selections as catalog-relative names. Those names are
portable across physical model roots, but a harmless subfolder rename still
changes the serialized value. This module keeps that case recoverable without
ever guessing between different files.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import Iterable


@dataclass(frozen=True)
class AssetNameResolution:
    requested: str
    resolved: str | None
    status: str
    matches: tuple[str, ...] = ()

    @property
    def found(self) -> bool:
        return self.resolved is not None


def normalized_catalog_identity(value: object) -> str:
    """Return a slash- and case-normalized catalog identity."""

    text = str(value or "").strip().replace("\\", "/")
    while "//" in text:
        text = text.replace("//", "/")
    return text.casefold()


def catalog_basename(value: object) -> str:
    identity = normalized_catalog_identity(value)
    return PurePosixPath(identity).name if identity else ""


def _unique_names(values: Iterable[object]) -> tuple[str, ...]:
    result: list[str] = []
    seen: set[str] = set()
    for value in values:
        name = str(value or "").strip()
        identity = normalized_catalog_identity(name)
        if not name or not identity or identity in seen:
            continue
        seen.add(identity)
        result.append(name)
    return tuple(result)


def resolve_catalog_name(
    requested: object,
    available: Iterable[object],
) -> AssetNameResolution:
    """Resolve a saved name without substituting a different file."""

    wanted = str(requested or "").strip()
    names = _unique_names(available)
    if not wanted:
        return AssetNameResolution(wanted, None, "empty")
    if wanted in names:
        return AssetNameResolution(wanted, wanted, "exact", (wanted,))

    wanted_identity = normalized_catalog_identity(wanted)
    identity_matches = tuple(
        name for name in names
        if normalized_catalog_identity(name) == wanted_identity
    )
    if len(identity_matches) == 1:
        return AssetNameResolution(
            wanted, identity_matches[0], "normalized", identity_matches
        )
    if len(identity_matches) > 1:
        return AssetNameResolution(wanted, None, "ambiguous", identity_matches)

    wanted_basename = catalog_basename(wanted)
    basename_matches = tuple(
        name for name in names
        if catalog_basename(name) == wanted_basename
    )
    if len(basename_matches) == 1:
        return AssetNameResolution(
            wanted, basename_matches[0], "basename", basename_matches
        )
    if len(basename_matches) > 1:
        return AssetNameResolution(wanted, None, "ambiguous", basename_matches)
    return AssetNameResolution(wanted, None, "missing")


def require_catalog_name(
    requested: object,
    available: Iterable[object],
    *,
    label: str = "asset",
) -> str:
    """Return the current catalog name or raise a precise recovery error."""

    resolution = resolve_catalog_name(requested, available)
    if resolution.resolved is not None:
        return resolution.resolved
    if resolution.status == "ambiguous":
        candidates = ", ".join(resolution.matches)
        raise ValueError(
            f"{label} moved, but its filename is ambiguous: "
            f"{resolution.requested} -> [{candidates}]"
        )
    raise ValueError(
        f"{label} is not available in the current ComfyUI model catalog: "
        f"{resolution.requested}"
    )


def recover_catalog_name(
    requested: object,
    available: Iterable[object],
    *,
    label: str = "asset",
    strict: bool = False,
) -> str:
    """Recover a moved catalog name while preserving native loader behavior.

    ComfyUI calls ``VALIDATE_INPUTS`` before execution, so validation uses
    ``strict=True`` and reports genuinely missing assets early. Runtime calls
    use the default non-strict mode: a uniquely moved filename is healed, an
    ambiguous filename is rejected, and an otherwise unknown value is passed
    to the native loader. The latter keeps direct unit calls and third-party
    catalog providers compatible without hiding native loader errors.
    """

    resolution = resolve_catalog_name(requested, available)
    if resolution.resolved is not None:
        return resolution.resolved
    if resolution.status == "ambiguous":
        candidates = ", ".join(resolution.matches)
        raise ValueError(
            f"{label} moved, but its filename is ambiguous: "
            f"{resolution.requested} -> [{candidates}]"
        )
    if strict:
        raise ValueError(
            f"{label} is not available in the current ComfyUI model catalog: "
            f"{resolution.requested}"
        )
    return str(requested or "").strip()

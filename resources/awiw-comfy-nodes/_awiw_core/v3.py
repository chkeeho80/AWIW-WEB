"""Small compatibility boundary around ComfyUI's public V3 node API.

The package root is the only public registration surface.  Component-local V1
classes remain private execution implementations and are adapted to V3 lazily
after ComfyUI has made its versioned API importable.
"""

from __future__ import annotations

import importlib
from dataclasses import dataclass
from types import ModuleType
from typing import Any


V3_API_CANDIDATES = (
    "comfy_api.v0_0_2",
    "comfy_api.latest",
)


class V3APIUnavailableError(RuntimeError):
    """Raised when no compatible ComfyUI V3 API can be imported."""


@dataclass(frozen=True)
class V3API:
    """The versioned ComfyUI API surface used by the shared V3 adapter."""

    module: ModuleType
    module_name: str
    version: str
    io: Any
    extension_base: type


_cached_api: V3API | None = None


def _api_version(module: ModuleType, module_name: str) -> str:
    api_type = getattr(module, "ComfyAPI", None)
    version = getattr(api_type, "VERSION", None)
    if version:
        return str(version)
    return module_name.rsplit(".", 1)[-1]


def _validate_api(module: ModuleType, module_name: str) -> V3API:
    io = getattr(module, "io", None)
    extension_base = getattr(module, "ComfyExtension", None)
    missing: list[str] = []
    if io is None:
        missing.append("io")
    else:
        for attribute in ("ComfyNode", "Schema", "NodeOutput"):
            if not hasattr(io, attribute):
                missing.append(f"io.{attribute}")
    if extension_base is None:
        missing.append("ComfyExtension")
    if missing:
        raise ImportError(
            f"{module_name} is missing required V3 API members: "
            + ", ".join(missing)
        )
    return V3API(
        module=module,
        module_name=module_name,
        version=_api_version(module, module_name),
        io=io,
        extension_base=extension_base,
    )


def load_v3_api(*, force_reload: bool = False) -> V3API:
    """Load the preferred compatible API, with ``latest`` as a fallback.

    Failed imports are intentionally not cached.  This matters to unit tests
    and to hosts which add the ComfyUI root to ``sys.path`` after importing an
    AWIW component.
    """

    global _cached_api
    if force_reload:
        _cached_api = None
    if _cached_api is not None:
        return _cached_api

    errors: list[str] = []
    for module_name in V3_API_CANDIDATES:
        try:
            module = importlib.import_module(module_name)
            api = _validate_api(module, module_name)
        except (ImportError, ModuleNotFoundError) as error:
            errors.append(f"{module_name}: {error}")
            continue
        _cached_api = api
        return api

    detail = "; ".join(errors) if errors else "no API candidates were attempted"
    raise V3APIUnavailableError(
        "ComfyUI's compatible V3 API is unavailable. " + detail
    )


def v1_result_to_v3(result: Any, api: V3API | None = None):
    """Convert a legacy node result into the standard V3 ``NodeOutput``."""

    selected_api = api or load_v3_api()
    node_output = selected_api.io.NodeOutput
    if isinstance(result, node_output):
        return result
    if isinstance(result, dict):
        return node_output.from_dict(result)
    if isinstance(result, tuple):
        return node_output(*result)
    return node_output(result)


__all__ = [
    "V3API",
    "V3APIUnavailableError",
    "V3_API_CANDIDATES",
    "load_v3_api",
    "v1_result_to_v3",
]

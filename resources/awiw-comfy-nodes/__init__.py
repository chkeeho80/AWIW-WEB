"""Anythingwhatiwant — canonical native ComfyUI V3 nodes."""

from __future__ import annotations

from importlib import import_module
import logging
from typing import Any

from ._awiw_core.node_migrations import (
    CANONICAL_NODE_SPECS,
    register_node_replacements,
    register_prompt_migration_handler,
)
from ._awiw_core.scheduler_compat import ensure_beta57_scheduler


LOGGER = logging.getLogger(__name__)

__version__ = "0.1.11"
WEB_DIRECTORY = "./web"

_NATIVE_NODE_SPECS: tuple[tuple[str, str, str, str, str], ...] = tuple(
    (
        spec.node_id,
        spec.component,
        spec.module_name,
        spec.factory_name,
        spec.display_name,
    )
    for spec in CANONICAL_NODE_SPECS
)

_V3_EXTENSION: Any | None = None
_V3_NODE_CLASSES: tuple[type, ...] = ()
_V3_NATIVE_NODE_IDS: tuple[str, ...] = ()
_V3_FAILED_NODE_IDS: tuple[str, ...] = ()
_V3_REGISTRATION_READY = False

# Only node-owned routes belong to this pack. Standalone applications and
# their services are deliberately outside the node runtime.
_ROUTE_MODULES: tuple[str, ...] = (
    ".features.LoRAStudio",
    ".features.ModelStudio",
    ".features.PromptCardLibrary",
    ".features.PromptGenerator",
    ".features.ResolutionStudio",
    ".features.SamplerStudio",
    ".features.SystemPromptLibrary",
)


try:
    ensure_beta57_scheduler()
except Exception:
    LOGGER.exception(
        "[Anythingwhatiwant] Failed to register optional beta57 scheduler support"
    )


def _register_backend_routes() -> None:
    """Retry every idempotent route registrar once PromptServer is available."""

    for module_name in _ROUTE_MODULES:
        try:
            module = import_module(module_name, __name__)
            register_routes = getattr(module, "_register_routes", None)
            if not callable(register_routes):
                continue
            if not register_routes():
                LOGGER.warning(
                    "[Anythingwhatiwant] Node routes from %s were unavailable",
                    module_name,
                )
        except Exception:
            LOGGER.exception(
                "[Anythingwhatiwant] Node routes from %s failed to register",
                module_name,
            )


async def _load_canonical_compatibility() -> None:
    _register_backend_routes()
    if not register_prompt_migration_handler():
        LOGGER.warning(
            "[Anythingwhatiwant] Prompt migration handler was unavailable during load"
        )
    registered = await register_node_replacements()
    LOGGER.info(
        "[Anythingwhatiwant] Registered %d historical workflow replacement hints",
        registered,
    )


def _build_v3_extension():
    """Build the one canonical, native-only V3 registration surface."""

    from ._awiw_core.v3 import load_v3_api
    from ._awiw_core.v3_registry import V3NodeRegistry, create_extension

    api = load_v3_api()
    registry = V3NodeRegistry()

    for spec in CANONICAL_NODE_SPECS:
        try:
            module = import_module(spec.module_name, __name__)
            factory = getattr(module, spec.factory_name)
            node_class = factory(api)
            if not isinstance(node_class, type) or not issubclass(
                node_class, api.io.ComfyNode
            ):
                raise TypeError(
                    f"{spec.factory_name} must return a direct io.ComfyNode subclass"
                )
            schema = node_class.GET_SCHEMA()
            if schema.node_id != spec.node_id:
                raise ValueError(
                    f"factory declared {spec.node_id!r} but schema returned "
                    f"{schema.node_id!r}"
                )
            if schema.display_name != spec.display_name:
                raise ValueError(
                    f"factory declared display name {spec.display_name!r} but "
                    f"schema returned {schema.display_name!r}"
                )
            registry.register(
                node_class,
                component=spec.component,
            )
        except Exception:
            registry.record_failure(
                spec.node_id,
                component=spec.component,
            )
            LOGGER.exception(
                "[Anythingwhatiwant] Canonical node %s failed its factory or schema gate",
                spec.node_id,
            )

    extension = create_extension(
        registry.node_classes,
        extension_base=api.extension_base,
        on_load=_load_canonical_compatibility,
    )

    global _V3_NODE_CLASSES
    global _V3_NATIVE_NODE_IDS
    global _V3_FAILED_NODE_IDS
    global _V3_REGISTRATION_READY
    _V3_NODE_CLASSES = registry.node_classes
    _V3_NATIVE_NODE_IDS = registry.native_node_ids
    _V3_FAILED_NODE_IDS = registry.failed_node_ids
    _V3_REGISTRATION_READY = (
        _V3_NATIVE_NODE_IDS == tuple(spec.node_id for spec in CANONICAL_NODE_SPECS)
        and not _V3_FAILED_NODE_IDS
    )

    if _V3_FAILED_NODE_IDS:
        LOGGER.warning(
            "[Anythingwhatiwant] Canonical V3 extension incomplete - %d native, "
            "%d failed: %s",
            len(_V3_NATIVE_NODE_IDS),
            len(_V3_FAILED_NODE_IDS),
            ", ".join(_V3_FAILED_NODE_IDS),
        )
    else:
        LOGGER.info(
            "[Anythingwhatiwant] Canonical V3 extension ready - %d native, 0 failed",
            len(_V3_NATIVE_NODE_IDS),
        )
    return extension


async def comfy_entrypoint():
    """Return the pack's cached native V3 extension instance."""

    global _V3_EXTENSION
    if _V3_EXTENSION is None:
        _V3_EXTENSION = _build_v3_extension()
    return _V3_EXTENSION


__all__ = [
    "WEB_DIRECTORY",
    "__version__",
    "comfy_entrypoint",
]

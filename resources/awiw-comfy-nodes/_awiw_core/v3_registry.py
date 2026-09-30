"""Registration helpers for the pack's single ComfyUI V3 extension."""

from __future__ import annotations

from collections.abc import Iterable
import inspect
from typing import Any

from .node_contracts import NodeContractError, node_id_from_v3_class


class V3RegistryError(ValueError):
    """Raised when V3 registrations are incomplete or ambiguous."""


class V3NodeRegistry:
    """Ordered, duplicate-safe collection of canonical native V3 classes."""

    def __init__(self) -> None:
        self._classes: dict[str, type] = {}
        self._components: dict[str, str | None] = {}
        self._failed: dict[str, str | None] = {}

    def register(
        self,
        node_class: type,
        *,
        component: str | None = None,
    ) -> None:
        missing = [
            name
            for name in ("define_schema", "execute")
            if name not in vars(node_class)
        ]
        if missing:
            raise V3RegistryError(
                "canonical V3 class must directly define " + ", ".join(missing)
            )
        try:
            node_id = node_id_from_v3_class(node_class)
        except NodeContractError as error:
            raise V3RegistryError(str(error)) from error
        if node_id in self._classes or node_id in self._failed:
            previous = self._components[node_id] or "<unknown>"
            current = component or "<unknown>"
            raise V3RegistryError(
                f"duplicate V3 node ID {node_id!r}: {previous} and {current}"
            )
        self._classes[node_id] = node_class
        self._components[node_id] = component

    def record_failure(
        self,
        node_id: str,
        *,
        component: str | None = None,
    ) -> None:
        if not isinstance(node_id, str) or not node_id:
            raise V3RegistryError("failed V3 node ID must be non-empty text")
        if node_id in self._classes or node_id in self._failed:
            raise V3RegistryError(f"duplicate V3 node ID {node_id!r}")
        self._components[node_id] = component
        self._failed[node_id] = component

    @property
    def node_ids(self) -> tuple[str, ...]:
        return tuple(self._classes)

    @property
    def node_classes(self) -> tuple[type, ...]:
        return tuple(self._classes.values())

    @property
    def native_node_ids(self) -> tuple[str, ...]:
        return self.node_ids

    @property
    def failed_node_ids(self) -> tuple[str, ...]:
        return tuple(self._failed)

    def assert_expected_ids(self, expected_node_ids: Iterable[str]) -> None:
        expected = tuple(expected_node_ids)
        if len(expected) != len(set(expected)):
            raise V3RegistryError("expected V3 node IDs must be unique")
        missing = [node_id for node_id in expected if node_id not in self._classes]
        unexpected = [node_id for node_id in self._classes if node_id not in expected]
        if missing or unexpected:
            details: list[str] = []
            if missing:
                details.append(f"missing: {', '.join(missing)}")
            if unexpected:
                details.append(f"unexpected: {', '.join(unexpected)}")
            raise V3RegistryError(
                "V3 registry does not match contract ("
                + "; ".join(details)
                + ")"
            )


def public_registration_api(namespace: Any) -> str:
    """Return the one registration API ComfyUI would load from a package."""

    has_v1 = getattr(namespace, "NODE_CLASS_MAPPINGS", None) is not None
    has_v3 = callable(getattr(namespace, "comfy_entrypoint", None))
    if has_v1 and has_v3:
        raise V3RegistryError(
            "package exposes both NODE_CLASS_MAPPINGS and comfy_entrypoint; "
            "ComfyUI selects V1 first, so the V3 surface would be silently ignored"
        )
    if has_v1:
        return "v1"
    if has_v3:
        return "v3"
    raise V3RegistryError("package exposes no ComfyUI node registration surface")


def create_extension(
    node_classes: Iterable[type],
    *,
    extension_base: type | None = None,
    on_load: Any | None = None,
) -> Any:
    """Create the extension instance returned by the package root entrypoint."""

    ordered_classes = tuple(node_classes)
    if extension_base is None:
        try:
            from .v3 import load_v3_api

            extension_base = load_v3_api().extension_base
        except (ImportError, RuntimeError) as error:
            raise V3RegistryError(
                "ComfyUI's compatible V3 extension API is unavailable"
            ) from error

    class AnythingwhatiwantV3Extension(extension_base):  # type: ignore[misc, valid-type]
        async def on_load(self) -> None:
            if on_load is None:
                return
            result = on_load()
            if inspect.isawaitable(result):
                await result

        async def get_node_list(self) -> list[type]:
            return list(ordered_classes)

    return AnythingwhatiwantV3Extension()


__all__ = [
    "V3NodeRegistry",
    "V3RegistryError",
    "create_extension",
    "public_registration_api",
]

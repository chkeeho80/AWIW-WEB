"""HTTP request helpers shared by node routes."""

from __future__ import annotations

from collections.abc import Awaitable
from typing import Any, Protocol


_OBJECT_ERROR = "Request body must be a JSON object"


class _JsonRequest(Protocol):
    """Minimal request interface required by :func:`request_json_object`."""

    def json(self) -> Awaitable[object]:
        """Decode and return the request's JSON body."""

        ...


async def request_json_object(request: _JsonRequest) -> dict[str, Any]:
    """Decode ``request`` and return its JSON object without copying it.

    JSON decoding failures and non-object bodies share the stable public error
    message used by the feature routes. Decoding failures remain available as
    the raised :class:`ValueError`'s cause.
    """

    try:
        payload = await request.json()
    except Exception as error:
        raise ValueError(_OBJECT_ERROR) from error
    if not isinstance(payload, dict):
        raise ValueError(_OBJECT_ERROR)
    return payload


__all__ = ["request_json_object"]

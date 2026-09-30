"""A compact, persistent multiline text source for ComfyUI."""

from __future__ import annotations

from typing import Any


def _execute_multiline_text(text: str, text_in: str | None = None) -> dict[str, Any]:
    """Resolve local or linked text without depending on a node instance."""

    effective = text if text_in is None else text_in
    effective_text = "" if effective is None else str(effective)
    return {
        "ui": {
            "multiline_text_effective": [
                {
                    "text": effective_text,
                    "external": text_in is not None,
                }
            ]
        },
        "result": (effective_text,),
    }

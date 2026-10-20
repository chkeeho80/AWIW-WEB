"""Native ComfyUI V3 node for System Prompt Library."""

from __future__ import annotations

from typing import Any

if __package__ == "nodes":
    from features.SystemPromptLibrary import (
        EMPTY_PROMPT_OPTION,
        LOGGER,
        MAX_PROMPT_BYTES,
        _library_snapshot,
        _read_prompt_record,
        _set_recent,
    )
else:
    from ..features.SystemPromptLibrary import (
        EMPTY_PROMPT_OPTION,
        LOGGER,
        MAX_PROMPT_BYTES,
        _library_snapshot,
        _read_prompt_record,
        _set_recent,
    )


NODE_ID = "Anythingwhatiwant_SystemPromptLibrary"
DISPLAY_NAME = "System Prompt Library"


def _default_snapshot() -> dict[str, Any]:
    """Return current choices plus one concrete, readable default record."""

    library = _library_snapshot()
    options = [
        value
        for value in library.get("prompts", [])
        if isinstance(value, str) and value
    ]
    if not options:
        return {
            "options": [EMPTY_PROMPT_OPTION],
            "prompt_name": EMPTY_PROMPT_OPTION,
            "prompt_content": "",
            "prompt_revision": "",
        }

    recent = library.get("recent")
    ordered = list(options)
    if recent in ordered:
        ordered.remove(recent)
        ordered.insert(0, recent)

    for prompt_name in ordered:
        try:
            record = _read_prompt_record(prompt_name)
        except ValueError as error:
            LOGGER.warning(
                "Could not materialize System Prompt Library default %s: %s",
                prompt_name,
                error,
            )
            continue
        return {
            "options": options,
            "prompt_name": record["prompt"],
            "prompt_content": record["content"],
            "prompt_revision": record["revision"],
        }

    fallback = recent if recent in options else options[0]
    return {
        "options": options,
        "prompt_name": fallback,
        "prompt_content": "",
        "prompt_revision": "",
    }


def _snapshot_values(
    prompt_name: Any,
    prompt_content: Any,
    prompt_revision: Any,
) -> tuple[str, str, str]:
    if not isinstance(prompt_name, str) or not prompt_name:
        raise ValueError("prompt_name must identify a materialized system prompt")
    if prompt_name == EMPTY_PROMPT_OPTION:
        raise ValueError(
            "No prompt files were found. Add a UTF-8 .txt file to the "
            "System Prompt Library prompts folder."
        )
    if not isinstance(prompt_content, str):
        raise ValueError("prompt_content must be text")
    if not isinstance(prompt_revision, str) or not prompt_revision:
        raise ValueError(
            "The selected system prompt has no materialized snapshot. "
            "Select a readable prompt file again."
        )
    try:
        content_bytes = len(prompt_content.encode("utf-8"))
    except UnicodeEncodeError as error:
        raise ValueError("prompt_content must be valid UTF-8 text") from error
    if content_bytes > MAX_PROMPT_BYTES:
        raise ValueError("prompt_content is larger than the 1 MiB safety limit")
    return prompt_name, prompt_content, prompt_revision


def _validate_snapshot(**kwargs: Any) -> bool | str:
    try:
        _snapshot_values(
            kwargs.get("prompt_name"),
            kwargs.get("prompt_content"),
            kwargs.get("prompt_revision"),
        )
    except ValueError as error:
        return str(error)
    return True


def create_system_prompt_library(api: Any) -> type:
    """Create the direct ``io.ComfyNode`` class for the loaded V3 API."""

    io = api.io

    class SystemPromptLibrary(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "SystemPromptLibrary"

        @classmethod
        def define_schema(cls):
            snapshot = _default_snapshot()
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Text",
                description=(
                    "System Prompt Library. Selecting a "
                    "file copies its text into the workflow as a concrete snapshot."
                ),
                inputs=[
                    io.Combo.Input(
                        "prompt_name",
                        display_name="System prompt",
                        options=snapshot["options"],
                        default=snapshot["prompt_name"],
                        socketless=True,
                        tooltip=(
                            "Select a saved prompt. Its current text is copied into "
                            "this workflow instead of being read again at execution."
                        ),
                    ),
                    io.String.Input(
                        "prompt_content",
                        display_name="Prompt snapshot",
                        default=snapshot["prompt_content"],
                        multiline=True,
                        dynamic_prompts=False,
                        socketless=True,
                        advanced=True,
                    ),
                    io.String.Input(
                        "prompt_revision",
                        display_name="Source revision",
                        default=snapshot["prompt_revision"],
                        socketless=True,
                        advanced=True,
                    ),
                ],
                outputs=[io.String.Output("system_prompt")],
            )

        @classmethod
        def validate_inputs(cls, **kwargs):
            # **kwargs deliberately opts every input out of Comfy's live Combo
            # membership check. A deleted file name remains a valid serialized
            # identity when its concrete content snapshot is still present.
            return _validate_snapshot(**kwargs)

        @classmethod
        def execute(cls, prompt_name, prompt_content, prompt_revision):
            selected, content, revision = _snapshot_values(
                prompt_name,
                prompt_content,
                prompt_revision,
            )
            try:
                _set_recent(selected)
            except (OSError, ValueError) as error:
                LOGGER.warning(
                    "Could not remember recent system prompt %s: %s",
                    selected,
                    error,
                )
            return io.NodeOutput(
                content,
                ui={
                    "system_prompt_snapshot": [
                        {
                            "prompt": selected,
                            "revision": revision,
                            "characters": len(content),
                        }
                    ]
                },
            )

    SystemPromptLibrary.__name__ = "SystemPromptLibrary"
    SystemPromptLibrary.__qualname__ = "SystemPromptLibrary"
    return SystemPromptLibrary


__all__ = [
    "DISPLAY_NAME",
    "NODE_ID",
    "create_system_prompt_library",
]

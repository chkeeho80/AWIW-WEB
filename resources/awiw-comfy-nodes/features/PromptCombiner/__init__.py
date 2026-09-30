"""Join dynamic prompt inputs, then run the shared prompt cleanup pipeline."""

from __future__ import annotations

import re
from typing import Any


if __package__ and "." in __package__:
    from ..PromptCleanup import _execute_prompt_cleanup
else:
    from features.PromptCleanup import _execute_prompt_cleanup


_SEPARATOR_MODES = ("comma", "space", "newline", "custom")
_SEPARATORS = {
    "comma": ", ",
    "space": " ",
    "newline": "\n",
}
_NEWLINE_MODES = ("comma", "space", "keep")
_UNICODE_FORMS = ("NFC", "NFKC", "off")
_TEXT_INPUT_PATTERN = re.compile(r"^text_(\d+)$")
def _ordered_text_inputs(dynamic_inputs: dict[str, Any]) -> list[tuple[str, str]]:
    ordered: list[tuple[int, str, str]] = []
    for name, value in dynamic_inputs.items():
        match = _TEXT_INPUT_PATTERN.fullmatch(name)
        if match is None:
            raise ValueError(
                f"dynamic input {name!r} must be named text_N, where N is a number"
            )
        suffix = int(match.group(1))
        if suffix < 1 or name != f"text_{suffix}":
            raise ValueError(
                f"dynamic input {name!r} must use a canonical name such as text_1"
            )
        if not isinstance(value, str):
            raise ValueError(f"{name} must be a string")
        ordered.append((suffix, name, value))

    ordered.sort(key=lambda item: (item[0], item[1]))
    return [(name, value) for _index, name, value in ordered]


def _execute_prompt_combiner(
    separator_mode: str,
    custom_separator: str,
    skip_empty: bool,
    replacement_rules: str,
    match_case: bool,
    whole_words: bool,
    sort_longest: bool,
    newline_mode: str,
    normalize_spaces: bool,
    clean_commas: bool,
    remove_invisible: bool,
    unicode_form: str,
    trim_edges: bool,
    **dynamic_inputs: Any,
) -> dict[str, Any]:
    """Join and clean prompt inputs without depending on a node instance."""

    if separator_mode not in _SEPARATOR_MODES:
        raise ValueError(
            "separator_mode must be one of: " + ", ".join(_SEPARATOR_MODES)
        )
    if not isinstance(custom_separator, str):
        raise ValueError("custom_separator must be a string")

    ordered_inputs = _ordered_text_inputs(dynamic_inputs)
    received = len(ordered_inputs)
    if bool(skip_empty):
        used_values = [
            value for _name, value in ordered_inputs if value.strip()
        ]
    else:
        used_values = [value for _name, value in ordered_inputs]

    separator = (
        custom_separator
        if separator_mode == "custom"
        else _SEPARATORS[separator_mode]
    )
    joined = separator.join(used_values)

    cleanup_result = _execute_prompt_cleanup(
        joined,
        replacement_rules,
        match_case,
        whole_words,
        sort_longest,
        newline_mode,
        normalize_spaces,
        clean_commas,
        remove_invisible,
        unicode_form,
        trim_edges,
    )
    cleaned = cleanup_result["result"][0]
    cleanup_ui = cleanup_result["ui"]

    return {
        "ui": {
            "prompt_combiner_received": [received],
            "prompt_combiner_used": [len(used_values)],
            "prompt_combiner_skipped": [received - len(used_values)],
            "prompt_combiner_before": [len(joined)],
            "prompt_combiner_after": [len(cleaned)],
            "prompt_combiner_replacements": [
                cleanup_ui["prompt_cleanup_replacements"][0]
            ],
            "prompt_combiner_invisible_removed": [
                cleanup_ui["prompt_cleanup_invisible_removed"][0]
            ],
            "prompt_combiner_rules": [cleanup_ui["prompt_cleanup_rules"][0]],
            "prompt_combiner_changed": [cleaned != joined],
            "prompt_combiner_separator_mode": [separator_mode],
        },
        "result": (cleaned,),
    }

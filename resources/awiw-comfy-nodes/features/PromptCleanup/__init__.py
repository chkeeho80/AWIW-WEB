"""Clean and normalize prompt text before it reaches a final prompt node."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Any


MAX_RULES = 256
MAX_SEARCH_LENGTH = 1024

_NEWLINE_MODES = ("comma", "space", "keep")
_UNICODE_FORMS = ("NFC", "NFKC", "off")
_EXPLICIT_INVISIBLE_FORMATS = {
    "\u00ad",  # soft hyphen
    "\u061c",  # Arabic letter mark
    "\u200b",  # zero-width space
    "\u200e",  # left-to-right mark
    "\u200f",  # right-to-left mark
    "\u202a",  # bidi embedding/override controls
    "\u202b",
    "\u202c",
    "\u202d",
    "\u202e",
    "\u2060",  # word joiner
    "\u2061",  # invisible function application
    "\u2062",  # invisible times
    "\u2063",  # invisible separator
    "\u2064",  # invisible plus
    "\u2066",  # bidi isolate controls
    "\u2067",
    "\u2068",
    "\u2069",
    "\ufeff",  # byte-order mark / zero-width no-break space
}


@dataclass(frozen=True)
class _ReplacementRule:
    search: str
    replacement: str
    line_number: int


def _normalize_line_endings(text: str) -> str:
    """Turn common platform and Unicode line separators into LF."""

    return (
        text.replace("\r\n", "\n")
        .replace("\r", "\n")
        .replace("\x85", "\n")
        .replace("\u2028", "\n")
        .replace("\u2029", "\n")
    )


def _is_noncharacter(codepoint: int) -> bool:
    return 0xFDD0 <= codepoint <= 0xFDEF or codepoint & 0xFFFF in {
        0xFFFE,
        0xFFFF,
    }


def _remove_unreadable_characters(text: str) -> tuple[str, int]:
    """Remove known junk characters without damaging shaping or emoji text."""

    kept: list[str] = []
    removed = 0
    for character in text:
        codepoint = ord(character)
        category = unicodedata.category(character)
        should_remove = (
            character == "\ufffd"
            or character in _EXPLICIT_INVISIBLE_FORMATS
            or (category == "Cc" and character not in {"\n", "\t"})
            or category == "Cs"
            or _is_noncharacter(codepoint)
        )
        if should_remove:
            removed += 1
        else:
            kept.append(character)
    return "".join(kept), removed


def _apply_unicode_form(text: str, unicode_form: str) -> str:
    return text if unicode_form == "off" else unicodedata.normalize(unicode_form, text)


def _collapse_blank_lines(text: str) -> str:
    """Keep line layout, but reduce runs of blank lines to one blank line."""

    return re.sub(r"\n(?:[^\S\n]*\n){2,}", "\n\n", text)


def _apply_newline_mode(text: str, newline_mode: str) -> str:
    if newline_mode == "keep":
        return _collapse_blank_lines(text)

    separator = ", " if newline_mode == "comma" else " "
    return re.sub(r"(?:[^\S\n]*\n)+[^\S\n]*", separator, text)


def _normalize_horizontal_spaces(text: str, newline_mode: str) -> str:
    text = re.sub(r"[^\S\n]+", " ", text)
    if newline_mode == "keep":
        text = re.sub(r" *\n *", "\n", text)
    return re.sub(r" +([,.;:!?%\)\]\}])", r"\1", text)


def _unused_private_marker(text: str) -> str:
    """Return a temporary marker which cannot collide with this line."""

    codepoint = 0xE000
    while chr(codepoint) in text and codepoint <= 0xF8FF:
        codepoint += 1
    if codepoint <= 0xF8FF:
        return chr(codepoint)

    marker = "\x00PROMPT_CLEANUP_NUMERIC_COMMA\x00"
    while marker in text:
        marker += "_"
    return marker


def _clean_commas_in_line(line: str) -> str:
    """Canonicalize separators while preserving compact numeric commas."""

    marker = _unused_private_marker(line)
    line = re.sub(r"(?<=\d),(?=\d)", marker, line)
    line = re.sub(r"[^\S\n]*,[^\S\n]*", ",", line)
    line = re.sub(r",+", ",", line)
    line = line.strip(",")
    line = line.replace(",", ", ")
    return line.replace(marker, ",")


def _clean_commas(text: str) -> str:
    return "\n".join(_clean_commas_in_line(line) for line in text.split("\n"))


def _cleanup_pass(
    text: str,
    *,
    newline_mode: str,
    normalize_spaces: bool,
    clean_commas: bool,
    remove_invisible: bool,
    unicode_form: str,
    trim_edges: bool,
) -> tuple[str, int]:
    text = _normalize_line_endings(text)
    invisible_removed = 0
    if remove_invisible:
        text, invisible_removed = _remove_unreadable_characters(text)
    text = _apply_unicode_form(text, unicode_form)
    text = _apply_newline_mode(text, newline_mode)
    if normalize_spaces:
        text = _normalize_horizontal_spaces(text, newline_mode)
    if clean_commas:
        text = _clean_commas(text)
        if newline_mode == "keep":
            text = _collapse_blank_lines(text)
    if trim_edges:
        text = text.strip()
    return text, invisible_removed


def _find_delimiter(line: str) -> tuple[int, str] | None:
    candidates = [
        (position, delimiter)
        for delimiter in ("=>", "::")
        if (position := line.find(delimiter)) >= 0
    ]
    return min(candidates, default=None, key=lambda item: item[0])


def _parse_rules(
    replacement_rules: str,
    *,
    match_case: bool,
    unicode_form: str,
) -> list[_ReplacementRule]:
    if not isinstance(replacement_rules, str):
        raise ValueError("replacement_rules must be a string")

    rules: list[_ReplacementRule] = []
    seen: dict[str, int] = {}
    for line_number, raw_line in enumerate(
        _normalize_line_endings(replacement_rules).split("\n"), start=1
    ):
        if not raw_line.strip():
            continue
        delimiter_match = _find_delimiter(raw_line)
        if delimiter_match is None:
            raise ValueError(
                f"replacement rule line {line_number} must contain '=>' or '::'"
            )

        position, delimiter = delimiter_match
        search = raw_line[:position].strip()
        replacement = raw_line[position + len(delimiter) :].strip()
        if not search:
            raise ValueError(
                f"replacement rule line {line_number} has an empty search value"
            )

        search = _apply_unicode_form(search, unicode_form)
        replacement = _apply_unicode_form(replacement, unicode_form)
        if len(search) > MAX_SEARCH_LENGTH:
            raise ValueError(
                f"replacement rule line {line_number} search value exceeds "
                f"{MAX_SEARCH_LENGTH} characters"
            )
        if len(rules) >= MAX_RULES:
            raise ValueError(f"replacement rules cannot exceed {MAX_RULES} entries")

        # Keep duplicate preview deterministic across Python and the browser.
        # Full case-folding can expand one character into several (for example
        # German sharp-s), while the literal case-insensitive matcher does not.
        duplicate_key = search if match_case else search.lower()
        if duplicate_key in seen:
            first_line = seen[duplicate_key]
            raise ValueError(
                "replacement rule lines "
                f"{first_line} and {line_number} have duplicate search text "
                "under the current case setting"
            )
        seen[duplicate_key] = line_number
        rules.append(_ReplacementRule(search, replacement, line_number))
    return rules


def _is_token_character(character: str) -> bool:
    """Underscore and hyphen intentionally count as token separators."""

    return character.isalnum() or unicodedata.category(character)[0] == "M"


def _has_word_boundaries(
    text: str,
    start: int,
    end: int,
    rule: _ReplacementRule,
    whole_words: bool,
) -> bool:
    if not whole_words:
        return True
    if (
        _is_token_character(rule.search[0])
        and start > 0
        and _is_token_character(text[start - 1])
    ):
        return False
    if (
        _is_token_character(rule.search[-1])
        and end < len(text)
        and _is_token_character(text[end])
    ):
        return False
    return True


def _replace_once(
    text: str,
    rules: list[_ReplacementRule],
    *,
    match_case: bool,
    whole_words: bool,
    sort_longest: bool,
) -> tuple[str, int]:
    if not rules:
        return text, 0

    ordered_rules = (
        sorted(rules, key=lambda rule: len(rule.search), reverse=True)
        if sort_longest
        else list(rules)
    )
    flags = 0 if match_case else re.IGNORECASE
    candidates: list[tuple[int, int, int, _ReplacementRule]] = []
    for priority, rule in enumerate(ordered_rules):
        # The lookahead exposes overlapping candidates. This matters when a
        # shorter, higher-priority rule wins first but a later overlap remains
        # eligible elsewhere in the original text.
        pattern = re.compile(f"(?=({re.escape(rule.search)}))", flags)
        for match in pattern.finditer(text):
            start = match.start()
            end = start + len(match.group(1))
            if _has_word_boundaries(text, start, end, rule, whole_words):
                candidates.append((start, priority, end, rule))

    candidates.sort(key=lambda candidate: (candidate[0], candidate[1]))
    pieces: list[str] = []
    cursor = 0
    replacement_count = 0
    for start, _priority, end, rule in candidates:
        if start < cursor:
            continue
        pieces.append(text[cursor:start])
        pieces.append(rule.replacement)
        cursor = end
        replacement_count += 1
    pieces.append(text[cursor:])
    return "".join(pieces), replacement_count


def _execute_prompt_cleanup(
    text: str,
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
) -> dict[str, Any]:
    """Run prompt cleanup without depending on a node instance."""

    if not isinstance(text, str):
        raise ValueError("text must be a string")
    if newline_mode not in _NEWLINE_MODES:
        raise ValueError(
            "newline_mode must be one of: " + ", ".join(_NEWLINE_MODES)
        )
    if unicode_form not in _UNICODE_FORMS:
        raise ValueError(
            "unicode_form must be one of: " + ", ".join(_UNICODE_FORMS)
        )

    rules = _parse_rules(
        replacement_rules,
        match_case=bool(match_case),
        unicode_form=unicode_form,
    )
    cleanup_options = {
        "newline_mode": newline_mode,
        "normalize_spaces": bool(normalize_spaces),
        "clean_commas": bool(clean_commas),
        "remove_invisible": bool(remove_invisible),
        "unicode_form": unicode_form,
        "trim_edges": bool(trim_edges),
    }

    cleaned, removed_before = _cleanup_pass(text, **cleanup_options)
    cleaned, replacement_count = _replace_once(
        cleaned,
        rules,
        match_case=bool(match_case),
        whole_words=bool(whole_words),
        sort_longest=bool(sort_longest),
    )
    cleaned, removed_after = _cleanup_pass(cleaned, **cleanup_options)

    return {
        "ui": {
            "prompt_cleanup_before": [len(text)],
            "prompt_cleanup_after": [len(cleaned)],
            "prompt_cleanup_replacements": [replacement_count],
            "prompt_cleanup_invisible_removed": [
                removed_before + removed_after
            ],
            "prompt_cleanup_rules": [len(rules)],
            "prompt_cleanup_changed": [cleaned != text],
        },
        "result": (cleaned,),
    }

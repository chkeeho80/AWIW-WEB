"""Local, card-based prompt boards for Anythingwhatiwant."""

from __future__ import annotations

import asyncio
import copy
import hashlib
import json
import logging
import secrets
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

try:
    from ..._awiw_core.atomic_io import atomic_replace
    from ..._awiw_core.http import request_json_object
    from ..._awiw_core.storage_migration import (
        awiw_storage_path,
        legacy_storage_path,
        resolve_storage_path,
    )
except ImportError:
    from _awiw_core.atomic_io import atomic_replace
    from _awiw_core.http import request_json_object
    from _awiw_core.storage_migration import (
        awiw_storage_path,
        legacy_storage_path,
        resolve_storage_path,
    )


API_BASE = "/anythingwhatiwant/prompt-boards"
DOCUMENT_VERSION = 1
COLORS = ("sand", "rose", "sage", "sky", "violet", "slate")
DEFAULT_COLOR = "sand"
MAX_BOARD_NAME_LENGTH = 120
MAX_BOARD_NAME_BYTES = 1_024
MAX_CARD_TITLE_LENGTH = 160
MAX_CARD_TITLE_BYTES = 2_048
MAX_CARD_CONTENT_BYTES = 1 * 1024 * 1024
MAX_LIBRARY_BYTES = 16 * 1024 * 1024
MAX_BOARDS = 128
MAX_CARDS_PER_BOARD = 2_000

LOGGER = logging.getLogger(__name__)
_LIBRARY_LOCK = threading.RLock()
web = None


def _default_library_path() -> Path:
    """Prefer ComfyUI's user directory and remain importable in unit tests."""
    owned = awiw_storage_path("PromptCardLibrary", "prompt_boards.json")
    if owned is not None:
        return owned

    try:
        import folder_paths  # type: ignore

        getter = getattr(folder_paths, "get_user_directory", None)
        user_directory = getter() if callable(getter) else None
        if not user_directory:
            user_directory = getattr(folder_paths, "user_directory", None)
        if user_directory:
            storage_root = Path(user_directory) / "Anythingwhatiwant"
            official_path = (
                storage_root / "PromptCardLibrary" / "prompt_boards.json"
            )
            return resolve_storage_path(
                legacy_storage_path(
                    storage_root,
                    "prompt_card_library",
                    "prompt_boards.json",
                ),
                official_path,
            )
    except (ImportError, OSError, TypeError):
        pass

    return Path(__file__).resolve().parent / "data" / "prompt_boards.json"


# Tests and portable hosts can patch this before calling any helper.
LIBRARY_PATH = _default_library_path()


class LibraryRevisionError(ValueError):
    """Raised when a client tries to mutate a stale document snapshot."""

    def __init__(self, current_revision: str):
        super().__init__("Prompt boards changed. Refresh before continuing.")
        self.current_revision = current_revision


class CardRevisionError(ValueError):
    """Raised when a card changed after the editor loaded it."""

    def __init__(self, card_id: str, current_revision: str | None):
        change = "was deleted" if current_revision is None else "changed"
        super().__init__(f"Prompt card '{card_id}' {change}. Refresh before continuing.")
        self.card_id = card_id
        self.current_card_revision = current_revision


class RecordExistsError(FileExistsError):
    """Raised when a create request would produce an ambiguous duplicate."""

    def __init__(self, entity: str, value: str, current_revision: str):
        super().__init__(f"{entity.capitalize()} '{value}' already exists")
        self.entity = entity
        self.value = value
        self.current_revision = current_revision


class RecordNotFoundError(LookupError):
    """Raised when a requested board or card no longer exists."""

    def __init__(self, entity: str, record_id: str):
        super().__init__(f"Prompt {entity} '{record_id}' was not found")
        self.entity = entity
        self.record_id = record_id


def _utc_now() -> str:
    return (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def _new_id() -> str:
    return str(uuid.uuid4())


def _canonical_uuid(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    try:
        return str(uuid.UUID(value.strip()))
    except (ValueError, AttributeError):
        return None


def _text_bytes(value: str, field: str) -> bytes:
    try:
        return value.encode("utf-8")
    except UnicodeEncodeError as error:
        raise ValueError(f"{field} must be valid Unicode text") from error


def _reject_unsafe_controls(value: str, field: str, *, multiline: bool) -> None:
    allowed = {9, 10} if multiline else set()
    if any(
        (ord(character) < 32 and ord(character) not in allowed)
        or ord(character) == 127
        for character in value
    ):
        raise ValueError(f"{field} cannot contain control characters")


def _board_name(value: Any) -> str:
    if not isinstance(value, str):
        raise ValueError("board name must be text")
    _reject_unsafe_controls(value, "board name", multiline=False)
    name = " ".join(value.strip().split())
    if not name:
        raise ValueError("board name cannot be empty")
    if len(name) > MAX_BOARD_NAME_LENGTH:
        raise ValueError(
            f"board name cannot exceed {MAX_BOARD_NAME_LENGTH} characters"
        )
    if len(_text_bytes(name, "board name")) > MAX_BOARD_NAME_BYTES:
        raise ValueError("board name is too large")
    return name


def _card_title(value: Any) -> str:
    if not isinstance(value, str):
        raise ValueError("card title must be text")
    _reject_unsafe_controls(value, "card title", multiline=False)
    title = " ".join(value.strip().split())
    if len(title) > MAX_CARD_TITLE_LENGTH:
        raise ValueError(
            f"card title cannot exceed {MAX_CARD_TITLE_LENGTH} characters"
        )
    if len(_text_bytes(title, "card title")) > MAX_CARD_TITLE_BYTES:
        raise ValueError("card title is too large")
    return title


def _card_content(value: Any) -> str:
    if not isinstance(value, str):
        raise ValueError("card content must be text")
    content = value.replace("\r\n", "\n").replace("\r", "\n")
    _reject_unsafe_controls(content, "card content", multiline=True)
    if len(_text_bytes(content, "card content")) > MAX_CARD_CONTENT_BYTES:
        raise ValueError("card content is larger than the 1 MiB safety limit")
    return content


def _card_text_fields(title: Any, content: Any) -> tuple[str, str]:
    normalized_title = _card_title(title)
    normalized_content = _card_content(content)
    if not normalized_title and not normalized_content.strip():
        raise ValueError("card title and content cannot both be empty")
    return normalized_title, normalized_content


def _card_color(value: Any) -> str:
    if not isinstance(value, str) or value not in COLORS:
        raise ValueError(f"card color must be one of: {', '.join(COLORS)}")
    return value


def _card_color_mode(value: Any) -> str:
    if not isinstance(value, str) or value not in {"manual", "random"}:
        raise ValueError("color_mode must be manual or random")
    return value


def _new_card_color(board: dict[str, Any], color: Any, color_mode: Any) -> str:
    mode = _card_color_mode(color_mode)
    if mode == "manual":
        return _card_color(color)

    previous_color = board["cards"][-1]["color"] if board["cards"] else None
    choices = tuple(candidate for candidate in COLORS if candidate != previous_color)
    if not choices:
        choices = tuple(COLORS)
    return _card_color(secrets.choice(choices))


def _timestamp(value: Any, fallback: str) -> str:
    if not isinstance(value, str) or not value.strip():
        return fallback
    candidate = value.strip()
    try:
        datetime.fromisoformat(candidate.replace("Z", "+00:00"))
    except ValueError:
        return fallback
    return candidate


def _card_revision_from_values(title: str, content: str, color: str) -> str:
    digest = hashlib.sha256()
    for value in (title, content, color):
        digest.update(value.encode("utf-8"))
        digest.update(b"\0")
    return digest.hexdigest()


def _card_revision(card: dict[str, Any]) -> str:
    return _card_revision_from_values(
        card["title"], card["content"], card["color"]
    )


def _default_document() -> dict[str, Any]:
    return {"version": DOCUMENT_VERSION, "recent_board_id": None, "boards": []}


def _normalize_document(value: Any) -> dict[str, Any]:
    """Normalize safe data and repair identifiers, revisions, and recent refs."""

    if not isinstance(value, dict):
        raise ValueError("prompt board file must contain a JSON object")
    if value.get("version", DOCUMENT_VERSION) != DOCUMENT_VERSION:
        raise ValueError("unsupported prompt board file version")
    raw_boards = value.get("boards", [])
    if not isinstance(raw_boards, list):
        raise ValueError("prompt board file must contain a boards list")
    if len(raw_boards) > MAX_BOARDS:
        raise ValueError(f"prompt board library cannot exceed {MAX_BOARDS} boards")

    normalized: dict[str, Any] = {
        "version": DOCUMENT_VERSION,
        "recent_board_id": None,
        "boards": [],
    }
    used_board_ids: set[str] = set()
    global_card_ids: set[str] = set()
    now = _utc_now()

    for raw_board in raw_boards:
        if not isinstance(raw_board, dict):
            raise ValueError("each prompt board must be a JSON object")
        board_id = _canonical_uuid(raw_board.get("id"))
        if board_id is None or board_id in used_board_ids:
            board_id = _new_id()
        used_board_ids.add(board_id)

        raw_cards = raw_board.get("cards", [])
        if not isinstance(raw_cards, list):
            raise ValueError("each prompt board must contain a cards list")
        if len(raw_cards) > MAX_CARDS_PER_BOARD:
            raise ValueError(
                f"a prompt board cannot exceed {MAX_CARDS_PER_BOARD} cards"
            )

        board = {
            "id": board_id,
            "name": _board_name(raw_board.get("name")),
            "recent_card_id": None,
            "cards": [],
        }
        used_card_ids: set[str] = set()
        for raw_card in raw_cards:
            if not isinstance(raw_card, dict):
                raise ValueError("each prompt card must be a JSON object")
            card_id = _canonical_uuid(raw_card.get("id"))
            if (
                card_id is None
                or card_id in used_card_ids
                or card_id in global_card_ids
            ):
                card_id = _new_id()
            used_card_ids.add(card_id)
            global_card_ids.add(card_id)

            created_at = _timestamp(raw_card.get("created_at"), now)
            updated_at = _timestamp(raw_card.get("updated_at"), created_at)
            title, content = _card_text_fields(
                raw_card.get("title", ""), raw_card.get("content", "")
            )
            card = {
                "id": card_id,
                "title": title,
                "content": content,
                "color": _card_color(raw_card.get("color", DEFAULT_COLOR)),
                "created_at": created_at,
                "updated_at": updated_at,
            }
            card["revision"] = _card_revision(card)
            board["cards"].append(card)

        recent_card_id = _canonical_uuid(raw_board.get("recent_card_id"))
        if recent_card_id in used_card_ids:
            board["recent_card_id"] = recent_card_id
        normalized["boards"].append(board)

    recent_board_id = _canonical_uuid(value.get("recent_board_id"))
    if recent_board_id in used_board_ids:
        normalized["recent_board_id"] = recent_board_id
    return normalized


def _canonical_json(value: Any) -> bytes:
    return json.dumps(
        value,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")


def _revision_view(normalized: dict[str, Any]) -> dict[str, Any]:
    """Return the durable board content guarded by optimistic revisions.

    Recent board/card pointers are lightweight UI history. Changing only that
    history must not make an unrelated card editor stale or make rapid Use
    actions conflict with each other.
    """

    return {
        "version": normalized["version"],
        "boards": [
            {
                "id": board["id"],
                "name": board["name"],
                "cards": copy.deepcopy(board["cards"]),
            }
            for board in normalized["boards"]
        ],
    }


def _revision_digest(normalized: dict[str, Any]) -> str:
    return hashlib.sha256(_canonical_json(_revision_view(normalized))).hexdigest()


def _library_revision(document: dict[str, Any] | None = None) -> str:
    normalized = (
        _normalize_document(document) if document is not None else _read_document()
    )
    return _revision_digest(normalized)


def _atomic_write_json(path: Path, payload: Any) -> None:
    path = Path(path)
    encoded = json.dumps(
        payload,
        ensure_ascii=False,
        sort_keys=True,
        indent=2,
    ).encode("utf-8") + b"\n"
    if len(encoded) > MAX_LIBRARY_BYTES:
        raise ValueError("prompt board library is larger than the 16 MiB safety limit")

    path.parent.mkdir(parents=True, exist_ok=True)

    def warn_cleanup(temporary_path: Path, _error: OSError) -> None:
        LOGGER.warning("Could not remove temporary prompt board file %s", temporary_path)

    atomic_replace(path, encoded, on_cleanup_error=warn_cleanup)


def _atomic_write_document(document: dict[str, Any]) -> None:
    _atomic_write_json(LIBRARY_PATH, _normalize_document(document))


def _read_document() -> dict[str, Any]:
    path = Path(LIBRARY_PATH)
    try:
        if path.stat().st_size > MAX_LIBRARY_BYTES:
            raise ValueError(
                "prompt board library is larger than the 16 MiB safety limit"
            )
        raw_bytes = path.read_bytes()
    except FileNotFoundError:
        return _default_document()
    except ValueError:
        raise
    except OSError as error:
        raise ValueError(f"Could not read prompt boards: {error}") from error

    if len(raw_bytes) > MAX_LIBRARY_BYTES:
        raise ValueError("prompt board library is larger than the 16 MiB safety limit")
    try:
        raw = json.loads(raw_bytes.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ValueError(f"Could not read prompt boards: {error}") from error

    normalized = _normalize_document(raw)
    if normalized != raw:
        _atomic_write_document(normalized)
    return normalized


def _snapshot_from_document(document: dict[str, Any]) -> dict[str, Any]:
    normalized = _normalize_document(document)
    snapshot = copy.deepcopy(normalized)
    snapshot["revision"] = _revision_digest(normalized)
    return snapshot


def _library_snapshot(document: dict[str, Any] | None = None) -> dict[str, Any]:
    with _LIBRARY_LOCK:
        source = document if document is not None else _read_document()
        return _snapshot_from_document(source)


def _find_board(document: dict[str, Any], board_id: Any) -> tuple[int, dict[str, Any]]:
    canonical = _canonical_uuid(board_id)
    if canonical is None:
        raise ValueError("board_id must be a UUID")
    for index, board in enumerate(document["boards"]):
        if board["id"] == canonical:
            return index, board
    raise RecordNotFoundError("board", canonical)


def _find_card(board: dict[str, Any], card_id: Any) -> tuple[int, dict[str, Any]]:
    canonical = _canonical_uuid(card_id)
    if canonical is None:
        raise ValueError("card_id must be a UUID")
    for index, card in enumerate(board["cards"]):
        if card["id"] == canonical:
            return index, card
    raise RecordNotFoundError("card", canonical)


def _expected_revision(
    expected_revision: str | None,
    expected_library_revision: str | None = None,
) -> str | None:
    if expected_revision is not None and not isinstance(expected_revision, str):
        raise ValueError("expected_revision must be text or null")
    if expected_library_revision is not None and not isinstance(
        expected_library_revision, str
    ):
        raise ValueError("expected_library_revision must be text or null")
    if (
        expected_revision is not None
        and expected_library_revision is not None
        and expected_revision != expected_library_revision
    ):
        raise ValueError("expected revisions do not match")
    return (
        expected_revision
        if expected_revision is not None
        else expected_library_revision
    )


def _check_library_revision(
    document: dict[str, Any], expected_revision: str | None
) -> None:
    current = _library_revision(document)
    if expected_revision is not None and expected_revision != current:
        raise LibraryRevisionError(current)


def _mutation_result(
    document: dict[str, Any],
    *,
    board_id: str | None = None,
    card_id: str | None = None,
    record: dict[str, Any] | None = None,
    **extra: Any,
) -> dict[str, Any]:
    result = _snapshot_from_document(document)
    result["selected_board_id"] = board_id
    result["selected_card_id"] = card_id
    if record is not None:
        result["record"] = copy.deepcopy(record)
    result.update(extra)
    return result


def _create_board(
    name: Any,
    *,
    expected_revision: str | None = None,
    expected_library_revision: str | None = None,
) -> dict[str, Any]:
    with _LIBRARY_LOCK:
        document = _read_document()
        expected = _expected_revision(expected_revision, expected_library_revision)
        _check_library_revision(document, expected)
        if len(document["boards"]) >= MAX_BOARDS:
            raise ValueError(f"prompt board library cannot exceed {MAX_BOARDS} boards")
        normalized_name = _board_name(name)
        if any(
            board["name"].casefold() == normalized_name.casefold()
            for board in document["boards"]
        ):
            raise RecordExistsError("board", normalized_name, _library_revision(document))
        board = {
            "id": _new_id(),
            "name": normalized_name,
            "recent_card_id": None,
            "cards": [],
        }
        document["boards"].append(board)
        document["recent_board_id"] = board["id"]
        _atomic_write_document(document)
        return _mutation_result(document, board_id=board["id"], record=board)


def _rename_board(
    board_id: Any,
    name: Any,
    *,
    expected_revision: str | None = None,
    expected_library_revision: str | None = None,
) -> dict[str, Any]:
    with _LIBRARY_LOCK:
        document = _read_document()
        expected = _expected_revision(expected_revision, expected_library_revision)
        _check_library_revision(document, expected)
        _, board = _find_board(document, board_id)
        normalized_name = _board_name(name)
        if any(
            candidate["id"] != board["id"]
            and candidate["name"].casefold() == normalized_name.casefold()
            for candidate in document["boards"]
        ):
            raise RecordExistsError("board", normalized_name, _library_revision(document))
        changed = board["name"] != normalized_name
        board["name"] = normalized_name
        if document["recent_board_id"] != board["id"]:
            document["recent_board_id"] = board["id"]
            changed = True
        if changed:
            _atomic_write_document(document)
        return _mutation_result(
            document,
            board_id=board["id"],
            card_id=board["recent_card_id"],
            record=board,
        )


def _delete_board(
    board_id: Any,
    *,
    expected_revision: str | None = None,
    expected_library_revision: str | None = None,
) -> dict[str, Any]:
    with _LIBRARY_LOCK:
        document = _read_document()
        expected = _expected_revision(expected_revision, expected_library_revision)
        _check_library_revision(document, expected)
        index, removed = _find_board(document, board_id)
        document["boards"].pop(index)
        selected_board = None
        selected_card = None
        if document["boards"]:
            selected_board_record = document["boards"][
                min(index, len(document["boards"]) - 1)
            ]
            selected_board = selected_board_record["id"]
            selected_card = selected_board_record["recent_card_id"]
        document["recent_board_id"] = selected_board
        _atomic_write_document(document)
        return _mutation_result(
            document,
            board_id=selected_board,
            card_id=selected_card,
            deleted_board_id=removed["id"],
        )


def _new_card_record(title: Any, content: Any, color: Any) -> dict[str, Any]:
    timestamp = _utc_now()
    normalized_title, normalized_content = _card_text_fields(title, content)
    card = {
        "id": _new_id(),
        "title": normalized_title,
        "content": normalized_content,
        "color": _card_color(color),
        "created_at": timestamp,
        "updated_at": timestamp,
    }
    card["revision"] = _card_revision(card)
    return card


def _create_card(
    board_id: Any,
    title: Any,
    content: Any,
    color: Any = DEFAULT_COLOR,
    *,
    color_mode: Any = "manual",
    expected_revision: str | None = None,
    expected_library_revision: str | None = None,
) -> dict[str, Any]:
    with _LIBRARY_LOCK:
        document = _read_document()
        expected = _expected_revision(expected_revision, expected_library_revision)
        _check_library_revision(document, expected)
        _, board = _find_board(document, board_id)
        if len(board["cards"]) >= MAX_CARDS_PER_BOARD:
            raise ValueError(
                f"a prompt board cannot exceed {MAX_CARDS_PER_BOARD} cards"
            )
        selected_color = _new_card_color(board, color, color_mode)
        card = _new_card_record(title, content, selected_color)
        board["cards"].append(card)
        board["recent_card_id"] = card["id"]
        document["recent_board_id"] = board["id"]
        _atomic_write_document(document)
        return _mutation_result(
            document,
            board_id=board["id"],
            card_id=card["id"],
            record=card,
        )


def _update_card(
    board_id: Any,
    card_id: Any,
    title: Any,
    content: Any,
    color: Any,
    *,
    expected_revision: str | None = None,
    expected_library_revision: str | None = None,
    expected_card_revision: str | None = None,
) -> dict[str, Any]:
    with _LIBRARY_LOCK:
        document = _read_document()
        expected = _expected_revision(expected_revision, expected_library_revision)
        _check_library_revision(document, expected)
        _, board = _find_board(document, board_id)
        _, card = _find_card(board, card_id)
        if expected_card_revision is not None:
            if not isinstance(expected_card_revision, str):
                raise ValueError("expected_card_revision must be text or null")
            if expected_card_revision != card["revision"]:
                raise CardRevisionError(card["id"], card["revision"])

        normalized_title, normalized_content = _card_text_fields(title, content)
        replacement = {
            "title": normalized_title,
            "content": normalized_content,
            "color": _card_color(color),
        }
        changed = any(card[key] != replacement[key] for key in replacement)
        card.update(replacement)
        if changed:
            card["updated_at"] = _utc_now()
            card["revision"] = _card_revision(card)
        if board["recent_card_id"] != card["id"]:
            board["recent_card_id"] = card["id"]
            changed = True
        if document["recent_board_id"] != board["id"]:
            document["recent_board_id"] = board["id"]
            changed = True
        if changed:
            _atomic_write_document(document)
        return _mutation_result(
            document,
            board_id=board["id"],
            card_id=card["id"],
            record=card,
        )


def _copy_title(title: str) -> str:
    if not title:
        return ""
    suffix = " copy"
    available = max(1, MAX_CARD_TITLE_LENGTH - len(suffix))
    return f"{title[:available].rstrip()}{suffix}"


def _duplicate_card(
    board_id: Any,
    card_id: Any,
    *,
    title: Any = None,
    content: Any = None,
    color: Any = None,
    expected_revision: str | None = None,
    expected_library_revision: str | None = None,
) -> dict[str, Any]:
    with _LIBRARY_LOCK:
        document = _read_document()
        expected = _expected_revision(expected_revision, expected_library_revision)
        _check_library_revision(document, expected)
        _, board = _find_board(document, board_id)
        _, source = _find_card(board, card_id)
        if len(board["cards"]) >= MAX_CARDS_PER_BOARD:
            raise ValueError(
                f"a prompt board cannot exceed {MAX_CARDS_PER_BOARD} cards"
            )
        selected_color = source["color"] if color is None else _card_color(color)
        card = _new_card_record(
            _copy_title(source["title"]) if title is None else title,
            source["content"] if content is None else content,
            selected_color,
        )
        source_index, _ = _find_card(board, source["id"])
        board["cards"].insert(source_index + 1, card)
        board["recent_card_id"] = card["id"]
        document["recent_board_id"] = board["id"]
        _atomic_write_document(document)
        return _mutation_result(
            document,
            board_id=board["id"],
            card_id=card["id"],
            record=card,
            duplicated_from_card_id=source["id"],
        )


def _delete_card(
    board_id: Any,
    card_id: Any,
    *,
    expected_revision: str | None = None,
    expected_library_revision: str | None = None,
    expected_card_revision: str | None = None,
) -> dict[str, Any]:
    with _LIBRARY_LOCK:
        document = _read_document()
        expected = _expected_revision(expected_revision, expected_library_revision)
        _check_library_revision(document, expected)
        _, board = _find_board(document, board_id)
        index, removed = _find_card(board, card_id)
        if expected_card_revision is not None:
            if not isinstance(expected_card_revision, str):
                raise ValueError("expected_card_revision must be text or null")
            if expected_card_revision != removed["revision"]:
                raise CardRevisionError(removed["id"], removed["revision"])
        board["cards"].pop(index)
        selected_card = None
        if board["cards"]:
            selected_card = board["cards"][min(index, len(board["cards"]) - 1)]["id"]
        board["recent_card_id"] = selected_card
        document["recent_board_id"] = board["id"]
        _atomic_write_document(document)
        return _mutation_result(
            document,
            board_id=board["id"],
            card_id=selected_card,
            deleted_card_id=removed["id"],
        )


def _move_card(
    source_board_id: Any,
    card_id: Any,
    target_board_id: Any,
    *,
    expected_revision: str | None = None,
    expected_library_revision: str | None = None,
    expected_card_revision: str | None = None,
) -> dict[str, Any]:
    with _LIBRARY_LOCK:
        document = _read_document()
        expected = _expected_revision(expected_revision, expected_library_revision)
        _check_library_revision(document, expected)
        _, source_board = _find_board(document, source_board_id)
        _, target_board = _find_board(document, target_board_id)
        if source_board["id"] == target_board["id"]:
            raise ValueError("source and target boards must be different")

        source_index, card = _find_card(source_board, card_id)
        if expected_card_revision is not None:
            if not isinstance(expected_card_revision, str):
                raise ValueError("expected_card_revision must be text or null")
            if expected_card_revision != card["revision"]:
                raise CardRevisionError(card["id"], card["revision"])
        if len(target_board["cards"]) >= MAX_CARDS_PER_BOARD:
            raise ValueError(
                f"a prompt board cannot exceed {MAX_CARDS_PER_BOARD} cards"
            )

        moved_card = source_board["cards"].pop(source_index)
        if source_board["recent_card_id"] == moved_card["id"]:
            source_recent = None
            if source_board["cards"]:
                source_recent = source_board["cards"][
                    min(source_index, len(source_board["cards"]) - 1)
                ]["id"]
            source_board["recent_card_id"] = source_recent

        target_board["cards"].append(moved_card)
        target_board["recent_card_id"] = moved_card["id"]
        document["recent_board_id"] = target_board["id"]
        _atomic_write_document(document)
        return _mutation_result(
            document,
            board_id=target_board["id"],
            card_id=moved_card["id"],
            record=moved_card,
            source_board_id=source_board["id"],
            target_board_id=target_board["id"],
            moved_card_id=moved_card["id"],
        )


def _set_recent(
    board_id: Any,
    card_id: Any = None,
    *,
    expected_revision: str | None = None,
    expected_library_revision: str | None = None,
) -> dict[str, Any]:
    with _LIBRARY_LOCK:
        document = _read_document()
        expected = _expected_revision(expected_revision, expected_library_revision)
        _check_library_revision(document, expected)
        _, board = _find_board(document, board_id)
        selected_card = None
        if card_id not in (None, ""):
            _, card = _find_card(board, card_id)
            selected_card = card["id"]
        changed = document["recent_board_id"] != board["id"]
        if board["recent_card_id"] != selected_card:
            board["recent_card_id"] = selected_card
            changed = True
        document["recent_board_id"] = board["id"]
        if changed:
            _atomic_write_document(document)
        return _mutation_result(
            document,
            board_id=board["id"],
            card_id=selected_card,
        )


def _read_card_record(board_id: Any, card_id: Any) -> dict[str, Any]:
    with _LIBRARY_LOCK:
        document = _read_document()
        _, board = _find_board(document, board_id)
        _, card = _find_card(board, card_id)
        return {
            "board_id": board["id"],
            "board_name": board["name"],
            **copy.deepcopy(card),
        }


def _resolve_active_card(
    board_id: Any, card_id: Any, card_revision: Any
) -> tuple[dict[str, Any], dict[str, Any]]:
    if not isinstance(board_id, str) or not board_id.strip():
        raise ValueError(
            "Prompt Card Library has no board selected. Open it and choose Use on a card."
        )
    if not isinstance(card_id, str) or not card_id.strip():
        raise ValueError(
            "Prompt Card Library has no active card. Open it and choose Use on a card."
        )
    if not isinstance(card_revision, str):
        raise ValueError("card_revision must be text")
    try:
        document = _read_document()
        _, board = _find_board(document, board_id)
    except RecordNotFoundError as error:
        raise ValueError(
            "The saved prompt board is missing. Select the intended board and card again."
        ) from error
    try:
        _, card = _find_card(board, card_id)
    except RecordNotFoundError as error:
        raise ValueError(
            "The active prompt card is missing. Select a saved card again; "
            "Prompt Card Library will not substitute another card automatically."
        ) from error
    if card_revision != card["revision"]:
        card_label = card["title"] or " ".join(card["content"].split())[:56]
        card_label = card_label or "Content-only card"
        raise ValueError(
            f"Prompt card '{card_label}' changed after this workflow selected it. "
            "Review the card and choose Use again; Prompt Card Library will not "
            "silently output the changed text."
        )
    return board, card


_request_json = request_json_object


def _error_payload(error: Exception, code: str) -> dict[str, Any]:
    message = str(error)
    payload: dict[str, Any] = {"error": message, "message": message, "code": code}
    for attribute in (
        "current_revision",
        "current_card_revision",
        "entity",
        "record_id",
        "card_id",
        "value",
    ):
        value = getattr(error, attribute, None)
        if value is not None:
            payload[attribute] = value
    return payload


def _request_expected_revision(payload: dict[str, Any]) -> str | None:
    value = payload.get("expected_revision")
    if value is not None and not isinstance(value, str):
        raise ValueError("expected_revision must be text or null")
    return value


async def _route_library(_request):
    try:
        return web.json_response(await asyncio.to_thread(_library_snapshot))
    except ValueError as error:
        return web.json_response(_error_payload(error, "invalid_library"), status=500)


async def _route_card(request):
    try:
        board_id = request.rel_url.query.get("board_id")
        card_id = request.rel_url.query.get("card_id")
        record = await asyncio.to_thread(_read_card_record, board_id, card_id)
        return web.json_response(record)
    except RecordNotFoundError as error:
        return web.json_response(_error_payload(error, "not_found"), status=404)
    except ValueError as error:
        return web.json_response(_error_payload(error, "invalid_request"), status=400)


async def _route_board_save(request):
    try:
        payload = await _request_json(request)
        expected = _request_expected_revision(payload)
        board_id = payload.get("board_id")
        if board_id in (None, ""):
            result = await asyncio.to_thread(
                _create_board, payload.get("name"), expected_revision=expected
            )
            status = 201
        else:
            result = await asyncio.to_thread(
                _rename_board,
                board_id,
                payload.get("name"),
                expected_revision=expected,
            )
            status = 200
        return web.json_response(result, status=status)
    except RecordExistsError as error:
        return web.json_response(_error_payload(error, "already_exists"), status=409)
    except LibraryRevisionError as error:
        return web.json_response(_error_payload(error, "stale_revision"), status=409)
    except RecordNotFoundError as error:
        return web.json_response(_error_payload(error, "not_found"), status=404)
    except ValueError as error:
        return web.json_response(_error_payload(error, "invalid_request"), status=400)


async def _route_board_delete(request):
    try:
        payload = await _request_json(request)
        result = await asyncio.to_thread(
            _delete_board,
            payload.get("board_id"),
            expected_revision=_request_expected_revision(payload),
        )
        return web.json_response(result)
    except LibraryRevisionError as error:
        return web.json_response(_error_payload(error, "stale_revision"), status=409)
    except RecordNotFoundError as error:
        return web.json_response(_error_payload(error, "not_found"), status=404)
    except ValueError as error:
        return web.json_response(_error_payload(error, "invalid_request"), status=400)


async def _route_card_save(request):
    try:
        payload = await _request_json(request)
        expected = _request_expected_revision(payload)
        action = payload.get("action")
        if action is not None and action not in {"create", "update", "duplicate"}:
            raise ValueError("action must be create, update, duplicate, or omitted")
        duplicate_source = payload.get(
            "source_card_id", payload.get("duplicate_from_card_id")
        )
        card_id = payload.get("card_id")
        if action == "create" and (
            card_id not in (None, "") or duplicate_source not in (None, "")
        ):
            raise ValueError("create action cannot include an existing card ID")
        if action == "update":
            if card_id in (None, ""):
                raise ValueError("update action requires card_id")
            if duplicate_source not in (None, ""):
                raise ValueError("update action cannot include a duplicate source")
        if action == "duplicate" and duplicate_source in (None, ""):
            duplicate_source = card_id
        if action == "duplicate" and duplicate_source in (None, ""):
            raise ValueError("duplicate action requires a source card ID")

        if duplicate_source not in (None, ""):
            result = await asyncio.to_thread(
                _duplicate_card,
                payload.get("board_id"),
                duplicate_source,
                title=payload.get("title"),
                content=payload.get("content"),
                color=payload.get("color"),
                expected_revision=expected,
            )
            status = 201
        elif card_id in (None, ""):
            result = await asyncio.to_thread(
                _create_card,
                payload.get("board_id"),
                payload.get("title"),
                payload.get("content", ""),
                payload.get("color", DEFAULT_COLOR),
                color_mode=payload.get("color_mode", "manual"),
                expected_revision=expected,
            )
            status = 201
        else:
            result = await asyncio.to_thread(
                _update_card,
                payload.get("board_id"),
                card_id,
                payload.get("title"),
                payload.get("content", ""),
                payload.get("color", DEFAULT_COLOR),
                expected_revision=expected,
                expected_card_revision=payload.get("expected_card_revision"),
            )
            status = 200
        return web.json_response(result, status=status)
    except (LibraryRevisionError, CardRevisionError) as error:
        return web.json_response(_error_payload(error, "stale_revision"), status=409)
    except RecordNotFoundError as error:
        return web.json_response(_error_payload(error, "not_found"), status=404)
    except ValueError as error:
        return web.json_response(_error_payload(error, "invalid_request"), status=400)


async def _route_card_move(request):
    try:
        payload = await _request_json(request)
        result = await asyncio.to_thread(
            _move_card,
            payload.get("source_board_id"),
            payload.get("card_id"),
            payload.get("target_board_id"),
            expected_revision=_request_expected_revision(payload),
            expected_card_revision=payload.get("expected_card_revision"),
        )
        return web.json_response(result)
    except (LibraryRevisionError, CardRevisionError) as error:
        return web.json_response(_error_payload(error, "stale_revision"), status=409)
    except RecordNotFoundError as error:
        return web.json_response(_error_payload(error, "not_found"), status=404)
    except ValueError as error:
        return web.json_response(_error_payload(error, "invalid_request"), status=400)


async def _route_card_delete(request):
    try:
        payload = await _request_json(request)
        result = await asyncio.to_thread(
            _delete_card,
            payload.get("board_id"),
            payload.get("card_id"),
            expected_revision=_request_expected_revision(payload),
            expected_card_revision=payload.get("expected_card_revision"),
        )
        return web.json_response(result)
    except (LibraryRevisionError, CardRevisionError) as error:
        return web.json_response(_error_payload(error, "stale_revision"), status=409)
    except RecordNotFoundError as error:
        return web.json_response(_error_payload(error, "not_found"), status=404)
    except ValueError as error:
        return web.json_response(_error_payload(error, "invalid_request"), status=400)


async def _route_recent(request):
    try:
        payload = await _request_json(request)
        result = await asyncio.to_thread(
            _set_recent,
            payload.get("board_id"),
            payload.get("card_id"),
            expected_revision=_request_expected_revision(payload),
        )
        return web.json_response(result)
    except LibraryRevisionError as error:
        return web.json_response(_error_payload(error, "stale_revision"), status=409)
    except RecordNotFoundError as error:
        return web.json_response(_error_payload(error, "not_found"), status=404)
    except ValueError as error:
        return web.json_response(_error_payload(error, "invalid_request"), status=400)


def _register_routes() -> bool:
    try:
        from aiohttp import web as aiohttp_web
        from server import PromptServer
    except ImportError:
        return False

    server = getattr(PromptServer, "instance", None)
    routes = getattr(server, "routes", None) if server is not None else None
    if routes is None:
        return False

    marker = "_anythingwhatiwant_prompt_card_library_routes_v1"
    if getattr(server, marker, False):
        return True

    global web
    web = aiohttp_web
    routes.get(API_BASE)(_route_library)
    routes.get(f"{API_BASE}/card")(_route_card)
    routes.post(f"{API_BASE}/board/save")(_route_board_save)
    routes.post(f"{API_BASE}/board/delete")(_route_board_delete)
    routes.post(f"{API_BASE}/card/save")(_route_card_save)
    routes.post(f"{API_BASE}/card/move")(_route_card_move)
    routes.post(f"{API_BASE}/card/delete")(_route_card_delete)
    routes.post(f"{API_BASE}/recent")(_route_recent)
    setattr(server, marker, True)
    return True


_register_routes()

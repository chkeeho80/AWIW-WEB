"""Native ComfyUI V3 node for Prompt Card Library."""

from __future__ import annotations

import hashlib
from typing import Any

if __package__ == "nodes":
    from features.PromptCardLibrary import _library_snapshot, _resolve_active_card
else:
    from ..features.PromptCardLibrary import _library_snapshot, _resolve_active_card


NODE_ID = "Anythingwhatiwant_PromptCardLibrary"
DISPLAY_NAME = "Prompt Card Library"
EMPTY_CARD_OPTION = "(no prompt cards found)"


def _card_label(board: dict[str, Any], card: dict[str, Any]) -> str:
    """Return a compact label without copying card content into schema metadata."""

    board_name = str(board.get("name") or "Prompt board")
    title = str(card.get("title") or "").strip()
    identity = str(card.get("id") or "")
    card_name = title or f"Content-only card · {identity[:8]}"
    return f"{board_name} / {card_name}"


def _default_snapshot() -> dict[str, Any]:
    """Return all card identities plus one concrete default card reference."""

    library = _library_snapshot()
    boards = library.get("boards", [])
    records: list[dict[str, str]] = []
    indexed_cards: dict[str, tuple[dict[str, Any], dict[str, Any]]] = {}

    for board in boards:
        board_id = str(board.get("id") or "")
        for card in board.get("cards", []):
            card_id = str(card.get("id") or "")
            if not board_id or not card_id:
                continue
            records.append(
                {
                    "id": card_id,
                    "board_id": board_id,
                    "label": _card_label(board, card),
                }
            )
            indexed_cards[card_id] = (board, card)

    if not records:
        return {
            "options": [EMPTY_CARD_OPTION],
            "card_options": [],
            "card_id": EMPTY_CARD_OPTION,
            "board_id": "",
            "card_revision": "",
        }

    selected: tuple[dict[str, Any], dict[str, Any]] | None = None
    recent_board_id = library.get("recent_board_id")
    recent_board = next(
        (board for board in boards if board.get("id") == recent_board_id),
        None,
    )
    if recent_board is not None:
        recent_card_id = recent_board.get("recent_card_id")
        selected_card = next(
            (
                card
                for card in recent_board.get("cards", [])
                if card.get("id") == recent_card_id
            ),
            None,
        )
        if selected_card is None:
            selected_card = next(iter(recent_board.get("cards", [])), None)
        if selected_card is not None:
            selected = (recent_board, selected_card)

    if selected is None:
        selected = indexed_cards[records[0]["id"]]

    selected_board, selected_card = selected
    return {
        "options": [record["id"] for record in records],
        "card_options": records,
        "card_id": selected_card["id"],
        "board_id": selected_board["id"],
        "card_revision": selected_card["revision"],
    }


def _validate_reference(**kwargs: Any) -> bool | str:
    try:
        _resolve_active_card(
            kwargs.get("board_id"),
            kwargs.get("card_id"),
            kwargs.get("card_revision"),
        )
    except ValueError as error:
        return str(error)
    return True


def _fingerprint_active_card(
    board_id: Any,
    card_id: Any,
    card_revision: Any,
) -> str:
    try:
        _, card = _resolve_active_card(board_id, card_id, card_revision)
    except ValueError as error:
        return f"error:{error}"
    digest = hashlib.sha256()
    digest.update(str(board_id).encode("utf-8"))
    digest.update(b"\0")
    digest.update(str(card_id).encode("utf-8"))
    digest.update(b"\0")
    digest.update(card["revision"].encode("ascii"))
    digest.update(b"\0")
    digest.update(card["content"].encode("utf-8"))
    return digest.hexdigest()


def create_prompt_card_library(api: Any) -> type:
    """Create the direct ``io.ComfyNode`` class for the loaded V3 API."""

    io = api.io

    class PromptCardLibrary(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "PromptCardLibrary"

        @classmethod
        def define_schema(cls):
            snapshot = _default_snapshot()
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Text",
                description=(
                    "Prompt Card Library. The workflow "
                    "stores an exact live card reference and refuses changed, "
                    "moved, or deleted cards until they are selected again."
                ),
                inputs=[
                    io.String.Input(
                        "board_id",
                        display_name="Source board",
                        default=snapshot["board_id"],
                        socketless=True,
                        advanced=True,
                    ),
                    io.Combo.Input(
                        "card_id",
                        display_name="Prompt card",
                        options=snapshot["options"],
                        default=snapshot["card_id"],
                        socketless=True,
                        tooltip=(
                            "Select a saved card identity. Its board and revision "
                            "are serialized so execution can verify the live card."
                        ),
                        extra_dict={
                            "awiw_card_options": snapshot["card_options"],
                        },
                    ),
                    io.String.Input(
                        "card_revision",
                        display_name="Source revision",
                        default=snapshot["card_revision"],
                        socketless=True,
                        advanced=True,
                    ),
                ],
                outputs=[io.String.Output("text")],
            )

        @classmethod
        def validate_inputs(cls, **kwargs):
            # **kwargs bypasses stale schema-time Combo membership validation;
            # the exact reference is still validated against the live library.
            return _validate_reference(**kwargs)

        @classmethod
        def fingerprint_inputs(
            cls,
            board_id=None,
            card_id=None,
            card_revision=None,
            **_kwargs,
        ):
            return _fingerprint_active_card(
                board_id,
                card_id,
                card_revision,
            )

        @classmethod
        def execute(cls, board_id, card_id, card_revision):
            _, card = _resolve_active_card(board_id, card_id, card_revision)
            return io.NodeOutput(card["content"])

    PromptCardLibrary.__name__ = "PromptCardLibrary"
    PromptCardLibrary.__qualname__ = "PromptCardLibrary"
    return PromptCardLibrary


__all__ = [
    "EMPTY_CARD_OPTION",
    "DISPLAY_NAME",
    "NODE_ID",
    "create_prompt_card_library",
]

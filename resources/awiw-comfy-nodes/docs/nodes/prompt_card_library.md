# Prompt Card Library

`Prompt Card Library` is a compact, local card library for reusable prompts, copied
metadata, experiments, and prompt variations. Cards can be grouped into named
boards, colored, moved, duplicated, edited, searched by the frontend, and
explicitly made active. The active card is returned through one `STRING`
output named `text`.

## How it behaves

- A board contains plain-text cards. Titles are optional; a content-only card
  shows its saved text directly on the paper card.
- Card colors are `sand`, `rose`, `sage`, `sky`, `violet`, or `slate`.
- **Auto paper** applies only when a new card is saved. It chooses from those
  six tones while excluding the last card's tone, then stores the chosen real
  color on the card. Existing cards never change color merely because Auto is
  enabled, and choosing a manual swatch turns Auto off.
- A saved card can be moved atomically to another board. Its ID, text, color,
  timestamps, and card revision are preserved; unsaved drafts must be saved or
  discarded before moving.
- A newly added node initializes its active output from the most recently used
  card (or the first available card when no recent choice exists).
- Browsing a card is separate from choosing it for output. Use the frontend's
  **Use** action to change the active card after that initial selection.
- New cards start in title-off mode. Enable **Title** when a named card is more
  useful; existing named cards reopen with title editing enabled.
- The selected board/card IDs and the selected card revision are the only
  references stored in the workflow.
- The full card library is global and local to the current ComfyUI user data
  directory, so every workflow can reuse the same boards.
- The panel is vertically resizable; the card list and editor scroll within
  the available height, and closing **Configure** restores the prior height.

The library file is normally stored at:

```text
<ComfyUI user directory>/Anythingwhatiwant/PromptCardLibrary/prompt_boards.json
```

When ComfyUI's `folder_paths` module is unavailable, such as in a standalone
test host, the module falls back to
`features/PromptCardLibrary/data/prompt_boards.json`.
Writes use a temporary file and `os.replace` so an interrupted save cannot
partially overwrite the existing library.

## Missing and changed cards

Prompt Card Library deliberately does not substitute a different card when the
saved board or card reference is missing. Queue validation instead reports that
the selection must be reviewed again.

The workflow also stores a revision derived from the active card's title,
content, and color. If that saved card is edited later, an older workflow will
report that its card changed and will not silently output the newer text. Open
the node, review the card, and choose **Use** again to accept the new revision.

This keeps an old workflow from unexpectedly receiving unrelated text simply
because a card was deleted, replaced, or edited in the shared library.

Moving an active card follows the same safety rule. The workflow's old board
reference becomes missing instead of silently following the card. Browse the
destination board, review the moved card, and choose **Use** again to activate
it from its new location.

## Workflow and image metadata

The board library is not embedded into workflows. Consequently,
`Generation Archive` also does not embed every board or unused card into
PNG/WebP workflow metadata. Only the active board ID, active card ID, and its
revision travel with the workflow.

This avoids leaking a private scratch library into shared images and prevents a
large board collection from bloating every saved file. A workflow opened on a
different ComfyUI installation therefore needs the referenced local board/card
to exist there; otherwise the node shows the explicit missing state described
above.

## HTTP API

The DOM frontend uses the local ComfyUI server under:

```text
/anythingwhatiwant/prompt-boards
```

Available routes are:

- `GET /anythingwhatiwant/prompt-boards`
- `GET /anythingwhatiwant/prompt-boards/card?board_id=...&card_id=...`
- `POST /anythingwhatiwant/prompt-boards/board/save`
- `POST /anythingwhatiwant/prompt-boards/board/delete`
- `POST /anythingwhatiwant/prompt-boards/card/save`
- `POST /anythingwhatiwant/prompt-boards/card/move`
- `POST /anythingwhatiwant/prompt-boards/card/delete`
- `POST /anythingwhatiwant/prompt-boards/recent`

Mutation requests may provide the latest snapshot's `revision` as
`expected_revision`. A stale revision receives HTTP `409`, allowing the editor
to refresh instead of overwriting a newer change.

That revision guards board structure and saved card content. Updating only the
most-recently-used board/card pointers does not advance it, so choosing a card
in one node cannot make an unrelated card editor stale.

## Safety limits

Card content is UTF-8 plain text and is limited to 1 MiB per card. The complete
library is limited to 16 MiB, 128 boards, and 2,000 cards per board. Names and
titles reject unsafe control characters. Data is serialized as deterministic,
versioned JSON with stable UUIDs for boards and cards.

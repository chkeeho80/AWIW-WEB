# Prompts: Desktop behavior mapped to a local web workspace

Implemented 2026-09-22. Desktop was read as product reference only; its QML shell,
transport/session machinery, work priorities and repository rules are not dependencies.

## Reference trace

| Actual Desktop source | Behavior read | WEB implementation |
| --- | --- | --- |
| `src/awiw_desktop/core/prompt_compose.py:390–560` | Natural preserves one exact input block; Tags splits only safe top-level commas; quoted, escaped, weighted and LoRA syntax is protected; malformed syntax remains opaque. | `src/prompts-core.js` parser retains exact boundaries, diagnoses empty segments/ambiguous syntax, and preserves all source text. |
| `core/prompt_compose.py:563–628,1338,1549–1726,2073–2281` | Enabled output, selected-unit output, material insertion with source snapshots, edit/move/delete/toggle, explicit separator cleanup, undo/redo. | Ordered blocks/tags, source and unit editors, selection actions, drag or button reorder, enable/disable, selected copying/library saving, explicit cleanup confirmation, 60-step in-session undo/redo. |
| `core/prompt_compose.py:2309–2378` | Natural/Tags variants are separate; first conversion can copy as an intact block instead of guessing syntax. | Both variants persist in the local database. First format switch copies active output intact; Tags offers explicit Parse tags from source. |
| `core/prompt_library.py:29–73,160–218,554` | Durable exact reusable text, format identity, bounded collection, revision conflicts, create/edit/delete. | SQLite revision-protected library; text remains exact; title/tag/favorite search; preview, insert at either edge, explicit draft replacement, edit/delete/import/export. Incompatible insertion asks the user to switch format or replace rather than silently interpret text. |
| `core/prompt_resources.py` and `assets/prompt_styles_v1.json` | Complete bounded authored style catalog with Natural and Tags fragments. | All 286 entries and their 286 existing preview WebPs, not the previous eight samples. Eight browse groups follow the authored catalog's section boundaries; this grouping is WEB presentation. |
| `core/prompt_color_weather_resources.py`, `assets/prompt_color_weather_v1.json` | 12 Color Weather resources, each with Hint/Blend/Theme and Natural/Tags fragments. | All resources and strength choices; preview before insertion, target channel and insertion edge, favorites. |
| `qml/PromptComposePage.qml:1100–1160`, `qml/PromptTagChipBoard.qml:193–457`, `qml/PromptLibraryPopup.qml:166–180`, `qml/PromptHandoffBar.qml` | Select/copy/save blocks, include deliberately selected disabled text, reordering, imported image source reference. | Selection includes exactly selected text even if disabled. Inserted library text begins enabled. Gallery/model handoff keeps source text and does not modify images or assets. |

Desktop has material provenance names `scratch` and `saved`, but current Desktop
has no separate durable Scratch/Saved domain services. Existing WEB prototype
boards and saved prompts were therefore retained and made real rather than
described as a literal Desktop port. Similarly, the previous fabricated six-item
scene-category randomizer was removed: it was not backed by the current Desktop
authoring domain. Numeric tag-weight buttons are a WEB convenience preserving
existing attention syntax; LoRA references and nested expressions are not rewritten.

## Working product behavior

- Compose: positive and negative channels; exact source, blocks/tags, enabled
  output, stable unit identities, source snapshots, explicit replacement,
  independent authoring variants, copy channels/both, save output or selected
  blocks to Library, save complete prompt snapshots, undo/redo and keyboard save.
- Styles and Color Weather: full local catalogs, actual previews, groups/search,
  favorites, intensity, target channel, insertion edge and preview dialog.
- Prompt Library: persistent reusable phrases with format, tags and favorites;
  search, preview, create/edit/delete, insert or replace.
- Scratch: persistent named boards and cards, color, tags, favorite, move card
  between boards, rename/delete board with confirmation; insert/replace a draft.
- Saved: complete prompt snapshots including both channels, both format
  variants, disabled units and provenance. Search/favorite/tag/edit/open/delete.
  Editing a title or tags without changing output preserves all hidden units.
- Import/export: portable complete AWIW JSON; also accepts Desktop Prompt
  Library's `{schema_version:1, items:[...]}`. Imports merge; identifier collisions
  keep both records. Existing active draft stays active; imported draft is kept
  as a Saved item if needed. A malformed document never partially imports.
- English default; Korean labels; authored catalog text and user text are not
  automatically translated. Responsive layout and native accessible dialogs.

## Storage and integration

`createPromptsService({dataDir})` opens `prompts.sqlite3` in the selected local
data directory. SQLite WAL stores a revisioned complete bounded document and
import receipts. Public API:

| Method/path | Contract |
| --- | --- |
| GET `/api/prompts/state` | `{revision,state}` |
| PUT `/api/prompts/state` | body `{revision,state}`; atomic compare-and-update; stale revision is 409 |
| GET `/api/prompts/catalog` | `{styles,colors}` |
| GET `/api/prompts/export` | complete portable JSON |
| POST `/api/prompts/import` | body `{document,token?}`; atomic merge plus idempotency receipt |

`handle({method,path,query,body})` returns `{data}`; outside its namespace it
returns null. Failures use `statusCode`. The root server enforces loopback,
Origin and request-body restrictions. Catalog assets are local in
`public/prompts`; runtime never depends on the Desktop checkout.

The browser autosaves through the backend and maintains a recovery copy until
the server acknowledges it. Concurrent browser writes fail rather than
overwrite. Recovery can be exported or merged into the current collection.
Collection size is bounded at 10 MiB; one prompt text at 262,144 characters;
Library/Saved collections at 2,000 each and Scratch cards at 5,000 total.

Existing `awiw.prototype.v2.prompt.*` and `awiw.prototype.prompt` localStorage
data is migrated exactly once using a content-derived import receipt. The old
keys are never erased. New installations begin with an empty Inbox rather than
invented sample user content. The browser remains a recovery cache; SQLite is
the durable source. Importing data never writes source model/image files.

## Verification and limits

`node --test tests/prompts*.test.mjs`: 9 passing tests covering exact parsing,
malformed syntax, escaped commas/quotes, enabled versus selected output,
reordering/cleanup, material snapshots, separate format variants, weight safety,
SQLite restart, stale-write rejection, atomic validation, browser migration,
conflicting IDs, idempotency, Desktop import, export, and complete catalog counts.

Runtime browser QA is performed by the root task against an isolated data
directory. No real user's prompt content is created as test data.

Intentional boundaries: no AI assistant, automatic generation engine commands,
cloud sync, or separate category generator has been invented. Undo/redo history
is session-local; draft, variants, enabled states and saved snapshots survive
restart. Full source replacement across multiple Natural blocks can rebuild
block boundaries; edits within an existing block preserve adjacent blocks and
their disabled/source states. Advanced Desktop command replay IDs and QML
window/pane docking were replaced by simpler browser-local authoring and a
single revisioned persistence API.

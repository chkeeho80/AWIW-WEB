# Composer work tabs

Composer now uses one common work row: New/Open on the left, named work tabs, Rename/Duplicate tools, and separate icon-and-text authoring modes on the right. Image Create/Edit and Video Create/Arrange remain distinct from work documents. Save appears in the common bottom execution dock. Closing a tab retains its saved work and generated assets.

Prompt retains its existing draft/Final/material and saved Prompt asset mechanisms. Video retains its project store, scenes, source revisions, imported clips, audio, and timeline. The permanent Video project sidebar is replaced by tabs and an Open dialog. Prompt can retain 127 parked drafts plus the current draft.

Image, Music, and Radio keep their existing singleton draft as the first work. Subsequent named works restore independent authoring snapshots. Image Edit saves source/reference/candidate IDs, instructions, settings, and the current PNG mask. Media binaries and generation graphs remain in their existing stores. New and duplicated works do not adopt another work's generation or AI request. Unresolved submissions block work changes until recovery, without automatically submitting again.

## AWIW storage API

- `GET /api/composer/works/{image|music|radio}` returns `{revision,state}`.
- `PUT` on the same route accepts `{revision,state}` with `X-AWIW-Request: 1`. State contains `items`, `openIds`, and `activeId`; each item contains `id`, `title`, `snapshot`, and `updatedAt`.
- Collections support 128 retained works and 16 open tabs per domain, within 32 MiB. Atomic commits acknowledge successful writes. A stale revision returns 409 and preserves the browser's pending draft instead of overwriting another window.
- Collections are stored in `composer-works.json` in the configured application data directory. The browser cache supports recovery, while the backend store survives browser-cache removal and server restart.
- `POST /api/comfy/environments/:env/video/projects/:id/duplicate` accepts `{revision,name?}` and returns a new project. It remaps editing IDs and continuation links, keeps immutable source/output references, and clears runs/exports. It does not copy media files or start generation.

These are AWIW work-management endpoints. They do not connect unrelated AWIW features to a Comfy MCP server.

## Verification

The affected Composer, native project, Prompt, server lifecycle, and shared-control regression run passed 557 tests. After final shared-session fixes, Image/Music/Radio adapter checks passed 279 tests and focused session/storage checks passed 14 tests. Additional cases cover clean Save followed by editing, input during asynchronous restoration, stale loads after navigation, tab closure at capacity, conflicting saves, source/mask restoration, and per-work output isolation.

Actual 1920 × 1080 browser checks confirmed five common work rows, Image and Video modes on the right, bottom Save placement, preserved Video projects through Open/close/reload, and Image work restoration after server restart. Screenshots are in `docs/screenshots/composer-work-tabs-2026-10-04/`. No generation or model downloads were performed for this change.

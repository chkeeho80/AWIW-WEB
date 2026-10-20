# Video saved works across browsers — 2026-10-17

## Reproduced problem

Both the in-app browser and the user's existing Chrome tab were connected to `http://127.0.0.1:4173/#composer/video`, served by the normal managed AWIW process. This was not a separate development frontend.

The user's manually saved `AWIW_Video_00001_ · New video` (`9d5107a0-503e-4d5b-a769-5973eb34f84a`) was persisted on the server. Nevertheless, the in-app Open saved work dialog showed it while the external browser dialog showed **No saved projects yet** and a Deleted works count of 30.

The picker used `/environments/:browserRememberedOwner/video/projects`. Authoring ownership is retained independently of the currently running/default execution engine, so the two browsers could query different owners. The registered external installation had 0 active projects; the built-in installation had 48 active projects, including 4 manually saved works. This incorrectly made a server-shared saved-work list depend on browser-local environment selection.

## Change

- Added read-only `GET /api/comfy/video/projects`. It lists active saved video works across owners in one request and preserves each row's original `environmentId`. Existing environment-owned get/save/delete and execution validation remain in place.
- Open saved work now reads this shared list, even without an active execution environment. Server errors are shown instead of being presented as an empty list.
- Selecting a row retrieves it through its original owner. The current edited project is saved to its own owner first. The owner changes only after the selected work is successfully retrieved. Failure keeps the current project and edits intact. The next execution environment remains independently selected.
- Work deletion also uses the row's original owner, including when it differs from the current project owner.
- Unregistered owners remain visible with an explanatory message instead of disappearing. Their rows cannot be opened until that installation is registered again.

The user separately chose **remove Deleted works from the screen and defer deleted-work management**. Video Composer no longer renders the deleted-work toggle, restore rows, or restore actions. Existing soft-delete records, APIs and files are preserved; no permanent-delete feature was introduced. Other composers were outside this Video-specific fix.

## Verification

The existing external Chrome tab was used only to reproduce and verify this reported cross-browser problem; implementation testing otherwise remained in the in-app browser. Both tabs were reloaded after applying the change through the official managed restart route while queues were idle.

- Both real dialogs displayed **the same 48 IDs, names, save kinds and ordering**, including the user's manually saved work. Neither contained Deleted works controls.
- Opened that manually saved work in the external browser. Reference input, dedicated Ref2VA 4-step profile, prompt, ordered source IDs and both actual image URLs were restored.
- No video was generated. A before/after SHA-256 audit found **all 78 project files unchanged**, no missing projects, and all 30 pre-existing soft-delete records retained.
- Backend and actual HTTP tests: 98 checks passed, including shared ownership metadata, browser-independent responses, removed-owner visibility, GET-only routing, invalid query rejection and immutable persisted bytes.
- New independent-storage browser regressions: 4 checks passed, including opening owner B's references with execution A retained, flushing A's pending edits before loading B, load failure recovery and deferred deleted-work UI.
- Existing composer/reference/layout run: 215 checks passed; one old no-environment assertion still expected a synchronous local-only empty list. Its expectation was updated to await the new server read, and that check plus the other picker/deletion checks passed in the focused 4-check rerun. No product code changed after the broad run.

Evidence and before-change source backups are in `.development/video-saved-work-browser-scope-2026-10-17/`: `browser-lists.json`, `verification.json`, `external-saved-works.png`, `before-projects.json`, `ui-final.log` and `ui-settled.log`.

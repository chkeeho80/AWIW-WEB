# Gallery embedded workflow handoff

Date: 2026-09-25

## User flow

The Gallery workflow action opens an image's embedded ComfyUI workflow in a
new, unsaved tab in the selected Comfy workspace. The source image and the
existing workflow stay unchanged. Opening the graph does not queue image
generation, download models or nodes, or save a workflow file.

An image's serialized UI graph is the preferred source. An embedded API prompt
graph can also be opened through ComfyUI's native API import when the frontend
supports it. Metadata containing only prompt/model/settings text is outside
this change; it still needs the later model-specific workflow reconstruction
feature. The native bridge is supplied by the AWIW node pack.

## Preservation and native behavior

- UI graph JSON is passed to native `loadGraphData` without recipe generation,
  model substitution or AWIW auto-layout. A fresh root UUID isolates the new
  temporary tab from previously opened copies.
- Existing tabs, unsaved content, Undo and Redo remain managed by ComfyUI.
  The native loader captures the old canvas before activating the new record.
- Missing custom nodes remain native placeholders and retain the native
  missing-node guidance. Native compatibility migrations may rename legacy
  node types or update widgets; the import accepts those changes.
- API graphs use `loadApiJson(prompt, temporaryWorkflowRecord)`. The installed
  frontend's implementation was inspected to verify that its native
  `afterLoadNewGraph` path accepts the workflow record. Native arrangement is
  used only for API graphs, which have no saved canvas layout.
- A thrown or swallowed configuration failure is not reported as success.
  Recovery restores the previous canvas only if the operation still owns the
  context, and never overwrites a third tab selected by the user.

## Transport and limits

The import uses the dedicated `awiw-comfy-workflow-import` channel, version 1.
Only the actual loopback parent window and its exact origin are accepted.
Discovery advertises `comfy-ui` and, where supported, `comfy-api`; it also
supplies the session ID and the size/node limits. Apply requires the current
session plus `name`, `format` and `workflow`.

The graph limit is 3,500,000 bytes of UTF-8 JSON and 2,000 nodes including nested
UI subgraphs. Names are bounded and sanitized to temporary filenames. Invalid
node IDs, duplicate IDs, malformed API connections and non-JSON values are
rejected before native canvas mutation. Both array geometry and legacy
numeric-index coordinate objects are accepted.

An acknowledged apply returns `status: opened`, workflow name, node count,
format, workflow ID and session ID. Parent-side receipt verification rejects
incomplete or mismatched acknowledgments. Identical in-flight/recent request
IDs replay their receipt instead of opening another tab. Different data under
the same ID is rejected. Template creation and import share a native opening
lock.

Discovery waits for the native frontend and its first active workflow to be
ready. A late ready signal restarts an unanswered discovery that was sent
before the extension installed its listener. Neither case replays an apply.
An uncertain apply
timeout or iframe change never causes automatic re-execution; the workspace
offers an explicit retry, node-pack management and JSON export as appropriate.

## Shipping files

The authoritative native source is `resources/awiw-comfy-nodes`. The builder's
explicit allowlist includes `web/WorkflowTemplates/workflow_import.js` alongside
the existing transport and template modules. Rebuilding and distributing the
bundle and manifest have been regenerated and verified: 150 public files,
2,882,233 bytes, and 22 canonical nodes. The current installation received
three changed/new JavaScript modules, the workflow documentation, and a merged
manifest preserving all 13 private prompt records. Old files are backed up in
`.development/legacy/tmp/workflow-import-install-before` and `.development/legacy/tmp/workflow-import-ready-before`.
Only static extensions changed, so no Comfy/backend restart was needed.

## Validation status

- Native import tests: 31 passed. Coverage includes original graph preservation,
  missing nodes, migration-compatible verification, legacy geometry, native API
  import, failed/swallowed load recovery, third-tab changes, frame changes,
  overlapping calls, input limits, sender/session checks and receipt replay.
- Parent import UI tests: 33 passed. Coverage includes handoff, acknowledgment,
  startup/error states and no automatic duplicate apply after uncertain results.
- Existing template UI regression tests: 60 passed. The existing native workflow
  regression suite was also run against the current resources: 29 passed.

The final focused integration run passed 281 tests including execution timing,
workspace mounting, Gallery, native/parent imports and existing templates.

Live browser QA opened `102042_Generation.png` from Gallery using both actions:
the original UI workflow and its embedded API generation graph each opened a
separate native unsaved tab. The initial `Unsaved Workflow` and
`AWIW · Krea2 Turbo` tabs remained present. Cold startup was rechecked after
fixing the early-discovery and missing-active-workflow races; it opened without
a manual retry. The resulting canvas retained native node controls, model and
prompt values. No GPU image generation or workflow save was triggered.
All three QA-created native workflow tabs were then closed without saving;
the original two tabs were retained and `AWIW · Krea2 Turbo` reselected.

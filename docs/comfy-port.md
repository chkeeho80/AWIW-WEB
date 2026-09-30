# Comfy web implementation

This implementation treats Desktop as a behavior reference. It does not import
its QML UI, Windows process identity rules, Core API, or embedded-browser bridge.
All browser traffic goes through the local AWIW backend. No Comfy installation,
package, model, or GPU job was modified/run on the user's actual installation
while implementing or testing this module.

## References inspected

- Desktop `qml/ComfyWorkspacePage.qml`: managed/external connection states,
  live status and node shelf ownership.
- Desktop `qml/ComfyWorkspaceNodeShelf.qml`: actual node names, categories and
  favorite/search interaction rather than a fake fixed node list.
- Desktop `qml/ComfyUpdatesPage.qml`, `core/comfy_updates_inventory.py`:
  inspect, review, apply, recovery and stale-plan handling.
- Desktop `qml/ComfyCustomNodesPage.qml`, `core/comfy_custom_nodes.py`,
  `core/comfy_custom_node_install.py`, `core/comfy_custom_node_dependency_install.py`:
  installed packages, Registry/Git/local sources, lifecycle/dependency separation.
- Desktop `core/comfy_runtime_control.py` (`preview`, `start`, `stop`): process
  ownership matters; a discovered external process is not AWIW's to stop.
- Desktop `qml/ComfyConsolePage.qml`, `core/comfy_console.py` (`write`, `interrupt`,
  `end`, `snapshot`): sessions, helpers, command output and saved commands.
- Local `C:\ComfyUI\server.py`: `/system_stats`, `/object_info`, `/prompt`, `/queue`,
  `/history`, `/view`, `/ws` and targeted `/api/jobs/{id}/cancel`.
- Official [PyTorch install instructions](https://pytorch.org/get-started/locally/)
  and [versioned package commands](https://pytorch.org/get-started/previous-versions/)
  for CPU/CUDA wheel indexes. Profiles are selected by the user; no hardware scan
  chooses an installation for them.

## Implemented behavior

| Area | Working web behavior |
| --- | --- |
| Connections | Persist named local/remote HTTP(S) environments, optional backend-only bearer token, local root/Python; real connection checks and reported device/version/memory. |
| Workflow library | Persistent API workflows and conversion of standard native Comfy JSON against live schema; import, save, rename, delete, API JSON export. |
| Workspace | Real node schema/category search, insertion, typed controls, actual checkpoint/LoRA enum choices, compatible output connections, node deletion, JSON editor. |
| Execution | Submit actual workflow to configured Comfy; queue and history; exact prompt IDs; WebSocket node/step progress when no bearer token is configured; polling queue/results; validation failures. |
| Results | Same-origin image/audio/video file proxy scoped to an exact history record, node output and index. Native imported graph is retained in submitted PNG extra metadata until edited. |
| Startup | Review selected root, exact interpreter, loopback address/port and memory/attention options; start an owned process; capture output; stop only the owned process tree. |
| New installation | Review official Git revision, new empty destination, chosen Python, CPU / NVIDIA CUDA 12.8 / NVIDIA CUDA 13.0 / Apple MPS profile; create dedicated venv and install packages. No automatic start. |
| Updates | Inspect actual Git branches/commits/dirty state; explicit fetch/check; reviewed clean fast-forward update with retained recovery Git branch. Dependency-changing updates are blocked, not presented as complete. |
| Custom nodes | Real installed inventory, enabled/disabled names; review/apply enable/disable; remove to backup and restore; pinned Git source install; bounded local source import; Registry source discovery. `install.py` is not silently run. |
| Dependencies | Review exact selected package's local requirements and included local files; dedicated in-root venv required; size and full recovery copy before pip; pip check; rollback on failure/cancellation. |
| Console | Persistent sessions; explicit user-entered direct commands; configured Python/pip mapping; interrupt/end/clear; persisted saved commands; Python/pip/Torch diagnostic helpers; actual stdout/stderr. |
| Jobs | Persistent management receipts, output, completion/failure/cancellation/recovery states; interrupted state after an unclean AWIW restart. |

The workflow editor is a schema-backed form editor, not a claimed reproduction of
the full Comfy canvas. It can build and execute linked node workflows inside AWIW.

## Public integration contract

Backend: `await createComfyService({ dataDir })` returns
`{ handle({ method, path, query, body }), close() }`. Unknown non-Comfy paths return
`null`; successful responses return `{ status?, data }` or
`{ file: { handle, mime } }`. Errors use `statusCode` and a plain message.

Frontend: `createComfy({ icon, escapeHtml, toast, navigate, openPrompt, openGallery })`
returns `render(leaf)`, `mount(element, leaf)`, `unmount()`, `openWorkflow(data)`.
Load `src/comfy.css`. English and Korean labels register through local i18n.

All routes are below `/api/comfy`:

- `GET/POST /environments`; `GET/DELETE /environments/:id`.
- `POST /environments/:id/check`; `GET .../schema`, `.../queue`, `.../history`.
- `POST .../submit { workflow, name }`; `POST .../cancel { promptId }`.
- `GET .../output?promptId=...&index=...`: no user-supplied arbitrary filename.
- `GET/POST /workflows`; `DELETE /workflows/:id`.
- `GET /events`: activity and shared Tasks `jobs` (execution + management).
  It refreshes history for up to four environments with active owned executions,
  including bearer-token connections, so Tasks can record completion after the
  user leaves the Workspace.
- `GET .../management`: real installed Git/package inventory plus jobs/runtime.
- `GET .../jobs`: inexpensive job/runtime polling without Git subprocesses.
- `POST .../review { kind, ... }`: a 10-minute, single-use review plan. Supported
  kinds: `launch`, `install`, `git-update`, `node-enable`, `node-disable`,
  `node-remove`, `node-restore`, `node-git-install`, `node-local-install`,
  `node-dependencies`.
- `POST .../apply { planId }`: revalidate and start a management job.
- `POST .../stop {}`: stop only the process started by this running AWIW backend.
- `POST .../diagnostic { helper }`: `python`, `dependencies`, `packages`, `torch`.
- `POST .../registry { query }`: bounded official Registry search.
- `GET .../console`; `POST .../console { action, ... }`: `create`, `run`,
  `interrupt`, `end`, `clear`, `save-command`, `delete-command`.

### Cancellation and retry

- An execution job has `promptId`; cancel through `.../cancel`. Pending jobs use
  exact-ID queue deletion. Running jobs require Comfy's targeted jobs API. AWIW
  never falls back to a global interrupt that could cancel another client's job.
- A management/console job with `canCancel: true` and `queued/running` status can
  be canceled with `POST .../cancel-job { jobId }`. Cancellation kills only the
  currently tracked owned process tree. A dependency operation restores its
  previous venv after the command exits. A new installation retains its partial
  destination; it never deletes that directory automatically.
- Runtime startup jobs stop through `.../stop`; console sessions also expose
  `interrupt` and `end`.
- Failed/stale plans are never replayed. Inspect the output and target, then
  review the desired action again. A canceled new installation requires a new
  empty destination or deliberate user cleanup outside this workflow. Removed
  nodes have a `node-restore` plan tied to their completed removal receipt.
- Git update receipts retain a recovery branch name. Automatic one-click Git
  rollback and dependency-changing Git upgrades are not implemented yet.

## Boundaries and concrete remaining work

- Complex native graph subgraphs, bypass/reroute, dynamic custom widgets,
  canvas layout, Comfy extension UIs and control-after-generate behavior are not
  fully reproduced. Unsupported graph conversion fails before submission.
- The Registry search uses its source repository. Registry version ZIP
  installation, registry-only packages and version pin selection need a separate
  bounded archive/provenance implementation.
- Changes that require both Git updates and Python dependency migration are
  blocked by the updater. Independently selected current requirements can be
  installed through their reviewed dependency action, but this is not advertised
  as an automatic runtime migration.
- Automatic AMD runtime installation, custom Torch version/driver migrations,
  SageAttention/FlashAttention components and archive/portable installation are
  not implemented. Existing configured GPU environments can be connected/run.
- Console commands execute directly with `shell: false`; pipelines, shell
  builtins, persistent shell variable state and a PTY are not provided. Commands
  do not accept interactive stdin. Python and pip resolve to the selected runtime.
- Bearer-protected environments use polling; the built-in WebSocket client does
  not forward bearer credentials. Public/local WebSocket connections report node
  and step progress. Authenticated step streaming needs a credential-capable
  WebSocket transport.
- Results remain scoped to Comfy history and cache. User source folders and
  original model/image files are not modified. Result-to-Gallery indexing can use
  the configured Comfy output folder via the independent Gallery source service.
- No claim of a real GPU generation, actual network package installation, or
  actual remote Comfy connection is made by the isolated tests below.

## Verification

`node --test tests/comfy*.test.mjs` passes 11 tests:

1. Actual mock Comfy connection/schema, persisted workflow, exact submitted
   payload, queue ownership and scoped pending cancellation.
2. History-scoped media serving, path escape exclusion, validation errors.
3. Native graph links/schema widget conversion and unsupported widget rejection.
4. HTTP(S) address/credential/metadata-host guards.
5. Node disable/enable/remove/restore preserves fixture originals.
6. Local source hash revalidation and no install.py execution.
7. Path, destination, review identity and external-listener protections.
8. Owned dummy process startup/output/capture/stop and connection delete guard.
9. Console cwd, template persistence, interruption/end and literal argv parsing.
10. Dependency review containment and real backup/restore on failed command,
    using an isolated Node executable in place of Python so no pip/package
    installation or network call occurs.
11. Tasks-only events polling on a bearer-token environment records and persists
    provider completion without an external history request, and stops polling
    completed jobs.

Browser protocol-fixture validation belongs to the root task, to avoid multiple
agents manipulating the same in-app browser.

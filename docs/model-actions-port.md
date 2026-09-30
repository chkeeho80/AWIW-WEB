# Models file actions and source watching

Implemented 2026-09-22. All automated filesystem tests use temporary fixture
directories. No real files under `D:\models` or `C:\ComfyUI\models` were renamed,
moved, quarantined or otherwise used as mutation tests.

## Desktop trace and WEB choices

| Desktop source | Actual behavior referenced | WEB implementation |
| --- | --- | --- |
| `core/model_library.py:1344–1373` | Same-stem previews, `.civitai.info`, `.metadata.json` for rename. | Carries those recognized companions. Also carries WEB scanner-supported `.civitai.info.json`, `filename.safetensors.civitai.info`, and `filename.safetensors.metadata.json`; unrelated files stay untouched. |
| `core/model_library.py:5131–5174` | Validate filename stems and preserve model extension. | New name excludes extension; reserved/invalid filename characters, trailing spaces/dots, separators and reserved device names are rejected. |
| `core/model_library.py:9350–9605` | Compare indexed file facts, source identity, collisions and same-stem ownership before rename; preserve shared companions. | Review records exact sources/destinations, file signatures and samples, folder identities and directory inventories. Shared generic companions stay behind for other same-stem models; extension-qualified companions travel with their model. |
| `core/model_library.py:5761–5840,10400–10470` | Verified staging; registered-source destinations; reject moves that steal shared previews; indexed path/hash continuity. | Existing registered roots/subfolders only; no overwrite. Shared generic companions block a single-model move. Exclusive hardlink staging on one volume; exclusive streamed and SHA-256-verified copy across volumes. File IDs/hashes continue via library action commits. |
| `core/model_library.py:6990–7152,8116–8294` | Delete review, file facts, shared-preview ownership, compensation after partial failure. | A recoverable AWIW quarantine replaces platform recycle-bin/permanent delete. There is no permanent-delete endpoint. Review and explicit apply precede movement; transfer journal supports restore. |
| `core/model_library.py:10979–11058,14817–14886`, `core/model_watch.py` | Source-owned watch state and coordinated follow-up scanning. | Persisted per-source opt-in `fs.watch`, quiet-period debounce, source lease/busy coordination, automatic local rescans. No automatic provider lookup, hashing or external sync. |

The WEB API does not depend on Qt, Windows shell dialogs, recycle-bin APIs or
Desktop process/session ownership. Desktop work rules are not carried over.

## API contract

`createModelActionsService({dataDir,library})` returns `handle` and `close`.
`handle({method,path,query,body})` returns null outside `/api/model-actions`,
otherwise `{data}`. Failures have `statusCode`.

| Method/path suffix | Body and result |
| --- | --- |
| POST `/review` | `{action:'rename'|'move'|'quarantine',modelId,newName?,targetSourceId?,targetFolder?}` → `{review}`. `newName` is a stem; targetFolder is relative to the registered target source and must already exist. |
| POST `/apply` | `{reviewId,nonce}` → `{operation}`. Requires the exact unexpired review token. Successfully committed requests replay idempotently. |
| GET `/operations` | `{items}`: last 100 consumed/finished operations, file lists, status, errors and `canRestore`. |
| POST `/restore/review` | `{operationId}` → a new exact review; submit its ID/nonce to `/apply`. Works for committed rename/move/quarantine and interrupted transfers. |
| GET `/watch` | Per-source enabled/status/debounce/pending/error and last event/request times. |
| PUT `/watch` | `{sourceId,enabled,debounceMs?}`; delay 250–30,000 ms, default 1,500. Default is off. |

Review exposes files as `{from,to,role,sizeBytes,mode}` plus preserved shared
companions and warnings. Review expiry is ten minutes. Invalid/nonces, changed
files, replaced folders, new companion names, occupied destinations, missing
sources, and symlink/junction traversal require a fresh review or are rejected.
The API manages one model and its companion set per operation; it does not
guess a bulk shared-stem ownership selection.

## Integrity and recovery

The operation database is `model-actions.sqlite3`; quarantine is
`dataDir/model-quarantine/<operation-id>`. Quarantine must remain outside every
registered model root so scans do not rediscover quarantined models.

1. Review reads the indexed model under a source lease, checks its current
   `dev:ino:size:mtimeNs:ctimeNs` signature, and records sampled content hashes.
2. Apply rechecks the exact plan and folder inventories under source leases.
3. Every destination is created exclusively. Existing paths are never replaced.
   Same-volume hardlinks retain the original until the whole set is prepared.
   Cross-volume copies stream through bounded buffers, fsync, verify full
   SHA-256, and retain the original until all copies are ready. Timestamps are
   preserved with the precision supported by the Node filesystem API.
4. Original paths are unlinked only after verified destination copies exist.
   The library commits new path/signature/preview/family while retaining model
   ID and cached computed hashes. Quarantine retains a library restoration
   snapshot even if a later scan marks the absent original missing.
5. A caught failure reverses completed transfers and removes only operation-
   owned duplicates/staging copies. A destination replaced by another process
   is retained rather than overwritten/deleted. Incomplete compensation becomes
   `recovery_required` with the exact recorded locations.
6. On restart, an existing library action receipt finalizes a completed index
   commit. Otherwise a running journal becomes `interrupted` and requires an
   explicit recovery review. If staging left duplicate hardlinks/copies, both
   full contents are verified equal before removing only the redundant copy.
   A differing copy is preserved and reported. Restore refuses any occupied
   original destination and never silently replaces newer user files.

This is a journaled, compensated multi-file operation, not a claim that a
multi-file filesystem transaction is natively atomic. External processes can
still change files; mismatches are detected and surfaced. A physically missing
copy or two conflicting externally modified copies requires user resolution.

Library integration hooks used:

- `acquireSourceLease(sourceIds)` returns a release function and prevents
  scans, hashes, removal and other actions from overlapping.
- `isSourceBusy(sourceId)` lets debounced watcher scans wait for active work.
- `getFileActionModel(id)` returns `{model,signature}`.
- `commitFileAction({operationId,action,modelId,previousPath,path,sourceId,signature})`
  updates the index idempotently and retains model identity/hash state.
- `getFileActionReceipt(operationId)` resolves the crash boundary between
  filesystem completion and the action journal's final write.

## Verification and current boundaries

`node --test tests/model-actions*.test.mjs`: 11 tests use the actual model
library and cover companion rename/undo, cross-source movement and target family,
quarantine/rescan/restart/restore with preserved ID/hash, nonce and expiry,
changed files/new companions/outside roots/collisions, shared ownership,
Windows junction rejection, forced cross-volume copy, midway unlink failure,
late index failure rollback, restart receipt resolution, interrupted staging
recovery, and persisted watch/debounce/busy coordination.

Case-only renames, automatic destination-folder creation, bulk model operations,
permanent deletion, and OS recycle-bin integration are deliberately absent.
Folder watching is opt-in; failures remain visible rather than pretending a
watcher is active. Browsers use the app's ordinary file-action review UI;
there are no native platform UI requirements.

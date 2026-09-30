# Reviewed asset deletion and moves

The shared backend services expose review/apply methods independently of HTTP so future automation adapters use the same validation and journal.

## Deletion

`POST /api/asset-deletions/review`: `{items:[{kind:"model"|"image",assetId}],deleteMetadata:boolean}`.
The review does not change files or metadata. Its nonce binds the selected assets and metadata choice. The final confirmation chooses `mode:"recycle"|"permanent"` in `POST /api/asset-deletions/apply` with `{reviewId,nonce,mode}`. Legacy single-asset reviewed-method requests remain supported.

One source lease covers the full selection. Every file is checked again before any is removed. Metadata removal follows confirmed file absence; an uncertain outcome retains records. Responses expose per-item status and successful receipts in `assets`; partial operations never masquerade as all-success. A consumed confirmation is idempotent and is not reused to retry failures.

## Moves

`GET /api/asset-moves/destinations?kind=model|image` lists registered sources. Add `sourceId` and optional `relativePath` to browse existing child folders, including empty ones.

`POST /api/asset-moves/review`: `{items:[{kind,assetId}],destination:{sourceId,relativePath}}`.
`POST /api/asset-moves/apply`: `{reviewId,nonce}`.

A batch belongs to one asset library. Root-relative destinations, files and ancestor identities are checked; linked/redirected folders and filename or indexed-record collisions are rejected. Model previews and known metadata companions travel with their models; shared companion ownership blocks the operation rather than guessing.

Source and destination libraries remain locked while transfers run. All destination copies are prepared before originals are removed. Same-volume transfers use exclusive hard links. Cross-volume transfers use exclusive copies with full SHA256 verification. Originals stay until destination verification succeeds. A failed item rolls back only its owned copies; successful items remain recorded. Ambiguous recovery preserves files and reports the exact paths and partial state. Restart reads durable commit receipts, never repeats an interrupted destructive operation automatically.

Local asset IDs remain stable, preserving favorites, Gallery collections, annotations, embedded metadata, model hashes and source links. Gallery thumbnails are retained under the new file revision. Source watchers/scans cannot race updates; an active Gallery destination cannot be unregistered.

## Validation

`tests/asset-operations-batch.test.mjs` exercises final-choice batch deletion, whole-batch stale-file preflight, both asset move kinds with rescans, source/destination collisions, traversal/junction protection, cross-volume copies, rollback, newly-added companions, source removal during leases, thumbnail preservation and receipt recovery. All destructive test operations use checked temporary fixture directories. Existing deletion/provider/model-action/activity suites are also exercised.

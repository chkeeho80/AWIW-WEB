# Asset deletion

Models and Gallery details now expose two red actions: **Move to Recycle Bin** and **Delete permanently**. Both use the same two-step confirmation dialog, with a separate unchecked-by-default choice to delete the asset's saved metadata record.

- Only the selected original model/image/video file is deleted. Other files, including preview and metadata sidecars, remain untouched.
- With the checkbox off, saved metadata stays available as a missing-file record. Gallery annotations, favorites and memberships remain. Explicitly retained model hashes survive a subsequent missing-file scan for the same file revision.
- With the checkbox on, the asset record and its dependent links are removed. Shared Civitai caches, other assets, saved prompts and collection definitions remain. The dialog explains that saved records do not go to the Recycle Bin.
- Existing model quarantine/recovery remains available and protects files awaiting recovery from this independent deletion action.
- Each attempt is saved in Activity, including its method and actual metadata outcome. Model-file history includes model deletion without mixing in Gallery deletions.

## Implementation

`POST /api/asset-deletions/review` accepts `{kind,assetId,mode,deleteMetadata}`. The review binds the file identity, parent identities, indexed signature, method, record choice and ten-minute nonce. Final confirmation posts only `{reviewId,nonce}` to `/api/asset-deletions/apply`; changing options in that request cannot alter the reviewed operation. The existing local-origin and mutation-header protections apply.

Review/apply coordinate with model source leases and Gallery scan/metadata/thumbnail/search/relation work. File identity is checked again immediately before deletion. DB commits independently prove that the original is absent. A durable operation journal and per-library receipt distinguish completion, failure, partial completion and interrupted attempts. Requests replay the saved result without deleting a later replacement file.

Windows recycling uses `IFileOperation` in a hidden PowerShell STA helper, with JSON over stdin (no file path interpolated into a command). The pre-delete sink rejects operations without the recycle flag, and completion requires a resulting recycled shell item. There is no automatic permanent-delete fallback. Permanent deletion unlinks the reviewed regular file only. Non-Windows recycling reports unsupported; permanent deletion still uses the same validation and confirmations.

References: [Microsoft operation flags](https://learn.microsoft.com/en-us/windows/win32/api/shobjidl_core/nf-shobjidl_core-ifileoperation-setoperationflags), [pre-delete sink](https://learn.microsoft.com/en-us/windows/win32/api/shobjidl_core/nf-shobjidl_core-ifileoperationprogresssink-predeleteitem).

## Verification

176 focused and related regression tests passed across deletion service, library hooks, dialogs, HTTP integration, Models/Gallery UI, model quarantine/recovery, missing records and Activity.

Verified the native Windows Recycle Bin helper with a newly created temporary file containing Korean in its filename. HTTP integration tests permanently delete only newly created fixtures, exercising both metadata purge and retention. Browser verification used an isolated temporary database and checked Models/Gallery actions, both confirmation steps, cancellation, checkbox state, light/dark themes and Korean copy. No user asset was deleted during testing.

UI actions are currently per-asset in details; no bulk deletion is added. Missing records keep their existing read behavior and existing Models record-removal action.

## Confirmation clarity follow-up

The first confirmation only checks the requested scope; it does not remove the original or any metadata. Both confirmations now explicitly say that nothing has been deleted yet and that the file and selected records are processed only after the final yes. Removed the numbered wizard label and clarified the yes/cancel labels and checkbox timing.

24 deletion service, dialog and HTTP integration checks passed. New regression coverage checks both deletion methods with metadata deletion selected, including cancellation at either confirmation and Escape at the final confirmation. Real HTTP review-only tests preserve model metadata/hashes and Gallery metadata, annotations, favorites, memberships and thumbnail bytes. Live browser review-and-cancel with the checkbox selected also preserved the original file hash and saved metadata; no final deletion was submitted.

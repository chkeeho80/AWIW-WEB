# Civitai no-match classification and persistent summary dismissal

## Report and confirmed cause

The Models page repeatedly showed one failed sync for `qwen_image_2.1_bf16.safetensors`. Civitai's hash endpoint returned HTTP 200 with version 3344994 / model 2953241, but an empty `files` array. The old client treated both zero exact file matches and multiple exact file matches as the same 409 error. The saved error therefore remained in the source queue and banner.

The banner acknowledgment also lived only in session storage and included the cache-reuse count in its fingerprint. Reopening the app, or cache bookkeeping changes, could restore the same completed failure summary.

## Changes

- Zero exact returned file hashes produce a normal `no-match` outcome (`hash-not-found`). Network/authentication errors and multiple exact file matches remain failures.
- Manual sync jobs retain the returned no-match outcome instead of recording every resolved call as matched.
- Previously verified metadata is retained as last-known/unavailable when its remote file can no longer be verified.
- Legacy generic hash errors are requeued for one controlled verification, respecting paused/disabled folders and provider backoff. No unsupported metadata is attached and no ambiguous old error is blindly converted to no-match.
- Summary acknowledgment persists across browser sessions, migrates prior session acknowledgments, ignores cache bookkeeping, and survives empty initial responses. New work or a changed failure revision becomes visible again.
- Once a later run of the same source succeeds, old failed/partial attempts remain in Activity history but no longer create obsolete Tasks alerts or Retry controls.

## Verification

- Combined client, sync, migration, source HTTP, downloads, gallery relations, progress UI, folder UI, and Activity suites: 149 passed, 1 host symlink skip, 0 failed. The final ambiguous-error UI wording check reran the 23 folder UI tests successfully.
- Real browser: closed the summary in a fresh tab, reloaded the original tab, and confirmed it stayed dismissed.
- Applied by restarting AWIW and its idle ComfyUI session using the saved MyComfyUI preset; no generation was submitted.
- The legacy error was actually rechecked against Civitai after restart. Model status is now `no-match`, `refreshStatus: complete`, `reasonCode: hash-not-found`, and `error: ""`.
- Enabled model folders: 582 / 582 processed, 563 matched, 19 no public match, 0 failed, 0 pending. Failures API returns zero items.
- Real Models page has no sync failure banner; Qwen details display **No public match**.

![Qwen model with normal no-public-match status](civitai-no-match-fixed-2026-09-27.png)

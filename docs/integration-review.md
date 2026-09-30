# Integration correctness review

Reviewed the local HTTP host, model library/file-operation coordination, Civitai resource resolution and media cache, and Gallery/Studio handoff. Verification uses isolated temporary files and fake provider responses; no real models, Gallery sources, uploads, or Civitai posts were changed.

## Findings addressed

- A reference containing a full SHA256 and a short AutoV2 could label a local file as exact when only AutoV2 matched. Candidate confidence and evidence now depend on the digest that actually matched. A regression covers a missing local SHA256.
- Studio supplied the selected Gallery image ID, but the app callback discarded it. The callback now opens that image. Gallery single- and multi-selection use Studio's `imageIds` contract.
- A registered cached Civitai preview could be read through a replaced cache-directory junction. The cache now validates its directory identity and returned file handle, and rejects links. A real Windows junction regression passes. The individual file-symlink regression is present but skipped where Windows denies creating that link.
- Removing a model source could strand a recoverable quarantine. The HTTP source-removal route now refuses removal while protected recovery records need it; completing a reviewed restore permits removal again.
- Interrupted transfer recovery trusted a partial content sample when the last file signature had not been journaled. Recovery now checks recorded file identity, size, and modification time; legitimate link/unlink ctime changes remain permitted. Copied transfers additionally retain their full digest check. Original-only and duplicate-copy recovery check the original recorded facts as well.
- Rollback no longer accepts changed original facts merely because the sampled ranges match. When verified rollback is impossible, it preserves the remaining files, reports recovery required, and invalidates the library's cached hashes. A recovery review that detects changed content also invalidates that model's previous verified state. It does not automatically rescan or delete an uncertain copy.

## Validation

- `node --test tests/model-actions.test.mjs tests/integration-review.test.mjs`: **17 passed**.
- `node --test tests/civitai.test.mjs`: **9 passed, 1 skipped** (file-symlink creation unavailable on this Windows host).
- Recovery regressions modify bytes outside all saved sample ranges in 1 MiB fixture files. They cover destination-only, both-copy, original-only, intact copied transfer, and an external edit during rollback.
- The HTTP regression exercises source registration, scan, nonce-reviewed quarantine, blocked source removal, nonce-reviewed restore, and successful source removal. Original fixture bytes remain intact.

This review establishes these bounded correctness cases. It does not establish acceptance of every product flow, immunity to a hostile process with the same filesystem privileges, or successful live provider submission.

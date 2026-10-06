# Model Hub and archived model metadata — integrated verification

The user prioritized model-source recovery and Comfy Model Hub. Reference-image analysis/remixing was explicitly deferred and was not changed in this follow-up.

## Delivered

- Comfy > Model Hub: twelve curated official model bundles and forty-nine file variants, including Qwen Image 2.1; variant and destination selection, metadata/identity review, explicit download, cancel/retry, asset indexing and shared activity.
- Uses the running Comfy launch configuration when active, otherwise the remembered preset. Standard, replacement and extra YAML model paths are interpreted without importing user Python.
- Missing-model preparation links from basic/metadata workflow creation preserve existing input and return to a fresh inventory check. Runtime updates remain a separate destination.
- Source refresh can recover exact-file archived metadata and previews, compare the publisher's current file, and verify supported HF mirrors. Filename similarity never establishes identity.
- Models search and metadata-present filters include verified source metadata before pagination. Archived preview badges name CivArchive.

## Live model evidence

Asset `model_a9727b8c-3880-40e5-98b7-659012401d5d`, `gsENCHANTEDBRUSHSTROKES_lcm.safetensors`:

- Local SHA256: `40b014c36aa0fe7197e8e5f0d170558294362a2a14f285d0eed4a7f129d0e5e9`.
- Civitai exact-hash lookup: no public match. Current model 2612900/version 3006848 still exists, but its file 3135403 has SHA `ae24b2adf2087bfc42dfb991bbe60bc568869ded483c795589f11b355c4840ea`.
- Public CivArchive hash page identifies historical file 2886181/version 3006848 with the exact local hash. Restored name: `GS | ENCHANTED BRUSHSTROKES | DMD`, version `LCM`, creator `GrooteS`.
- Discovered `grq/GemCollection` HF mirror has the exact LFS SHA. It is labeled a mirror, not an official publisher.
- Actual user asset source refresh succeeded; archive became its automatic representative source. Searching `ENCHANTED BRUSHSTROKES` with `metadata=synced` returned this asset.
- Archived thumbnail HTTP response after final restart: status200, `image/webp`, advertised and received bytes both27376. A discovered EOF handle-position bug was repaired and covered by actual HTTP body/decoder tests.
- The local model file was not replaced, moved, deleted or downloaded.

## Model Hub live checks

- Actual registered installation `C:\ComfyUI` returns twelve bundles.
- Qwen Image 2.1 default review verified three official immutable files: INT8 ConvRot diffusion model, INT8 ConvRot Qwen3-VL 8B encoder and BF16 VAE. Proposed total16.1GiB, in the configured `models/diffusion_models`, `models/text_encoders` and `models/vae` folders.
- No real model download job was started. Real publication/asset registration/activity behavior was exercised over HTTP with a tiny valid synthetic safetensors file and mocked provider transport.
- AWIW server restarted with final code. ComfyUI remained stopped throughout deployment.

## Automated verification

`node --test tests/*.test.mjs`:

- 2157 tests, 2155 passed, 0 failed, 2 skipped, about49.6seconds.
- Log: `.development/legacy/tmp/model-hub-full-tests.log`.
- Covers provider identity, archived/current-file distinction, thumbnail proxy/cache and HTTP bytes, metadata filters, model path precedence, immutable source checks, hash/size validation, overwrite protection, concurrent review consumption, cancel/retry/recovery, library registration, activity, and workflow UI preservation.

## Boundaries

- Screenshot/layout verification is incomplete: a separate QA tab was rejected by automatic approval review due to shared-browser/viewport restrictions. Root's existing IAB tab stayed on an older navigation document after reload; full-document navigation aborted. No visual pass or screenshot is claimed. UI behavior was tested in JSDOM; live API/source/thumbnail checks are independently verified.
- Public archive page structure can change. Parser/network failures retain previously verified metadata and do not assert a model was deleted.
- Authenticated/gated HF downloads are not implemented; users are directed to the official access page. Interrupted partial files restart on retry after new review.
- Existing native Model Studio's in-node preset UI is unchanged; Model Hub is a Comfy subcategory and is linked from AWIW workflow preparation dialogs.

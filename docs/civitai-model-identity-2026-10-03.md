# Qwen identity, YuE2 previews and Everything indexing

Verified on 2026-10-03 against the running application and public provider APIs.

Follow-up on the same day: Windows downloads now use a separately verified native no-overwrite rename. The hardlink publication described below is the earlier observation, not the current Windows implementation. See [download transfer and resume](download-transfer-resume-2026-10-03.md). The existing Everything index was not rebuilt.

## Qwen Image 2.1

The earlier explanation that the local and current Civitai files have different hashes was incorrect. These three records have the same full SHA256:

`89f4158d066cc33906a199fca85634f766892dd78f49b6698dabf187ac86c4bc`

- Local `qwen_image_2.1_bf16.safetensors`: 14,230,280,616 bytes.
- Official immutable Comfy-Org Hugging Face file: matching LFS SHA256 and byte count.
- Current Civitai model `2954443`, version `3352534`, file `3239845`: matching SHA256.

However, the public by-hash endpoint still returns HTTP 200 for old version `3344994` / model `2953241`, with **no files**. The asset sync correctly refused that unverified response but stopped at a no-match record. Gallery resolution could independently identify the current file using a subsequently cached public version. These were different lookup paths, not different model bytes.

`backend/civitai-hash-resolution.mjs` now recovers a no-match through known versions containing the full SHA256. Cached data provides lookup hints only: every candidate version is fetched again and its returned file digest must match exactly. Ambiguity, authentication, network failure and cancellation remain errors. Filename similarity cannot force a match. Unknown versions are not discovered by this fallback.

The model was synchronized through the existing application API after deployment. It now reports `matched`, current version `3352534`, file `3239845`, checked at `2026-10-03T01:28:05.144Z`.

## Duplicate Used models cards

`140922_Generation.png` contained short-hash, filename and full-hash references to the same local model. A greedy one-pass grouping left two groups for some metadata orders. The relation filter now collects compatible identity components before selecting the strongest existing evidence. Conflicting model/file/hash identities remain separate.

The actual image now displays one Qwen card. The embedded image metadata and original file were not changed.

## YuE2 thumbnail

YuE2's local verified SHA256 matches Civitai version `3337846` / file `3224400`. The model source decorator replaced a functioning Civitai thumbnail URL with a separate provenance proxy for the same original image. That proxy failed its upstream request, while the already cached Civitai example remained available.

Verified current Civitai source images now share the existing Civitai transport/cache. Archive sources retain their separate bounded proxy. Source metadata and preview privacy settings are preserved. The live YuE cover returned HTTP 200 `image/png`; browser image width was 600 pixels.

## Everything search

Read-only inspection confirmed:

- Everything `1.4.1.1030`, loaded C: index, filter Everything, no case/whole-word/regex filter.
- Exact YuE2 filename: zero indexed files. Same-folder `put_checkpoints_here`: one indexed file.
- The model is a regular file, Archive attribute only, no reparse point in its parent path, and one remaining hardlink name.
- File size is 3,960,938,800 bytes. Its bounded safetensors header parses 1,355 tensors with offsets matching the complete file size.
- The original full-hash download proof still matches today's device/inode/size/mtime/ctime. No new multi-gigabyte hash calculation was needed.

The Hub publishes verified downloads with an atomic hardlink followed by staging cleanup. Everything's developer confirms that version 1.4 does not track newly created or changed hardlinks in its live index. This is the strongest explanation for the missing final name; the publication/indexing interaction was not reproduced in a separate experiment.

The documented remedy is **Tools → Options → Indexes → Force Rebuild**. Everything's index and settings were not changed during this task. Do not replace the Hub's publication with an ordinary rename: preserving atomic publication and refusal to overwrite existing files requires a separately verified Windows implementation.

## Validation and application

- Combined relevant suites: 95 passed, zero failed, one Windows file-symlink capability skip.
- Additional provenance/query suites passed during the focused preview investigation.
- Live API: Qwen exact match and YuE cover HTTP 200.
- Live browser: one Qwen Used models card, matching current model detail, and visible YuE representative image.
- AWIW was gracefully restarted with its existing settings; the idle owned ComfyUI was restored using saved `MyComfyUI`. No generation was submitted.

Screenshots: [Qwen single card](screenshots/civitai-identity-2026-10-03/qwen-used-model.jpg), [YuE2 cover](screenshots/civitai-identity-2026-10-03/yue-cover.jpg).

## Sources

- [Official immutable Qwen file](https://huggingface.co/Comfy-Org/Qwen-Image-2.1/blob/9a44dbdb47cefd046be9c0a13476192f34c8db8e/diffusion_models/qwen_image_2.1_bf16.safetensors)
- [Current Civitai version](https://civitai.com/models/2954443/qwen-image-21?modelVersionId=3352534)
- [Everything developer: live hardlink indexing limitations](https://www.voidtools.com/forum/viewtopic.php?p=83115)
- [Everything developer: Force Rebuild for missing hardlink names](https://www.voidtools.com/forum/viewtopic.php?t=14247)

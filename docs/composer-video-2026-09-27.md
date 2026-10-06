# Composer Video — first working release

The new `#composer/video` page generates video through a registered ComfyUI environment. It uses a settings form, an independent persistent draft, background execution, and an MP4 result player. Existing Image creation and editing remain separate.

## Available workflows

| Profile | Inputs | Required model family |
| --- | --- | --- |
| Wan 2.2 | Starting image and motion prompt | I2V 14B high/low experts from the same release, UMT5 XXL, Wan 2.1 VAE |
| LTX 2.3 | Text, or starting image and motion prompt | Development diffusion model, Gemma 3 12B, LTX 2.3 projection and video VAE |

These are explicit native ComfyUI graphs. No new custom node is required. Required native nodes and live input schemas are checked before submission. The initial release produced silent MP4/H.264 video. Subsequent work added the clip timeline, LoRA controls, delivery formats and LTX generated audio; see the timeline document and the audio follow-up below for current behavior.

Installed choices come from the selected ComfyUI instance's `object_info`, including its configured extra model paths. Known default basenames can be preselected. Custom names appear as suggestions but are not treated as verified architecture matches. Both Wan experts must be selected explicitly if the official default filenames are absent. Distilled models need their producer's sampling settings.

Model Hub contains `wan22-i2v` and `ltx23` bundles with pinned distribution revisions, SHA256 values, and byte counts. LTX's split projection and VAE are clearly labeled Kijai community conversions; they are not represented as official Lightricks releases. Downloads still use the existing review, destination, and identity verification flow.

## User flow

1. Choose a registered ComfyUI environment. Start its saved launcher preset if it is offline.
2. Choose the workflow and compatible installed files, or use Model Hub to prepare missing files.
3. For image input, upload a PNG/JPEG/WebP/AVIF or use **Create video** in Gallery/Image Composer. Handoff imports the source without generating immediately.
4. Describe the motion, set dimensions/duration/frame rate, and generate.
5. Follow measured execution progress and elapsed time, cancel that exact job if needed, then play/download the output.
6. Reuse a result's recorded settings or open its editable graph in a new ComfyUI workspace tab.

Output folders are relative to the actual ComfyUI output location. The default is `AWIW/Video/<profile>/<date>`. Embedding the editable workflow in the MP4 is optional; AWIW retains the recorded graph and settings in either case. Gallery can already scan and display these MP4 files with embedded generation metadata.

## Memory behavior and limits

The recommendation uses RAM/VRAM reported by the connected ComfyUI machine. Lower-memory mode selects CPU text encoding and smaller spatial/temporal VAE decoding tiles. ComfyUI retains responsibility for model loading and offloading; no second inference runtime or forced global VRAM purge was added.

The initial recommendation is a short 640 × 384 clip. Dimensions and frame counts obey each model's constraints: Wan uses 16-pixel dimensions and `4n+1` frames; LTX uses 32-pixel dimensions and `8n+1` frames. The form shows the actual rounded duration. Current limits are 256–1280 pixels per side and at most 241 frames.

Lower-memory mode is not a promise that every model fits a small GPU/RAM configuration. Real execution below was verified on RTX 5090 / approximately 32 GiB VRAM and 62 GiB RAM. Low-VRAM systems and long/full-resolution clips still need separate profiling. The shared output cache currently accepts individual media files up to 256 MiB.

## Code boundaries

- `backend/comfy-video-workflow.mjs`: deterministic settings validation and recipe compilation against live schemas.
- `backend/comfy-video-service.mjs`: catalog/prepare/generate operations, independent of UI code and available through `comfy.videos` for future adapters.
- `backend/comfy-video-sources.mjs`: environment-scoped, digest-verified still-image storage/upload, reusing the image editor's normalization store.
- `backend/comfy.mjs`: shared owned-job execution, progress, cancellation, history and output cache for Image/Video, with separate origin-filtered lists.
- `src/composer-video.js`: draft/form/result orchestration; polling preserves the existing video element and editing focus.

HTTP operations under `/api/comfy/environments/:id/video`: `GET catalog`, `POST prepare`, `POST generate`, `GET jobs`, `GET jobs/:promptId`, `POST sources`, and `GET/HEAD sources/:id/file`. Generation accepts declarative settings and opaque source IDs, not arbitrary caller-supplied graphs or filesystem paths. Existing job/output endpoints handle targeted cancellation and playback.

## Verification on 2026-09-27

Related automated suite: **282 passed** across Video compiler/service/source/UI, shared Comfy runner, Image/Edit regression, Gallery handoff, model catalog/Hub, and media HTTP ranges. This includes the final LTX capability regression: missing image-only nodes leave text generation available.

Real execution used an isolated AWIW verification state connected to the existing local ComfyUI. No models or nodes were downloaded/installed.

| Test | Settings | Observed result |
| --- | --- | --- |
| LTX text → video | Local `LTX\\ltx23_fp8.safetensors`, 512 × 320, 25 frames, 24 fps, 20 steps, CFG 3, seed 2736 | MP4/H.264, 1.041667 seconds; 327.4 seconds including initial model load |
| Wan image → video | Local Dasiwa BoundBite Lightspeed high/low pair, 512 × 320, 25 frames, 16 fps, 4 steps, CFG 1, seed 2737 | MP4/H.264, 1.5625 seconds; 274.4 seconds including both model loads |

The test scene is a red paper boat on a pond. Both outputs were inspected, and the browser player reported `readyState=4`, matching dimensions/duration and no media error. Wan output contains both 15-node prompt and editable workflow metadata. The LTX result opened as a new native ComfyUI workflow tab with model, seed, sampler and dynamic SaveVideo controls intact. These short runs establish execution and integration, not broad visual-quality or performance benchmarks.

Test files remain in `D:\Output_Backup\AWIW\Video\Verification\AWIW_Video_00001_.mp4` and `AWIW_Video_00002_.mp4`. The local Dasiwa pair's producer metadata recommends **4 steps / CFG 1**; the generic official Wan profile defaults are different. The LTX 20-step default is a draft setting; the upstream full-model baseline is 30 steps / CFG 3.

![Video Composer verification](screenshots/video-composer-2026-09-27.png)

## Sources

- [ComfyUI Wan 2.2 documentation](https://docs.comfy.org/tutorials/video/wan/wan2_2)
- [Official Wan examples](https://comfyanonymous.github.io/ComfyUI_examples/wan22/)
- [ComfyUI LTX 2.3 documentation](https://docs.comfy.org/tutorials/video/ltx/ltx-2-3)
- [Lightricks sampling defaults](https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-pipelines/src/ltx_pipelines/utils/constants.py)
- [Wan Comfy-Org distribution](https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged)
- [Lightricks LTX 2.3 FP8](https://huggingface.co/Lightricks/LTX-2.3-fp8)
- [Comfy-Org LTX components](https://huggingface.co/Comfy-Org/ltx-2)
- [Kijai LTX 2.3 conversions](https://huggingface.co/Kijai/LTX2.3_comfy)

Production application: AWIW and the saved MyComfyUI launcher preset were restarted after explicit user approval. The main server on 4173 reports both Video profiles available and successfully prepares the verified LTX recipe; the independent verification server is stopped. Existing canvas tabs were not refreshed.

## LTX generated audio — 2026-09-28

LTX 2.3 can now sample synchronized audio and video through native ComfyUI nodes. `generateAudio` is an explicit saved boolean; new LTX presets enable it, while stored recipes that omit it retain their original silent behavior. `models.audioVae` selects the standalone audio VAE. The scene prompt describes the desired scene, dialogue, voices and ambience together. Audio reference uploads and independent audio-track editing are separate capabilities, not part of this generated-audio control.

The graph creates an audio latent with the same frame count/FPS as the video, concatenates both for sampling, separates the sampled latents, decodes audio, and connects it to `CreateVideo.audio`. The LTX scheduler receives the video latent shape. Silent mode does not load the audio VAE. Missing or incompatible native schemas are rejected before submission. When model paths can be resolved locally, bounded safetensors header inspection rejects known video-only checkpoints and non-audio VAEs; an unknown remote file is not claimed to be verified. No full tensor data is loaded for this check.

The Model Hub includes Kijai's standalone `LTX23_audio_vae_bf16.safetensors`, pinned to revision `6d980fde0d330f2fed6ff8dfdfddb06d88a004e5`, SHA256 `5bc10fa4adecf99dda132d916e23048cbd56797702c5fa50eb5d2079048a38c3`, 364855188 bytes. It is labeled a community conversion and included in the default LTX bundle for audio generation; silent generation does not need it. Metadata was read from the publisher's Git LFS pointer without downloading weights.

Sources: https://docs.comfy.org/tutorials/video/ltx/ltx-2-3 and https://huggingface.co/Kijai/LTX2.3_comfy/blob/6d980fde0d330f2fed6ff8dfdfddb06d88a004e5/vae/LTX23_audio_vae_bf16.safetensors .

Verification used the installed ComfyUI object-info schema and local model headers: text-to-video and image-to-video graphs round-trip back to the same native prompt with audio connected. No GPU generation was submitted. Evidence: `.development/legacy/tmp/ltx-audio-native-prepare-proof.json`.

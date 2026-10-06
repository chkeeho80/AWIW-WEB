# Metadata workflow resolution and processing settings — 2026-09-25

## Changes

- Keep source image dimensions, even when an exported image exceeds the latent
  size limit. Prefer a valid recorded generation size; otherwise recommend a
  practical model-family size close to the source aspect ratio. Presets and
  custom 512–2048px dimensions (64px grid) remain editable.
- The tested 2730×4096 Krea image recommends 1024×1536. SD1.5 uses a smaller
  recommendation. The source image dimensions remain visible separately.
- Save settings configure Generation Archive: PNG/JPG/WebP, lossy quality
  (1–100), lossless PNG compression (0–9), and workflow embedding. Generation
  parameters are still saved when workflow embedding is disabled. Large JPEG
  workflows can exceed the existing EXIF limit; the UI explains PNG/WebP options.
- Advanced settings offer optional Polish refinement strength and 2K/4K
  upscaling. 2K means a 2048px long edge, 4K means 4096px; the base aspect ratio
  determines the other dimension. Targets that do not enlarge are unavailable.
- Polish is deterministic detail cleanup, not a second diffusion pass. Other
  refiner modes remain configurable in the native node. Upscale Studio uses
  installed SeedVR2 models; no models are downloaded automatically.
- The first preview remains after decode, followed by the enabled processing
  nodes and Archive. Only selected optional nodes are constructed.
- Native recipes advertise settingsVersion 1. Old canvas code cannot silently
  discard selected settings, and the UI verifies the native settings receipt.

## Verification

- 296 passing tests across metadata, recommendation, UI, native recipes,
  workflow import, node-pack service/integrity and localization. Includes
  UI/native upscale parity for all 1,250 supported dimension/target combinations.
- Browser QA found and fixed an input-before-change event bug that reset 4K to
  2K. The regression test now uses the real input → change event order.
- Live Gallery handoff using image_6e2206a6-309f-4a4b-94c6-6a51a652b5a6:
  original 2730×4096 displayed, recommendation 1024×1536 selected automatically,
  recorded seed/sampler and three LoRA weights retained.
- Created a separate native workflow with WebP quality 88, workflow embedding
  disabled, Polish strength 0.7 and 2K upscale. Native panels confirmed the
  values and the Preview → Refiner → Upscale → Archive sources.
- Created a second native workflow with JPEG quality 92, workflow embedding
  enabled and 4K target. Native panels confirmed custom scale 2.6666666666666665,
  maximum long edge 4096 and the Archive workflow/parameters options.
- Default 1280×720 dialog checked visually: header and actions remain visible,
  contents scroll internally. No GPU generation was queued.

## Deployment

Updated only two installed workflow-template JavaScript files and their guide,
after checking old hashes and backing up to
`.development/legacy/tmp/workflow-settings-backup-20260925-221845`. All 150 bundled and 161 installed
manifest entries verify, preserving 13 private prompt files. No AWIW/ComfyUI
process restart was needed; existing pages need a refresh to load the new code.

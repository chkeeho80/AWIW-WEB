# Image metadata to AWIW workflows — 2026-09-25

## Delivered

- Gallery images with generation metadata but no embedded workflow/API graph have
  **Create workflow from metadata**. Videos and existing embedded-graph actions
  keep their previous behavior.
- A review dialog transfers effective positive/negative text, source model/VAE,
  recorded settings and separate LoRA model/CLIP strengths. The original image
  and any existing ComfyUI tabs remain untouched.
- Recipes now include Krea2 Turbo, SD 1.5 checkpoints, and full-step SDXL-compatible
  checkpoints (including Pony/Illustrious). The latter two require explicit,
  compatible checkpoint selection; they are not architecture detection.
- Missing/ambiguous filenames and LoRA strengths are reviewable. Unknown
  samplers, missing external VAEs, and unsupported negatives block creation until
  resolved. Missing/invalid scalar settings are called out alongside editable
  recipe defaults. Source output dimensions are not claimed to be original latent
  dimensions. Denoise/CLIP skip and unknown original wiring are not reconstructed.
- Generic model references resolved to LoRAs retain that role. Conflicting model
  version IDs stay ambiguous. Structured archive/Civitai/parameters resource
  strengths, AIR identities, zero weights and zero seeds are handled explicitly.
- The new optional Prompt Encoder `lora_prompt_enabled` flag defaults to true for
  compatibility. Imported populated LoRA stacks set it false, preserving source
  conditioning text while model/CLIP weights still apply. The native Configure
  panel exposes a reversible Include words + tags / Keep prompt text choice.

## Validation

- 114 tests: metadata normalization, template review, Gallery handoff and
  workspace lifecycle. Includes actual DOM fixtures, stale replies, offline
  recovery, unknown settings, filename ambiguity and no automatic replay.
- 84 tests: current-source native recipe construction, prompt-control UI,
  existing embedded workflow import/temporary-tab recovery.
- 172 tests: node-pack integrity/service/UI, Gallery UI, frontend contracts,
  workflow badges and localization.
- 4 Python tests: exact positive/negative conditioning preservation and legacy
  default LoRA text inclusion using a recording CLIP stub.
- Native subtask also validated all 22 registered node schemas against the local
  ComfyUI V3 runtime without loading models or queuing generation.
- Live UI: image `image_6e2206a6-309f-4a4b-94c6-6a51a652b5a6` transferred from
  Gallery to the review while offline, then loaded its real catalog on connection.
  Created a separate nine-node Krea workflow with the exact recorded seed
  `442563234290668`, `er_sde / simple`, 8 steps, CFG 1, and three LoRAs at 0.8.
  Chose 1024 × 1536 in review because source dimensions 2730 × 4096 were outside
  this recipe's latent-size range. Native panels confirmed these values and
  excluded LoRA text. Existing tabs were retained. The QA tab was closed without
  saving and the earlier Krea canvas restored.
- Live UI: SDXL defaults 1024² / 20 / CFG 7.5 and SD1.5 defaults 512² / 20 / CFG 8;
  Create stays disabled before checkpoint selection. At 580 × 760 the dialog
  body measured 498px client width and 498px scroll width, with its footer inside
  the viewport. The viewport override was reset.
- No GPU generation was queued. New checkpoint recipes have schema/graph tests,
  not a claim that every installed checkpoint has been rendered successfully.

## Deployment

Rebuilt the allowlisted 150-file node distribution and refreshed the public
manifest. Updated only nine changed files under the installed
`C:\ComfyUI\custom_nodes\Anythingwhatiwant`, after verifying existing hashes and
backing them up under `.development/legacy/tmp/metadata-workflow-before`. All 161 installed manifest
entries verified afterward; the 13 private system prompt files were retained.

AWIW and ComfyUI were stopped at turn start. Started AWIW on 4173 and ComfyUI on
8188 through the saved MyComfyUI launch preset. The generation queue stayed empty.

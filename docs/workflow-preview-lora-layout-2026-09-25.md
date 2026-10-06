# Basic workflow: preview space and LoRA — 2026-09-25

## Behavior

- Eight native nodes by default: Model Studio, empty LoRA Studio, Prompt Encoder,
  Empty Latent Studio, Sampler Studio, VAE Decode Studio, Image Preview,
  Generation Archive. Optional Multiline Text makes nine.
- The empty canonical LoRA stack passes the original model/CLIP through without
  opening any LoRA weights. Selecting LoRAs uses the existing wireless path.
- Four columns group model/LoRA, prompt/resolution, sampler/decode, preview/archive.
  The selected aspect ratio reserves space for the sampler's execution preview.
  Decode and archive share a row below both preview regions.
- Image Preview uses the existing saved content-fit size contract so its empty
  viewport does not collapse on Nodes 2.0 mount.
- Initial layout measures actual mounted DOM outer sizes as well as LiteGraph
  bounds. Position assignments notify Nodes 2.0. Settling is bounded and stops
  if the user moves nodes or changes tabs; generation never repositions nodes.
- Parent receipt validation uses the discovered recipe node count rather than
  hardcoding seven/eight, retaining validation for older installed recipes.

## Files and deployment

Node-only source: `.development/legacy/tmp/awiw-nodes-clean`.
Final package: `.development/legacy/tmp/awiw-nodes-workflow-lora-preview-layout-v3`.
Installed: `C:\ComfyUI\custom_nodes\Anythingwhatiwant`.
Final node runtime delta from the previous release:
`web/WorkflowTemplates/workflow_recipes.js`,
`web/WorkflowTemplates/workflow_open.js`, `docs/WORKFLOW_TEMPLATES.md`.
Parent app: `src/comfy-workflow-templates.js`.
Original runtime backup: `.development/legacy/tmp/workflow-lora-preview-before` for recipe/docs;
`.development/legacy/tmp/workflow-lora-preview-v3-before` for workflow_open.js.
158 runtime hashes verified; all 13 user prompt files preserved. No restart.

## Verification

- 102 Node tests passed: recipe, real wireless compiler, native tab ownership,
  simulated post-generation growth at six aspect ratios, late Nodes 2.0 DOM
  measurements, receipt validation, bridge and workspace regressions.
- 23 Python LoRA tests passed with the native V3 test harness, including exact
  empty-stack identity/no-I/O pass-through and selected-stack behavior.
- Live initial workflow creation confirms empty LoRA and encoder source selection.
- Live 1024x1536 preview viewport retains its saved dimensions; decode and archive
  render in the same lower row.
- Actual generation was blocked by automatic approval review because the GPU run
  and saved test PNG did not have explicit approval. Approval was requested;
  no image generation has been performed in this task.

The change applies to newly created workflows. Existing user workflows are not
rewritten or automatically rearranged.

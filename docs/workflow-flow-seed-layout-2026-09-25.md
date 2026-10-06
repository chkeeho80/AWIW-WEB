# Basic workflow: left-to-right flow and Seed Memory — 2026-09-25

Supersedes the column arrangement in workflow-preview-lora-layout-2026-09-25.md.

| Model Studio | LoRA Studio | Sampler Studio | VAE Decode Studio | Image Preview |
| --- | --- | --- | --- | --- |
| Empty Latent Studio | Prompt Encoder | Seed Memory | | Generation Archive |

- The basic recipe has nine nodes; optional Multiline Text makes ten and sits
  below Empty Latent Studio in the first column.
- Seed Memory serializes FIXED/0 and automatically supplies Sampler Studio's
  seed input through the existing wireless compiler. No explicit wires/pins.
- Preview aspect-ratio reservations and saved Image Preview dimensions remain.
  Seed Memory sits below the sampler's reserved preview; archive sits below
  Image Preview. Other nodes follow actual mounted outer bounds plus 180 units.
- Existing workflows are unchanged. New templates use recipe version 4.

Verification: 83 JavaScript tests passed (recipe/real wireless compiler, tab
ownership, layout, six aspect ratios, native DOM sizing, parent receipt validation).
Four native SeedMemory Python tests passed. No image generation was run.
Live localhost workspace: nine nodes created, seed field 0 and sampler displays
AUTO · Seed Memory; selected portrait resolution reserves image space.

Source: .development/legacy/tmp/awiw-nodes-clean
Package: .development/legacy/tmp/awiw-nodes-workflow-flow-seed
Install: C:\ComfyUI\custom_nodes\Anythingwhatiwant
Backup: .development/legacy/tmp/workflow-flow-seed-before
Runtime delta: web/WorkflowTemplates/workflow_recipes.js, docs/WORKFLOW_TEMPLATES.md
158 runtime file hashes verified; all 13 user prompt files preserved.

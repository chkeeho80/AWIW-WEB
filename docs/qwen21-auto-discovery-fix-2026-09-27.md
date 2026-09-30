# Qwen Image 2.1 automatic discovery correction

## Confirmed cause

The user's completed Model Hub download selected the BF16 diffusion model and
BF16 8B text encoder. Model Hub verified these files and ComfyUI's live
`/anythingwhatiwant/model-studio` inventory already contained them, including
`QWEN\qwen_image_2.1_bf16.safetensors` in a nested model directory. The dedicated
Qwen 2.1 VAE was already ready. Native Qwen 2.1 support was installed.

The built-in profile only accepted INT8 ConvRot model/encoder names. Hub offered
BF16 with `presetCompatible: false`, so a successful verified download could
still leave the automatic recipe at `missing_files`. This was a variant coverage
gap, not a failed download or a hardcoded C/D drive path. Inspection of all eleven
Model Studio built-in profiles found no computer-specific absolute model paths.

## Change

- Model Studio accepts official INT8 ConvRot and BF16 exact basenames, at the
  root or below either path separator. Each component prefers INT8, then BF16.
  Duplicate copies within the preferred variant remain ambiguous; a fallback
  does not hide that ambiguity. Older Qwen, 4B and similarly named custom files
  do not substitute for this bundle.
- Sampler Studio recognizes both diffusion variants for the same 25-step,
  CFG 1, Euler/simple baseline. Metadata workflow inference recognizes BF16.
- Both BF16 variants are marked compatible in the Hub catalog. Existing hashes,
  official revisions, download targets and INT8 download defaults are unchanged.
- Model Studio's **Refresh models** reloads readiness and asset choices without
  changing concrete settings or unsaved custom-preset text. Choosing a ready
  preset or the existing Auto action deliberately applies recommendations.
- Registered folder discovery remains owned by ComfyUI (`folder_paths`),
  including extra model paths. No machine-wide recursive search is introduced.

Official variant evidence: [Comfy-Org model card](https://huggingface.co/Comfy-Org/Qwen-Image-2.1).
Baseline: [official text-to-image template](https://github.com/Comfy-Org/workflow_templates/blob/main/templates/image_qwen_image_2_1_t2i.json).

## Validation

- 206 JavaScript tests passed across image workflow/service, native recipes,
  Hub catalog, metadata workflow, managed installation and UI refresh/prompt
  preservation. 8 weightless Python native tests passed.
- The 151-file distribution manifest verified, retaining 22 canonical nodes.
- Before restarting, the corrected profile was evaluated with the live inventory
  and compiled against live ComfyUI schemas: ready, nine-node image workflow,
  exact BF16 model, BF16 8B encoder and Qwen 2.1 VAE. No generation was submitted.
- After the user's restart approval, the managed update preserved eleven private
  prompt files and backed up the prior node installation at
  `C:\ComfyUI\.awiw-node-backups\2026-09-27T05-33-41-114Z-586eaa5a-d782-4a4f-9e8a-ba9ec89be5ed\Anythingwhatiwant`.
  The update also carried the previously implemented shared workflow recipe
  improvements (additional families and output subfolder settings) into the
  installed node pack; those were included in the recipe regression tests.
- AWIW and the saved MyComfyUI preset restarted successfully. The live native
  profile is `ready`, the Image catalog has `available: true`, and the Composer
  UI shows Qwen Image 2.1 selected with Ready and Generate image enabled. Exact
  BF16 files were shown in Model files. Evidence: `qwen21-ready-2026-09-27.png`.
  No GPU generation was submitted. The user's already-open canvas was not
  reloaded; it needs a normal save/reload to load updated frontend code.

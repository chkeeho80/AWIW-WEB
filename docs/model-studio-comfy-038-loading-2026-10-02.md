# Model Studio native loading and precision cleanup

Date: 2026-10-02

## Scope and source audit

Improve the existing AWIW Model Studio for installed ComfyUI 0.38.0. This does not add Composer features or change the deferred Qwen Union editing-quality work.

The native UNET, CLIP and VAE loaders were already used by Model Studio. Their disk loading, quantized-file detection and dynamic model patchers therefore already follow the installed ComfyUI implementation. Adding a second memory policy or treating checkpoint quantization formats as runtime dtype options would duplicate or misrepresent native behavior.

Primary references: [ComfyUI 0.38.0 release](https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.38.0), [fast disk loading implementation](https://github.com/Comfy-Org/ComfyUI/pull/16425), [W6A8 support](https://github.com/Comfy-Org/ComfyUI/pull/16483). The installed `C:\ComfyUI\nodes.py` and `comfy\sd.py` were checked against the actual call sites.

## Changes

- When a checkpoint's embedded CLIP or VAE is replaced by an external selection, request only the embedded components that remain needed through native `load_checkpoint_guess_config` flags. Previously the unused embedded objects were created and discarded.
- Keep `CheckpointLoaderSimple` unchanged when both embedded components are selected. Native path resolution, embedding folders, patchers, object identity, quantization and reload behavior are preserved.
- Fall back to the existing loader only when the selective native API is unavailable or incompatible. Real path or loading errors propagate without a second load attempt. Keyword support detection rejects positional-only parameters.
- Show weight dtype only for standalone diffusion loading. Show CLIP type and device only for external CLIP. Hide an empty Advanced section, while retaining serialized values when changing modes.
- Display native `default` dtype as `Auto (ComfyUI)`. Keep native options and future options intact. Explain that quantization is detected from the file and FP8 fast is a manual preference, not a guaranteed speed increase.
- Add matching native input tooltips and node documentation. Widget order, node identifiers and outputs are unchanged.

The optimization skips unused component object creation; the checkpoint file is still read through the native loader. This is not evidence of lower disk I/O, peak RAM or a specific speed improvement.

## Automated and browser verification

All 204 related Node tests passed, with no failures or skips. The loading wrapper includes 16 Python tests covering all four embedded/external combinations, dual CLIP, native defaults, compatibility fallback, real errors and object identity.

```powershell
node --test tests/model-studio-loading.test.mjs tests/comfy-model-studio-refresh-ui.test.mjs tests/comfy-image-workflow.test.mjs tests/comfy-workflow-recipes-native.test.mjs tests/comfy-node-pack.test.mjs tests/comfy-node-pack-service.test.mjs tests/comfy-node-guide-data.test.mjs tests/comfy-node-guide-ui.test.mjs tests/verify-node-only-pack.test.mjs
```

Test output: `.development/legacy/tmp/model-studio-038-related-tests.log`.

An isolated browser page imported the real canonical frontend and panel helpers. Switching diffusion to checkpoint hid weight dtype; switching external CLIP to embedded hid the now-empty Advanced section; switching back restored the controls and retained dtype, CLIP type and device. Screenshot: `.development/legacy/tmp/model-studio-038-proof/loading-settings.png`. This fixture verifies the actual settings component, not the user's live workflow. The user's original canvas was not refreshed or replaced.

## Actual GPU loading smoke

Submitted native API workflows directly, without importing a canvas workflow. All three generated a saved 256 × 256 PNG with the existing SDXL checkpoint, two Euler steps and fixed seed:

| Run | Pack | CLIP / VAE | Result |
| --- | --- | --- | --- |
| Baseline | 0.1.3 | External dual CLIP / external VAE | Success |
| Selective loading | 0.1.4 | Same external dual CLIP / external VAE | Success |
| Embedded loading | 0.1.4 | Checkpoint embedded CLIP / VAE | Success |

Baseline and selective outputs had identical RGB pixels: zero differing bytes among 196,608 bytes. This establishes unchanged output for this one deterministic smoke, not every model or recipe. The embedded run uses different component selections and is not an output-equivalence comparison.

Elapsed times were approximately 81.9, 9.1 and 19.3 seconds respectively. Cold startup, disk caches and native initialization differed, so these are not a performance benchmark. No speedup ratio is claimed.

Generated images are under `D:\Output_Backup\AWIW_Verification\ModelStudio038`. Histories, summaries, local images and pixel comparison are retained in `.development/legacy/tmp/model-studio-038-proof`. After verifying an empty queue, a native unload/free-memory request was accepted. This does not imply zero VRAM use.

## Applied runtime and preservation

AWIW node pack 0.1.4 / contract version 12 was applied to `C:\ComfyUI\custom_nodes\Anythingwhatiwant` through the existing managed updater. Seven existing files changed; node count remains 22. All 152 manifest files match the canonical bundle by size and SHA256.

Recovery copy: `C:\ComfyUI\.awiw-node-backups\2026-10-02T09-29-17-021Z-2d49009e-a598-4d6a-8104-f6c5ce6476a7\Anythingwhatiwant`.

Only owned ComfyUI was restarted, with the existing MyComfyUI preset. AWIW remains running. Preset ID and execution config, Model Studio snapshot revision and preset list are unchanged. All 13 private prompt files have unchanged hashes. No model or dependency was installed.

The new backend is active. An already-open native canvas must use Reload canvas to load the updated frontend extension.

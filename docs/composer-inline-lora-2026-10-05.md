# Composer inline LoRA and model settings

Image and Video keep LoRA selection in the main authoring area beneath the model. Image has one resizable settings/result boundary; the former middle LoRA column and its saved rail widths no longer affect layout. Existing work tabs, LoRA selections, weights, prompts, results, and remix provenance remain intact.

An empty LoRA section is a count and add action. Selected rows use a thumbnail, name, small numeric weight, per-item expert control, and remove action. Trigger chips stay with their row. Long lists scroll internally at 300px. Opening one row's expert controls does not expand the others. Collapsing unequal model/text weights retains both values and shows the actual model weight plus a readable split-value summary. Editing the simple weight intentionally links the supported weights.

Image Model settings provides exact installed checkpoint/diffusion, encoder, and VAE slots for the selected recipe. Recipe defaults are recommendations; native slot inventories expose other installed files. The fixed loader mode/type and sampling family do not change automatically. A custom bundle uses the native manual preset and persists the actual files in the workflow and job provenance. Complete explicit bundles can be used when recommended files are absent; stale slots fail before submission. Architecture errors are returned without silently replacing files.

The AI Remix source selector uses content height instead of inheriting the whole-page source landing's centered minimum height. Its empty status does not reserve an extra row.

## Verification scope

An isolated local server with its own temporary data directory and mock Comfy transport was used for browser verification. No production drafts or source images were used. The red robot output in the screenshots is a fixture, not evidence of diffusion quality. No real GPU generation was performed.

Browser checks covered Korean dark theme at 1920×1080, 3780×2024, and 1366×768; Image LoRA add, split weights, per-row disclosure, model VAE selection, generated payload/provenance, reload, single boundary, and collapse/expand; Video LoRA add/remove, expert controls, existing boundary, and model settings without duplicated LoRA controls.

The mock Image submission recorded exactly one request with `preset_id: manual`, `alternate-vae.safetensors`, and LoRA weights `0.75/0.4` and `1/1`. Reload preserved those selections. The scoped Remix picker measured about 198px high with `min-height: 0` and `align-content: start`.

## Screenshots

- [Image at 1080](screenshots/composer-image-inline-lora-1080-2026-10-05.png)
- [Image at 4K](screenshots/composer-image-inline-lora-4k-2026-10-05.png)
- [Compact Remix selector](screenshots/composer-image-remix-compact-2026-10-05.png)
- [Video at 1080](screenshots/composer-video-inline-lora-1080-2026-10-05.png)
- [Image model file settings](screenshots/composer-image-model-settings-2026-10-05.png)

## Final checks

The combined Image/Video UI, responsive, splitter, AI/apply, source, audio, execution, workflow compiler/service, native template, and Remix regression pass completed with **536/536 tests passing**, no skips. JavaScript syntax and scoped diff whitespace checks passed.

The final review also fixed reopening older Video LoRAs with an omitted text weight: the UI now waits for loader capability and resolves the same default as the backend (model weight for combined loaders, zero for model-only loaders), while preserving explicit split values and Wan phases. Both saved project and legacy draft paths execute through the native model-only test transport.

AWIW's idle-guarded restart accepted with zero active tasks. The new managed instance is running. The live Image catalog exposes manual slot choices for all nine profiles; observed installed slot counts were 37 diffusion files, 33 encoders, 24 VAEs, and 14 checkpoints. These counts reflect the local environment on 2026-10-05, not a compatibility guarantee.

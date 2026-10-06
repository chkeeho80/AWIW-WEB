# Image generation phase labels

Image Composer reports the current observed workflow phase in its common execution bar and selected result header. Basic generation, decoding, optional image polish, AI upscale and final saving have distinct English/Korean labels. While the Upscale Studio node is executing, the bar shows `Upscaling · 2K/4K` with `Base image ready` below it. The target comes from the submitted job snapshot, so editing a newer draft does not change the active job's label.

The backend classifies observed execution nodes against the submitted workflow. Upscale Studio's native expanded nodes belong to the same upscale phase. Elapsed time, cached-node totals, enabled options and a base sampler reaching 100% never imply that upscale has started. Unknown or disconnected observations fall back to the general running label. Terminal job status takes precedence over stale node observations.

Progress remains the current node's reported steps. When the next node starts without a counter, the bar becomes indeterminate; it does not retain the preceding node's 100%. The labels update without replacing the progress element, cancel button or keyboard focus.

Verification included image-stage/service socket tests, image compilation, shared execution tracking and existing Music/Video stage tests. Image UI/shared execution tests also passed, including phase transitions, per-job resolution, no guessed upscale, Korean labels, disconnection and cancellation. A 1920×1080 browser preview with isolated test data confirmed the 68px bar, no horizontal overflow, upscale/saving/complete transitions and no console errors. [Preview screenshot](screenshots/image-upscale-phase-2026-10-04.png). This verification did not run a new GPU generation or download models.

The managed AWIW server was restarted only after its runtime reported no active tasks. Existing data and media were retained. New phase data is available after refreshing the browser.

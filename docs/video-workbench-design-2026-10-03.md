# Video workbench design prototype

> Historical design record. The current Video Composer focuses on a single video. Arrange Clips editing and its mode switch were removed on 2026-10-21; earlier multi-clip works retain read-only viewing, playback and export. See [the current workflow](video-single-workflow.md).

The first design prototype applies to **Composer → Video → Create video**. It establishes common presentation rules that other composers can adopt after user review. Assets, Composer, Comfy and Civitai remain independently usable; this prototype introduces no mandatory cross-category journey.

## Presentation rules

- Keep AWIW's existing graphite surfaces, mint accent, logo and typography. Use restrained surface boundaries and internal dividers instead of a card for every field.
- Keep model/input, starting image, duration and motion prompt in the main workbench. Put manual model files, LoRAs, negative prompt, sampling, output and computer recommendations in an accessible right-side **All settings** dialog. Show current settings and configured section summaries before opening it.
- Bound the input column and preview at large widths. At 1080, the default image-to-video inputs fit together; additional AI or audio options can scroll within the input area. Keep the execution dock outside those scroll areas.
- Keep scrollbar thumbs discreet until hover, keyboard focus or scrolling. Preserve wheel and keyboard scrolling, stable layout and overflow hints. Touch and forced-color modes retain visible scrollbars.
- Use a 200 ms settings-panel/disclosure transition and an active execution marker. Respect the app's reduced-motion setting and the operating system preference.

## Execution contract

The dock derives state from the current project's run and recorded prompt ID, rather than the selected historical preview. Unrelated running jobs are explicitly labeled **Environment activity**. It shows preparation, queueing, model loading, encoding, sampling, decoding, saving, cancellation, completion and connection uncertainty when those states are observed.

Only observed sampler counts produce a determinate gauge. Stages without measured progress use an indeterminate indicator; there is no invented overall completion percentage or time estimate. Elapsed time starts at execution, excluding queue wait. Terminal elapsed time remains frozen.

Polling patches progress and cancel controls in place to preserve keyboard focus. A cancellation request immediately disables duplicate actions and shows **Canceling**. Generation becomes available again only after confirmed terminal state. Missing model/source/prompt requirements remain visible even if a previous result completed successfully.

## Implementation boundaries

- `src/composer-video-execution.js`: execution-state resolution.
- `src/composer-video-workbench.js`: summaries and persistent dock presentation.
- `src/workbench-interactions.js`: opt-in scroll interaction and native dialog helpers.
- `src/composer-video-workbench.css`: opt-in workbench layout, motion and responsive rules.
- `src/composer-video-generation.js` and `src/composer-video.js`: existing draft, form and project integration.

Generation payloads, server routes and model execution are unchanged. The settings dialog remains inside the original form, preserving manual fields, validation and submission. Timeline editing, clip import, export and soundtrack features remain available in **Arrange clips**.

## Verification

181 related tests passed across video UI, execution, model readiness, prompt assistance, ideas, audio, upscale and localization. New coverage includes modal state and draft preservation, settings summaries, empty-prompt readiness, historical-result requirements, external activity, stable polling controls and delayed cancellation with duplicate actions.

Live browser checks covered 1920 × 1080, 3840 × 2160 and 1366 × 768. The reference 1080 draft fits all default inputs without inspector overflow; 4K uses bounded content widths; 1366 × 768 retains accessible inspector scrolling and a visible dock with no horizontal overflow. Model files opens the correct dialog section; closing and Escape restore the trigger's focus. Switching between Create video and Arrange clips preserves the saved draft and project.

Screenshots are stored in `.development/legacy/tmp/design-workbench-2026-10-03/`. No GPU generation, server restart, model download or Comfy canvas reload was performed for this presentation prototype. Generation-state behavior was exercised with the existing UI test harness.

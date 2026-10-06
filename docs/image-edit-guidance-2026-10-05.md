# Image Edit: image-specific guidance

> Historical implementation record. Current recommendations expose actual extraction/import readiness for all eight guide types; see [Union guide extraction and generation](image-edit-union-guides-2026-10-06.md). The help-only scope below describes this earlier phase.

The editor now analyzes a newly imported source with a prepared local vision model and shows two or three brief editing suggestions inside the existing settings column. Manual instruction entry, brush selection, and source changes remain available during analysis.

Each suggestion contains an action-oriented tool name, a reason grounded in visible image features, and a fixed, localized explanation of the tool. Currently wired methods (Remove, Modify, Add, Canny when native capabilities are ready) can apply settings. Pose, Depth, Grayscale, HED, Lineart, MLSD and Scribble are help-only and explicitly marked as not connected. They do not expose pretend execution buttons.

Applying a suggestion preserves the existing mask, instruction and source. Remove turns outline guidance off. Canny selects native Union/Modify, enables outline guidance, and leaves extraction as an explicit next step. The recommendation does not submit an image generation or invent an editing prompt.

## Analysis and ownership

- `GET /api/comfy/environments/:id/image/edit/guidance/status`
- `POST .../guidance/analyze` with the opaque Edit source ID, catalog model ID and `en`/`ko` language.
- `GET .../guidance/runs/:runId` and `POST .../guidance/runs/:runId/cancel`.

The backend reads the Edit service's immutable source store, freezes source/environment/hash/dimensions/model/language and checks the source digest again before loading and publishing. It validates bounded structured output and permits one repair through the same model. Analysis is optional; failure leaves manual editing intact.

Managed vision models reuse Prompt AI with CPU execution, unload after inference, and a RAM reserve. No models are downloaded. The complete native text-encoder catalog remains visible as experimental, with explicit unavailable status because its existing reader is wired to Video sources rather than Edit sources. Those IDs are never sent to the wrong image reader. Prepared experimental managed vision models may be selected deliberately but are never auto-selected.

Analysis reserves shared inference and prevents overlapping native workflow admission. Starting editing, SAM selection, Canny extraction or English instruction preparation cancels and waits for analysis to drain. Preparation refreshes shared-AI readiness after draining and after analysis ends. Failed cancellation retains the owned run for retry. Admission is locked before asynchronous cancellation so repeated Generate clicks cannot submit twice. Source changes, applied results and undo invalidate prior suggestions, cancel old runs and analyze the current source after the old run drains. Stale results and delayed reanalysis readiness responses cannot alter or resubmit the replacement image.

## Verification

- Backend service, HTTP and lifecycle tests verify source/environment ownership, source digest changes, strict output, runtime/memory admission, cancellation and shutdown.
- 24 new guidance UI tests plus 82 existing editor tests, 11 guidance backend tests and one HTTP test pass (118 total): manual editing while analysis runs, late image/model/readiness responses, Apply/Undo, drain barriers, duplicate clicks, cancellation failures, Korean labels and explicit experimental selection.
- A real Gemma 4 E4B analysis completed through production Image Edit import using the blue-teapot regression fixture. The initial HED/Depth reasons revealed semantic errors; the prompt was tightened to distinguish structural conditioning from image filters. A second real Korean analysis correctly suggested material/color modification, contextual removal and broad HED structure for rerendering. The actual source-bound result is saved in `verification/image-edit-guidance-2026-10-05/actual-analysis-ko.json`.
- Screenshots: `verification/image-edit-guidance-2026-10-05/editor-1080.png` shows the full app import; `verification/image-edit-guidance-2026-10-05/editor-guidance-ko-1080.png` shows the same editor component with the refined Korean guidance in an isolated verification page that does not write Composer work records. No editing generation or additional extractor was executed.

This change adds analysis and usage guidance; it does not implement additional structure-map extractors or claim exact pose/identity/pixel preservation.

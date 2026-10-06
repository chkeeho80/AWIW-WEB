# Video AI model selection

The Video Composer AI assistant now exposes its local writing model directly above the optional idea field. This model is separate from the video diffusion model in Video inputs.

- Image requests require a prepared vision model and its image projector. Text-only or unprepared catalog entries remain visible with an explanation and cannot be selected for an image request.
- Explicit text and image choices are remembered separately in the Video assistant. Until a choice is made, the assistant follows the shared runtime defaults without changing Prompt AI preferences.
- New plans and revisions send the selected catalog model ID. The service validates installation, image support, and runtime readiness before reading source images or creating a run.
- Each run stores the actual model ID and display name. Active requests, completed plans, and revisions show that provenance, even after the selector changes or the app restarts.
- Older browser-cached plans can recover missing model credits only from server metadata with the same scene/source context and exact run ID. Missing metadata is shown as unrecorded rather than inferred from the current choice.

The plan content prompts and the existing current-source, candidate diversity, revision, and draft-preservation behavior are unchanged.

## Verification

- Backend service tests: 38 passed. HTTP tests: 11 passed.
- Active assistant, wrapper, and composer application tests: 71 passed.
- Broader Video Composer and native prompt-assist regression tests: 191 passed. Total relevant checks: 311 passed.
- The live app reports Qwen3 4B and Qwen3 8B as prepared text models, and Gemma 4 E4B with its projector as the prepared image model.
- In the live image-to-video screen, Gemma 4 E4B is selected by default, Qwen entries are marked Text only, and Suggest 3 plans is enabled. No live inference or video generation was started during verification.

Screenshot: [Video AI model selector](screenshots/video-ai-model-selector-2026-10-05.png).

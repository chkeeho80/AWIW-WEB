# LTX image-based motion prompt assistance

Implemented in Video Composer using ComfyUI 0.38.0 native text generation. An explicit starting image and optional motion intent/current prompt produce a suggested English video description. The user reviews it, applies it to the current scene, or undoes that application. Neither requesting nor applying a suggestion generates a video or inserts a timeline clip.

## Implementation

- Native graph: `CLIPLoader(type=ltxv)` → `TextGenerateLTX2Prompt`, with `LoadImage` as its image input, followed by `PreviewAny` connected to generated text output 0. Uses the node's official image-to-video system template.
- Installed Gemma 3 12B and Gemma 4 encoder choices come from the selected environment's live native schema. The default is the installed stock Gemma 3 12B FP8 encoder when available. No diffusion model, VAE, new model download, or custom node is needed for this helper.
- `backend/comfy-composer-graph.mjs` owns the common schema-based graph serializer. Music/Radio retain existing audio helper aliases. Wildcard PreviewAny inputs preserve the native socket type and actual linked output type.
- `backend/comfy-video-prompt-workflow.mjs` validates the native graph and inputs. `backend/comfy-video-prompt-service.mjs` owns the operations and shares Video's registered image store.
- `comfy.videoPrompts` is the canonical in-process port. HTTP adapters use `/api/comfy/environments/:environmentId/video/prompt-assist/{catalog,prepare,generate}` and `/jobs/:promptId[/cancel]`. Mutations require the existing local request header. `prepare` validates and uploads a registered image but does not submit native execution.
- Existing owned-job execution, persistence, progress, and targeted cancellation handle the request. Origin `composer-video-prompt` keeps these text jobs out of the video clip bin. There is no second job database.
- Only the recorded native PreviewAny output node 4, connected to generator node 3 output 0, can become `job.suggestion`. Exactly one nonempty text value, at most 16,000 characters, is accepted. Thinking text, other nodes, and foreign histories are ignored. Invalid output exposes `suggestionError` while preserving native execution status.
- `suggestionPending` distinguishes native completion from finalized text retrieval. The UI continues retrieving after a WebSocket completion signal if native history is not published yet or temporarily unavailable. Persisted finalized text survives native history eviction and restart.
- Frontend state is separate from generation settings and bounded to 50 context records. Contexts include environment/project/scene/mode/source/continuation. Results never automatically overwrite a draft; changed drafts require explicit confirmation. Progress updates preserve the main prompt DOM node, focus and caret. Apply uses existing scene autosave, and Undo preserves subsequent manual changes.
- A continuation without an explicit starting image cannot use this helper. No frame is extracted automatically. The selected ComfyUI GPU performs inference and its normal model cache/offload behavior applies. Existing idle-time Release models remains available.

## Verification

- Full Node regression: **4,437 passed, 3 skipped, 0 failed**; 4,440 total tests. Log: `.development/legacy/tmp/ltx-prompt-full-final-tests.log`. Existing Windows native-console tests were rerun in a normal-user execution context because restricted console startup did not finish.
- Workflow/service/runner/UI tests cover native schema serialization, shared Music/Radio aliases, input/source ownership, exact text output contract, malformed and oversized outputs, source/scene switching, draft preservation, explicit apply/undo, persistence, delayed native history, temporary retrieval errors, targeted cancellation and shutdown order.
- Actual installed ComfyUI 0.38.0 and `gemma_3_12B_it_fp8_scaled.safetensors`: a benign 640×480 blue paper boat image and Korean camera/light instructions produced a grounded English suggestion. Owned job `168c20cd-2f06-4291-926c-a1f4925990bd` completed in about 23.74 seconds including cold loading; no video was generated.
- Real browser upload → suggestion → edit during generation → overwrite confirmation → apply → undo succeeded. A separate verification project kept the user's original project intact. The manual text restored by Undo was confirmed in server-saved scene settings, with zero clips and timeline entries.
- Test inference models were released through the existing idle memory endpoint. Saved MyComfyUI launch configuration was preserved.
- Screenshot: `screenshots/video-ltx-prompt-assist-2026-10-02.jpg`.

## Limits

This is a creative suggestion, not a guarantee of prompt or resulting video quality. The native template can add details such as ambient sound descriptions. Review and edit the proposed text before generating. Independent Prompt/Music/Radio llama.cpp assistance remains separate. Qwen Union removal-quality evaluation remains deferred.

Primary implementation reference: [ComfyUI native text generation](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_textgen.py).

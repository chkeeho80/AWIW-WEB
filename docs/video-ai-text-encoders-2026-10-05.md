# Video AI: Comfy text encoder models

The Video Composer AI model selector now includes all installed text encoder filenames registered with the selected ComfyUI environment's loaders, alongside the app-managed GGUF models. The Comfy group offers user trials; listing a file is not a claim that it can generate text or analyze images. These choices are separate from the selected video diffusion model.

## Discovery and selection

- `GET /api/video/ideas/status?environmentId=...` adds the selected environment's native loader choices. The no-environment endpoint retains its existing managed-AI behavior.
- The selector groups App local AI and Comfy text encoders. Native choices are scoped to the current environment and use opaque environment/filename IDs.
- There is no model-name, architecture, or extension allowlist. CLIPLoader and the installed ClipLoaderGGUF registries contribute their exact relative filenames, including nested folders. Duplicate filenames retain the native loader when both loaders expose them.
- Comfy choices carry `compatibility: 'unverified'`; text generation and image understanding are tested during execution. Compatible node and connection readiness permits a trial, independently of the app's llama runtime. Unavailable native choices do not offer the unrelated Prompt AI setup flow.
- Managed defaults stay in the first group. Unverified encoder choices never become automatic defaults; a user must explicitly choose one. Failed trials report the selected filename, preserve the scene and prompt, and do not silently choose another model.
- The Video assistant remembers text and image choices separately. It does not change shared Prompt AI preferences. Existing completed plans retain their actual generation-time model credits.

## Execution

The bridge builds an owned workflow with the selected file's CLIPLoader or installed ClipLoaderGGUF, the current registered starting image through LoadImage, native TextGenerate, and a designated PreviewAny output. An optional ending image uses ImageBatch when the node schema supports it. It preserves the existing planning messages and supplies their output JSON schema; it does not change the plan content instructions or add model-specific content behavior.

The service revalidates the environment, model, source IDs, and native node schemas before submission. It reads generated text only from the owned recipe's designated output, waits for finalized history even if WebSocket completion arrives first, and validates structured plans through the existing planner. Cancellation, timeout, transport failure, and shutdown cancel only the known owned prompt. Native preparation participates in the app's existing busy-state protection.

Each native planning run records the exact model ID, display name, filename, environment, and current image context. Plans and candidate revisions use the same selected provider path. No raw filesystem path or client-supplied native graph is accepted by the planning endpoint.

## Verification

- 160 relevant automated checks passed across the backend planner (41), HTTP endpoint (12), native bridge (15), native integration (7), frontend assistant and Composer (81), and layout (4). Native integration uses a fake loopback Comfy server; it includes early WebSocket completion followed by delayed history output.
- Frontend tests cover model-provider grouping, complete encoder options, explicit unverified choices, current-environment readiness, ending images, run/revision, and provenance. Failed native trials preserve the current draft and candidate history.
- Syntax checks passed for the affected production modules.
- Live discovery matches all 37 Assets text-encoder records through 36 unique loader filenames. One projection filename is present in both text_encoders and clip folders. Native CLIPLoader exposes 33 files; the installed GGUF loader adds three more unique files.
- Submission-free graph compilation against the live Comfy object schemas succeeded. The updated backend was applied after the app became idle, and the running status endpoint returned all 36 unique installed encoder choices.
- Live UI expansion of an existing saved work was blocked by automatic approval review because it could expose private image and prompt content. The temporary browser tab was closed; UI grouping and selection were verified through the frontend tests instead. No screenshot of that private work is included.

The agent did not initiate real AI inference, video generation, model downloads, or scene prompt changes during verification. Output quality and actual native model loading remain to be checked with a real planning request.

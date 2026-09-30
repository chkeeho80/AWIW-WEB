# Reference image analysis

Image analysis is local and optional. Text-only GGUF models do not gain sight automatically: the catalog identifies a vision-capable Gemma4 E4B model and its matching pinned Q8 projector. The runtime starts a vision session with `--mmproj` only for image requests and restarts it when returning to text-only inference.

`backend/prompt-references.mjs` decodes PNG/JPEG/WebP, rejects malformed and oversized input, rotates/resizes to at most1024px, strips embedded metadata and passes bounded data URLs to the local engine. The client performs an initial downscale. No remote image URL is fetched and no reference is sent to a cloud model. Stored copies are small JPEG thumbnails plus structured results; originals are not retained by this service.

Each of at most six images produces subject/style/palette/composition/lighting/mood/action/camera/environment. Partial failure preserves successful images. Jobs survive restart as completed results or become honestly interrupted; the dialog offers the last result again. Closing the editor does not mutate the prompt. Apply stores the editable aggregate, enabled fields and original per-image descriptions in the draft's existing undo/autosave flow. Multi-image subject fields combine initially; users can replace any field from a chosen image or edit it directly.

The normal prompt writer receives the original style and this structured reference alongside selected materials. Materials explicitly replace the corresponding attributes. The final generated wording still requires user review; scene descriptions cannot guarantee identical characters, geometry or output images.

Preparation uses the managed local runtime and downloads missing weights/projector once. It does not install or depend on Ollama. Engine serial access and cancellation are shared with existing candidate/refinement work.

Primary implementation sources checked: llama.cpp multimodal server documentation and the official ggml-org Gemma4 E4B GGUF repository at revision b8093469224f83f5c38f691eb906c380e9e63114. Projector SHA256:197f49a93027f9843772bd24a6a9e0be2a32a788de5a3def330e9c585d86edd1,559874816bytes.

Validation: `tests/prompt-references.test.mjs`, `tests/prompt-reference-ui.test.mjs`, vision additions in `tests/local-ai-runtime.test.mjs`, prompt AI service/UI regressions, and one live local vision inference. The live synthetic-image result was correct about its visible sphere, colors and scene; more complex imagery remains subject to normal local-model limitations.

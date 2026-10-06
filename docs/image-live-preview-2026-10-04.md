# Image Composer live preview

Image Composer displays native Comfy sampling frames in its existing Result region. When ImagePreview decodes the base image, that image replaces the latent preview and stays visible through optional polish, upscale and saving. A confirmed saved image replaces it and enables final-image actions.

- Preview descriptors are scoped to the registered environment, owned prompt and native node. They are ephemeral and never become assets, archives or persisted job data.
- Running jobs refresh every 500 ms; idle jobs retain the normal 1800 ms cadence. Background tabs pause refreshes.
- Native `image_preview_images` temp outputs use the existing bounded preview proxy. A base image can survive the short execution-success/history-hydration gap, but cancellation, failure, disconnection and final output remove it.
- SamplerStudio uses Comfy's native RGB previewer when its preview input is enabled and Comfy was launched with implicit default-off previews. Explicit `--preview-method none`, disabled node previews and configured native auto/TAESD policies are respected. No process-wide launch setting changes.

## Validation

107 focused JavaScript tests passed for Image UI, responsive geometry, execution UI, preview transport and Image service behavior. Eight native preview-policy cases and 13 seed-precision regressions passed. The 153-file node bundle passed integrity verification.

Actual GPU verification on the registered ComfyUI installation used Krea2 Turbo at 1024 × 1536, first with 24 steps and then the normal eight steps, followed by SeedVR2 4K upscale. Both finished successfully. Native JPEG sampling frames were received and decoded in the browser. The decoded 1024 × 1536 PNG appeared with “Base image · Upscaling · 4K” before the final 2730 × 4096 image. Completed records expose neither transient descriptor. Browser error logs were empty.

The managed node update changed only `features/SamplerStudio/__init__.py`. It retained the previous installed pack at `C:\ComfyUI\.awiw-node-backups\2026-10-04T10-44-55-785Z-a9cfda98-efe7-48e4-adda-e165b17d1327\Anythingwhatiwant`. The server and the existing Comfy launch preset are running with the change.

Proof screenshots:

- [Live sampling](screenshots/image-live-sampling-2026-10-04.png)
- [Base image during upscale](screenshots/image-live-base-upscale-2026-10-04.png)
- [Final 4K image](screenshots/image-live-final-2026-10-04.png)

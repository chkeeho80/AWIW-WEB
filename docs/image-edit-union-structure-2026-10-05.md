# Image Edit: Union structure guide and region controls

> Historical implementation record. The current eight-guide extraction and independent generation behavior is documented in [Union guide extraction and generation](image-edit-union-guides-2026-10-06.md). The Canny-only scope below describes this earlier phase.

Implemented the first phase of the richer Union editing flow in the existing source canvas and right settings column. There is no additional center panel. Depth and Pose extraction are outside this phase; they are not displayed as unfinished choices.

## User flow

1. Open an image in Image Composer → Edit and choose Fun Union.
2. Select or paint an area, or select the whole image when using a structure guide.
3. Enable Canny, adjust the two thresholds and extract the actual outline map. Review it in the settings column.
4. Adjust selection growth, boundary softness and automatic/custom context. Preview the actual editable mask and generation crop on the source canvas.
5. Optionally adjust Union strength, steps and random/fixed seed. Create the edit and review the result before applying it.

Canny extracts outlines from the original image without loading a Qwen model. The prepared guide is cropped to the same coordinates as the source context and connected to native Union's `image` socket. The source crop remains connected to `inpaint_image`; its effective mask remains connected to `mask`. The existing text-only encoder and Qwen flow schedule remain in use.

Removal follow-up: Canny is not applied to Remove because it would preserve the shapes being removed. Native strength must be positive to retain the source/mask branch. The explicit empty-background removal target and real regression results are documented in [the removal fix](image-edit-removal-fix-2026-10-05.md).

## Data and execution contracts

- `POST /api/comfy/environments/:id/image/edit/guide` creates an independently tracked Canny job. Its saved artifact is bound to the environment, immutable source ID and digest, dimensions and extraction thresholds. Changing the source or thresholds invalidates its use. A guide is not an editable image source.
- `POST .../image/edit/region-preview` returns a full-source effective-mask artifact, crop, bounds and controls. It uses the same region preparation as generation and does not submit a Comfy job. The painted selection stays separate from this preview.
- Generation accepts `structureGuide: {mode:'canny',guideId,lowThreshold,highThreshold}`, `controlStrength`, `maskExpansion`, `feather`, `contextPadding`, `steps` and `seed`. Live node contracts/ranges are checked before uploads or submission. Reference edit does not submit a Union guide or custom Union strength.
- Selection growth is an integer pixel radius from 0–32, boundary softness an integer Gaussian parameter from 0–16, and custom context padding an integer from 32–512. Defaults remain 3, 1 and automatic. Every nonzero effective-mask pixel is included in the crop, including the soft halo at maximum settings. The selected core remains fully editable.
- The effective mask, source, guide, thresholds, controls and crop are recorded with the generation-time graph/settings. Drafts preserve authoring settings and a pending guide job; reopening resumes its receipt instead of submitting it again. Late responses from an older source, threshold, mask or settings revision cannot replace the current preview.
- New edit results restore exact source RGB wherever the effective mask is zero and preserve the source alpha. Apply and Download use the same protected PNG bytes, retaining bounded, valid native PNG recipe text chunks. Nonzero boundary pixels are not blended a second time. Historical jobs without an effective-mask snapshot retain their earlier raw download contract. Gallery's original Comfy SaveImage output remains separate from the protected editor artifact.

## Verification

The focused workflow, engine, service, resource/prompt admission, HTTP integration, editor, source picker, Image Composer and metadata suite passed **308 tests**. After the final Canny live-range adjustment, **8 targeted tests** passed, including the native `.01–.99` limits. Syntax and scoped whitespace checks passed.

The five HTTP integration cases verify ownership and restart, exact zero/max/default region controls, rejection before upstream uploads, guide cropping and native socket provenance, alpha/outside RGB preservation, download/Apply identity and native recipe metadata, and cancellation with a late completed history response.

Actual browser execution used an isolated AWIW data directory and the existing local ComfyUI 0.38.0 installation with RTX 5090. The only input was the repository-owned neutral teapot image. Production drafts were not changed.

- Native Canny completed through `LoadImage → Canny → PreviewImage`; the actual extracted map appeared in the editor.
- The settings and result survived leaving and reopening the editor.
- Native Union completed with the prepared guide at a fixed seed, first at 4 steps for connectivity and then at the default 40 steps. The 4-step recoloring was weak; the 40-step result visibly changed the body of the teapot to blue. This is one functional example, not a broad quality comparison.
- Live assertions checked all **82,632 protected pixels**, original alpha, exact Apply/Download bytes and embedded source/guide recipe IDs. The 40-step result changed **64,072 pixels** inside the effective region.
- Both light and dark layouts were inspected at 1920×1080. The right settings column scrolls independently and numeric controls remain compact.

Evidence: [live report](verification/union-structure-image-edit-2026-10-05/live-report.json), [original](verification/union-structure-image-edit-2026-10-05/original.png), [Canny map](verification/union-structure-image-edit-2026-10-05/canny.png), [40-step result](verification/union-structure-image-edit-2026-10-05/result-40-steps-2.png).

![Native Union result and structure controls](verification/union-structure-image-edit-2026-10-05/editor-1080p-dark-ko.png)

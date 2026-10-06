# Image Edit removal: explicit empty background target

## Reproduced failure

The latest actual native Remove job (`c1f22e89-dcad-4d71-97a5-9f3f689afa17`) replaced a blue teapot with a toy truck. It ran at 40 steps, Union strength 1, without Canny or a scene prompt. The source was a 384 × 384 tabletop image and the painted mask covered the teapot and its shadow.

The native text target was only a generic “natural continuation of the surrounding background.” It did not clearly require an empty area or prohibit a new subject. This failure did not require Canny, a reversed mask or stale replacement text.

## Changes

- Native Remove always requests an empty, unoccupied continuation of the surrounding background, with the removed subject and shadow absent and no replacement object or decoration. User scene text is secondary context; it can no longer replace the removal objective. Inactive replacement instructions remain excluded.
- Canny is not applied to Remove. The original outline map independently preserves shapes, including the object to remove. The UI keeps the guide preference and map for switching back to Modify/Add, disables guide editing/extraction in Remove and omits the guide from its request. The backend rejects an explicit conflicting Remove guide before uploads or submission.
- Union strength must be positive. Zero disables the entire native source/mask conditioning branch in the installed Comfy implementation; it is not merely a switch for Canny. This now fails before uploads instead of pasting arbitrary text-only generation into the mask.
- Native Remove requires surrounding unmasked scene. Whole-image selection is blocked in the editor, and a fully masked effective source is rejected by the backend.

## Verification

Backend/prompt/HTTP regression suites passed **142 tests**; the editor suite passed **82 tests**. These cover explicit empty targets, unchanged non-removal paths, disabled-but-preserved guide state, omission of unused guides, whole-image removal, positive Union strength and rejection before upstream uploads/submission.

Two actual 40-step Union runs used the failing source and painted mask, default growth 3 / softness 1 / automatic context, strength 1 and no guide. The first used the exact failing seed `3000725420`; the second used `138815181`. Both removed the teapot and shadow without introducing another subject. This is a targeted regression on one scene, not a claim of universal removal quality.

Each result preserved **113,594** zero-mask source pixels exactly and preserved all original alpha values. Apply and Download point to the same protected result. The actual source, mask, before/after files, generation settings and prompt IDs are in [the evidence directory](verification/image-edit-removal-2026-10-05/live-report.json). The browser was checked at 1920 × 1080 using an isolated AWIW data directory; production drafts were not altered.

![Actual empty-background result](verification/image-edit-removal-2026-10-05/after-3000725420.png)

![Editor result and removal settings](verification/image-edit-removal-2026-10-05/editor-1080p.png)

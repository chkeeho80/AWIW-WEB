# Separate image, video and prompt assets

Assets now owns Models, conditional Components, Images, Videos and Prompts. Composer owns Prompt, Image and Video authoring. The former Saved prompt view is available at `#assets/prompts`; media libraries use `#assets/images` and `#assets/videos`.

Images and Videos are two scoped views of the existing gallery index. File IDs, registered folders, collections and original files remain shared. List searches, pagination, favorites and folder/collection counts are scoped by media type. Folder registration, watching, scanning and collection removal affect the shared library; their controls explain that scope. No migration or re-scan is required.

Videos reuse preview/playback and Send to Video composer. Duration, dimensions, FPS and audio presence come from cached metadata; unknown audio is not described as silent. Comfy does not need to run to browse asset libraries. Backend `/api/gallery` endpoints retain their existing names and mixed-view defaults for internal clients.

Prompt assets use the original saved prompt collection. Search, formats, favorites, copy, name/tags, delete and reopen remain available. Metadata edits preserve the saved source, materials, Draft and Final. Reopening in Composer retains an existing unsaved draft. The Composer toolbar links directly to prompt assets. No second library is created.

Related-model links, Composer library buttons and activity destinations use the new locations. Old stored activity records resolve to current destinations when opened; the application does not register old Gallery or Composer/Saved route aliases. Direct media details with a mismatched media type correct their URL without adding a back-navigation loop.

## Verification

- 200 targeted Node tests pass across navigation, activity, gallery, prompt persistence and video asset handoff.
- Isolated browser fixture at 1920 x 1080: renamed prompt survives reload; reopening preserves the selected lighting material and Final; Composer shortcut returns to prompt assets.
- Shared fixture folder: Videos shows one video with 24 FPS and Silent, Images shows zero images; preview playback and sending the existing video to the Composer clip bin succeed.
- Prompt assets remain internally scrollable at 1000 x 600 with fixed application navigation.
- Browser console has no errors in the inspected flows. No generation jobs were submitted and production user media were not modified.

Screenshots: `.development/legacy/tmp/assets-prompts-verified.png`, `.development/legacy/tmp/assets-videos-verified.png`.

## Applied

User restarted AWIW on 2026-09-28. Live scoped queries partition all 43,310 media records into 41,667 images and 1,643 videos; source counts match their respective lists. New video facts are exposed. Saved prompt storage is unchanged (0 saved entries, existing revision 48).

The server serves the new canonical navigation. MyComfyUI was restarted with its saved preset and reports running/owned with no runtime error. No generation was submitted. Proof: `.development/legacy/tmp/assets-split-applied-proof.json`. The isolated verification server and browser tab were closed, and the temporary viewport was reset.

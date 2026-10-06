# Composer saved-work picker — 2026-10-05

Prompt, Image, Video, Music and Radio Drama now share the same saved-work dialog, search field, row typography, save-origin badge and delete/restore controls. Desktop dimensions are 560 × 620 CSS pixels; the dialog shrinks to the available viewport.

## Save and recovery behavior

- Automatic snapshots display **Autosaved**. A confirmed explicit Save displays **Saved manually** for the snapshot actually saved. Further authoring changes return the current snapshot to automatic status.
- Older records without an explicit save-origin field display Autosaved. Unknown historical save dates are not invented.
- Removing a work from this picker closes its tab and places it in **Deleted works**. Restore returns it to the saved list, without opening it automatically.
- Draft content, Final text, source references, generation records and generated assets remain preserved. Asset-library deletion retains its separate existing confirmation flow.
- Older clients, save conflicts and recovery imports cannot silently erase deleted work or overwrite a newer restored body. Explicit asset-library deletion has a separate request intent retained across retry/conflict recovery.

## Verification

- Shared authoring/session suites: 258 passing tests; final focused lifecycle/storage checks: 56 passing tests.
- Prompt-related suites: 172 passing tests; final storage, UI and activity checks: 36 passing tests. Independent restoration/body preservation, saved-row preservation, import identity and manual rename checks passed.
- Video UI: 155 passing tests. Video project service: 75 passing tests.
- Final shared controls, regions and localization checks: 20 passing tests.
- Live read-only UI checks at 1920 × 1080: all five dialogs measured 560 × 620, search fields 526 × 36, rows 63 high and action buttons 32 × 32. Search-empty and deleted-empty messages passed in every category.
- At 390 × 844, the Image picker measured 358 × 620 and stayed inside the viewport.
- Screenshots: `docs/screenshots/composer-saved-work-{prompt,image,video,music,radio,mobile}-2026-10-05.jpg`.

The managed local application restarted only after confirming zero active tasks and an empty ComfyUI queue. ComfyUI resumed with the same MyComfyUI preset and reached Running. Final content hashes matched the original baseline: four Prompt drafts, eleven Image works, three Music works, two Radio works and twenty Video projects. The existing H3 acknowledgment was unchanged.

Live QA opened lists and used search/filter controls only. It did not open, create, save, delete or restore actual user works, generate media, download models or accept model notices.

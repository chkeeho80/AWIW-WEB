# Asset folder navigation and empty Composer handoff

## Folder navigation

Images, Videos and Music share one compact folder heading with its sort selector. Tree rows reserve aligned chevron, folder icon and count columns; names occupy the remaining width. Existing theme, selection, expansion and folder identity remain intact.

Added Recently modified and Oldest modified. These use the maximum and minimum indexed file modification times in each folder and its descendants. They do not use scan times or the current result page. Undated folders follow dated folders; equal dates use natural name ordering. Sorting remains a local navigation preference and does not rescan files or change gallery result sorting.

Gallery folder aggregates remain scoped to the media category. Model sources expose equivalent ranges from model file dates, with generation/component scope applied before aggregation.

## Empty Video handoff

The H3 receipt check during an incoming asset handoff now owns its transition, so empty-workspace rendering cannot cancel it. An approved receipt carries into the new work; an unacknowledged notice still requires the user's decision before work creation.

The incoming image remains pending across a route remount during verification. Zero-tab entry creates a fresh work using catalog settings instead of inheriting a closed draft's dimensions, sampling values or LoRAs. Handoff from an active work preserves the deliberate model settings while opening a separate source draft. Asset ID, native source ID and generated prompt/file index remain exact.

## Validation

- Folder helper/tree/query/DOM checks: 35 passed. Related Gallery backend/UI/folder-manager/i18n checks: 115 passed.
- Video UI/AI/model/layout/assets checks: 191 passed; final H3 and handoff checks after the notice fix: 41 passed.
- Library service boundary and modification scope checks: 7 passed.
- Image empty-workspace/source interruption checks: 4 passed. Closing the last work, unmounting the route, and handing off an asset creates a fresh edit work while retaining the closed draft.
- Models folder navigation sorting checks: 2 passed.
- Live Gallery API returned 585 image folder aggregates with real modification ranges for 41,643 indexed images.
- Live browser started with zero Video tabs. Assets > Images > 195014_Generation.png > Create video opened one H3 work with that exact Starting image and blank motion prompt. Existing installation acknowledgement was respected. No generation was submitted.
- Managed server restarted only after its active task count reached zero. The new instance and Comfy online state were confirmed.

Screenshots:

- `screenshots/assets-folder-sorting-2026-10-05.png`
- `screenshots/video-empty-asset-handoff-2026-10-05.png`

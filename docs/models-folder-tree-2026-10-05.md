# Model folder navigation — 2026-10-05

Model Folders now groups registered sources by physical drive and exposes indexed
relative folders as a recursive tree. Drive headers and folders with children
collapse independently. Selecting a registered root shows its entire source;
selecting a nested folder shows that folder and its descendants. The result footer
includes the selected relative path.

Images, Videos and Music use the same `chevron-right` / `chevron-down` assets as
Models classification, at 13 px, with transparent disclosure buttons.

## Data and interaction

- `GET /api/models` accepts the optional relative `folder` query. Omitted or empty
  values mean the entire source; `all` remains a valid literal folder name.
- `facets.folders` contains direct-folder counts and file modification bounds for
  the entire requested library scope, independently of search and result paging.
  The frontend reconstructs intermediate folders and rolls counts into ancestors.
- Source IDs keep identically named folders independent. Windows drive letters,
  UNC shares and POSIX roots have distinct location groups.
- Folder filtering uses exact equality or a native-separator prefix, preserving
  literal wildcard characters and avoiding similarly named sibling matches.
- Sorting preserves selected folders and expanded branches. Polling preserves
  navigation focus. Drag destinations carry the source and relative folder.
- Navigation reads the existing index; it does not rescan or duplicate assets.

## Validation

- Backend folder/query tests: 8 passed.
- Existing library, boundary and Components tests: 38 passed.
- Frontend folder tree, Models navigation, Gallery navigation and shared sorting
  checks: 52 passed.
- Live API returned 588 generation-model records and 46 direct folder groups.
- Live UI showed C: (87 models) and D: (501 models). Selecting
  `C:\ComfyUI\models\diffusion_models\KR2` showed 2 models, and selecting
  `D:\models\checkpoints\ACE` showed 1 model with the matching footer path.
- Recent/name sorting retained the selected folder and expanded tree. Gallery
  expansion used the exact right/down icon files with no rotation or background.
- The managed application was restarted while idle to load the API change;
  ComfyUI's connection returned Online. No generation or asset mutation was used.

![Verified drive and folder tree](screenshots/models-folder-tree-2026-10-05.png)

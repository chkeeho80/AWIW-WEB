# Gallery: local WEB implementation

This is a new browser implementation. The Desktop code was inspected as evidence of existing product behavior, not imported as a runtime or as project policy. Original image files are never rewritten, moved or deleted by the Gallery service.

## Reference audit

Reference files are in `C:\GitHub\AWIW-Desktop\src\awiw_desktop`:

| Reference | Observed behavior | WEB implementation |
| --- | --- | --- |
| `qml/AssetsGalleryPage.qml` (folder management, sorting, small/large views, source rescan and cancellation) | Recursive local library with independent folder scopes and paging | Registered local roots, recursive index, folder/format/search/sort filters, small/large grid, paged loading, rescan/cancel/remove-index controls |
| `qml/GalleryWorkbench.qml` (`openAsset`, `step`, `toggleReference`) | In-product image inspection, previous/next, reference-image comparison | Browser inspection dialog, keyboard arrows, adjacent image buttons, fixed comparison reference, full preview with fit/actual size |
| `qml/GallerySummary.qml` (Generation / Models / File, `promptRequested`) | Prompts and generation parameters, linked model evidence, file facts, reuse in Prompts | Actual embedded prompts and grouped facts, common resource resolver, local model handoff and Prompts handoff |
| `core/gallery_metadata.py` | Metadata extraction on detail, bounded container reading, A1111/Comfy extraction; terminal sampler selection; used models restricted to output-reachable graph; structured and disabled LoRA handling | Bounded PNG text/zTXt/iTXt, JPEG EXIF/COM and WebP EXIF; graph traversal and terminal sampler selection, basic/numbered/structured LoRA loaders and disabled entries |
| `core/gallery_relations.py` | Full hashes with a known algorithm can confirm a file relation; short hashes/name hints are candidates | Shared resolver receives complete evidence; fallback explicitly labels short/unknown hash and name matches as candidates |
| `core/gallery_metadata.py::_structured_resource_references` | Accepts AIR and provider fields but its normalized reference drops full AIR and provider IDs | WEB retains `air`, `modelId`, `versionId`, `fileId`, `url`, `hashes`, algorithm/hash and name through normalization |
| `qml/GalleryImageActions.qml` | Explicit local Civitai draft creation/addition; no automatic upload | `openStudio` callback passes selected Gallery ID and prompts to a local draft workflow; Gallery does not submit or upload anything |
| `qml/AssetsGalleryPage.qml` clean-copy confirmation flow | Separate metadata-free image; original preserved | Explicit browser download re-encodes a separate clean copy through canvas; original preserved. JPEG/WebP are re-encoded, not lossless metadata stripping |

## Files and API

- `backend/gallery.mjs`: SQLite index (`gallery.sqlite3`), registered sources, scan state, revision-aware lazy metadata cache, local annotations/favorites/collections, root-constrained file reads and shared resource resolution.
- `backend/gallery-metadata.mjs`: container reader and normalization independent of browser UI.
- `src/gallery.js`, `src/gallery.css`, `src/locales/gallery.js`: real Gallery view and English/Korean labels.

`createGalleryService({dataDir,library,resolveResources})` returns `handle({method,path,query,body})`, `close()` and direct service methods for integration/tests. `handle` returns `null` for another namespace, `{status?,data}` for JSON, and `{file:{handle,mime,size}}` for an authorized open file.

| Route | Methods | Effect |
| --- | --- | --- |
| `/api/gallery/sources` | GET, POST `{path}` | List/register image roots; registration starts scan |
| `/api/gallery/sources/:id` | DELETE | Remove registered source and its index only |
| `/api/gallery/sources/:id/scan` | POST | Start recursive rescan |
| `/api/gallery/sources/:id/cancel` | POST | Cancel scan and retain prior index |
| `/api/gallery/sources/:id/watch` | POST `{enabled}` | Pause or resume automatic change detection for this registered root |
| `/api/gallery/images` | GET | Filtered paging: `q`, `sourceId`, `folder`, `format`, `sort`, `favorite`, `collectionId`, `offset`, `limit` |
| `/api/gallery/images/:id` | GET | Freshness-validated metadata and local/cached resource resolution |
| `/api/gallery/images/:id/file` | GET, HEAD | Open registered local original for browser preview |
| `/api/gallery/images/:id/thumbnail` | GET, HEAD | Signature-keyed WebP disk thumbnail for the card grid |
| `/api/gallery/images/:id/resolve` | POST | Explicit remote provider resolution |
| `/api/gallery/images/:id/favorite` | POST `{favorite}` | Set persistent favorite |
| `/api/gallery/images/:id/annotation` | POST `{positive,negative,notes}` / `{reset:true}` | DB-only edits; original metadata remains separate |
| `/api/gallery/images/:id/collections` | POST `{ids}` | Set collection membership |
| `/api/gallery/collections` | GET, POST `{name}` | List/create local collections |
| `/api/gallery/collections/:id` | DELETE | Remove collection and membership only |
| `/api/gallery/batch` | POST | Atomic selected-image favorite or collection add/remove, at most 500 image IDs |

`createGallery({icon,escapeHtml,toast,navigate,openPrompt,openModel,openWorkflow,openStudio})` exposes `render`, `mount`, `unmount`, `open(id)`. Crossflow payloads:

- Prompts: `{positive,negative,source: filename}`.
- Model: local asset ID.
- Workflow: `{name,workflow,format:'comfy-ui'|'comfy-api',source:{type:'gallery',id}}`.
- Studio: `{imageIds:[id],source:'gallery',positive,negative}` for one inspected image, or `{imageIds:[...selectedIds],source:'gallery'}` for up to 20 selected images.

The shared resource resolver is called as `resolveResources(references,{remote:false})` for ordinary detail; only the explicit lookup action passes `remote:true`.

## Persistence and bounds

Scans never read image pixel data or parse full generation graphs. Metadata is read when an image is opened, then cached against device/inode/size/mtime/ctime signature. A changed file requires rescan before old metadata or file contents can be served. Successful rescans mark absent files missing; failed or cancelled scans do not falsely mark unseen files missing. Folders with an incomplete scan are shown as unverified.

The scanner skips symbolic links, rejects overlapping roots, checks registered root identity, limits directory depth to 64 and images per scan to 250,000. Media access checks containment, intermediate links, resolved location and an open-file signature before streaming. Metadata has 1 MiB text, 4 MiB chunk, 8 MiB total decoded text, 64 embedded fields, 64 references, 4,096 graph nodes and bounded graph/resource recursion limits. Decompression uses a maximum output length.

Collections, favorites and local prompt/notes edits are WEB additions stored only in the local DB. Search includes filename/folder, annotations and previously read metadata; it does not claim to have searched unread embedded metadata.

Card previews use a `sharp` disk cache under `gallery-thumbnails`; original images remain the source for inspection/full-size viewing/Studio. Thumbnails fit inside 384 × 384 pixels, respect orientation, omit embedded metadata and use WebP. Cache keys include the immutable image ID, full indexed file signature and thumbnail recipe version. Even cache hits validate current registered-root containment and original freshness. The decoder accepts at most 64 MiB and 64 megapixels, runs at most two jobs simultaneously, deduplicates concurrent requests and limits the queue to 120 requests. Maintenance targets 256 MiB or 10,000 thumbnails by evicting oldest owned cache entries; it never removes original assets. A replaced or linked cache root is rejected.

Newly registered folders watch for changes automatically. Existing saved watch settings are preserved; Manage folders can disable or re-enable watching for each root. The selection persists across restarts; recursive filesystem events are debounced before checking the affected paths. Unsupported/unavailable watcher state is reported through `watchError`; manual rescan remains available. Watching cannot register new source roots or follow links, and AWIW's own data directory cannot be registered as a Gallery source. The browser refreshes watched lists periodically while preserving metadata editing.

Select mode can collect up to 500 loaded image IDs. Favorite and collection operations validate all IDs before one transaction. Source/filter changes clear selection. Studio handoff is limited to the provider's 20-image draft bound and uses only the explicitly selected Gallery IDs.

## Verification

`node --test tests/gallery*.test.mjs`: 18 passing focused tests as of this implementation. Coverage includes A1111, output-aware Comfy graphs, ambiguous graph handling, disabled structured LoRAs, full AIR/provider-ID preservation, compressed PNG, EXIF JPEG/WebP, malformed chunks and decompression bounds, recursive indexing, cache revision invalidation, originals preserved after annotation and source removal, root replacement/path traversal, overlapping sources, literal SQL search, paging and explicit remote-resolution gating. Additional tests use real `sharp` encoding/decoding to verify thumbnail dimensions/cache invalidation/original preservation, linked-cache rejection, real automatic watcher events and disable behavior, plus atomic multi-image actions.

`node --check` passes for the Gallery backend, parser and frontend module. Browser integration/visual checks are performed with the parent integration task. `C:\ComfyUI\output` currently contains no PNG/JPEG/WebP files, so it has not been auto-registered and no production images are fabricated.

## Explicit remaining gaps

- No file move or Windows Recycle Bin operation is exposed. Those Desktop operations need a separately reviewed file-operation flow; source removal remains index-only.
- Full-size inspection still decodes the original in the browser; the card grid now uses disk thumbnails. Image files beyond thumbnail decoder bounds remain available for original inspection but show an unavailable thumbnail.
- The generic metadata parser cannot promise every third-party Comfy custom node schema. Standard API prompt graphs and several structured LoRA patterns work; GUI-only workflow widgets are preserved for handoff but not guessed into model or prompt identities.
- XMP is captured as a bounded original field but no general XML/XMP semantic parser is provided. GIF/AVIF/video are not indexed in this Gallery iteration.
- Remote Civitai result semantics and remote failure handling depend on the common provider service. A version/AIR lookup is a resource identity, not proof that a local model file matches it.
- No raw embedded metadata is rewritten into an image. Metadata export is JSON; local edits remain distinguishable from original embedded data. Clean-copy download is browser re-encoding with a 64-megapixel limit, not lossless copying.
- Multi-select now supports Studio handoff; the Studio module owns choosing a new or existing local draft. Gallery itself never creates or submits a remote draft.

## 등록 폴더 자동 변경 감지 개선

- 새 Gallery 폴더는 등록과 동시에 변경 감시를 시작합니다. 여러 폴더를 함께 등록할 때도 같습니다.
- 감시는 최초 스캔보다 먼저 연결하지만 등록 스캔을 중복해서 실행하지 않습니다. 운영체제의 파일 변경 알림을 800ms 동안 모아서 변경된 파일이나 하위 경로만 확인합니다. 변경 경로를 알 수 없거나 알림 경로가 512개를 넘으면 전체 경로를 재확인합니다.
- 삭제된 원본은 `Missing file`로 표시하며, 기존 메타데이터·즐겨찾기·캐시 기록을 유지합니다. 같은 경로에 파일이 다시 들어오면 기존 항목을 갱신합니다.
- 기존에 저장된 감시 켜기·끄기 설정은 임의로 변경하지 않습니다. 폴더별로 감시를 끈 설정도 재실행 후 유지합니다. 감시를 껐더라도 수동 재스캔이나 앱 재실행 시의 백그라운드 재확인은 가능합니다.
- 감시 기능이 운영체제 또는 폴더에서 지원되지 않으면 `watchError`로 표시합니다. 항상 전체 파일을 반복해서 읽는 방식은 아니지만, 알림 폭주나 대량 변경 시에는 인덱스·메타데이터·썸네일 갱신 비용이 발생합니다.
- 검증은 임시 이미지 폴더에서 기본 감시, 실제 추가·삭제·복원, 일괄 등록 시 중복 탐색 없음, 감시 끄기·재실행 후 보존, 변경 하위 경로 한정, 기존 썸네일 재사용을 확인했습니다. 사용자 원본 및 실제 데이터베이스는 변경하지 않았습니다.

# Supporting model library

Implemented `Assets > Components` for VAE, text encoders, CLIP Vision, ControlNet, upscalers, embeddings, and adapters. Model files remain at their original locations and share the existing Assets index and SHA256 cache with Model Hub.

## Product behavior

- New installations initially show Models and Gallery. Registering a Comfy environment activates Components. Activation persists when Comfy stops or a registration is removed.
- Settings > General > Supporting models offers automatic, always show, and hide. It also supports people using another generation tool.
- Opening Components or discovering folders never starts a file scan. Users select the default/extra/manual folders and explicitly register and scan them.
- Discovery resolves the saved Launcher configuration, including extra model path YAML files. Existing parent registrations are reused without duplicating asset identities. Conflicting parent/child source registrations return an actionable error.
- Initial SHA256 calculation runs sequentially, supports pause/resume, and yields to foreground work. A restart leaves unfinished work paused.
- A calculated SHA256 is a file fingerprint, not proof of an official release. Hub compares it against the selected official file. Cached hashes are only reused while the local file identity remains valid.
- Enabling Components separates supporting files from Models; hiding it restores the inclusive Models scope. Source counts and selected folders follow that scope.

## Verification

- Full suite: 2,212 tests, 2,210 passed, 2 skipped, 0 failed (`.development/legacy/tmp/components-full-tests-final.log`). An existing timing-dependent console ownership test was made deterministic with an explicit fixture release barrier.
- Isolated backend tests exercise actual files, scanning, hashing, cached proof reuse, changed-file invalidation, registration reuse, and pause/resume.
- Live browser: Comfy already registered and stopped; Components appeared automatically. Discovery displayed both `C:\ComfyUI\models` and `D:\models` supporting folders. Hide reduced Assets navigation to Models/Gallery; automatic was restored and Components returned.
- Live user folders were discovered but not registered or scanned automatically. Current Components library is empty until the user chooses folders and starts scanning.
- Live screen: `components-library-2026-09-27.png`.
- Browser end-to-end in an isolated server: selected two tiny valid VAE/text-encoder files, registered their folders, completed real scanning and SHA256, filtered by type, opened detail and returned to Components. Both showed a computed fingerprint without claiming an official match. Light-theme 1280×720 screenshot: `components-scan-fixture-2026-09-27.png`.
- Two display issues found during that browser pass were corrected: completed jobs no longer show the last file's byte count as if it were the whole job, and component detail folders remain visible even when their source is excluded from Models. Follow-up UI/detail tests: 54/54 passed.

## Folder selection follow-up

- Select all / Clear selection operate on every eligible discovered or manually added folder. Missing and excluded folders remain unselected.
- Checkbox changes update the existing controls instead of rebuilding the list. Polling also preserves keyed list scroll positions, outer scroll, and focused controls.
- Live browser verification while the user's hash job continued: 17 selectable folders, bulk selection/clear, then the final two folders checked consecutively. The list stayed at scrollTop 1036 before and after polling. No scan was started or canceled by that check.
- Evidence: `components-selection-scroll-2026-09-27.png`; component UI tests 14/14.

## Image analysis follow-up

The intended source choices are manual writing, one of three AI candidates, or a complete prompt analyzed from reference images. The chosen source becomes an editable draft. Materials and random recipes then remix that complete source, replacing relevant existing attributes and their dependent wording while retaining other content. The original analyzed source and the resulting remix should remain separately recoverable.

The separate follow-up now implements this source-first flow; see `prompt-source-remix-2026-09-27.md`. Simply concatenating selected material text is not treated as a completed remix.

## Hashing after external file moves

The folder watcher could index files pasted into another registered folder, but component hashing only used the initial preparation job's fixed queue. Newly indexed files remained `idle` and the UI displayed Hash pending indefinitely. Components now reconcile pending available revisions after watched scans and file actions, and at startup. New work is appended to an active hash job or starts a sequential follow-up job. Explicitly paused work still requires Resume; missing files and failed revisions are not repeatedly hashed. The shared library revalidates the actual file signature and computes SHA256; a matching name or size is not used as identity proof.

The Components screen reads idle registered libraries every 15 seconds and active scans/hash jobs every 1.8 seconds while visible. New scans replace stale completed-job progress. Missing file records remain visible but do not imply that hashing is queued for an absent file.

Regression verification includes an actual filesystem rename between two registered, watched component folders through `createApp`. Before the fix, the destination stayed available with an idle hash; afterward its SHA256 matched the original file's bytes without a second manual preparation request, while the original record became missing. The focused Components, video UI and shared DOM run passed 74 tests at this checkpoint. Production diagnosis found four available files with idle hashes after the earlier 76-file preparation had completed; live catch-up verification is pending application.

Final focused verification passed 125 tests, including startup catch-up without rescanning, pause/restart/resume, newly queued file revisions, obsolete removed records/sources, failure retry boundaries, SHA priority, supplementary hashing and Model Hub inventory. Log: `.development/legacy/tmp/video-components-final-tests.log`. The pending production file identities were recorded in `.development/legacy/tmp/components-pending-before-fix.json` for comparison after application.

After the user restarted AWIW, automatic catch-up computed all four missing SHA256 values with zero failures: Gemma 3 12B FP8 text encoder, LTX23 video VAE, LTX23 audio VAE and Wan 2.1 VAE at their new C: locations. No manual hash-start request was needed. The visible Components page updated to Preparation complete, 4/4 files and Fingerprint ready without another refresh. ComfyUI was restored with the saved MyComfyUI preset. Evidence: `.development/legacy/tmp/components-move-hashes-applied-proof.json` and `.development/legacy/tmp/components-hashes-recovered.png`. Original files and missing-file records were not deleted.


## Components screen cleanup (2026-10-03)

The library now separates type navigation, a compact file list and the selected file inspector. Selecting a row stays in Components; the inspector offers the existing full asset detail and reviewed file-management actions. Full filenames, paths and SHA256 appear once in the inspector rather than repeatedly across every row.

Folder choices display their full paths, distinguishing identical folder names on different drives. A single registered folder or ComfyUI environment uses a static label. Status and name/date sorting use the existing bounded query API. Type counts reflect the search/folder scope; the file count reflects the selected type/status. Missing files remain visible and retain any previously recorded fingerprint with an access/verification caveat.

Folder registration opens in a modal, keeping the library in place. Folder discovery remains read-only, and registration/hashing still require an explicit action. Opening a filter or native folder picker postpones quiet refresh; IME composition, focus, selection and scroll preservation remain intact. Explicit filters and pagination reset only the file list scroll.

Presentation is isolated in `src/components-browser.js`; `src/components.js` retains requests and action ownership. `GET /api/components` now requests the existing summary projection, while full detail still returns inspection metadata. The current 60-item page decreased from 185,532 to 141,861 response bytes without changing the 79 library records or their hashes.

Verification:

- Combined Components backend, watcher, UI and common choice-picker checks: 51 passed, zero failed.
- Live 1920x1080: three columns, page controls visible, no outer/horizontal overflow. 3840x2160: workspace width capped at 1900px. 1280x720: inspector moves below the list; filters remain usable.
- Live type filtering, missing-file filtering, sort, pagination, keyboard selection, full detail/back, reviewed file dialog, folder modal/Escape and single-environment display checked. No production registration, hashing or file changes were triggered.
- Restart applied the summary route; AWIW is running and ComfyUI is ready with the original MyComfyUI preset and an empty queue.
- Screenshots and runtime proof: `.development/legacy/tmp/components-cleanup/` (before, after, missing file, folder dialog, 4K, narrow viewport, validation JSON).

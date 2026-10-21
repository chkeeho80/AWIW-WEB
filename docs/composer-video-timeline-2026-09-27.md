# Video Composer: clips and timeline

> Historical implementation record. Arrange Clips was removed from Video Composer on 2026-10-21. New work focuses on a single video; earlier multi-clip works retain read-only viewing, playback and export. The editing instructions below describe the earlier implementation. See [the current workflow](video-single-workflow.md).

The Video workspace now organizes generation around a saved project. Its media bin, preview, scene inspector and timeline share the existing Wan 2.2 and LTX 2.3 generation service. A new project starts with an empty timeline and one generation draft. The previous browser draft becomes that scene when no saved project exists.

## Working with clips

- Generate videos into the clip bin. Previewing a result leaves the timeline and generation settings unchanged.
- Drag clips from the bin into the timeline, then drag to reorder. Add and earlier/later buttons provide a keyboard alternative.
- Duplicate a placement and trim each occurrence independently. Removing a placement preserves the original video.
- Add videos from Gallery, or send a video from its asset detail to the composer. Import adds a registered asset reference to the bin for explicit placement. Gallery still images remain usable as generation starting images.
- Continue from the selected timeline clip's trimmed end. The generated result records the source identity, revision and endpoint, then arrives in the bin.
- Play and export only the explicitly arranged timeline. Multiple generation setups remain independent of final edit order.

Continuation provides an image reference. It does not reuse a prior diffusion latent state or guarantee a seamless shot, character identity or camera motion. Export makes hard cuts with MP4, WebM, AVI or animated WebP output. MP4, WebM and AVI retain source audio with the same trims as their video, including silent intervals for silent clips. Animated WebP cannot contain audio. [A single separate soundtrack](video-composer-soundtrack-2026-10-03.md) is now supported for timeline preview and export. Transitions and multiple independent audio tracks remain outside this release. An MP4 preview remains available for formats that browsers cannot seek reliably.

## Persistence and ownership

Project plans, immutable generated takes and exports are separate records. The server stores projects under `comfy/video-projects` in the app data folder. Autosave uses revision checks. Failed saves retain browser recovery data; a conflicting view cannot silently overwrite the saved project.

Project generation and export are server operations with their own status. Restarting marks unfinished work interrupted and preserves completed takes; it never automatically resubmits a potentially accepted generation. Stopping a sequence uses the existing exact-job cancellation API. Other ComfyUI jobs are not globally interrupted.

Project-referenced generation jobs are retained beyond the general recent-job limit. Output preparation accepts only recorded, environment-owned jobs; it streams videos into a private cache without allocating a video-sized JavaScript buffer. Final exports and their clip manifests live in `comfy/video-project-media`, and their HTTP endpoint supports byte-range playback.

The current bounded limits are 96 generation drafts, 40 results per draft, 96 timeline placements, 500 imported bin entries, 32 exports per project and 300 saved projects. Export is limited to one hour, at most 60 FPS and 8 megapixels per frame. Each source clip is prepared sequentially on CPU using the already bundled FFmpeg. The download cache accepts individual clips up to 4 GiB. These are application bounds, not promises that every source model can generate such lengths or resolutions.

## Internal boundaries

- `comfy-video-projects.mjs`: project persistence, revisions, scene/take provenance, sequential generation, restart recovery and export jobs.
- `comfy-video-project-media.mjs`: media probing, reference-frame extraction and CPU trim/normalize/concatenate operations.
- `comfy-video-asset-resolver.mjs`: registered Gallery video identity and original-file revision checks.
- `comfy-video-output-cache.mjs`: bounded streaming of owned ComfyUI outputs.
- `comfy-video-service.mjs`: existing live catalog and model-specific workflow compilation/submission.

Direct project operations are available through `comfy.videos.projects`; HTTP is an adapter over the same service. Project run and export events feed the existing Tasks and Activity services.

## Verification

Automated coverage exercises durable drafts, stale revisions, candidate ownership, immutable settings, sequential jobs, cancellation during submission, delayed output finalization, continuation dependencies, restart interruption, private storage, cache shutdown, real FFmpeg trims/concatenation and HTTP integration.

A separate local test application reused the previously verified LTX and Wan paper-boat clips: trimming to two ranges and exporting produced a 512 × 320, 24 FPS MP4 lasting 1.875 seconds. The actual HTTP output returned correct HEAD and 206 byte-range responses.

A live continuation run extracted the first clip's trimmed endpoint, registered it as an image source and generated a new LTX clip (256 × 256, 9 frames, 2 steps). Its completed take retained the exact parent prompt ID and image-to-video settings. Browser checks confirmed ordered trimmed playback, reordering, persistence across reload and a fitted preview at 1280 × 720; narrow layouts were also checked.

Focused regression checks passed 99 tests. A final fractional-frame-duration trim fix added another regression, and all 25 Video UI tests passed afterward. The broader Comfy/activity/gallery/video-HTTP suite passed 1,038 tests with one skip after excluding `comfy-terminal.test.mjs`: its existing Windows running-child teardown hit `taskkill` Access denied and left its test process hanging. That fixture directly uses the terminal service and does not exercise the new video services; only its verified test processes were stopped. Logs and live-run records are under `.development/legacy/tmp/video-timeline-*`.

After the approved server restart, the production environment reconnected with its saved MyComfyUI preset. The project API responded, Wan and LTX catalogs both reported available, and the generation queue was empty. The user's existing Comfy canvas was not refreshed.

## Save reliability and video controls follow-up

The default API save path formerly contained `%date:yyyy-MM-dd%`, which ComfyUI's browser expands but its direct API does not. On Windows, SaveVideo could fail after sampling and decoding because the literal colon was invalid. The compiler now writes a concrete local calendar date. Local output folders are checked for valid names, containment and write access before image upload or generation submission. Unknown remote output locations remain explicitly unchecked.

Generation first saves its canonical MP4. Choosing WebM, AVI or animated WebP starts a separate CPU conversion with a durable delivery record. Converted files are copied to the same accessible local output subfolder using exclusive names. If conversion or local copying fails, the original MP4 remains usable; the UI distinguishes conversion failure from generation failure and keeps any successfully converted private download. Delivery resumes after interruption without resubmitting GPU work. Animated WebP has explicit duration, frame, pixel and output-size bounds to avoid an unexpectedly large allocation.

Each scene can select installed LoRAs through the existing asset picker. Basic mode links model/text strengths; Advanced exposes separate strengths and Wan high-/low-noise targeting. This checks installed filenames and runtime node capability, not the contents or compatibility of an arbitrary community LoRA.

Duration in seconds is primary. FPS changes recalculate a legal model frame count and show the actual resulting duration. Exact frames and sampling settings remain under Advanced. Memory mode, manual model release and the project-level automatic release switch remain in the fixed toolbar. Automatic release runs once after the selected scene sequence, not between its scenes, and is skipped while other jobs or submissions are active. It uses ComfyUI's `/free` unload/cache request; it does not reset the GPU driver, reboot Windows, or clear other applications' allocations. The next generation may load weights again from disk.

Storage inspection resolves the selected files through the configured ComfyUI roots and extra paths. Windows physical-disk identity determines HDD/SSD; unavailable inventory stays unknown. A confirmed HDD selection shows a loading notice. Execution stages use the observed node class and measured sampler progress; loading and transfers before the first sampling step do not invent a percentage.

New focused modules are `comfy-video-output.mjs` (save preflight), `comfy-video-delivery.mjs` (format delivery), `comfy-video-memory.mjs` (idle release), `comfy-video-storage.mjs` (resolved disk type) and `comfy-video-stage.mjs` (observed execution stage). These remain callable services behind HTTP adapters.

Follow-up verification includes real FFmpeg conversions for all four formats, byte-range playback, restart delivery, default-folder failure prevention, native LoRA graph wiring, project persistence, busy-queue release guards, sequence-level automatic release and UI interaction tests. A broader Comfy/Composer/server/activity run passed 1,190 tests with one skip; the previously documented terminal teardown fixture was excluded. Separate browser checks used the existing paper-boat test project, confirmed duration/FPS calculation, manual unloading, and exported two trimmed takes to WebM without GPU generation.

The final focused suite passed 137 tests after delivery-stage and single-clip conversion refinements. Full, unchanged single-scene delivery now directly encodes the chosen format once; it avoids an extra H.264 intermediate. AVI/WebP preview copies preserve the original MP4 bytes.

Production application was completed after the user launched `start.cmd` outside the tool sandbox. The restricted tool-launched server was stopped because it could not write the configured D: output folder or query Windows disk inventory. The normal launch passed a real default-folder preflight, classified all four selected Wan components as HDD, accepted the idle memory-release request, and served the recovered MP4 with HTTP 206 and the correct file size. The original failed take remains preserved; a save-only recovery using 14 cached upstream nodes is a separate completed selected take. Evidence is in `.development/legacy/tmp/video-fixes-applied-proof.json`, with pre-repair records backed up under `.development/legacy/tmp/video-save-repair-backup-*`. The user's canvas was not refreshed.

## Workspace layout and project controls follow-up

The workspace orders takes, scene settings and output from left to right. Its maximum width is 1680 CSS pixels, so large displays retain useful whitespace rather than stretching the preview. The player follows the selected take's recorded dimensions and then its actual video metadata; changing the current draft does not distort a previous take. The timeline and generation controls remain available while each column scrolls independently.

Project and Comfy environment selectors share an accessible in-app picker. A single selected choice becomes plain text; multiple choices use a bounded list with keyboard navigation. Environment pickers in Model Hub and the other Comfy pages use the same behavior. Project autosave status is beside the project name, with a manual Save action for pending changes. LoRA advanced weights appear only when there is a LoRA to configure.

`POST /api/comfy/environments/:environmentId/video/projects/:projectId/takes/remove` accepts `{revision, sceneId, promptId}` and returns the updated project. It removes a terminal take from the project only, preserving its output files and generation history. Active work, stale revisions and continuation dependencies block removal. Candidate ordinals remain stable after removal, including legacy projects; a later take never reuses a removed number. The UI confirms removal before invoking this operation.

The focused regression run passed 161 tests; after adding actual portrait-media coverage and preserving open environment pickers during polling, the final UI/picker run passed 46 tests. A separate local app using existing paper-boat clips verified manual save, removal cancellation and confirmation, stable Take 2 numbering and reload persistence. Browser checks covered 1280 × 720, 1920 × 1080 and 3840 × 2160, both themes, and the multiple-project popup; no browser errors were observed. Evidence: `.development/legacy/tmp/video-workspace-picker-1080.png` and `.development/legacy/tmp/video-workspace-*-tests.log`. These checks did not submit GPU generation or mutate the user's production project.

The user restarted AWIW using `start.cmd`, and the saved MyComfyUI preset was started successfully afterward. A deliberately invalid, non-mutating removal request returned the new route's expected HTTP 400 revision validation. The project revision and both original takes remained unchanged, ComfyUI reported running and owned, and its queue was empty. Evidence: `.development/legacy/tmp/video-workspace-applied-proof.json`. The user's browser canvas was not refreshed.

### Thumbnail polling and save-status alignment

Take thumbnails were being rebuilt on each poll because raw template markup was compared against browser-normalized `innerHTML`. Takes now use keyed reconciliation. Stable thumbnail media keys also retain the complete video parent chain in the take list, recent generations and timeline when status or selection changes. A changed media URL still replaces the relevant element. Tests assert element identity, continuous DOM attachment and playback position across repeated polls and real status changes. Project save status now follows New project in the same toolbar row. The focused video UI suite passed 36 tests.

### Completed generation time

Completed results retain a visible generation duration in the preview, take list and recent generations. It is calculated from the job's recorded execution start and finish, not the current clock, media playback duration or submission time. Queue wait and submission preparation are excluded; ComfyUI model loading, sampling, decoding and original MP4 saving are included. A later delivery conversion or sequence export is a separate operation. Missing or invalid execution timestamps do not produce an invented duration.

The user's latest Wan job was inspected without playing its media or resubmitting work: 512 × 768, 241 frames at 16 FPS, 20 sampling steps, and 983.460 seconds from execution start to finish. The ComfyUI terminal independently reported 00:16:23. These are observations for this configuration, not a comparative performance benchmark.

The focused Video UI suite passed 39 tests, including stable timing across refresh/reselection/remount, exclusion of queued time, invalid timestamps, and late timing recovery without resetting the player. A separate paper-boat test project verified the duration in the preview and take/history cards at 1920 × 1080 and 1280 × 800. The production server serves the updated UI directly; no server restart or new GPU generation is needed.


## Clip timeline and existing video assets — 2026-09-28

Schema 2 separates `scenes` (internal generation plans/results), `clips` (imported bin references) and `timeline` (ordered placements). Placements carry independent IDs/trims and a source union: `{kind: "job", promptId, fileIndex}` or `{kind: "asset", assetId}`. Probe metadata and file revisions are obtained by the backend, not accepted from client URLs. Generated results never auto-replace timeline placements.

Existing schema 1 projects migrate selected completed scene takes and their order/trims into a timeline once, without probing online or touching original media. All generation plans, candidates and exports are retained. Empty timelines remain empty after saving and restarting. Gallery imports use the shared asset record; no separate video library or duplicate original is created. Removing a placement or imported bin entry never removes the asset. Original asset deletion remains a separate explicit Assets operation; missing or changed originals cause an actionable error instead of silently changing the edit. Previously exported videos remain available.

Imports, playback, continuation frames and CPU exports accept only recorded source identities. Gallery root identity, containment, symlinks, current indexed file signature and source revision are checked. Preview URLs pin revisions, as do export manifests and continuation provenance. Job results retain environment ownership checks. Media operations use the existing bounded serialized FFmpeg queue. Disabling B-frames for normalized intermediate clips prevents timestamp overlap from shortening concatenated short clips.


Verification for this revision: the combined project/media/import/Gallery/HTTP/ownership suite passed 199 tests; after the final UI race and duration/input fixes, all 53 Video UI tests passed. Browser checks at 1920×1080 and 1280×800 confirmed importing a registered Gallery video, Gallery-to-Composer handoff, native drag insertion and reordering, duplicate placement, live independent trimming, saved-state restoration and ordered playback. The isolated paper-boat fixture exported a mixed generated/asset timeline of four placements at 512×320, 24 FPS, lasting 3.625 seconds; HTTP HEAD and 206 byte ranges passed. No GPU generation was run for this change. Production project JSON was backed up before application; server restart is required to load the new project/media services.

### Clip titles and one clip bin

Clip titles belong to the project presentation layer. `clipNames` stores `{source, name}` overrides using the same recorded source identity as the timeline. Renaming a clip updates that source's bin title and its placements without rewriting job names, generation settings, media filenames, pinned source revisions, trims or historical export snapshots. Names persist through the existing revision-checked project save service. New imported bin entries receive a server-recorded `addedAt` timestamp; older unknown timestamps are not invented.

The bin combines imported videos, project generation results and remaining generation history into one deduplicated list. Newest, oldest and name sorting apply to the entire list, alongside a status filter. Sorting and filtering affect presentation only and retain the current preview and timeline order. Their preferences stay in local browser storage.

Verification: 58 Video UI tests, 45 project-service tests and 18 Video integration tests passed. The isolated paper-boat browser fixture confirmed that renaming one source updated three placements while preserving their separate trims; names and sort preferences survived reload. Filtering left the timeline unchanged, and a renamed history clip kept its title when dragged onto the timeline. The browser reported no errors. Screenshot: `.development/legacy/tmp/video-clip-names-verified.png`. Production media was not played or modified, and no GPU generation was submitted. The production project was backed up under `.development/legacy/tmp/video-clip-names-pre-apply`; AWIW restart is required for the new server-side title persistence.

After the user restarted AWIW, the production API exposed `clipNames`, served the new bin UI, and returned HTTP 200 health. The existing project's revision remained 35, with both candidates and both timeline placements preserved. ComfyUI was not started and the user's browser was not refreshed. Evidence: `.development/legacy/tmp/video-clip-names-applied-proof.json`.

### Removing generation history from the clip bin

The merged bin formerly offered no removal action for history-only cards. Removing a project take also let it return immediately through the history fallback. Projects now persist `hiddenJobIds` through revision-checked saves. Removing a terminal history card excludes it from that project's history fallback; removing a project take records the same exclusion. Existing candidates that still belong to a generation setup remain visible. Other projects, original files, recorded jobs, Activity diagnostics and exported sequences retain their records.

Removal requires an owned terminal Video job and successful server acknowledgement. The UI keeps the item visible while saving and on a failed request, supports cancellation, and retains exclusions after polling, reload and restart. Active jobs and clips with existing editing dependencies keep their existing protection.

Verification: 62 Video UI tests, 51 project-service tests and 19 Video integration tests passed. An isolated failed paper-boat history record was canceled, removed, then checked after browser reload and polling. The record remained accessible through the job API while absent from the bin; all five timeline placements remained intact. The browser reported no errors. Screenshots: `.development/legacy/tmp/video-bin-removal-confirm.png` and `.development/legacy/tmp/video-bin-removal-verified.png`. No production job was removed, no user media was played, and no GPU generation was submitted. The production project was backed up under `.development/legacy/tmp/video-bin-removal-pre-apply` before requesting the server restart.

After the user restarted AWIW, health returned HTTP 200, the production project exposed `hiddenJobIds`, and the new removal UI was served. Revision 35, both project candidates and both timeline placements were unchanged; the user's failed history entry was left for them to remove with the new control. Evidence: `.development/legacy/tmp/video-bin-removal-applied-proof.json`.

### Generated audio, preview and sequence preservation — 2026-09-28

LTX exposes an explicit Generate audio control beside Scene & motion, the audio VAE selection, and Audio on/Silent video state. Empty legacy selections can use an installed exact catalog default when audio is enabled; explicit user choices remain untouched. The project draft, browser recovery, generated take settings and workflow all retain the audio choice independently. Main video playback and sequence playback keep native volume/mute controls; only thumbnail videos are forcibly muted.

Sequence export trims audio to the same source intervals and frame-rounded output durations as video. It inserts silence for silent clips, late audio starts and early audio endings. Normalized PCM segments avoid per-clip compressed-audio priming gaps, then the assembled audio is encoded once for MP4. MP4 uses AAC, WebM uses Opus and AVI uses PCM. Single-scene delivery still avoids an extra intermediate video encode. WebP is explicitly silent, while its MP4 companion may contain source audio. New export records expose `hasAudio`, and companion records expose `previewHasAudio`; these are derived from media, not draft settings.

Real FFmpeg checks used synthetic tones and silent colored clips to verify trim boundaries, audible frequencies, silent intervals, sample rate/channel layout, delayed audio, source preservation and all delivery formats. Browser checks in an isolated paper-boat project verified audio selection, ready state, durable save/reload and the 1920 × 1080 layout with no console errors. Evidence: `.development/legacy/tmp/video-audio-settings-verified.png`. No user media was played and no GPU generation was submitted; actual LTX sound quality remains for the user's generation test.

Final focused regression: 229 tests passed across graph compilation, local audio-model headers, project persistence, FFmpeg media/delivery, runner integration, Model Hub, UI, storage, memory release and source/cache ownership. Log: `.development/legacy/tmp/video-audio-final-tests.log`. Production project backup before application: `.development/legacy/tmp/video-audio-pre-apply/project.json` (revision 36, two candidates and two timeline placements). AWIW restart is required to load the backend changes.

After the user restarted AWIW, MyComfyUI was started with the existing saved preset. The live Video catalog exposed audio support and the installed audio VAE. The production prepare endpoint verified local model/VAE headers and returned an audio-connected graph without submitting generation. Existing project revision 36, two candidates and two timeline placements were unchanged; the Comfy queue was empty. Evidence: `.development/legacy/tmp/video-audio-applied-proof.json`. The user's browser canvas was not refreshed.

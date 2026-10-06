# Music Composer — first YuE2 integration

The `composer/music` workspace uses native ComfyUI YuE2 nodes. No community node pack, second execution engine, or extra Python environment is installed.

## User flow

- Start from one of 24 visible theme/hook examples or your own text. Shuffle an idea and its musical sound together, or shuffle writing materials and sound separately. Keep chosen materials fixed; manually entered theme/hook and selected materials are automatically kept. Existing authored theme/hook and language migrate as kept values.
- Choose one of 12 editable musical styles plus vocal character, instruments and pace, or retain a custom style description verbatim. Guided overrides replace the corresponding preset ingredients rather than stacking contradictory voices, instruments or BPM values. Individual sound choices can be kept during shuffle; the separate full-style lock also protects sound during AI suggestions.
- Ask the existing local AI for three song ideas before writing lyrics, or request three lyric candidates in different scene, story and metaphor directions. Inspect each option and explicitly apply it. Applying an idea keeps authored lyrics and locked choices; applying lyrics alone keeps the musical style. Refine an existing draft and undo the last AI application, including material and sound changes. A changed draft requires explicit replacement before an older result is applied. Materials guide AI writing; YuE2 receives the final style and lyrics.
- The draft is retained in browser storage independently of ComfyUI availability.
- Select an installed YuE2 checkpoint. The live schema determines supported saving formats (currently FLAC and MP3), missing nodes, and valid settings.
- Full planning produces melody/chords; Melody produces a melody plan; Off skips the symbolic plan. Maximum duration is a ceiling, not an exact requested song length.
- Generate, follow progress, cancel owned work, listen, download, restore generation settings, or open the executed workflow in Workspace. Each job retains the exact settings and graph submitted, separate from later draft edits.
- Output goes to the selected ComfyUI output root under `AWIW/Music/yue2/<date>/` by default, or a validated relative subfolder. Model release uses the shared idle-queue guard.

## Boundaries

`backend/comfy-music-workflow.mjs` validates settings against native schemas and compiles both the API prompt and editable graph. `backend/comfy-music-service.mjs` exposes catalog/prepare/generate operations independently from its HTTP adapter. The existing Comfy service owns submission, cancellation, history, progress, output caching and shutdown.

Routes under `/api/comfy/environments/:id/music/`: `GET catalog`, `POST prepare`, `POST generate`, `GET jobs`, `GET jobs/:promptId`. Playback and download use existing owned-result endpoints. `POST /api/comfy/environments/:id/memory/release` reuses the queue-aware release service. There is no external MCP server yet.

The generated-duration output of `YuE2GenerateMusic` drives `EmptyYuE2LatentAudio`; it is not replaced with the user duration ceiling. Sampling follows the official Comfy template and decoding is tiled. Save-path validation happens before submission.

## Scope

This version supplies manual and local AI lyric authoring, lyrics-to-song generation, recording history, and Music assets. Reference-audio covers, score/piano-roll editing, stems, training, music LoRAs and automatic best-of-N audio ranking are not implemented.

## Music assets and writing service

`assets/music` scopes the existing Gallery record and source system to audio. FLAC, MP3, WAV, OGG, OGA, Opus, M4A and AAC are recognized. Cards and detail pages play the original file; unsupported browser codecs keep a download action. Duration, sample rate, channels and embedded generation metadata come from bounded FFprobe reads. Images and Videos exclude audio in their counts, filters and searches. Files are not copied into a second library.

For AWIW music with an embedded recipe, the detail page shows the generation-time lyrics/style and can send those recorded settings to Music Composer. Other audio is playable without inventing missing generation settings. Search, favorites, collections and shared move/delete operations use the same asset identity.

`backend/music-ai.mjs` receives `promptAi.runtime`; it does not create a second inference runtime or download models. The selected first Prompt AI model writes the lyrics. Runtime scheduling serializes work with Prompt and reference analysis. The service owns its persistent request snapshots, candidates, cancellation and restart recovery in `music-ai.sqlite3`. Closing it does not close the shared runtime.

The HTTP adapter provides `GET /api/music/ai/status`, `GET|POST /api/music/ai/runs`, `GET /api/music/ai/runs/:id`, and `POST /api/music/ai/runs/:id/cancel`. The request kinds are `ideas`, `draft` and `refine`. Ideas return structured materials and style without lyrics; the other kinds return lyrics and style. Requests appear in shared Tasks and Activity with a Music Composer destination and distinct idea/lyric/refinement labels. Candidate generation is separate from YuE2 audio generation and never replaces the browser draft automatically.

Each lyric candidate receives a concrete independent plan. Substantial line overlap, recycled refrains and near duplicates are checked while allowing the requested shared hook. A conflicting candidate gets at most one corrective inference; a second unsuitable result remains a visible error. No new inference runtime, dependency, audio ranking or automatic song generation is added.

Model source, pinned revision, file hashes, size, installation and license are documented in [YuE2 source verification](yue2-model-source-verification-2026-09-28.md). Upstream weights are CC BY-NC 4.0; the Hub displays that restriction.

## Validation

Focused tests cover native contracts, graph roundtrip, duration wiring, capability failures, preflight, immutable job settings, environment isolation, restart recovery, draft persistence, stable audio DOM during polling, manual release and audio byte-range transport. The final Music UI suite passed 11 tests, including stable toolbar labels through blur/change and submission. Concurrent first playback requests share one complete output transfer; partial cache files are never published.

On 2026-09-28, after the user restarted AWIW, the saved MyComfyUI preset started successfully. Production Model Hub reported the downloaded INT8 checkpoint verified by SHA256. Assets had one current matching file with a ready hash; no rescan or second download was needed.

Actual generation through `#composer/music` used original English test lyrics, acoustic-pop styling, Full planning, 32 sampling steps and a 20-second ceiling:

- Job `16190417-720a-4688-a6d7-e80045bf7bc0`: completed in 27.235 seconds; `D:\Output_Backup\AWIW\Music\yue2\2026-09-28\Music_00001.flac`, 1,691,645 bytes, 20 seconds, 48 kHz stereo.
- Job `40983036-31f6-4811-be55-3a4fe6249439`: second format check completed in 8.313 seconds with a new seed; `Music_00002.mp3` in the same folder, 594,954 bytes, 20 seconds, 48 kHz stereo. This is a second warm run, not evidence of a general performance guarantee.
- Browser audio playback advanced without a media error. Completed history and the draft were restored after reload; Use these settings restored the actual recorded seed. MP3 downloaded through the owned-result endpoint matched the original SHA256 (`c00af1b69b1736d2776b4f219b0c11b21aeaccad4cd286467b0c388cabd2abb6`). FLAC byte-range playback returned HTTP 206 with the requested 1,024 bytes.
- The queue was empty after validation. Release models was invoked through the Music UI. No third-party node pack or Python dependency was installed.

This verifies execution, transport and persistence; subjective musical quality and broader language/style coverage still need user evaluation.

## Music assets and AI authoring validation

The authoring/library update passed 205 focused regression tests across music generation, authoring, Gallery media scopes, navigation and activity. After the final unchanged-refinement guard, the affected AI service/HTTP and composer UI suites passed 38 tests. These counts overlap; they are not additive.

An isolated server on port 4174 reused the installed Qwen3 8B model files and scanned the two existing Music outputs without changing the production draft or generating new audio. Browser checks covered Music playback, recorded settings handoff, style selection, material randomization, candidate application and draft retention after reload.

- Three Korean lyric candidates completed with distinct verses and refrains. Applying only lyrics preserved the selected musical style.
- A specific refinement request added a letter-writing/paper-boat scene and expanded the chorus to four lines while keeping the requested hook. It completed in 13.173 seconds on this PC; this is an individual inference measurement, not a performance promise.
- A vague line-length refinement returned unchanged text. The service made one corrective attempt and then reported that no refinement was produced, preserving the draft. It never presents a new title or whitespace change alone as a completed refinement.
- AI request history survived preview-server restarts. The user still chooses which candidate to apply; lyric quality and instruction following depend on the local model.

After the user's restart, the production Music AI endpoint reported the shared Qwen3 8B model ready. The saved MyComfyUI preset was restored with an empty generation queue. Music assets indexed both existing recordings as available/ready (FLAC 20 seconds, MP3 20.04 seconds, 48 kHz stereo) and recovered their recorded style, lyrics, planning and seeds. No new audio was generated during this application check. Verification screenshots are `.development/legacy/tmp/music-assets-proof.png` and `.development/legacy/tmp/music-ai-authoring-proof.png`.

## Easy authoring update — 2026-09-30

The authoring area now separates visible written examples, guided sound selection and local AI suggestions. Shuffle changes unlocked choices without touching lyrics. The browser draft also retains the sound ingredients and locks; custom style text is preserved rather than interpreted into invented settings. Individual sound locks apply to shuffle, while the full-style lock applies to both shuffle and AI suggestions. All AI applications remain explicit and reversible.

Lyric candidates plan a brief concrete outline before writing. Unlocked writing materials are starting points; locked values and the selected language remain constraints. Each candidate follows a scene, developing story or central metaphor plan. Similarity correction is limited to one additional attempt per candidate. The Music generation request body has a bounded 256 KiB HTTP allowance so valid Korean lyrics are not rejected by the former 8 KiB transport limit; service character limits remain unchanged.

Validation: 120 focused tests passed across authoring, Music HTTP, native Music workflows and lifecycle, playback transport, and Activity. Cases include preserved manual lyrics and style, compatible sound compilation, old-draft migration, locks, ideas application/undo, meaningful overlap correction, long Korean request transport and oversized input rejection.

An isolated preview reused the installed Qwen3 8B files, leaving the production draft intact. Three Korean song ideas completed. Actual lyric generation exposed weak story/metaphor adherence despite distinct wording; after clarifying unlocked constraints and moving the concrete outline before lyrics, the final three ready candidates used a waiting scene, an encounter story, and a folded-map metaphor that appeared in the chorus, bridge and outro. This is one verified brief, not a quality guarantee across topics or models. Evidence is `.development/legacy/tmp/music-easy-live-ideas.json`, `.development/legacy/tmp/music-easy-live-lyrics-outline.json`, `.development/legacy/tmp/music-easy-authoring-proof.png` and `.development/legacy/tmp/music-easy-candidates-proof.png`.

Browser validation at 1920×1080 and 1280×720 verified the controls and absence of horizontal overflow. Existing audio generation contracts were covered by regression tests; this authoring update did not generate a new song or add another music engine.

## Current materials versus existing lyrics — 2026-09-30

New song ideas and lyric candidates now use the current theme, hook, musical style and writing direction. Existing lyrics remain in the saved request snapshot for change detection, but are excluded from the model's writing input. Only refinement uses the existing lyrics as its source. Shuffle keeps manual lyrics until the user applies a replacement; old drafts without lock metadata no longer acquire implicit theme or hook locks.

The service/HTTP suites passed 34 tests and the authoring UI suites passed 35 tests. Coverage includes changed materials with an old lyric still present, unchanged-request application, manual edits while a request is running, undo, explicit locks and migration of drafts without locks.

An isolated Qwen3 8B check used old sea-themed lyrics alongside a new bakery brief. All three completed lyric candidates followed the bakery topic, with scene, story and metaphor approaches; the original lyrics remained in the stored snapshot and were absent from every model request. The idea check produced two bakery ideas and rejected one repeated option after its bounded correction, exposing a partial result rather than claiming three distinct ideas. Evidence is `.development/legacy/tmp/music-current-topic-live-proof.json` and `.development/legacy/tmp/music-current-topic-live-ideas-proof.json`. No audio was generated and production AI history was untouched.

## Applying song ideas to Lyrics — 2026-09-30

Song ideas now include a sectioned lyric draft alongside their writing materials and musical style. Use this idea applies the candidate's lyrics, unlocked materials and unlocked style as one reversible change. This replaces the former materials-only application, which left Lyrics unchanged even after a candidate was selected.

Historical idea requests remain readable. Selecting an older idea without lyrics writes one lyric draft from that specific saved candidate and then applies the completed bundle. The backend resolves the candidate from persisted history, retains its creative approach and applies current explicit locks and selected language. The full current draft stays in the request snapshot for change detection; existing lyrics are excluded from this new writing input.

The legacy follow-up shows progress and supports cancellation. Failed or canceled requests cannot automatically overwrite the draft. Manual changes during writing require an explicit application decision. Changing history, undoing or leaving the page revokes automatic application; reloading a completed request never applies it silently.

Validation: 44 service/HTTP tests and 47 authoring UI tests passed, including complete idea lyrics, source validation, one-candidate legacy writing, locks, canceled results, delayed creation responses, editing then reverting, and atomic application/undo. A broader overlapping check of service/HTTP, Activity and writing UI also passed 85 tests.

An isolated preview used the installed Qwen3 8B writer. Selecting a new ready idea replaced the actual Lyrics textarea (94 to 304 characters); Undo restored lyrics, style, theme and hook. Selecting an older story idea without lyrics made one writing request, retained its story approach and applied the resulting 162-character bakery lyric and materials. Undo again restored all four fields. Reload preserved the manual draft and allowed the saved completed bundle to be applied without new inference. Evidence: `.development/legacy/tmp/music-idea-apply-live-ideas.json`, `.development/legacy/tmp/music-idea-apply-live-draft.json` and `.development/legacy/tmp/music-idea-lyrics-applied-proof.png`.

The first combined idea run kept two ready candidates and rejected one repeated concept after a bounded correction. That check exposed an overly strict metadata comparison when both proposals retain the user-supplied theme and hook. The comparison now exempts those shared requested fields, while still checking actual chorus and lyric overlap; focused regressions cover both distinct lyrics and copied refrains. No production draft/history was changed and no new audio was generated during verification.

The production server was restarted in ordinary user context after confirming empty generation and writing queues. Its Music writer remained ready with the same 11 historical requests. MyComfyUI was restored; Music catalog reported ready with no missing nodes and an empty queue. The running server serves the completed-lyrics application and legacy follow-up code. The user's browser was not reloaded during application.

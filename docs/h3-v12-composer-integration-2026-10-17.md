# H3 v1.2 in Video composer

## Change

The standard MiniMax H3 FL2VA Video recipe now exposes `LightX2V FL2VA v1.2 · 4 steps` (`lightx2v-fl2va-v1.2-4step`). It uses the already downloaded, tested `minimax_h3_fl2v_turbo_4step_v1.2_768p_comfyui_bf16.safetensors` with model weight 1, text weight 0, both phases, 4 Euler/simple steps, and video/audio shifts 6/3. The matching INT8 FL2VA base is required. Selecting this profile uses the existing shared UI logic to insert its accelerator and fix its step count.

Only the profile declaration and its addition to the FL2VA list changed in production code. Base, the existing v1.0 options, Ref2VA, defaults and saved projects retain their existing settings. The authoring UI, Director and Arrange clips were not redesigned. Missing adapter/node dependencies leave the new option unavailable without breaking Base.

## Actual app verification

One video was generated through the in-app browser's real Video composer, rather than the separate native test harness:

- Project: `bbd98922-b7ae-4746-a02f-20e01e5be907` / `H3 v1.2 · Composer 15s verification`.
- Prompt: `4535a3d3-6021-4ad7-aefb-9103725cffcf`.
- Same chef image, prompt, seed 816642744497744, 864 × 480, 362 frames, 24 fps, audio enabled as the previously tested fifteen-second recipe.
- The uploaded and native-input PNG hashes both match `a4ddc69a3994c8d42c723302223ec7374a7687fa0862aa25e2a885054c75520c`.
- The actual job graph matches the native test's generation inputs and model connections. Differences are output prefix, display metadata and absence of the diagnostic-only FLAC branch.
- The app shows completion after approximately 1 minute 59 seconds, including loading, sampling, decode and saving. This is not a minimum GPU requirement or a fair isolated speed comparison with earlier warm-process tests.
- Saved file: `output/comfy/AWIW/Video/H3-v12-Composer-2026-10-17/AWIW_Video_00001_.mp4` (4,534,948 bytes; 864 × 480; 362 frames; 24 fps; 15.083333 seconds; stereo 32 kHz AAC).
- Full CPU video/audio decode and embedded-prompt verification passed. The actual composer player was played muted to its ended state at 15.083333 seconds without a media error.

The completed file was opened using **Show in Assets**, producing asset `image_a5b3699d-ad4c-4f3a-b901-f3855a873db8`. The asset points to the original saved output, with the exact job settings in `videoGeneration.settings`.

**Create with these settings** was then used in the asset detail UI. It created work `a13ecadc-d794-432e-9f76-9a13c4f56f8a` with the same profile, adapter, weights, prompt, image source, seed, resolution, length and audio setting. The UI adds an empty optional `lastSourceId` key; executable settings omit that empty key. No second generation was started.

All 74 pre-existing Video project file hashes remained unchanged. Two new works are retained: the generation check and the settings-reuse check. The app and native generation queue are idle, and the app's existing auto-release behavior returned the test model memory.

## Tests and evidence

`tests/comfy-video-h3-fl-v12.test.mjs` covers exact adapter identity, text/image and audio/silent paths, fixed sampling and shared shifted-model connections, decoder-to-MP4 routing, invalid/missing dependencies, and explicit switching without altering existing saved inputs. New and four related existing test files passed 57/57 checks. CPU comparison against the pre-change module also found the five existing Base/v1.0/Ref2VA compile paths unchanged.

Evidence lives in `.development/h3-v12-composer-2026-10-17/`:

- `before/comfy-video-workflow.mjs`: pre-change working copy, including earlier uncommitted work.
- `app-output-verification.json`: actual job graph, source hashes, file probe and CPU decode evidence.
- `asset.json`, `reused-project.json`, `completion.json`: saved asset provenance, settings reuse and project preservation.
- `composer-result.png`, `asset-result.png`, `settings-reuse.png`: actual loaded UI states.

The official app restart path was used to apply the backend change after checking both queues idle; the managed Comfy session resumed with its previous preset/config. Browser file-picker handling incurred an unusually long tool response (about 25 minutes); this delay was outside generation and must not be reported as rendering time.

## Quality scope

The user positively assessed the audio in the preceding fifteen-second native test and confirmed its cucumber-stacking geometry issue. This app run establishes the same generation recipe and the real save/reuse path. It does not establish universal audio quality, repair the model's visual geometry, verify twenty-second output, or measure lower-end GPU support. The coding agent did not hear the newly generated app result; browser playback was muted.

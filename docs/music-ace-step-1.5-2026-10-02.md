# Music Composer: ACE-Step 1.5 Turbo

## Result

Music Composer now selects either YuE2 or ACE-Step 1.5 Turbo. Lyrics, writing
materials, musical style and the existing local AI authoring tools stay shared.
Each engine keeps its own checkpoint, sampling steps, audio format and song-length
draft. Switching engines does not submit a generation or replace the writing.

YuE2's duration remains a maximum; ACE-Step's duration is a target. The interface
explains the distinction and lets users keep manual lengths or use the lyric
estimate. For ACE-Step, BPM follows an unambiguous style tempo by default; a manual
BPM takes priority and the effective style preview agrees with the submitted
tempo. Singing language follows the writing language unless manually overridden.
Key and beats per bar remain optional advanced choices. Empty lyrics are allowed
for an instrumental arrangement.

## Native workflow and compatibility

The ACE recipe uses the official Turbo all-in-one checkpoint and eight native
ComfyUI nodes: `CheckpointLoaderSimple`, `TextEncodeAceStepAudio1.5`,
`ConditioningZeroOut`, `EmptyAceStep1.5LatentAudio`, `ModelSamplingAuraFlow`,
`KSampler`, `VAEDecodeAudio`, and an available native audio writer.

The compiler checks live node contracts, installed filenames, menu choices and
numeric limits. It supports the exact Turbo AIO artifact, not ACE 1.0, XL,
arbitrary renamed checkpoints or a separate-file loader. No new custom node or
model was installed for this change. The existing checkpoint was already present.

`GET /api/comfy/environments/:id/music/catalog` retains the YuE2 fields at the root
and adds independent `recipes` entries. Existing `/music/prepare` and
`/music/generate` calls without `settings.recipeId` still use YuE2. New calls can
use `recipeId: "ace-step-1.5"`. Unsupported engines and unrelated settings are
rejected. Owned jobs, editable workspace graphs, output metadata and result reuse
retain the actual recipe and its generation settings.

Shared audio writer and graph serialization helpers live in
`backend/comfy-audio-workflow.mjs`; Radio retains its prior imports through the
Music module. ACE-specific compilation lives in
`backend/comfy-ace-music-workflow.mjs`. Browser draft migration and settings
projection live in `src/music-engine-drafts.js`.

Model Hub includes the official ACE-Step 1.5 Turbo AIO artifact with its fixed
upstream revision and license. Its separate entry avoids confusing it with the
existing ACE-Step 1.0 catalog.

## Validation on 2026-10-02

- Full suite: 4,398 passed, 3 skipped, 0 failures (4,401 total).
- Final focused compiler, stage, Music UI and duration tests: 62 passed, 0 failures.
- Both engine lifecycle tests cover submission, audio transport and owned-job
  reconstruction after app restart; Radio workflow/service regressions passed.
- Actual ComfyUI 0.38.0 generation: two Korean lyric lines, 90 BPM, C major,
  4 beats per bar, 8 steps, 12-second target, seed 538217.
- Owned prompt: `6ac39e55-3809-422d-b4a4-30935fcf8d5e`.
- Generation took 99.268 seconds, including initial model loading.
- Output: `D:\Output_Backup\AWIW\Verification\ACE-Step-1.5\AWIW_Music_00001.flac`.
  FFprobe confirms 12.000 seconds, FLAC, 48 kHz, stereo. Decoding produced a finite,
  non-silent signal. The browser audio element reports 12 seconds, ready state 4,
  and no playback error.
- Browser engine changes and reload preserve the user's 612-character lyrics,
  theme and original YuE2/MP3 selection. The test generation used separate API
  settings. Idle model memory was released after validation.
- The final server restart uses the unchanged MyComfyUI launch preset. Both
  engines report ready, and the completed ACE job and its audio file remain
  available after restart.

![ACE-Step engine selection](screenshots/music-ace-step-1.5-2026-10-02.jpg)

This verifies generation, saving and playback readiness. It does not establish
lyric completeness, vocal accuracy or comparative musical quality. ACE cover,
repaint, source-audio editing and stem separation are outside this change.
Qwen Union editing quality comparison remains deferred at the user's request.

## Primary references

- [ComfyUI 0.38.0 release](https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.38.0)
- [Official ACE-Step 1.5 checkpoint workflow](https://github.com/Comfy-Org/workflow_templates/blob/main/templates/audio_ace_step_1_5_checkpoint.json)
- [Official Comfy-Org model files](https://huggingface.co/Comfy-Org/ace_step_1.5_ComfyUI_files)

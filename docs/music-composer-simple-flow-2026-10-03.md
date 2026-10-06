# Music Composer: simpler default flow

Implemented on 2026-10-03. This changes the existing Music Composer presentation; the draft, generation API and asset provenance remain shared with the existing authoring flow.

## Default screen

- Song idea: theme, lyrics language and shuffle.
- Musical style: preset and vocalist, with existing pins available.
- Lyrics: local AI idea/draft/refine actions and the editable lyrics in one card.
- Generation sidebar: engine, installed model and duration remain visible.
- Writing details, voice character/instruments/pace, lyrics section tools and generation settings start folded.
- Sampling, seed, YuE planning, ACE tempo/key/meter/language, output format/folder and model release are still editable.

The author workspace is bounded to 1280 pixels at wide resolutions. At 1920 × 1080, the basic author inputs and lyrics are visible together. Smaller screens use the existing stacked layout.

## State and validation

`src/composer-music-view.js` renders presentation only. Existing form selectors and draft ownership stay in `src/composer-music.js`; folding never removes inputs or resets values.

AI suggestions still require explicit application and support Undo. Existing pins, manual per-engine settings and generation-time provenance are preserved. Selecting Custom explicitly opens its style editor once; later polling or catalog refresh does not force it open again.

Missing required inputs have an actionable hint. Invalid fields inside a folded section open that section and receive focus before submission. Output-folder validation is retained after style changes, shuffling, AI application, draft restoration and catalog refresh.

## Duration recommendations

- YuE2 keeps a generous maximum-duration budget.
- ACE-Step uses an estimated target song length rather than YuE2's padded maximum.
- Explicit manual durations remain untouched. Automatic duration follows the current lyrics and tempo.
- Estimates account for lyric units, section transitions and instrumental allowance. They are a writing heuristic, not a guarantee that every model will finish every lyric.

## Verification

145 unique relevant tests passed across the Music UI, writing AI/materials, duration, YuE/ACE workflow contracts and choice-picker suites. The main run passed 143 tests; two subsequently added folder regressions passed alongside a rechecked ACE duration case.

Real browser verification used the installed native ComfyUI catalog and an isolated AWIW data directory. It confirmed:

- Default sections remain folded and required inputs are accessible.
- Invalid sampling steps and invalid output folders reveal the relevant section and prevent job submission.
- Manual duration, lyrics, focus/caret and folded state survive catalog refresh.
- The 4K workspace remains bounded without horizontal overflow.

The user's current Music tab was reloaded to apply the frontend. Its 24 checked author/model/manual-setting values and lyrics were retained. Its active automatic ACE duration intentionally recomputed using the new target policy. No audio was generated and no production server or ComfyUI restart was required. The isolated verification server was stopped afterward.

## Screenshots

- [Current Music screen at 1080](screenshots/music-simple-flow-2026-10-03/default-1080.jpg)
- [Isolated verification screen at 4K](screenshots/music-simple-flow-2026-10-03/default-4k.jpg)

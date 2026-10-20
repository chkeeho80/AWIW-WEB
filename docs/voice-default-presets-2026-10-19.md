# Voice defaults and consistent output volume

CosyVoice3 now offers Korean male/female and English male/female defaults.
Selecting a packaged voice requires no user recording and no ASR request. Its
exact transcript and playable reference are included. A fresh Cosy work prepares
an appropriate default only when there is no existing reference or authored
reference text. Existing custom references remain unchanged. Selecting a user's
own recording retains the existing automatic, editable reference transcription.

The four FLEURS recordings and attribution travel with the app (about 1.3 MiB),
including portable releases. No runtime internet access, model download, or
training is needed for these presets. The model itself is still required through
Model Hub. `resources/voice-presets/README.md` and its manifest contain the source
license, original file identifiers, changes, and recording digests.

All new Voice TTS outputs use a common FFmpeg loudness adjustment targeting
-18 LUFS with a -1 dBTP ceiling. The duration, channels, sample count and sample
rate stay unchanged. Preview and saving use the same processed WAV, avoiding a
second adjustment at save or reuse. Silent and unmeasurably short audio are
handled explicitly rather than claiming to have achieved an integrated target.
Existing generated assets and user reference files are not rewritten.

Run history and saved audio provenance retain processing measurements and the
precise reference/preset identity. Opening saved work restores that selection;
using an audio asset's speech settings restores its original reference. Ordinary
STT behavior is unchanged.

Verification covers bundled digest/duration readiness, source import, no ASR on
preset selection, preservation of edits and custom sources, late response/work
switch handling, cancellation, actual FFmpeg quiet/loud/silent fixtures, exact
sample counts, unchanged existing destinations, saved provenance, and portable
release inclusion. Four actual preset generations and asset saves are recorded
under `.development/voice-default-presets-2026-10-19/` on the development machine.
Signal measurements do not constitute a human listening or naturalness score.

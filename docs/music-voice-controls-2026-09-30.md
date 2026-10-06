# Music vocal controls

The music composer now separates singer setup from voice character. Both controls remain usable with a named starting style, a custom arrangement, an AI candidate, or settings copied from a music asset.

- Vocal setup: original/model choice, female, male, two-voice duet, male/female duet.
- Voice character: original, warm/intimate, clear/conversational, airy/gentle, powerful/expressive, soulful, rhythmic.
- Selecting either control pins it for subsequent AI style application and shuffling. Unchecking its Keep option lets incoming AI styles or later shuffles choose again.

The custom style editor retains the user's base prose. “Musical style used for generation” previews the compiled request. Explicit controls replace recognized conflicting voice phrases while preserving unrelated genre, instrumentation, tempo, and narrative text. A single managed `Vocal direction:` clause supplies the selected type and tone. Applying an AI candidate retains independently pinned voice choices; Undo restores the complete previous authoring state. Generation still sends the existing native `settings.style` field, with no new model arguments or backend API fields.

Saved sound settings use version 2. Legacy gender values migrate from `vocals` to `vocalist`, including their pin. Old custom-mode selections that previously had no effect stay neutral on migration, preserving the actual written style. Reusing a saved music recipe resets unrelated current voice overrides and retains that recipe's original style and duration.

Manual edits preserve the textarea and caret. Raw editor changes are tracked locally during AI requests even when the pinned voice makes the compiled style unchanged. This source tracking is not sent to the API. Styles that exceed the native length limit after adding vocals are explained and blocked without silently truncating the saved arrangement. An empty style remains empty even with a voice choice.

Voice directions are style guidance; they do not force a particular singing voice or clone a performer.

## Validation

The relevant sound helper, music composer interaction, AI authoring, and lyric-duration suites pass 101/101 checks. Coverage includes exact generated style payloads, independent pins, AI apply/Undo, custom editor focus, saved-state migration and remount, recipe reuse, conflicting prose, and request source protection, including a completed result observed while its creation request is still pending.

Actual browser verification used an isolated data directory at port 4177 with the registered ComfyUI music catalog. It checked custom-style controls, independent male/warm selections, their visible effective style, and draft persistence without creating audio or changing the user's active draft. Production port 4173 serves all changed frontend files directly; no server restart is needed.

Screenshots: `../.development/legacy/tmp/music-voice-controls-proof.png` and `../.development/legacy/tmp/music-voice-style-proof.png`.

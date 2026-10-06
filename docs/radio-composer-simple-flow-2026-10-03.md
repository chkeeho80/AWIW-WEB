# Radio Drama Composer: simpler default flow

Implemented on 2026-10-03. This refines the existing Radio Drama authoring screen and local writing prompts. The speech model, ComfyUI execution workflow and saved draft/API contracts remain shared with the existing implementation.

The later [spoken dialogue and scene-note update](radio-dialogue-speech-separation-2026-10-03.md) adds optional cast roles, unspoken scene notes and per-line delivery while retaining legacy drafts. Its verification and remaining writing-quality limits are documented separately.

## Default screen

The primary order is story idea, cast and voices, dialogue, then generation and listening. Story and cast sit side by side on desktop; dialogue uses the author column below them. The speech model and audio result stay visible in a narrower generation sidebar. The generation action and its readiness reason remain in the top toolbar.

Written plot examples and writing length, voice guidance, acting directions, performance suggestions, dialogue polish, per-line pauses, background audio, output settings and history start folded. Every underlying input remains editable. Candidate summaries and explicit application actions remain visible; the candidate body can be expanded to read the full dialogue.

The workspace is capped at 1,380 CSS pixels. At 1920 × 1080, the story, two cast members, generation/listening card and dialogue action are visible together. At 4K the authoring area remains bounded. Smaller viewports stack the preparation cards and generation sidebar.

## Preservation and validation

`src/composer-radio-view.js` contains presentation only. The existing controller owns drafts, AI requests, explicit application, Undo and speech execution.

- Input values, character/line identities and existing audio stay intact when sections are folded or the catalog is refreshed.
- Missing settings have an action that reveals and focuses the relevant input. Enhanced model and voice choices focus their visible picker.
- Invalid inputs inside a folded section are revealed before native form validation. Restored unsafe output folders retain their custom validity.
- Pauses accept any finite value from 0 to 5 seconds, matching the backend. Saved or generated fractions such as 0.35 are preserved without rounding.
- Unchanged AI previews retain their DOM and reading scroll position during unrelated changes. Keyed disclosures keep their open state through necessary rerenders.
- AI candidates still require explicit application; replacing existing dialogue requires confirmation and supports immediate Undo. Neither requesting nor applying a writing candidate starts speech generation.

## Writing quality

Generated scripts receive the current story facts, cast identities and acting directions. The prompt asks for actual spoken turns, responsive dialogue, a concrete progression and an outcome, while preserving facts and any specified ending. Alternative candidates vary approaches rather than rewriting fixed facts.

Clear long synopsis/staging outputs and substantial repeated dialogue fragments use the existing single repair retry. Narrator roles, explicitly requested monologues, manual polish and restored history keep their intended behavior. The checks do not claim to detect every semantic contradiction or to guarantee dramatic quality.

## Verification

160 relevant tests passed across Radio UI, writing AI HTTP, speech service/workflow/assets, gallery metadata, shared local AI runtime, choice pickers and the optional speech-node lifecycle/mixing tests. Syntax and scoped diff checks passed.

Real browser verification confirmed explicit candidate application, existing-dialogue replacement confirmation, exact dialogue insertion, voice preservation and Undo. The user's production screen was reloaded; all 50 checked author, cast, line and output values remained intact, as did the completed audio result. Native validity accepts the older test draft's 0.35-second pause. The production backend was gracefully restarted while no writing requests or owned ComfyUI process were running, and the three saved Radio writing requests remained available.

An isolated AWIW data directory generated two three-candidate batches with the installed Qwen3 8B writer and one with Gemma 4 E4B. The revised Qwen prompt shortened the dialogue and reduced some repetition, but that example still contained ticket-state contradictions, self-reference in third person and unresolved endings. The Gemma batch produced more direct conversation and a steadier ticket state, but one candidate used an `OOO` placeholder and the three candidate resolutions were still similar. These are concrete remaining quality limits; this change does not claim reliable semantic validation or consistently distinct dramatic plots. Writers remain explicitly selectable, and every candidate remains a reviewable draft.

Live request evidence is retained in the ignored `.development/legacy/tmp/radio-simple-flow-live-initial.json`, `.development/legacy/tmp/radio-simple-flow-live-qwen-final.json` and `.development/legacy/tmp/radio-simple-flow-live-gemma-final.json` files. The preview server used existing installed writing weights; no model or speech environment was installed, no production draft was replaced and no new speech/audio was generated. The optional node test used its isolated test fixtures. The isolated server and its writing runtime were stopped, its browser tab closed and temporary viewport overrides reset after verification. AWIW remains available on port 4173; ComfyUI remains in its pre-existing stopped/interrupted state.

## Screenshots

- [Current Radio screen at 1080](screenshots/radio-simple-flow-2026-10-03/02-after-1080.png)
- [Isolated verification screen at 4K](screenshots/radio-simple-flow-2026-10-03/03-after-4k.png)
- [Isolated verification screen at 768 pixels](screenshots/radio-simple-flow-2026-10-03/04-after-768.png)

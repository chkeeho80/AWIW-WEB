# Image analysis as a source draft

Image analysis is the third source path alongside manual writing and three AI candidates. It returns one complete editable English prompt rather than independent include/exclude fields. Up to six images retain their individual original descriptions; successful multi-image analysis adds one local synthesis step. A failed synthesis retains those descriptions and exposes the failure instead of presenting concatenation as a successful combined prompt.

Use as source imports the complete description into Draft, with the original source snapshot and image provenance retained separately. The previous working draft is retained. The same source reopens without overwriting its working edits; distinct image identities are not merged merely because filenames and descriptions match. Existing checkbox-based references remain readable and can explicitly be converted; detaching a legacy reference first preserves its effective text in the draft.

Materials and random choices remain separate from the source. Remix with AI opens the edit setup and sends the whole source plus selected replacements. Applying an inspected result writes Final while preserving Draft, its original source and materials. Without materials, Use as Final copies the source directly. New three-candidate requests do not inherit an earlier draft's image source or materials. Saved source previews and clipboard copies also use the actual source, not an appended recipe.

For a source remix, the local writer first plans exact passage replacements, including dependent references and conflicting old traits. Validated replacements form the input to the final writing step. Partial-word matches, overlapping replacements, uncovered selected categories and changes to existing protected phrases are rejected. The original source remains immutable. Material review can flag conflicts using quoted source/result passages; it is advisory rather than an automatic semantic edit. A format repair uses the edited source and invalidates the earlier review if it changes the reviewed positive text.

AI requests carry a source signature. A result from an earlier draft cannot silently replace Final after the user changes the source or material choices. Old analysis jobs, saved drafts and prompt exports remain compatible.

## Verification

- Final affected suite: 155 passed in `.development/legacy/tmp/source-remix-final-tests.log` (all prompt test files and components UI, including 13 source/remix integration cases and 12 analysis modal cases).
- Real browser with an isolated local fixture: restored analysis, full source editor, Use as source, material selection, and Remix with AI setup. This fixture uses synthetic descriptions and does not establish inference quality. Screenshot: `prompt-source-analysis-ui-2026-09-27.png`.
- Broad suite before final inference adjustments: 2,233 passed, 2 skipped; the Windows owned-terminal cleanup test was blocked by the sandbox. Re-running its file with the required process permissions passed 14/14 (`.development/legacy/tmp/source-remix-terminal-tests.log`).
- Actual local model smoke uses existing installed models, a previously provided cassette reference, isolated service databases and owned runtime processes. Early runs exposed suffix-only replacement despite passing deterministic tests; those results were kept in `.development/legacy/tmp/source-remix-smoke` and triggered the exact replacement step.
- Final actual retry: Qwen3 8B planned replacements and rewrote the prompt; Gemma 4 E4B reviewed it. The off-white paper and aged texture were replaced by the selected neon city/night/skyscrapers/streets, and lighting was reconciled. Cassette casing, spools/window/tape, pink paint and close-up composition remained. Original analysis, source snapshots, installed model receipts and preferences were unchanged. See `.development/legacy/tmp/source-remix-smoke/result.json` and `review.md`.
- Inference limits remain visible: the source analysis misread diagonal orientation as horizontal, and final spatial wording is slightly awkward. This successful background replacement is one observed example, not proof of universal semantic accuracy.

## Deployment

Components selection controls and scroll fixes are served and verified in the live browser. After explicit approval, component job `components_aa2f7327-ae84-4be0-bd55-7ecd3ab06ae0` was paused at 25/76, AWIW alone was restarted (PID 32156 -> 28316), and the same job resumed with all 25 completed hashes preserved. ComfyUI was already stopped and was not started or changed. The backend source-analysis/remix changes are now loaded by the live server.

The workflow preserves originals; neither image understanding nor semantic rewriting is guaranteed exact. Results remain explicitly reviewable before applying.

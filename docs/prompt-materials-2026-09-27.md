# Prompt composition materials

Compose keeps one optional active style pack and one active choice per refinement category: Color Weather, Composition, Lighting, Mood, Action, Camera and Environment. Choosing another card replaces the previous choice in its category. Existing imported multi-pack selections retain their text with later choices disabled.

The user's source, complete style source, material snapshots and reference image provenance are stored separately. Offline assembly removes known conflicting attribute clauses from the style only; it never rewrites the user's source text. This is a conservative recipe preview, not a final semantic remix. Local AI receives the complete source and structured replacements. Applying an inspected AI result writes Final and leaves the editable source and recipe intact. Direct Final remains available without AI when no materials are selected; selected materials route the main action to Remix with AI. See `prompt-source-remix-2026-09-27.md` for the follow-up.

Framing, lighting, pose, camera and environment have consistent illustrative thumbnails. Mood uses text descriptions. Original style thumbnails and Color Weather swatches remain available. The material panel collapses as before.

Random selects from each unlocked category; locking an empty category preserves its absence. It preserves the draft subject and reference analysis. Undo restores the previous complete draft. Combination history stores material snapshots, favorites, timestamps and canonical identities, survives restart and is included in exports. Restoring a combination changes materials only. Duplicate exclusion compares the full combination including Color Weather strength and ignores incidental instance IDs. A mixed-radix search guarantees either an unseen combination or true exhaustion; it does not relax locks or silently repeat after an arbitrary retry limit.

History is bounded at 2,000 entries and never silently pruned. Export and explicit Clear history controls are available; clearing resets duplicate exclusion knowledge and leaves the current draft and Saved prompts intact.

Shared operations live in `src/prompts-core.js` and `src/prompts-materials.js`; API persistence validates them in `backend/prompts.mjs`. They require neither browser globals for business rules nor a ComfyUI connection.

Validation: core/storage regressions, composition interaction tests, and new material/random/reference precedence tests. Full local inference quality remains a user evaluation; no model download is performed by these tests.

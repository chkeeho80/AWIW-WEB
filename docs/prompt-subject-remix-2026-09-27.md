# Replacing the central subject

The editable source prompt describes the complete original scene. `subjectReplacement` is a separate, optional intent: what should replace that scene's central subject. The input is visible in Draft and AI edit; both edit the same locally saved value. Clearing it retains the existing subject. Random materials do not overwrite this explicit choice.

Subject replacement is sufficient to use Remix without selecting any other materials. It travels as `composition.subjectReplacement`, separate from the complete `basePrompt` and the legacy `subject` field. The replacement plan must address repeated entity mentions and obsolete entity-specific parts as well as the main noun. For example, replacing a cassette with a robot must not leave cassette reels or audio tape as that robot's components. Unrelated background, visual treatment and scene details remain unless another selected change replaces them.

The original analysis and Draft remain unchanged when a generated result is applied to Final. Replacement intent participates in the source signature, so a result generated for an earlier target cannot silently replace the latest Final. Saved drafts, retained drafts and portable exports retain the intent independently from the source text.

This is semantic local AI editing, not deterministic object recognition or a guarantee of exact reconstruction. Output is previewed before explicit application.

## Verification

- All prompt tests: 155 passed (`.development/legacy/tmp/subject-remix-smoke/tests-final.log`), including nine dedicated subject persistence, shared UI state, escaping, random retention and stale-result cases.
- Independent browser fixture: subject-only input activates Remix, editing it in AI edit updates Draft, autosave persists it, and the complete original source remains unchanged. The input is visible above the source in Draft and at the top of AI edit, before lengthy materials. Screenshot: `prompt-subject-remix-ui-2026-09-27.png`.
- Actual Qwen3 8B planning and writing, followed by Gemma 4 E4B advisory review, used the exact cassette description provided in the user's screenshot. The result replaces the central cassette with a small red toy robot, removes the reels/mechanisms sentence, and preserves the beige background, paint ribbons, faint markings and graphic treatment. Draft and original request snapshots are unchanged. Evidence: `.development/legacy/tmp/subject-remix-smoke/result.json`.
- The actual planner also included an unchanged background clause. Validated unchanged entries are now ignored; they cannot satisfy a requested change, and an all-unchanged plan is still rejected. The final smoke reuses the captured actual plan, then runs writing and review live.
- Quality limit: the reviewer marked the expected entity replacement for attention despite quoting the new robot. The result is available for deliberate application, not automatically applied or declared universally correct. The preserved paint/cable metaphor may also need user adjustment depending on the intended scene. No image was generated during this verification.

## Deployment

Applied to the live AWIW server (PID 28316 -> 36208) using the previously approved pause/restart/resume procedure. Component job `components_aa2f7327-ae84-4be0-bd55-7ecd3ab06ae0` resumed at 35/76 with completed hashes intact. ComfyUI was stopped and unchanged. Before/after prompt state and revision compared exactly equal, preserving the user's cassette source and selected materials.

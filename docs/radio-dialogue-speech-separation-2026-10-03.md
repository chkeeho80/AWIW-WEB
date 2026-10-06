# Radio Drama: spoken dialogue and scene notes

Implemented on 2026-10-03 after a generated character line combined narration, actions and quoted speech. Previously the entire line was passed to TTS, so a character read instructions such as “민지는 봉투를 집어든다” as part of their dialogue.

## Authoring and speech behavior

- `line.text` contains the words spoken aloud. Characters speak dialogue; explicitly selected narrators can describe events for the listener.
- Optional `line.note` contains unspoken actions, staging and sound context. It is a script annotation, not speech input or a generated sound effect.
- Optional `line.instruct` describes delivery for that line. The speech worker combines it with the existing character performance direction as the TTS instruction. It is not concatenated into spoken text.
- Optional `cast.role` is `character` or `narrator`. Old casts without a role retain their existing shape; the UI offers “Keep existing role” without saving an empty role. Writing AI retains legacy narrator-name recognition only when no explicit role is present.

Scene notes and delivery remain inside each line's existing folded options alongside its pause. AI previews display spoken dialogue separately from notes and delivery. Applying a candidate retains voices, prompts before replacing existing dialogue and supports Undo. Story ideas specify cast roles; performance and text-polish operations preserve unrelated authoring metadata.

These additions are optional for saved drafts and API requests. Existing manually authored lines, literal brackets and restored audio recipes are not rewritten or semantically rejected. Previously saved staging remains in its original text until the author edits it or explicitly applies a newly generated dialogue candidate.

## AI generation

New script candidates require separate `text`, `note` and `instruct` strings; empty notes and instructions are allowed. Prompts request natural responsive speech, unspoken actions in notes, short delivery instructions, and spoken narration only for narrators.

Generated-only checks detect clear speaker/staging prefixes, acting or sound-effect brackets, self-named action staging, quoted speech attached to staging, long synopsis blocks and substantial repetition. Narrators retain narration but are still checked for formatting leaks. Repeated line instructions are checked too. The existing single repair retry receives bounded examples of rejected content; there is no additional judge model or automatic speech generation.

Manual line instructions allow up to 250 characters, scene notes up to 500, and existing cast directions up to 500. Newly generated line instructions have a tighter 100-character schema limit; the prompt asks for approximately 20–40 characters. The combined speech direction allows the two manual limits plus one newline (751 characters).

## Execution boundary and provenance

`backend/comfy-radio-workflow.mjs` validates and retains optional metadata in the generation recipe and archive. The compiled speech `script_json` omits `note` and `role`; notes therefore do not change the speech node input/cache identity. Existing character names remain in the speech contract for validation. The worker uses only `line.text` for its `text` argument and combines only cast/line delivery for `instruct`.

The repository node pack and installed `C:\ComfyUI\custom_nodes\awiw-radio-nodes` copies of `contract.py`, `worker.py` and `README.md` match by SHA256. Their prior installed versions were backed up in `.development/legacy/tmp/radio-node-backup-2026-10-03`. No model, dependency or main ComfyUI library was installed or replaced.

## Verification and limits

178 scoped Node tests passed across Radio UI, AI HTTP, speech workflow/service/assets, metadata, shared writing runtime, choices and the optional Python speech-node test wrapper. The Python wrapper also passed its 21 internal tests. Coverage includes exact legacy shapes, metadata round trips, immutable generation inputs, candidate previews/application/Undo, text-only polish, role selection/reversion, TTS arguments and notes absent from speech/cache inputs. Syntax and scoped diff checks passed.

Two final isolated batches produced three candidates each using the existing Qwen3 8B and Gemma 4 E4B writers. An initial Qwen batch exposed long repetitive instructions and character staging; those actual cases became regression fixtures. The final Qwen batch reduced those detected issues, but still showed mistaken self-identification, ticket-state contradictions and weak endings. All three final Gemma candidates separated actions into notes and dialogue into speech, but some inferences were weak and resolutions were similar. Structural separation is verified; plot coherence, candidate variety and professional dramatic quality are not guaranteed.

The first two spoken lines of Gemma candidate 1 were synthesized with the existing installed Qwen3-TTS worker/model. The resulting waveform is 14.04 seconds at 24 kHz. Traced real model calls exactly match each line's `text`, contain cast-plus-line delivery, and exclude the scene notes from both arguments. This verifies the speech input boundary and audio generation; it is not a listening-based assessment of acting quality or a full ComfyUI graph-generation test.

Real browser checks at 1920 × 1080 confirmed separate editable fields, candidate insertion with metadata, preserved voices and exact restoration of the nine prior test lines using Undo. AWIW was gracefully restarted with no active writing request or owned ComfyUI process. All 47 checked production author/cast/line/output values and the existing completed audio source were preserved after reload; the three saved Radio writing requests remain available. The production draft was not replaced. ComfyUI remains in its pre-existing interrupted/stopped state and loads the updated pack on its next launch. The isolated preview server and tab were closed and temporary viewport overrides reset.

## Evidence

- [Dialogue fields at 1080](screenshots/radio-spoken-boundary-2026-10-03/01-dialogue-fields-1080.png)
- [Final Qwen candidate batch](verification/radio-spoken-boundary-2026-10-03/qwen-candidates.json)
- [Final Gemma candidate batch](verification/radio-spoken-boundary-2026-10-03/gemma-candidates.json)
- [Real TTS input calls](verification/radio-spoken-boundary-2026-10-03/speech-calls.json)
- [Two-line audio test](verification/radio-spoken-boundary-2026-10-03/dialogue-test.wav)

The candidate evidence uses an isolated fictional station-letter test. It does not contain the user's production draft or audio.

## Save-permission follow-up

The subsequent user generation attempt exposed `EPERM` while creating `D:\Output_Backup\AWIW\Radio\2026-10-03`. The managed AWIW server had mistakenly been started inside the agent's restricted Windows execution context. The output directory's normal ACL permits authenticated-user modification, and the identical preflight succeeded outside that context. This was a launch-context failure, not a reason to change folder ACLs or remove the preflight.

AWIW was gracefully stopped with an empty ComfyUI queue and restarted outside the sandbox. Launch identity checks confirmed no administrator elevation and no `CodexSandboxUsers` group. ComfyUI was restored through the saved `MyComfyUI` preset. The normal server's `POST /radio/prepare` returned 200 with `outputPrefix: AWIW/Radio/2026-10-03/Radio`; no audio generation was submitted and the queue stayed empty. Refreshing the catalog cleared the stale error while preserving all 60 current draft fields and enabled `Generate drama`. Future production server launches must use an allowed ordinary-user execution context; a successful localhost health check alone does not prove permission to save to output drives.

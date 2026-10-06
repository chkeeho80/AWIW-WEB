# AWIW operation boundaries and improvement rollout — 2026-09-27

## Architecture for future API / MCP clients

Keep domain operations independent of presentation. Browser controllers collect input and render operation state; HTTP handlers validate transport and invoke the same application service methods that a future MCP adapter can call. A future AI client must not automate the DOM or bypass file-operation reviews.

| Capability | Shared implementation | Transport / presentation |
| --- | --- | --- |
| Delete local assets | `backend/asset-deletions.mjs`: review + apply, leases, preflight, receipts | `/api/asset-deletions/*`, `src/asset-delete.js` |
| Move local assets | `backend/asset-moves.mjs`: destinations + review + apply | `/api/asset-moves/*`, `src/asset-move.js` |
| Source identity | `backend/asset-provenance.mjs`: read/add/sync/primary/remove/decorate | `/api/asset-provenance/*`, Models Sources tab |
| Prompt composition | `src/prompts-core.js`, `src/prompts-materials.js`, `src/prompt-reference-core.js` | `backend/prompts.mjs` validates persistence; Compose renders it |
| Local prompt inference | `backend/prompt-ai.mjs` + `backend/prompt-ai-workflow.mjs` | `/api/prompts/ai/*`; outputs require deliberate Apply |
| Reference analysis | `backend/prompt-references.mjs`: status/prepare/analyze/read/cancel | `/api/prompts/references/*`, reference dialog |
| Local inference engine | `backend/local-ai-runtime.mjs`: prepare/status/generate/close | Shared serialized managed llama.cpp runtime; text and vision callers |
| AWIW node installation / update | `backend/comfy-node-pack.mjs`, environment-scoped service | Comfy node-pack dialog; included manifest verified before apply |

### Contract rules

- Reads do not launch downloads or external source searches. Provider refresh and image analysis are explicit operations.
- File mutations use server-issued reviews, bounded targets, expiry, source/destination fingerprint revalidation and per-item receipts. A second UI confirmation happens before any file or metadata mutation. A future MCP adapter must preserve the same review/apply contract and user intent.
- Source identity is a full file SHA256. Local paths remain separate records even when source metadata is shared. A repository Git commit is never treated as a file hash.
- Statuses distinguish queued/running/complete/partial/failed/canceled/interrupted; logs do not turn an uncertain mutation into success.
- Background jobs expose cancellation and record activity. Closing a UI does not silently discard a completed result.
- Prompt originals, selected materials and reference fields remain structured. The generated Final is separate from the editable recipe. AI peer reviews remain advisory.
- Native-node extension contracts are versioned with the included pack. Older Qwen recipes stay distinct from Qwen Image 2.1.

This rollout does not start an MCP listener, add remote credentials, or implement paid AI Partner billing. Those are future adapters/services; existing local request guards and operation validation remain authoritative.

## Product changes

- Models and Gallery: a single Delete entry, final Recycle Bin / Permanent choice, multi-selection, destination browser, registered folder drop targets, preserving identity and related metadata on moves.
- Prompts: one optional base style; colors, composition, lighting, mood, action, camera and environment refinements. Category locks, random combinations, history/favorites/restore and duplicate exclusion.
- Reference images: up to six local images, editable ingredient fields, per-field source selection and original-analysis preservation. Selected materials replace matching defaults. Analysis prepares a separate vision projector for the managed Gemma model without Ollama or ComfyUI.
- Assets Sources: Civitai cache, explicit Hugging Face repository matching and user-designated primary source. The later Model Hub/source follow-up adds an exact-SHA adapter for the public CivArchive hash page, archived metadata and previews, and separately verified HF mirrors; it does not use CivArchive's private API. See `model-hub-source-verification-2026-09-27.md` for live evidence and limits.
- Native-node guide: bilingual, searchable role/settings/use guide with source-derived structure diagrams; these are diagrams rather than captured ComfyUI screenshots. Includes Node Pocket as a canvas extension and identifies internal finalizers.

## Validation notes

The related automated test files and feature-specific notes contain boundary cases and fixture evidence. Actual destructive asset checks use isolated temporary fixture files, not the user's models or gallery. Live UI checks stop at review/cancel.

A live local vision check with a synthetic red sphere on a brown surface completed in about 14 seconds and returned all nine ingredient fields, correctly identifying subject, palette and setting. This is one smoke test, not a general quality or speed benchmark.

The first live recipe test exposed a conflict between the legacy cleanup instruction and material overrides. Composition requests now have their own writer/reviewer contract with explicit replacement order and an example; ordinary cleanup/conversion requests keep their original preservation contract.


## Final verification and deployment

- Full Windows test run: **2,082 tests, 2,080 passed, zero failed, two skipped** in 49.2 s. The skipped tests require Unix venv symlinks / file-symlink support unavailable on this Windows host. Log: `.development/legacy/tmp/backlog-full-tests-2026-09-27-final.log`.
- A stale Updates integration fixture was replaced by a real JSDOM + HTTP list-to-reader test. Product validation was not weakened to make the fixture pass.
- Follow-up workspace remount tests verified detached old hosts, late responses and nested-button clicks. No application change was needed.
- Live reference analysis identified the synthetic red sphere and returned nine editable ingredients in 14.2 seconds.
- Live composition test: selected oil painting + beach + warm sunset backlight replaced the obsolete indoor/frontal draft. The other local model found exact candidate evidence for all three materials. Its review is explicitly limited to material coverage and remains advisory. Ordinary cleanup retains its separate meaning-preservation contract. This is smoke-test evidence, not a general AI quality guarantee.
- Reference subjects from up to six images are preserved up to 7,210 characters without silent truncation. Editing is locked during inference/file preparation, and late closed-dialog responses cannot overwrite a reopened dialog.
- Read-only browser checks covered Compose at 1280×720, reference fields, source management, the 23-entry node guide, and node-update review/result. Temporary viewport overrides are restored after inspection.
- Live node update: **0.1.0 → 0.1.1**, 10 changed runtime files, zero added/removed runtime files, 13 preserved prompt files. Previous folder: `C:\ComfyUI\.awiw-node-backups\2026-09-26T20-03-56-453Z-50a68f05-0278-41df-9b82-778969d3aa87\Anythingwhatiwant`.
- AWIW server restarted with the final changes. ComfyUI remains stopped as it was at the beginning; start it in Launcher to load the updated nodes. No generation job or existing workflow was modified.
- Four temporary prompt AI verification jobs and one reference-analysis job were exported to verified local evidence and removed from the app history by exact ID. User assets, existing drafts, credentials and unrelated history were not part of that cleanup.

### Practical scope

- Qwen Image 2.1 family detection, native presets, workflow recipe and 64-channel /16 latent compatibility are implemented while retaining the older Qwen family. No Qwen 2.1 weights were downloaded and no full GPU image generation with those weights was tested.
- Hugging Face source linking requires a repository URL and verifies an exact full SHA256 match. It does not imply a global reverse-hash search. Publisher/official status is explicitly user-designated.
- CivArchive currently provides stored source links and hash lookup. Automatic metadata ingestion remains unavailable without a verified stable API.
- The native guide uses source-derived node structure diagrams, not fabricated screenshots.
- The new application services expose reusable operation boundaries. A paid AI Partner and MCP transport remain future work; the whole legacy application was not rewritten in this rollout.

### Screens

- [Prompt material workspace](verification/2026-09-27/prompt-materials.png)
- [Local reference analysis](verification/2026-09-27/reference-analysis.png)
- [Native node guide](verification/2026-09-27/node-guide.png)
- [Installed node update result](verification/2026-09-27/node-update-complete.png)
- [Lighting and camera examples in both themes](verification/2026-09-27/material-illustrations.png)


Installed-pack audit also passed after adapting the old verification CLI to distinguish a clean distribution manifest from explicitly supplied preserved private files: 151 distribution files, 162 installed files, 22 canonical nodes, all 13 original prompt files byte-identical. The seven verifier regression cases retain strict bundle checking and reject unrelated extra files. No application or private file was modified by that audit.

Final visual follow-up made all six lighting and six camera diagrams distinguishable in both themes, including diffuse versus front light, rim light, overhead view, telephoto compression and wide-angle perspective. The rendered PNG contact sheet was inspected after the change; all 32 related tests passed. This changed illustration branches only, without changing selection or prompt behavior.

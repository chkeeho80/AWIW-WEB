# Local AI verification evidence — 2026-09-27

These are explicit developer-created verification jobs, not user assets or saved drafts. This note records the read-only observations before their proposed cleanup. No live record was deleted when this note and script were created.

| Verification job | Observed result | Timing / output |
| --- | --- | --- |
| `prompt_ai_678fe9f0-dff7-4993-b02e-dd50224d13d9` | Refine, complete | 2026-09-26 19:36:52.577–19:37:06.531 UTC. qwen3-8b refinement 5,535 ms; gemma4-e4b review 8,398 ms. Ready candidate, 96 characters. |
| `prompt_ai_c387d6cb-e568-4f9e-8299-26a690aceb62` | Refine, complete | 2026-09-26 19:40:56.050–19:41:05.959 UTC. qwen3-8b refinement 3,126 ms; gemma4-e4b review 6,758 ms. Ready candidate, 128 characters. |
| `prompt_ai_e51fc333-b99b-4bab-9340-3f3569b3b088` | Final composition verification; was running when added to the manifest | Must finish before preparation. The cleanup script refuses active jobs; the eventual exact result is preserved in its evidence snapshot. |
| `prompt_ai_110f4110-83fa-447d-bf33-39e6037d07fe` | Final composition coverage verification; not yet finished when added to the manifest | Must finish before preparation. The exact result will be preserved in the evidence snapshot. |
| `analysis_d0930f9b-cd50-491a-902c-faef60071f1a` | Reference analysis, complete, 1/1, no failures | 2026-09-26 19:27:39.071–19:27:53.243 UTC. `reference-verification-red-ball.jpg`; all nine structured ingredient fields returned. |

The reference source is `reference_1abb0d13-4780-4fbf-b09a-4ca73d20decb`. The reference service persists only its derived thumbnail, not an original asset. This cleanup does not touch any asset/draft database.

Observed payload SHA-256, in the same order as the two completed prompt jobs and reference analysis:

```text
3b20ec704c52e22a27134ec05ab65d5fa905417c279dd0aa77fd4762095530f6
794e07520e1ab94b6535f1737bcac8fe0d4aef4038682e45212d0820a52cf42f
6ce88cc069a53a35efdaaf325aecdf661ba0beb24726317a4f5beeffd107575c
```

Their activity rows use `SHA256("prompt-ai:" + jobId).slice(0,32)` or `SHA256("prompt-reference:" + jobId).slice(0,32)`. The observed activity IDs for those three jobs were `df38a3f589931abb7fdb25ee7b5df53f`, `a8a4959598d9e2885a534e23ad9e5776`, and `1c9e981cddbeaf492a9645266e19b130`. The final composition verification activity ID is calculated by the same exact mapping. No text search or broad date/prefix deletion is used.

## Preparation and cleanup

The manifest beside this note is the only target list. New verification jobs can be appended by their full exact IDs. Do not add original assets, prompt drafts, production jobs, or another job's thumbnails.

**These commands are documented for later use; they were not executed on live data as part of this task.** Stop AWIW first, after all selected jobs finish, then prepare a fresh snapshot. `.development` is ignored by Git; keep the evidence outside `.awiw-data`. New snapshots use `runs/`; the completed historical snapshot below remains in `legacy/test-data/`.

```powershell
node scripts/cleanup-verification-jobs.mjs prepare --data-dir .awiw-data --manifest docs/verification-jobs-2026-09-27.json --evidence-dir .development/runs/verification-evidence-NEW-RUN
node scripts/cleanup-verification-jobs.mjs apply --data-dir .awiw-data --evidence-dir .development/runs/verification-evidence-NEW-RUN --server-stopped
```

The evidence parent directory must already exist; the final evidence directory must not exist. Preparation copies the complete selected database rows and byte-identical thumbnail with checksums. It does not write to the application databases. Apply checks the stopped-server acknowledgement, schemas, exact selected rows, thumbnail ownership, path boundaries, and checksums again before deletion. Changed rows or active jobs require a fresh preparation. Only selected job rows, their exact activity rows, and explicitly listed thumbnails are removed; `activity_state` and every unrelated record remain untouched. Retry tolerates already absent selected rows/files and still rejects changed replacements. Each attempt leaves a receipt. SQLite WAL databases do not guarantee power-loss atomicity across attached files; verified evidence and precise idempotent retry are retained for that reason.

Do not publish the local raw evidence folder: it contains the exact verification inputs and generated text. The script never opens a credential database and its console summary contains only target IDs, paths and counts.


## Completed cleanup

On 2026-09-27, after all five listed jobs reached `complete`, AWIW was stopped. Preparation saved exact rows, the reference thumbnail and checksums under `.development/legacy/test-data/verification-evidence-2026-09-27`. Apply completed: four prompt jobs, one analysis, five associated activity records and one analysis thumbnail were removed. The receipt and full results remain in that evidence directory. The final coverage test found supporting candidate text for the oil-painting style, beach setting and sunset backlight (3/3, no review issues). The preceding open-ended critic test was retained in evidence as a failed-quality experiment, not presented as validation success. AWIW was restarted afterward.

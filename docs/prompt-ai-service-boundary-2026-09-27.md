# Prompt AI application boundary — 2026-09-27

Internal implementation note. This change prepares the existing application service for another transport; it does not introduce an MCP server, external listener, new permission, or public API commitment. Complete user-facing API/MCP documentation is deferred until those integrations exist.

`createPromptAiService({dataDir, runtime?, runtimeOptions?, onActivity?})` in `backend/prompt-ai.mjs` now exposes the operations below without requiring HTTP-shaped requests. `dataDir` remains an absolute path. Callers should share the application's existing service instance rather than create competing services against the same database/runtime.

| Method | Result | Existing HTTP adapter |
| --- | --- | --- |
| `await status()` | `{runtime, preferences, activeRun, runs}` snapshot | `GET /api/prompts/ai/status` |
| `await setPreferences({modelIds})` | `{preferences, runtime}` snapshot | `POST /api/prompts/ai/preferences` |
| `await prepareRuntime({modelIds} = {})` | Runtime status snapshot; starts explicit preparation | `POST /api/prompts/ai/runtime/prepare`, HTTP 202 with `{runtime}` |
| `await cancelRuntimePreparation()` | Runtime status snapshot after requesting preparation cancellation | `POST /api/prompts/ai/runtime/cancel`, wrapped in `{runtime}` |
| `await startRun(input)` | Newly accepted full run snapshot, not the finished candidate | `POST /api/prompts/ai/runs`, HTTP 202 |
| `listRuns()` | Bounded array of run summaries | `GET /api/prompts/ai/runs`, wrapped in `{items}` |
| `readRun(id)` | Full persisted run snapshot | `GET /api/prompts/ai/runs/:id` |
| `await cancelRun(id)` | Current full run snapshot | `POST /api/prompts/ai/runs/:id/cancel` |

The HTTP `handle()` method performs route/method dispatch and response wrapping only. It delegates to these same methods and retains current status codes and response envelopes. Errors retain `statusCode`: invalid input 400, unknown/invalid run identifier 404, readiness/model-pair/queue conflicts 409, size limits 413, and stopping service 503. Other runtime failures propagate as before. An unrelated route still returns `null`.

## Shared lifecycle and state

- All transports use the same normalizer, selected prepared model pair, maximum of four queued/running requests, execution pipeline, SQLite history, and activity callback. Preparation/model preference changes remain blocked while prompt runs are queued or running.
- `startRun()` snapshots its caller's input before awaiting runtime status. Public results are detached snapshots: callers cannot mutate service state, stored candidates, runtime preferences, or future results by editing returned objects. A status response is a point-in-time view, not a subscription or transaction across asynchronous runtime state.
- An active cancellation requests abort and returns promptly with `cancelRequested`; callers read/poll the run until terminal. Queued cancellation finishes immediately. Canceling a terminal run returns it unchanged.
- `close()` remains idempotent, aborts owned inference, closes the runtime, persists unfinished work as interrupted, and closes SQLite. Reopening does not replay interrupted work. Operations reject after shutdown begins, including a start/status call that was already awaiting runtime status.
- The existing `runtime`, `activityJobs()`, and `jobs()` members remain for application composition and compatibility. In particular, the reference-analysis service shares `runtime`. Runtime injection does not change the existing ownership rule: this service still calls `runtime.close()` when it closes. New transports should use the application methods and must not independently close the shared runtime.

A future external API/MCP adapter must provide its own authentication, authorization, input transport limits, and cancellation/request mapping. This internal boundary does not grant external access, bypass the current HTTP origin boundary, or automatically prepare/download AI files. It also does not apply a candidate to Compose, Saved, or Comfy; those remain separate deliberate application actions.

## Verification

`tests/prompt-ai-boundary.test.mjs` exercises direct/HTTP parity, mutable snapshot isolation, a shared queue limit, preparation/preference conflicts, active and queued cancellation, terminal idempotence, activity, SQLite reopen, interrupted-run preservation, and shutdown during an awaited status call. Existing service and HTTP-origin regressions remain in `tests/prompt-ai-service.test.mjs`.

Focused command: `node --test tests/prompt-ai-boundary.test.mjs tests/prompt-ai-service.test.mjs tests/prompt-activity.test.mjs` — 48 passing tests. Tests use injected fixture runtimes and temporary databases; no production data or installed model/runtime files are changed.

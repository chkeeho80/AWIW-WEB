# Comfy canvas reload recovery

Date: 2026-10-02

## Observed problem

The user's Comfy canvas remained usable while AWIW displayed `Canvas reload failed` and its execution timer waited for the monitor. The existing implementation used only the iframe `load` event and a 30-second timeout. After a timeout, it permanently detached the prompt, LoRA, workflow, and execution bridges even when the iframe remained alive.

The installed ComfyUI frontend 1.53.6 also has its own unsaved-workflow `beforeunload` confirmation. Canceling navigation can produce no new `load` event. This is a supported failure path, but the user's original navigation cancellation was not independently confirmed. Native hash routing may remove query parameters, so the `awiw_reload` URL parameter is not evidence of success or cancellation.

## Change

- Keep the same iframe and Comfy's own workflow persistence and unload confirmation.
- Before each attempt, obtain a fresh document session with a bounded, read-only `awiw-comfy-workflow-import` discovery request.
- With a known baseline, require a different session and successful native-workflow readiness discovery before declaring success. `load`, a ready broadcast, or a successful server connection check alone is insufficient.
- Keep the reload observer connected while the ordinary handoff bridges are detached.
- At the deadline, check whether the current canvas actually responds. A usable existing document gets an incomplete-reload notice and its bridges back; no usable response gets a completion-unconfirmed error.
- A late new document can recover automatically. Its short startup retry window is bounded; repeated old-session broadcasts do not extend it.
- Suspend timers and outstanding probes when leaving the workspace. Keep the iframe and pending attempt; verify again on return. Fresh attempt/request identities reject late results from an earlier retry or another frame.

The reload controller lives in `src/comfy-canvas-reload.js`; workspace rendering and feature binding remain in `src/comfy-workspace.js`. No model catalog request, workflow save/import mutation, generation, server restart, or native extension change is required.

## Verification

The isolated browser fixture uses a real iframe document with an image request held open, preventing its `load` event. Reload still completed after the new document's session and readiness reply. A simulated canceled navigation retained the old document and produced the incomplete-reload result instead of success.

All 104 related regression tests passed (0 failures or skips). They cover document readiness, cancellation, unavailable frames, late startup recovery, retry response races, source/origin/protocol matching, route changes, disposal, and native workflow discovery. See the final test output in `.development/legacy/tmp/canvas-reload-related-tests.log`. The final isolated-browser proof is `.development/legacy/tmp/canvas-reload-browser-proof.jpg`.

The actual Comfy canvas was observed with the original failure and functioning native nodes. Attempting the final live reload in a separate AWIW tab was rejected by automatic approval review because that tab also contained an unsaved workflow. That action was not bypassed; the user's original tab was not reloaded or replaced. Real Comfy reloads before the change succeeded in the separate tab, but they do not count as validation of the final implementation.

## Limits

ComfyUI without a responding AWIW import bridge retains its existing `load` fallback after the bounded discovery attempt. This fallback cannot prove native workflow readiness as precisely as the session handshake. Comfy's unsaved-workflow warning remains authoritative: canceling it does not reload the page.

Frontend changes are served immediately. An already-open AWIW page must load the updated frontend before using the fix; save the native workflow before refreshing that page.

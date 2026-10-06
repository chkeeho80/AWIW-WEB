# Comfy runtime controls and guide polish — 2026-10-04

## Changes

- Removed the repeated environment selector from Comfy subcategory headers. Selection, registration and installation paths now live in Launcher launch options.
- Added one shell-owned ComfyUI shortcut above PC resources. Its workflow icon is green after a successful live health read, red after a confirmed offline read, and neutral when unavailable or unregistered. It opens Launcher from any category.
- Start and Restart validate the captured launch options internally and execute from one click. Command preview is informational; it has no confirmation-to-launch action. Unsaved options remain a one-time launch and do not silently update presets.
- Workspace elapsed time stays hidden until an execution has a start timestamp. Running and restored completed executions retain the existing elapsed-time behavior.
- Replaced `public/assets/node-guide/UpscaleStudio.webp` with a screenshot of the current native SeedVR2-only Upscale Studio node.

## Status observation

`GET /api/comfy/environments/:id/health` reads `system_stats` through a separate 2.5-second transport and returns only `environmentId`, `status` and `checkedAt`. It does not update saved connection state, write activity logs, open a websocket, or alter workflows or jobs. Concurrent checks of an unchanged registration share a request; shutdown drains it and late results from edited or removed registrations are rejected.

The sidebar has one observer across route changes. It pauses when hidden, refreshes on visibility, backs off when offline, aborts obsolete requests, and rejects malformed or stale observations. An AWIW API failure is shown as an unknown state rather than incorrectly identifying ComfyUI as offline.

## Validation

- 169 existing targeted Launcher, runtime-region, execution, Workspace, environment-placement, workflow-resume and node-guide tests passed.
- 15 new sidebar status / health tests and 2 existing sidebar preference tests passed (186 distinct tests in total). Final integration rerun: 32/32.
- Actual browser: online shortcut above PC resources; click to Launcher; no repeated selector in Workspace or Updates; status remains online in Assets; idle timer hidden; read-only command preview; current guide image displayed.
- Launcher checked at a confirmed 1920 × 1080 viewport with no horizontal page overflow. Temporary viewport overrides and capture tabs were cleaned up. Command preview wording was finalized as Start command / Close, with English and Korean coverage in the 43 passing Launcher tests.
- AWIW managed server restarted for the new endpoint. The registered ComfyUI is running with the previous preset, attention mode and output folder; live health is online. Start behavior is covered with mocked runtime requests rather than stopping the live environment for a UI test.
- The new node screenshot was captured from the actual installed ComfyUI frontend using an isolated documentation workflow through a temporary read-only proxy. No generation was queued or personal workflow changed. Only screenshot pixels were cropped to the node; the UI was not synthesized.

## Screenshots

- `screenshots/comfy-polish-2026-10-04/launcher.jpg`
- `screenshots/comfy-polish-2026-10-04/upscale-guide.jpg`
- `screenshots/comfy-polish-2026-10-04/upscale-node.jpg`

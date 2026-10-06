# Generation Archive output location

**Rolled back at the user's request on 2026-09-25.** The user had mistaken the
filename-prefix input for the output folder and did not want this extra panel.
Removed the panel and its read-only endpoint, registration and new tests;
restored the five affected files from the pre-change backup. Existing automatic
output-directory behavior and the preceding workflow/prompt improvements remain.
The implementation and verification notes below are historical, not current UI.

Generation Archive always saves below the running ComfyUI instance's
`folder_paths.get_output_directory()`. A launch `--output-directory` overrides
the default; without it, ComfyUI supplies its own output root, including its
base-directory configuration. The node does not copy a saved launcher preset
or serialize an absolute machine path into workflows.

The node now shows that root above Configure, with its source and a refresh
button. Filename-prefix subfolders stay relative to that root. A node-owned,
read-only, no-store endpoint reports the same live value used by saving.
Archive panels share in-flight requests; reconnect clears the previous root
and refreshes it. An unavailable endpoint shows an explicit message rather
than a guessed or stale directory.

## Verification

- 80 Generation Archive Python tests passed, including nine tiny PNG/JPEG/WebP
  saves into default, launch override and changed runtime roots. Route tests
  verify fresh values, no directory creation, missing settings and idempotency.
- 28 frontend/panel/workflow test entries passed. New assertions cover shared
  requests, default/override labels, unchanged portable prefixes, reconnect,
  late responses from the previous instance, missing routes and invalid data.
- Installed five changed runtime/document files with backup in
  `.development/legacy/tmp/archive-output-before`; all 158 manifest files verified and 13 user
  system prompts preserved. Package: `.development/legacy/tmp/awiw-nodes-archive-output`.
- Checked that both running and pending ComfyUI queues were empty. Restarted
  AWIW's owned ComfyUI through its runtime API. `MyComfyUI` and all launch
  configuration values were unchanged; the instance returned to running.
- Live API and actual node panel both showed `D:\Output_Backup` with
  `launch_override`; the refresh button retained the correct location.
  Temporary browser tab closed. No generation was queued and no workflow
  nodes, prompts or user files were edited for UI verification.

An already open canvas needs Reload canvas to load the updated browser module.

# Comfy Model Hub UI — 2026-09-27

The new **Comfy → Model Hub** view prepares official model bundles for the selected registered ComfyUI installation. It uses the same environment selection as Launcher and Workspace and does not require ComfyUI to be running.

## Behavior

- Family and filename search select a bundle; its components show official distribution links, supported precision variants, known sizes, local filename candidates and configured destination folders.
- The default variants match the automatic Model Studio preset. Alternatives marked `presetCompatible: false` explicitly explain that they must be selected manually in Model Studio.
- Filename matches say **File found · unverified**. They do not claim a SHA256 match. Unknown inventories, missing folders, collisions and inaccessible sources remain distinct from success.
- **Review selected files** checks immutable source revisions and existing local SHA256 hashes. This may take time for large existing models, so the view displays an explicit verification status. Review displays each exact destination, size, source, revision and SHA256. Existing identical files are kept; only missing files can be downloaded.
- Review/cancel performs no download. Only **Download missing files** creates the job. Expired or mismatched environment/bundle/file reviews are rejected. Concurrent clicks cannot launch duplicate jobs.
- Only active downloads and failed/interrupted downloads requiring attention are inline. Cancel/retry act on the actual job IDs. Completed history remains in the shared Tasks/Activity system (`comfy-model-downloads` scope).
- The workflow creation dialog offers **Prepare required models** for missing files and a separate **Open Updates** action for unsupported ComfyUI runtimes. Basic and metadata-derived workflows preserve prompt, negative prompt, resolution, output settings and processing options across either detour. Returning rechecks the actual native inventory without creating or executing a workflow automatically.
- The native Model Studio node's own in-canvas preset menu is separate from this web workflow preparation dialog. This change does not add a new button inside that native node.

## Validation

Command:

```powershell
node --test tests/comfy-model-hub-ui.test.mjs tests/comfy-workflow-resume-ui.test.mjs tests/comfy-workflow-templates-ui.test.mjs tests/comfy-workspace-dom-ui.test.mjs
```

Result: **118 passed** (17 new Model Hub UI tests plus workflow recovery and existing workflow/workspace regression coverage).

Fixtures exercise selected variant/destination request bodies, truthful installed state, explicit review/apply, all-existing review, expiration, source access errors, escaping/unsafe links, environment races, modal stability, polling, job controls and Korean labels. Additional detour tests cover both basic and metadata workflow preservation, runtime-specific Updates routing and return while ComfyUI is stopped.

No real model download, installation restart or model-file change was performed by this UI task. The root task independently verified the live catalog and Qwen Image 2.1 review via API.

## Visual verification boundary

Responsive rules cover a two-column desktop layout, narrower detail fields, a horizontal family selector below 650 px and a stacked layout below 410 px. Both themes use existing semantic tokens with light-theme fallbacks.

Actual viewport screenshot validation remains incomplete. Automatic approval review rejected opening a separate Chrome QA tab based on a shared-viewport restriction. Root could read the existing in-app browser tab without creating a tab or changing its viewport, but reload kept the old navigation/CSS document; a full-document navigation returned `net::ERR_ABORTED`. The running HTTP server independently serves the new navigation and Hub CSS. No screenshot is claimed from JSDOM, and the rejected new-tab/viewport action was not retried or bypassed.

# AWIW node pack update UI

The workspace node button identifies `update-available` independently of readiness. Already loaded nodes remain usable for workflow creation while an update is available; updating requires a confirmed stopped ComfyUI and backend update eligibility.

The node pack dialog shows installed and bundled versions. **Review update** posts only to `/node-pack/update/preview`. The result displays the version transition, installation path, backup location, and expandable lists/counts for changed, added, removed, and preserved user files. Closing or going Back abandons the review without applying it.

**Back up and update** is available only after a valid, unexpired review and submits only its `reviewId` to `/node-pack/update`. While that operation is pending, duplicate actions and dialog cancellation are disabled. Success shows the returned backup path and directs the user to start ComfyUI; it does not start or reload it automatically. A failed or stale operation clears the token and requires another status check/review.

Existing folders with user modifications are not offered an update. Unknown or running states disable the update even if an inconsistent response reports `canUpdate:true`.

**What are AWIW nodes? / AWIW 노드 알아보기** opens the node guide through a lazy import. A failed guide import cannot prevent application startup. Environment changes and workspace unmount close the guide, and delayed imports cannot reopen a dismissed dialog.

Validation:

```powershell
node --test tests/comfy-node-pack-ui.test.mjs tests/comfy-workspace-ui.test.mjs
```

Result: **67 passed, 0 failed**. Tests cover the existing installation flow, update review and cancellation, explicit final apply, duplicate prevention, runtime blocking, modified-folder blocking, expiry, retry after conflicts, environment races, loaded-node compatibility, guide lifecycle, and Korean labels.

Only fixture UI/API responses were used for update testing. No installed node folder was updated and no real install/update endpoint was invoked by the UI implementation work.

DOM lifecycle regression check: `tests/comfy-workspace-dom-ui.test.mjs` mounts the real workspace modules in JSDOM, opens the node dialog, detaches the host while navigating through Assets/Prompts, then mounts a new host. The retained canvas and the re-entered node button work together; detached controls cannot issue requests, late status responses cannot overwrite the new host, and unmount clears intervals/dialogs. Both tests pass without changing application lifecycle code. Combined node-pack, workspace, guide UI and guide schema checks: **82 passed, 0 failed**.

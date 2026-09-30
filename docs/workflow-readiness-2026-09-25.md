# Workflow creation readiness and Launcher continuation

The workflow creation dialog now checks the selected ComfyUI connection before native model discovery and before applying a workflow. A retained iframe is not evidence that the ComfyUI server is still available.

## Behavior

- Offline, unavailable, unregistered and unsupported connections show contextual guidance and a retry action instead of a raw fetch error.
- Explicitly opening Launcher retains the selected image and edited workflow settings for the current environment. Launcher shows a compact continuation banner; the action becomes available when connection verification succeeds.
- Returning performs fresh discovery and requires deliberate workflow creation. Reconnection never applies or queues a workflow automatically.
- Closing the review, dismissing continuation, or switching to another registered environment clears the pending handoff. Ordinary navigation away from an open review retains its previous discard behavior.
- Existing canvas frames and unsaved workflows remain in place. Overlapping readiness checks share the current request, and results arriving after navigation are ignored.
- The general Create workflow toolbar retains AWIW node-installation guidance after a successful connection check.
- Continuation is in-memory navigation state; it does not survive a full browser refresh.

## Validation

149 tests passed across workflow template UI, workspace UI, Launcher UI, Launcher continuation, Gallery integration and native-message bridge suites. Coverage includes retained offline frames, disconnect-before-apply, reconnect without automatic apply, edited-settings continuation, environment isolation and late replies.

Live verification on the running AWIW server:

1. Opened `2026-08-05-220330_civitai_paraonly.jpg` in Gallery while ComfyUI was stopped.
2. Create workflow from metadata displayed the offline explanation and Launcher action, without `Failed to fetch`.
3. Launcher retained the source filename with a disabled continuation action.
4. Started ComfyUI using the existing MyComfyUI preset and its reviewed command. The continuation action enabled when ComfyUI became ready.
5. Continuing restored the same source, Krea2 recipe, 1024 x 1536 recommendation, 1082-character prompt, seed 427274655092016 and all three matching LoRAs. Open new workflow was enabled and no error was shown.

No workflow was created or generation queued during this check. ComfyUI was left running for the user. Only frontend code changed; AWIW server restart and native-node updates are unnecessary. Existing browser tabs need a page refresh to load the updated modules.

# Manage ComfyUI environments

[User guides](README.en.md) · **English** · [한국어](comfy.md)

AWIW runs image, video and music workflows through ComfyUI. **ComfyUI** contains Launcher, Workspace, Model Hub, Updates, Custom Nodes and Console. Start with [First-run preparation](first-run.en.md) and [Support and requirements](current-support.en.md) on a new PC.

## Launcher: execution environments

Normal first startup on Windows x64 prepares the required built-in ComfyUI automatically. Follow progress and recovery in Launcher. You can register an existing ComfyUI as an additional environment; it does not replace required built-in preparation.

Select an environment and launch preset, then start it. Launcher output contains ComfyUI startup and execution messages. Save temporary option changes as a preset if you want to reuse them. Externally started environments may have a different management scope from app-owned processes.

Connect additional model folders to use weights in their existing locations. Replacing the primary model directory differs from adding search paths; review the effective paths.

## Workspace: the native ComfyUI canvas

Workspace shows the selected environment's actual ComfyUI. Edit nodes, widgets and workflow tabs, then run workflows there. The canvas survives visits to other AWIW categories; refreshing it is a separate action. Save important workflows before refreshing.

Supported workflow creation and reuse of recorded generation settings prepare a graph. Creating or checking that graph does not generate anything. A successful check does not establish memory suitability or actual execution success.

Check bundled AWIW node status here. Use the provided review and backup flow when installation or an update is needed. User modifications can block replacement.

## Model Hub: prepare models

1. Choose the intended ComfyUI environment and model bundle.
2. Inspect its models, encoders, VAEs, required LoRAs and download providers.
3. Review verified existing files, missing files and actual destinations, then start downloads.
4. Return to the creation workspace and check model and node readiness for that environment.

A matching name, a completed download and generation readiness are different states. Compatible verified files can be reused; provider access approvals and license agreements remain your responsibility.

### Download destinations and Library registration

Automatic Civitai model destinations use the **built-in ComfyUI model folders**. Model Hub uses the **selected ComfyUI environment's model folders**. Explicit paths and type/family overrides saved in **Settings → Downloads** take precedence. Changing settings does not move existing files.

Use **Browse** in download review for a one-time destination. **Use default location** returns to the configured location without changing saved download settings. Multi-file packages such as Voice retain their required subfolder layout.

New Hub destinations are registered in Library; new primary-model and LoRA folders are prepared for Civitai metadata matching. Existing folder synchronization choices remain unchanged. Not every file has a Civitai entry.

Folders outside ComfyUI search paths need an additional model-path connection after download. A running environment may need restarting to read a new path. Do not assume the Hub restarts it automatically; follow the reported next action.

## Updates: ComfyUI and node updates

Check updates for ComfyUI and installed nodes in the selected environment. Review changes and local-file/dependency warnings. When required, finish current jobs and stop the environment before applying.

After failure, check output and the original operation state first. Do not delete user files merely to dismiss a warning. This differs from AWIW's own **Settings → Updates**. See [App updates](app-updates.en.md).

## Custom Nodes: installation and maintenance

Inspect installed packages and add them through supported Registry, Git or local-folder sources. Check the environment, provider, installation path and required Python dependencies.

Enabled means configured for use, not proof that every node loaded or executed successfully. When source changes or local modifications appear, review their differences and the available maintenance actions before proceeding.

## Console: commands and output

Console sends commands to the selected local environment and shows each command's execution and output. It is separate from Launcher startup output. Commands can change the actual environment; check their target and content first.

Use task and activity views in Records for status and history. Progress is reported work, not an exact remaining-time estimate. After a disconnect, inspect the original result before repeating a command or request.

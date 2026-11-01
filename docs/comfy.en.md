# ComfyUI in AWIW

[User guides](README.en.md) · **English** · [한국어](comfy.md)

AWIW uses ComfyUI to run image, video and music workflows. On Windows x64, the required built-in environment is prepared automatically after normal startup. Follow its progress or recovery action in **ComfyUI → Launcher**. Model weights are prepared separately. See [first-run preparation](first-run.en.md) and [support and requirements](current-support.en.md).

## Launcher and model preparation

In **Launcher**, select the environment you want to use. An existing ComfyUI installation can be registered as an additional environment; it does not replace required built-in preparation. Check the selected launch preset and options, then start the environment. The output panel shows startup messages and errors. A saved preset and temporary edited launch options are separate, so save a preset when you want to reuse changes.

Open **Model Hub** to prepare a model bundle for the selected environment. Inspect the required model, encoder and VAE files, their download sources and their destination folders. A filename being present does not establish a verified file or compatible workflow. Review the selected files, then explicitly start the missing downloads. Follow the job in Model Hub, Tasks or Activity. Provider access and license requirements still apply.

Additional model folders can be connected through Launcher without moving the weights. Replacing the main model directory and adding extra folders are different options. Review the shown paths before saving or starting with them.

### Download folders and asset registration

The Civitai default folder in **Settings → Downloads** is `downloads` inside this installation's data directory. The data directory defaults to `.awiw-data` under the app folder, or follows `AWIW_DATA_DIR` when supplied. Saved absolute paths are preserved. Changing settings does not move existing files.

Model Hub defaults to the selected ComfyUI's model folders. Family and type overrides for primary models and LoRAs apply to both Civitai and the Hub. Separate Hub roots are available for encoders, VAEs, upscalers, Voice and other components. Voice retains its multi-file package layout. Review the actual destination before downloading; an existing verified identical file is reused in place.

For a one-time location, use **Browse** beside a Model Hub file or in the model download dialog in Civitai and Assets. **Use default location** returns to your configured folders; this choice does not change saved download settings. Packages such as Voice retain their required subfolder structure inside the chosen folder. The download review shows the actual destination.

New Hub folders are registered as assets. New primary-model and LoRA folders also enter Civitai metadata synchronization; existing folders retain their sync preferences. Check **Assets → Models** for pending metadata, missing matches or lookup errors. Not every published file is on Civitai, and Voice package readiness is separate.

After saving files outside ComfyUI's search paths, the Hub connects the reviewed typed folders through the selected environment's extra model paths. A running ComfyUI may need a restart to load them. The Hub never restarts it automatically and shows connection failures or restart requirements. File download, asset metadata synchronization and generation readiness are separate states.

## Work in the native canvas

**Workspace** embeds the selected ComfyUI's actual interface. Use its nodes, widgets, workflow tabs and execution controls. Keep important workflows saved before reloading the canvas. Moving to another AWIW category preserves the embedded canvas; reloading it is a separate action.

AWIW's workflow-creation tools can help prepare a basic graph or use recorded generation metadata. Missing models or AWIW nodes lead to preparation guidance. Creating or opening a workflow does not itself queue a generation. A workflow check reports supported structural and schema problems; it does not prove that models fit memory or that execution will succeed.

## Nodes and updates

**Custom Nodes** lists installed packages and offers Registry, Git and local-folder installation paths. Check the selected environment, package source and destination before applying a reviewed change. Package dependencies may need their own preparation. “Enabled” describes activation, not proof that every node loaded or works with your workflow.

**ComfyUI → Updates** checks ComfyUI and installed node updates. Review the proposed changes and any local-file or dependency warnings. Finish active work and stop the affected ComfyUI before applying changes when the app requires it. If an operation fails, inspect its output and recovery result before retrying; do not delete local files simply to clear a warning.

AWIW's bundled node pack has a separate status and reviewed backup/update action in Workspace. Existing user modifications can block replacement. This is also separate from updating AWIW itself through **Settings → Updates**; see [AWIW updates](app-updates.en.md).

## Console and progress

**Console** runs commands in the selected local environment and retains session output and saved commands. Commands can change that environment, so check the selected target and command before running them. The Console and Launcher output are different views: one is your command session; the other records ComfyUI startup and runtime output.

Tasks and Activity retain operation status and history. A progress percentage describes reported work, not a guaranteed remaining time. If the connection is lost or a result is uncertain, check the original job before submitting it again.

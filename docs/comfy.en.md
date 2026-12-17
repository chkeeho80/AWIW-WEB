# ComfyUI

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](comfy.md)

ComfyUI is the engine that draws AWIW's pictures, videos and music. The **ComfyUI** menu has six tabs: **Launcher**, **Workspace**, **Model Hub**, **Updates**, **Custom Nodes** and **Console**. On a new PC, start with [First run](first-run.en.md) and [Support and requirements](current-support.en.md).

## Launcher

The built-in ComfyUI is prepared automatically on Windows x64 and lives in `runtimes/native/ComfyUI`. Launcher shows its progress and, if preparation stopped, a resume action and the installation log.

- **Environments.** You can add an existing ComfyUI of your own as another environment. It does not replace the built-in one. Choose which environment new work uses.
- **Presets.** Choose a launch preset and start the environment. Save changed options as a preset to reuse them.
- **Start with AWIW.** Turn this on to start this ComfyUI whenever AWIW starts, with the preset it last used.
- **Model folders.** Connect extra model folders so ComfyUI uses weights where they already are. Replacing the main model folder is different from adding a search path; check which paths are in effect.

Launcher's output shows ComfyUI's own startup and run messages. An environment you started outside AWIW may not be fully managed by it.

When ComfyUI is idle it may still hold models in memory. **Release models** in Create → Video, Music and Edit → Image unloads them.

## Workspace

Workspace is the real ComfyUI canvas of the chosen environment, inside AWIW. Edit nodes and workflows and run them there. The canvas stays as it was while you visit other menus; reloading it is a separate action, so save important workflows first.

Pictures and videos in the Library can be sent here as a workflow (from their recorded settings). Building or checking a workflow does not run it, and a passed check does not promise it fits in memory.

AWIW's bundled nodes are checked here too. When they need installing or updating, follow the review shown; your own changes to those files can block the update.

## Model Hub

1. Choose the ComfyUI environment and the model bundle.
2. Check the files it needs: the main model, text encoders, VAE, required LoRAs, and where each comes from.
3. Press **Review selected files** to see which files are already verified, which are missing, their sizes and their folders. Then **Download missing files**.
4. Go back to the Create tab and check the model again.

A matching name, a finished download and a working generation are three different things. Files that need a provider's approval or licence link to that page; accepting it is up to you.

### Download folders

Model Hub saves into the chosen environment's model folders. Civitai model downloads use the built-in ComfyUI's model folders. Folders you set in **Settings → Downloads** (also by type or family) come first. Changing them does not move files you already have.

Use **Browse…** in the download review for a one-time folder, or **Use default location** to go back. New download folders are registered in the Library. A folder outside ComfyUI's search paths has to be added as a model path, and a running ComfyUI may need a restart to see it; follow the next step shown.

## Updates

Check updates for ComfyUI and its installed nodes in the chosen environment. Read the changes and warnings about local files and dependencies. When asked, finish running work and stop the environment before applying. If an update fails, read the output before trying again, and do not delete your own files just to clear a warning.

This is separate from updating AWIW itself, which is **Settings → New version**. See [App updates](app-updates.en.md).

## Custom Nodes

See installed node packs and add new ones from the Registry, Git or a local folder. Check the environment, the source, the install path and the Python packages it needs. Enabled means set up to load, not proof that every node loaded or runs. When a pack's source or your local edits changed, review the differences before you update it.

## Console

Console sends commands to the chosen local environment and shows each command's output. It is separate from Launcher's startup output. Commands change the real environment, so check the target and the command before running it.

Follow status and history in **Tasks** and **Activity**. Progress is the amount of work reported, not an exact time left. After a lost connection, check the original result before sending the same command again.

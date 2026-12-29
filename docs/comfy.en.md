# ComfyUI

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](comfy.md)

ComfyUI is the engine that draws AWIW's pictures, videos and music. The **ComfyUI** menu has five tabs: **Launcher**, **Workspace**, **Model Hub**, **Custom Nodes** and **Console**. On a new PC, start with [First run](first-run.en.md) and [Support and requirements](current-support.en.md).

## Launcher

The built-in ComfyUI is prepared automatically on Windows x64 and lives in `runtimes/native/ComfyUI`. Launcher shows its progress and, if preparation stopped, a resume action and the installation log.

- **ComfyUI's own version.** The version stands under the headline. When a new one is out, a dot appears in the side menu and **Update** beside the version. The one you used is kept whole; if the update fails it comes back by itself, and **Go back** returns to it later. After an update AWIW checks that your node packs came up.
- **Environments.** You can add an existing ComfyUI of your own as another environment. It does not replace the built-in one. Choose which environment new work uses.
- **Launch settings.** The preset, memory, attention, preview, Manager, model folders and extra arguments are written as a short text. Press the word you want to change. Save changed settings as a preset to reuse them.
- **Starting together with AWIW.** Press **Starts together with AWIW** at the end of that text to turn it on or off. When on, it starts this ComfyUI whenever AWIW starts, with the preset it last used.
- **Model folders.** Press the number of **model folders** in the text. Connect extra model folders so ComfyUI uses weights where they already are. Replacing the main model folder is different from adding a search path; check which paths are in effect.

Starting is shown in stages, with ComfyUI's own messages underneath, and past runs can be looked at again. An environment you started outside AWIW may not be fully managed by it.

When ComfyUI is idle it may still hold models in memory. **Release models** in the settings of Create → Music unloads them.

## Workspace

Workspace is the real ComfyUI canvas of the chosen environment, inside AWIW. Edit nodes and workflows and run them there. The canvas stays as it was while you visit other menus; reloading it is a separate action, so save important workflows first.

Pictures and videos in the Library can be sent here as a workflow (from their recorded settings). Building or checking a workflow does not run it, and a passed check does not promise it fits in memory.

AWIW's own nodes come with it: Model (with the same presets as Create), sampler, LoRA, prompt, preview and save nodes that link to each other without wires. A wire you draw always comes first. When they need installing or updating, follow the review shown; your own changes to those files can block the update.

## Model Hub

1. Choose the ComfyUI environment and the model bundle.
2. Check the files it needs: the main model, text encoders, VAE, required LoRAs, and where each comes from.
3. Press **Review files** to see which files are already verified, which are missing, their sizes and their folders. Then **Download missing files**.
4. Go back to the Create tab and check the model again.

A matching name, a finished download and a working generation are three different things. Files that need a provider's approval or licence link to that page; accepting it is up to you.

### Download folders

Model Hub saves into the chosen environment's model folders. Civitai model downloads use the built-in ComfyUI's model folders. Folders you set in **Settings → Model downloads** (also by type or family) come first. Changing them does not move files you already have.

Use **Browse…** in the download review for a one-time folder, or **Use default location** to go back. New download folders are registered in the Library. A folder outside ComfyUI's search paths has to be added as a model path, and a running ComfyUI may need a restart to see it; follow the next step shown.

## Updates

ComfyUI itself is updated in **Launcher**, and each node pack in **Custom Nodes**. An update waits until what is being made is finished, then turns ComfyUI off and on. If an update fails, read the output before trying again, and do not delete your own files just to clear a warning.

This is separate from updating AWIW itself, which is **Settings → Version**. See [App updates](app-updates.en.md).

## Custom Nodes

Every node pack you have is on one page, each with one line that says what it does. Point at a line and it opens: version, author, the workflows that use it and what you can do.

- **Something is wrong.** Packs that did not come up stand first, with the reason, such as a missing or wrong Python part, and the button that fixes it. When the cause is not clear, **Look for it** turns packs off by halves and restarts ComfyUI until it is found. It runs only when you press it.
- **Narrow down.** New versions (**Update all**), packs used nowhere, nodes that are there twice, and slow starters.
- **Install.** One search box looks through your own nodes first, then those you can install. It also takes a GitHub address or a folder on this PC. Drop a workflow file (`.json`, or a PNG made by ComfyUI) to see which packs it lacks and install them together.
- **Go back.** Every pack can be turned off, put back to another version or removed; removed packs can be put back, and changes are recorded.

On means set up to load, not proof that every node in it works. A pack runs its author's code on your PC, so install ones you trust.

## Console

Console sends commands to the chosen local environment and shows each command's output. It is separate from Launcher's startup output. Commands change the real environment, so check the target and the command before running it.

Follow status and history in **Records**. Progress is the amount of work reported, not an exact time left. After a lost connection, check the original result before sending the same command again.

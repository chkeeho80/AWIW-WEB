# First-run preparation and recovery

[AWIW](../README.md) · [한국어](first-run.md) · [Support](current-support.en.md)

This guide describes normal Windows x64 startup. **Starting the app, preparing its built-in generation environment, downloading models, and checking a composer** are separate steps. Asset browsing and manual prompt writing do not need a generation engine.

## 1. Start the type of package you received

| Package | How to start | Node.js |
| --- | --- | --- |
| A separately prepared application build | Extract the complete build, run `start.cmd`, then use `AWIW.lnk` on later starts | Includes `node/node.exe`. Startup checks and uses that executable; system Node.js/npm are not substitutes. |
| A Git clone or Code → Download ZIP source archive | Install Node.js 24+, then run `npm ci` and `npm start` in the source folder | Installed separately on the development PC. Git is needed for cloning, not for extracting a source ZIP. |

A prepared build includes `release-manifest.json`, notices, Node.js, and application dependencies. A source ZIP does not include that execution environment. This describes the package formats; it does not announce an available public application Release download.

For source setup, use the [official Node.js download](https://nodejs.org/en/download) and, when cloning, the [Git for Windows instructions](https://git-scm.com/install/windows). If a prepared build's bundled files are missing or damaged, extract a complete build into a new folder rather than installing another Node.js as a workaround. Preserve `.awiw-data`, `runtimes`, `output`, and your models and media; read [Data and backups](user-data-backup.en.md) first.

The default app address is `http://127.0.0.1:4173`. Keep the server running while using the browser. A startup failure dialog identifies the problem and log location.

## 2. Follow built-in ComfyUI preparation

After the server is ready, normal startup automatically prepares the required built-in ComfyUI through its **Git installation path**. It does not ask whether to install it or choose a Git/ZIP method. Opening a browser page is not the trigger.

Open **Comfy → Launcher** to follow the current stage and recovery action.

- First preparation installs the Git tools, ComfyUI source, isolated Python, PyTorch, and bundled AWIW nodes. It needs internet, disk space, and time.
- A failure before installation admission offers **Recheck and continue built-in preparation**.
- An owned installation that failed, was canceled, or was interrupted offers **Review and resume**. Read its **Installation log** for the cause.
- When ready, use **Open installed environment**. On later app starts, start a stopped engine from Launcher when needed.

Before installing PyTorch packages, AWIW checks that the required **Windows Visual C++ runtime** DLLs actually load. A working runtime needs no additional download or administrator action. If needed, AWIW downloads the [official Microsoft x64 installer](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist/), verifies its Microsoft signature and file integrity, and installs it. This is a shared Windows component, so Windows may ask for administrator permission. AWIW never restarts Windows automatically; Launcher explains when a restart is required. If the installer outcome is unknown, check the Windows installer and saved log, then use **Check Windows installation state and resume**. This resumes the existing tools, source and Python checks and continues only when the Windows state is safe; it does not start a duplicate running installer. This runtime check is separate from the later PyTorch, GPU, and ComfyUI execution checks.

The displayed minimum free-space threshold covers the execution environment, not model download totals or every generation workload. Detected GPU/driver information is not a compatibility guarantee for every model. CPU installation support does not imply practical speed for large models. Hardware limits are in [Support and requirements](current-support.en.md).

An existing external ComfyUI can be connected separately. It does not replace required built-in preparation. Its nodes and models are checked independently, and existing installations and models are preserved.

## 3. Prepare only the models you need

ComfyUI installation does not include generation model weights. If a composer needs model files, open **Find models / Model Hub**. Its environment and model bundle are carried into that view.

1. Check required and optional files and the matching files already present. A model may also need text encoders, VAEs, or other components.
2. Use **Review selected files** to see new download size and destinations.
3. Use **Download missing files**, then **Return to work**, and refresh models in the composer.

Files requiring access approval or an agreement link to their distribution page. Complete files still need compatible nodes and runtime support; follow the reported installation or update action when those are missing. Download completion is not a successful-generation or creative-quality result.

## 4. Prepare optional features separately

| Feature | Preparation |
| --- | --- |
| Voice synthesis and transcription | Voice shows runtime and model readiness separately. Missing Comfy Python points to Comfy preparation; a ready Voice runtime with missing models points to the matching Model Hub bundle. Use the preparation button for Voice's separate dependencies. ComfyUI does not need to stay running. |
| Local writing and image-analysis AI | Prepare the runtime and chosen models in composer AI settings. This environment is separate from ComfyUI. Opening settings does not start a download. |
| SYNAVIQUE | Requires supported, separately installed CLIs with subscription sign-in. See [SYNAVIQUE preparation](synavique.en.md). |
| AWIW tools in another AI chat | Follow [MCP connections](local-mcp.en.md). Basic asset browsing and composer use do not require a new external connection. |

Environment installation, complete model files, actual generation, and output quality remain separate checks. Updating this guide does not establish successful installation on every new PC or execution of every model.

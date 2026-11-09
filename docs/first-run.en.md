# First-run preparation and recovery

[AWIW](../README.md) · [한국어](first-run.md) · [Support](current-support.en.md)

This guide describes Windows x64 source installation for v0.2.0. Begin with **First-run preparation → Open AWIW → Register asset folders in Library → Check model preparation in the Create tool you need**. If you have no assets, you can register them later and explore Create first. The required built-in environment installs during initial preparation; generation models are prepared separately for the features you use. Asset browsing and manual prompt writing do not need a generation model.

## 1. Start the type of package you received

| Package | How to start | Node.js |
| --- | --- | --- |
| The v0.2.0 release source ZIP or a Git source checkout | Clone or fully extract into a new writable folder, run `start.cmd`, then use `AWIW.lnk` on later starts | Automatically prepares and uses pinned Node.js 24.22.1 LTS under `runtimes/node`. Node.js/npm do not need to be installed first. |
| A separately prepared application build — a different format from the current v0.2.0 download | Extract the complete build, run `start.cmd`, then use `AWIW.lnk` on later starts | Includes `node/node.exe`. Startup checks and uses that executable; system Node.js/npm are not substitutes. |

v0.2.0 is distributed as `AWIW-0.2.0-windows-x64-source.zip`. It does not include Node.js or installed app dependencies in advance; `start.cmd` prepares its app-owned Node and dependencies before starting the server. Initial preparation needs internet, disk space, and time. A separately prepared application build is a different format containing `release-manifest.json`, notices, Node.js, and application dependencies.

While the repository is private, view the release and download its files in a browser signed in to a GitHub account with access. The app has no GitHub login or token-entry feature for private releases. Choose the release ZIP for a versioned installation; **Code → Download ZIP** may contain the selected branch's source instead. See [Release notes](releases.en.md) and [Updates](app-updates.en.md).

Source startup checks size limits and transfer completeness, verifies the fixed official Node distribution SHA-256 and uses its own runtime whether or not system Node.js/npm are installed. It selects the runtime path for its own child processes without changing the operating system's PATH or existing settings. For cloning, use the [Git for Windows instructions](https://git-scm.com/install/windows); extracting a source ZIP does not need Git installed beforehand. If a prepared build's bundled files are missing or damaged, extract a complete build into a new folder rather than installing another Node.js as a workaround. Preserve `.awiw-data`, `runtimes`, `output`, and your models and media; read [Data and backups](user-data-backup.en.md) first.

Normal first installation, environment recovery and application updates prepare only locked runtime dependencies. TypeScript, ESLint, jsdom and build tools are excluded. Starting an already prepared folder does not delete or reinstall developer tools that are already present.

Developers who choose to run `npm ci --include=prod --include=optional --include=dev` and `npm start` directly need Node.js 24+ and npm. They can use the app-owned Node and matching npm prepared by `start.cmd`. Development dependencies support code checks and browser-bundle rebuilding; they are not required for normal app use. This is separate from normal `start.cmd` startup; the [official Node.js download](https://nodejs.org/en/download) is also available for a separate development setup. Stop the app in this folder before reinstalling dependencies. The development CLI prints the local app address and leaves browser opening to you. `npm start -- --open` explicitly opts in to opening it; `--no-browser` or `--no-open` takes precedence.

### First-run preparation window

The first `start.cmd` launch shows a small setup window made with Windows' built-in UI before Node.js is installed. It follows the existing automatic preparation of app dependencies and the required built-in ComfyUI. A prepared application build checks and reuses the parts it already includes.

The window defaults to English and uses Korean for its titles, buttons, progress and recovery guidance only when the actual Windows display language is Korean. This is independent of regional formats, keyboard languages and the launcher process's UI language. Unavailable language detection falls back to English without changing Windows settings. External installers and unlisted technical error details retain their original language.

The window automatically follows the Windows default app mode, using light or dark colors and updating if you change that setting during preparation. It does not change Windows settings or install extra components. If the preference cannot be read, it uses light colors. The header reuses the web app's AWIW wordmark and switches between its dark-ink and light-ink versions with the theme.

- The current item has a progress gauge. Once verified, its gauge and status text collapse, leaving only a check and name. Items stack directly on the window background. As the list grows, older completed items move upward and fade at the top without a visible scrollbar.
- Downloads with a known total show actual bytes received. Installation and validation steps without a reliable percentage use an animated gauge and a status message; AWIW does not invent a percentage.
- The same list includes the Visual C++ check, download, Microsoft signature validation, Windows installation, and DLL recheck. Starting the installer alone does not complete that item. Any required administrator permission is still handled by Windows.
- Once the current app and registered built-in ComfyUI respond, the completion screen offers **Open AWIW**. Clicking it checks current readiness again and opens your browser. Preparation does not open the browser ahead of that button.
- Once installation is complete, later starts first show a compact **Starting** window. After it is visible, a background worker checks the app-owned installation records and required files and starts or reuses AWIW. The same window changes to **Ready** and offers **Open AWIW** only after those checks succeed. The browser opens only after you click that button; closing the window leaves the server running. Normal launches show no installation list and do not repeat installation. A missing old setup completion record, a stopped server, or a stopped ComfyUI does not by itself require setup. Existing runtime integrity, dependency, ownership and server-start checks still apply; a problem switches the same window to **Environment Recovery**.
- If preparation is interrupted, required components are missing, records disagree, or startup integrity/dependency checks fail, the same design appears as **Environment Recovery** rather than **First Run**. Recovery follows the existing safe installer and repair guidance; it does not overwrite damaged runtime files or bypass an unconfirmed Windows installer. After restoring an existing app's components, recovery checks the current app owner, exact built-in registration and local installation records/files; a stopped ComfyUI does not keep that recovery window waiting. The first installation still requires ComfyUI's real online response. A still-running process alone cannot prove that missing files have been restored.

Closing this window does not cancel preparation. It does not force-stop downloads, the app, or a Windows installer already running. Run `start.cmd` again to reconnect to the current preparation. If it stops, check **Setup logs** and use the offered **Continue setup** or **Check again** action. Recovery uses the existing ownership, file and running-operation checks and does not redownload all working files. A running or unconfirmed Windows installation, or a required Windows restart, is not bypassed by starting another installer.

The default app address is `http://127.0.0.1:4173`. Keep the server running while using the browser. Initial environment readiness does not mean every generation model, Voice dependency, or SYNAVIQUE prerequisite is installed.

## 2. Register the assets you already have

In **Library → Images, Videos, or Music & voice**, choose **Add folders** and register a folder containing your files. Subfolders are included, and originals stay in their existing locations.

- Images, videos, and audio share the same media-folder registrations. Each screen shows the matching file types, so you do not need to register one folder three times.
- Register model folders separately in **Library → Models**. Adding a model to the asset library and preparing the files and paths ComfyUI uses for generation are separate operations.
- If you have no media yet, choose **No assets yet? Explore Composer**. In Models, choose **No models yet? Explore Composer**. You can register folders later; choosing this link does not download models or start generation.

Large folders can take time to index and prepare previews and metadata. **Registration continues while the AWIW server runs, even when you change screens or close the browser tab.** Browse assets already registered, use other screens, or check composer preparation while the rest continues. Open **Records → Tasks** to follow progress.

Changing screens is different from closing the app. Stopping the local AWIW server also stops background preparation. Starting it again resumes the saved remaining work; folders you paused yourself need to be resumed. Files, previews, and metadata become available progressively, so an empty search result does not by itself prove that the original is missing. See [Background asset preparation](assets.en.md) for details.

### Civitai synchronization for model information

Check the Civitai key status in the folder registration screen. Local registration and scanning work without a key, and public information can be requested anonymously. If access is refused, follow the Civitai settings guidance to check your personal key and resource permissions. Create a key under API Keys in your [Civitai account settings](https://civitai.com/user/account).

Save the key in **Settings → Civitai**, then use **Return to model folders** and retry the affected folder's synchronization. Saving a key does not automatically restart blocked external synchronization or establish successful access. An existing saved key does not need to be entered again.

## 3. Follow built-in ComfyUI preparation

After the server is ready, normal startup automatically prepares the required built-in ComfyUI through its **Git installation path**. It does not ask whether to install it or choose a Git/ZIP method. Opening a browser page is not the trigger.

Follow the current stage and recovery action in the first-run preparation window. After entering the app, these remain available in **ComfyUI → Launcher**.

- First preparation installs the Git tools, ComfyUI source, isolated Python, PyTorch, and bundled AWIW nodes. It needs internet, disk space, and time.
- A failure before installation admission offers **Recheck and continue built-in preparation**.
- An owned installation that failed, was canceled, or was interrupted offers **Review and resume**. Read its **Installation log** for the cause.
- When ready, use the first-run window's **Open AWIW** button. You can also inspect the environment through **ComfyUI → Launcher → Open installed environment**. On later app starts, start a stopped engine from Launcher when needed.

Before installing PyTorch packages, AWIW checks that the required **Windows Visual C++ runtime** DLLs actually load. A working runtime needs no additional download or administrator action. If needed, AWIW downloads the [official Microsoft x64 installer](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist/), verifies its Microsoft signature and file integrity, and installs it. This is a shared Windows component, so Windows may ask for administrator permission. AWIW never restarts Windows automatically; the preparation window and Launcher explain when a restart is required. If the installer outcome is unknown, check the Windows installer and saved log, then use **Check Windows installation state and resume**. This resumes the existing tools, source and Python checks and continues only when the Windows state is safe; it does not start a duplicate running installer. This runtime check is separate from the later PyTorch, GPU, and ComfyUI execution checks.

The displayed minimum free-space threshold covers the execution environment, not model download totals or every generation workload. Detected GPU/driver information is not a compatibility guarantee for every model. CPU installation support does not imply practical speed for large models. Hardware limits are in [Support and requirements](current-support.en.md).

An existing external ComfyUI can be connected separately. It does not replace required built-in preparation. Its nodes and models are checked independently, and existing installations and models are preserved.

## 4. Check preparation in the composer you need

Open **Create → Image, Video, Music, or Voice** to see what that task needs. Its **runtime**, **required nodes**, and **model files** are separate requirements. Follow Launcher when ComfyUI preparation is incomplete, or the reported preparation/update action when nodes or versions are missing. After preparing the needed items, return to your work and refresh its status. You do not need to download every feature's models at once.

ComfyUI installation does not include generation model weights. If a composer needs model files, open **Find models / Model Hub**. Its environment and model bundle are carried into that view.

1. Check required and optional files and the matching files already present. A model may also need text encoders, VAEs, or other components.
2. Use **Review selected files** to see new download size and destinations.
3. Use **Download missing files**, then **Return to work**, and refresh models in the composer.

Files requiring access approval or an agreement link to their distribution page. Complete files still need compatible nodes and runtime support; follow the reported installation or update action when those are missing. Download completion is not a successful-generation or creative-quality result.

## 5. Prepare optional features separately

| Feature | Preparation |
| --- | --- |
| Voice synthesis and transcription | Voice shows runtime and model readiness separately. Missing Comfy Python points to Comfy preparation; a ready Voice runtime with missing models points to the matching Model Hub bundle. Use the preparation button for Voice's separate dependencies. ComfyUI does not need to stay running. |
| Local writing and image-analysis AI | Prepare the runtime and chosen models in composer AI settings. This environment is separate from ComfyUI. Opening settings does not start a download. |
| SYNAVIQUE | Requires supported, separately installed CLIs with subscription sign-in. See [SYNAVIQUE preparation](synavique.en.md). |
| AWIW tools in another AI chat | Follow [MCP connections](local-mcp.en.md). Basic asset browsing and composer use do not require a new external connection. |

Environment installation, complete model files, actual generation, and output quality remain separate checks. Updating this guide does not establish successful installation on every new PC or execution of every model.

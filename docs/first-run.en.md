# First run and recovery

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](first-run.md)

This guide covers installing AWIW on Windows x64 and the first visit to Home. For hardware and model limits see [Support and requirements](current-support.en.md).

## 1. Start the app

| What you have | How to start |
| --- | --- |
| Git | In the folder where AWIW should live, run `git clone https://github.com/chkeeho80/AWIW-WEB.git`, then `start.cmd` in the new `AWIW-WEB` folder. This is always the newest code. |
| **Source code (zip)** of a release | Extract the whole ZIP into a new folder you can write to and run `start.cmd`. This is that fixed version. |
| A separately prepared application build | Extract the complete build and run `start.cmd`. |

Each way, the first start puts an **AWIW** shortcut in the folder; use it from then on.

You do not need to install Node.js, npm or Python first. [Git for Windows](https://git-scm.com/download/win) is needed only for `git clone`. A source installation downloads Node.js 26 LTS, checks its official SHA-256, and keeps it under `runtimes/node` for the app alone. It does not change your system PATH. A prepared build uses the Node.js it already contains.

To bring a cloned folder up to date, close AWIW, run `git pull` in it and start `start.cmd`. If the packages it needs have changed, they are put right as it starts. Take the ZIP from the [latest release](https://github.com/chkeeho80/AWIW-WEB/releases/latest); a folder from **Code → Download ZIP** cannot be updated with `git pull`.

While the repository is private, you need to be signed in to a GitHub account with access: in the browser for the ZIP, and in the window Git opens for `git clone`. The app itself has no GitHub sign-in.

## 2. The setup window

The first `start.cmd` opens a small setup window. It prepares these in turn and shows the step it is working on: Node.js, app dependencies, the Visual C++ runtime check, and the built-in ComfyUI (Git tools, ComfyUI source, its own Python, PyTorch and AWIW's bundled nodes). An orange dot writes the AWIW logo as it goes: what is written is how far it has come. When everything is ready, the dot lands on the i.

- The window is in Korean when Windows is in Korean, otherwise English.
- Downloads with a known size show real bytes. Steps without a reliable percentage show no made-up number.
- When a step takes long, the bored dot goes for a walk around the window and talks to you. You can poke it. Once more is done, it turns into light, flies back and goes on with the logo.
- If the Visual C++ runtime is missing, AWIW downloads Microsoft's official installer, checks its signature and runs it. Windows may ask for administrator permission. AWIW never restarts Windows by itself; the window tells you if a restart is needed.
- When everything answers, press **Open AWIW**. Your browser opens at `http://127.0.0.1:4173`. The browser does not open before you press it.

Closing the window does not cancel setup. Run `start.cmd` again to reconnect to it. If something stops, the dot falls and the reason appears beside it. When you run it again, the same window continues as **Environment Recovery**: read **Recovery logs**, then use **Continue recovery** or **Check again**. Recovery does not download working files again and does not start a second Windows installer over one that is still running.

Later starts show a short start window, check the installed files, and offer **Open AWIW** when ready. Closing that window leaves the server running.

## 3. The welcome on Home

The first time you open the app, Home asks one thing at a time. It starts in Korean when Windows is in Korean, otherwise in English; at the top right you can change the language or press **Skip**. Every answer can be changed later. The menu on the left stays away until the end.

1. **Bring in what you already have.** Choose to look around (drives, Documents, Desktop and Downloads, two folders deep), to choose a folder, or to say you have nothing yet. Each place found appears as a star. Press one to leave it out, then bring in the rest. Files stay where they are; the app only remembers the folder. Names and previews from Civitai are matched in the background.
2. **Drawing engine.** If the built-in ComfyUI is ready or being prepared, nothing is asked. If it is not prepared or has stopped, press **Prepare**.
3. **Civitai key.** Paste a key made in your civitai.com account settings and press **Check**. Civitai is asked whether the key works; a refused key is not kept. If a key already works, nothing is asked.
4. **AI partner.** If you are signed in to the CLI of Claude, Codex, Grok or Gemini, each appears as a star. They answer in the order the line joins them. Otherwise you can get the small AI that runs on this PC, or go on without AI. Everything else works without AI.

Then you are on Home. Write what comes to mind in one sentence, or press one of the example sentences. If no picture model is on this PC yet, Home shows three with what each is good at, its download size and its terms of use. If the engine is still being prepared, Home waits and goes on by itself.

Work going on in the background is one quiet line at the top left of the welcome. Bringing in large folders takes time. It keeps going while AWIW runs, even if you change screens or close the tab. Follow it in **Records**. Stopping the AWIW server pauses it; starting again resumes.

You can add or remove folders later in the Library: open **Folders** on Images, Videos, Music & voice or Models and use **Add a folder**. See [Library](assets.en.md).

## 4. Built-in ComfyUI

ComfyUI does the drawing for images, video and music. Normal startup prepares the built-in ComfyUI automatically through Git; you are not asked to choose a method. It lives under `runtimes/native/ComfyUI`.

- Follow progress in the setup window or later in **ComfyUI → Launcher**.
- If preparation failed or was interrupted, Launcher offers a resume action and shows the installation log.
- If the engine is stopped on a later start, start it from Launcher.

ComfyUI does not include model weights. An existing ComfyUI of your own can be added as another environment; it does not replace the built-in one. See [ComfyUI](comfy.en.md).

## 5. Get the models you need

You do not need every model at once. Open the Create tab you want to use. If its model is missing, the tab offers to open **Model Hub** with the right bundle already chosen.

1. Check which files are needed and which are already on this PC (a model can also need text encoders, a VAE or a LoRA).
2. Press **Review files** to see the download size and folders.
3. Press **Download missing files**, then **Return to your work**.

Some files need you to accept terms on the provider's page first; Model Hub links to it. A finished download is not proof that generation will work on your GPU.

## 6. Optional features

| Feature | How to prepare |
| --- | --- |
| Voice (speech and transcription) | **Create → Voice** shows the runtime and the model separately and offers to prepare each. Voice has its own Python environment; ComfyUI does not need to stay running for it. |
| Small AI on this PC | Offered on Home and in the AI settings of each tab. It is separate from ComfyUI. |
| SYNAVIQUE and the canvas AI | Install the official CLI of Claude, Codex, Grok or Gemini and sign in. See [SYNAVIQUE](synavique.en.md). |
| AWIW in another AI app | See [AI partners and MCP](local-mcp.en.md). |

## For developers

Running `npm ci --include=prod --include=optional --include=dev` and `npm start` yourself needs Node.js 24+ and npm; you can use the copies `start.cmd` prepared. Development dependencies are only for code checks and rebuilding the browser bundle. Stop the app in that folder before reinstalling dependencies. `npm start -- --open` opens the browser; otherwise it only prints the address.

Before moving or reinstalling, read [Data and backups](user-data-backup.en.md). Keep `.awiw-data`, `runtimes`, `output` and your own model and media folders.

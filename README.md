<h1 align="center">
  <img src="public/brand/awiw-wordmark.png#gh-light-mode-only" alt="AWIW" width="300">
  <img src="public/brand/awiw-wordmark-light.png#gh-dark-mode-only" alt="AWIW" width="300">
</h1>

<div align="center">

[![Version 0.2.0](https://img.shields.io/badge/version-0.2.0-D4F25A)](https://github.com/chkeeho80/AWIW-WEB/releases/tag/v0.2.0)
![Managed setup: Windows x64](https://img.shields.io/badge/managed_setup-Windows_x64-0078D6)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933)](docs/first-run.en.md)
[![ComfyUI integrated](https://img.shields.io/badge/ComfyUI-integrated-7C3AED)](#comfyui)
![Status: in development](https://img.shields.io/badge/status-in_development-orange)
[![License: GPL v3 only](https://img.shields.io/badge/license-GPL--3.0--only-blue)](LICENSE)

**English** · [한국어](README.ko.md)

</div>

**Start with what you have.** AWIW is a creative app you run on your own Windows PC and use in your browser. It keeps the models, pictures, videos and sounds you already have in one library, makes new ones with local models through ComfyUI, and lets an AI you already pay for (Claude, Codex, Grok, Gemini) help you make them.

Your files stay where they are. AWIW remembers where they are, reads how they were made, and lets you carry them into the next piece of work.

[Main areas](#main-areas) · [Requirements](#requirements) · [Install and first run](#install-and-first-run) · [Where your data lives](#where-your-data-lives) · [Guides](#guides)

## Main areas

The menu on the left is grouped as **Keep** (Library), **Make** (Create, Edit, Director) and **Connect** (Civitai, ComfyUI, SYNAVIQUE, Reminique). **Tasks**, **Activity** and **Settings** sit at the bottom.

### Home

<!-- screenshot: home -->

The first visit is a short welcome conversation: bring in folders you already have, prepare the drawing engine, save a Civitai key, see which AI can help, and make a first picture. After that, Home is a quiet sky with one question, **What shall we make?** Type one sentence, pick a kind (Picture, Video, Music, Sound effect, Voice) or leave it on **AI decides**, and the result is made and joins the sky. Scroll to travel back to older results.

### Create

<!-- screenshot: create -->

**Create** has six tabs: **Image**, **Video**, **Motion**, **Music**, **Voice** and **Character**. Each tab is a stage: the result fills the middle, a floating box at the bottom holds your request, and all settings open from one drawer. Image makes pictures from a model, LoRAs and a prompt, with **AI Remix** to start from a reference. Video turns one line into three timed moves, starting from a picture or from words. Motion makes the person in a picture copy the movement of a reference video. Music writes and sings songs; Voice speaks a script or transcribes a recording. Your settings are saved as **works** you can reopen.

### Edit

**Edit → Image** crops, rotates, colours, applies LUTs and signatures, and changes a picture with AI (FLUX.3, Qwen or MOSS). **Edit → Video** trims one video and adds framing, captions, sound changes, colour, a signature and upscaling, then exports a new file to the Library. Originals are never overwritten.

### Library

<!-- screenshot: library -->

The **Library** shows each kind of file in its own way: **Images** as one large table you walk across, **Videos** as one film that bends in 3D, **Music & voice** as a wave you play from, **Models** as a dial with a base model in the middle and its LoRAs on an arc, **Characters** as a stage where each person walks out of the dark, and **Film** as the films your canvases made. Register folders here; files are indexed, not copied.

### Characters

<!-- screenshot: characters -->

**Create → Character** builds a person you can reuse: describe them in one sentence, choose a face from the candidates (**This face**), then make their reference views (face, upper body and whole body, from the front and the back). A character can also get their own voice, a walk video and saved places. **Library → Characters** shows everyone on one stage.

### Director

<!-- screenshot: canvas -->

**Director** has three tabs. **Canvas** is an endless board of cards (text, picture, video, sound, voice, music, character) that you wire together and make one by one; a joining card puts videos together into one film. Ask the canvas AI in words, or start from a preset such as **Make a short**, **Make a drama** or **Make a music video**. **Film** plays a canvas as the film it is making, so you can point at a wrong spot and have only that cut made again. **Stories** keeps a story bible: people, places, rules, episodes and scenes, each scene tied to its own canvas.

### SYNAVIQUE and Reminique

**SYNAVIQUE** is a page where you keep talking with one AI and keep making pictures and videos with AWIW's features. It shows each connected AI's sign-in and remaining usage, and can send results to the Canvas. **Reminique** remembers how you work (memory map, creative patterns) and can pass short summaries to the AI so it follows your usual style.

### ComfyUI

<!-- screenshot: comfy -->

The **ComfyUI** menu runs the engine behind image, video and music generation: **Launcher** (the built-in ComfyUI or your own), **Workspace** (the real ComfyUI canvas inside AWIW), **Model Hub** (download the exact files a model needs), **Updates**, **Custom Nodes** and **Console**.

### Civitai

**Curate** browses featured images, your own saved feeds and public collections. **Search** finds models and downloads them into the right folders. **Studio** prepares image posts and articles as unpublished drafts. **Updates** shows Civitai announcements.

### Settings

<!-- screenshot: settings -->

**Settings** is a globe: this PC is lit on it, and every setting circles it as a light. Things on this PC sit close (Screen, New version, desktop AI apps); things across the network sit further out (ChatGPT, Claude, Grok and Gemini on the web, Civitai, YouTube, Downloads). Press one to open its page beside the globe.

### AI partners and MCP

Any AI app that speaks MCP can use AWIW's tools: look up assets, make pictures, videos and music, work on the canvas, manage ComfyUI and more, within the permission you choose. Local desktop apps connect directly; ChatGPT, Claude, Grok and Gemini on the web connect through a tunnel that AWIW manages. Set this up in **Settings**.

## Requirements

- **Windows x64** for the managed setup. Other systems are not set up automatically.
- Internet, free disk space and time for the first run. The built-in ComfyUI needs several GB on its own; each model is downloaded separately and can be large.
- An **NVIDIA GPU** for practical image, video and music generation. A CPU profile can be installed, but large models will be very slow. AMD and Intel GPUs are not tested.
- You do **not** need Node.js, npm, Python or Git installed first. `start.cmd` prepares its own copies.
- Optional: a Civitai API key, a Google client for YouTube, and a paid AI subscription with its official CLI (Claude, Codex, Grok or Gemini) for SYNAVIQUE and the AI helpers.

See [Support and requirements](docs/current-support.en.md) for models and hardware limits.

## Install and first run

1. Download the source ZIP from the [latest release](https://github.com/chkeeho80/AWIW-WEB/releases/latest).
2. Extract the whole ZIP into a new folder you can write to, and run **`start.cmd`**.
3. A small setup window prepares Node.js, the app and the built-in ComfyUI. When it is ready, press **Open AWIW**. The app opens at [http://127.0.0.1:4173](http://127.0.0.1:4173).
4. On Home, answer the welcome questions. You can skip any of them and come back later.

Later starts use the `AWIW.lnk` shortcut in the same folder. Keep AWIW running while you use the browser. The [first-run guide](docs/first-run.en.md) explains each step and what to do if setup stops.

If the repository is private, you need a GitHub account with access to download the release. The in-app updater only reads public releases.

## Where your data lives

| What | Where |
| --- | --- |
| App records: library catalog, works, canvases, stories, talks, settings | `.awiw-data` in the app folder, or the folder set by `AWIW_DATA_DIR` |
| Results made by the built-in ComfyUI | `output/comfy` in the app folder (for example `Images/Generated`, `Videos/Generated`, `Canvas`, `Characters`) |
| Engines and runtimes | `runtimes` in the app folder |
| Your own models, pictures and videos | Where they already were; AWIW only remembers the folders |

Registering a folder does not copy or back it up. Back up `.awiw-data`, `output` and your own folders yourself. See [Data and backups](docs/user-data-backup.en.md).

## Guides

- [All guides](docs/README.en.md)
- [First run and recovery](docs/first-run.en.md)
- [Library](docs/assets.en.md) · [Create](docs/composers.en.md) · [Edit](docs/editing.en.md) · [Director](docs/director.en.md)
- [ComfyUI](docs/comfy.en.md) · [Civitai](docs/civitai.en.md) · [SYNAVIQUE and Reminique](docs/synavique.en.md)
- [AI partners and MCP](docs/local-mcp.en.md) · [API reference](docs/api.en.md)
- [Support and requirements](docs/current-support.en.md) · [App updates](docs/app-updates.en.md) · [Data and backups](docs/user-data-backup.en.md)
- [Release notes](docs/releases.en.md)

## Why I built it

I started AWIW as a tool for myself. I wanted to begin with the models and creative files I already had, keep them organized, and make new things without having to start over each time. I am sharing it so others can try it while it grows. If it helps you, I would love to hear. If it gets in your way, that is useful too.

[Share feedback or report a problem](https://github.com/chkeeho80/AWIW-WEB/issues) · [Support development on Ko-fi](https://ko-fi.com/Z8Z41U9HEB)

## License

Copyright (C) 2026 chkeeho80 and AWIW contributors. AWIW's original application code and documentation are licensed under **GPL-3.0-only**; see [LICENSE](LICENSE).

Third-party code, models, runtimes and media keep their own terms. See [Interface asset credits](public/ASSET-CREDITS.md) and [Default Voice recording credits](resources/voice-presets/README.md). Using AWIW does not by itself apply the app's GPL license to your input files or generated media.

<h1 align="center">
  <img src="public/brand/awiw-wordmark.png#gh-light-mode-only" alt="AWIW" width="300">
  <img src="public/brand/awiw-wordmark-light.png#gh-dark-mode-only" alt="AWIW" width="300">
</h1>

<div align="center">

**Anything What I Want: pictures, video, music and voices, made on your own PC**

[![Version 0.3.1](https://img.shields.io/badge/version-0.3.1-D4F25A)](https://github.com/chkeeho80/AWIW-WEB/releases/tag/v0.3.1)
![Windows x64](https://img.shields.io/badge/Windows-x64-0078D6)
![ComfyUI built in](https://img.shields.io/badge/ComfyUI-built_in-7C3AED)
![Status: in development](https://img.shields.io/badge/status-in_development-orange)
[![License: GPL v3 only](https://img.shields.io/badge/license-GPL--3.0--only-blue)](LICENSE)

**English** · [한국어](README.ko.md)

</div>

https://github.com/user-attachments/assets/10867a35-50f0-4ed3-97cb-519016e8243b

AWIW is a creative app that runs on your own Windows PC and opens in your browser. Make things with local models through a built-in ComfyUI, keep everything you own in one library, and let an AI you already use (Claude, Codex, Gemini or Grok) lend a hand.

[See it](#see-it) · [Models](#models-with-ready-made-presets) · [Requirements](#requirements) · [Install](#install-and-first-run) · [Your data](#where-your-data-lives) · [Guides](#guides) · [Why I built it](#why-i-built-it)

## See it

### Say it in one sentence

<img src="docs/media/home.webp" alt="Home: a sentence turns into stars, and the stars into a picture" width="100%">

Home asks one question: **What shall we make?** Type a sentence, and it becomes a picture, a video, a song, a sound or a voice.

### Create

<img src="docs/media/create.webp" alt="Create: shaping a character, choosing a song, trying voices and copying a movement" width="100%">

A stage for each kind: **Image**, **Video**, **Motion**, **Music**, **Voice** and **Character**. Point at the hair, the jacket or the background of a picture and say what it should be: Ideogram 4.6 changes that and keeps the rest. Mix two or three models without making a new file. [More about Create](docs/composers.en.md)

### Direct on the Canvas

<img src="docs/media/canvas.webp" alt="Canvas: an AI lays out cards, makes every cut and joins them into one film" width="100%">

Lay out cards and wire them together by hand, or tell the AI what you want and watch it place the cuts, make them and join them into a film. [More about the Canvas](docs/director.en.md)

### Edit

<img src="docs/media/edit.webp" alt="Edit: a caption written on a video by hand lettering, then upscaling to 4K" width="100%">

Trim, reframe, caption, colour and upscale videos to 4K. Touch up pictures by hand: light, filters, crop, size and your signature. Your originals are never overwritten. [More about Edit](docs/editing.en.md)

### Library

<img src="docs/media/library.webp" alt="Library: models on an arc, videos on a strip of film, pictures on one large table" width="100%">

Pictures, videos, music, models and characters, each shown in its own way. Files stay in the folders where they already are, and AWIW reads how they were made. [More about the Library](docs/assets.en.md)

### Civitai and ComfyUI

<img src="docs/media/connect.webp" alt="Remixes turning in a ring, pictures gathered into a post, and the list of custom nodes" width="100%">

**Remix** what inspires you into a new picture and prepare posts for [Civitai](docs/civitai.en.md). Start [ComfyUI](docs/comfy.en.md), get the models a job needs and look after custom nodes without leaving the app.

<sub>The scenes are shortened and use prepared examples. How long making takes depends on your graphics card and the model.</sub>

**And also:** [Reminique](docs/synavique.en.md), a companion that remembers what you made and speaks up while you work · [SYNAVIQUE](docs/synavique.en.md), a place to keep talking and making with one AI · [MCP](docs/local-mcp.en.md), so outside AI apps can use AWIW with the permission you give. The app is in English and Korean.

## Models with ready-made presets

| | |
| --- | --- |
| **Pictures** | Krea2 Turbo · Ideogram 4 and 4.6 · Qwen Image and 2.1 · FLUX.1 Dev · FLUX.2 Klein 9B · FLUX.3 Image Klein · SDXL, Pony, Illustrious · SD 1.5 · Z-Image and Turbo · Anima · Chroma · MOSS-Image |
| **Changing pictures by words** | Ideogram 4.6 · Qwen Image 2.1 · FLUX.3 |
| **Video** | FastH3 Omni · MiniMax H3 · Wan 2.2 · LTX 2.3 |
| **Motion** | SCAIL-2 · MiniMax H3 character swap |
| **Music and sounds** | YuE2 · [ACE Music](https://acemusic.ai) V1 Flash · Stable Audio 3 |
| **Voice** | VoxCPM2, with Qwen3-ASR and Whisper large-v3-turbo for transcription |
| **Upscaling pictures** | SeedVR2 · the upscale models you have installed |
| **Upscaling video** | RelayVSR · RTX VSR · SeedVR2 |

The app has a preset for each of these, so you pick one and make something right away. The model files are not in the app; most come from the download links in Model Hub. Any other model can be used in ComfyUI with a workflow of your own. See [current support](docs/current-support.en.md) for details. Licences differ from model to model.

## Requirements

- **Windows x64**, an internet connection and free disk space. The built-in ComfyUI needs several GB, and models come on top of that.
- An **NVIDIA graphics card** for practical picture, video and music making. AMD and Intel cards are not tested.
- AWIW prepares its own Node.js, Python and Git tools. Only getting it with `git clone` needs [Git for Windows](https://git-scm.com/download/win) on your PC first.
- Optional: a Civitai API key, and a subscription to Claude, Codex, Gemini or Grok for the AI helpers.

[Support and requirements](docs/current-support.en.md) lists the models and hardware limits.

## Install and first run

### With Git (always the newest)

Open PowerShell in the folder where AWIW should live:

```powershell
git clone https://github.com/chkeeho80/AWIW-WEB.git
cd AWIW-WEB
.\start.cmd
```

To update later, close AWIW and run this in the `AWIW-WEB` folder:

```powershell
git pull
.\start.cmd
```

### With the release ZIP (no Git needed)

Open the [latest release](https://github.com/chkeeho80/AWIW-WEB/releases/latest), download **Source code (zip)**, extract the whole ZIP into a new folder and run **`start.cmd`**. A release is a fixed version, so changes made after it are not in the ZIP.

### The first start

1. A small window prepares everything. When it is ready, press **Open AWIW**.
2. Answer the welcome questions on Home, or skip them.

The first start puts an **AWIW** shortcut in the same folder; from then on, start AWIW with that. It holds this PC's folder path, so it is made on your PC and is not among the files here. If you move the folder, delete the shortcut and run `start.cmd` again. The [first-run guide](docs/first-run.en.md) explains each step and what to do if setup stops.

## Where your data lives

| What | Where |
| --- | --- |
| Library records, works, canvases, talks and settings | `.awiw-data` in the app folder |
| New results | `output/comfy` in the app folder |
| Engines | `runtimes` in the app folder |
| Files you already had | Where they were; AWIW only remembers the folders |

AWIW does not back these up for you. See [Data and backups](docs/user-data-backup.en.md). When you ask a connected AI or use an online service such as Civitai, what that request needs is sent to that service.

## Guides

[All guides](docs/README.en.md) · [First run](docs/first-run.en.md) · [Library](docs/assets.en.md) · [Create](docs/composers.en.md) · [Edit](docs/editing.en.md) · [Canvas](docs/director.en.md) · [ComfyUI](docs/comfy.en.md) · [Civitai](docs/civitai.en.md) · [AI partners and MCP](docs/local-mcp.en.md) · [App updates](docs/app-updates.en.md) · [API](docs/api.en.md) · [Release notes](docs/releases.en.md)

## Why I built it

AWIW is the app I have added to, piece by piece, whenever making pictures and videos showed me what I needed. I am not a developer; I made it with care together with AI, fixing and rebuilding it countless times.

I wanted to begin with the models and creative files I already had, keep them organized, and make new things without having to start over each time. I am sharing it so others can try it while it grows. If it helps you, I would love to hear. If it gets in your way, that is useful too. I make this app for my own use, so answers to questions may come late or not at all.

[Share feedback or report a problem](https://github.com/chkeeho80/AWIW-WEB/issues) · [Support development on Ko-fi](https://ko-fi.com/Z8Z41U9HEB)

## License

AWIW's own code and documentation: Copyright (C) 2026 chkeeho80 and AWIW contributors, **GPL-3.0-only** ([LICENSE](LICENSE)). Third-party code, models, runtimes and media keep their own terms; see [Interface asset credits](public/ASSET-CREDITS.md) and [Default Voice recording credits](resources/voice-presets/README.md). Using AWIW does not by itself apply the GPL to your files or to what you make. The AWIW name and logo are not covered by this license.

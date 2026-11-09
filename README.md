<h1 align="center">
  <img src="public/brand/awiw-wordmark.png#gh-light-mode-only" alt="AWIW" width="300">
  <img src="public/brand/awiw-wordmark-light.png#gh-dark-mode-only" alt="AWIW" width="300">
</h1>

<div align="center">

![Managed setup: Windows x64](https://img.shields.io/badge/managed_setup-Windows_x64-0078D6)
![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933)
![ComfyUI integrated](https://img.shields.io/badge/ComfyUI-integrated-6D28D9)
![In development](https://img.shields.io/badge/status-in_development-F59E0B)
[![Preview 0.2.0-preview.2](https://img.shields.io/badge/preview-0.2.0--preview.2-D4F25A)](https://github.com/chkeeho80/AWIW-WEB/releases/tag/v0.2.0-preview.2)
[![License: GPL v3 only](https://img.shields.io/badge/license-GPL--3.0--only-blue)](LICENSE)

**English** · [한국어](README.ko.md)

</div>

**Preview release:** [Download 0.2.0-preview.2](https://github.com/chkeeho80/AWIW-WEB/releases/tag/v0.2.0-preview.2) · [Release notes](docs/releases.en.md). Extract the source ZIP completely, then run `start.cmd` on Windows x64. First-run setup needs an internet connection; generation models are downloaded separately. Existing installations can check **Settings → Updates**.

**Start with what you have.** AWIW is a local-first creative workspace you run on your own PC and use through your browser. Register folders of models, images, videos, and audio, explore what you already have, and build on it.

<a name="watch-awiw-in-action"></a>

### 🎬 Watch AWIW in action

https://github.com/user-attachments/assets/830fdfdf-36f4-4864-b442-16a33c8988ad

*2 min 1 sec · Actual AWIW in Light and Dark: assets, local image/video/music/voice creation, ComfyUI, Civitai and SYNAVIQUE. Generation waits are edited out.*

You don't need to generate anything to begin. Browse and organize existing assets first; when you're ready, use dedicated composers to create AI images, videos, music, and speech. Reuse supported assets across workflows, and reopen saved drafts and settings to continue working.

Image, video, and music generation integrate with ComfyUI; Voice uses a separate runtime. Optional SYNAVIQUE and MCP connections bring AI-assisted collaboration and external chat control into the workspace.

AWIW is for people with collections to manage as well as people exploring local AI creation for the first time.

[Start with your assets](#assets) ·
[What you can do](#what-you-can-do) ·
[Get started](#get-started) ·
[Two ways to bring AI in](#two-ways-to-bring-ai-in)

> [!NOTE]
> **In active development.** Managed runtime setup targets Windows x64.
> Generation needs compatible models and runtimes; model weights are downloaded separately.

<a name="what-you-can-do"></a>

## 🧩 What you can do

| Area | What it does |
| --- | --- |
| **[Assets](#assets)** | Register folders, find and organize existing creative files, and reuse them across workflows |
| **[Prompt](#prompt)** | Write and refine prompts |
| **[Image](#image)** | Generate, remix, and edit |
| **[Video](#video)** | Generate a single video |
| **[Music](#music)** | Songs from style and lyrics |
| **[Voice](#voice)** | Speech and transcription |
| **[Comfy](#comfyui)** | Manage ComfyUI |
| **[Civitai](#civitai)** | Explore and prepare posts |
| **[Tasks & activity](#tasks--activity)** | Follow running jobs and review recorded activity |
| **[SYNAVIQUE](#synavique)** | Talk with Codex and Claude together |
| **[MCP](#mcp)** | Use AWIW from an external AI chat |

### Start with your collection, then create more

If you already have models, images, videos, or audio scattered across folders, register those folders in Assets first. Browse, filter, and inspect what you've collected in one place. Choose a supported asset when you want to build on it: a model for generation, an image for editing or video, or generation settings to carry into another workflow. New results can become part of the collection you return to.

If you're new to local AI and don't have models yet, ComfyUI's Model Hub can help you prepare them. It is an optional starting path, not a prerequisite for organizing existing files.

```mermaid
flowchart TB
    F["Existing folders · Models, images, video, audio"] --> A["Assets · Register, browse, organize, inspect"]
    H["New to local AI? · Model Hub"] -.-> A
    A --> M["Registered models · Choose for generation"]
    A --> X["Existing images · Reuse or edit"]
    M --> I["Image Composer"]
    X --> I
    X --> V["Video Composer"]
    I --> R["New results · Return to Assets"]
    V --> R
    R --> A
    classDef library fill:#dbeafe,stroke:#2563eb,color:#172554
    classDef create fill:#ede9fe,stroke:#7c3aed,color:#2e1065
    classDef optional fill:#f3f4f6,stroke:#6b7280,color:#374151
    class F,A,M,X,R library
    class I,V create
    class H optional
```

## Assets

Your existing files are the starting point. Register the folders you already use, then find, inspect, and reuse creative assets without running a generation model.

- **Organize.** Register folders for indexing, then search, filter, mark favorites, and group items into collections.
- **Inspect.** Open details and generation information, or compare images.
- **Continue.** Send a supported asset to image editing, generation, or video, or bring its generation settings into a Comfy workflow.

Saved **results** are files in your library. Saved **work** contains the settings and drafts you can reopen and continue.

Explore AWIW in **Light and Dark**. Click a screenshot to open it at full size.

<table>
  <tr>
    <td width="50%" valign="top"><a href="docs/images/showcase-assets-models-light.webp"><img src="docs/images/showcase-assets-models-light.webp" alt="Light model library with registered diffusion and LoRA models"></a><br><strong>Model library · Light</strong><br>Browse registered models with their names, previews and Civitai metadata.</td>
    <td width="50%" valign="top"><a href="docs/images/showcase-assets-model-detail-dark.webp"><img src="docs/images/showcase-assets-model-detail-dark.webp" alt="Dark model details with matched Civitai identity, examples and a related local generated image"></a><br><strong>From model to images · Dark</strong><br>See matched Civitai information, example images and local results that used the model.</td>
  </tr>
  <tr>
    <td colspan="2" valign="top"><a href="docs/images/showcase-assets-image-detail-dark.webp"><img src="docs/images/showcase-assets-image-detail-dark.webp" alt="Dark image details showing a golden retriever under a green blanket, its saved generation information and four used-model cards"></a><br><strong>From image to ingredients · Dark</strong><br>Inspect a registered image's prompt, generation settings and four metadata-linked model cards.</td>
  </tr>
</table>

## Image

Generate a new image, explore a reference, or edit an existing result.

- **Generate.** Choose a prepared environment and model, optionally add a LoRA, then set your prompt, size, and options. Generate and inspect the result; reuse its settings or send the image to Video Composer.
- **Explore with AI Remix.** Analyze a reference image and choose what to keep or change: subject, composition, background, lighting, color, style, and mood. Compare three proposed prompts, apply one, refine it, and generate.
- **Edit.** Use a supported engine for instruction editing, masked editing, or structure guides. Capabilities depend on the engine. Crop, resize, adjust color, apply a LUT, or use supported upscaling afterwards.

AI Remix proposes new generation prompts. To change the source pixels, use image editing.

<p><a href="docs/images/showcase-image-loras-dark.webp"><img src="docs/images/showcase-image-loras-dark.webp" alt="Dark Image Composer draft with two selected LoRA cards, weights and a trigger phrase"></a><br><strong>Build with LoRAs · Dark</strong><br>A prepared draft with two installed LoRAs, editable weights and a model-provided trigger phrase.</p>

## Video

Generate a video with the inputs your chosen model supports.

- **Prepare.** Choose a video model and provide supported inputs, such as a starting image or reference images. You can send an image from Assets or Image Composer. Ending-image inputs and generated audio depend on the model.
- **Create.** Describe the motion and generate. For a starting point, compare three AI-assisted video concepts.
- **Finish.** Preview the result, adjust its trim range and soundtrack, and export. Reuse its settings for another attempt.

AWIW currently works with single videos; multi-clip editing is outside this workflow.

<a href="docs/images/showcase-video-result-light.webp"><img src="docs/images/showcase-video-result-light.webp" alt="Light Video Composer with the source observatory image and its actual LTX 2.3 video result"></a>

*Carry an image into Video Composer and preview its motion.*

## Prompt

Develop an idea and keep drafts ready for your next generation.

- **Write.** Combine natural language, tags, and reusable creative materials. Switch between text and block editing, and keep several drafts.
- **Refine.** Optional local AI proposes three candidates, asks a second model to review them, and refines a draft from your feedback. Reviews are advisory; you choose what to apply.
- **Use.** Send a prompt to Image Composer or Comfy. Writing, saving, and copying work without a generation engine.

<p><a href="docs/images/showcase-prompt-materials-light.webp"><img src="docs/images/showcase-prompt-materials-light.webp" alt="Light Prompt Composer with a manually written draft and selected style, lighting and composition materials"></a><br><strong>Choose creative materials · Light</strong><br>A manually written draft with selected style, lighting and composition materials, ready for refinement.</p>

## Music

Create a song from style and lyrics, then revisit the parts you want to change.

- **Compose.** Write a style and lyrics, optionally with local AI help, and generate with a supported music model.
- **Repaint.** With a compatible ACE-Step Repaint setup, select an existing track and regenerate a section or extend its ending. The result is saved as a new file, preserving the source.

<p><a href="docs/images/showcase-music-lyrics-light.webp"><img src="docs/images/showcase-music-lyrics-light.webp" alt="Light Music Composer with a song idea, musical style and verse and chorus lyrics in a new draft"></a><br><strong>Write a song · Light</strong><br>Prepare the story, style and sectioned lyrics in a new song draft.</p>

## Voice

Generate speech from text or turn recorded audio into editable text.

- **Prepare.** Set up Voice's own runtime, separate from ComfyUI. Choose a speech model and language, then select a supported voice or provide reference audio, depending on the model.
- **Speak.** Enter your text, generate speech, preview it, and save the result as an audio asset.
- **Transcribe.** Use an audio file, a library asset, or a microphone recording. Edit the transcript and save it as Voice work you can reopen.

<p><a href="docs/images/showcase-voice-result-dark.webp"><img src="docs/images/showcase-voice-result-dark.webp" alt="Dark Voice Composer showing the actual 11.52-second CosyVoice3 speech result saved to assets"></a><br><strong>Speech to an asset · Dark</strong><br>This 11.52-second CosyVoice3 example was actually generated and saved to the demo library.</p>

## ComfyUI

Run ComfyUI and work directly in its canvas without leaving AWIW.

- **Launcher.** Prepare the built-in ComfyUI, or analyze and register an existing installation. Choose an environment, start it, follow status and logs, and stop it when finished.
- **Workspace.** Open the actual ComfyUI canvas inside AWIW. Create a supported workflow with AWIW nodes, inspect and adjust its graph, and run it in ComfyUI.
- **Maintain.** Check available updates and manage custom nodes and console output in the same app. Review changes before applying an update.
- **Model Hub.** Choose a model bundle and review its required components, download sources, and destinations. AWIW reuses verified matching files in configured model folders and lists the remaining downloads. Start downloading when ready.

A filename match alone does not guarantee a model works for every operation.

<table>
  <tr>
    <td width="50%" valign="top"><a href="docs/images/showcase-comfy-workspace-dark.webp"><img src="docs/images/showcase-comfy-workspace-dark.webp" alt="Dark AWIW Workspace with the actual embedded ComfyUI canvas and a prepared node graph"></a><br><strong>Your workflow, directly · Dark</strong><br>Open and edit the actual ComfyUI graph inside AWIW.</td>
    <td width="50%" valign="top"><a href="docs/images/showcase-comfy-launcher-light.webp"><img src="docs/images/showcase-comfy-launcher-light.webp" alt="Light ComfyUI Launcher with the running demo environment and runtime controls"></a><br><strong>Launch and monitor · Light</strong><br>Start a registered environment and follow its connection, runtime options and logs.</td>
  </tr>
</table>

[See the update-check screen](docs/images/showcase-comfy-updates-light.webp)

## Civitai

Discover models and prepare material to share.

- **Explore.** Search models and curated feeds, review downloads, and check for updates.
- **Prepare.** Create image posts or articles in Studio. Remote Studio submissions are unpublished drafts.

<table>
  <tr>
    <td width="50%" valign="top"><a href="docs/images/showcase-civitai-search-light.webp"><img src="docs/images/showcase-civitai-search-light.webp" alt="Light Civitai search with actual landscape LoRA results"></a><br><strong>Find a model · Light</strong><br>Search the live Civitai catalog and inspect model results from AWIW.</td>
    <td width="50%" valign="top"><a href="docs/images/showcase-civitai-collection-real-dark.webp"><img src="docs/images/showcase-civitai-collection-real-dark.webp" alt="Dark Curate view with the existing Highly creative public Civitai collection and its actual images"></a><br><strong>Keep inspiration together · Dark</strong><br>Return to registered public collections and explore their images inside AWIW.</td>
  </tr>
</table>

<details>
<summary>Read official news inside AWIW · Dark</summary>

<p><a href="docs/images/showcase-civitai-news-dark.webp"><img src="docs/images/showcase-civitai-news-dark.webp" alt="Dark Civitai Updates with an actual announcement opened beside the news list"></a><br><strong>Read in context · Dark</strong><br>Open an announcement beside the list and read its full content in AWIW.</p>

</details>

[Image-post draft](docs/images/showcase-civitai-image-studio-light.webp) · [Article editor](docs/images/showcase-civitai-article-dark.webp)

## Tasks & activity

Follow running jobs and review recorded activity.

Check progress, inspect completion or errors, and review past activity when you return to a project.

<table>
  <tr>
    <td width="50%" valign="top"><a href="docs/images/showcase-tasks-light.webp"><img src="docs/images/showcase-tasks-light.webp" alt="Light Tasks view with actual recorded demonstration jobs and their status"></a><br><strong>Follow the work · Light</strong><br>Find recorded jobs and inspect their status and results.</td>
    <td width="50%" valign="top"><a href="docs/images/showcase-activity-light.webp"><img src="docs/images/showcase-activity-light.webp" alt="Light Activity view with actual application events from the demonstration environment"></a><br><strong>Return to the record · Light</strong><br>Review recorded activity when checking what happened.</td>
  </tr>
</table>

## Two ways to bring AI in

Discuss work inside AWIW with SYNAVIQUE, or use AWIW tools from an external AI chat through MCP.

### SYNAVIQUE

Bring Codex and Claude into one shared conversation.

- **Start.** Use the official Codex and Claude CLIs installed and signed in on your PC with your own subscriptions. Create a room and choose models.
- **Discuss and work.** Ask either AI, invite both to discuss, or have them check each other's proposals. Attach images and files for creative decisions, project research, file review, and requested work within your permissions.
- **Follow and keep.** See reported usage limits, stop a reply, and export the conversation as Markdown. Requests go to the providers and use their limits.

**You make the final decisions.** An AI's reply is material to review, not permission to act. Attachment delivery is implemented; image interpretation and attachment comprehension have not been comprehensively validated with live models.

<p><a href="docs/images/showcase-synavique-conversation-dark.webp"><img src="docs/images/showcase-synavique-conversation-dark.webp" alt="Actual English replies from Codex and Claude discussing a README introduction in SYNAVIQUE"></a><br><strong>Codex and Claude in one conversation</strong><br>A new shared English discussion about the README introduction.</p>

[SYNAVIQUE setup and permissions](docs/synavique.en.md)

This README was co-written by Codex and Claude in SYNAVIQUE.

### MCP

Use AWIW's tools from a compatible external AI client.

- **Connect.** Open **Settings → AI connections** and connect your client with the permissions you choose.
- **Ask.** For example, ask the AI to find an image in your library and inspect its metadata before preparing the next creation step. Available tools cover assets, composers, saved work, and management; actions depend on the client and granted permissions.
- **Prepare.** Keep AWIW running. Generation also needs the relevant runtime and models.

<p><a href="docs/images/showcase-mcp-settings-light.webp"><img src="docs/images/showcase-mcp-settings-light.webp" alt="Light AI connections settings showing the actual MCP connection and tool-permission interface"></a><br><strong>Choose the connection · Light</strong><br>Prepare an external AI connection and review its tool permissions in Settings.</p>

[MCP connection guide](docs/local-mcp.en.md)

## Supported models

- Image: Krea2 Turbo, Qwen Image, SD/SDXL, FLUX.1 Dev, FLUX.3 Image Klein, Anima, Z-Image, MOSS-Image
- Video: Wan 2.2, LTX 2.3, MiniMax H3
- Music: YuE2, ACE-Step 1.5 Turbo
- Voice: Qwen3-TTS, CosyVoice3, Qwen3-ASR, Whisper

Speed and quality depend on the model, settings, and hardware. Each model follows its provider's terms.

<a name="get-started"></a>

## 🚀 Get started

### If you have a prepared Windows build

Extract the complete build into a writable folder and run **`start.cmd`**. It creates **`AWIW.lnk`** for later starts. A prepared build includes Node.js and uses that bundled executable; you do not need to install system Node.js or npm. If a bundled file is missing or damaged, extract a complete build into a new folder rather than replacing its runtime with another Node.js installation.

The [0.2.0-preview.2 release download](https://github.com/chkeeho80/AWIW-WEB/releases/tag/v0.2.0-preview.2) and GitHub's **Code → Download ZIP** are source packages. They prepare their own runtime on first launch using the source setup below. This preview does not include a prepared binary build.

### Start from GitHub source on Windows x64

Download **Code → Download ZIP**, extract it completely into a writable folder, and run **`start.cmd`**. You do not need to install Node.js or npm first. If you prefer cloning, install **[Git](https://git-scm.com/install/windows)** and use:

```powershell
git clone https://github.com/chkeeho80/AWIW-WEB.git
cd AWIW-WEB
.\start.cmd
```

On its first source launch, AWIW downloads its pinned **Node.js 24.22.1 LTS** distribution, verifies size limits and the fixed SHA-256, and prepares it under **`runtimes/node`**. It uses that app-owned Node to prepare the app dependencies and start the server, whether or not system Node.js is installed. AWIW does not change the operating system's PATH or settings; it selects the app runtime for its own child processes. The source archive does not already contain this runtime or the installed dependencies: initial preparation needs internet, disk space, and time. Generation engines and model weights are not included in this Node preparation.

**First-run preparation appears in a small Windows window before Node.js is ready.** It follows the existing automatic installation through the app dependencies and built-in ComfyUI. Downloads show measured bytes when a total is available; other steps use an animated gauge. A check appears only after that step's checks finish. Once ready, choose **Open AWIW (`AWIW 열기`)** to open your browser. Later starts reuse the prepared environment and show a compact ready window with the same button; the browser never opens automatically. A separate **Environment Recovery** screen appears when preparation needs repair. Closing a window does not stop the server or cancel an installation already running.

<details>
<summary><strong>For development: run npm commands directly</strong></summary>

Developers can instead use a separately installed **[Node.js 24 or later](https://nodejs.org/en/download)** and run `npm ci` followed by `npm start`, then open the printed local address. This optional development route requires its own Node.js/npm and is separate from `start.cmd`'s app-owned runtime preparation and open button.

</details>

Choose **Open AWIW** in the startup window when you want to enter the app. The app's default address is [http://127.0.0.1:4173](http://127.0.0.1:4173). The web interface defaults to English; Korean is available in **Settings → General**.

[First-run preparation and recovery](docs/first-run.en.md) explains the difference between app startup, the generation environment, and model downloads.

> [!TIP]
> **Start with what you have.** Register your existing folders in Assets. You can browse and organize files before setting up a generation model, or open Prompt Composer to begin with an idea.
> Browsing assets and writing prompts need no generation engine.

### Prepare local generation

After the server starts on a normal Windows x64 first launch, AWIW automatically prepares its required built-in ComfyUI through the Git installation path, including its Python environment and bundled nodes. Opening a browser page is not the trigger. The first-run window shows this preparation, including the Visual C++ runtime check and installation when needed. Windows may show its existing administrator permission prompt; AWIW does not restart Windows automatically. Progress and recovery remain available in **Comfy → Launcher** after entering the app. An existing external ComfyUI can be added separately.

**Models are separate downloads.** Use **Model Hub** for the selected model's required files, then return to its composer and refresh readiness. A prepared ComfyUI environment does not mean every model or creation feature is ready.

### Add optional help

Prepare local writing and image-analysis models from the composer AI settings. Voice checks its own runtime and model files separately: its initial runtime preparation reuses an installed local ComfyUI Python environment, while its models come from Model Hub. ComfyUI does not need to stay running for Voice. SYNAVIQUE requires separately installed, signed-in CLIs. You do not need every optional feature to browse assets and write.

<details>
<summary><strong>Hardware and runtime notes</strong></summary>

- Managed ComfyUI install offers NVIDIA CUDA and CPU profiles on Windows x64.
- There is no dedicated AMD or Intel GPU install profile.
- Local AI assistance uses a separate Vulkan/CPU runtime; Voice has its own runtime.
- Memory needs and speed depend on model, resolution, duration, and settings.
- An existing ComfyUI must have the nodes and models your workflow needs.
- A model appearing in a file list does not mean it works for every operation.

</details>

<details>
<summary><strong>Local storage and online services</strong></summary>

The asset catalog, saved work, and settings are stored locally. Source files and output folders may live elsewhere on your PC. Model downloads, Civitai, SYNAVIQUE provider requests, and connected AI services use the network. Back up both the app data and the folders you use.

</details>

## Still being built

AWIW is a hobby project in active development. Director's external-AI Film workflow is experimental, and the older local Film, Music Video, and Radio Drama paths include paused work — do not treat them as finished production features.

Engines differ in editing capability, hardware needs, and output quality. Review what you make before sharing it.

## Why I built it

I started AWIW as a tool for myself. I wanted to begin with the models and creative files I already had, keep them organized, and make new things without having to start over each time. I am sharing it so others can try it while it grows. If it helps you, I would love to hear. If it gets in your way, that is useful too.

[Share feedback or report a problem](https://github.com/chkeeho80/AWIW-WEB/issues)

Continue: [English guides](docs/README.en.md) · [Support and requirements](docs/current-support.en.md) · [Data and backups](docs/user-data-backup.en.md)

## License

Copyright (C) 2026 chkeeho80 and AWIW contributors.

AWIW's original application code and accompanying project documentation are licensed under the **GNU General Public License, version 3 only (`GPL-3.0-only`)**. You may redistribute and modify them under those terms. AWIW is provided without warranty; see [LICENSE](LICENSE) for the full terms.

Third-party code, libraries, runtimes, model weights, and credited media retain their own licenses and notices. See the [interface asset credits](public/ASSET-CREDITS.md), [screenshot credits](docs/images/README.md), and [default Voice recording credits](resources/voice-presets/README.md). Using AWIW does not by itself apply the app's GPL license to your input files or generated media; the applicable model and source-asset terms still apply.

## ☕ Support AWIW

AWIW is a personal hobby project, built and shared for anyone who might find it useful. If you enjoy using it and would like to support its continued development, you can buy me a coffee. Thank you!

<a href="https://ko-fi.com/Z8Z41U9HEB"><img src="https://storage.ko-fi.com/cdn/kofi3.png?v=6" height="36" alt="Support AWIW on Ko-fi"></a>

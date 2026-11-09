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

**Start with what you have.** AWIW is a local creative workspace you run on your own PC and use through your browser. Bring together the models, images, videos and audio you already have, explore how they were made, and build on them.

You can begin by organizing a collection without generating anything. When you want to create, write a prompt, generate an image, video, song or speech, or build reusable character references. Edit the results and return them to your library for the next project. Saved work keeps the drafts and settings so you can continue later.

Work directly with the controls, ask Codex or Claude for help inside AWIW, or use AWIW's tools from a compatible external AI chat through MCP. ComfyUI handles supported image, video and music generation; Voice and local AI assistance have their own runtimes. You choose which capabilities to prepare and use.

[What you can do](#what-you-can-do) · [Explore your collection](#library) · [Create](#create) · [Edit](#edit) · [Director](#director) · [AI collaboration](#two-ways-to-bring-ai-in) · [Get started](#get-started)

<!-- Add the current-build walkthrough here, and screenshots beside the relevant features, after those workflows are validated. -->

## What you can do

| Area | What it is for |
| --- | --- |
| [Library](#library) | Find, inspect and reuse existing models and creative files |
| [Prompt](#prompt) | Develop ideas with text, reusable materials and optional AI help |
| [Image](#image) | Generate images and explore new directions from references |
| [Video](#video) | Generate a clip from the inputs supported by your selected model |
| [Music](#music) | Create songs or instrumentals and revisit sections of a track |
| [Voice](#voice) | Generate speech or transcribe audio |
| [Character](#character) | Establish a representative character image and approved reference views |
| [Edit](#edit) | Adjust images and finish existing videos |
| [Director](#director) | Build character shorts across cuts and explore experimental Film production |
| [ComfyUI](#comfyui) | Prepare generation environments and work directly with their graphs |
| [Civitai](#civitai) | Discover models and images, then prepare material to share |
| [Records](#records) | Follow tasks and return to saved work and execution history |
| [SYNAVIQUE and MCP](#two-ways-to-bring-ai-in) | Work with AI inside AWIW or from an external chat |

## Library

Your existing files are the starting point. Register folders of models, images, videos and audio, then explore them together rather than searching through scattered directories.

- **Organize.** Browse folders and types, search, mark favorites and collect related assets. Supporting model components sit alongside the model library, while music and voice share an audio library.
- **Inspect.** Open a quick preview or full details to see available prompts, generation settings, model information and related assets. Civitai metadata can help identify local models and their examples.
- **Continue.** Send supported assets or settings to Create, Edit or ComfyUI. A generated result can become the reference or starting point for your next work.

Characters have their own approved references and generation history. Production flow shows how a saved film's story, references, scenes and results connect. Registering a folder indexes its files; it does not move the entire collection into AWIW.

[Library guide](docs/assets.en.md)

## Create

Each creation workspace keeps its inputs, settings and results together. Start a new work, keep alternatives in separate work tabs, and reopen saved work when you return. A saved draft contains your settings; a saved result is a media file you can inspect and reuse in Library.

### Prompt

Turn an idea into a prompt you can keep editing.

- Write directly or combine reusable style, lighting, composition and environment materials.
- Use optional local AI to propose alternatives, refine a draft or examine a reference image. Review suggestions before applying them.
- Copy, save or send a prompt to Image or ComfyUI. Writing and organizing prompts work without a generation engine.

### Image

Choose a prepared model, describe an image and generate it with the size and sampling options you need.

- Add compatible LoRAs and adjust their strengths to shape the result.
- Use AI Remix to explore a reference's subject, composition, lighting or style, compare proposed prompts and generate a new interpretation.
- Inspect the output, reuse its settings, or carry it into Edit or Video. Supported upscaling can run after generation when its engine is prepared.

AI Remix helps write a new generation prompt. To change an existing image's pixels, open it in Edit.

### Video

Describe a scene and its motion, then supply the inputs your selected model accepts: text, a starting image, ending images or references.

- Choose a model and input mode, then set duration, resolution, sound and compatible LoRAs.
- Use supported image, video and audio references with FastH3 Omni, or the appropriate inputs for another video model.
- Play the generated result, keep useful takes and reopen the saved settings for another attempt. Send an existing result to Edit for finishing.

Video creation produces individual clips. AI Influencer, described below, provides the per-cut selection and assembly workflow for a short made from several clips.

### Music

Create a song from a musical style and lyrics, or use a supported engine to generate an instrumental.

- Write and revise the lyrics and style yourself, with optional local AI help for alternatives.
- Generate with a prepared music engine, listen to the result and keep the work and audio for reuse.
- With a compatible ACE-Step Repaint setup, regenerate a section or extend a track's ending while preserving the source as a separate file.

### Voice

Make spoken audio from a script, or turn a recording into editable text.

- Choose a prepared speech model, language and supported voice or reference recording, then generate and listen to the speech.
- Transcribe a file, an audio asset or a microphone recording, and edit the returned text.
- Save the result and its work for reuse. Voice's runtime is separate from ComfyUI; available voices and reference behavior depend on the model.

### Character

Build a reusable visual identity before making a character video.

- Generate face candidates or choose an existing image, then confirm the representative image you want to keep.
- Create the required reference views from that representative, inspect each view and approve the ones to use. The grid shows the references together; the detail panel contains their actions.
- Revisit previous attempts in character assets, or make a new version from the representative image and create that version's own references. Use approved references in AI Influencer.

[Create guide](docs/composers.en.md)

## Edit

Open a result from Library or load an existing file. Keep working in the editor and save a separate output that can return to your collection.

### Image editing

Crop or resize an image, adjust its colors, apply a filter or LUT, and compare it with the source. For AI editing, describe a change and use the masks, references or outline guides supported by the chosen engine. Image analysis is available when requested and prepared.

Review generated alternatives beside the source before keeping a result. Whole-image editing can change identity, composition or details beyond the request, so the editing method matters.

### Video editing

Trim a source, choose framing and crop, and position titles, captions or watermarks in the preview. Import an SRT or write captions, adjust original audio, and use supported color or upscaling controls.

Check an encoded preview before rendering and saving the full output. This workspace finishes an existing video; AI Influencer handles arranging several generated cuts. SeedVR2 and optional NVIDIA RTX VSR have different preparation and input requirements.

[Editing guide](docs/editing.en.md)

## Director

### AI Influencer

Make character-based shorts for social video without moving back and forth between a scene setup page and Video Composer.

- **Cast and direct.** Choose a character and approved references, then set each cut's location, wardrobe, action, camera, sound and dialogue or lyrics.
- **Generate and choose.** Make the cuts individually and compare their takes. Select the result you want for each cut.
- **Assemble.** Arrange the cuts on the timeline, check the chosen takes, and save one assembled short video.

Manual editing keeps these controls in the work itself. AI Create adds a dedicated conversation and production canvas where you can request work and inspect the actual candidates, references and results as they arrive. AI chat needs a supported authenticated CLI; manual production does not need a chat subscription.

### Film and retained work

Film is an experimental director-AI workspace. Develop a story and references into scene plans, follow generation and review on the production map, and inspect sound and results. The app's work-specific chat and compatible external MCP clients use the shared production tools.

Music Video and Radio Drama currently provide read-only access to retained work and linked media. New production in those two areas is on hold. Film continuity and longer productions also remain areas of development.

[Director guide](docs/director.en.md)

## ComfyUI

Run and maintain the generation environment from the same app where you keep your creative work.

- **Launcher and Workspace.** Prepare the built-in ComfyUI or register an existing environment, choose where to run, and open its actual canvas inside AWIW.
- **Model Hub.** Review the components a selected model needs, reuse verified matching files and download the missing files to the appropriate model folders.
- **Updates, Custom Nodes and Console.** Inspect versions and dependencies, review maintenance actions and follow command output.

The canvas remains ComfyUI's graph, with supported AWIW workflow and asset handoffs. An environment being connected does not mean every model and node is ready.

[ComfyUI guide](docs/comfy.en.md)

## Civitai

Find inspiration and models, then prepare your own material to share.

- **Curate.** Explore featured images, saved feeds and public collections. Filter the results and inspect available prompts and model metadata.
- **Search.** Review model versions, files and local matches before downloading into the intended model folders.
- **Studio and Updates.** Arrange images and generation information for a post, write an article draft, or read announcements inside AWIW. Remote Studio submissions are unpublished drafts for review.

[Civitai guide](docs/civitai.en.md)

## Records

Follow tasks while downloads, indexing or generation run. Revisit activity and execution history to inspect what happened, or open saved work to continue its drafts and settings.

Home brings recent work, results and preparation status together. Settings manages appearance, language, connections, download destinations and app updates.

## Two ways to bring AI in

### SYNAVIQUE

Bring Codex and Claude into a shared conversation inside AWIW. Ask either AI, invite both into a discussion, attach relevant files and let them check proposals or carry out requested work through the permitted tools.

Conversations remain in the local database. Follow working/waiting states, inspect reported usage and choose the conversation's AWIW execution approvals. Provider subscriptions, native CLI permissions and external-service approvals still apply.

[SYNAVIQUE guide](docs/synavique.en.md)

### External MCP clients

Use AWIW's enabled tools from a compatible external AI chat. For example, ask it to find an image in Library, inspect its metadata, prepare a supported creation request, then retrieve the actual result.

Tool discovery describes what the connection can use. AWIW must be running, and generation still needs its environment and models. Choose the connection and permissions in **Settings → AI connections**.

[AI and MCP connection guide](docs/local-mcp.en.md)

Local writing and image-analysis assistants are another optional aid within the editors. These use separately prepared models. Local storage does not make Civitai or external-provider requests offline.

## Supported models

- **Image:** Krea2 Turbo, Qwen Image, SD/SDXL, FLUX.1 Dev, FLUX.3 Image Klein, Anima, Z-Image and MOSS-Image.
- **Video:** Wan 2.2, LTX 2.3, MiniMax H3 and FastH3 Omni.
- **Music:** YuE2 and ACE-Step 1.5 Turbo.
- **Voice:** Qwen3-TTS and CosyVoice3 for speech; Qwen3-ASR and Whisper for transcription.

Required components, supported inputs and output quality vary by model and hardware. See [Current support](docs/current-support.en.md) before choosing a setup.

## Get started

1. Download the source ZIP from the [latest release](https://github.com/chkeeho80/AWIW-WEB/releases/latest).
2. Extract it completely into a writable folder on **Windows x64** and run **`start.cmd`**.
3. Wait for preparation, then choose **Open AWIW**. The default address is [http://127.0.0.1:4173](http://127.0.0.1:4173).

You do not need system Node.js or npm for this path. First-run setup prepares app-owned Node.js and production dependencies, followed by built-in ComfyUI preparation. Initial setup needs internet, disk space and time; generation models are downloaded separately. You can browse assets and write prompts before those models are ready.

Voice, local AI assistance and subscription-based chats have separate requirements. The [first-run guide](docs/first-run.en.md) explains preparation and recovery.

If the repository is private, downloads require a GitHub account with access. The in-app updater currently reads public official releases only; a browser's GitHub login does not enable private-release updates in AWIW.

## Still being built

AWIW is in active development, with versioned releases marking tested milestones. Film is experimental; new Music Video and Radio Drama production is on hold. Facial identity, voice consistency, scene connections and longer productions need further testing and refinement.

Managed setup targets Windows x64. Runtime readiness and one completed generation do not establish support or output quality for every model and hardware combination.

## Guides and your data

[User guides](docs/README.en.md) cover the workspaces in more detail. [Release notes](docs/releases.en.md) describe version changes, and [App updates](docs/app-updates.en.md) explains update requirements and recovery limits.

Back up both application data and the folders holding your originals and outputs. Asset registration and Git clone are not backups of your creative work. See [Data and backups](docs/user-data-backup.en.md).

For integrations and rebuilding, see [API and MCP contracts](docs/api.en.md) and [Source and distribution layout](docs/release-packaging.md), the latter currently documented in Korean.

## Why I built it

I started AWIW as a tool for myself. I wanted to begin with the models and creative files I already had, keep them organized, and make new things without having to start over each time. I am sharing it so others can try it while it grows. If it helps you, I would love to hear. If it gets in your way, that is useful too.

[Share feedback or report a problem](https://github.com/chkeeho80/AWIW-WEB/issues) · [Support development on Ko-fi](https://ko-fi.com/Z8Z41U9HEB)

## License

Copyright (C) 2026 chkeeho80 and AWIW contributors. AWIW's original application code and documentation are licensed under **GPL-3.0-only**; see [LICENSE](LICENSE).

Third-party code, models, runtimes and media retain their own terms. See [Interface asset credits](public/ASSET-CREDITS.md) and [Default Voice recording credits](resources/voice-presets/README.md). Using AWIW does not by itself apply the app's GPL license to your input files or generated media.

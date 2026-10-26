# AWIW

![Managed setup: Windows x64](https://img.shields.io/badge/managed_setup-Windows_x64-0078D6)
![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933)
![ComfyUI integrated](https://img.shields.io/badge/ComfyUI-integrated-6D28D9)
![In development](https://img.shields.io/badge/status-in_development-F59E0B)

**AWIW is an app you run on your own PC and use through your browser to create AI images, videos, music, and speech.**

Choose models and create through dedicated composer screens, organize files across your folders, and reopen saved drafts and settings to continue working. Image, video, and music generation integrate with ComfyUI; Voice uses a separate runtime. SYNAVIQUE brings Codex and Claude into a shared conversation for discussing ideas, reviewing project materials, and carrying out requested work within your permissions.

It suits people who already collect models and images, or who want to try local AI creation without assembling every piece by hand.

**English** · [한국어](README.ko.md)

[What you can do](#what-you-can-do) ·
[Two ways to bring AI in](#two-ways-to-bring-ai-in) ·
[Get started](#get-started)

> [!NOTE]
> **In active development.** Managed runtime setup targets Windows x64.
> Generation needs compatible models and runtimes; model weights are downloaded separately.

<!-- MEDIA 01 — HERO (to be added)
Wide image: a large Image Composer result, with small views of the asset library and a SYNAVIQUE conversation. Current English UI, one example project. -->

## What you can do

| Area | What it does |
| --- | --- |
| **Assets** | Browse models, images, video, and audio across folders you register |
| **Prompt** | Write and refine prompts |
| **Image** | Generate, remix, and edit |
| **Video** | Generate a single video |
| **Music** | Songs from style and lyrics |
| **Voice** | Speech and transcription |
| **Comfy** | Manage ComfyUI |
| **Civitai** | Explore and prepare posts |
| **Tasks & activity** | Follow running jobs and review recorded activity |
| **SYNAVIQUE** | Talk with Codex and Claude together |
| **MCP** | Use AWIW from an external AI chat |

### An example of connected work

Prepare a prompt, generate an image, then send the result to Video Composer as a starting image. You can also start with an existing image from Assets.

```mermaid
flowchart LR
    P["Prompt · Draft"] --> I["Image · Generate"]
    A["Assets · Image"] --> I
    I --> V["Video · Animate"]
    A --> V
    classDef source fill:#dbeafe,stroke:#2563eb,color:#172554
    classDef create fill:#ede9fe,stroke:#7c3aed,color:#2e1065
    class P,A source
    class I,V create
```

---

## Image: make it, change it, or explore from it

### Generate an image

Choose a prepared environment and model, add a LoRA if you like, write a prompt, set size and options, and generate. Results appear in the composer; reuse their settings or send the image on to video.

### Explore with AI Remix

Analyze a reference image, mark what to keep or change (subject, composition, background, lighting, color, style, mood), and compare three proposed prompts. Apply one, edit it, and generate. Remix writes new prompts; it does not edit the source pixels.

### Edit the image itself

To change the image itself, use a supported AI editing engine (instruction editing, masked editing, structure guides — capabilities depend on the engine). Crop, resize, adjust color, apply a LUT, or upscale afterwards.

<!-- MEDIA 02–03 — generate screen; source vs. edited result with the actual edit instruction (to be added) -->

## Video: from a still to motion

Send an image from Assets or Image Composer into Video Composer. Choose a video model and provide the inputs it supports, such as a starting image or reference images. Describe the motion and generate a video. Ending-image inputs and generated audio depend on the model. After generation, preview the result, adjust its trim range and soundtrack, and export. Reuse its settings for another attempt.

Not sure where to start? Compare three AI-assisted video concepts first.

AWIW makes single videos; it is not a multi-clip editor.

<!-- MEDIA 04 — source image beside a playable result (to be added) -->

## Prompt: develop an idea before you generate

Combine natural language, tags, and reusable creative materials. Switch between text and block editing and keep several drafts. Optional local AI can propose three candidates, have a second model review them (advisory only), and refine a draft from your feedback. Writing, saving, and copying need no generation engine.

## Music and Voice

### Music

Write a style and lyrics, optionally with local AI help, and generate with a supported music model. With a compatible ACE-Step Repaint setup, pick an existing track and regenerate a section or extend its ending. The result is saved as a new file; the source is never overwritten.

### Voice

Prepare Voice's own runtime, which is separate from ComfyUI. Choose a speech model and language, then select a supported voice or provide reference audio, depending on the model. Enter your text, generate speech, preview it, and save the result as an audio asset. Or transcribe an audio file, a library asset, or a microphone recording, edit the text, and save it as Voice work you can reopen.

<!-- MEDIA 05 — Prompt candidates; Music lyrics and result; a short audio example (to be added) -->

---

## Assets: your library, not just a folder

Register folders and AWIW indexes them. Search, filter, favorite, and group items into collections. Open an item to see its details and generation information, compare images, then send it where it is useful: editing, generation, video, or a Comfy workflow with its settings.

Saved **results** are files in your library. Saved **work** is the settings and drafts you were composing, which you can reopen and continue.

## ComfyUI without the setup pain

**Launcher.** Prepare the built-in ComfyUI, or analyze and register one you already have. Choose the environment, start it, watch status and logs, and stop it when you are done.

**Model Hub.** Choose a model bundle and review its required components, download sources, and destinations. AWIW reuses verified matching files in configured model folders and lists the remaining downloads. Start the downloads when you are ready. A filename match is not a guarantee that a model works for every operation.

Updates, custom nodes, and console output are in the same app.

---

## Two ways to bring AI in

**SYNAVIQUE — AI conversations inside AWIW.** Create a room with Codex and Claude. Ask either one, invite both to discuss, or have them check each other's proposals. Attach images and files, choose models, see reported usage limits, stop a reply, and export the conversation as Markdown. It covers creative decisions, project research, and file review within the permissions you set. You make the final decisions: an AI's reply is material to review, not permission to act. SYNAVIQUE runs the official Codex and Claude CLIs already installed and signed in on your PC with your own subscriptions; requests go to those providers and use their limits. Attachment delivery is implemented; image interpretation and attachment comprehension have not been comprehensively validated with live models.

**MCP — AWIW inside your AI chat.** Connect a compatible client under **Settings → AI connections**, and that AI can work with your assets, composers, saved work, and management tools within the permissions you grant. For example, ask a connected AI to find an image in your library and inspect its metadata before preparing the next creation step. Available actions depend on the client's tools and granted permissions. AWIW must be running; generation also needs the relevant runtime and models.

[SYNAVIQUE setup and permissions](docs/synavique.en.md) · [MCP connection guide](docs/local-mcp.en.md)

<!-- MEDIA 06 — SYNAVIQUE room with a short fictional discussion; MEDIA 07 — Model Hub status, Civitai Studio draft, saved-work picker (to be added) -->

## Civitai

Search models and curated feeds, review downloads, check for updates, and prepare image posts or articles in Studio. Remote Studio submissions are unpublished drafts.

## Supported models

- Image: Krea2 Turbo, Qwen Image, SD/SDXL, FLUX.1 Dev, FLUX.3 Image Klein, Anima, Z-Image
- Video: Wan 2.2, LTX 2.3, MiniMax H3
- Music: YuE2, ACE-Step 1.5 Turbo
- Voice: Qwen3-TTS, CosyVoice3, Qwen3-ASR, Whisper

Speed and quality depend on the model, settings, and hardware. Each model follows its provider's terms.

---

## Get started

Install **Node.js 24 or later** and **Git**, then:

```powershell
git clone https://github.com/chkeeho80/AWIW-WEB.git
cd AWIW-WEB
npm ci
npm start
```

Open **http://127.0.0.1:4173**. The interface defaults to English; Korean is available in **Settings → General**.

> [!TIP]
> **Start with what you have.** Register existing folders or open Prompt Composer.
> Browsing assets and writing prompts need no generation engine.

**Prepare local generation.** On a normal Windows x64 first launch, AWIW starts preparing its built-in ComfyUI. This needs internet, disk space, and time; follow progress in **Comfy → Launcher**. You can register an existing ComfyUI instead. Use **Model Hub** to prepare the components your model needs.

**Add optional help.** Prepare local writing and image-analysis models from the composer AI settings, Voice's runtime from Voice Composer, and signed-in CLIs for SYNAVIQUE. You do not need everything to begin.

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

---

## Still being built

AWIW is a hobby project in active development. Director's external-AI Film workflow is experimental, and the older local Film, Music Video, and Radio Drama paths include paused work — do not treat them as finished production features. Engines differ in editing capability, hardware needs, and output quality. Review what you make before sharing it.

## Why I built it

I started AWIW as a tool for myself: a place to try ideas and keep making something from the things I had collected. I am sharing it so others can try it while it grows. If it helps you, I would love to hear. If it gets in your way, that is useful too.

[Share feedback or report a problem](https://github.com/chkeeho80/AWIW-WEB/issues)

---

Continue: [English guides](docs/README.en.md) · [Support and requirements](docs/current-support.en.md) · [Data and backups](docs/user-data-backup.en.md)

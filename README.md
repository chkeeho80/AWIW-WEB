<div align="center">

# AWIW

### Create locally. Keep your ideas connected.

A workspace for AI images, video, music, and voice —
with your model library, creative drafts, and AI conversations close at hand.

**English** · [한국어](README.ko.md)

[Explore](#one-image-many-possibilities) ·
[Meet SYNAVIQUE](#two-ais-one-conversation) ·
[Get started](#get-started)

</div>

<!-- MEDIA 01 — HERO (to be added)
Wide image: a large Image Composer result, with smaller views of the
asset library and a SYNAVIQUE conversation. Current English UI, one example project. -->

Your next project might begin with a sentence, an image you saved,
a model you want to try, or a result worth revisiting.

AWIW connects those starting points. Write a prompt, generate or edit an
image, put it in motion, compose music, or work with speech. Save your work
and return to it without rebuilding every choice from memory.

Use composer controls for everyday creation, open ComfyUI workflows when you
want more control, and bring AI into the conversation when you want another
perspective.

> **In active development.** Managed runtime setup targets Windows x64.
> Generation needs compatible models and runtimes; model weights are
> downloaded separately.

## One image. Many possibilities.

### Find something worth working with

Browse models, images, videos, and audio across your registered folders.
Search, organize collections, mark favorites, and inspect the generation
information stored with an asset.

An image can become an editing source, a prompt reference, or the first
frame of a video.

<!-- MEDIA 02 — LIBRARY TO CREATION (to be added)
Short recording or two-frame strip: select an image in Assets, open its
details, send it to a composer. -->

### Explore a different direction

**AI Remix** analyzes a reference image. You mark what to keep or change —
subject, composition, background, lighting, color, style, mood — and compare
three proposed prompts. Apply one, edit it if you like, then generate.
Remix writes new prompts; it does not edit the source pixels.

To change the image itself, use a supported AI editing engine. Approaches
include instruction editing, masked editing, and structure guides;
capabilities depend on the engine.

Crop, resize, adjust color, apply a LUT, or use supported upscaling afterwards.

<!-- MEDIA 03 — EXPLORE AND EDIT (to be added)
Source and edited result side by side with the actual edit instruction.
If AI Remix is shown, label it separately (new prompts, not pixel editing). -->

### Put it in motion

Send an image to Video Composer, describe the movement, and choose a
compatible video model. Where supported, add an ending image, reference
images, and audio.

Not sure where to start? Compare three AI-assisted video concepts first.

Preview the result, trim the selected video, add or adjust an audio track,
and export. Reuse its settings for another attempt. Work is saved and can be
reopened.

<!-- MEDIA 04 — STILL TO MOTION (to be added)
Source image beside a playable video example. Same subject as MEDIA 02–03
so the three sections read as one story. -->

## Start with words. Add sound.

### Give an idea room to develop

Prompt Composer is a workspace of its own. Combine natural language, tags, and
reusable creative materials. Switch between text and block editing, keep
several drafts, and send a prompt to Image Composer or Comfy.

Optional local AI can propose three candidates, have a second model review
them, and refine a draft from your feedback. Reviews are advisory;
you decide what to apply.

Writing, saving, and copying work without a generation engine.

### Write a song, then revisit a section

Develop a style and lyrics, optionally with local AI help, and generate with a
supported music model. With a compatible ACE-Step Repaint setup, pick an
existing music asset and regenerate a section or extend its ending.
The result is saved as a new file; the source is never overwritten.

### Text to speech, and speech to text

Generate speech from text, or transcribe an audio file, a library asset, or a
microphone recording. Save generated speech as an audio asset. Edit a
transcript and keep it as Voice work you can reopen.

Voice runs in its own environment, separate from ComfyUI.

<!-- MEDIA 05 — WORDS AND SOUND (to be added)
Two panels: Prompt Composer with candidates, and Music Composer with lyrics
and a result. Link a short playable music or speech example. -->

## Two AIs. One conversation.

### SYNAVIQUE

Bring Codex and Claude into the same room.

Ask either one, invite both to discuss an idea, or have them check each other's
proposals. Attach images and files, and keep the conversation, room notes, and
reported tool activity together. Choose models, see reported usage limits, stop
a reply, and export the conversation as Markdown.

It covers creative decisions, project research, file review, and requested
work within the permissions you allow — not only prompt advice.

**You make the final decisions.** An AI's reply is material to review,
not permission to act.

SYNAVIQUE runs the official Codex and Claude CLIs already installed and signed
in on your PC with your own subscriptions. Requests go to those providers and
use their limits. Attachment delivery is implemented; image interpretation and
attachment comprehension have not been comprehensively validated with live
models.

<!-- MEDIA 06 — A USEFUL CONVERSATION (to be added)
Current English UI, short fictional project discussion: one concrete proposal
and a meaningful second opinion, model selection, one expanded tool-activity
entry. No private chats, credentials, or personal paths. -->

## Use AWIW from your AI chat, too

Through **MCP**, compatible external AI clients can work with AWIW's assets,
composers, saved work, and management tools, within the permissions you grant.

- **SYNAVIQUE** brings AI conversations into AWIW.
- **MCP** makes AWIW's tools available inside an external AI conversation.

Set up connections in **Settings → AI connections**. AWIW must be running;
generation also needs the relevant runtime and models.

[Connection guide — Korean](docs/local-mcp.md)

## Supported models

- Image: Krea2 Turbo, Qwen Image, SD/SDXL, FLUX.1 Dev, FLUX.3 Image Klein, Anima, Z-Image
- Video: Wan 2.2, LTX 2.3, MiniMax H3
- Music: YuE2, ACE-Step 1.5 Turbo
- Voice: Qwen3-TTS, CosyVoice3, Qwen3-ASR, Whisper

Speed and quality depend on the model, settings, and hardware.
Each model follows its provider's terms.

## Keep the tools within reach

**ComfyUI, integrated.** Use the composers, or open workflows directly. The
Launcher manages ComfyUI environments, Model Hub helps you prepare required
model components, and updates, custom nodes, and console output are in the same app.

**Civitai, connected.** Explore models and feeds, review downloads, check for
updates, and prepare image posts or articles in Studio. Remote Studio
submissions are unpublished drafts.

**Work you can return to.** Save and reopen composer work, reuse settings
from results, and follow running tasks and recorded activity.

<!-- MEDIA 07 — SUPPORTING STRIP (to be added)
Model Hub status, a Civitai Studio draft, a saved-work picker. Keep it small. -->

## Get started

Install **Node.js 24 or later** and **Git**, then:

```powershell
git clone https://github.com/chkeeho80/AWIW-WEB.git
cd AWIW-WEB
npm ci
npm start
```

Open **http://127.0.0.1:4173** if the browser does not open. The interface
defaults to English; Korean is available in **Settings → General**.

**Organize or write first.** Register existing folders or open Prompt Composer.
Browsing assets and writing prompts need no generation engine.

**Prepare local generation.** On a normal Windows x64 first launch, AWIW starts
preparing its built-in ComfyUI. This needs internet, disk space, and time;
follow progress in **Comfy → Launcher**. You can register an existing ComfyUI
instead. Use **Model Hub** to prepare the components your model needs.

**Add optional help.** Prepare local writing and image-analysis models from the
composer AI settings, Voice's runtime from Voice Composer, and signed-in CLIs
for SYNAVIQUE. You don't need everything to begin.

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

The asset catalog, saved work, and settings are stored locally. Source files and
output folders may live elsewhere on your PC. Model downloads, Civitai,
SYNAVIQUE provider requests, and connected AI services use the network.
Back up both the app data and the folders you use.

</details>

## Still being built

AWIW is a hobby project in active development. Director's external-AI Film
workflow is experimental, and the older local Film, Music Video, and Radio Drama
paths include paused work — don't treat them as finished production features.
Engines differ in editing capability, hardware needs, and output quality.
Review what you make before sharing it.

## Built because I wanted to use it

I started AWIW as a tool for myself: a place to try ideas and keep making
something from the things I'd collected. I'm sharing it so others can try it
while it grows. If it helps you, I'd love to hear. If it gets in your way,
that's useful too.

[Share feedback or report a problem](https://github.com/chkeeho80/AWIW-WEB/issues)

---

More: [Guides — mostly Korean](docs/README.md) ·
[Support notes — Korean](docs/current-support.md) ·
[Data and backups — Korean](docs/user-data-backup.md) ·
[SYNAVIQUE guide — Korean](docs/synavique.md)

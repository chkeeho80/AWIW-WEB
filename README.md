# AWIW

**English** · [한국어](README.ko.md)

<h3 align="center">Turn your AI collection into your next creation.</h3>

<p align="center">
  Organize models and media on your PC.<br>
  Bring them into prompts, images, videos, and music in a local creative workspace.
</p>

<p align="center">
  <a href="#find-create-and-pick-up-where-you-left-off">Explore</a> ·
  <a href="#synavique-think-together">SYNAVIQUE</a> ·
  <a href="#get-started">Get started</a> ·
  <a href="docs/README.md">Guides</a>
</p>

![AWIW Image Composer showing model, LoRA, prompt, generation settings, and results](docs/images/awiw-image-en.jpg)

<p align="center">
  <sub>Asset library · Creative composers · ComfyUI · Shared AI conversations</sub>
</p>

AWIW connects the models and results you have collected across folders
with the work you want to make next.
Generate through ComfyUI, reuse images and settings, and return to saved work.

> In active development. Managed installation targets Windows x64.
> Asset management and manual prompt writing work without a running generation engine.

## Find, create, and pick up where you left off

### Start with what you have

Browse models and media from multiple drives in one library.
Organize folders and collections, search your assets, and keep favorites close.

Use an image as an editing source, a remix reference,
or the first frame of a video.

![AWIW asset library with folder navigation, search, and image previews](docs/images/awiw-library-en.jpg)

### Turn an idea into work

| Workspace | What you can do |
| --- | --- |
| **Prompts** | Combine natural language, tags, and creative ingredients. Save drafts and use a prepared local AI model to analyze references or explore alternatives. |
| **Images** | Generate with selected models and LoRAs. Get three new prompt suggestions through AI Remix. Use supported AI editing engines, cropping, resizing, color adjustments, and LUTs. |
| **Video** | Bring an image into motion. Use local AI to compare three video concepts, refine one, and generate a single video. |
| **Music** | Develop style and lyric ideas, then generate music. |
| **Voice** | Generate speech from text and transcribe audio. Save generated speech as audio assets and transcripts as editable Voice work. |
| **Civitai** | Browse models and curated feeds, review downloads, and prepare image posts and articles as unpublished drafts. |

Work through composer controls for everyday creation,
or open the Comfy workspace to edit and run workflows directly.

### Return to a result you liked

Reopen saved work and reuse its settings.
Move between ideas with tabs and drafts.
Follow generation progress, supported live previews, and task history.

Your asset catalog, saved work, and settings are stored locally.
Optional external-AI and Civitai integrations are separate from local storage.

## SYNAVIQUE: think together

Bring Codex and Claude into one conversation
to explore ideas and review project materials.

Ask either AI individually or invite both.
Compare their perspectives, choose project folders and work permissions,
and inspect answer sources and tool activity as the discussion develops.

Each AI you use requires its official CLI and subscription sign-in.
AI requests are sent to the respective provider and follow its usage limits and policies.

[Setup and usage guide →](docs/synavique.md)

## Get started

**Requirements:** Node.js 24 or later and Git.
Managed ComfyUI and local AI installation targets Windows x64.

```powershell
git clone https://github.com/chkeeho80/AWIW-WEB.git
cd AWIW-WEB
npm ci
npm start
```

Open **http://127.0.0.1:4173** in your browser.
The UI defaults to English; Korean is available in Settings → General.

1. **Prepare the runtime**
   The first normal Windows x64 launch prepares the built-in ComfyUI environment and dependencies.
   Allow time and an internet connection. Follow setup in Comfy → Launcher.
   You can also register an existing ComfyUI installation.
2. **Prepare models**
   Generation model weights are separate. Check Model Hub for required components,
   or connect model folders you already have.
3. **Start creating**
   Start ComfyUI from the Launcher when you want to generate.
   Optional local AI assistance is prepared separately in the shared AI settings.

The built-in ComfyUI installer provides NVIDIA CUDA or CPU profiles.
It does not provide dedicated AMD or Intel GPU installation profiles.
Local AI assistance uses a separate Vulkan/CPU runtime.

Memory requirements and useful execution speed depend on the selected model.
See the [current support guide](docs/current-support.md) for environment-specific details.

## Development status and documentation

Image, video, music, and voice features depend on the nodes and models
available in your selected runtime. Consult the guides for model support and terms.

Director's external-AI video production and the legacy Film, Music Video,
and Radio Drama paths include experimental or paused development.
They are distinct from ordinary composer features.
Detailed documentation records their supported scope and validation.

[Guides](docs/README.md) ·
[Current support](docs/current-support.md) ·
[Data and backups](docs/user-data-backup.md) ·
[Local API and MCP](docs/local-mcp.md) ·
[Verification](docs/verification.md)

Most detailed guides are currently in Korean; some technical documents are in English.

## Why I am making AWIW

AWIW began as a hobby project: a tool I wanted to use myself.

I want to make it more convenient to create something from collected materials,
then carry a result I like into the next idea.

I would love to hear what felt useful and where you got stuck.
Those experiences help shape what I work on next
and give me another reason to keep building.

---

<sub>
Screenshots show the real UI with isolated example data and simulated generation responses.
The example results do not demonstrate model quality or speed.
<a href="docs/images/README.md">Screenshot sources</a>
</sub>

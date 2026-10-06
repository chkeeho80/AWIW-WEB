# AWIW

**English** · [한국어](README.ko.md)

**A local creative workspace for your AI assets, prompts, images, videos, and music.**

AWIW is a browser app for browsing models and generated media, then bringing the assets you choose into a composer to create something new. It connects ComfyUI generation with Civitai discovery while keeping everyday work centered on models, prompts, LoRAs, and results. When you want to work directly with a workflow, the Comfy workspace is there too.

Your asset catalog, drafts, settings, and task history are stored on your PC. Prompt writing and asset management work without a running generation engine. AI assistance and generation require the corresponding runtime and models.

![Image composer with model, LoRA, prompt, and result controls](docs/images/composer-image.png)

*This Korean UI screenshot uses example data. The result image is an illustrative example of the workflow.*

[Features](#features) · [Getting started](#getting-started) · [Supported models and requirements](#supported-models-and-requirements) · [Your data](#your-data) · [Documentation (Korean)](docs/README.md)

## A connected creative workflow

- Register models and media across drives, then find them through folder trees, search, and metadata.
- Send an image to the video composer as a starting image, or reopen generation settings for your next creation.
- Compare prompt suggestions from local AI and apply the one you choose.
- Organize work in tabs and continue from automatically saved drafts.
- See generation progress, results, settings, and execution history together.

## Features

### Asset library

Manage **Models · Components · Images · Videos · Music · Prompts** in dedicated views.

Browse models by classification and drive-based folder trees. Preview images, videos, and music through thumbnails and playback. Search, filters, favorites, collections, notes, and tags help you organize assets, while the detail view shows metadata and generation settings.

Supporting files such as VAEs, text encoders, and Model Patches appear under Components. AWIW discovers model folders in registered Comfy environments and connects them to the library. File moves, renames, quarantine, and restoration let you review the proposed changes before applying them.

### Prompt writing

Write in natural language or tags, and combine styles and creative ingredients to refine your prompt. Local AI can help analyze images, suggest alternatives, and improve the current draft. Save a prompt or send it to the image composer.

### Image generation, remixing, and editing

Set the model, LoRAs and their weights, resolution, seed, sampling, and output format in one workspace. During generation, follow progress and sampling previews provided by the engine. Optional SeedVR2 upscaling, PNG/JPEG/WebP output, and reuse of generation settings are supported.

**AI Remix** analyzes a reference image and proposes three new generation prompts. Choose which elements to keep or change: subject, background, composition, lighting, color, style, and mood. This creates a new image through a prompt rather than editing the original pixels.

**Image editing** lets you modify, add, or remove content in a masked area, or generate a new image from a guide without a mask. Union supports Canny, Pose, Depth, Grayscale, HED, Lineart, MLSD, and Scribble guides. Image analysis suggests ways to use these methods. Some guide extractors need additional nodes and models; you can also import a prepared guide map.

### Video generation and clip arrangement

Choose Wan 2.2, LTX 2.3, or MiniMax H3 and configure the starting image, prompt, duration, resolution, FPS, LoRAs, and other settings. Models that support it can generate audio alongside the video.

The video AI assistant proposes **three video concepts** with different actions and developments based on the current image and your idea. Review and refine a candidate, then apply it as the generation prompt. Arrange generated or imported clips on a timeline, trim them, and export the result.

<details>
<summary>View the video composer</summary>

![Video composer with starting image, scene and motion, and LoRA controls](docs/images/composer-video.png)

*This UI screenshot uses example data. It does not represent an actual generation result or processing time.*

</details>

### Music and radio drama

The music composer connects **YuE2 and ACE-Step 1.5 Turbo AIO**. Set the musical style, composition ingredients, lyrics, and vocal direction. Compare AI ideas and lyric candidates, then generate, play, and save the music.

Radio drama combines story outlines, scripts, cast voices, acting directions, dialogue, and pauses to generate Korean or English speech. Existing music can be added as background music. This feature is experimental and continues to be refined.

### Comfy runtime management

Install and manage the built-in ComfyUI environment, or register an existing installation. The Launcher provides start, stop, restart, launch presets, and installation status. Check model and node support, Python, and package state from the same area.

The Workspace opens, edits, validates, and runs workflows, with a queue, execution history, and results. AWIW's own nodes are included in the app and prepared during built-in runtime installation. They can also be installed in external environments.

### Civitai discovery and drafts

**Search** finds models by name, hash, ID, or URL and shows versions, files, and whether you already have them. **Curate** builds feeds around creators, models, and prompt criteria. Review the files and destination before downloading.

**Studio** creates local image-post and article drafts with linked assets and attachments. After reviewing the content, you can submit an **unpublished draft** to Civitai. Submission requires a Civitai API key registered in Settings; public publishing is a separate step. Updates provides change logs and announcements.

### Tasks, activity, and external tools

Tasks shows ongoing work and supported controls such as cancellation and retry. Activity organizes events and execution logs by category. The sidebar resource monitor shows CPU, RAM, GPU, and VRAM usage.

The local API and MCP let external tools access supported asset and history queries and actions. Execution, downloads, and runtime management have permissions separate from read access. See the [connection guide](docs/local-mcp-readonly-2026-10-01.md) and [current coverage](docs/mcp-coverage-checklist-2026-10-02.md).

## Getting started

AWIW is under development. These instructions run the app **from GitHub source**. Managed installation of the built-in ComfyUI and local AI runtimes supports **Windows x64**. The UI defaults to English; you can switch to Korean in Settings → General.

### 1. Run the app

Install [Node.js](https://nodejs.org/) **24 or later** and Git.

```powershell
git clone https://github.com/chkeeho80/AWIW-WEB.git
cd AWIW-WEB
npm ci
npm start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173) in your browser. On Windows, launching through `start.cmd` also creates an `AWIW.lnk` shortcut for subsequent launches. Server restart and shutdown controls are in Settings → General.

### 2. Prepare generation

On the first normal launch on Windows x64, AWIW **automatically prepares the built-in ComfyUI installation**. It downloads ComfyUI source, the Python runtime, dependencies, and AWIW nodes, so this step requires an internet connection and time to install. Check progress or resume preparation through **View setup** in Comfy → Launcher.

Model weights are not included in the base installation. Choose the feature you want to use, then check Model Hub for the required files or connect folders containing models you already have. Start ComfyUI from the Launcher and confirm that the environment is ready before generating.

You can also register an existing ComfyUI installation. Available features depend on that environment's version, nodes, and models. Existing model folders can also be connected to the built-in environment.

### 3. Start from an asset

1. Register model, image, video, and music folders in Assets.
2. Create a new work tab in Composer, or use a generation or editing action in an asset's detail view.
3. Check the model and settings, then write a prompt or apply an AI suggestion.
4. Review the result and continue by reusing its settings, remixing it, or making a video.

For AI assistance, prepare the local AI runtime and models through the AI settings in the prompt composer. Local AI is optional when writing prompts yourself.

## Supported models and requirements

| Purpose | Current integrations |
| --- | --- |
| Images | Krea2 Turbo, Qwen Image 2.1, SD 1.5, SDXL / Pony / Illustrious, FLUX.1 Dev, Qwen Image, Anima Base v1.0, Z-Image Base / Turbo |
| Image guides | Eight Qwen Image Fun Union guide types; Pose uses DWPose extraction |
| Upscaling | SeedVR2 |
| Video | Wan 2.2, LTX 2.3, MiniMax H3 |
| Music | YuE2, ACE-Step 1.5 Turbo AIO |
| Local AI assistance | Gemma 4 E4B, Qwen3 4B / 8B, and additional model selection |

A model appearing in the app does not mean every file combination has been validated for execution or output quality. The required nodes and correct model files must be installed. Processing time and memory usage depend on the model, resolution, duration, and GPU.

H3 configuration and integration with the official native ComfyUI nodes have been checked; **actual GPU generation has not yet been verified**. A license notice is shown on first selection. Some Union guides require `comfyui_controlnet_aux` and additional extraction models. Local AI also lets you select Comfy text encoder files for compatibility experiments, but not every listed file works as a chat or image-analysis model.

Models are subject to their providers' terms. Preparation details and feature validation records are available through the [documentation index](docs/README.md), which is in Korean; some detailed documents are in English.

## Your data

AWIW runs on localhost and reads registered files on the PC running the backend. The default folders are:

```text
AWIW-WEB/
├─ .awiw-data/               Asset catalog, drafts, settings, history, cache, local AI models
├─ runtimes/
│  ├─ native/ComfyUI/        Built-in ComfyUI and its Python environment
│  └─ local-ai/              Local AI executables and installation downloads
└─ output/comfy/             Default generation output
```

Registered model and media files can remain in their existing folders. Change the data location with `AWIW_DATA_DIR` and the server port with `PORT`. Civitai search, downloads, and draft submission, as well as runtime installation downloads, connect to the corresponding external services.

**Back up your data separately from the source code.** Finish active work and stop the server, then copy the entire `.awiw-data` folder or your configured data folder. Keep model files, source media, and output folders as well. Personal assets, drafts, settings, models, and generated results are not included in the GitHub source. See [data and runtime ownership](docs/runtime-ownership-and-rollout.md).

## Development and documentation

The UI and app backend use Node.js. Generation connects to ComfyUI and the required Python environments. Product source and resources are kept separate from local data, runtimes, and development artifacts.

```powershell
npm test                  # Run automated checks
npm run start:console     # Run the server in the console
npm run build:studio      # Rebuild the article editor bundle
```

Python node tests require an interpreter with NumPy and Pillow. Set `AWIW_TEST_PYTHON` to the executable of a prepared ComfyUI Python environment.

Automated checks use isolated data and simulated APIs. Automated tests, successful generation on an actual GPU, and output quality are verified separately.

- [Documentation index (Korean)](docs/README.md): setup, assets, composers, Comfy, Civitai, MCP, and validation records; some detailed documents are in English.
- [Release packaging](docs/release-packaging.md): product file selection, release assembly, and launch verification.
- [Development artifacts](.development/README.md): locations for local validation material and development output.

Feature overview updated **2026-10-06**. Detailed changes are recorded in the feature documents; this overview is updated as features evolve.

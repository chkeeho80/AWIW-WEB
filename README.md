# AWIW

**English** · [한국어](README.ko.md)

<h3 align="center">Turn your AI collection into your next creation.</h3>

<p align="center">
  Find the right model. Shape an idea. Create an image, a video, or a song.<br>
  A local workspace connecting your assets, creative tools, and ComfyUI.
</p>

<p align="center">
  <a href="#why-awiw">Why AWIW</a> ·
  <a href="#your-library-your-starting-point">Take a look</a> ·
  <a href="#get-started">Get started</a> ·
  <a href="docs/README.md">Docs (Korean)</a>
</p>

![AWIW image composer with model, LoRA, prompt, generation settings, and result controls](docs/images/awiw-image-en.jpg)

<p align="center"><sub>Local asset library · Image, video & music composers · ComfyUI integration</sub></p>

## Why AWIW

**Start with what you already have.** Bring models and media from folders across your drives into a library you can browse, organize, and use for new work.

**Keep the idea moving.** Turn an image into a video, explore a different direction with AI Remix, or return to the settings behind a result you liked. Work in tabs and continue from saved drafts.

**Go as deep as you want.** Use composer controls for everyday generation, or open a Comfy workflow to edit and run it directly. Manage the runtime and check what is ready from the same app.

## Your library, your starting point

Find a reference, revisit a result, or gather a collection of favorites. Assets connects browsing with creation: an image can become a remix reference, an editing source, or a video's first frame.

![AWIW Images gallery with folder navigation, search, and image previews](docs/images/awiw-library-en.jpg)

## Room for the next idea

- **Write a prompt worth keeping.** Combine natural language, tags, and creative ingredients. Local AI can help analyze references and suggest alternatives before you send a prompt to the composer.
- **Explore three new directions.** AI Remix proposes new image prompts based on what you want to keep or change. Choose the subject, setting, style, or mood to carry into your next render.
- **Give an image movement.** Compare three video concepts with different actions and developments, refine one, and generate. Arrange and trim clips on a timeline for export.
- **Refine pictures and add sound.** Edit masked areas or generate from Union guides. Make music with style and lyric ideas, or experiment with a cast and dialogue in radio drama.
- **Discover and bring it home.** Browse Civitai models and curated feeds, review downloads, and prepare image posts or articles as unpublished drafts.
- **See the work taking shape.** Follow generation progress and available live previews, reuse settings, and check task history and resource usage.

Your asset catalog, drafts, and settings stay on your PC. Asset management and prompt writing work without a running generation engine; AI assistance and generation use the runtimes and models you prepare.

## Get started

AWIW is **in development**. Run it from source with [Node.js 24 or later](https://nodejs.org/) and Git. Managed ComfyUI and local AI installation currently supports **Windows x64**.

```powershell
git clone https://github.com/chkeeho80/AWIW-WEB.git
cd AWIW-WEB
npm ci
npm start
```

Open **[http://127.0.0.1:4173](http://127.0.0.1:4173)** in your browser. The UI defaults to English; Korean is available in Settings → General. On Windows, `start.cmd` also creates a shortcut for later launches.

**The first normal Windows x64 launch prepares the built-in ComfyUI environment automatically.** This downloads ComfyUI, Python, dependencies, and AWIW nodes, so allow time and an internet connection. Follow or resume setup in Comfy → Launcher → **View setup**.

**Model weights are separate.** Check Model Hub for the files your chosen feature needs, or connect models you already have. Start ComfyUI from the Launcher when you are ready to generate. You can also register an existing ComfyUI installation; available features depend on its version, nodes, and models.

Optional local AI is prepared in the **prompt composer's AI settings**. Civitai draft submission requires an API key in **Settings**.

## What is connected today

**Images:** Krea2 Turbo, Qwen Image, SD / SDXL, FLUX.1 Dev, Anima, and Z-Image, with Union guides and optional SeedVR2 upscaling.<br>
**Video:** Wan 2.2 (image-to-video), LTX 2.3, and MiniMax H3. **Music:** YuE2 and ACE-Step 1.5 Turbo AIO.

Correct model files and nodes are required. Performance and output quality vary with the model, settings, and hardware. Radio drama is experimental; H3's configuration and native node integration have been checked, but actual GPU generation has not yet been verified. H3 shows a model license notice on first selection.

<details>
<summary>A few things to know before generating</summary>

Some Union guides need additional extraction nodes and models; prepared guide maps can also be imported. Local AI includes Gemma 4 E4B and Qwen3 choices, plus additional model selection. Comfy text encoder files can be tried, but not every file works for chat or image analysis. Models follow their providers' terms.

The [documentation index](docs/README.md) links to model preparation and validation records. It is in Korean; some detailed documents are in English.

</details>

## Learn more

[Setup & feature guides (Korean)](docs/README.md) · [Data & backups](docs/runtime-ownership-and-rollout.md) · [Local API & MCP](docs/local-mcp-readonly-2026-10-01.md) · [MCP coverage](docs/mcp-coverage-checklist-2026-10-02.md)

*Screenshots show the real UI using isolated example data and a simulated generation backend, without personal assets. See [screenshot sources](docs/images/README.md); the examples do not demonstrate generation quality or speed.*

<sub>Introduction draft · 2026-10-06 · Features and design are still evolving.</sub>

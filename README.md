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
- **Give an image movement.** Compare three video concepts with different actions and developments, refine one, and generate a single video. Save the result, reuse its settings, and export it. Earlier multi-clip works remain available for viewing, playback and export.
- **Refine pictures and add sound.** Edit masked areas or generate from Union guides. Make music with style and lyric ideas. Radio drama remains available in the Experimental category.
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

Optional local AI is prepared in the **shared AI settings**, available from the prompt, video and music composers and Experimental Radio Drama. Civitai draft submission requires an API key in **Settings**.

The managed Comfy installer selects a **NVIDIA CUDA or CPU** profile; it does not provide a tested AMD/Intel GPU installation profile. The local AI helper separately uses Vulkan with a CPU fallback. A working runtime is not a promise that every model fits or runs usefully on that hardware. See the [current support guide](docs/current-support.md) for the distinction between recommendations and completed runs.

**SYNAVIQUE (prototype):** Discuss with locally signed-in Codex and Claude CLIs, choose cross-review rounds or bounded peer discussion, and inspect answer sources and saved tool activity. Peer discussion follows answer completion order and skips replies already delivered in context. Searchable conversations stay in a separate local database and can be restored from Trash after deletion. Choose additional project folders with the shared folder picker. See the [prototype guide](docs/synavique-prototype.md) for setup, permissions and subscription limits.

## What is connected today

**Images:** Krea2 Turbo, Qwen Image, SD / SDXL, FLUX.1 Dev, FLUX.3 Image Klein, Anima, and Z-Image, with Union guides and optional SeedVR2 upscaling. Image editing includes Qwen, FLUX.3 and Fun Union, plus crop, resize, color adjustments, LUT and HDR output.<br>
**Video:** Wan 2.2 (image-to-video), LTX 2.3, and MiniMax H3, including H3 4-step v1.2 and Ref2VA profiles. Standard H3 VAE remains the default; LightVAE is an optional faster decoder. **Music:** YuE2 and ACE-Step 1.5 Turbo AIO.

**Voice:** Qwen3-TTS 1.7B CustomVoice is the default, with 0.6B for lower memory use and CosyVoice3 for reference voices. Qwen3-ASR 0.6B and optional Whisper large-v3-turbo handle transcription in isolated local runtimes. Save speech as reusable audio assets and corrected transcripts as saved Voice work. Reopen that work to edit the text and use it for speech generation; transcripts are not Prompt assets. Existing authoring stays intact when an audio asset opens a new Voice work.

Correct model files and nodes are required. Performance and output quality vary with the model, settings, and hardware. H3 v1.2 has completed real GPU generation, including a roughly 15-second single video whose audio the user accepted; this does not establish a minimum GPU requirement or validate every duration and input. The video composer separates model/workflow limits, guidance and matching completed runs. H3 shows a model license notice on first selection.

**Director / Experimental → Film, Music Video and Radio Drama keep their legacy local automatic-production development on hold**; existing saved work and media are preserved. Radio retains manual editing, generation and voice previews, and needs its optional speech nodes and TTS model in the selected Comfy environment; these are not part of the default built-in installation. They are not presented as reliable one-click film, full-song MV or long radio drama production. Existing `#composer/radio` links redirect to `#director/radio`. HDR images reopened for ordinary editing are edited and saved in SDR.

The experimental external-AI Director connects [Film authoring](docs/director-mcp-authoring.md), [independent cut-shot candidates](docs/director-mcp-shot-execution.md), and [explicit selection, source trims, registered-video reuse, reviewed endpoint references, assembly/save, judgments and gated delivery](docs/director-mcp-film.md). It preserves original media, failed reviews, delivery-version feedback and recovery IDs; no hidden local writer or automatic take selection runs. File/render success does not mean a reviewed finished film. On 2026-10-22, ChatGPT and Claude passed a blind reading check for ordered, labelled all-frame native-image pages; native video, audio and audiovisual consumption remain unverified. This confirms the tested delivery/consumption path, not universal judgment accuracy or Film completion. Film separates an incomplete review copy from final user acceptance of the exact result version. Present that version in chat, request changes in ordinary language, and finalize it through a separate protected artwork-acceptance action only after the user's explicit completion request; direct AWIW approval remains optional. Client confirmation policy governs that submitted acceptance and does not prove the user's chat text, click or playback to the server. Always allow is not recommended for final artwork acceptance. Creative audio/acting/AV decisions remain separate from AI listening; required automatic visual/history checks, changed files and unresolved actual errors still block completion. General tool permission and an operation's success never approve the artwork by themselves.

In actual testing, ChatGPT delivered a separate silent four-second technical work, reviewed and delivered V2 with only its last frame removed, and recovered it after a server restart without re-registration or renewed OAuth approval. The original twelve-second creative work remains incomplete after its repaired cut also failed quality review; the technical trial does not replace that request. Claude reached its service usage limit after authoring, reference preparation and first-shot admission, so final Film delivery and post-edit recall through Claude remain unverified. Chat-attachment import and automatic long-running AI resumption remain unsupported/unverified; Music Video and Radio are outside this new path. Ordinary Video Composer stays single-video.

<details>
<summary>A few things to know before generating</summary>

Some Union guides need additional extraction nodes and models; prepared guide maps can also be imported. Local AI includes Gemma 4 E4B and Qwen3 choices, plus additional model selection. Comfy text encoder files can be tried, but not every file works for chat or image analysis. Models follow their providers' terms.

The [documentation index](docs/README.md) links to model preparation and validation records. It is in Korean; some detailed documents are in English.

</details>

## Learn more

[Setup & feature guides (Korean)](docs/README.md) · [Current support](docs/current-support.md) · [Data & backups](docs/user-data-backup.md) · [Local API & MCP](docs/local-mcp.md) · [MCP coverage](docs/mcp-coverage-checklist-2026-10-02.md)

Development checks, Python dependency groups, skipped-test reporting and the Windows CI workflow are described in [Verification](docs/verification.md). Automated contracts, real model execution and output quality are separate checks.

*Screenshots show the real UI using isolated example data and a simulated generation backend, without personal assets. See [screenshot sources](docs/images/README.md); the examples do not demonstrate generation quality or speed.*

<sub>Current feature summary checked against the app on 2026-10-18. Features and design are still evolving.</sub>

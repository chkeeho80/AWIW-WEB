# Support and requirements

[AWIW](../README.md) · [English guides](README.en.md) · [한국어](current-support.md)

This guide describes the available features, required environments and their limits for v0.2.0, distributed as a Windows x64 source ZIP. Start with [First-run preparation](first-run.en.md), including download access requirements, on a new PC.

> [!IMPORTANT]
> An implemented feature, a successful generation, and an acceptable creative
> result are different things. A listed model or a completed download does not
> guarantee compatibility or output quality for every operation.

## Choose a starting point

- **Browse and write:** asset browsing and manual prompt writing do not need a
  running generation engine. On Windows x64, run `start.cmd` from a Git clone or
  a fully extracted source ZIP. It automatically prepares and uses app-owned
  Node.js 24.22.1 LTS and the app dependencies; no system Node.js or npm installation
  is needed first. Prepared Windows builds verify and reuse their included runtime.
  See [First-run preparation](first-run.en.md).
- **Generate images, video, or music:** prepare a ComfyUI environment, its nodes,
  and the model components required by your chosen workflow.
- **Generate or transcribe speech:** prepare the separate Voice runtime and its
  models. Initial preparation reuses an installed local ComfyUI Python runtime;
  ComfyUI does not need to stay running for Voice.
- **Use local AI assistance:** prepare its separate runtime, text model, and,
  for image analysis, the matching projector.
- **Use provider conversations:** follow the [SYNAVIQUE guide](synavique.en.md).
  To use AWIW tools from another AI client, follow the [MCP guide](local-mcp.en.md).

## Operating system and hardware

| Component | Available setup | Limits |
| --- | --- | --- |
| AWIW server | App-owned Node.js through `start.cmd` on Windows x64; normally at `http://127.0.0.1:4173` | Source startup downloads and verifies pinned Node.js 24.22.1 LTS and prepares app dependencies; initial preparation needs internet, disk space, and time. Prepared builds validate and use their included runtime. Neither path requires system Node.js/npm or substitutes them for the app-owned runtime. |
| Built-in ComfyUI | Required Git-based preparation after normal first server startup, under `runtimes/native/ComfyUI` | Opening a browser page is not the trigger. System checks choose NVIDIA CUDA 13.0, CUDA 12.8, or CPU. Follow progress/recovery in Launcher; model weights are separate downloads. |
| Existing ComfyUI | Register an additional environment and select it in Launcher | This does not replace required built-in preparation. Readiness depends on its actual version, nodes, models, and responses. Registration does not install every required component. |
| NVIDIA | Managed CUDA installation and a SageAttention preparation path | Compatible drivers, PyTorch, and hardware are required. Standard attention can be used when SageAttention is unavailable. Success on one PC is not validation of every NVIDIA GPU. |
| CPU | Managed ComfyUI CPU profile | Installation support does not establish practical speed or memory requirements for large models. All models have not been tested on CPU. |
| AMD / Intel GPU | No dedicated managed ComfyUI GPU installation profile | GPU generation has not been validated in this app on these devices. A separately configured external ComfyUI still needs model and node compatibility checks. |
| Local AI assistance | Separate Windows x64 llama.cpp Vulkan runtime, with CPU fallback | Vulkan support does not establish validation of every AMD or Intel card. This runtime is separate from ComfyUI. |
| Voice | Separate isolated Python environment, initially prepared using installed local ComfyUI Python | Runtime and model readiness are checked separately. A missing/preparing/failed Comfy prerequisite points to Launcher; missing model files with an already prepared Voice runtime point to the matching Model Hub package. |

Developers who choose to run `npm ci --include=prod --include=optional --include=dev`
and `npm start` directly need Node.js 24+ and npm. They can also use the app-owned
Node and matching npm prepared by `start.cmd`. This optional development route is separate from normal
`start.cmd` startup; it is not a prerequisite for using a source ZIP or Git clone.

There is no single GPU memory requirement for all features. Model, resolution,
duration, frame rate, quantization, audio, and memory settings change the resources
needed. Video guidance uses the **selected ComfyUI environment's** reported
device and memory, rather than assuming it runs on the AWIW server PC.

Workflow input limits, model recommendations, and recorded completed jobs have
different meanings. A model accepting a long duration is not evidence of good
results at that duration. A completed job on another GPU is not validation of
your current environment. No arbitrary maximum duration is guaranteed when a
matching recommendation or completion record is unavailable.

## Prepare the engine and model files

1. Open **ComfyUI → Launcher**. Follow the required built-in preparation progress
   and its recovery action. An existing installation can be added separately.
   Select the environment you intend to use.
2. Open **Model Hub**, choose a model bundle, and review required components,
   download sources, and destinations. Some workflows need text encoders, a VAE,
   an audio VAE, or a particular LoRA in addition to the main model.
3. Review which matching files are already verified and which downloads remain.
   Start downloads separately when ready. Access approval and model-provider
   license agreements remain your responsibility.
4. Start the selected environment and check composer readiness before generating.
   Inspect progress and errors in **Records → Tasks** and the environment's console.

Model Hub checks official files against published SHA-256 values and configured
locations. Composer readiness uses the selected runtime's nodes, required slots,
and current model list. A compatible custom model may be selected manually even
when an official default file is absent; manual selection does not guarantee
compatibility. A filename match alone is insufficient.

## Optional NVIDIA RTX video upscaling

From a completed result in **Create → Video**, open **AI video upscale → NVIDIA RTX VSR**.
**SeedVR2 remains the default**. Preparing or selecting RTX does not replace
existing work settings, and RTX does not require SeedVR2 model or VAE files.

On first use, review the setup information and NVIDIA runtime terms in that
dialog, then choose **Download and restart ComfyUI**. Automatic preparation needs
local Windows x64, that ComfyUI installation's own Python 3.12+ venv, CUDA 13+
PyTorch, and a supported NVIDIA RTX GPU. It preserves the existing Torch build;
it does not upgrade CUDA 12 or CPU environments, overwrite a different installed
SDK, or replace modified extension files.

Preparation separately downloads the official extension and NVIDIA VFX runtime
and checks their pinned sizes and SHA-256 values. Only an idle, AWIW-owned
ComfyUI process is restarted, using its original preset. Remote, externally
started, or incompatible-venv installations use the [official installation instructions](https://github.com/Comfy-Org/ComfyUI_Nvidia_VFX_Nodes#installation).
Closing the dialog after starting preparation does not cancel it; follow **Records → Tasks**.

The NVIDIA runtime has separate proprietary terms and is not included in AWIW's
source, node pack, or normal distribution. Node and hardware readiness does not
establish video quality. Unsupported or failed RTX execution reports an error
without silently switching to SeedVR2. Existing assets can also be processed in **Edit → Video → Upscale**.
RTX decodes, enhances and encodes sequentially without holding the full RGB video in memory, preserving playback FPS.
**2X** doubles both dimensions (source dimensions must be divisible by four). **4K** fits the image into 3840×2160 with black padding,
preserving its ratio; small SDK eight-pixel grid adjustments are corrected before padding. It does not crop or stretch the canvas.
Supported bounds are SDR, 4MP input, 4096px per output side/16MP, one hour/60FPS and a fitted enlargement from 1× to 4×.
Compressed inputs are limited to 2GiB and intermediate outputs to 4GiB. Processing time and quality depend on the environment and video.
The managed built-in ComfyUI receives a file-backed input; remote environments also enforce their own HTTP upload limit.
SeedVR2 retains its whole-clip processing, 2048px/2MP output and 4GiB RGB working-set budget.

## Creation features

### Images and editing

- Image generation connects Krea2 Turbo, Qwen Image, SD/SDXL, FLUX.1 Dev,
  FLUX.3 Image Klein, Anima, Z-Image, and MOSS-Image, with optional SeedVR2 upscaling.
- AI editing includes Qwen, FLUX.3 reference editing, and Fun Union masked
  editing and guides, plus MOSS single-image natural-language editing without
  a mask. Supported editing methods depend on the engine.
- Basic tools include crop, resize, color adjustment, LUTs, and HDR output.
  HDR-preserving editing is paused: reopening through the ordinary editor uses
  an SDR editing and saving path.
- Mask boundaries, source preservation, and instruction following are not
  guaranteed to be perfect.

[MOSS generation and natural-language editing](moss-image.md) have been checked
through actual generation, single-image editing, comparison, saving, and reuse.
The editing path uses the SFT model and an Edit LoRA. Tested edits changed faces,
poses, composition, or props beyond the requested change. Identity, body shape,
and unrequested regions are not guaranteed to be preserved. Further quality
experiments and tuning are paused.

### Video

- The single-video composer connects Wan 2.2 I2V, LTX 2.3, MiniMax H3, and FastH3 Omni.
  Starting images, ending images, references, and generated audio vary by model.
- Generate, save, reopen, reuse settings, play, trim, adjust the soundtrack,
  and export a single video. New multi-clip arrangement and editing are not offered.
- Earlier multi-clip works can still be opened read-only for playback and export;
  this does not convert or edit their saved clips, order, trim, or audio.
- H3 options include the base model, accelerated four-step v1.2, and FastH3 Omni
  with image, video, and audio references. FastH3 Omni uses a separate model and
  a fixed eight-step configuration. v1.2 replaces the older v1.0 acceleration
  profile. Standard VAE decoding and optional LightVAE fast decoding are separate
  saved settings.
- H3 Ref2VA and external H3 Relay execution have been removed from new-generation
  choices and Model Hub. Existing results and saved settings remain available,
  but those retired paths cannot generate again. Explicitly choose FastH3 Omni
  or another supported model and its settings; opening old work does not replace
  its model automatically.

### Music

YuE2 and ACE-Step 1.5 Turbo AIO support music creation with saved and reusable
engine, lyrics, and style settings. A compatible ACE-Step Repaint setup can
regenerate a selected section or extend a track's ending, saving a separate result.

### Voice

**Create → Voice** offers Qwen3-TTS 1.7B CustomVoice, a smaller 0.6B option, and CosyVoice3
for reference-based speech. Transcription connects Qwen3-ASR 0.6B and Whisper
large-v3-turbo. Prepare model files through Model Hub and the runtime through
Voice's setup controls; existing registered models and runtimes can be reused.

Preview speech as WAV and save it as an audio asset with generation settings.
For transcription, choose a file or audio asset, or record with the microphone.
Edit and save the transcript as **Voice work**, then reopen it to continue or
use it as speech input. It is not registered as a Prompt asset. Continuous
transcription and real-time translation are paused.

### Director and experimental production

**AI Influencer** offers manual editing and AI-assisted creation using approved
character references. Configure and generate individual cuts, choose a take for
each cut, then assemble and save the timeline. AI chat requires an installed,
subscription-authenticated supported CLI; manual production does not require a
subscription connection. Prepare the default FastH3 Omni model and required
nodes. Facial identity, acting, dialogue, and sound quality are not guaranteed.

**Film** is experimental. The older local automatic production paths remain
paused; this is separate from the connected director-AI workflow below.

**Music Video** uses a saved song's duration and timeline for its waveform,
sections, lyrics and cuts. Set approved character references, edit scene lengths
and prompts, choose performance or lyric imagery, generate the needed scenes and
select their takes. Save the assembly with the original soundtrack and reopen it
through Library. Beat and lyric positions are estimates, not precise word-level
alignment. Supported H3/FastH3 settings accept a 2–15-second song slice per scene
as a lip-sync audio guide. Scene-writing assistance uses a prepared local AI;
dedicated Music Video operations in full-app MCP also support scene settings,
generation, take selection and saving with the original soundtrack. Opening work does not
generate anything, and writing or saving success does not establish acting,
lip-sync or identity quality. See the [Director guide](director.en.md#music-video).

**Radio Drama** provides a read-only workspace for retained scripts and linked
audio; new production remains paused. Opening work starts neither generation nor
recovery. Existing work, media and retained server functions are preserved, and
saved media remain accessible through Library. The retained `AWIWRadioSpeech`
server node is not a required built-in ComfyUI node. Playback of saved audio does
not establish new radio-generation or voice-audition support.

Film production uses a connected director AI through MCP, including the app's work-specific chat. The Film workspace shows the conversation, production map, progress, previews, results and feedback. Opening an existing work does not rewrite its plan or authoring format.

The [Film contract](director-mcp-film.md) connects story and shot planning, material preparation, generation, scene/connection review, editing and delivery. The director AI must inspect actual material to judge the next action. Automatic continuation, visual continuity and audio quality are not guaranteed.

Ordinary completion does not require mandatory user listening or separate final acceptance. Optional acceptance is tied to the exact result version through the existing protected path. A reference, playback, measurement or transcript does not prove listening. Actual file, ownership and source/version errors, unresolved defects and pending revision requests remain distinct from unsupported observations. A completion flag does not guarantee artistic quality or fulfillment of every creative intent.

## YouTube accounts and channel management

The existing **Settings → YouTube** Google connection provides owned channels,
uploads, Analytics, playlists and comments. Changes support uploads, video
metadata/visibility, playlist creation/entry addition/removal and comment replies,
with the corresponding Google consent. OAuth and Windows DPAPI storage remain
unchanged. Deleting videos, comments or whole playlists is not provided.

On the managed ChatGPT full-App connection, the person reviews the exact target,
content and visibility in a **change approval card inside the chat**. A phone does
not need a second approval in local AWIW, but the PC's AWIW and connection must
remain running. Public uploads and visibility changes require explicit card
approval; the separate private-only card remains available. A model approval flag
cannot authorize a change. Other hosts/local stdio keep their local approval
policy, and initial Google connection/additional consent stay in Settings. See
[MCP approval cards and tracking](local-mcp.en.md#approve-youtube-changes-through-a-chatgpt-card).

Uploads accept registered video assets only. Progress counts Google-acknowledged
bytes. Neither 100% receipt nor a new entry in YouTube's uploads list proves
completion. Wait for a verified completion result and read the same card/job after
an interrupted, restarted or uncertain response; a status query neither resends
the file nor creates another upload. Non-upload changes also need confirmation of
the requested target and content. Isolated tests do not establish live Google
account success. Quotas, Google project restrictions and network limits still
apply. See [setup, permissions and API limits](api.en.md#youtube-account-and-channel-management).

Transfer completion and YouTube processing completion are separate. Upload cards
and the read-only MCP processing tool show Google's processing state, estimated
progress and source dimensions. Query failure is not transfer failure. A 4K source
or HD flag does not prove 4K playback readiness; the Data API exposes no
per-resolution readiness, so `ultraHdReady:null` remains explicit. Check actual
2160p playback readiness on YouTube.

## Saved work, assets, and browser state

Composer work is stored by the AWIW server and can be reopened from another
browser connected to that server. The Open list summarizes saved models, modes,
and content and supports content search. Refreshing it does not replace the draft
you are currently editing. A deleted-work management interface is paused;
hidden archive data should not be assumed to have been erased.

Results are files; saved work contains drafts and settings. The asset catalog
is separate from the underlying files. External moves or deletions can leave
catalog records behind. Available/Missing filters use the last checked file
and folder status, so check folder connectivity and scan state before deciding
that a file is gone.

**Library → Models** uses one shared list, browsable by model type, family, and
folder. Details show a model's purpose and auxiliary role; purpose and type are
separate classifications. Verified hashes, model families, and installation
records inform classification; unknown files remain unclassified. Shared
components may serve several purposes. A complete model bundle and an installed
runtime are separate states.

Theme, language, some view preferences, and unsent recovery copies may remain
browser-specific. See [Data and backups](user-data-backup.en.md) before moving
the app or replacing your installation.

---

[English guides](README.en.md) · [Data and backups](user-data-backup.en.md) · [Back to AWIW](../README.md)

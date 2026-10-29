# Support and requirements

[AWIW](../README.md) · [English guides](README.en.md) · [한국어](current-support.md)

This guide describes the available paths and their limits. It is based on the
current source, existing verification records, and the Director Film v5 contract.
First-run guidance was updated on October 28, 2026. MOSS execution checks and source-preservation limits are
distinguished below. This update is not a new test of every model, GPU, or
installation and does not change historical test outcomes.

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

Developers who choose to run `npm ci` and `npm start` directly need their own
Node.js 24+ and npm. This optional development route is separate from normal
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

1. Open **Comfy → Launcher**. Follow the required built-in preparation progress
   and its recovery action. An existing installation can be added separately.
   Select the environment you intend to use.
2. Open **Model Hub**, choose a model bundle, and review required components,
   download sources, and destinations. Some workflows need text encoders, a VAE,
   an audio VAE, or a particular LoRA in addition to the main model.
3. Review which matching files are already verified and which downloads remain.
   Start downloads separately when ready. Access approval and model-provider
   license agreements remain your responsibility.
4. Start the selected environment and check composer readiness before generating.
   Inspect progress and errors in Tasks and the environment's console.

Model Hub checks official files against published SHA-256 values and configured
locations. Composer readiness uses the selected runtime's nodes, required slots,
and current model list. A compatible custom model may be selected manually even
when an official default file is absent; manual selection does not guarantee
compatibility. A filename match alone is insufficient.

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

- The single-video composer connects Wan 2.2 I2V, LTX 2.3, and MiniMax H3.
  Starting images, ending images, references, and generated audio vary by model.
- Generate, save, reopen, reuse settings, play, trim, adjust the soundtrack,
  and export a single video. New multi-clip arrangement and editing are not offered.
- Earlier multi-clip works can still be opened read-only for playback and export;
  this does not convert or edit their saved clips, order, trim, or audio.
- H3 profiles include the base model, accelerated four-step v1.2, and Ref2VA.
  v1.2 replaces the older v1.0 acceleration profile. Standard VAE decoding and
  optional LightVAE fast decoding are separate saved settings.

### Music

YuE2 and ACE-Step 1.5 Turbo AIO support music creation with saved and reusable
engine, lyrics, and style settings. A compatible ACE-Step Repaint setup can
regenerate a selected section or extend a track's ending, saving a separate result.

### Voice

Voice offers Qwen3-TTS 1.7B CustomVoice, a smaller 0.6B option, and CosyVoice3
for reference-based speech. Transcription connects Qwen3-ASR 0.6B and Whisper
large-v3-turbo. Prepare model files through Model Hub and the runtime through
Voice's setup controls; existing registered models and runtimes can be reused.

Preview speech as WAV and save it as an audio asset with generation settings.
For transcription, choose a file or audio asset, or record with the microphone.
Edit and save the transcript as **Voice work**, then reopen it to continue or
use it as speech input. It is not registered as a Prompt asset. Continuous
transcription and real-time translation are paused.

### Director and experimental production

> [!WARNING]
> Director is experimental. Do not treat it as a finished service for automatic
> long films, full-song music videos, or long radio dramas.

Development of the older local Film, Music Video, and Radio Drama automation
paths is paused; saved work and media are preserved. Music Video and Radio Drama
now show an on-hold page instead of a production screen. Their production entry
actions in Assets and Music Composer are disconnected. Their old addresses lead
to the same on-hold page without loading, recovering or generating work. Saved
media remain accessible in Assets; existing server functions and records are
not deleted. Preserved radio server functions require separate radio nodes and
TTS models, which are not included automatically in a fresh built-in installation;
this does not mean radio generation or voice preview is available in the app UI.

New Film projects start only in a connected AI chat through MCP. The Film page
shows saved works, progress, previews, results and feedback; it does not offer
local project creation or local writing/generation settings. Existing works and
their media remain available, and opening them does not change their plan or
convert them to the external-authoring format.

The [external-AI Film path](director-mcp-film.md) connects authoring, shot
execution, scene and connection review, selection, assembly, and feedback.
Actual tool capabilities and the client's review abilities determine what is
available. The v5 contract checks actual scene evidence and connections during
production, and reuses evidence only when its exact source, version, range, and
criteria remain valid.

Ordinary production completion does not require the user to listen or submit
separate final acceptance. Optional artwork acceptance remains tied to the exact
result version through the existing protected path. It does not turn unverified
sound, acting, music, or audiovisual observations into a pass. If supported
investigation, technical work, and repairs are finished but required observations
remain unavailable, the saved file can be presented with a precise explanation
of the limits, while `reviewComplete` and `completed` remain `false`.

File, stream, duration, source/revision, and ownership errors, unresolved actual
defects, and pending revision requests remain blockers. `completed:true`
describes the current file and required observation scope; it is not a guarantee
of request fulfillment or creative quality. Frame-image inspection records do
not establish native continuous-video, audio, or audiovisual consumption.
Playback, measurements, transcripts, and optional acceptance do not prove
listening. The server cannot independently verify a person's chat text, clicks,
full viewing, or listening. Stage C and later development, and resumption of the
older local automatic writing, Music Video, and Radio paths, remain on hold.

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

Models share one Assets list with separate purpose and type classifications.
Verified hashes, model families, and installation records inform classification;
unknown files remain unclassified. Shared components may appear under several
purposes. A complete model bundle and an installed runtime are separate states.

Theme, language, some view preferences, and unsent recovery copies may remain
browser-specific. See [Data and backups](user-data-backup.en.md) before moving
the app or replacing your installation.

---

[English guides](README.en.md) · [Data and backups](user-data-backup.en.md) · [Back to AWIW](../README.md)

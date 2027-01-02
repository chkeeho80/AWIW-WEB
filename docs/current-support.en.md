# Support and requirements

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](current-support.md)

What AWIW supports, what it needs, and where the limits are. You get it as Windows x64 source, with Git or as a release ZIP. On a new PC, start with [First run](first-run.en.md).

> [!IMPORTANT]
> A feature being there, a generation finishing and a result you are happy with are three different things. A listed model or a finished download does not promise that it works for every job or looks good.

## Where to start

- **Browse your library:** needs no generation engine. Run `start.cmd` from a Git clone or a fully extracted source ZIP. It prepares its own Node.js 26.15.1 LTS and packages; you do not need to install Node.js or npm first.
- **Make pictures, videos, music and motion:** needs ComfyUI with the nodes and models of the chosen workflow. The built-in ComfyUI is prepared for you; models come from [Model Hub](comfy.en.md#model-hub).
- **Speech and transcription:** needs the separate Voice runtime and its models. It is prepared once from the installed ComfyUI's Python; ComfyUI need not stay running for Voice.
- **AI conversations:** [SYNAVIQUE](synavique.en.md) uses your own signed-in AI CLIs. Outside AI apps connect through [MCP](local-mcp.en.md).

## Operating system and hardware

| Part | How it runs | Limits |
| --- | --- | --- |
| AWIW server and library | `start.cmd` on Windows x64, app-owned Node.js, `http://127.0.0.1:4173` | The first preparation needs internet, disk space and time. No system Node.js is used. |
| Built-in ComfyUI | Prepared automatically in `runtimes/native/ComfyUI` after the first start | Required. A system check picks NVIDIA CUDA 13.0, 12.8 or CPU. Progress and recovery are in **ComfyUI → Launcher**; models are prepared separately. |
| Your own ComfyUI | Added in **ComfyUI → Launcher** | Does not replace the built-in one. Check its version, nodes and models yourself. |
| NVIDIA GPU | Automatic install with SageAttention | Needs a compatible driver. Without SageAttention, standard attention is used. One working PC is not proof for every card. |
| CPU | CPU install profile | Installs, but large models are slow and need a lot of memory. Not tested for every model. |
| AMD and Intel GPUs | No automatic profile for the built-in ComfyUI | Not tested in AWIW. An outside ComfyUI may connect, but check each model and node. |
| Optional local AI | llama.cpp with Vulkan, or CPU | Separate from ComfyUI. Its models are prepared in the AI settings. |

Developers can run `npm ci --include=prod --include=optional --include=dev` and `npm start` with Node.js 24 or newer. Ordinary use does not need this.

Some files need approval or licence acceptance at their provider; that is up to you. Besides the main model, a workflow may need text encoders, a VAE, an audio VAE or LoRAs.

## Making things

| Area | What is available | Good to know |
| --- | --- | --- |
| Pictures | Krea2 Turbo, Ideogram 4 and 4.6, Qwen Image and Qwen Image 2.1, FLUX.1 Dev, FLUX.2 Klein 9B, FLUX.3 Image Klein, SD 1.5, SDXL/Pony/Illustrious, Z-Image and Z-Image Turbo, Anima, Chroma, MOSS-Image; mixing models of one family; optional upscaling | The model, encoders, VAE and nodes must be ready. Not every listed file fits every job. Ideogram 4 and 4.6 also need a signed-in AI to put your words into their form. |
| Changing pictures by words | Ideogram 4.6 (default), Qwen Image 2.1, FLUX.3, in Create → Image and on the Canvas | The rest of the picture is kept, but faces and small details can still shift. Pointing at a part uses SAM 3.1. |
| Videos | Wan 2.2, LTX 2.3, MiniMax H3, FastH3 Omni | Length, inputs and memory differ by model. One clip per work; old multi-clip works open read-only to play and export. |
| Motion | The person in your picture **follows** a movement (SCAIL-2) or **steps into** a video (MiniMax H3 with a character swap LoRA and the H3 Relay nodes) | Stepping in needs a lot of graphics memory (about 32 GB recommended). |
| Music | YuE2, [ACE Music](https://acemusic.ai) V1 Flash; Repaint with ACE-Step 1.5 Turbo | Lyrics placement and endings are not guaranteed; listen before keeping. |
| Sound effects | Stable Audio 3 small, on Home and the Canvas | Short effects; quality varies. |
| Speech | VoxCPM2, with models and LoRAs of your own made from it; transcription with Qwen3-ASR and Whisper large-v3-turbo | Runs in its own Python environment. Live transcription and translation are not offered. |
| Characters | Face candidates, reference views by distance and side, voice, walk | Likeness is not guaranteed; check the views. |
| Touching up pictures | Light and colour, filters and LUT, crop, size, signature | Does not need ComfyUI. Saves as PNG, JPEG or WEBP, and as HDR where the picture and environment allow it. |
| Video editing | Trim, frame, captions, sound, colour, signature, upscale | Basic editing does not need ComfyUI. Captions are written by hand, timed from song lyrics, or brought in as SRT. |
| Canvas | Cards for pictures, videos, people, songs, voices and sounds, joined into one film; by hand or by asking an AI | Faces, acting, lip sync and sound are not guaranteed. |

The table shows what is connected, not a quality rating for every model and GPU. Automatic checks, a real run, saving and reusing, and a person accepting the result are separate pieces of evidence.

Making and editing pictures with MOSS-Image has been run for real. Editing with MOSS has no button on screen; only the tools of a connected AI use it. It draws the whole picture again, and sometimes changed the face, pose, layout or props along with the requested change. The licence of the editing LoRA's weights ([chinoll/Moss-Image-Edit](https://huggingface.co/chinoll/Moss-Image-Edit)) could not be confirmed; check with its publisher before you use it.

## Model limits, advice and real records

- **What a model accepts:** frame counts, sizes and FPS the workflow takes. A long input being accepted does not mean the result stays natural.
- **Official advice:** the model's own guidance. It is not a measurement on your GPU.
- **Real records:** finished jobs on the chosen ComfyUI with that model and setting. A record from a bigger GPU does not prove anything for yours. Without a matching record, AWIW shows "not checked".

Video length advice uses the chosen ComfyUI's real device and memory, not a guess about the AWIW PC. Quantisation, size, sound, FPS and frame count all change what is needed.

## Video upscaling

**Edit → Video → Upscale** starts with **RelayVSR**. It makes 2× and 4K with ComfyUI's RelayVSR nodes and the RelayVSR 2× and 4× files from the Model Hub, and keeps the original FPS and sound. Long videos are worked through in pieces, so their length does not fill the memory. You can switch to **SeedVR2** or **NVIDIA RTX VSR**.

### NVIDIA RTX VSR

The first time, read the install note and NVIDIA's runtime terms in the same window, then download and restart ComfyUI. Automatic preparation needs a local Windows x64 ComfyUI with its own Python 3.12+ environment, PyTorch with CUDA 13 or newer and a supported RTX GPU. AWIW does not replace your Torch or upgrade CUDA 12 or CPU setups. Progress continues in **Records** if you close the window.

The NVIDIA runtime has its own licence and is not shipped with AWIW. If RTX is not ready or fails, AWIW says so and does not switch to another engine on its own. RTX keeps the original FPS. **2×** is an exact double (sides multiple of 4); **4K** is 3840×2160 (2160×3840 for a vertical video). A video close to 16:9 loses a narrow strip at its edges (4% at most) to fill the frame; a shape further off gets black bars. Limits: SDR, input up to 4 MP, output up to 4096 px a side or 16 MP, up to one hour at 60 FPS, 1–4× scale. SeedVR2 keeps its whole-clip, 2048 px / 2 MP limit.

## YouTube

**Settings → YouTube** connects your Google account and adds **My channel** to the menu on the left. There your uploaded videos stand in one row: change their titles, descriptions, visibility and release time, see how often they were viewed, and upload videos from the library. What will be sent is shown for your approval first. Playlists, reading and answering comments, and detailed Analytics are done through a connected AI. Each feature asks for its own Google permission. Deleting videos, comments or playlists is not offered. With the ChatGPT full-app connection, each change is approved on a card in the chat (see [AI partners and MCP](local-mcp.en.md#youtube)). Upload progress counts only bytes Google confirmed, and 4K playback readiness cannot be read from YouTube's API. Setup and limits: [API reference](api.en.md#youtube-account-and-channel-management).

## Saved work and files

Saved work lives in the AWIW server's data, so any browser connected to the same server can open it. Refreshing the list never replaces the draft you are editing. Language, some view choices and unsent drafts stay in each browser.

The Library is separate from the files. If a file is moved or deleted outside AWIW, its record can remain; you can remove records of missing files. Available/Missing shows the last checked state, so check folder links and scans too.

**Library → Models** is one shared list by kind, family and folder; purpose is a separate label. Unconfirmed files stay unclassified. Model Hub's file state compares published SHA-256 hashes with the install path; a Create tab's ready state looks at the chosen environment's nodes and models, so you can still choose a compatible model of your own.

---

[User guides](README.en.md) · [Data and backups](user-data-backup.en.md) · [First run](first-run.en.md)

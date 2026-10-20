# Create workflow

The optional `web/WorkflowTemplates` extension lets the AWIW workspace create a
new, unsaved ComfyUI workflow tab using this pack's native nodes. It does not
start a server, queue image generation, download models, or replace the active
workflow. The original tab is retained by ComfyUI's workflow manager.

## Krea2 Turbo

The first supported recipe follows the official ComfyUI template:
https://raw.githubusercontent.com/Comfy-Org/workflow_templates/main/templates/image_krea2_turbo_t2i.json

It uses nine nodes: Model Studio, LoRA Studio, Prompt Encoder, Empty Latent Studio,
Sampler Studio, Seed Memory, VAE Decode Studio, Image Preview, and Generation Archive.
Multiline Text is optional. By default the starting prompt goes directly into
Prompt Encoder with its local positive input selected. Checking the separate
text-node option adds Multiline Text and enables the encoder's wireless source.
The collapsed Advanced section also offers Image Refiner and Upscale Studio.
All three additions are optional and off by default.
The default is 1024 × 1024, batch 1, 8 steps, CFG 1, Euler, Simple, denoise 1,
and zeroed negative conditioning. Alternate dimensions are chosen before opening;
the UI includes six presets and direct width/height inputs (512–2048 in steps of 64).
Before opening, users choose PNG, JPEG or WebP and whether to embed the workflow.
JPEG/WebP quality accepts 1–100 (default 95). PNG stays lossless and exposes its
compression level instead, from 0–9 (default 4). Generation parameters remain
embedded. JPEG's 64 KiB EXIF limit can prevent a large workflow from being embedded;
the archive records a warning, so PNG or WebP are preferable when preserving a
large graph. The files use the configured ComfyUI output directory. Image Preview
separately uses temporary storage.

The model, text encoder, and VAE are resolved from Model Studio's local catalog.
Only a complete, unambiguous Krea2 profile is offered as ready. Actual filenames
and concrete sampler settings are serialized into the workflow: later edits to
the preset library cannot silently change this saved recipe.

The graph keeps automatic wireless source selection for model, CLIP, latent,
decode, and output. Its positive prompt is local unless the optional text node is
included. The included LoRA Studio starts with an empty stack and passes through
the original model and CLIP. Selecting LoRAs uses that same automatic path.

The five columns follow the generation flow from left to right:

| Model Studio | LoRA Studio | Sampler Studio | VAE Decode Studio | Image Preview |
| --- | --- | --- | --- | --- |
| Empty Latent Studio | Prompt Encoder | Seed Memory | | Generation Archive |

Optional Multiline Text sits below Empty Latent Studio. Seed Memory starts in
FIXED mode at 0 and supplies the sampler automatically through wireless selection.
Initial placement reserves generated-image space based on the selected width/height,
including portrait previews, before placing Seed Memory below the sampler and
Generation Archive below Image Preview. Node columns and rows keep at least 180-unit gaps,
including native headers. Initial placement also measures attached panels to
account for their actual size, and stops if the user moves a node or changes tabs.

When a processing node is included, the first Image Preview stays after VAE
Decode. Optional Image Refiner and then Upscale Studio occupy separate columns
to its right, followed by Generation Archive in the last column. There is no
second preview. Exact wireless image-source selections form this same dependency
chain, so processing waits for the original preview and Archive saves the last
selected processor's output. These choices remain editable in the native nodes.

Image Refiner starts in Polish mode, which requires no additional model. Its
strength can be set before opening (0–2, default 0.55); this is source-preserving
detail cleanup, not diffusion denoise. Users can switch to the other refinement
modes and configure their extra requirements in ComfyUI. Upscale Studio offers
2K or 4K as the longest edge (2048 or 4096 pixels), preserving the base image's
aspect ratio and rounding the shorter edge to a pixel. A target must be larger
than the base image. The recipe writes a concrete custom scale and maximum edge;
it retains the installed native model, VAE, sampler and tile defaults. Installed
SeedVR2 model/VAE files are required; inclusion does not download or verify those
files. The generated graph runs normally in ComfyUI, with no pause/resume or
staged execution layer.

## SD 1.5 and SDXL checkpoint workflows

Two additional recipes use a user-selected checkpoint with its embedded text
encoder and VAE. An installed external VAE can be chosen instead. Their initial
settings are AWIW starting defaults, not universal settings for every checkpoint:

| Recipe | Size | Steps | CFG | Sampler / scheduler |
| --- | --- | --- | --- | --- |
| SD 1.5 checkpoint | 512 × 512 | 20 | 8 | Euler / Normal |
| SDXL / Pony / Illustrious checkpoint | 1024 × 1024 | 20 | 7.5 | Euler / Normal |

Both use normal positive and negative conditioning and the same nine-node layout.
The user selects a compatible full-step checkpoint; filenames and folder names
do not prove model architecture. Turbo/Lightning, Flux, SD3, and other specialized
families need their own sampling/guidance/model-patching recipe. They are not
automatically substituted with one of these checkpoint recipes.

## Create from image metadata

Gallery images without an embedded UI workflow or API graph can start a new AWIW
workflow from recorded metadata. The review dialog shows source-file limitations,
recipe/model selection, positive and negative prompts, image size, generation
settings and LoRA rows. It does not queue a generation or modify the image.

Model and LoRA filenames must resolve unambiguously in the running ComfyUI
catalog. Missing filenames or LoRA weights require explicit selection, entry or
exclusion. Exact native model names, including subfolders, are serialized. Model
weight and CLIP weight remain separate; zero values remain zero. Source LoRA tags
are converted to stack entries. The encoder's LoRA text addition is disabled for
populated imported stacks so tags or triggers are not appended to the restored
conditioning text; this can be changed in the encoder later.

Seed values outside the native Seed Memory limit (0 through 2^50) are reported
instead of rounded or clamped. Missing/invalid scalar settings use clearly
reviewable recipe defaults. Unknown samplers/schedulers require explicit choices.
The current text-to-image recipes do not reproduce source img2img denoise, CLIP
skip, refiner wiring, or upscale history. Image dimensions can describe an
upscaled output, so the review calls that out. A metadata-only workflow is an
editable starting point, not recovery of the original unknown graph.

## Handoff contract

The `awiw-comfy-workflow` version 1 bridge accepts messages only from the actual
loopback parent frame. Discovery supplies the available recipes and a catalog
token. Creation rechecks the catalog, requires the current frame session, and
records request receipts to avoid duplicate creation for a repeated request ID.
Changing model files or the frame invalidates the previous selection.

Recipes advertising `settingsVersion: 1` accept `output: {format, quality,
pngCompression, embedWorkflow}`, `refiner: {mode: "polish", strength}`, and
`upscale: {target: "2k" | "4k"}` together with the existing `useRefiner` and
`useUpscale` flags. Unknown keys, invalid values and a non-enlarging upscale
target fail before a new tab is created. The verified creation receipt includes
the committed output settings, selected refinement settings (or null), and the
selected upscale target plus resulting pixel dimensions (or null). Saved recipe
metadata records the same settings; native widgets remain directly editable.

Node construction happens before loading. New tabs use ComfyUI's temporary
workflow and load APIs so existing unsaved work is preserved. Completion checks
the active workflow and loaded graph; a swallowed native load error is not a
success. Failed loads restore the old canvas only while this operation still
owns the context, never over a third tab selected by the user.

## Open an image's embedded workflow

Gallery can send an image's embedded ComfyUI workflow directly to a new,
unsaved native workflow tab. This is separate from creating an AWIW recipe:
the original nodes, model names, prompts, connections, groups and UI positions
are passed through ComfyUI's normal import path. AWIW does not replace the
original nodes with its own nodes, apply recipe placement, queue generation,
or write a workflow file. A fresh root workflow ID prevents collision with
an already open copy; the previous tab and its native Undo history remain.

Serialized UI workflows use `loadGraphData` with a temporary workflow record.
ComfyUI's own compatibility migrations and missing-node placeholders remain
available. Unknown custom nodes are not silently removed. Legacy geometry
stored as numeric-index objects is accepted as well as ordinary coordinate
arrays. API prompt graphs use `loadApiJson` when the installed frontend offers
it, with the same temporary-record association. API prompts contain no saved
UI layout, so ComfyUI performs its native arrangement in that case.

The separate `awiw-comfy-workflow-import` version 1 bridge accepts only the
actual loopback parent. Discovery returns supported formats, the current frame
session, and the import limits: 3,500,000 UTF-8 JSON bytes and 2,000 nodes,
including nested UI subgraphs. Apply requires `{sessionId, name, format,
workflow}` and returns an `opened` receipt with the workflow name, node count,
format and workflow ID. Request receipts prevent an identical in-flight or
recent retry from opening a second tab. Template creation and embedded import
share a single operation lock.

An uncertain timeout or frame replacement never automatically retries an
import. The AWIW workspace explains the unconfirmed result and offers an
explicit retry or JSON export. Failed native loads recover the old canvas
only while the import still owns the active context; recovery never replaces
a different tab the user selected during loading.

# Model Studio

Model Studio loads a ComfyUI model bundle through the native loader
implementations. Its visible/public outputs follow the official serialized
backend order: `primary model`, `clip`, `vae`, and `secondary model`.

The corresponding backend tuple is
`(model, clip, vae, unconditional_model)`, so workflows retain their original
slot indices and links in both Classic and Nodes 2.0 renderers.

## Source modes

- **Checkpoint** calls ComfyUI's `CheckpointLoaderSimple`. Its embedded CLIP
  and VAE can be kept or replaced with external files. With external replacements,
  Model Studio calls the same native checkpoint loading service with only the
  embedded components still needed enabled. It avoids constructing a discarded
  embedded CLIP or VAE; the checkpoint file itself is still read normally.
- **Diffusion** calls `UNETLoader` and requires an external single or dual CLIP
  plus an external VAE. An optional secondary model can supply a separate
  unconditional pass.

The current UI exposes one or two text encoders. The persisted profile schema
already permits one through four encoder identities so a future UI can add
triple and quadruple loaders without migrating saved bundles.

## Precision and native loading

**Weight dtype** applies to standalone diffusion models. **Auto (ComfyUI)**
stores the native `default` value and lets ComfyUI choose its precision and detect
the file's quantization format. INT8, ConvRot, W6A8 and other quantized file
formats are not separate weight-dtype choices. Model Studio inherits the formats
supported by the installed ComfyUI; it does not convert model files or infer
quantization from filenames.

Manual FP8 choices remain available from the native loader. FP8 fast also requests
FP8 compute optimization, so it is a separate preference rather than a guarantee
of faster execution or identical results on every device. Checkpoint loading uses
ComfyUI's native automatic policy. Its inactive diffusion dtype control is hidden;
CLIP type and device are hidden when the embedded CLIP is used. Hidden values are
retained for switching modes and saved workflows.

ComfyUI 0.38's native fast-disk detection, memory management and model-specific
optimizations remain in its loader services. Model Studio does not replace them
with a second cache, disk detector or memory policy.

## Recommendations

The built-in Generic Checkpoint, Krea2, Chroma, Flux.1 Dev, Flux.2 Klein 9B,
Anima Base v1.0, Z-Image Base, Z-Image Turbo, Qwen Image, Qwen Image 2.1, and Ideogram 4
profiles contain verified filename patterns and loader-mode recommendations. The snapshot API reports
each component as `missing`, `ambiguous`, or `ready`; it never silently selects
one file from multiple candidates within the same preferred variant.

Discovery uses ComfyUI's registered model directories, including extra model
paths and their subfolders. Presets contain filename patterns, not absolute
paths for a particular computer. Qwen Image 2.1 accepts the official INT8
ConvRot and BF16 diffusion models and 8B text encoders. Each component prefers
INT8 ConvRot when installed and otherwise uses BF16; both use the separate
Qwen Image 2.1 VAE. Two copies of the same preferred variant remain ambiguous.
Renamed or custom files can be selected manually and saved as a custom preset.

After adding files, use **Refresh models** beside the preset selector. This
reloads registered files and readiness without changing current settings or
unsaved custom-preset text. Select the ready preset, or use **Auto (Recommended
Settings)** for the current preset, to apply the new recommendations.

Ideogram 4 resolves its primary and secondary diffusion models,
`qwen3vl` encoder, and Flux 2 VAE as one bundle. The second model output must
be used with ComfyUI's native dual-model Ideogram sampling path; a regular
single-model KSampler does not reproduce that official graph.

## Presets and API

Custom bundles are stored under the ComfyUI user directory when it is
available. Mutations use an atomic file replacement and require the current
library revision.

- `GET /anythingwhatiwant/model-studio` returns installed assets, recommendation
  candidates, custom presets, and the current revision.
- `POST /anythingwhatiwant/model-studio/presets` creates or updates a custom
  bundle.
- `DELETE /anythingwhatiwant/model-studio/presets` deletes a custom bundle.

At execution, `model_studio_context` reports the exact selected source,
optional unconditional source, CLIP and VAE identities, context channel, and
family/profile hints. The same graph
also receives an `AWIW Context v1` provider from the frontend. Both are
metadata only: loading still follows ordinary ComfyUI execution and caching,
while saved workflows preserve the concrete native widget values.

# Model Studio

Model Studio loads a ComfyUI model bundle through the native loader
implementations. Its visible/public outputs follow the official serialized
backend order: `primary model`, `clip`, `vae`, and `secondary model`.

The corresponding backend tuple is
`(model, clip, vae, unconditional_model)`, so workflows retain their original
slot indices and links in both Classic and Nodes 2.0 renderers.

## The rows

- **preset** names what the values came from. The menu lists the presets a person
  kept (**Mine**), the makers' standard workflows whose files are installed
  (**Official**), and the ones that load here but that Sampler Studio cannot
  sample yet. Choosing one sets this node, the LoRA Studio and the Sampler Studio
  after it. An official preset holds no LoRA, so the current ones are removed.
- **edited** appears when a value differs from the preset. The arrow goes back to
  the preset; for a kept preset the bookmark saves the changes into it.
- **New** turns the row into a name field. Until **Save** or the cross, choosing a
  model also brings the text encoder, VAE and sampling values of its family.
  Otherwise choosing a model changes the model only.
- **model** lists checkpoints and diffusion models together; the file decides
  which native loader is used. **clip** and **vae** read "in the checkpoint" when
  the embedded ones are used.
- **clip 2**, **second model**, precision, CLIP type and device, and the context
  channel stay behind ComfyUI's own "show advanced" button in Nodes 2.0 until they
  are used. The classic canvas shows them all, as it does for ComfyUI's own nodes.

## Source modes

- **Checkpoint** calls ComfyUI's `CheckpointLoaderSimple`. Its embedded CLIP
  and VAE can be kept or replaced with external files. With external replacements,
  Model Studio calls the same native checkpoint loading service with only the
  embedded components still needed enabled. It avoids constructing a discarded
  embedded CLIP or VAE; the checkpoint file itself is still read normally.
- **Diffusion** calls `UNETLoader` and requires an external single or dual CLIP
  plus an external VAE. An optional secondary model can supply a separate
  unconditional pass.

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

## Official presets

`web/_awiw_core/official_presets.js` is the one list of official presets. The nodes
and the AWIW app both read it. Steps, CFG, sampler and scheduler are those of the
maker's or ComfyUI's standard workflow for that model.

The files come from verified filename patterns in ComfyUI's registered model
directories, including extra model paths and subfolders. A pattern that matches two
copies of the same preferred variant stays ambiguous and no file is chosen for the
person. After adding files, use ComfyUI's own refresh.

Ideogram 4 resolves its primary and secondary diffusion models,
`qwen3vl` encoder, and Flux 2 VAE as one bundle. Sampler Studio takes the second
model by itself; a regular single-model KSampler does not reproduce that official
graph.

`shift` sets the shift of the steps as ComfyUI's `ModelSamplingAuraFlow` does; 0
leaves the model's own. It belongs to the model family, so choosing a preset or a
model of another family sets it, and a kept preset does not hold it.

## Kept presets and API

A kept preset is one JSON file. AWIW starts ComfyUI with `AWIW_PRESETS_DIR`, so the
app and the nodes read and write the same folder and each sees what the other keeps
or deletes. Without AWIW the folder is `Anythingwhatiwant/Presets` in the ComfyUI
user directory.

- `GET /anythingwhatiwant/presets` returns the kept and the official presets.
- `POST /anythingwhatiwant/presets` keeps a new preset, or changes the one with the
  given `id`.
- `DELETE /anythingwhatiwant/presets/{id}` deletes a kept preset.
- `GET /anythingwhatiwant/model-studio` returns installed assets and which profiles
  have their files.

At execution, `model_studio_context` reports the exact selected source,
optional unconditional source, CLIP and VAE identities, context channel, and
family/profile hints. The same graph
also receives an `AWIW Context v1` provider from the frontend. Both are
metadata only: loading still follows ordinary ComfyUI execution and caching,
while saved workflows preserve the concrete native widget values.

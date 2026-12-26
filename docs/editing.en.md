# Edit images and videos

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](editing.md)

**Edit** changes a picture or video you already have and saves the result as a new file. The original is never overwritten. To make something new, use [Create](composers.en.md); to join many clips into a film, use the [Director](director.en.md) canvas.

## Edit → Image

Open a picture with **Choose from assets**, **Browse files** or by dropping it on the page (PNG, JPEG, WebP or AVIF, up to 10 MiB). From the Library you can also send a picture straight here. With nothing open, the stage shows your recent pictures; click one to bring it into the light.

There are two ways to work on a picture.

### Basic editing & color

This works on the picture itself and does not need ComfyUI.

- **Crop** (crop, rotate and flip): drag the handles. Wheel zooms, Space + drag moves the view. The zoom you look at does not change the saved size.
- **Color**: exposure, brightness, contrast, highlights, shadows, temperature, tint, saturation, vibrance, sharpness and vignette.
- **Filters**: ready-made looks you can preview.
- **LUT**: load a local `.cube` file (up to 10 MiB) to apply a colour look after your adjustments.
- **Resize**: set the output size.
- **Signature**: stamp your own signature. Make one from text, a logo file, or **Draw with AI**; it adapts to light or dark backgrounds.

Compare with the original, then save. Each result is a new PNG.

### AI image editing

Describe the change and pick a method. What each accepts differs:

| Method | What it does |
| --- | --- |
| **FLUX.3 reference** | Changes the picture following your words and optional reference pictures. Strong on close, front faces and real skin. |
| **Qwen reference** | Changes the picture following your words and references. Follows words closely and keeps small faces clearer. |
| **Fun Union** | Changes a painted area (mask), with optional outline guides. |
| **MOSS natural language edit** | Redraws the whole picture from a sentence, no mask. Faces, pose and framing can change beyond what you asked; see [MOSS](moss-image.md) (Korean). |

Compare the results beside the original and keep the one you want. Each engine needs its own models; the screen shows **Model readiness** and links to Model Hub when something is missing. A picture opened from a character keeps that link, so a changed reference can go back to the character, where it needs checking again.

## Edit → Video

Edit → Video finishes one video. The video plays in the middle; its whole length lies under it as a film. Pull the two ends of the film to trim. Captions sit over the film and the sound line under it. The tools are words under the film:

- **Trim**: keep only the part you use (**Start here**, **End here**, **Use all of it again**).
- **Frame**: pick a shape for where it goes, then **Keep whole** (with an edge colour) or **Fill the frame**. **Cut the picture** crops by hand.
- **Captions**: **+ A caption here** puts words at the current moment; drag them on the picture to move them. **Bring in an SRT file** imports subtitles.
- **Sound**: drag the sound line up or down for volume, turn it off, or fade it in and out.
- **Colour**: hold brightness, contrast or saturation and drag across the picture.
- **Signature**: the same signature as in Edit → Image.
- **Upscale**: **2×** or **4K**. A short **Preview** shows the difference under a magnifier.

Press **Preview** to check a short encoded part, then **Export**. Exports go straight into the Library; choose a **Save folder** or leave it on **Automatic**. Use **New** and **Saved edits** to start over or reopen earlier edits. **Space** pauses, and **Undo** / **Redo** work across all tools.

### Upscaling

- **RelayVSR** (the default) is the sharpest and makes 2× and 4K. Lower **Detail** under **More** if skin looks too rough. Its models come from the Model Hub: one for 2×, one for 4×; taking a small video to 4K needs the 4× one.
- **SeedVR2** is slow and for small videos only (about 2 million pixels at most in the result, up to 2× and 2048 px).
- **NVIDIA RTX VSR** is the fastest and goes up to 4K. 4K keeps the original shape inside 3840×2160 with black bars. It needs a supported RTX card and a CUDA 13 ComfyUI; the first use downloads the NVIDIA runtime and restarts ComfyUI. Limits: SDR only, input up to 4 megapixels, one hour and 60 FPS.

If an engine is not ready or fails, AWIW says so; it does not quietly switch to another one.

## What Edit does not do

- Join several clips into one video: use the Director canvas.
- Automatic captions from speech, word timing or automatic cut editing.
- HDR. Video editing and image editing work in SDR.

## AI and Edit

An AI connected through SYNAVIQUE or MCP can do the same edits: image crop, resize, rotate, colour and signatures, AI image edits, and video edit works (trim, frame, captions, sound, colour, signature, upscale, export). See [AI partners and MCP](local-mcp.en.md) and the [API reference](api.en.md#shared-edit-contracts).

If another window changes the same edit, AWIW shows a conflict instead of overwriting. After a lost connection, check the job before exporting again. Deleting an edit work does not delete its source or the files you exported. See [Data and backups](user-data-backup.en.md).

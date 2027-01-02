# Edit images and videos

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](editing.md)

**Edit** finishes a picture or video you already have and saves the result as a new file. The original is never overwritten.

- **Edit → Image** touches up a finished picture by hand: light, colour, filters, crop, size, signature.
- **Edit → Video** finishes one video: trim, frame, captions, sound, colour, signature, 4K.
- To change what is *in* a picture (hair, clothes, background) by describing it, use [Change by words](composers.en.md#change-by-words) in Create → Image. Ideogram 4.6, Qwen Image 2.1 and FLUX.3 work there.
- To join many clips into a film, use the [Canvas](director.en.md).

## Edit → Image

Open a picture with **Choose from assets**, **Open file** or by dropping it on the page (PNG, JPEG, WebP or AVIF, up to 10 MiB from a file). **Touch up** on a picture in the Library or on a result in Create → Image brings it here. This screen works without ComfyUI.

| Tool | What it does |
| --- | --- |
| **Light and colour** | Eleven words such as exposure, contrast and saturation. Pick one and drag sideways on the picture. Double-click a word to set it back to 0. |
| **Filters** | The filters of a group stand side by side as strips of your own picture. Press one to spread it, then drag for its strength. **Import a LUT** brings in a `.cube` file (up to 10 MiB). |
| **Crop** | Drag the corners, choose a ratio, **Straighten**, **Turn** or flip. |
| **Size** | Set the width and height and the file type: PNG, JPEG, WEBP, or HDR when it is available for that picture. **AI 2×** and **AI 4K** make the picture larger with AI as it is saved. |
| **Signature** | Drag your signature to its place. The **Signature box** makes one from text, a logo file or with AI, and can stamp many pictures at once. |

**Hold for the original** shows the picture before your changes, and **Start over** clears them. **Save as a new picture** puts the result in the Library. **Change by words →** takes the picture, as it looks now, to Create → Image. A picture opened from a character can go back with **Use for the character**.

Ctrl + wheel zooms at the pointer, Space + drag moves the picture, and Ctrl+Z undoes.

## Edit → Video

The video plays in the middle, with its whole length under it as a strip of film. Open a video from the Library, from a file, or with **Finish in Edit** on a result in Create → Video.

- **Trim.** Pull the two ends of the film. The time around your hand spreads out, so you can stop on one frame. **From here** and **To here** cut where the video is paused; **Use all of it** goes back.
- **Frame.** 9:16, 16:9 and 1:1 are drawn on the picture itself. Press one, drag to choose what stays, then **Fill** or **Keep whole** (with a colour for the **Edges**). **Cut by hand** crops freely.
- **Captions.** **Write a caption here** starts one at the paused moment; drag it to move it. Four looks: **Plain**, **Film**, **Handwriting** and **Lamplight**. **From the lyrics** listens to a song and places each line where it is sung; you can show other words, such as a translation, on the same lines. **Bring in an SRT file** imports subtitles.
- **Sound.** Set the volume and fades of the video's own sound, and add one more sound: from the Library, a file, or **Record a voice** while the video plays.
- **Colour.** Drag sideways on the picture.
- **Signature.** The same signatures as in Edit → Image.
- **Upscale.** 2× or 4K. You can try a few seconds first.

Choose MP4 or WebM, the quality and the **Save folder**, then press **Export**. The result goes straight into the Library. **Undo** goes back up to 60 steps.

### Upscaling

- **RelayVSR** (the default) is the sharpest and makes 2× and 4K. Lower **Detail** under **More** if skin looks too rough. Its models come from the Model Hub: one for 2×, one for 4×; taking a small video to 4K needs the 4× one.
- **SeedVR2** is slow, 2× only, and for small videos (about 2 million pixels and 2048 px at most in the result).
- **RTX VSR** is the fastest and goes up to 4K. 4K cuts a narrow strip off the edges (4% at most) to fill 3840×2160. A shape far from 16:9 is not cut and gets black bars. It needs a supported RTX card and a CUDA 13 ComfyUI; the first use downloads the NVIDIA runtime and restarts ComfyUI. Limits: SDR only, input up to 4 megapixels, one hour and 60 FPS.

If an engine is not ready or fails, AWIW says so; it does not quietly switch to another one.

## What Edit does not do

- Join several clips into one video: use the Canvas.
- Write captions out of ordinary speech by itself, or cut a video automatically. **From the lyrics** needs the words from you or from the song.
- HDR video. Video editing works in SDR.

## AI and Edit

An AI connected through SYNAVIQUE or MCP can do the same edits: image crop, size, turn, straighten, colour, LUT and signatures, changing a picture by words, and video works from trimming to export. See [AI partners and MCP](local-mcp.en.md) and the [API reference](api.en.md#shared-edit-contracts).

If another window changes the same edit, AWIW shows a conflict instead of overwriting. After a lost connection, check the job before exporting again. Deleting an edit work does not delete its source or the files you exported. See [Data and backups](user-data-backup.en.md).

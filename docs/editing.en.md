# Edit images and videos

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](editing.md)

**Edit** changes existing images and videos, saving separate results. Start new image/video generation in [Create](composers.en.md), and multi-cut shorts in [Director](director.en.md).

## Open a file and save work

Choose **Edit image** or **Edit video** in Library, or load a file or asset from Edit. The first visit opens a blank editor; returning within the same app view resumes current work. Reopen saved edits through the top work menu.

Saving settings, generating a preview and saving an output file are separate actions. Opening a file or receiving it from another screen does not generate an edited result.

## Basic image editing

1. Open the source in **Edit → Image** and choose basic editing.
2. Select crop, color, filters, size or LUT from the left tools.
3. Adjust the selection and sliders, then compare with the source.
4. Check the save format and options before saving a new result.

Crop uses the actual image area. Viewing zoom does not determine saved resolution. **1:1** displays actual pixels; change output dimensions through the size settings.

Load a supported LUT file to apply it. Inspect skin tones, highlights and shadows. Padding already saved into a source file is part of its pixels, unlike space outside the displayed image.

## AI image editing

Select an image and describe the change. Use the analysis button if you want image analysis and suggestions. Analysis is separate from running the editing engine or saving a result, and requires its local AI models.

Choose the method and request on the left, then select an editing area on the image. File/asset references and optional outline guides are available where supported. Not every engine accepts masks, additional references or structural guides.

Compare generated results with the source on the right and choose what to keep. MOSS redraws a single whole image and does not guarantee identity, composition or preservation of unrequested regions. See the [MOSS details](moss-image.md), currently documented in Korean.

Edits started from Character retain their character context. Save the result and use the provided **Apply to Character** action to return; changed references need checking and approval again.

## Video editing

**Edit → Video** edits one source video. Use the bottom timeline for playback position, trim and subtitles, and the left tools for the relevant settings.

- **Source:** the file or asset and the source start/end range.
- **Frame:** output aspect and size, fit/fill, crop, padding and letterbox.
- **Title / Watermark:** position, size and opacity of titles and text/image watermarks.
- **Subtitles:** authored captions and UTF-8 SRT import, using source-video times.
- **Color / Audio:** color adjustments and original-audio volume, mute and fades.
- **Upscale:** supported upscaling engines, their readiness and output settings.

Drag crop handles or move titles, watermarks and subtitles in the editing preview. Select a subtitle block to edit its time and text. This is not an editor for arranging multiple source clips.

## Preview and output

Save the work, then **Create preview** to check a short encoded result. A preview is at most 30 seconds within the trimmed range, not the full output. Fonts, wrapping and color can differ between the browser layout preview and encoded results.

After changing settings, check whether an older preview still matches them. Complete **Full render**, then **Save result** to register the output as an asset. Check the available format, such as MP4 or WebM, and its destination. The original is not overwritten.

Upscaling is additional processing. SeedVR2 and optional NVIDIA RTX VSR have different environment, file and input requirements. An unready or failed engine is not automatically replaced with another. Review the [requirements](current-support.en.md#optional-nvidia-rtx-video-upscaling).

The default output is **2X**. RTX VSR also offers **4K (3840×2160)** with the original aspect ratio and centered black padding; the required enlargement must be between 1× and 4×. RTX processes long videos one frame at a time. Input is bounded to 4 megapixels, one hour and 60 FPS, subject to the actual engine limits, without silent downscaling. SeedVR2 retains its 2X, 2048px, 2-megapixel and whole-clip memory limits.

Color matching compares a compatible reference and proposes correction values. It is not automatic quality approval; inspect the whole actual output.

## Scope and recovery

Video editing targets SDR. Automatic speech captions, word alignment and automatic cut editing are not provided. HDR-preserving image editing is also unsupported; reopening through ordinary editing follows the SDR path.

Manual editing does not require an AI subscription. Connected AI uses the [supported API/MCP editing contracts](api.en.md#shared-edit-contracts); every visual control is not automatically part of the same tool.

When another window changes the same work, follow the conflict guidance and distinguish current content from the saved version. After a disconnect, inspect the accepted job before rendering again. Deleting work records also differs from deleting originals or saved outputs.

[User data and backup](user-data-backup.en.md) · [Current support](current-support.en.md)

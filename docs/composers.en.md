# Creating with Composer

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](composers.md)

Composer keeps writing, generation settings, previews, and saved work together. You can start directly or send an existing asset into the relevant composer.

Selecting a Composer or Director category opens its start screen first. It shows up to 5 recent works, newest first, in one row on wide screens. Choose a thumbnail or **Open saved work** to continue. Returning to the start screen preserves drafts and open works; sending a specific work from an asset or another screen opens that work directly.

Recent cards show linked image results, video frames, prompt text, or transcripts. Play music and voice results directly from the card. Works without a result and unavailable files have explicit states; an edit source is labeled as a source. Loading a preview does not start generation or substitute an input reference for a generated result.

## Prepare what you need

Manual prompt writing does not require a generation engine. Image, Video, and Music generation need a ready ComfyUI environment and compatible model components. Follow **Comfy → Launcher** for engine preparation and **Model Hub** for missing models. A workflow may need an encoder, VAE, audio VAE, or a specific LoRA as well as its main model.

Voice and local writing/image-analysis assistance have their own preparation controls. Voice initially reuses installed local ComfyUI Python to prepare its isolated runtime; ComfyUI need not remain running for speech work. Image analysis requires a vision-capable model and its matching projector.

Check [Support and requirements](current-support.en.md) for the available models and limits. A listed or downloaded file does not guarantee compatibility with every operation.

## Prompt

Write a source prompt manually, request AI candidates, or analyze a reference image. AI results remain proposals until you apply one. Existing drafts and original source information are kept separately.

Open Materials to select a style and refinements such as lighting, composition, or environment. Locks affect later random choices. Draft remains editable; **Use as Final** or applying an inspected remix prepares a separate Final. Later Draft changes do not silently rewrite the existing Final.

Review the active version before copying, saving, or sending it to Image or ComfyUI. A handoff does not start generation. AI descriptions and semantic edits can miss details; inspect them before applying.

## Image

1. Choose a supported recipe and its compatible model files.
2. Write a prompt, add any appropriate LoRAs, and review dimensions, sampling, and output settings.
3. Generate and inspect the result. Optional finishing such as upscaling requires its own ready components.
4. Save the work or reuse the result's recorded settings for another image.

Open existing images in **Edit → Image**. The image composer retains new-image generation and generation references; basic editing, masks, structural guides, and natural-language editing of existing images live in the editing workspace. Support depends on the selected method. Compare the output before saving a separate result. [MOSS editing](moss-image.md) redraws a whole image and does not guarantee preservation of identity or unrequested details. Existing saved work, presets, asset links, and MCP editing routes remain available.

## Character

Generate candidates or choose an image asset, confirm the reference face, and prepare the reference views you need. After confirmation, the left panel shows a compact profile; expand the original generation settings when needed. Resize or collapse the panel using the shared workspace controls.

**New version of this character** carries the reference image and views into a separate character. Choose **Image to edit**, describe the change, then select **Open image editor** to pass your request into AI editing. Check the edit area and settings, generate and save, then choose **Apply to Character** to update the same version. Editing the original reference image directly creates a version once; editing an existing version does not create another copy.

A reference view's pencil button also opens the existing image editor. Changed views need approval again, and their previous images remain in history. Appearance and original generation settings describe how the original image was made. Edit requests are autosaved per version. Read-only screen previews support drafting the request only.

Use **Create selected reference views** to select views and generate them in sequence. Stop prevents the next submission; an already submitted job remains visible through the existing task manager. Resume a stopped batch or retry only its failed views.

Open Trash from the bottom of the saved-character list to restore or permanently remove a character record. Image and video files are preserved. Settings JSON stores the authored setup; **Export character pack** also includes the original images. Packs support up to 64 images and 32 MiB of original image bytes, including embedded image metadata. Importing a pack creates a new character and new image assets.

## Video

Choose a model and a supported input mode, then supply starting/ending images or references where available. Describe the scene's action and set its duration, dimensions, and FPS. The displayed frame count follows that model's frame grid. Technical input limits and recorded successful runs are different from quality or memory guarantees.

The optional **Video AI assistant** proposes scene plans and revisions. Review and apply a plan explicitly; this only changes the scene prompt. The helper's writing/vision model is separate from the video generation model. Native text-encoder trials marked unverified are deliberate choices, not guaranteed compatible defaults.

Generate, inspect and play the output, then save, reuse its settings, trim or export the supported single-video result. If a connection is lost, check the submitted job before generating again. New multi-clip arrangement is not provided. Older multi-clip work remains available read-only for its saved playback and export.

## Music

Choose YuE2 or ACE-Step 1.5 Turbo, prepare the matching model, and enter a musical style and lyrics. ACE supports empty lyrics for an instrumental. Select voice/style controls and review the effective style used for generation. AI writing suggestions need explicit application.

YuE's duration is a maximum; ACE's is a target. Lyric-based estimates are writing aids, not a guarantee that all lyrics or a natural ending will be produced. Play the output before saving it as a music asset. Saved work and reused assets retain their recorded engine and settings.

Compatible ACE setups also offer [Repaint](music-repaint.md) to revise a region or extend a track, with the original preserved and a separate output.

## Voice

For speech, choose a prepared TTS model, language, and voice, then write the spoken text. Reference-based modes need a valid recording and reference text; supported packaged voices can avoid making your own recording. Preview the WAV and save a separate audio asset with its settings.

For transcription, choose a file or audio asset, or use **Record**. Microphone permission is requested when recording begins. Stop recording before transcribing; the microphone path is a single recording of up to 120 seconds, not live streaming. Edit and save the transcript as Voice work, or use it as speech input. It does not become a Prompt asset.

[Transcription timing](voice-transcription-timing.md) currently covers the whole input duration, not word or segment timestamps. Transcription, measurements and playback readiness do not establish natural acting, music quality, or audiovisual synchronization.

## Director

Each **Director** start screen lists recent saved works, newest first. A work with a confirmed result asset uses its thumbnail; a work without one uses a category icon. Trashed works disappear from recent items and return after restoration.

**Film → New work** saves a title and optional starting idea, then opens that film’s director chat and production map. Opening a work does not start generation. Connect an installed, signed-in AI and describe your request in the chat. Saved results and history are loaded when their view is opened.

**AI Influencer** also supports new and saved works, with a separate AI conversation for each short video. Discuss the character and scene or request the shared production tools. These conversations remain separate from existing SYNAVIQUE and Film chats. Older browser drafts are retained when brought into saved works.

Music Video and Radio Drama currently provide start screens for browsing existing saved works. New production remains unavailable.

## Finish with Edit

**Edit** revises existing images and videos. Select **Edit image** or **Edit video** from Assets, or import a local file in Edit. Sending a result into the editor does not start another generation or render.

**Edit → Image** reuses the existing basic and AI image editing tools. Choose supported crop, size, rotation, color, and other controls, compare with the original, then save a separate result. Generation and editing work are distinguished in their respective saved-work lists. Character edits retain their original character context and return through the existing apply-to-character flow.

Choose Crop, Color, Filters, Resize, or LUT on the left to display its controls. `1:1` shows actual image pixels; the adjacent percentage reports the current viewing zoom. Output format is beside the save-result action. Viewing zoom does not change the saved pixel dimensions.

For AI editing, describe the change in the left inspector and select its area on the image to the right. Expand editing ideas, methods, and optional guide settings when needed. Collapse or resize the settings panel to adjust the workspace.

**Edit → Video** retains these controls in one saved project:

- Import an asset or external video and select the source range.
- Output dimensions/aspect, contain/cover, crop/padding, and top/bottom letterbox bars.
- A title and text/image watermark with size, position, and opacity controls.
- Manually authored captions and UTF-8 SRT import. Times refer to the original source video.
- Brightness, contrast, saturation, gamma, a fixed RGB transform, and before/after playback comparison.
- Original-audio mute, gain, fades, and MP4 or WebM output.

In **Edit preview**, drag the crop handles or move a title, watermark, or caption directly on the picture. Captions appear at their original-source times; selecting a cue moves to that moment. Resetting caption position restores the original bottom-center alignment and bottom margin. This browser preview updates placement immediately. Check final font rendering, wrapping, color, and audio edits in the encoded **Make preview** result.

The left tool rail opens one inspector at a time. The timeline below shows the actual source clip and timed captions. Drag its trim handles to choose the retained range, or seek using the ruler. Selecting a caption block opens that moment and its caption editor together. The timeline edits one source video; it does not arrange multiple clips.

**Save work**, **Make preview**, **Full export**, and **Save result** are separate operations. Preview start is relative to the trimmed edit and previews are limited to 30 seconds. Save the current settings, make a preview, and inspect actual picture and sound. If settings change, check whether a retained preview still matches them. Save a completed full export to Assets. A chosen destination applies only to that result; the original is never overwritten.

Saving detects a work changed in another window. Reload its saved version or preserve the current draft before deciding which changes to apply. Watch progress or stop a running render. If a browser connection is lost, retrieve the already-submitted job before starting another.

The saved-work Trash supports restore and **permanent removal of the edit project record only**. Original assets, imported source copies, and saved output files remain. Delete a result asset separately in Assets.

Color matching proposes one fixed adjustment using a reference video with the same scene and composition. It does not establish quality acceptance: inspect encoded skin, sky, clothing, and the whole shot over time after applying it. This editor currently targets SDR; automatic speech subtitles, word timing, and automatic cut editing are not provided. Manual editing needs no subscription connection. A connected AI uses [the same API and MCP contract](api.en.md#shared-edit-contracts).

## Save, reopen, and recover

**Save / Open saved work** stores and reopens authoring settings; a generated result is a separate media file. Assets can expose generation-setting reuse for supported outputs. Review the restored engine, models, inputs, and settings before running again.

Keep a page open if it reports an unsaved or browser-storage error, and follow the displayed retry/recovery action. A server-shared saved work and an unsent browser-only recovery draft are different things. Before moving the app, follow [Data and backups](user-data-backup.en.md).

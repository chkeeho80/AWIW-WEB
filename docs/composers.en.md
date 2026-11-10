# Make something in Create

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](composers.md)

**Create** contains Prompt, Image, Video, Music, Voice and Character. Send an existing file from [Library](assets.en.md), or prepare the inputs in its workspace. Edit existing images and videos in [Edit](editing.en.md); use [Director](director.en.md) for character-based shorts and Film.

## Open a workspace and continue work

The first visit to a category opens a blank authoring workspace. Returning from another category in the same app view resumes your current work. Use the top work menu for new or saved work. Receiving a specific asset or work from another screen opens that target.

An untouched blank workspace is not retained as an unnecessary draft. Saved work contains settings and authored content; saving a generated result as an asset is a separate action.

## Prepare what you need

Image, video and music generation need a ready ComfyUI environment and compatible models. Check the environment in **ComfyUI → Launcher** and prepare required models, encoders and VAEs in **Model Hub**. Model readiness and generated quality are different.

Voice and optional local writing/image-analysis assistance have separate runtimes. Voice initially needs installed local ComfyUI Python, but the ComfyUI process need not remain running during speech work.

Manual prompt writing does not need a generation engine. Check [Support and requirements](current-support.en.md) for model and hardware conditions.

## Prompt

Write text directly or choose materials such as style, lighting and composition. Locks affect later random choices. Optional AI can propose candidates or analyze a reference image.

An AI proposal does not change the source until applied. After **Use as Final** or applying an inspected remix, later Draft changes do not silently overwrite the existing Final.

Check the version before copying, saving or sending it to Image or ComfyUI. Sending alone does not generate anything.

## Image

1. Check the Image model and readiness, then open any required model settings.
2. Set the prompt, LoRAs, dimensions, sampling and save options.
3. Inspect the generated result, save it as an asset or reuse its settings.

**AI Remix** analyzes a reference and proposes a prompt for a new generation. Editing source pixels belongs in Edit → Image. Optional upscaling also requires its own models and nodes.

## Character

1. Set appearance and generation options, then generate candidates or choose an existing image.
2. Choose a central candidate and confirm **Use this face**. Reference generation waits until the representative is confirmed.
3. Select a view in the reference grid. Use the right inspector to create, retry, choose from assets, edit, enlarge or configure that view.
4. Compare against the representative before approval. Generate selected views as a batch, resume a stopped batch or retry only failed views.

The current set has seven standard and two optional body views. Check whether a result still depicts the same person; approvals and earlier results are tracked separately.

Once a representative is chosen, **Face similarity** appears on reference cards and in the inspector. First use prepares pinned local models and a separate CPU runtime; later comparisons need neither internet nor the video-generation GPU. The score is not an identity probability and never approves a reference automatically. Profile views carry an angle warning; back views, undetected faces and multiple faces are shown separately from frontal scores. Changing the representative or a reference triggers a new comparison. Use the inspector's refresh action after replacing the contents of an existing asset file.

**New version** uses only the earlier representative as a source, without copying its references, approvals or history. Edited images can be applied back to the same version. Settings JSON and a character pack containing original images are different export formats.

See [Library → Characters](assets.en.md#characters) for character images, history and reviewed Trash deletion.

## Video

Choose a prepared Wan 2.2 I2V, LTX 2.3, MiniMax H3 or FastH3 Omni model and input mode. Starting/ending images, references and generated audio depend on the model. FastH3 Omni accepts image, video and audio references and uses an eight-step configuration.

Review the prompt, duration, dimensions, LoRAs and output options, then generate and save the result. Duration follows the model's frame grid and the environment's input range. Accepting a long input does not guarantee long-form quality or memory suitability.

Video creates a single video. Use [AI Influencer](director.en.md#ai-influencer) for new multi-cut assembly. Earlier multi-clip Video Composer works retain read-only inspection, playback and export.

New Ref2VA and external H3 Relay execution is retired. Existing results and settings remain; explicitly choose a supported model before generating again. Continue editing and finishing in [Edit → Video](editing.en.md#video-editing).

## Music

Prepare a compatible YuE2 or ACE-Step 1.5 Turbo model and enter style and lyrics. ACE can also produce an instrumental with empty lyrics. AI writing proposals take effect only after you apply them.

YuE duration is a maximum; ACE duration is a target. Complete lyrics and a natural ending are not guaranteed, so listen to the result before saving a music asset.

Compatible ACE setups offer [Repaint](music-repaint.md), which revises a section or extends a track into a separate result without overwriting the source. The detailed guide is in Korean.

## Voice

In Speech, select a supported model, language and voice, then enter the spoken text. Reference-based voices need valid audio and a reference transcript. Preview the WAV result and save it as an audio asset with its generation settings.

In Transcribe, choose a file or audio asset, or record with the microphone before transcription. Recording is a single take up to 120 seconds, not live streaming. Edit the result and save it as Voice work or use it as speech input.

Current transcription timing covers the whole input, not words or utterances. See the [timing contract](voice-transcription-timing.md), currently documented in Korean.

## Director

Film, AI Influencer and Music Video have a separate [Director guide](director.en.md). Music Video supports scene editing, generation, take selection and assembly with a saved song as the original soundtrack. Radio Drama exposes retained work for reading; new production remains on hold.

## Finish with Edit

See the [Edit guide](editing.en.md) for image/video editing, previews, output and saving. Create generation settings and Edit work are saved separately.

## Save, reopen, and recover

Reopen saved work from browsers connected to the same AWIW server. Refreshing a list differs from applying another browser's saved changes to your current draft. If a conflict appears, preserve the current content and choose the version to use.

After a disconnect, check the accepted job and result before submitting a new generation. Review [User data and backup](user-data-backup.en.md) before moving or updating the app.

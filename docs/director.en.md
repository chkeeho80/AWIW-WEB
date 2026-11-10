# Make videos in Director

[AWIW](../README.md) · [User guides](README.en.md) · [한국어](director.md)

**Director** contains AI Influencer, Film, Music Video and Radio Drama. Distinguish the available production workflows from retained-work inspection.

| Area | Current scope |
| --- | --- |
| AI Influencer | Create character-based videos manually or with AI, choose per-cut takes and assemble a short |
| Film | Experimental production with a connected director AI, story, references, scenes and results |
| Music Video | Edit and generate scenes on a saved song's timeline, choose takes and save with the original soundtrack |
| Radio Drama | Read-only retained work and linked media; new production on hold |

## Prepare and continue work

Image/video production needs the intended ComfyUI environment and models. Prepare and approve a representative and references in [Create → Character](composers.en.md#character). One model's readiness does not establish compatibility with every Director operation.

Start with a blank workbench; returning within the same app view resumes current work. Use the top work menu for new or saved work. Opening a workspace alone does not generate anything.

AI chat requires an installed, subscription-authenticated supported CLI. Manual AI Influencer and Music Video production work without that connection. Music Video's scene-writing assistance uses a separately prepared local AI. See [AI connection preparation](synavique.en.md) for account and permission conditions.

## AI Influencer

**Manual editor** keeps the character, scene, output settings and results within the same work. Its default video model is FastH3 Omni; prepare the required models and nodes separately.

1. Choose a character and its approved references. The selected references are generation inputs.
2. Add cuts and set each cut's location, wardrobe, action, camera, sound and dialogue or lyrics.
3. Review duration, portrait output, model and save options, then generate the selected cut.
4. Play each cut's results and choose its **take**. New results remain distinct from earlier attempts.
5. Check cut order, selected results and durations on the timeline, then create an assembly preview.
6. Assemble and save the full result as one short-video asset.

A cut's action/dialogue/camera/sound timeline differs from the arrangement of multiple cuts. Specifying times does not guarantee that every action or line finishes at exactly those times.

Sound follows the selected mode and inputs, such as scene sound, speech, singing or silence. A video model's generated voice is not guaranteed to match a separately selected TTS voice. Inspect facial/voice consistency, lip movement and scene connections in the result.

### Create with AI

**AI Create** provides a conversation and production-material canvas. Request character, scene or cut work and inspect the candidates, references, takes and results actually added. Choose the appropriate candidates and results on screen.

Chat execution approvals and native CLI/external-service permissions apply separately. Tool connectivity or an AI completion message does not prove the output file was saved; inspect the job and result. See [SYNAVIQUE](synavique.en.md).

## Film

Film is an experimental workspace for a director AI and production materials, not a guarantee of an automatically finished film. Use its work-specific app chat or a supported external MCP connection.

Develop an idea into story, references and scene plans, then proceed through generation, review, sound and results. **Story / References / Scene / Clips / Review / Sound / Result** show these stages.

Select material on the production map to inspect its connections and right-hand details. Discuss that material in chat or return to the whole work. A status record, measurement or transcript is not equivalent to actually examining the picture and sound.

Opening existing work does not replace its plan, model or authoring format. Scene continuity, color, identity, sound and long-form quality are not guaranteed. See [Current support](current-support.en.md) and the [Film production contract](director-mcp-film.md), currently documented in Korean.

## Music Video

Choose an audio asset from Library to create work based on the actual song duration. The song, waveform, sections, lyrics and scenes share one timeline.

1. Choose the song and inspect estimated beats and bars. Prepare **Qwen3 ForcedAligner 0.6B** in Model Hub, then run **Find lyric positions** to align the original recording and captured lyrics automatically. Click a lyric's time range in the scene inspector if its start/end needs correction.
2. Set approved character references and visual direction, then lay out scenes. Adjust cut boundaries and lengths, or split and merge scenes.
3. Choose performance or lyric imagery for each scene and write its prompt. A prepared local AI can write scenes or suggest revisions.
4. Generate or regenerate the needed scenes and choose their takes. **Lip sync** on supported H3/FastH3 settings passes the scene's slice of the original song as an audio guide.
5. Inspect the selected cuts in the timeline preview and use **Save with the song** to assemble and save with the original soundtrack. Reopen the finished video through Library.

Automatic lyric alignment supports recordings up to **180 seconds**. It excludes section tags from the spoken text and builds the original lyric lines and sections from model-produced word timestamps. It does not spread ASR text across ten-second windows or invent times for missing lines. An unavailable model, incomplete output, cancellation or failure preserves previous timing. Only successful reanalysis replaces it, including manual corrections. Opening work does not rerun alignment or modify scene clips, takes or existing finished videos.

For a limited number of lines still problematic after automatic realignment, the app can strictly match actual word timestamps from a prepared **Whisper Large V3 Turbo** to the original text. If this repair is needed but the model is unavailable or its words do not match, alignment fails and preserves earlier timing. It neither replaces the original lyrics with a transcript nor divides time proportionally.

Beat estimates and model-produced lyric timing do not guarantee accuracy. Sustained singing, accompaniment, pronunciation and overlapping vocals can still cause errors; compare against the actual song. Captions display whole lines, without word-by-word karaoke highlighting. The lip-sync audio guide covers 2–15 seconds per scene; inspect lip movement, identity and direction in the result. Dedicated Music Video operations in full-app MCP also cover song selection, scene settings and generation, take selection, and saving with the original soundtrack. Local scene-writing assistance is separate from an external AI writing scenes through MCP. See the [Music Video MCP flow](local-mcp.en.md#music-video-production). Closing a work tab does not delete the work, and a dedicated Trash/delete flow is not available.

## Radio Drama

Inspect the script and linked audio of retained work; new production remains on hold. Do not assume this workspace offers automatic cast generation or new speech production.

Opening a blank workspace or saved work starts neither generation nor recovery. Existing files remain accessible through Library; retained server functions do not establish new-production support in these screens.

## Results, Production flow and Trash

A cut's generated takes, its selected take and a final assembly are distinct materials. After saving, inspect the actual asset and linked work in Library. Saving a draft does not save an output file.

**Library → Production flow** shows work and intermediate-material connections. Trash hides a work while preserving its files and allowing restoration. Before permanent deletion, review the exact file targets and treatment of shared materials and final results.

After a disconnect or uncertain AI reply, inspect the original job before making a new request. [Library](assets.en.md) · [User data and backup](user-data-backup.en.md)

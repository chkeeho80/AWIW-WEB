# Music duration recommendations

Music Composer now provides an estimated song-length range and a recommended generation ceiling. The third writing heading also uses the same circular step badge as the first two headings.

## Why songs stopped

The recent local YuE2 job `60c25c17-b4d8-4c60-b53e-150e246e27fb` used a 120-second maximum. The active ComfyUI log recorded `YuE2 semantic reached its token budget before the end token`, with 3,000 music tokens generated. The installed implementation generates 25 tokens per second, so this was the configured ceiling rather than an output-saving crop. ABC planning completed within its separate budget.

Primary references: [YuE2 nodes](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_yue2.py), [YuE2 text encoder and generation](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/text_encoders/yue2.py). The installed native node's default maximum is 360 seconds; AWIW's original prototype default was 120 seconds. AWIW continues to use the node's actual generated-duration output for the audio latent.

## Behavior

- New drafts use automatic length recommendations. Existing drafts preserve their saved manual ceiling until the user chooses the recommendation or enables auto.
- Lyrics and musical style changes, including explicit AI candidate application and Undo, update the ceiling while auto is enabled. Editing the ceiling number switches to manual mode.
- Reusing generation settings or sending a saved music asset to Composer retains its original ceiling in manual mode. No UI preference is added to the generation API payload.
- A short manual ceiling displays a possible cutoff notice. A recommendation above the loaded environment's supported limit is capped and explicitly described as limited.
- This calculation is local and does not invoke an AI writer, load a model, or generate audio. It does not modify the lyrics or musical style.

## Estimate and limits

`src/music-duration.js` estimates sung syllables and phrase allowances, excludes bracketed section labels, and counts explicitly written repeated lyrics. An unambiguous BPM in the style informs the estimate; otherwise 100 BPM is shown as an assumption. Instrumental passages and an ending allowance are included. The range is deliberately broad, with additional room in the recommended maximum, a 120-second floor for short lyric drafts, and the loaded native ceiling (at most 900 seconds).

This is an AWIW writing heuristic, not a model-measured duration or an official syllable-to-duration formula. It has not been calibrated as a quality benchmark. Melodic stretching, unwritten repeats and instrumental passages can change the result. YuE2 can emit its ending before the ceiling; a sufficiently long style, lyric or ABC score can also consume its context and reduce the internal generation budget. Auto does not guarantee complete lyrics or force a target song length.

## Validation

59 duration, Music Composer and writing-AI tests passed. Coverage includes lyrics/tempo changes, manual overrides, persisted mode, environment ceilings, recipe reuse, asset handoff, AI apply/Undo, and preserving focus and the first-click action target. Browser verification on an isolated origin confirmed the visible range, manual-shortness notice and recommendation application without generating audio or changing the user's production draft/history. Proof: `.development/legacy/tmp/music-duration-recommendation-proof.png`.

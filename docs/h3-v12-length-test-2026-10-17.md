# H3 v1.2 4-step 15-second control

## Result

One generation completed with the same public chef image, prompt, seed, INT8 base and v1.2 4-step recipe used in the earlier short test. Video length increased from 124 to 362 frames (5.1667 to 15.0833 seconds). The only graph differences are the frame count and two output filename prefixes. No production code, existing model or project was changed.

- Prompt ID: `7540a96f-f975-412a-a845-8b47096aa6f1`.
- Native execution start to success: 56.075 seconds; this is not sampler-only time or a lower-GPU estimate.
- Output: `output/comfy/H3-v12-Length-2026-10-17/chef-i2v-15s/AWIW_Video_00001_.mp4`.
- Separate raw audio: `Decoded_Audio_00001.flac` in the same folder.
- Evidence: `.development/h3-v12-length-2026-10-17/result-chef-i2v-15s.json`, `review.json`, and `result-page-proof.png`.
- Review page: `http://127.0.0.1:4199/`; paused, muted, initial volume 15%, no autoplay.

## Unchanged recipe

864 × 480, 24 fps, seed 816642744497744, 4 steps, Euler/simple, denoise 1, CFG 1, LoRA model weight 1 / text weight 0, video/audio shift 6/3. The shifted model feeds both guider and scheduler. Existing FL2VA pruned INT8 checkpoint, NVFP4 AWQ text encoder, INT8 video VAE and FP32 audio VAE remain unchanged. LoRA: `minimax_h3_fl2v_turbo_4step_v1.2_768p_comfyui_bf16.safetensors`.

## Verified behavior and limits

The MP4 has 362 frames at 24 fps and a stereo 32 kHz audio track. Full CPU video/audio decoding completed without error. The in-app browser loaded the real 864 × 480 file and played muted from 0 to its ended state at 15.083333 seconds without a media error; it was returned to paused at 0 seconds. All 74 existing project hashes remained unchanged.

Raw FLAC lasts 15.075 seconds. It has no nonfinite samples and no samples at or above 0.999 absolute amplitude. RMS is -32.20 dBFS and peak is -3.27 dBFS. Audio is present through the three main five-second intervals. These measurements establish signal integrity, not natural sound or correct synchronization. The coding agent has not heard this result. No denoising, gain adjustment, resampling or external soundtrack was applied.

Visual samples at 4, 12 and 14.75 seconds show ongoing cooking action and a closer view of the board. They also reveal conspicuous geometry errors: cucumber rounds form an implausible stack near/on the knife before the final gathering motion. Generation and playback therefore passed, while perceptual video quality is mixed. Do not report that the longer result retained all the short clip's quality.

The same seed with a larger joint latent does not reproduce and then extend the short file's exact opening. This is a new single generation. The original action prompt was held fixed for the duration control; a dedicated fifteen-second scene was not authored. Cache state can differ despite matching settings, so the earlier short run's total time is not a fair direct speed comparison. This run used an RTX 5090 and does not establish a minimum VRAM requirement, twenty-second support, or broader hardware recommendations. Existing Director work remains on hold.

## Next decision

Evaluate this complete longer result before further generation. If extending tests, separate a better paced longer prompt from duration-only controls and preserve the verified v1.2 audio recipe; do not add speculative model downloads or declare audio quality from waveform statistics.

## Subsequent user assessment

The user explicitly reported: "오디오는 잘 나왔어. 네가 말한대로 오이 조각이 칼질해서 쌓이는게 이상하게 쌓이고 있는건 맞고. 그럼 이제 뭘 확인해보면 될까" This is positive human acceptance of this fifteen-second result's audio and confirmation of the visual geometry issue. It does not establish every prompt, duration, hardware configuration or sound type as validated. The earlier unverified listening statements describe the coding agent's own muted review and remain distinct from this later user assessment.

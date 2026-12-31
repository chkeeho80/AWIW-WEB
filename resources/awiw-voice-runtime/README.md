# AWIW Voice runtime

Local Python processes for speech and transcription. This is file-based inference,
not a real-time microphone or conversation service.

* Speech uses VoxCPM2 (`voxcpm` 2.0.3). A direction in English, sent in brackets
  before the line, says who speaks and how; with a 1-60 second reference recording it
  is that voice in a new manner. A reference with its exact transcript and no direction
  is followed closely. The model reads any other writing in the direction aloud, so
  `backend/voice-direction.mjs` puts it into English first and the worker refuses the
  rest. FFmpeg decodes a private mono 24 kHz WAV and leaves the source unchanged;
  a longer reference is refused rather than shortened.
* The app's own model is `models/tts/VoxCPM2`. Every other complete VoxCPM2 folder in a
  registered `tts` folder is a choice of its own (`voxcpm2:<folder>`), and a folder
  holding `lora_weights.safetensors` is a LoRA. A missing choice is never replaced.
* A loaded speech model serves the requests that follow it (`backend/voice-speaker.mjs`)
  and leaves about eight seconds after the last one, so the graphics memory is free
  for pictures and videos. Transcription and lyric timing are one process each.
* `resources/voice-presets` holds four recorded Korean/English voices that canvas cards
  made before can still name.
* Transcription uses the official Qwen3-ASR 0.6B Transformers backend, batch size
  one and SDPA, without vLLM or a forced aligner. The default model location is
  `runtimes/native/ComfyUI/models/asr/Qwen3-ASR-0.6B`.
* Whisper large-v3-turbo is an optional transcription choice using the same ASR
  environment. Its complete official snapshot belongs under
  `models/asr/whisper-large-v3-turbo`. The Qwen default is unchanged. Whisper
  uses the official Transformers pipeline, 30-second chunks and batch size one.
* Setup creates `runtimes/voice/voxcpm` or `runtimes/voice/asr`, each with its own
  pinned packages and a `.pth` link to an existing Comfy Python's Torch packages.
  The Comfy environment is not modified. Models are downloaded through Model Hub.
  `inspect().ttsModels` lists the speech models and `inspect().tts.loras` the LoRAs.
* CPU inference is supported as fallback; speed and usable memory depend on the
  machine. CUDA chooses BF16 where supported, otherwise FP16. No fixed VRAM or
  completion-time promises are made from one hardware test.

The Node adapter is `backend/voice-runtime.mjs`. `inspect()` only reads local
readiness information. `setup(kind)` is the explicit dependency installation
action. `synthesize` and `transcribe` use offline model loading only, never fetch
weights, and accept cancellation. A worker takes requests one JSON line at a
time on the model the first one loaded, and exits, releasing its GPU memory,
seconds after the last one.

Speech text is at most 3,000 characters and a direction at most 1,000. WAV output must be a new path, preserving existing assets.
Every newly generated TTS WAV passes through the same FFmpeg two-pass EBU
`loudnorm` path before it becomes the preview/save result: target -18 LUFS,
true peak -1 dBTP, loudness range 11 LU. This changes playback level only;
there is no denoiser or claim of improving the voice model. The original sample
rate, channel count and exact sample count are preserved. The result's
`audioProcessing` records targets, measured levels and the applied mode.
Exact silence is preserved. When EBU integrated loudness is undefined (for
example a clip shorter than its measurement window), the explicit fallback is
constant peak gain to -6 dBFS, capped at +36 dB, and is not advertised as
reaching the LUFS target. Input/reference audio and existing assets are never
modified. Processing is cancellable. Validated WAVs use atomic exclusive
publication where hardlinks are available, or exclusive copying on portable
volumes such as exFAT. The service exposes the result after publication completes.
Transcription input is a local file of at most 128 MiB and ten minutes. Bundled
FFmpeg prepares a private 16 kHz mono WAV; input files are unchanged. Longer
decoded audio is rejected instead of silently truncated. Temporary request and
decoded files are removed when the job finishes or fails.

Official references:

* <https://github.com/OpenBMB/VoxCPM>
* <https://huggingface.co/openbmb/VoxCPM2>
* <https://github.com/QwenLM/Qwen3-ASR>
* <https://huggingface.co/openai/whisper-large-v3-turbo>
* <https://ffmpeg.org/ffmpeg-filters.html#loudnorm>
* <https://huggingface.co/Qwen/Qwen3-ASR-0.6B/tree/5eb144179a02acc5e5ba31e748d22b0cf3e303b0>

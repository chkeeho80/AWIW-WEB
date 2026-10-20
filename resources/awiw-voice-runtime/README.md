# AWIW Voice runtime

One local Python process handles one speech or transcription request, then exits.
This is file-based inference, not a real-time microphone or conversation service.

* Default speech reuses Qwen3-TTS 1.7B CustomVoice and an existing isolated Radio
  environment when one is registered. Qwen3-TTS 0.6B CustomVoice uses the same
  environment with separate weights, preset speakers and no delivery instructions.
  A missing selected model is never replaced with another model.
* CosyVoice3 0.5B uses a local 3–30 second reference recording and its exact
  transcript, without a model-internal preset speaker or delivery instruction.
  Voice supplies four packaged Korean/English male/female recordings from
  `resources/voice-presets`; choosing one fills its verified transcript without
  running ASR. Users can still upload or select their own recording, which uses
  automatic reference transcription. The packaged source, license attribution,
  and immutable reference identity survive saved work and asset reuse.
  FFmpeg decodes
  a private mono 24 kHz WAV, leaving the source unchanged. Longer references are
  rejected rather than silently shortened. Language follows the written text.
* Transcription uses the official Qwen3-ASR 0.6B Transformers backend, batch size
  one and SDPA, without vLLM or a forced aligner. The default model location is
  `runtimes/native/ComfyUI/models/asr/Qwen3-ASR-0.6B`.
* Whisper large-v3-turbo is an optional transcription choice using the same ASR
  environment. Its complete official snapshot belongs under
  `models/asr/whisper-large-v3-turbo`. The Qwen default is unchanged. Whisper
  uses the official Transformers pipeline, 30-second chunks and batch size one.
* Setup creates `runtimes/voice/tts`, `runtimes/voice/asr`, or
  `runtimes/voice/cosyvoice3`. Each environment has
  its own pinned Qwen/Transformers packages and a `.pth` link to an existing
  Comfy Python's Torch packages. Existing Comfy and Radio environments are not
  modified. Models are downloaded separately through Model Hub.
  `setup('tts', {modelId})` selects the precise speech environment.
  `inspect().tts` remains the default; `inspect().ttsModels` lists all three
  models with independent model/runtime readiness and supported settings.
* CPU inference is supported as fallback; speed and usable memory depend on the
  machine. CUDA chooses BF16 where supported, otherwise FP16. No fixed VRAM or
  completion-time promises are made from one hardware test.

CosyVoice uses the official QwenAudio/CosyVoice source at
`074ca6dc9e80a2f424f1f74b48bdd7d3fea531cc` and Matcha-TTS submodule at
`dd9105b34bf2be2230f4aa1e4769fb586a3c824e`, installed under
`runtimes/voice/cosyvoice3-source`. Readiness requires a completed setup stamp,
both detached commits, inference source files and exact package versions.
The model's 14-file inference manifest is `cosy-model.json` (5,427,029,152 bytes).
Inventory checks its pinned layout and sizes, not a fabricated SHA verification.

The tested Windows compatibility recipe uses current managed Torch/Torchaudio
with SDPA, CPU ONNX Runtime 1.31, Whisper 20250625's log-mel extractor, and an
isolated Transformers 4.51.3. No vLLM, TensorRT, compiler, or separate Whisper
weights are used. The worker changes only WAV decoding to soundfile and skips
unused training objects from the official YAML. LLM/flow/HiFT weights and
inference parameters are preserved. Official `fp16=True` enables CUDA AMP while
the stored parameters remain FP32; CPU runs FP32. There is no dependency on a
development test directory.

The Node adapter is `backend/voice-runtime.mjs`. `inspect()` only reads local
readiness information. `setup(kind)` is the explicit dependency installation
action. `synthesize` and `transcribe` use offline model loading only, never fetch
weights, and accept cancellation. Workers release their GPU allocations on exit.

Speech text is at most 3,000 characters. Delivery instructions remain separate
from spoken text. WAV output must be a new path, preserving existing assets.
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

* <https://github.com/QwenLM/Qwen3-TTS>
* <https://github.com/QwenLM/Qwen3-ASR>
* <https://huggingface.co/openai/whisper-large-v3-turbo>
* <https://github.com/QwenAudio/CosyVoice>
* <https://huggingface.co/FunAudioLLM/Fun-CosyVoice3-0.5B-2512>
* <https://ffmpeg.org/ffmpeg-filters.html#loudnorm>
* <https://huggingface.co/Qwen/Qwen3-ASR-0.6B/tree/5eb144179a02acc5e5ba31e748d22b0cf3e303b0>

Run the standard-library contract checks with
`python resources/awiw-voice-runtime/test_contract.py`.

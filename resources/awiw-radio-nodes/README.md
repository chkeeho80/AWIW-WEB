# Optional AWIW Radio nodes

This independent native ComfyUI V3 extension adds `AWIWRadioSpeech` and
`AWIWRadioMix`. It does not change the existing AWIW node pack. Importing or
registering it does not import Qwen, load models, contact a service, or install
dependencies. Missing setup is shown as a model picker placeholder.

## Local setup

Copy this directory to your ComfyUI `custom_nodes` directory. Create the speech
environment with the **same Python 3.13 executable used by that ComfyUI
installation**, then link its existing GPU packages explicitly. For a
Comfy root named `C:\ComfyUI`, run these commands yourself when installing:

```powershell
& C:\ComfyUI\venv\Scripts\python.exe -m venv C:\ComfyUI\.awiw-radio\venv
Set-Content -LiteralPath C:\ComfyUI\.awiw-radio\venv\Lib\site-packages\awiw_comfy_runtime.pth -Value 'C:\ComfyUI\venv\Lib\site-packages' -Encoding utf8
& C:\ComfyUI\.awiw-radio\venv\Scripts\python.exe -m pip install -r C:\ComfyUI\custom_nodes\awiw-radio-nodes\requirements.txt
```

Do not install these requirements into the main ComfyUI environment: its
Transformers/Accelerate versions can differ. This pack uses SDPA; FlashAttention
is not required. The speech environment needs its own pinned Qwen, Transformers,
Accelerate, Hugging Face Hub and Python sox packages. Torch and torchaudio are
inherited, rather than replaced. A nested venv with `--system-site-packages`
would inherit the base interpreter's packages, not ComfyUI's parent venv, so the
explicit `.pth` is required. Creating that link before pip installation lets
pip reuse the existing torch/torchaudio; keep speech pins installed locally in
the new venv. For another Comfy root, use its paths; on
Linux the worker executable is `.awiw-radio/venv/bin/python`, and place the `.pth`
in that venv's `lib/python3.13/site-packages` with the parent Comfy site-packages
path as its one line.

Download the official complete
[Qwen3-TTS-12Hz-1.7B-CustomVoice snapshot](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice/tree/0c0e3051f131929182e2c023b9537f8b1c68adfe)
to `models/tts/Qwen3-TTS-12Hz-1.7B-CustomVoice`. The whole snapshot is about
4.52 GB, including its speech tokenizer. This is the 1.7B CustomVoice model,
which supports voice instructions; Base, VoiceDesign and 0.6B variants are not
accepted by this node. Nested directories in registered `tts` model roots are
supported. Each complete directory is identified by its relative path; duplicate
names in different roots are excluded because their identity is ambiguous.

Required files:

```text
config.json
generation_config.json
merges.txt
model.safetensors
preprocessor_config.json
tokenizer_config.json
vocab.json
speech_tokenizer/config.json
speech_tokenizer/configuration.json
speech_tokenizer/model.safetensors
speech_tokenizer/preprocessor_config.json
```

The picker checks architecture, complete configuration and weight file lengths
from safetensors metadata. It does not compute whole-file hashes. Partial files
and Git LFS pointer files do not appear. Model loading is local-only, with Hugging
Face/Transformers offline settings; generation never downloads missing weights.

The pinned implementation follows the
[official Qwen3-TTS package](https://pypi.org/project/qwen-tts/0.1.1/) API:
`Qwen3TTSModel.from_pretrained(local_path, local_files_only=True,
device_map=..., dtype=torch.bfloat16, attn_implementation='sdpa')`, followed by
one `generate_custom_voice` call for each spoken line.

## Node contracts

`AWIWRadioSpeech` inputs:

- `model`: complete relative model directory in the picker.
- `language`: `Korean` or `English`.
- `script_json`: an object with `cast` and `lines`, encoded as a JSON string.
- `seed`: integer from zero through 2^63-1.

```json
{
  "cast": [
    {"id": "narrator", "name": "Narrator", "speaker": "sohee", "instruct": "Warm and unhurried.", "role": "narrator"},
    {"id": "traveller", "name": "Traveller", "speaker": "aiden", "instruct": "A little surprised.", "role": "character"}
  ],
  "lines": [
    {"id": "line-1", "castId": "narrator", "text": "The station was quiet.", "pause": 0.35},
    {"id": "line-2", "castId": "traveller", "text": "Is anyone still here?", "pause": 0.5, "note": "The traveller looks through the doorway.", "instruct": "Ask quietly, then hesitate."}
  ]
}
```

Supported speakers: `vivian`, `serena`, `uncle_fu`, `dylan`, `eric`, `ryan`,
`aiden`, `ono_anna`, `sohee`. The script accepts 1–8 cast members, 1–60 lines,
1,000 characters per line and 12,000 dialogue characters total. Voice directions
are at most 500 characters. Cast/line IDs are unique, at most 80 characters, and
contain only ASCII letters, digits, underscores and hyphens. Every line refers
to an existing role. Pauses are finite seconds from zero to five, default 0.35.

Only each line's `text` is spoken. Optional `note` is a nonspoken scene note of
at most 500 characters. Optional line `instruct` is a delivery instruction of at
most 250 characters, combined after that cast member's `instruct` with a newline
(at most 751 characters together). Neither scene notes, display names nor role
labels are prepended to speech or delivery instructions. The node does not guess
which parts of a user's text are directions or silently remove them.

Optional cast `role` is `character` or `narrator`; an omitted role keeps the old
contract and is treated as a character by the Composer. A narrator's actual
spoken narration belongs in their lines' `text`. Scene notes remain silent even
when assigned to a narrator. Existing scripts without these optional fields
remain unchanged. Direct node JSON remains limited to 64,000 characters.

The Composer archives roles, notes and delivery instructions in its generation
recipe, and omits notes/roles from the speech node JSON. A note-only edit therefore
does not change speech inputs. When updating this package, copy the revised
`contract.py` and `worker.py` into the installed package and restart ComfyUI;
model files and speech-environment dependencies do not need reinstalling.

Output is standard `AUDIO`: CPU float32 waveform `[1, 1, samples]`, 24 kHz mono,
at most 600 seconds including pauses. One model loads once for the entire drama.
After successful input/model validation and before GPU speech work, the node
unloads cached Comfy models and clears its reusable CUDA cache so the isolated
worker can allocate memory. This may require reloading those models for later
image/music work. CPU speech does not request that GPU cache release.
All dialogue must finish successfully before output is accepted; invalid or
over-limit output fails instead of silently saving cut-off speech. Token limits
use the codec's approximate 12.5 frames/second rate; they do not guarantee exact
speech length or pronunciation. Seed fixes the worker RNGs, but identical
results across devices/package builds are not guaranteed.

ComfyUI polls its interruption flag while the child loads/speaks. Cancellation
terminates only that child and deletes that job's unique temporary directory.
Worker exit releases its own speech model and CUDA allocations; this does not
reset other applications' GPU allocations or the graphics driver.

`AWIWRadioMix` inputs are `audio` (speech), `background` (`AUDIO`), `volume_db`
(-60 to zero, default -18), and `loop` (default true). Output keeps speech length,
rate and mono/stereo channel count. The background is resampled on CPU, converted
to those channels, looped or zero-padded if short, and trimmed if long. If the mix
would clip, a single gain reduction preserves its relative dynamics. This is a
music bed mixer, not automatic ducking or an SFX editor.

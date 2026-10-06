# Prompt Generator: ComfyUI 0.38 integration

## Applied behavior

The existing AWIW Prompt Generator uses the installed native `TextGenerate`
contract to separate system instructions and user text. Its public inputs,
widget order, single `prompt` output, loader cache, Direct mode, and Ollama path
remain compatible. This is an update to the existing canvas node.

ComfyUI introduced the native system input and separate thinking output in
[0.38.0, PR 16442](https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.38.0).
The integration checks actual node capabilities rather than comparing version
strings.

Role separation requires all of the following:

- Native `TextGenerate` exposes a STRING `system_prompt` input.
- The model's chat template is enabled.
- The file's tensor header identifies a supported encoder/type pair:
  Qwen3-VL 4B / `krea2`, Gemma4 / `stable_diffusion`, or Gemma3 12B / `ltxv`.
- Neither input starts with a raw Qwen/Gemma chat marker.

Custom instructions and user text retain their original whitespace on this
path. Only the built-in enhancer's obsolete trailing `User's Input:` separator
is omitted. Older core nodes, unverified model combinations, raw chat prompts,
and template OFF retain the existing combined input.

When native output 1 is STRING `thinking`, it is passed to the internal finalizer
to record whether reasoning was excluded. It never becomes part of the public
prompt or saved workflow text. The appended input is optional, so existing
finalizer calls remain valid. `Remove inline reasoning` controls only complete
inline `<think>` / `<thinking>` blocks left in the answer. Turning it off does
not reattach the native thinking channel. An empty answer retains the existing
user-prompt fallback.

## Verification

- 129 related Node tests passed, including the production pack installer and
  native workflow recipes. The Prompt Generator wrapper runs 21 Python
  behavioral checks for roles, raw/legacy paths, encoder/type gating, output
  routing, optional-input compatibility, cleanup, and Direct/Ollama bypass.
- A CPU check against the installed native `TextGenerate` implementation
  confirmed actual capability detection, Qwen tensor-header detection, native
  GraphBuilder role inputs, and separate reasoning finalization with inline
  removal disabled. This check uses a controlled CLIP result without loading
  model weights; it verifies integration, not model quality.
- Actual GPU runs with `gemma4_e4b_it_fp8_scaled.safetensors` produced the requested
  yellow ceramic vase / wooden table prompt with Thinking OFF and ON.
  `qwen3vl_4b_bf16.safetensors` produced a matching prompt with Thinking ON.
  These short runs returned no separate reasoning; its nonempty handling was
  verified by the native CPU check and behavioral tests.
- The Qwen Thinking OFF run returned a refusal for the benign test request.
  A comparison using the old combined input returned self-review prose mixed
  with the answer. These observations show model/settings sensitivity; they do
  not establish a quality benchmark or reliable behavior for every model.
  The implementation does not silently change users' models or thinking setting.
- The actual frontend panel was checked at its 430 px node width. The clarified
  label and explanatory note fit the existing layout.
- Pack 0.1.6 / contract 14 was installed through the managed updater. All 152
  installed bundle files matched their hashes. All 13 private prompt files and
  Model Studio presets were unchanged; 22 native AWIW nodes loaded successfully.
- Only ComfyUI was restarted with the existing MyComfyUI preset after checking
  the queue was empty. The original browser canvas and draft were not refreshed.

## Evidence

Local verification artifacts live under `.development/legacy/tmp/` and are not distributed:

- `prompt-generator-038-native-cpu-proof.json`
- `prompt-generator-038-gemma-generation-proof.json`
- `prompt-generator-038-generation-proof.json`
- `prompt-generator-038-qwen-comparison.json`
- `prompt-generator-038-live-proof.json`
- `prompt-generator-038-ui.png`

The managed updater retained the previous installed tree under
`C:\ComfyUI\.awiw-node-backups\2026-10-02T11-01-29-685Z-4f9dffa2-e02c-4336-932d-9faafeb81e78`.

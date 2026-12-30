# AWIW ACE-Step 1.5 repaint bridge

Profile: `ryan-52daf666-official-splice-ca1e85fe-v1`.

This is a community ComfyUI integration of existing ACE-Step capabilities, using
the existing ACE 1.5 Turbo all-in-one checkpoint, VAE and text encoder. It is not
an official single-package ACE runtime, a new music model or a new masking method.

- RyanOnTheInside commit `52daf666925e5c17b21704418ce30a0de3a462a2` supplies
  the unchanged native edit guider and task tokenizer patches. Only its five
  required Python modules are bundled, without the physics/game/visualizer pack.
- ACE-Step 1.5 commit `ca1e85fe9430179831e6bc6be790c332190a3866` supplies the
  byte-identical `apply_repaint_waveform_splice` source and MIT license.
- `provenance.json` records upstream URLs, revisions, sizes and hashes. Both
  original licenses and Ryan's original README are retained in `vendor/`.

`AWIWACEStep15RepaintTextEncode` selects the existing repaint instruction and
disables LM audio-code generation, following the official source-conditioned
repaint path. This overrides one metadata flag after the pinned community task
tokenizer runs; it does not change the normal text-to-music tokenizer path.

`AWIWACEStep15EditBridge` exposes the existing native edit guider for a selected
interval and optional right-side extension. Source context and the trained
silence tensor define the model input. No new sampler or latent mask is authored
by AWIW. The native 25 Hz latent grid means timing is quantized to 40 ms. The
supported edit window is at most 90 seconds; song completion is not guaranteed.
The pinned upstream guider creates its working noise with `torch.randn_like`.
The requested seed remains in provenance, but identical-seed output
reproducibility is not established for this community edit path.

`AWIWACEStep15SpliceAudio` calls the unchanged official waveform splice after
decode. This initial profile fixes crossfade to zero: original decoded PCM
outside the edit is preserved exactly at the output sample rate. Generated samples beyond the source ending
are kept. No loudness normalization, artificial fade-out, repeat or silence
padding is applied. Original audio is resampled only when its rate differs from
the generated audio. Generated output is trimmed to target duration; a native
grid shortfall of at most 40 ms is retained as actual duration, not fabricated.

Dependencies are existing ComfyUI/PyTorch/torchaudio/numpy plus `loguru==0.7.3`.
The official 3,841,215-byte `silence_latent.pt` is internal calibration data under
this pack's `data/` directory, outside registered model asset roots. The installer
validates its pinned SHA256. Runtime
execution refuses a missing component instead of starting a hidden download.
There is no additional full model download. Installing or importing this package
does not queue inference. The pinned upstream 1-D compatibility patches are
loaded only when an edit node executes.

## Node contracts

All nodes include the profile marker above in their Comfy description. The
application checks this marker plus exact input/output types before advertising
the feature as ready. Each schema read rechecks the bundled calibration's exact
size/hash and required imports; incomplete dependencies remove the marker and
report an unavailable reason. Execution checks these prerequisites again even
when a client cached an earlier schema. `AWIWACEStep15EditBridge` returns `GUIDER, LATENT`; feed both
to the existing `SamplerCustomAdvanced`. Decode its output and send it, the
original audio, interval and explicit target duration to the splice node before
the existing audio writer.

Install with `node backend/comfy-ace-edit-install.mjs --comfy-root <ComfyUI folder>`
from the AWIW folder; the ComfyUI that AWIW sets up already has it. Installing the code and dependency requires a normal Comfy
restart before these three nodes appear. Existing generation settings and models
are not rewritten.

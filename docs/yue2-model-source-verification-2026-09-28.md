# YuE2 native Comfy checkpoint verification

Source metadata verified on 2026-09-28. After separate explicit user authorization to download the model and test a short song, the official INT8 checkpoint was downloaded and verified using the existing Model Hub transfer service.

## Sources and immutable identity

- [Comfy-Org YuE2 model card](https://huggingface.co/Comfy-Org/YuE2): repackaged files for ComfyUI; upstream model [m-a-p/YuE2-3B](https://huggingface.co/m-a-p/YuE2-3B).
- [Hugging Face metadata API](https://huggingface.co/api/models/Comfy-Org/YuE2/revision/2f76ca75e6ee094169de899cc7fc99d6887e2196?blobs=true): revision `2f76ca75e6ee094169de899cc7fc99d6887e2196`, ungated, repository license `cc-by-nc-4.0`. Both the current-revision response and the pinned-revision response were checked.
- [Official text-to-music workflow](https://github.com/Comfy-Org/workflow_templates/blob/main/templates/audio_yue2_text2music.json): the default is `yue2_3b_int8_convrot.safetensors`, loaded by `CheckpointLoaderSimple`. The checkpoint supplies model, CLIP and VAE outputs for native YuE2 nodes, sampling and audio decoding. This flow does not load the separate SheetSage2 audio encoder used for other workflows.

| File under `models/checkpoints` | Bytes | GiB | SHA256 |
| --- | ---: | ---: | --- |
| `yue2_3b_int8_convrot.safetensors` | 3,960,938,800 | 3.69 | `96fe199377309001ed8cd26a944baeee8cc31a20ba7c36d1d3c0a7e1f4149db6` |
| `yue2_3b_bf16.safetensors` | 7,799,983,228 | 7.26 | `33765adbf9813c9a50318218760b2fd819a319862460a04884607581961c6fee` |

The catalog pins both files to that repository revision. Only one variant is required; their sizes should not be summed for preparation. These are model-file storage sizes, not RAM or VRAM requirements. The distribution is marked CC BY-NC 4.0, which is also visible in the bundle summary and variant notes.

## Local availability and limits

Before preparation, `C:\ComfyUI\models\checkpoints` contained only its placeholder. `C:\ComfyUI\extra_model_paths.yaml` maps the additional checkpoint directory to `D:\models\checkpoints`; a filename-only enumeration scoped to these two checkpoint folders found no YuE-named model file. Renamed files elsewhere were not searched or hashed.

After authorization, the registered `ComfyUI` environment and its saved `MyComfyUI` launch preset were read without modifying production state. The existing Hub service reviewed the official immutable source and downloaded INT8 to `C:\ComfyUI\models\checkpoints\yue2_3b_int8_convrot.safetensors`, verified its full byte count and SHA256, and completed without overwriting an existing file. Download state was isolated under `.development/legacy/tmp/music-download-data`, with `review.json`, `result.json`, and `published.json` recording the source, destination and verified identity. Job `job_b1d37c5b-0468-4257-959c-5df8634f0462` finished at `2026-09-27T18:34:28.165Z` (2026-09-28 KST). The running ComfyUI's `GET /object_info/CheckpointLoaderSimple` then listed the exact INT8 checkpoint filename without a restart.

The official template uses native YuE2 nodes and requires a sufficiently current ComfyUI installation. The local `C:\ComfyUI\comfy_extras\nodes_yue2.py` contains `YuE2GenerateABC`, `YuE2GenerateMusic`, and `EmptyYuE2LatentAudio`; this source check alone does not prove a running server has loaded them. No custom-node package is part of this bundle. The maximum duration is an upper bound; the resulting song can finish earlier. Real generation quality, latency and memory use are separate runtime verification work and are not established by this model-source check. Music-cover inputs and SheetSage2 preparation are outside this initial text-to-music bundle.

## Catalog verification

`node --test tests/comfy-model-hub-catalog.test.mjs tests/comfy-model-hub-yue2.test.mjs tests/comfy-model-hub-hf.test.mjs tests/comfy-model-hub.test.mjs`: 29 passed. The YuE2 review checks exercise the real Model Hub service with mocked official metadata and verify canonical checkpoint destinations and byte counts without creating download jobs or model files.

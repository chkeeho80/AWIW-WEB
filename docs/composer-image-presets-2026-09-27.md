> 외부 저장소의 로컬 조사 근거: 이 문서의 다른 저장소를 가리키는 절대 경로는 조사 당시 개발 PC에서 확인한 소스 위치입니다. AWIW-WEB 배포본에 포함되거나 다른 PC에서 열리는 링크가 아니며, 현재 웹앱의 동작 검증을 대신하지 않습니다.

# Composer Image preset evidence — 2026-09-27

Composer Image now exposes nine recipes. The existing Krea2 Turbo, Qwen Image 2.1, SD 1.5 and SDXL / Pony / Illustrious recipes remain unchanged. Five additional text-to-image recipes use the already supported Model Studio bundles and the installed official ComfyUI blueprint settings below.

The inspected installation is `C:\ComfyUI`, upstream `https://github.com/comfyanonymous/ComfyUI.git`, commit `73c9bad4d21e7addbe1d13bc92eee0f1431b017d`. These are the executable blueprint nodes, rather than suggested values from model names or general documentation.

| Recipe | Model Studio bundle / encoder type | Steps / CFG / sampler / scheduler | Additional model settings | Negative conditioning |
| --- | --- | --- | --- | --- |
| FLUX.1 Dev | `builtin:flux1-dev`; CLIP-L + T5XXL, dual `flux`; AE VAE | 20 / 1 / `euler` / `simple` | No extra modifier in the inspected blueprint | Zeroed |
| Qwen Image | `builtin:qwen-image`; Qwen2.5-VL 7B, `qwen_image`; Qwen Image VAE | 20 / 4 / `euler` / `simple` | `ModelSamplingAuraFlow`, shift **3.1**; original non-Lightning branch | Encoded user negative prompt |
| Anima Base v1.0 | `builtin:anima-base-v1`; Qwen3 0.6B base, `stable_diffusion`; Qwen Image VAE | 30 / 4 / `er_sde` / `simple` | No extra modifier | Encoded user negative prompt |
| Z-Image Base | `builtin:z-image-base`; Qwen3 4B, `lumina2`; AE VAE | 25 / 4 / `res_multistep` / `simple` | `ModelSamplingAuraFlow`, shift **3** | Encoded user negative prompt |
| Z-Image Turbo | `builtin:z-image-turbo`; Qwen3 4B, `lumina2`; AE VAE | 8 / 1 / `res_multistep` / `simple` | `ModelSamplingAuraFlow`, shift **3** | Zeroed |

All five start at 1024 × 1024, denoise 1, batch size 1. The Qwen blueprint itself uses 1328 × 1328; Composer uses 1024 × 1024 to fit its existing 64-pixel resolution grid and accepts the other supported sizes. The native Empty Latent Studio remains in sampler-auto mode, which supplies the canonical empty latent for the core sampler's model-aware adjustment. Flux uses the existing immutable official sampler preset. Qwen, Anima and Z use explicit custom sampler snapshots because the native sampler library has no corresponding verified preset IDs.

## Exact blueprint sources

- [Text to Image (Flux.1 Dev).json](<C:/ComfyUI/blueprints/Text to Image (Flux.1 Dev).json>) — `DualCLIPLoader`, `ConditioningZeroOut`, `KSampler` and the model/VAE loaders in the subgraph.
- [Text to Image (Qwen-Image).json](<C:/ComfyUI/blueprints/Text to Image (Qwen-Image).json>) — `ModelSamplingAuraFlow` and `KSampler`; trace the false/non-Lightning `ComfySwitchNode` inputs to `PrimitiveInt` 20 and `PrimitiveFloat` 4, rather than taking the Lightning 8 / 1 branch.
- [Text to Image (Anima Base 1.0).json](<C:/ComfyUI/blueprints/Text to Image (Anima Base 1.0).json>) — `CLIPLoader` uses `stable_diffusion`; `KSampler` uses 30 / 4 / `er_sde` / `simple`.
- [Text to Image (Z-Image-Base).json](<C:/ComfyUI/blueprints/Text to Image (Z-Image-Base).json>) — `ModelSamplingAuraFlow` shift 3 and `KSampler` 25 / 4 / `res_multistep` / `simple`. The recipe follows the actual sampler widgets, not the different illustrative range in the note.
- [Text to Image (Z-Image-Turbo).json](<C:/ComfyUI/blueprints/Text to Image (Z-Image-Turbo).json>) — shift 3, `ConditioningZeroOut`, `KSampler` 8 / 1 / `res_multistep` / `simple`.

The recipe catalog exposes equivalent GitHub links pinned to the commit above so these sources remain inspectable outside this machine. Model filenames and encoder choices come from `resources/awiw-comfy-nodes/features/ModelStudio/__init__.py` and the live Model Studio inventory, not hardcoded download paths.

## Graph and availability behavior

Model modifiers run after the LoRA stack and before Sampler Studio. When Image Refiner is selected, its model input receives the same modified model. The initial decoded Image Preview remains before optional Image Refiner and Upscale Studio; Generation Archive receives the final selected output and the original prompt encoder text. No additional final preview is added.

Native canvas recipes retain their wireless links, with explicit MODEL links where a core model modifier is necessary. Composer's headless compiler carries those explicit links into the native wireless resolver, then materializes one fully connected API prompt and matching editable graph. The core modifier is traversable in Generation Archive's generic upstream model search and is not classified as a sampling stage.

Missing or ambiguous bundle components block the affected recipe. Flux requires both resolved encoders. An unavailable `er_sde` or `res_multistep` sampler disables the recipes needing it. A missing `ModelSamplingAuraFlow` node disables original Qwen and Z recipes only; existing basic recipes and Flux/Anima remain available. These checks use the connected runtime's actual schemas and native catalog.

## Validation scope

- Recipe/compiler/service tests cover nine recipes, both V3 and legacy combo schemas, explicit-link round trips, modifier placement, missing dependencies, dual encoders, optional processing and archive lineage.
- Read-only compilation against live `http://127.0.0.1:8188/object_info` and `/anythingwhatiwant/model-studio` succeeded for all five new recipes and existing Krea2. Each resulting editable graph re-normalized to the exact same API prompt. Qwen Image 2.1 correctly remained unavailable because its files were missing; checkpoint recipes require an explicit compatible checkpoint choice.
- No GPU generation was submitted. Output quality, memory use and generation time have not been measured for these newly exposed recipes.
- No files under `C:\ComfyUI` were changed, and no models were installed. Composer can submit these graphs using the already available nodes. The bundled recipe file and its manifest digest are updated for later native-pack installation; the running canvas's own template menu still uses its currently installed copy until a deliberate pack update and canvas reload.

Video, image editing, Lightning branches, Flux Schnell, Flux2 Klein, Chroma and Ideogram4 are outside this expansion. A loader profile by itself is insufficient evidence for an execution recipe.

# AWIW 생성 노드 6종 읽기 전용 감사

대상: `C:\GitHub\Anythingwhatiwant`. 2026-09-25 현재 소스의 `docs/DEVELOPMENT_CONTRACT.md`를 먼저 읽고, canonical `nodes/` V3 스키마·`features/` 실행부·`web/` 상태·기존 테스트를 교차 확인했다. 제품 파일, 사용자 프리셋, Comfy 실행 환경은 변경하지 않았다. 조사 문서와 격리된 검증 로그만 AWIW-WEB에 추가했다.

## 핵심 판단

이 팩에는 모델 로딩 → 선택적 LoRA → 빈 latent → 단일 KSampler → VAE decode를 구성하는 실제 실행 부품이 있다. 그러나 **Model Studio의 모델별 bundle recommendation을 바로 모델별 완성 workflow template으로 취급하면 안 된다.** Bundle은 모델/encoder/VAE 파일과 loader mode를 정한다. 추가 conditioning, model sampling patch, sigma schedule, dual-model sampling 구조까지 결정하는 workflow recipe는 별개다.

특히 Model Studio는 10개 내장 bundle profile이 있지만 Sampler Studio의 내장 자동 recipe는 SD1.5, Flux.1 dev, Flux.1 schnell, Krea2 Turbo의 네 가지다. 나머지 모델도 수동 설정으로 KSampler를 호출할 수 있다는 것과 그 모델의 올바른 기본 그래프가 마련되었다는 것은 다르다. `features/ModelStudio/__init__.py:121`, `features/SamplerStudio/__init__.py:44`, `features/SamplerStudio/__init__.py:1112`.

## 1. Model Studio

- Public type: `Anythingwhatiwant_ModelStudio`. 생성 카테고리 `Anythingwhatiwant/Model`. 출력 순서가 계약이다: **0 model(MODEL), 1 clip(CLIP), 2 vae(VAE), 3 unconditional_model(MODEL, 표시 secondary model)**. `nodes/model_studio.py:49`, `nodes/model_studio.py:236`.
- 실행 입력은 모두 socketless native widget이다. `preset_id`, `preset_name` 외에 source_kind, checkpoint_name, diffusion_name, secondary_diffusion_name, weight_dtype, clip_mode, clip_name1/2, clip_type, clip_device, vae_mode, vae_name, context_channel, custom_channel이 저장된다. API prompt generator는 preset ID만 전달하는 방식이 아니라 구체 값을 함께 채워야 한다. `nodes/model_studio.py:53`, `nodes/model_studio.py:108`.
- checkpoint는 `CheckpointLoaderSimple`; diffusion은 `UNETLoader`. checkpoint의 embedded CLIP/VAE 또는 외부 교체를 지원한다. diffusion에서는 embedded CLIP/VAE가 금지된다. external encoder는 `CLIPLoader` 또는 `DualCLIPLoader`, VAE는 `VAELoader`로 로드한다. 해당 Comfy 런타임의 type/device/dtype choices를 조회한다. `features/ModelStudio/__init__.py:512`, `features/ModelStudio/__init__.py:739`, `features/ModelStudio/__init__.py:1135`.
- 별도 secondary 모델이 없으면 출력 3은 primary model을 그대로 반환한다. Ideogram4의 정확한 공식 파일명은 별도 secondary 모델을 요구하며, 실제 두 UNET 로딩도 구현되어 있다. **Sampler Studio에는 secondary model 입력이 없으므로 이 부품들만 연결해 Ideogram4 공식 dual-model 경로를 완성할 수 없다.** `features/ModelStudio/__init__.py:457`, `features/ModelStudio/__init__.py:1162`, `features/ModelStudio/__init__.py:1206`, `nodes/sampler_studio.py:92`.
- 내장 profiles: Generic Checkpoint, Krea2, Chroma, Flux.1 Dev, Flux.2 Klein 9B, Anima Base v1.0, Z-Image Base, Z-Image Turbo, Qwen Image, Ideogram4. 각 component의 filename 후보를 `missing / ambiguous / ready`로 계산하고 모두 단일 해석일 때만 suggested_settings를 제공한다. 여기의 ready는 파일 후보 해석 상태이며 GPU 생성 성공이나 tensor compatibility 검증 결과가 아니다. `features/ModelStudio/__init__.py:121`, `features/ModelStudio/__init__.py:835`.
- 저장 schema는 최대 4 encoders와 triple/quadruple 모드를 보관할 수 있으나, 현행 public node에는 encoder1/2만 있고 실행부가 triple/quadruple을 명시적으로 거절한다. `features/ModelStudio/__init__.py:488`, `features/ModelStudio/__init__.py:904`, `features/ModelStudio/__init__.py:1136`.
- 프런트 preset 적용은 모든 구체 설정을 native widgets에 복사하며 ready가 아닌 선택을 거절한다. 복원 시 삭제된 preset ID도 보존한다. backend validation/execution은 live preset 내용을 다시 조회하지 않는다. 따라서 저장된 실행값은 library edit/delete에 종속되지 않는 구조다. `web/ModelStudio/model_studio.js:365`, `web/ModelStudio/model_studio.js:425`, `web/ModelStudio/model_studio.js:1093`, `nodes/model_studio.py:248`.
- 실행 후 context는 schema_version 2, source/source_key, secondary source, encoder/VAE identity, channel, family/profile hint, preset provenance를 UI로 돌려준다. MODEL/CLIP/VAE 자체를 대체하는 실행 소켓이 아니다. `features/ModelStudio/__init__.py:1278`.

### 확인된 결함: 비활성 checkpoint 값으로 잘못된 diffusion provenance

`source_kind=diffusion`, `checkpoint_name=old-checkpoint.safetensors`, `diffusion_name=flux1-dev.safetensors`를 함께 보관하면 로더는 diffusion_name으로 로드하지만 context는 아래처럼 나온다.

```json
{
  "selected_kind": "diffusion",
  "selected_diffusion": "flux1-dev.safetensors",
  "reported_source": "old-checkpoint.safetensors",
  "reported_source_key": "diffusion_model:old-checkpoint.safetensors"
}
```

현재 source 선택이 `checkpoint_name or diffusion_name`이고 비활성 값을 정규화에서 지우지 않기 때문이다. `_normalize_bundle` → `_build_model_studio_context` 순수 함수 호출로 재현했으며 모델 로딩은 하지 않았다. 프런트 overview는 source_kind로 정확히 분기한다. 생성 결과의 metadata→workflow 복원이나 공통 모델 context를 사용하기 전에 고칠 실제 오류다. `features/ModelStudio/__init__.py:478`, `features/ModelStudio/__init__.py:1135`, `features/ModelStudio/__init__.py:1300`, `features/ModelStudio/__init__.py:1310`, `web/ModelStudio/model_studio.js:922`. 기존 정확한 context 테스트는 diffusion 시 checkpoint_name을 명시적으로 빈 문자열로 주므로 이 경우를 덮지 않는다: `tests/test_model_studio_behavior.py:736`.

## 2. LoRA Studio

- Public type `Anythingwhatiwant_LoRAStudio`. 필수 MODEL/CLIP 입력 → **0 model, 1 clip, 2 lora_prompt STRING**. 로컬 fallback lora_name + strength_model/clip, 구체 `lora_stack_json`, trigger_mode(all/selected/none)를 저장한다. `nodes/lora_studio.py:29`, `nodes/lora_studio.py:79`.
- stack version 1에는 순서대로 name, enabled, strength_model/clip, trigger_text, selected_triggers가 있다. frontend row ID도 normalization/serialization을 거치지만 backend 실행은 위 필드로 정규화한다. 최대 128행/2 MiB. 명시적 `{"version":1,"rows":[]}`는 정확한 passthrough이며, 빈/잘못된 문서는 구형 단일 LoRA 값으로 fallback한다. `features/LoRAStudio/__init__.py:33`, `features/LoRAStudio/__init__.py:185`, `web/LoRAStudio/lora_studio.js:911`.
- 활성 행 중 model/clip 강도가 동시에 0인 행을 제외하고 순서대로 `load_lora_for_models`에 적용한다. 경로별 파일/metadata 캐시를 재사용하고 현재 스택에 없는 경로를 제거한다. trigger 단어를 중복 제거하고 활성 LoRA tags를 순서대로 붙여 lora_prompt로 반환한다. 모델군 호환성은 실행부에서 baseModel로 별도 검사하지 않고 Comfy 로더 동작에 맡긴다. `features/LoRAStudio/__init__.py:1312`, `features/LoRAStudio/__init__.py:1345`, `features/LoRAStudio/__init__.py:1378`, `features/LoRAStudio/__init__.py:1407`.
- 프런트 편집은 lora_stack_json을 실행의 구체 상태로 기록하고 단일 fallback 위젯도 mirror한다. 자산 handoff와 family 필터는 선택 편의 기능이며 stack 실행값과 별개다. 유일한 모델/clip 공급자 자동 선택 및 수동 exact-source 선택은 공유 무선 계층을 사용한다. `web/LoRAStudio/lora_studio.js:1396`, `web/LoRAStudio/lora_studio.js:1402`, `web/LoRAStudio/lora_studio.js:2569`.
- workflow 생성 시 빈 선택적 LoRA Studio를 넣어도 passthrough가 가능하다. 적용한 MODEL뿐 아니라 수정된 CLIP도 Prompt Encoder 쪽으로 보내야 adapter의 text-encoder 효과가 유지된다. LoRA 이름/강도만 알아도 stack을 만들 수 있지만 trigger words/선택은 별도 metadata가 있어야 동일하게 채울 수 있다.

## 3. Resolution Studio

- Public type `Anythingwhatiwant_ResolutionStudio`. optional IMAGE 입력 → **0 width INT, 1 height INT, 2 resized_image IMAGE**. 저장 입력: mode, preset, custom_width/height, alignment, swapped, aspect_ratio, draft_name, output_scale(base/2x/3x/4x), resize_policy, resize_fit. `nodes/resolution_studio.py:104`.
- canonical V3는 preset 이름 대신 **serialized custom_width/height**를 실행에 사용한다. swapped 후 scale을 적용하며 preset library를 읽어 실행값을 바꾸지 않는다. alignment/aspect_ratio는 builder 입력이고 backend는 저장된 exact dimensions를 다시 grid 정렬하지 않는다. `nodes/resolution_studio.py:210`, `features/ResolutionStudio/__init__.py:771`, `features/ResolutionStudio/__init__.py:981`.
- optional image가 있으면 resize/crop하고, 없으면 resized_image는 비어 있다. 이미지 리사이즈는 interpolation 기능이며 모델 기반 upscale이 아니다. 크기 출력은 최대 65536이지만 Empty Latent 최대는 16384이므로 생성 template에서 노드별 범위를 함께 확인해야 한다. `features/ResolutionStudio/__init__.py:96`, `features/ResolutionStudio/__init__.py:801`, `features/EmptyLatentStudio/__init__.py:29`.
- preset 선택은 native width/height 등에 구체 값을 복사한다. PRESET의 미저장 편집 draft는 runtime WeakMap 상태이며 remount 시 폐기한다. CUSTOM은 즉시 native 실행 위젯에 저장된다. `web/ResolutionStudio/resolution_studio.js:543`, `web/ResolutionStudio/resolution_studio.js:644`, `web/ResolutionStudio/resolution_studio.js:1140`.
- 문서 차이: docs는 독립 builder draft가 preset 선택·reload·탭 왕복에도 보존된다고 설명하지만 현행 프런트는 preset 선택 시 editor를 재설정하고, remount 시 미저장 PRESET draft를 폐기한다. 기존 테스트도 이 폐기를 기대한다. 문서를 신규 integration spec으로 그대로 복사하면 안 된다. `docs/nodes/resolution_studio.md:21`, `docs/nodes/resolution_studio.md:32`, `web/ResolutionStudio/resolution_studio.js:658`, `tests/test_resolution_v3_panel_features_frontend.mjs:562`.

## 4. Empty Latent Studio

- Public type `Anythingwhatiwant_EmptyLatentStudio`. 저장 입력 mode(sampler_auto/manual), family, manual_width/height, batch_size; optional width/height INT 실제 소켓 → **0 latent LATENT**. 스키마에 MODEL 입력은 없다. `nodes/empty_latent_studio.py:56`.
- AUTO는 항상 일반 4-channel /8 latent를 만든다. 모델을 이 노드가 감지하는 것이 아니라 Sampler Studio가 `comfy.sample.fix_empty_latent_channels(model, ...)`를 호출하여 채널/공간/시간 포맷을 적응시킨다. `features/EmptyLatentStudio/__init__.py:105`, `features/EmptyLatentStudio/__init__.py:270`, `features/SamplerStudio/__init__.py:1128`.
- Manual shape 목록: Standard SD 4ch /8, SD3/Flux1 16ch /8, Flux2 128ch /16, Krea2/Qwen/Wan **image** 16ch/T1 /8, Hunyuan image 64ch /32, RGB pixel 3ch /1. 16..16384 px, batch 1..4096; Hunyuan 최소64. 공간 크기는 정수 나눗셈으로 내림되므로 홀수/비정렬 해상도의 결과는 요청치와 다를 수 있다. 비디오/오디오/3D, Stable Cascade 2-latent, layered Qwen graph를 제공하지 않는다. `features/EmptyLatentStudio/__init__.py:29`, `features/EmptyLatentStudio/__init__.py:42`, `features/EmptyLatentStudio/__init__.py:60`.
- 현행 frontend는 공용 wireless provider choices로 source를 찾고 width/height 선택을 저장한다. 큐 링크가 실제 backend optional 입력에 들어가며 native manual 값은 fallback이다. 여러 후보는 선택 필요 상태로 표시한다. `web/EmptyLatentStudio/empty_latent_studio.js:193`, `web/EmptyLatentStudio/empty_latent_studio.js:210`, `web/EmptyLatentStudio/empty_latent_studio.js:475`.
- 문서 차이: docs의 WIRELESS toggle, 숨은 synced_width/height, BIND/CLEAR, headless가 마지막 동기화 수치를 사용한다는 설명은 이전 방식이다. 현행 canonical V3에는 그 sync 입력들이 없다. feature helper에는 legacy-compatible 인자가 남아 있으나 V3 schema/프런트 계약과 혼동하면 안 된다. `docs/nodes/empty_latent_studio.md:35`, `docs/nodes/empty_latent_studio.md:55`, `nodes/empty_latent_studio.py:56`, `web/EmptyLatentStudio/empty_latent_studio.js:525`.

## 5. Sampler Studio

- Public type `Anythingwhatiwant_SamplerStudio`. 필수 MODEL, positive/negative CONDITIONING, latent_image LATENT + optional seed INT → **0 latent**. 구체 입력: seed_value, mode(auto/preset/custom), preset ID/name, steps, cfg, sampler_name, scheduler, denoise, preview_enabled. `nodes/sampler_studio.py:92`.
- 실제 샘플링은 `comfy.sample.sample` 단일 MODEL basic KSampler 경로다. noise mask/batch index는 전달하지만 start_step/last_step은 None, force_full_denoise는 False, 별도 sigma tensor·guider·secondary model 입력은 없다. 따라서 그런 graph shape를 요구하는 모델별 preset은 수치만 바꾸는 것으로 만들 수 없다. `features/SamplerStudio/__init__.py:1112`.
- AUTO 판단 순서: source binding → exact filename → runtime model_config class family → native custom 숫자 fallback. 내장 exact recipe: SD1.5(20/8/euler/normal), Flux dev(20/1/euler/simple), Flux schnell(4/1/euler/simple), Krea2 Turbo(8/1/euler/simple, exact filename 전용). 모두 denoise1. `features/SamplerStudio/__init__.py:44`, `features/SamplerStudio/__init__.py:958`.
- PRESET은 frontend가 선택 recipe를 native widgets에 복사하고 V3 runtime은 그 concrete 값으로 실행한다. CUSTOM도 그대로 실행한다. **AUTO는 매 실행 현재 library/bindings를 조회하며 fingerprint에 library revision을 넣는다.** 같은 saved workflow라도 AUTO library 변경에 따라 결과 recipe가 바뀔 수 있으므로 복원 목적 workflow는 effective 값을 CUSTOM/PRESET concrete snapshot으로 확정해야 한다. `web/SamplerStudio/sampler_studio.js:1185`, `features/SamplerStudio/__init__.py:1174`, `features/SamplerStudio/__init__.py:1262`.
- 프런트는 custom editor draft를 `properties.awiw_sampler_v3_editor` version1로 저장하고 native seed widget/control-after-generate와 실행 표시를 관리한다. 모델 source 선택은 full locator/output identity를 사용하는 공용 picker다. standalone AWIW-WEB가 카드 입력만 보유하면 native widget snapshot 및 node properties가 빠지지 않도록 별도 변환이 필요하다. `web/SamplerStudio/sampler_studio.js:37`, `web/SamplerStudio/sampler_studio.js:667`, `nodes/sampler_studio.py:97`.
- 실행 effective recipe, model source/family, 이유, seed/source를 `extra_pnginfo.anythingwhatiwant_runtime_v1.nodes[node_id]`에 기록한다. Generation Archive가 읽어 이미지 metadata에 실제 recipe를 고정하는 데 쓸 수 있는 기반이다. 다른 saver를 사용한다고 자동으로 이 보정이 적용된다고 보장할 수는 없다. `features/SamplerStudio/__init__.py:1190`, `features/SamplerStudio/__init__.py:1302`.

## 6. VAE Decode Studio

- Public type `Anythingwhatiwant_VAEDecodeStudio`. 필수 samples LATENT, vae VAE → **0 image IMAGE**. 저장 입력 decode_mode(auto/tiled), tile_size, overlap, temporal_size, temporal_overlap. `nodes/vae_decode_studio.py:36`.
- AUTO는 `vae.decode`; 메모리 관리/OOM fallback은 Comfy VAE에 맡긴다. TILED는 `vae.decode_tiled`로 직행하며 VAE 공간/시간 압축률로 pixel controls를 환산한다. nested latent의 첫 텐서, 5D decoded tensor의 frame/batch flatten을 처리한다. `features/VAEDecodeStudio/__init__.py:14`, `features/VAEDecodeStudio/__init__.py:36`, `features/VAEDecodeStudio/__init__.py:87`.
- 프런트는 LATENT/VAE 공급자 선택과 실제 wire 우선 상태를 보여주며 controls는 native widgets에 저장된다. 실행 패널은 실제 출력 해상도/count와 mode를 표시한다. 이는 decoder 지원이며 앞 단계가 비디오 생성 graph를 제공한다는 의미는 아니다. `web/VAEDecodeStudio/vae_decode_studio.js:29`, `web/VAEDecodeStudio/vae_decode_studio.js:46`, `features/VAEDecodeStudio/__init__.py:120`.

## AWIW-WEB workflow 준비에 필요한 구체 데이터

1. backend 등록 type/socket index와 native input schema를 기준으로 visible workflow를 구성하고, 기존 Comfy frontend와 무선 계층을 거쳐 올바른 execution API prompt가 생성되는지 검증해야 한다. 위 6개 module에는 이 둘을 모델별로 자동 생성하는 통합 template builder가 없다.
2. bundle record는 설치된 정확한 model/encoder/VAE 이름과 mode를 채우는 출발점으로 재사용 가능하다. 모호하거나 없는 파일은 준비 완료로 처리하면 안 된다.
3. 기본 생성 graph 후보는 Model Studio → 선택적 LoRA Studio → Prompt Encoder의 conditioning / Empty Latent → Sampler → VAE Decode → Preview/Archive다. Prompt Encoder 및 최종 저장 노드는 다른 조사 부록 참조. 텍스트·LoRA·해상도·seed 공유는 실제 queue graph 링크로 확정해야 한다.
4. 모델별 template은 bundle 외에 conditioning 방식, latent mode, model patch/sampling shift, scheduler/sigma, 단일/복수 sampler·model 구조를 명시해야 한다. 현재 Sampler Studio의 숫자 preset만으로 모든 profile을 커버하는 방식은 성립하지 않는다.
5. 갤러리 metadata로 새 workflow를 채울 때 최소한 model/encoder/VAE identity, ordered LoRA stack, prompt(+negative 및 encoder 옵션), resolution/batch/seed, effective sampler recipe, decode options, 선택된 graph topology가 필요하다. 파일명 정보만으로 동일 weight content까지 보장되지는 않는다.
6. Model Studio backend context 오류와 docs drift를 먼저 정리할 필요가 있다. 이 감사에서는 수정하지 않았다.

## 실행한 기존 검증과 한계

Python 명령은 각 파일에 대해 `python -B -m unittest discover -s tests -p <filename>`을 사용했다. `tests/_awiw_package.py`는 제품 루트 entrypoint를 실행하지 않는 import boundary이며, behavior tests의 프리셋 mutation은 TemporaryDirectory로 patch되어 있다. 전체 suite runner는 실행하지 않았다.

| Behavior test file | 발견 | 실제 통과 | skip |
|---|---:|---:|---:|
| test_model_studio_behavior.py | 25 | 23 | 2 |
| test_lora_studio_behavior.py | 18 | 17 | 1 |
| test_resolution_studio_behavior.py | 33 | 28 | 5 |
| test_empty_latent_studio_behavior.py | 14 | 0 | 14 |
| test_sampler_studio_behavior.py | 20 | 18 | 2 |
| test_vae_decode_studio_behavior.py | 8 | 0 | 8 |
| 합계 | 118 | 86 | 32 |

Comfy V3 API가 현재 일반 Python 환경에 없어 schema/official API 검증 등이 skip되었다. Empty Latent/VAE Decode behavior는 setUp 전체가 공식 V3 API를 요구하므로 모두 skip이다. 이 결과를 실제 Comfy/GPU 생성 성공으로 해석하지 않는다.

Node.js fake-DOM/Comfy harness 8개 파일 통과:

- test_model_studio_frontend.mjs
- test_lora_studio_frontend.mjs
- test_lora_studio_asset_handoff_frontend.mjs
- test_resolution_studio_frontend.mjs
- test_resolution_studio_interaction_frontend.mjs
- test_empty_latent_studio_frontend.mjs
- test_sampler_studio_frontend.mjs
- test_vae_decode_studio_frontend.mjs

Model Studio source-context 불일치는 별도 read-only Python 순수함수 probe로 재현했다. 파일 다운로드, 모델 로딩, 서버 시작, 사용자 자산·프리셋 변경은 하지 않았다.


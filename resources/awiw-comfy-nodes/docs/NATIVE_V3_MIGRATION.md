# Native ComfyUI V3 정식 전환 계약

이 문서는 Anythingwhatiwant의 backend 노드를 canonical 이름과 native ComfyUI V3
구현으로 전환할 때 지켜야 하는 등록, workflow 호환성, 검증과 배포 기준을 정의합니다.
정식 제품 런타임은 canonical 노드만 노출하며, 이전 workflow 호환성은 별도의
마이그레이션 계층이 담당합니다.

## native V3 정의

노드가 native V3로 인정되려면 다음 조건을 모두 만족해야 합니다.

1. 공개 class가 `io.ComfyNode`를 직접 상속하거나, factory가 V1 node contract를 읽지
   않고 해당 class를 만듭니다.
2. `define_schema()`가 typed V3 input/output으로 구성된 `io.Schema`를 명시적으로
   반환합니다.
3. `execute()`가 `io.NodeOutput`을 반환합니다.
4. validation, fingerprint, lazy input이 필요하면 V3 hook 계약을 직접 사용합니다.
5. schema와 execution이 `INPUT_TYPES`, `RETURN_TYPES`, `FUNCTION`, legacy node instance나
   V1 adapter에 위임되지 않습니다.
6. runtime state와 cache identity가 prompt 단위로 분리되어 동시 queue, tab, subgraph
   실행 사이에 섞이지 않습니다.
7. 이 문서의 자동화·실제 ComfyUI·배포 gate를 통과합니다.

모델 로딩, preset repository, prompt 정리, 이미지 알고리즘처럼 순수한 feature
service는 공유할 수 있습니다. 이전 node instance나 V1 schema를 native class의 실행
근거로 사용하는 것은 허용하지 않습니다.

## canonical runtime inventory

root `comfy_entrypoint()`는 아래 22개 backend node만 하나의 V3 extension으로
등록합니다. public node는 Add Node에 노출되고 internal finalizer는 실행 graph에서만
사용합니다.

| Component | Canonical node ID | Visibility | Canonical factory module |
| --- | --- | --- | --- |
| ModelStudio | `Anythingwhatiwant_ModelStudio` | public | `nodes/model_studio.py` |
| ResolutionStudio | `Anythingwhatiwant_ResolutionStudio` | public | `nodes/resolution_studio.py` |
| EmptyLatentStudio | `Anythingwhatiwant_EmptyLatentStudio` | public | `nodes/empty_latent_studio.py` |
| SamplerStudio | `Anythingwhatiwant_SamplerStudio` | public | `nodes/sampler_studio.py` |
| VAEDecodeStudio | `Anythingwhatiwant_VAEDecodeStudio` | public | `nodes/vae_decode_studio.py` |
| PromptEncoder | `Anythingwhatiwant_PromptEncoder` | public | `nodes/prompt_encoder.py` |
| LoRAStudio | `Anythingwhatiwant_LoRAStudio` | public | `nodes/lora_studio.py` |
| PromptGenerator | `Anythingwhatiwant_PromptGenerator` | public | `nodes/prompt_generator.py` |
| PromptGenerator | `Anythingwhatiwant_PromptGeneratorFinalize` | internal | `nodes/prompt_generator.py` |
| PromptCleanup | `Anythingwhatiwant_PromptCleanup` | public | `nodes/prompt_cleanup.py` |
| PromptCombiner | `Anythingwhatiwant_PromptCombiner` | public | `nodes/prompt_combiner.py` |
| MultilineText | `Anythingwhatiwant_MultilineText` | public | `nodes/multiline_text.py` |
| SystemPromptLibrary | `Anythingwhatiwant_SystemPromptLibrary` | public | `nodes/system_prompt_library.py` |
| SeedMemory | `Anythingwhatiwant_SeedMemory` | public | `nodes/seed_memory.py` |
| NumberSlider | `Anythingwhatiwant_NumberSlider` | public | `nodes/number_slider.py` |
| AnyValueToText | `Anythingwhatiwant_AnyValueToText` | public | `nodes/any_value_to_text.py` |
| PromptCardLibrary | `Anythingwhatiwant_PromptCardLibrary` | public | `nodes/prompt_card_library.py` |
| ImageRefiner | `Anythingwhatiwant_ImageRefiner` | public | `nodes/image_refiner.py` |
| ImageRefiner | `Anythingwhatiwant_ImageRefinerFinalize` | internal | `nodes/image_refiner.py` |
| UpscaleStudio | `Anythingwhatiwant_UpscaleStudio` | public | `nodes/upscale_studio.py` |
| ImagePreview | `Anythingwhatiwant_ImagePreview` | public | `nodes/image_preview.py` |
| GenerationArchive | `Anythingwhatiwant_GenerationArchive` | public | `nodes/generation_archive.py` |

완료 inventory는 `22 native, 0 adapted, 0 failed`여야 합니다. 중복 ID, 빠진 factory,
schema validation 실패나 V1 adapter 사용이 하나라도 있으면 정식 전환 gate는
실패합니다.

## 이름과 파일 계약

- `nodes/` factory, `features/` 구현, frontend 파일, class, extension ID, widget
  identity와 현재 문서는 canonical 기능명을 사용합니다.
- 화면 title과 Add Node display name은 `contracts/awiw_contracts.json`의 공식 이름과
  같아야 합니다.
- 이전 제품명이나 임시 개발 이름을 현재 UI, source path, 새 persisted key에 다시
  사용하지 않습니다.
- 저장 데이터 폴더를 바꿔야 할 때는 feature-owned data migration으로 복사·검증한 뒤
  canonical 경로를 사용합니다. 데이터 보존을 위해 이전 제품 노드를 등록하지
  않습니다.

## workflow와 API prompt 마이그레이션

호환성 코드는 다음 경계에만 둡니다.

- Python: `_awiw_core/node_migrations.py`
- Frontend pure transform: `web/_awiw_core/node_migration.js`
- ComfyUI load hook: `web/NodeMigration/node_migration.js`
- 계약과 fixtures: `contracts/native_v3_migration.json`,
  `tests/fixtures/native_v3_workflow_migration.json`

마이그레이션 계층은 다음을 책임집니다.

- 저장된 node type을 canonical ID로 바꿉니다.
- widget 순서나 의미가 달라진 Model, Sampler, System Prompt, Empty Latent 상태를
  executable snapshot으로 변환합니다.
- Prompt Combiner의 dynamic input 이름과 link target을 현재 규칙으로 바꿉니다.
- LoRA output index가 달라진 link를 의미가 같은 canonical output으로 옮깁니다.
- root graph뿐 아니라 node-owned subgraph, definitions, embedded workflow metadata와
  wireless source metadata를 재귀적으로 변환합니다.
- frontend-only graph node와 persisted property key도 canonical identity로 바꿉니다.

변환은 transactional이어야 합니다. 하나의 이전 output이 둘 이상의 canonical
output으로 해석될 수 있거나 필수 snapshot을 복구할 수 없으면 오류를 보고하고 원본
graph를 손대지 않습니다. PromptServer handler가 오류를 삼킬 수 있는 경로에서는
canonical schema validation이 실행을 확실히 막는 상태를 만들어야 합니다.

마이그레이션 계층은 compatibility-only입니다. alias class를 product inventory에
추가하거나 이전 widget choice를 숨겨 등록하는 방식으로 호환성을 구현하지 않습니다.

## native schema와 UI 계약

- schema에는 실제 graph socket과 실행에 필요한 의미 있는 입력만 둡니다.
- preset/profile 선택은 provenance와 authoring UI입니다. 선택할 때 실행에 필요한 값을
  declared input에 복사해 workflow에 저장하며 queue 때 mutable library를 다시 조회하지
  않습니다.
- expert control은 의미가 있을 때 공식 `advanced` flag를 사용합니다.
- frontend가 로드되지 않아도 native schema가 이해 가능하고 실행 가능한 fallback을
  제공해야 합니다.
- frontend hook은 정확한 canonical node type에만 설치하고 기존 callback을 한 번만
  연결합니다.
- resize, Configure, copy/paste, serialization과 tab reconstruction은 사용자가 정한
  node 크기와 native socket 위치를 보존해야 합니다.
- textarea와 scrollable list의 wheel은 내부 스크롤을 유지하고 canvas zoom으로
  전파하지 않습니다.

## shared-core 경계

Python core는 V3 API 선택, canonical inventory 검증, extension 조립, 순수 workflow
migration과 둘 이상 feature가 실제로 공유하는 작은 service만 소유합니다. Frontend
core는 안전한 hook 조합, widget rebinding, serialization guard, resize feedback,
mount/disposal처럼 feature-neutral한 lifecycle primitive만 소유합니다.

각 node의 schema, defaults, validation, storage, routes, controller state, domain error
policy와 UI composition은 feature 폴더에 남깁니다. 모든 node를 상속시키는 거대한 base
class/controller는 만들지 않습니다.

## 자동화 gate

정식 전환 커밋 전에 다음을 모두 확인합니다.

1. canonical source와 frontend module syntax/compile이 통과합니다.
2. `GET_SCHEMA()`가 22개 node 모두를 검증하고 exact ID/display/output inventory가
   contract와 일치합니다.
3. feature backend/frontend test, workflow/API migration fixture, ambiguous migration
   rollback과 embedded metadata round-trip이 통과합니다.
4. 새 workflow와 이전 workflow가 canonical graph로 수렴하고 다시 저장한 workflow에
   이전 product identity가 남지 않습니다.
5. `python tools/run_tests.py`와 `git diff --check`가 성공합니다.
6. 현재 제품 source에서 compatibility 경계를 제외하고 이전 ID, 이전 source basename,
   중복 registration mapping이 검색되지 않습니다.

mock adapter를 통과한 테스트는 native implementation 증거가 아닙니다. schema,
execution, migration과 frontend lifecycle을 canonical class/module로 직접 검증해야
합니다.

## 실제 ComfyUI gate

설치된 ComfyUI에서 최소한 다음을 확인하고 버전, branch/commit, Nodes 2.0 상태와 사용한
workflow를 기록합니다.

- 시작 log와 `/object_info`에 canonical inventory만 나타납니다.
- 대표 Model → LoRA → Encoder → Sampler → VAE Decode → Image Preview/Archive workflow가
  실제로 queue되고 이미지를 만듭니다.
- Refiner와 Upscale은 IMAGE batch 2 이상을 순서와 batch 크기를 보존해 처리합니다.
- 새 workflow, 이전 workflow, 저장 이미지 metadata workflow가 열리고 다시
  실행됩니다.
- save/reload, copy/paste, tab round-trip, Configure open/close, manual resize, Classic와
  Nodes 2.0, root/subgraph에서 node 크기와 socket/link 위치가 유지됩니다.
- browser/server console에 canonical registration, migration, serialization이나 layout
  오류가 없습니다.

## 배포와 main 전환

1. 정식 전환 branch에서 전체 자동화와 실제 ComfyUI gate를 통과합니다.
2. source와 `C:\ComfyUI\custom_nodes\Anythingwhatiwant`의 canonical 파일을 동기화하고
   hash로 확인합니다. 삭제·rename된 파일이 설치 폴더에 남지 않게 점검합니다.
3. branch를 commit/push한 뒤 원격 `main`을 fetch해 divergence가 없는지 확인합니다.
4. `main`을 fast-forward only로 이동하고 최종 smoke test 후 push합니다.
5. 작업 종료 시 checkout은 `main`에 둡니다.

## 완료 정의

정식 전환은 다음 조건을 모두 만족할 때만 완료입니다.

- 22개 backend node가 canonical ID의 직접 native V3 구현입니다.
- runtime inventory가 `22 native, 0 adapted, 0 failed`입니다.
- 제품 코드와 현재 문서는 canonical 이름과 경로만 사용합니다.
- 이전 workflow/API prompt/embedded metadata는 전용 migration layer에서 안전하게
  변환되고 모호한 변환은 rollback됩니다.
- 전체 자동 테스트와 실제 ComfyUI 생성·저장·복원 gate가 통과합니다.
- 설치 폴더, feature branch와 원격 `main`이 검증한 같은 source를 가리킵니다.

root entrypoint가 V3라는 사실만으로, 일부 node가 import된 사실만으로, 또는 mock
테스트가 통과했다는 사실만으로 “정식 전환 완료”라고 보고하지 않습니다.

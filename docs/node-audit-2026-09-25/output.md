# AWIW 노드팩 실제 코드 조사 — 출력·후처리·캔버스 도구

조사 기준: `C:\GitHub\Anythingwhatiwant`의 현재 소스. README만 읽은 분류가 아니라 `nodes/` V3 스키마, `features/` 실행 코드, `web/` 실제 확장, 계약 문서와 해당 테스트를 대조했다. 소스 수정, ComfyUI 시작, 모델 다운로드·설치, 사용자 워크플로 변경은 하지 않았다.

## 먼저 결론

기본 워크플로 생성에서 직접 재사용할 공개 실행 노드는 **Generation Archive, Image Preview, Upscale Studio, Image Refiner**다. **Image Refiner Finalize는 사용자가 추가하는 노드가 아니라 동적 확장의 내부 실행 노드**다. **Workflow Timer·Group Bypass Control은 캔버스에 존재하는 프런트 전용 virtual node**, **Node Pocket·Workflow Timer HUD·Execution Progress는 확장 UI**다. 이들을 모두 같은 종류의 생성 노드로 취급하면 안 된다.

사용자가 원한 '눈에 보이는 기존 AWIW 노드를 한 번에 배치'하는 방식에 맞는다. 기본 생성 흐름에는 Preview/Archive를 놓고, Refiner/Upscale은 명시적으로 선택하는 후처리 블록으로 두는 편이 실제 의존성과 맞는다. 캔버스 정리 도구를 실행 필수 의존성으로 넣을 이유는 없다. 특히 Image Preview의 AUTO 대상은 최종 후처리 결과가 아니라 기본 VAE Decode이며, Archive는 Upscale → Refiner → VAE Decode 우선순위다. **완성 이미지를 미리 보여줄 의도라면 Preview의 소스를 의도적으로 지정해야 한다.**

개발 계약은 실행에 쓰는 모든 값을 선언된 직렬화 입력에 담고, 프리셋은 출처/선택 UI로만 사용하도록 한다. 큐 전 변환의 기준은 실제 `prompt.output`이며, 무선 선택은 전체 locator·출력 슬롯을 보존해야 한다. 임의의 숨은 통합 생성기로 대체할 근거가 아니다. 근거: `C:/GitHub/Anythingwhatiwant/docs/DEVELOPMENT_CONTRACT.md:30`, `:175`, `:213`, `:220`, `:261`.

## 1. Generation Archive

- **역할/스키마:** `Anythingwhatiwant_GenerationArchive`. PNG/JPEG/WebP 최종 파일을 만드는 output node이고 반환 소켓은 없다. IMAGE는 optional force-input, 실제 positive/negative 문자열 override도 optional이다. 파일 접두어, 주 sampler ID, 포맷/품질, workflow/parameters 저장 여부, LoRA 표시 정책은 socketless native 입력이다. `PROMPT`, `DYNPROMPT`, `EXTRA_PNGINFO`, unique ID를 hidden 입력으로 받는다. `not_idempotent=True`와 NaN fingerprint로 캐시 때문에 저장 동작이 생략되지 않게 한다. 근거: `nodes/generation_archive.py:41`, `:52`, `:138`, `:158`, `:172`.
- **실제 소스 결정:** 프런트 AUTO는 Upscale Studio → Image Refiner → VAE Decode 순이다. Archive에 이미 그은 선을 임의로 변경하는 방식이 아니다. IMAGE가 없으면 저장 없이 idle UI를 반환한다. 주 sampler 선택은 해당 IMAGE의 상류 계보 안에서만 가능하며, 일반 sampler가 있으면 Refiner/Upscale/detailer의 내부 샘플링 설정은 주 sampler 후보에서 제외한다. 진짜 sampler가 여러 개면 선택을 요구하고, 삭제되거나 다른 가지의 sampler ID는 거부한다. 근거: `web/GenerationArchive/generation_archive.js:42`, `features/GenerationArchive/__init__.py:1127`, `:1150`, `:1174`, `:3277`.
- **메타데이터 출처:** 저장하는 IMAGE의 실제 크기, 선택된 상류 sampler, model/LoRA 파일 참조, prompt 계보와 런타임 sidecar를 조합한다. 임의의 동적 텍스트 노드 결과를 이름만 보고 복원하지 않는다. Number Slider random 실제값, Sampler Studio의 실제 실행 설정, 지원하는 Any Value to Text 런타임 값을 받아 **저장용 복사본만** 구체화한다. live workflow를 수정하지 않는다. 외부/지원되지 않는 동적 문자열은 unresolved로 남길 수 있으므로 정확한 결과가 필요하면 문자열 override 입력을 연결해야 한다. 근거: `features/GenerationArchive/__init__.py:498`, `:551`, `:639`, `:734`, `:1025`, `:1867`, `:1973`.
- **저장/복원:** PNG는 `prompt`, workflow 등 extra와 `parameters`, 버전 1 `anythingwhatiwant_generation_archive` JSON을 저장한다. WebP는 prompt/workflow EXIF와 UserComment를 사용한다. JPEG는 EXIF 한도가 65,533바이트라 초과하면 workflow, 정규화 레코드, 마지막으로 parameters 순으로 줄이고 픽셀 저장은 유지한다. 전역 Comfy `--disable-metadata`는 존중한다. JPEG에 메타데이터가 있다고 Comfy 기본 이미지 드롭 복원이 보장되는 것은 아니다. 근거: `features/GenerationArchive/__init__.py:84`, `:2860`, `:2869`, `:2956`, `:3010`; JPEG 드롭 한계 문서 `docs/nodes/generation_archive.md:35`, `:78`.
- **실패 의미:** 분석 실패는 생성 실패와 다르다. 계보를 결정할 수 없으면 error 레코드와 원본 workflow를 남기되 잘못된 Civitai parameters를 만들지 않고 픽셀을 저장한다. 메타데이터 인코딩 실패도 pixels-only로 저장할 수 있다. 디스크 저장 자체 실패는 별도 오류다. 중복 파일명은 exclusive reservation 후 `_2`, `_3`을 붙여 덮어쓰지 않는다. 근거: `features/GenerationArchive/__init__.py:2062`, `:3117`, `:3326`, `:3347`, `:3402`.
- **파일 해시/비용:** 모델·LoRA의 실제 파일 SHA256을 읽으며 size/mtime 기반 지속 캐시를 쓴다. 첫 저장의 큰 모델 해시 계산은 즉시 끝나는 경량 작업이 아니다. 이미지 생성 결과의 Civitai 동일 이미지 조회를 하는 기능은 아니다. 근거: `features/GenerationArchive/__init__.py:2110`, `:2173`, `:2216`, `:2388`.
- **계획상 의미:** 갤러리에서 workflow가 있으면 그 구조를 먼저 활용할 수 있고, 정규화 metadata만 있으면 기본 워크플로의 값 채움에 사용할 수 있다. 후자는 임의의 다단계 후처리·노드·전체 재현을 보장하는 정보가 아니다. 한 개 primary sampler를 고르는 메타데이터 정책 자체가 전체 실행 이력을 한 레시피로 압축한다.

## 2. Image Preview

- **역할/스키마:** `Anythingwhatiwant_ImagePreview`, output node이면서 IMAGE를 그대로 통과시킨다. IMAGE가 없는 상태는 idle이다. Comfy의 native `PreviewImage.save_images()` 임시 이미지 서비스에 기대며 실제 저장용 Archive의 대체물이 아니다. native 인스턴스 캐시는 unique ID 기준 최대 128개다. 근거: `nodes/image_preview.py:26`, `:38`, `:67`, `:83`, `:93`; `features/ImagePreview/__init__.py:117`.
- **표시/직렬화:** V3 DOM 패널 + native 입력을 사용하고, 실행 이미지 UI 키를 `image_preview_images`로 바꿔 Comfy의 일반 프리뷰 표시와 충돌을 줄인다. 사용자가 지정한 IMAGE source는 공용 무선 선택 속성에 저장한다. AUTO는 VAE Decode Studio만 우선 대상으로 삼으며 수동 선택에서는 다른 노드의 정확한 IMAGE 출력 슬롯을 선택할 수 있다. 근거: `web/ImagePreview/image_preview.js:17`, `:22`; `features/ImagePreview/__init__.py:141`; `web/_awiw_core/wireless_selection.js:25`, `:75`.
- **하단 sampler 정보:** Archive의 동일 계보 분석기를 재사용해 sampler/scheduler/steps/CFG/seed를 표시한다. 값 일부를 모르면 partial, 후보가 모호하면 ambiguous/unavailable을 내고 이미지 표시는 계속된다. 프리뷰 정보만으로 '실행 레시피 완전히 복원 가능'이라고 판단하면 안 된다. 근거: `features/ImagePreview/__init__.py:23`, `:58`, `:88`, `:101`.
- **주의:** 후처리 노드를 추가했다고 Preview AUTO가 업스케일/보정 결과로 자동 전환되는 설계가 아니다. 기본 생성 결과와 후처리 결과를 각각 보여주려면 Preview 두 개 또는 명확한 저장 소스 선택이 필요하다.

## 3. Upscale Studio

- **역할/스키마:** `Anythingwhatiwant_UpscaleStudio`, native V3 expandable IMAGE→IMAGE 노드. 범용 업스케일 모델 로더가 아니라 **SeedVR2 전용**이다. AUTO/CORE/EXTERNAL, 각 모델/VAE 파일, 2×/4×/custom 1~8×, max-edge, core sampling recipe, 색보정, VAE tile, external 장치/offload/cache/attention, 로컬 seed와 외부 seed를 구체 입력으로 저장한다. 근거: `nodes/upscale_studio.py:38` 이후 스키마; `contracts/awiw_contracts.json:2951`.
- **실행 의존성:** CORE는 native UNETLoader/VAELoader/ImageScaleBy/SeedVR2Preprocess/VAEEncodeTiled/SeedVR2Conditioning/KSampler/VAEDecodeTiled/SeedVR2PostProcessing 등과 설치 파일이 필요하다. EXTERNAL은 설치된 `SeedVR2LoadDiTModel`, `SeedVR2LoadVAEModel`, `SeedVR2VideoUpscaler`를 사용한다. AUTO는 실행 전 capability 검사에서 CORE를 우선한다. **CORE 실행 중 OOM이 나면 EXTERNAL로 자동 재실행하는 failover가 아니다.** 준비된 backend가 없으면 이유를 포함해 실패하며 자동 다운로드하지 않는다. 근거: `features/UpscaleStudio/__init__.py:37`, `:51`, `:604`, `:640`, `:754`, `:936`.
- **배치 처리:** 서로 무관한 IMAGE들을 동영상 프레임처럼 섞지 않도록 CORE는 항목별 한 프레임 graph를 만들고 무거운 모델/VAE loader만 공유한 뒤 ImageBatch로 순서를 복원한다. EXTERNAL도 한 프레임 청크, temporal overlap 0으로 설정한다. 비디오 시간 일관성 개선 노드로 해석하면 안 된다. 근거: `features/UpscaleStudio/__init__.py:849`, `:885`, `:1007`.
- **의존성/설정 한계:** max-edge가 배율을 줄일 수 있다. external cache는 offload가 필요하며 block-swap은 inference와 다른 offload 장치가 필요하다. CORE attention은 Comfy 전역 설정이고 external attention은 실제 확장 옵션이다. public seed는 uint64지만 external 경계에서 uint32로 접는다. 근거: `features/UpscaleStudio/__init__.py:571`, `:709`, `:930`, `:952`, `:1140`.
- **프런트/보존:** 이미지 AUTO는 Refiner → VAE Decode다. 패널은 native widgets 값을 직접 읽고 쓰며 subgraph control 노출은 backend/scale_mode이다. 실제 마지막 seed는 편집값과 분리된 공용 `awiw_v3_last_seed` 속성을 사용한다. 근거: `web/UpscaleStudio/upscale_studio.js:40`, `:46`, `:359`, `:435`, `:794`; `web/_awiw_core/v3_panel.js:1637`; `web/_awiw_core/v3_seed.js:16`, `:290`.

## 4. Image Refiner와 내부 Finalize

- **공개 계약:** `Anythingwhatiwant_ImageRefiner`. IMAGE/MODEL/positive/negative/VAE가 공통 required 입력이며 seed만 optional force-input이다. 결과는 IMAGE와 MASK. 모든 모드·모델선택·샘플러·대상·크롭·강도 값은 선언된 socketless 입력이다. 공개 노드는 동적 graph를 만들고 내부 `Anythingwhatiwant_ImageRefinerFinalize`가 실제 처리 결과와 상태를 반환한다. Finalize는 `_internal/Anythingwhatiwant`, `is_dev_only=True`다. 근거: `nodes/image_refiner.py:77`, `:79`, `:368`, `:376`, `:418`.
- **POLISH:** 명도 기반 deterministic 미세/중간 디테일 보정. diffusion/SAM3/Lotus를 실행하지 않는다. 그러나 현재 **공개 스키마의 생성 입력 MODEL/conditioning/VAE가 여전히 required**라 'Load Image + Refiner만으로 모델 없이 standalone 사용 가능'이라고 생성기에서 약속하면 안 된다. 계산상 필요없다는 설명과 큐 검증에 필요한 입력은 구분해야 한다. 근거: `features/ImageRefiner/__init__.py:683`, `:1487`; `nodes/image_refiner.py:79`; 문서도 공통 스키마 경계를 `docs/nodes/image_refiner.md:185`에서 인정한다.
- **REFINE (`guided_refine`):** VAE 인코딩→전체 img2img 후보 1회→원본과 구조가 맞는 후보의 명도 디테일만 원본에 융합한다. 저주파 톤/색을 원본 기반으로 유지하며 depth/SAM3를 사용하지 않는다. denoise 또는 detail=0은 정확한 passthrough. 실패하거나 불안전한 후보는 행별 POLISH 또는 원본으로 복귀하고 약한 효과를 weak/subtle로 구분한다. 근거: `features/ImageRefiner/__init__.py:757`, `:1026`, `:1522`, `:1573`, `:1639`.
- **OBJECT FIX:** 공식 SAM3.1 multiplex checkpoint + **Comfy core SAM3_Detect**가 대상 위치를 검출한 뒤 국소 sampling/composite. 삭제했던 tbg-sam3 같은 별도 패키지가 필수라는 구현이 아니다. 배치에서는 이미지별 union mask를 요청해 소속을 보존하며 sampler는 공통 crop에 한 번 실행한다. `MAX REGIONS`는 단일 이미지 개별 mask일 때 의미가 있다. 근거: `features/ImageRefiner/__init__.py:1990`, `:2005`, `:2070`, `:2083`; `docs/nodes/image_refiner.md:63`.
- **모델 호환:** SOURCE/별도 checkpoint/별도 diffusion은 **MODEL만** 바꾸며 incoming conditioning/VAE는 그대로다. 서로 다른 계열을 자동 호환 변환하지 않는다. 선택적인 Lotus-D+VAE+Depth ControlNet은 확실히 식별되는 SDXL/SD1.5만 허용하며 Flux/미확인 계열은 source-latent로 내려간다. filename/runtime class의 보수적인 판정이지 범용 모델 능력 레지스트리가 아니다. 근거: `features/ImageRefiner/__init__.py:414`, `:429`, `:1341`; `docs/nodes/image_refiner.md:139`.
- **AUTO sampling:** SOURCE일 때만 Sampler Studio의 model-aware effective recipe를 재사용하고 local denoise는 유지한다. 별도 모델/불명확한 레시피면 화면의 local 값으로 fallback한다. '상류 sampler의 모든 실제값을 무조건 그대로 복사'는 아니다. 근거: `features/ImageRefiner/__init__.py:321`.
- **실패 경계:** finalizer 안의 depth-control 적용/샘플링 실패는 source-latent 시도를 할 수 있지만, finalizer 선행 graph의 loader/Lotus/SAM3 실행이 OOM/모델 손상으로 중단되면 finalizer 복구 자체에 도달하지 않는다. 모든 오류에서 정상 결과를 보장하는 노드가 아니다. 근거: `features/ImageRefiner/__init__.py:1745`, `:1793`, `:2050`, `:2070`; `docs/nodes/image_refiner.md:199`.
- **UI/선택 보존:** IMAGE AUTO는 VAE Decode이고 실제 실행 상태/seed 표시와 편집값을 분리한다. 자연/강/중 preset은 MODE_PRESETS의 구체 입력값들을 바꾸는 방식이다. 현재 legacy 개발 모드는 받아주지 않고 polish/guided_refine/object_fix만 허용한다. 근거: `web/ImageRefiner/image_refiner.js:43`, `:49`, `:67`, `:1006`; `features/ImageRefiner/__init__.py:290`.

## 5. 프런트 전용 구성요소

| 기능 | 실제 역할 | 저장/복원·의존성 | 계획상 의미 |
|---|---|---|---|
| Node Pocket | 기존 2개 이상 노드를 겹쳐 접어 보이는 캔버스 정리 확장. 새 Python/실행 노드를 추가하지 않음 | 각 기존 노드 `properties.__awiwNodePocket`, version 1에 pocket ID/구성순서/원래 위치·크기·flags 등. 저장 시 펼친 위치·크기로 직렬화하고 metadata만 덧붙임. 복사할 때 ID 분리, 일부 멤버 복사 실패는 취소. 그룹/리라우트 섞인 선택과 pinned node는 거부 | 선택적인 레이아웃 도구. 처음부터 접어서 생성 구조를 숨기는 기본 구성은 사용자 의도에 맞지 않음 |
| Group Bypass Control | LiteGraph virtual node. 그룹별 ACTIVE/BYPASSED/MIXED UI. **실제 노드 mode를 바꾸므로 실행 영향 있음** | version 2 속성에 선택 group IDs, graph ID, title/color fallback, 필터/정렬. 같은 그래프 ID 우선, 다른 그래프는 유일한 title+color만 재결합. 하위 subgraph 내부까지 재귀 변경하지 않음 | 생성기에서 optional stage on/off를 구현할 때 유용할 수 있으나 mode/공유멤버/그룹 생성까지 의도적으로 구성해야 함 |
| Workflow Timer | 입출력 없는 virtual canvas node, 공용 시계를 보여줌 | `elapsed_time_str`만 워크플로에 저장. 실행중 임시 시간은 기록을 덮지 않음. 성공/error/interrupted 종료 이벤트로 확정 | 장식/관측 도구. 없어도 생성 가능; 모델 연결 조건으로 넣지 않음 |
| Workflow Timer HUD | 메뉴 바 확장. Timer와 같은 singleton engine | 최근 5회는 프런트 세션 메모리. 영구 실행 이력 아님. Comfy setting에 표시 여부. Resource Pulse 크기/메뉴 위치 연동 | 노드를 생성할 필요 없음. AWIW-WEB의 영구 Activity와 같은 기록 저장소로 착각하면 안 됨 |
| Execution Progress | 화면 최상단 진행바 확장 | 세션 execution/progress 이벤트와 UI setting만. workflow에 상태 추가 없음. `value/max`를 바로 표시함 | 전체 graph 가중 진행률/남은시간 계산기가 아님. 별도 실행 노드로 배치할 대상이 아님 |

표 근거:

- Node Pocket: `C:/GitHub/Anythingwhatiwant/web/NodePocket/node_pocket.js:5`, `:189`, `:734`, `:1043`, `:1092`, `:1599`; 설명 경계 `docs/extensions/node_pocket.md:29`.
- Group Bypass: `C:/GitHub/Anythingwhatiwant/web/GroupBypassControl/group_bypass_control.js:21`, `:363`, `:989`, `:1470`, `:1867`, `:1985`.
- Timer: `C:/GitHub/Anythingwhatiwant/web/WorkflowTimer/workflow_timer.js:26`, `:320`, `:344`, `:360`, `:427`; 공용 engine `web/_awiw_core/workflow_timer.js:94`, `:158`, `:171`, `:213`.
- HUD: `C:/GitHub/Anythingwhatiwant/web/WorkflowTimerHUD/workflow_timer_hud.js:23`, `:488`, `:933`; 기록 상한 `web/_awiw_core/workflow_timer.js:5`, `:191`; 현재 세션 한정 설명 `docs/extensions/workflow_timer_hud.md:19`.
- Progress: `C:/GitHub/Anythingwhatiwant/web/ExecutionProgress/execution_progress.js:187`, `:226`, `:238`, `:251`, `:386`.

## 6. 확인된 문서 불일치와 계획 전 확인할 경계

1. **README의 Refiner 설명이 구식이다.** `C:/GitHub/Anythingwhatiwant/README.md:81`은 'Lotus Depth 기반 전체 GUIDED REFINE'이라고 하지만 실제 `guided_refine`은 full-frame img2img 디테일 융합이고 depth는 OBJECT FIX의 선택 기능이다. 현 runtime `features/ImageRefiner/__init__.py:1522`, `:1573`, `:2040`과 live doc `docs/nodes/image_refiner.md:31`, `:54`가 일치한다.
2. **Upscale 직렬화 문서가 구식이다.** `C:/GitHub/Anythingwhatiwant/docs/nodes/upscale_studio.md:117`의 `awiw_upscale_studio_state` version 3 복원 설명은 현재 코드와 맞지 않는다. 현재 contracts의 Upscale `copy_state`는 null(`contracts/awiw_contracts.json:3107`), workflow_values는 concrete inputs/native expansion(`:2969`), 실제 패널은 native widget 값에 직접 쓰기(`web/_awiw_core/v3_panel.js:1637`)다. 해당 키는 현재 web 코드에 존재하지 않는다. 생성기가 옛 copy-state blob을 만들면 안 된다.
3. **Progress와 Timer의 '성공' 판정이 완전히 동일하지 않다.** Timer engine은 execution_success로만 성공을 확정하지만 Progress는 `executing`의 node=null에서도 성공을 표시한다. 실제 Comfy 버전/확장에서 중간 null 이벤트가 오는 경우 표시가 엇갈릴 가능성이 있다. 이는 코드 경계이며 이번 조사에서 실서버 이벤트로 재현한 버그라고 주장하지 않는다. 근거: `web/_awiw_core/workflow_timer.js:219`, `web/ExecutionProgress/execution_progress.js:251`.
4. **POLISH 계산 의존성과 공개 입력 계약은 다르다.** 계산은 image만 쓰지만 required 생성 소켓이 있으므로 독립 이미지 보정 템플릿은 별도 검증이 필요하다. 현재 테스트의 POLISH fixture도 dummy MODEL/conditioning/VAE를 넣는다(`tests/test_image_refiner_behavior.py:46`).
5. **후처리별 소스 선택 정책을 한 개의 '가장 마지막 IMAGE' 규칙으로 합치면 안 된다.** Preview=VAE, Refiner=VAE, Upscale=Refiner→VAE, Archive=Upscale→Refiner→VAE로 의도가 다르다. 다중 stage/명시적 가지에서 full locator+slot 선택 보존이 필요하다.

## 7. 이번에 실제 실행한 검증

프런트는 Comfy app/api·DOM을 대체하는 기존 harness 기반 테스트만 실행했다. `node --test`로 다음 10개 파일 모두 통과: GenerationArchive, ImagePreview, UpscaleStudio, ImageRefiner, NodePocket, GroupBypassControl, WorkflowTimer, WorkflowTimer core, WorkflowTimerHUD, ExecutionProgress. 앞의 media 네 파일은 같은 `test_media_v3_panel_features_frontend.mjs`를 import하므로 4개의 서로 독립적인 GPU 실행 증거가 아니다.

Python은 기존 `C:/ComfyUI/venv/Scripts/python.exe -B -m unittest discover -s tests -p <파일>`을 사용했다. 테스트의 private package loader는 제품 entry point·routes를 등록하지 않고(`tests/_awiw_package.py:1`), 저장 fixture는 TemporaryDirectory와 mocked folder_paths를 사용한다. 사용자 모델 추론·실제 출력 저장은 하지 않았다.

| 테스트 파일 | 통과 수 |
|---|---:|
| test_generation_archive_behavior.py | 71 |
| test_image_preview_behavior.py | 7 |
| test_upscale_studio.py | 40 |
| test_image_refiner_behavior.py | 41 |
| test_generation_archive.py | 4 |
| test_image_preview.py | 3 |
| test_upscale_studio_native.py | 3 |
| test_image_refiner.py | 6 |
| test_image_refiner_pack_integration.py | 7 |
| 합계 | 182 |

모두 실패/skip 없이 통과했다. Archive 테스트 중 'malformed runtime snapshot nodes: 70' warning은 잘못된 fixture를 건너뛰는 예상 경로였다. 이 결과는 schema/변환/metadata 보존·파일 저장 fallback·CPU tensor 처리·frontend lifecycle의 근거이며, **실제 설치 모델의 품질, CUDA OOM, Comfy 최신 화면에서의 전체 실행 smoke를 완료했다는 뜻은 아니다.**


> 외부 저장소의 로컬 조사 근거: 이 문서의 다른 저장소를 가리키는 절대 경로는 조사 당시 개발 PC에서 확인한 소스 위치입니다. AWIW-WEB 배포본에 포함되거나 다른 PC에서 열리는 링크가 아니며, 현재 웹앱의 동작 검증을 대신하지 않습니다.

# Anythingwhatiwant 노드 조사 — AWIW 워크플로 구성 기능의 출발점

조사일: 2026-09-25. 대상: `C:\GitHub\Anythingwhatiwant`, HEAD `1854e7a`.

이번 작업은 기존 노드의 실제 역할·실행·저장·무선 연결을 파악하는 조사다. 노드나 AWIW-WEB의 제품 코드는 수정하지 않았고, ComfyUI 서버 기동·모델 다운로드·GPU 생성은 수행하지 않았다. 아래의 구현 제안은 현재 기능과 구분한다.

## 1. 사용자가 만들려는 것과 현재 기반

사용자의 목적은 AWIW 노드로 모델별 기본 워크플로를 쉽게 구성하는 것이다. 자주 쓰는 노드를 화면에 두고 클릭하면 실제 Comfy 캔버스에 추가되며, 모델을 고르면 그 모델에 맞는 기본 워크플로를 만들고, 이후 갤러리 이미지의 워크플로 또는 메타데이터로 확장하는 흐름이다. 만들어진 그래프는 사용자가 계속 편집할 수 있어야 한다.

기존 팩에는 이 목적에 쓸 수 있는 모델 로딩, LoRA 스택, 프롬프트 인코딩, 해상도, latent, 샘플링, 디코딩, 저장 부품과 공통 무선 실행 계층이 이미 있다. 다만 **모든 모델에 맞는 완성 워크플로를 자동으로 만드는 기능까지 갖춰진 것은 아니다.**

등록 기준으로 실행용 공개 노드는 **20개**, 내부 실행 노드는 **2개**다. 여기에 프런트엔드 전용 캔버스 도구가 별도로 있다. AssetStudio·ResourcePulse·UpdateHub 같은 관리 서비스는 이 생성 노드 수에 포함하지 않는다.

프런트 전용 구성도 구분했다. Workflow Timer와 Group Bypass Control은 캔버스의 virtual node이며, Node Pocket·Timer HUD·Execution Progress는 확장 UI다. 특히 Group Bypass는 실제 노드의 활성 상태를 바꾸므로 표시만 정리하는 Node Pocket과 실행 영향이 다르다.

근거: [canonical 등록 목록](C:/GitHub/Anythingwhatiwant/_awiw_core/node_migrations.py:43), [팩 진입점](C:/GitHub/Anythingwhatiwant/__init__.py), [개발 계약](C:/GitHub/Anythingwhatiwant/docs/DEVELOPMENT_CONTRACT.md).

## 2. 공개 노드 20개를 역할별로 구분

| 노드 | 실제 역할 | 기본 워크플로에서의 위치·주의점 |
|---|---|---|
| Model Studio | checkpoint 또는 diffusion 모델, CLIP, VAE를 묶어 로딩 | 기본 구성. 모델 파일 조합 추천과 완성 생성 그래프는 별개 |
| LoRA Studio | 순서 있는 LoRA 스택, model/clip 강도, 트리거 관리 | 선택 구성. 수정된 MODEL과 CLIP 양쪽을 사용해야 함 |
| Resolution Studio | 해상도·비율·프리셋, 선택적 입력 이미지 리사이즈 | 크기 공급. 모델 기반 업스케일 기능과 구분 |
| Empty Latent Studio | 빈 latent 생성 | AUTO는 모델 직접 감지가 아니라 sampler의 채널 보정에 의존 |
| Sampler Studio | seed·steps·CFG·sampler·scheduler로 단일 모델 샘플링 | 기본 구성. 모든 모델의 특수 샘플링 구조를 대신하지 않음 |
| VAE Decode Studio | 일반·타일 VAE 디코딩 | 기본 구성. 이미지 출력으로 연결 |
| Prompt Encoder | positive/negative 텍스트를 CLIP conditioning으로 변환 | 기본 구성. 자체 텍스트 입력도 있어 Generator는 필수가 아님 |
| Prompt Generator | builtin 생성형 모델 또는 Ollama로 텍스트 생성; direct 전달 모드 | 선택 기능. 별도 텍스트 생성 모델 준비가 필요할 수 있음 |
| Prompt Cleanup | 문자열 치환·쉼표·개행·공백·유니코드 정리 | 선택 기능. 입력을 자동으로 연결하는 무선 규칙은 없음 |
| Prompt Combiner | 동적 문자열 입력들을 순서대로 결합·정리 | 선택 기능. 동적 소켓 이름과 실제 연결도 저장해야 함 |
| Multiline Text | 로컬 텍스트 작성 또는 외부 문자열 전달 | 선택 작성부. 기본 positive 공급원으로 사용 가능 |
| System Prompt Library | 저장한 시스템 지시문 선택 | Generator 보조. 실행 본문 snapshot을 워크플로에 저장 |
| Prompt Card Library | 보드·카드 선택과 관리 | Generator 보조. 본문 대신 로컬 카드·revision을 참조 |
| Seed Memory | 고정/실행마다 랜덤 seed 공유와 최근 기록 | 재현 및 공통 seed 관리. 실제 실행 seed와 다음 설정을 구분 |
| Number Slider | 정수·실수 입력, 범위·랜덤·정밀도 조절 | 선택 조절부. 현재 자동 무선 공급원은 아님 |
| Any Value to Text | 입력을 제한된 길이의 텍스트로 확인 | 디버깅·관찰용. 원본 tensor/객체를 보존하는 기능은 아님 |
| Image Refiner | 이미지 보정 및 선택적 오브젝트 보정 | 후처리. 기본 생성에 항상 포함할 노드가 아님 |
| Upscale Studio | SeedVR2 기반 업스케일 | 후처리. 임의의 모든 업스케일러를 지원하는 노드가 아님 |
| Image Preview | 생성 이미지 확인 | 출력 확인용 |
| Generation Archive | 결과 이미지와 실행 정보 저장 | 메타데이터에서 워크플로로 돌아오는 흐름의 중요한 접점 |

내부 `PromptGeneratorFinalize`, `ImageRefinerFinalize`는 확장 실행을 마무리하는 노드다. 사용자가 클릭해 추가하는 일반 노드 목록에 노출할 대상이 아니다.

노드별 입출력·실행 경로·저장 상태·근거 행은 다음 부록에 정리했다.

- [생성 노드 6개](node-audit-2026-09-25/generation.md)
- [텍스트·값 노드 10개](node-audit-2026-09-25/text.md)
- [출력·후처리 4개와 캔버스 도구](node-audit-2026-09-25/output.md)

## 3. 무선 연결은 어떻게 실행되는가

노드 패널에서 보이는 공통 정보와 실제 실행 연결은 별도 계층이다.

1. 노드 생성·로드 시 공통 프런트엔드가 공급원과 입력 타입을 파악한다.
2. 명시된 연결, 사용자가 저장한 특정 공급원 선택, 그래프 범위와 가용 후보를 기준으로 공급원을 결정한다.
3. ComfyUI의 `api.queuePrompt` 호출 직전에 실제 API 실행 데이터에 노드 연결을 채운다.
4. ComfyUI는 그 연결이 들어간 실행 데이터를 처리한다. 화면에 선을 그려야만 동작하는 방식은 아니다.

여러 후보가 남으면 임의로 하나를 고르지 않고 모호성을 알린다. 비활성 노드·순환 연결·서브그래프 인스턴스와 부분 실행도 고려한다. 특정 공급원 선택은 `awiw_wireless_sources`, `awiw_wireless_instance_sources`에 보관한다.

근거: [queue 호출 통합](C:/GitHub/Anythingwhatiwant/web/WirelessAutoLink/awiw_wireless_autolink.js:248), [공급원 출력 계약](C:/GitHub/Anythingwhatiwant/web/_awiw_core/wireless_autolink.js:289), [입력별 규칙](C:/GitHub/Anythingwhatiwant/web/_awiw_core/wireless_autolink.js:352), [실행 데이터 보정](C:/GitHub/Anythingwhatiwant/web/_awiw_core/wireless_autolink.js:1604), [화면용 graph context](C:/GitHub/Anythingwhatiwant/web/_awiw_core/graph_context.js:1).

따라서 웹에서 노드 값만 복사해 직접 `/prompt`로 보내는 방식은 현재의 무선 실행과 같지 않다. 또한 공통 `context_channel`이라는 이름만 보고 모든 실행 연결이 그 채널로 분리된다고 가정해서는 안 된다. 실제 연결 규칙과 공급원 식별자를 사용해야 한다.

기본 이미지 생성의 의존 관계는 아래와 같다. 이 화살표는 필요한 데이터 흐름을 나타내며 화면에 반드시 보이는 선을 뜻하지 않는다.

```mermaid
flowchart LR
  M[Model Studio] --> L[LoRA Studio · 선택]
  L --> P[Prompt Encoder]
  L --> S[Sampler Studio]
  P --> S
  R[Resolution Studio] --> E[Empty Latent Studio]
  E --> S
  Z[Seed Memory · 선택] --> S
  S --> D[VAE Decode Studio]
  M --> D
  D --> O[Image Preview / Generation Archive]
```

LoRA가 없으면 Model Studio가 Encoder와 Sampler에 직접 공급한다. 별도 프롬프트 생성·문자열 조합·후처리는 사용자가 필요할 때 추가할 구성이다. 모든 AWIW 노드가 추가만 하면 자동으로 앞뒤 연결을 완성하는 것은 아니다. 예를 들어 Cleanup·Combiner의 입력, Number Slider의 목적 입력은 별도로 연결해야 한다.

## 4. 모델 지원을 판단할 때 구분할 것

Model Studio의 내장 bundle profile은 Generic Checkpoint, Krea2, Chroma, Flux.1 Dev, Flux.2 Klein 9B, Anima, Z-Image Base/Turbo, Qwen Image, Ideogram4 등 10개다. 이는 파일 후보와 CLIP/VAE 로더 구성을 추천하는 기능이다. 준비됨 표시는 파일 후보가 명확하다는 뜻이며, 실제 GPU 생성 성공 표시가 아니다.

Sampler Studio의 내장 AUTO recipe는 현재 SD1.5, Flux dev/schnell, Krea2 Turbo 네 가지이며, 실제 실행은 단일 MODEL을 받는 기본 KSampler 경로다. 수동 설정으로 다른 모델을 실행할 수 있는 가능성과 그 모델의 올바른 기본 워크플로를 제공한다는 것은 구분해야 한다.

특히 Ideogram4는 Model Studio에서 보조 모델을 출력하지만 Sampler Studio에는 보조 모델 입력이 없다. 추가 conditioning, 별도 sigma/guider, model sampling patch 등 모델별로 필요한 구조도 단순 steps/CFG 프리셋만으로 해결되지 않는다.

Empty Latent의 AUTO도 항상 일반 4채널 latent로 시작하고 샘플러의 `fix_empty_latent_channels`에 맡긴다. 현재 구조를 모든 이미지·영상 모델의 범용 생성기로 안내할 근거는 없다.

근거: [Model bundle](C:/GitHub/Anythingwhatiwant/features/ModelStudio/__init__.py:121), [Sampler recipe](C:/GitHub/Anythingwhatiwant/features/SamplerStudio/__init__.py:44), [실제 샘플링](C:/GitHub/Anythingwhatiwant/features/SamplerStudio/__init__.py:1112), [Empty Latent](C:/GitHub/Anythingwhatiwant/features/EmptyLatentStudio/__init__.py:270).

## 5. 확인한 결함과 현재 구현의 제한

| 구분 | 확인 내용 | 영향 |
|---|---|---|
| 조건부 코드 결함 | Model Studio가 diffusion으로 전환되어도 이전 checkpoint 이름이 남으면 context의 source가 그 이름을 선택 | 실제 모델 로딩은 맞지만 기록되는 모델 정보가 잘못될 수 있음. 이미지 기반 복원 전에 수정 필요 |
| 저장 계약 차이 | System Prompt Library는 본문 snapshot, Prompt Card Library는 로컬 카드와 revision 참조 | 다른 PC에 이미지·워크플로만 옮겨도 카드 내용을 복원할 수 있다고 보장할 수 없음 |
| 자동 설정과 재현 | Sampler AUTO는 실행 시 현재 library/binding을 다시 조회 | 재현용 워크플로는 실제 사용한 recipe를 구체 값으로 고정해야 함 |
| 문자열 연결 범위 | 일부 작성 노드는 무선 공급원이지만 자기 입력의 자동 연결 규칙은 없음 | 원클릭 삽입 시 어느 입력에 연결할지 구체적인 동작 필요 |
| 문서 차이 | Seed Memory의 랜덤 확정 시점, Empty Latent의 이전 무선 입력 설명, Resolution의 미저장 draft 보존 설명이 현재 코드와 다름 | 문서를 그대로 구현 사양으로 사용할 수 없음 |
| 문서 차이 | README의 Image Refiner 설명은 현재 REFINE/OBJECT FIX 역할 구분과 다름 | 후처리 모델 의존성을 잘못 안내할 수 있음 |
| 문서 차이 | Upscale의 옛 copy-state v3 설명과 현재 native 입력 직렬화 방식이 다름 | 신규 그래프를 만들 때 과거 저장 형식을 사용하지 않아야 함 |

Model Studio 결함은 `_normalize_bundle` → `_build_model_studio_context` 순수 함수 호출로 재현했다. 예를 들어 diffusion을 `flux1-dev.safetensors`로 선택했어도 이전 `checkpoint_name=old-checkpoint.safetensors`가 남으면 context가 `diffusion_model:old-checkpoint.safetensors`라고 기록한다. `_load_bundle`은 source_kind로 분기하므로 실제 로딩 모델까지 잘못된다는 뜻은 아니다.

근거: [두 이름을 보존하는 정규화](C:/GitHub/Anythingwhatiwant/features/ModelStudio/__init__.py:461), [실제 로딩](C:/GitHub/Anythingwhatiwant/features/ModelStudio/__init__.py:1135), [잘못된 source 선택](C:/GitHub/Anythingwhatiwant/features/ModelStudio/__init__.py:1300).

Generation Archive는 실제 실행값을 저장용 워크플로 복사본에 반영하는 기반도 갖추고 있다. 이 부분은 이미지에서 다시 워크플로를 여는 목적과 직접 맞는다. 다만 JPEG의 EXIF 용량 한도 때문에 workflow 등을 생략할 수 있고, 동적 문자열의 계보를 모두 복원하지는 못한다. 또한 큰 모델의 최초 SHA256 계산은 저장 시간을 늘릴 수 있다. Preview AUTO는 기본 VAE 결과를 보고 Archive AUTO는 후처리를 우선하므로, 후처리까지 포함한 결과를 보여줄 때는 미리보기 공급원도 명확하게 정해야 한다. 상세 근거는 출력 부록에 있다.

## 6. 현재 AWIW-WEB와 연결된 범위

현재 워크스페이스는 실제 ComfyUI를 iframe으로 유지한다. 갤러리의 기존 워크플로 보내기는 Comfy의 사용자 워크플로 폴더에 JSON을 저장하며, 캔버스에 즉시 노드를 추가하거나 해당 그래프를 여는 브리지는 아직 없다.

AWIW-WEB의 일반 workflow 변환기는 live schema, widget 값, 명시 연결을 읽지만 AWIW의 queue 시점 무선 처리기를 실행하지 않는다. 서브그래프, bypass/reroute, 일부 사용자 정의 컨트롤도 제한한다. 따라서 이것을 그대로 AWIW 팩 전용 생성기의 실행 경로로 사용해서는 기능이 일치하지 않는다.

갤러리에는 프롬프트·seed·steps·CFG·sampler·scheduler·크기와 모델 참조를 읽는 기반이 있다. 하지만 **메타데이터를 AWIW 노드 그래프로 만드는 기능은 아직 없다.** 정규화된 모델 참조에는 LoRA 강도까지 모두 들어 있지 않으므로 원본 태그·워크플로·추가 추출도 확인해야 한다.

근거: [워크스페이스](../src/comfy-workspace.js#L122), [워크플로 파일 전달](../backend/comfy.mjs#L186), [일반 변환기](../backend/comfy-workflows.mjs#L21), [갤러리 메타데이터 파서](../backend/gallery-metadata.mjs).

## 7. 조사에 근거한 다음 작업 제안

구현을 시작할 때는 현재 Comfy 캔버스와 팩의 실행 체계를 유지하면서 웹에서 실제 노드 생성·그래프 로드를 요청하도록 연결하는 것이 적합하다. 기존 노드 UI는 Comfy app/api, graph, widget, 실행 이벤트에 결합되어 있으므로 바깥 웹으로 DOM 패널만 옮겨도 같은 노드가 되지 않는다.

작업 순서는 다음처럼 좁게 잡을 수 있다.

1. 확인된 모델 context 오류와 문서 차이를 정리한다.
2. 노드 한 개를 실제 캔버스에 추가하고, 저장·재로드·복사 후에도 값과 무선 선택이 유지되는지 검증한다.
3. 한 모델 계열의 최소 AWIW 워크플로를 만들고 실제 생성까지 검증한다. 파일 준비 상태와 실제 실행 성공을 별도로 표시한다.
4. 같은 캔버스에 두 기본 구성을 넣어도 서로의 모델·프롬프트·seed를 잘못 가져오지 않는지 확인한다. 단순 시각적 그룹을 실행 범위로 가정하지 않는다.
5. 기존 워크플로가 있는 이미지 열기와, 메타데이터만 있는 이미지로 새 기본 구성을 만드는 기능을 순서대로 연결한다. 후자는 원래 그래프의 완전 복원과 구분한다.

새 노드를 계속 추가할 계획을 고려하면 20개 목록을 여러 화면에 복제하는 방식은 피해야 한다. 현재 canonical ID·schema·내부 노드 구분을 기반으로 설치된 노드를 확인하고, 노드를 추가하는 기능과 검증된 모델별 워크플로 구성을 분리하는 것이 좋다. 신규 노드는 기존 공급원/입력 규칙과 저장·복원 테스트에 추가할 수 있어야 한다. 자동으로 발견한 schema만으로 모든 새 노드의 올바른 연결법까지 추론할 수 있다고 가정하지 않는다.

## 8. 검증 범위

기존 테스트를 파일별로 실행했다. 프리셋·카드 저장을 다루는 테스트는 격리된 임시 디렉터리와 fake 객체를 사용했다. 제품 코드·사용자 모델·라이브러리·프리셋은 변경하지 않았다.

| 범위 | 결과 |
|---|---|
| 공통 무선·이전 워크플로 변환·서브그래프 프런트 harness | 6개 파일 통과 |
| canonical migration/policy Python | 19개 테스트 통과 |
| 팩 계약 Python | 기본 Python 의존성 오류 후 기존 Comfy Python으로 12개 통과 |
| 생성 노드 Python | 118개 중 86개 통과, 32개 skip |
| 생성 노드 프런트 harness | 8개 파일 통과 |
| 텍스트·값 Python | 환경 변경 재검증 포함 고유 179개 중 106개 통과, 73개 skip |
| 텍스트·값 프런트 harness | 9개 파일 통과 |
| 출력·후처리 Python | 9개 파일의 182개 테스트 통과, skip 없음 |
| 출력·후처리·캔버스 프런트 harness | 10개 파일 통과 |

skip은 일반 Python에 Comfy V3 API 등이 없어서 실행하지 못한 항목이다. Generator behavior 재검증은 29/29 통과했지만 팩 import 테스트에서 optional service의 torch 재import 오류 로그가 있어, 이를 모든 관리 서비스의 정상 로드 증거로 쓰지는 않는다.

프런트 harness는 mock DOM/Comfy 환경이다. 실제 브라우저 캔버스와 GPU 생성, 모든 모델 조합, 사용자 설치본 전체의 정상 동작을 검증했다는 뜻은 아니다. 원본 저장소에는 조사 전부터 있던 `docs/architecture/control-center-platform-v1-design_2026-08-13.md` 변경만 남아 있는 것을 확인했다.

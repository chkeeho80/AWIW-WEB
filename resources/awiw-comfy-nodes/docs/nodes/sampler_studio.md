# Sampler Studio

`Anythingwhatiwant`에 포함된 컴팩트 기본 샘플러 노드입니다. ComfyUI의 기본
KSampler 샘플링 경로를 유지하면서 `AUTO / PRESET / CUSTOM`, 모델 감지,
사용자 프리셋과 노드별 실시간 latent preview 제어를 한 패널에 모읍니다.

## 설치

이 모듈은 따로 설치하지 않습니다. 상위 `Anythingwhatiwant` 폴더 전체를
`ComfyUI/custom_nodes/`에 넣고 ComfyUI를 다시 시작하면 함께 불러와집니다.

## 인터페이스

- 노드 위치: `Add Node > Anythingwhatiwant > Sampling > Sampler Studio`
- 입력: `model`, `positive`, `negative`, `latent_image`, 선택형 `seed`
- 출력: `latent`
- 접힌 패널에는 현재 모드, 실제 적용 recipe, 모델 감지 결과와 preview 상태가
  표시됩니다.
- recipe 카드 아래의 Seed 카드에는 다음/마지막 실행 시드와 `FIX/RND` 상태가
  표시됩니다. 숫자를 직접 입력·붙여넣기할 수 있고 복사 아이콘으로 실제 실행 시드를
  복사할 수 있습니다.
- `configure`를 펼치면 모드, steps, CFG, sampler, scheduler, denoise,
  사용자 프리셋 저장·수정·삭제와 현재 모델 소스 바인딩을 설정할 수 있습니다.

Seed 숫자 입력과 마지막 실행값의 복사·저장은 브라우저에서 정확히 표현하는 정수 범위
`0..9007199254740991`을 사용합니다. 이 범위의 큰 값도 입력·실행·워크플로 복원에서
잘라내거나 반올림하지 않습니다. 잘못된 숫자 입력은 기존 위젯 값을 바꾸지 않습니다.
Seed Memory 노드의 별도 `2^50` 실행·히스토리 범위는 그대로 유지합니다.
숫자 기반 브라우저 통신에서 정확성을 확인할 수 없는 더 큰 실행 Seed는 마지막 Seed로
표시·복사·저장하지 않습니다. 백엔드 API의 Python 정수 검증은 native uint64 범위를
실수 변환 없이 검사하며, 브라우저의 전체 uint64 편집 기능과는 구분합니다.
- `MODEL SOURCE`는 기본 `Auto` 외에 중첩·형제 subgraph를 포함한 현재 워크플로
  전체의 활성 `MODEL` 출력 슬롯을 보여줍니다. Model Studio의 기본/보조 모델,
  여러 LoRA Studio와 일반 외부 노드의 출력도 노드와 슬롯 단위로 직접 고를 수
  있습니다. Set/Get은 경로를 전달하는 relay이므로 소스 후보에서는 제외됩니다.

`MODEL SOURCE`에서 고른 값은 노드 ID만이 아니라 subgraph locator, 출력 번호와
출력 이름까지 함께 저장되며 복원할 때 번호와 이름을 모두 확인합니다. 따라서
같은 노드에 MODEL 출력이 여러 개 있어도 같은 슬롯만 찾습니다. 저장된 노드나
정확한 출력 슬롯이 사라지거나 출력 순서·이름이 달라지면
`MISSING`으로 표시하고 다른 모델로 조용히 대체하지 않습니다. 이때 새 소스를
고르거나 `Auto`를 선택하면 저장된 선택을 초기화할 수 있습니다. Model Studio의
보조 모델 파일이 비어 있으면 안전한 기본 모델 복제 출력은 선택 목록에서 숨깁니다.

실제 `model` 선이 연결되어 있으면 그 선이 언제나 최우선이며 `MODEL SOURCE` 선택은
`Explicit MODEL wire`로 잠깁니다. 선을 제거하면 이전에 저장한 수동 선택이 다시
사용됩니다. `Auto`는 Sampler가 있는 로컬 그래프부터 각 조상 그래프까지 가까운
범위를 순서대로 확인합니다. 같은 범위에서는 유일한 활성 LoRA Studio를 먼저 쓰고,
그것이 없으면 유일한 Model Studio의 기본 모델 출력을 사용합니다. 조상 범위까지
후보가 없을 때만 형제·하위 subgraph를 포함한 워크플로 전체의 유일한 후보를
마지막 fallback으로 사용합니다.

`seed` 입력에 외부 시드 노드를 연결하면 Seed 카드의 로컬 숫자와 `FIX/RND` 제어가
자동으로 잠깁니다. 같은 그래프 범위에 활성 `Seed Memory`가 정확히 하나이고
실제 선이 없으면 큐 직전에 무선으로 연결합니다. 후보가 둘 이상이면 임의 선택하지
않고 공급자를 고르라는 오류를 냅니다. 로컬 시드와 ComfyUI의
`control after generate` 값은 숨은 기본 위젯으로 그대로 직렬화되므로 복사·복원과
PNG/WebP 워크플로 복원에서도 유지됩니다.

## 세 가지 모드

- `CUSTOM`: 노드에 적은 값을 그대로 사용합니다.
- `PRESET`: 선택한 저장 recipe의 값을 사용합니다.
- `AUTO`: 정확한 사용자 모델 바인딩 → 정확한 모델 파일명 → 런타임 모델군 →
  노드의 CUSTOM 값 순서로 해석합니다.

직접 연결된 Checkpoint/UNET 로더, 일반 MODEL 패스스루, Reroute와 유일한
Set/Get 경로뿐 아니라 Anything Everywhere가 `graph.extra.ue_links`에 공개한
가상 MODEL 연결도 실행 전에 추적합니다. 따라서 `로더 → Anything Everywhere →
LoRA Manager → Set/Get → Sampler Studio` 구성에서도 로더 파일을 바꾸면 AUTO 예상
recipe가 갱신됩니다. 정확한 파일명 recipe나 사용자 바인딩이 있으면 `EXPECTED`로
표시합니다. 여러 모델이 합쳐졌거나 subgraph 등으로 출처를 확정할 수 없으면 임의로
20 steps/CFG 8을 보여주지 않고 `PENDING`으로 둡니다. 이 경우 실행 시점의 백엔드
판정이 최종 권위이며, 큐 직후 가상 연결이 복원되어도 확인된 `EFFECTIVE` 값은
사라지지 않습니다.

실행 후에는 어떤 모델과 규칙이 선택되었는지, 실제 적용된
steps·CFG·sampler·scheduler·denoise가 무엇인지 `EFFECTIVE`로 표시됩니다.
AUTO/PRESET/CUSTOM을 오가도 마지막 감지 결과와 사용자가 작성한 CUSTOM draft는
서로 덮어쓰지 않습니다. CUSTOM을 처음 열 때만 현재 보이는 AUTO recipe를 편집
초깃값으로 가져옵니다.

## 내장 recipe와 출처

현재 ComfyUI에 필요한 sampler와 scheduler가 존재할 때 다음 recipe를 제공합니다.

- `ComfyUI Default`: 기본 KSampler의 보수적인 시작값이며 제작사 권장값이라는
  의미는 아닙니다.
- `ComfyUI Official - SD 1.5`: ComfyUI 공식 기본 workflow.
- `ComfyUI Official - FLUX.1 dev`: ComfyUI 공식 FLUX dev workflow.
- `ComfyUI Official - FLUX.1 schnell`: ComfyUI 공식 FLUX schnell workflow.
- `ComfyUI Official - Krea-2 Turbo`: ComfyUI 공식 Krea-2 Turbo workflow.

각 내장 레코드는 원본 workflow URL과 근거 메모를 보존합니다. Krea-2 Turbo는
다른 Krea-2 계열까지 같은 설정이라고 가정하지 않고 정확한 공식 파일명일 때만
자동 선택합니다.

SDXL의 공식 예제는 Base/Refiner 2단계이고, Chroma는 별도의 beta sigma 설정,
Qwen Image는 모델 sampling shift가 필요합니다. 기본 KSampler 한 개로 완전히
재현할 수 없는 이 세 계열은 V1 자동 recipe에 억지로 포함하지 않았습니다.

## 사용자 프리셋

사용자 프리셋은 ComfyUI 사용자 폴더 아래에 저장됩니다.

```text
Anythingwhatiwant/SamplerStudio/sampler_presets.json
```

따라서 팩을 업데이트하거나 다시 복사해도 사용자 데이터가 모듈 소스와 분리되어
유지됩니다. 저장은 원자적 파일 교체와 revision 검사를 사용해 여러 탭의 오래된
편집기가 최신 내용을 조용히 덮어쓰지 못하게 합니다. `PRESET`에서는 사용자
프리셋과 내장 recipe 모두 수치와 설명을 수정한 뒤 `Update selected`로 갱신할 수
있습니다. 내장 recipe 수정값은 공식 원본과 분리된 override로 저장되므로
`Reset defaults`로 언제든 원래 값으로 돌아갈 수 있습니다. `CUSTOM`은 새
프리셋을 만드는 `Save new` 전용 편집 공간이라 프리셋 목록을 잘못 눌러 모드가
바뀌지 않습니다. 기존 v1 저장 파일은 처음 읽을 때 레코드와 바인딩을 보존한 채
override를 지원하는 v2로 정규화됩니다.

저장한 override의 sampler 또는 scheduler가 현재 런타임에서 사라진 경우에도 그
원본 값은 삭제하거나 화면에 보이는 기본값으로 덮어쓰지 않습니다. 실행 카드에는
사용 가능한 내장 기본값 fallback을 표시하고, 편집란에는 보존된 override를 따로
보여줍니다. 사용 가능한 항목으로 고쳐 `Update selected`하거나 `Reset defaults`로
공식 원본을 복원할 수 있습니다.

프리셋 API는 `/anythingwhatiwant/sampler-presets` 한 경로를 사용합니다.

- `GET`: 현재 라이브러리와 revision을 가져옵니다.
- `POST`: 사용자 프리셋을 새로 저장하거나 선택 항목을 갱신합니다.
- `DELETE`: 현재 revision을 확인한 뒤 사용자 프리셋을 삭제하거나 내장 recipe의
  override만 초기화합니다.

## 실시간 미리보기

`PREVIEW ON`은 ComfyUI의 기본 latent preview callback을 사용합니다.
`PREVIEW OFF`는 중간 latent 이미지를 디코딩하고 브라우저로 보내는 작업만 생략하며
실행 step 진행률은 계속 보고합니다. 전역 preview 설정을 바꾸지 않으므로 다른
샘플러 노드와 동시에 실행되어도 서로 설정을 건드리지 않습니다.

Preview 토글은 configure 편집 필드와 섞이지 않도록 패널 헤더에 있으며, 샘플링
recipe나 최종 latent 결과에는 영향을 주지 않습니다.

샘플러가 실제 실행 중일 때는 패널의 둥근 테두리를 따라 작은 빛이 이동합니다.
또한 워크플로 실행 중에는 Anythingwhatiwant DOM 노드들의 제목 아이콘이 공용
실행 상태를 한 번만 구독해 가벼운 3D 회전으로 동작을 알립니다. 운영체제의
`prefers-reduced-motion` 설정이 켜져 있으면 두 모션 모두 정적인 강조로 대체됩니다.

## 저장과 재현

매 실행마다 AUTO/PRESET에서 확정된 recipe, 모델 소스·모델군과 선택 이유를
queue-local runtime metadata로 전달합니다. `Generation Archive`가 같은 이미지
계보에 있으면 PNG/WebP의 저장용 prompt와 workflow를 실제 적용값의 CUSTOM
스냅샷으로 바꿉니다. 이후 사용자 프리셋 파일이 변경되어도 저장 이미지를 다시
열었을 때 당시 steps·CFG·sampler·scheduler·denoise를 그대로 확인할 수 있습니다.

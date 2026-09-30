# Image Refiner

Image Refiner는 한 노드 안에서 세 가지 서로 다른 처리를 제공합니다.

- `POLISH`: 생성 없이 원본의 미세 디테일과 국소 대비를 다듬습니다.
- `REFINE`: 전체 이미지의 img2img 후보를 한 번 생성한 뒤, 원본과 일치하는 미세
  명도 디테일만 원본 위에 옮깁니다.
- `OBJECT FIX`: SAM3로 선택한 대상을 찾고, 이미지별 마스크 소속을 유지한 채 국소
  생성·합성합니다.

공개 노드 이름과 canonical ID는 모두 `Image Refiner`를 기준으로 합니다. 이전
워크플로는 로드 시 전용 마이그레이션 계층이 현재 형식으로 변환합니다.

## 세 가지 모드

### POLISH

확산 모델, VAE 샘플링, Lotus, ControlNet, SAM3를 실행하지 않습니다. RGB 각 채널을
직접 세게 샤픈하지 않고, 명도에서 미세·중간 스케일 디테일을 분리해 다음 보호 장치를
적용합니다.

- 평탄한 영역의 노이즈 증폭 억제
- 밝은 하이라이트와 어두운 섀도의 클리핑 억제
- `tanh` 소프트 리미터를 통한 과도한 헤일로 억제
- 원본 색차 유지

초기 `POLISH STRENGTH`는 `0.55`입니다. 프리셋은 `NATURAL 0.35`,
`VISIBLE 0.65`, `STRONG 1.00`입니다. 이 모드는 원본에 없던 의미론적 디테일을
만들 수는 없습니다.

### REFINE

입력 이미지 전체를 VAE 인코딩해 img2img 후보를 한 번 생성합니다. 후보 이미지를 그대로
출력하지 않고, 후보가 원본보다 새로 추가하거나 같은 방향으로 강화한 미세·중간 명도
디테일을 구조 일치도에 따라 가중해 원본에 더합니다. 후보의 국소 디테일 활동량이
원본보다 줄지 않은 곳에서는 제한된 고주파 차이도 함께 받아들여, 기존 질감의 모양을
바꾼 유효한 생성 디테일이 모두 사라지지 않게 합니다. 후보가 흐리게 만든 디테일은
옮기지 않으며 출력의 바탕, 저주파 톤과 색은 원본입니다.

초기값은 다음과 같습니다.

- `CHANGE AMOUNT` (`denoise`): `0.28`
- `DETAIL AMOUNT`: `0.90`
- `STRUCTURE LOCK`: `0.80`

프리셋은 다음 세 값을 함께 바꿉니다.

| 프리셋 | Change | Detail | Lock |
|---|---:|---:|---:|
| NATURAL | 0.18 | 0.45 | 0.92 |
| VISIBLE | 0.28 | 0.90 | 0.80 |
| STRONG | 0.38 | 1.15 | 0.70 |

`REFINE`은 생성형 모드입니다. 구도와 색의 이동을 크게 제한하지만, 생성된 미세 선이나
질감까지 원본과 동일하다고 보장하지는 않습니다. Lotus, Depth ControlNet, SAM3는 이
모드에서 사용하지 않습니다. `CHANGE AMOUNT` 또는 `DETAIL AMOUNT`를 `0`으로 두면
샘플러를 실행하지 않고 원본과 빈 마스크를 반환합니다.

VISIBLE 이상으로 실행했는데 최종 픽셀 변화가 여전히 매우 적으면 성공으로만
포장하지 않고 패널에 `WEAK / SUBTLE`을 표시합니다. 이때는 `DETAIL AMOUNT`나
`CHANGE AMOUNT`를 올려 다시 비교할 수 있습니다.

### OBJECT FIX

SAM3는 픽셀을 개선하지 않고 대상 위치만 검출합니다. 단일 이미지에서는 검출된 마스크를
`MAX REGIONS` 한도 안에서 하나로 합칩니다. 배치에서는 SAM3가 반환한 이미지별 union
마스크를 사용해 서로 다른 프레임의 영역이 섞이지 않게 하며, 이 경우 개별 객체 정보가
이미 합쳐져 있으므로 `MAX REGIONS`는 적용되지 않습니다. 처리 크롭은 배치 전체 활성
마스크를 포함하는 공통 영역이며, 샘플러는 배치에 대해 한 번 실행됩니다. 대상 위치가
프레임마다 크게 다르면 단일 이미지 실행보다 넓은 크롭을 사용할 수 있습니다. 결과는 각
프레임의 feather 마스크로 원본에 합성되고, 마스크가 없는 프레임은 원본을 그대로 유지합니다.

새 노드의 기본 대상은 `FACE`입니다. `ALL`은 person, face, hand, eye 프롬프트를 함께
검출하는 무거운 선택이며 자동 기본값이 아닙니다.

초기 주요 값은 `THRESHOLD 0.40`, `MASK REFINE 1`, `MAX REGIONS 8`,
`DENOISE 0.28`, `GUIDE SIZE 512`, `MAX SIZE 1024`, `PADDING 72`,
`MASK GROW 0`, `FEATHER 20`입니다. 프리셋은 다음 값을 바꿉니다.

| 프리셋 | Denoise | Depth lock |
|---|---:|---:|
| NATURAL | 0.25 | 0.90 |
| VISIBLE | 0.35 | 0.80 |
| STRONG | 0.45 | 0.70 |

`DEPTH LOCK` 범위는 기존 워크플로 값 호환을 위해 `0~10`을 유지하지만, 기본값과 세
프리셋은 모두 `1` 이하를 사용합니다.

호환되는 Lotus-D와 Depth ControlNet이 있으면 깊이 가이드를 추가합니다. 없거나 모델
계열이 맞지 않으면 원본 픽셀을 VAE 인코딩한 source-latent 마스크 보정으로 실행합니다.
finalizer 안의 Depth ControlNet 적용 또는 guided sampling 단계에서 오류가 나도 같은
source-latent 경로를 한 번 시도합니다.

## 모델과 자산

| 모드 | 필수 | 선택 |
|---|---|---|
| POLISH | 처리할 IMAGE | 없음 |
| REFINE | 서로 호환되는 MODEL, positive/negative conditioning, VAE | 이 노드 전용 checkpoint 또는 diffusion model |
| OBJECT FIX | REFINE과 같은 생성 입력, 공식 SAM3.1 multiplex 체크포인트 | 호환되는 Lotus-D, Lotus VAE, 같은 모델 계열의 Depth ControlNet |

SAM3 체크포인트:

- `sam3.1_multiplex_fp16.safetensors`
- `ComfyUI/models/sam3` 또는 `ComfyUI/models/checkpoints`

선택적 깊이 잠금 자산:

- Lotus-D
  [`lotus-depth-d-v1-1.safetensors`](https://huggingface.co/Comfy-Org/lotus/blob/main/lotus-depth-d-v1-1.safetensors)
  → `ComfyUI/models/diffusion_models`
- Lotus VAE `vae-ft-mse-840000-ema-pruned.safetensors`
  → `ComfyUI/models/vae`
- 대상 모델 계열과 호환되는 Depth ControlNet
  → `ComfyUI/models/controlnet`

Lotus-G는 이 노드가 사용하는 네이티브 Lotus-D 그래프와 호환되지 않으므로 목록에서
제외됩니다. Lotus-D와 Lotus VAE가 있어도 Depth ControlNet 계열이 현재 보정 모델과
맞지 않으면 깊이 잠금은 비활성화됩니다. 이 팩은 모델 파일을 배포하지 않습니다.

## Krea2와 Depth ControlNet

Krea2는 SDXL 모델이 아닙니다. 따라서
`diffusers_xl_depth_full.safetensors` 같은 SDXL Depth ControlNet을 Krea2에
강제로 적용하지 않습니다.

- `REFINE`은 원래 Depth ControlNet을 사용하지 않으므로 Krea2의 일반 img2img 실행
  가능 여부와 입력 conditioning/VAE 호환성만 영향을 받습니다.
- `OBJECT FIX`는 SAM3 검출을 계속 사용하지만 SDXL 깊이 잠금은 건너뛰고 source-latent
  마스크 보정으로 실행합니다.

Depth ControlNet 계열 판정은 파일명과 런타임 모델 계열을 이용한 보수적인
best-effort 검사입니다. 현재 확실히 식별 가능한 SDXL·SD 1.5 조합만 허용합니다.
Flux는 Flux2 등의 오탐 위험 때문에 현재 비활성화하며, 그 밖에 알 수 없는 조합도
source-latent 경로를 사용합니다.

## 보정 모델 선택

- `SOURCE`: 무선으로 받은 입력 MODEL을 그대로 사용합니다.
- `CHECKPOINT`: 이 노드에서만 사용할 별도 체크포인트의 MODEL 출력을 사용합니다.
- `DIFFUSION`: 이 노드에서만 사용할 별도 diffusion MODEL을 사용합니다.

로컬 보정 모델 선택은 MODEL만 교체합니다. positive/negative conditioning과 VAE는
입력값을 계속 사용하므로 같은 모델 계열이어야 합니다. 호환되지 않는 조합은 런타임
안전장치가 결과를 버리거나 fallback하지만, 품질 좋은 보정을 보장하지는 않습니다.

## AUTO 샘플링

`AUTO`와 `SOURCE`를 함께 사용하면 Sampler Studio가 판정한 `steps`, `CFG`,
`sampler`, `scheduler`를 재사용합니다. Image Refiner의 img2img 편집 강도인
`denoise`는 언제나 로컬 값을 유지합니다.

별도 `CHECKPOINT` 또는 `DIFFUSION` 모델을 고르면 `AUTO`는 상류 모델의 레시피를
상속하지 않고, 화면에 보이는 값을 `LOCAL MANUAL` fallback으로 사용합니다. Sampler
Studio 정보가 없거나 모호해도 같은 로컬 fallback을 사용합니다.

## 선 없는 자동 연결

명시적으로 연결한 선이 있으면 그 연결이 우선합니다. 비어 있는 입력은 큐에 넣기 직전
실행 프롬프트에서만 연결되며, 저장된 캔버스는 선 없는 상태를 유지합니다.

| Image Refiner 입력 | 기본 공급자 |
|---|---|
| IMAGE | VAE Decode Studio |
| MODEL | LoRA Studio의 유효 MODEL, 없으면 Model Studio |
| positive / negative | Prompt Encoder |
| VAE | Model Studio |
| seed | Seed Memory |

노드 상단의 `IMAGE SOURCE` 선택기는 IMAGE 선을 그리지 않고도 입력 이미지를 고를 수
있습니다. `AUTO`는 활성 `VAE Decode Studio` 출력이 정확히 하나일 때만 그 출력을
사용합니다. 수동 목록에는 AWIW 노드뿐 아니라 제3자 노드의 모든 IMAGE 출력 슬롯이
각각 표시되므로, 같은 노드의 여러 IMAGE 출력도 원하는 슬롯을 정확히 고를 수 있습니다.

수동 선택은 워크플로에 저장되어 다시 열어도 복원됩니다. 저장된 노드나 출력 슬롯이
사라졌다면 `MISSING`으로 표시하고 다른 후보로 조용히 대체하지 않습니다. 이때
`AUTO`를 다시 고르면 저장 선택을 지울 수 있습니다. 실제 IMAGE 선을 연결하면 그 선이
항상 최우선이며 선택기는 비활성화됩니다.

같은 그래프와 상위 subgraph 범위를 먼저 찾고, 다른 범위에는 활성 공급자가 정확히 하나일
때만 연결합니다. 후보가 여러 개면 저장된 공급자 선택이 필요합니다. Image Refiner의
IMAGE 출력은 조건이 모호하지 않을 때 Generation Archive의 우선 이미지 공급자로도
사용됩니다.

공개 스키마는 세 모드가 공유하므로 MODEL, conditioning, VAE 입력을 항상 유지합니다.
다만 `POLISH` 실행 경로는 이 생성 입력을 실제 계산에 사용하지 않습니다.

## 안전 정책과 출력

- `POLISH`, `REFINE`, `OBJECT FIX`는 IMAGE 배치를 입력 순서 그대로 처리하고 같은 배치
  크기의 IMAGE와 MASK를 반환합니다. 단일 마스크·구조 가이드는 배치 전체로 broadcast하며,
  검출 마스크의 배치 크기가 IMAGE와 맞지 않으면 원본과 빈 마스크로 안전하게 복귀합니다.
  구조 가이드의 배치 크기가 맞지 않으면 깊이 잠금만 건너뛰고 source-latent 복구를 계속합니다.
- NaN/Inf, 잘못된 크기, 유효한 원본을 검게 만드는 결과와 샘플링 예외는 버립니다.
- `REFINE` 후보가 원본에서 과도하게 이동했거나 안전하게 옮길 디테일이 거의 없으면
  deterministic `POLISH`로 fallback합니다. 그것도 실패하면 원본을 반환합니다.
- SAM3가 대상을 찾지 못하거나 `OBJECT FIX` 결과가 유효하지 않으면 원본과 빈 마스크를
  반환합니다.
- 선택적 Lotus/ControlNet loader와 Lotus 추론은 확장 그래프에서 finalizer보다 먼저
  실행됩니다. 이 선행 단계 자체가 OOM, 손상된 모델 등으로 중단되면 finalizer의
  source-latent fallback은 실행될 수 없습니다. 사전 설치·계열 검사는 알려진 오류를
  줄이지만 이 런타임 실패까지 복구하지는 않습니다.
- `POLISH`와 성공한 `REFINE`은 전체 크기의 흰 마스크를, 성공한 `OBJECT FIX`는 실제로
  합쳐 처리한 마스크를 반환합니다.
- 중간 확산 프리뷰는 기본 OFF입니다. 프리뷰 표시 여부는 최종 이미지 계산을 바꾸지
  않습니다.

## 모드 계약

지원하는 직렬화 값은 `polish`, `guided_refine`, `object_fix` 세 개뿐입니다. 제거된 개발
초기 모드나 알 수 없는 값은 다른 모드로 조용히 바꾸지 않고 명시적으로 거부합니다.
구형 테스트 워크플로에는 호환 별칭이나 자동 이관을 추가하지 않으며, 현재 노드로 다시
구축합니다.

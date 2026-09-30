# Upscale Studio

Upscale Studio는 설치되어 있는 SeedVR2 모델로 이미지 또는 순서가 있는 IMAGE 배치를 확대하는
Anythingwhatiwant 노드입니다. 기본 `AUTO` 모드는 ComfyUI의 네이티브 SeedVR2
노드 구성을 먼저 사용하고, 사용할 수 없을 때 설치된 호환 SeedVR2 확장 구성을
대신 사용합니다.

이 노드는 모델이나 확장을 자동으로 다운로드하지 않습니다.

## 빠른 사용법

1. `image`에 확대할 이미지 또는 IMAGE 배치를 연결합니다. 선을 연결하지 않으면
   `AUTO` 이미지 소스 선택기가 워크플로의 IMAGE 출력 노드를 찾습니다.
2. `seed`는 외부 시드 노드를 직접 연결할 수 있습니다. 선이 없고 워크플로에
   Seed Memory가 하나뿐이면 Wireless AutoLink가 자동으로 연결합니다.
3. `BACKEND`는 보통 `AUTO`로 둡니다.
4. 네이티브 경로의 `CORE MODEL`과 `CORE VAE`, 또는 확장 경로의
   `EXTERNAL MODEL`과 `EXTERNAL VAE`를 선택합니다.
5. `2×`, `4×`, `CUSTOM` 중 배율을 고르고 실행합니다.

배치 크기가 2 이상이면 입력 순서와 개수를 유지합니다. `CORE`는 서로 다른
이미지가 시간축으로 섞이지 않도록 한 장씩 독립 SeedVR2 그래프로 처리한 뒤
다시 배치로 결합합니다. `EXTERNAL`은 확장의 one-frame 청크를 사용해 같은 의미를
유지합니다. 두 경로 모두 연결되거나 로컬에서 정한 하나의 공개 seed를 사용합니다.

## 이미지 소스 선택

명시적으로 연결한 `image` 입력이 항상 우선합니다. 선이 없을 때 프런트엔드의
이미지 소스 선택기는 다음 순서로 소스를 정합니다.

1. 사용자가 저장해 둔 수동 IMAGE 출력
2. 워크플로에 하나뿐인 Image Refiner 출력
3. 워크플로에 하나뿐인 VAE Decode Studio 출력

후보가 여러 개라면 드롭다운에서 정확한 노드와 출력 슬롯을 선택할 수 있습니다.

## 백엔드

### AUTO

네이티브 SeedVR2 구성과 필요한 모델 파일을 사용할 수 있으면 `CORE`를
선택합니다. 그렇지 않으면 설치된 호환 SeedVR2 확장의 구성과 물리 모델 파일을
확인해 `EXTERNAL`을 선택합니다. 어느 쪽도 준비되지 않았으면 필요한 항목을
알리는 오류를 냅니다.

### CORE

ComfyUI의 네이티브 노드로 다음 내부 그래프를 확장해 실행합니다.

`UNETLoader → ImageScaleBy → SeedVR2Preprocess → VAEEncodeTiled → SeedVR2Conditioning → KSampler → VAEDecodeTiled → SeedVR2PostProcessing`

- SeedVR2 모델: `ComfyUI/models/diffusion_models` 아래에서 이름에
  `seedvr`가 포함된 비-GGUF 파일
- VAE: `ComfyUI/models/vae` 아래에서 이름에 `seedvr` 또는 `ema_vae`가
  포함된 비-GGUF 파일
- 기본 샘플링: 1 step, CFG 1, Euler, Simple
- SeedVR2는 one-step으로 증류된 복원 모델입니다. 따라서 1 step과 CFG 1은
  저품질 고속 설정이 아니라 정상 추론 레시피입니다. 외부 확장도 같은 값을
  내부에서 고정해 사용합니다.
- Attention: ComfyUI 프로세스의 전역 attention backend를 그대로 사용합니다.
  SageAttention2는 ComfyUI를 `--use-sage-attention`으로 시작했을 때
  네이티브 SeedVR2에도 적용됩니다. 이 값은 노드별로 바꾸지 않습니다.
- 모델 정밀도: 선택한 safetensors의 실제 헤더와 현재 GPU·ComfyUI 기능을
  실행 시 확인합니다. 검증된 E4M3 FP8 SeedVR2 모델은 CORE 로더에서만
  호환 `fp8_e4m3fn` 경로를 명시해, 프로세스 전역 `--force-fp16` 때문에
  모델이 FP16으로 두 배 가까이 펼쳐지는 것을 방지합니다. FP32/BF16이나
  모델별 FP16처럼 사용자가 직접 지정한 정밀도, 혼합 정밀도 모델, 지원되지
  않는 GPU·ComfyUI에서는 전역 설정을 우회하지 않고 `default`를 유지합니다.
  선택된 경로는 실행 상태의 `weight_dtype` 정보로 확인할 수 있습니다.
- 모델 저장 위치: 네이티브 SeedVR2 7B 모델은 SSD/NVMe에 두는 것을
  권장합니다. `extra_model_paths`로 연결된 회전식 HDD에서는 약 7.7 GiB 모델의
  콜드 재읽기 시간이 전체 실행을 지배할 수 있으며, OS 파일 캐시가 준비된
  단독 테스트와 실제 워크플로의 콜드 실행 시간이 크게 달라질 수 있습니다.

### EXTERNAL

설치된 호환 SeedVR2 확장의 `SeedVR2LoadDiTModel`,
`SeedVR2LoadVAEModel`, `SeedVR2VideoUpscaler` 구성을 확장해 실행합니다.
등록된 `seedvr2` 모델 경로나 `ComfyUI/models/SEEDVR2`에 실제로 존재하는
파일만 목록에 표시하므로, 선택 과정에서 확장의 모델 레지스트리 다운로드를
유발하지 않습니다.

`DEVICE`, `OFFLOAD`, `CACHE MODEL`, `BLOCKS TO SWAP`, `ATTENTION`은
EXTERNAL 경로에서만 사용합니다. 확장이 `sageattn_2`를 제공하고 설치된
`sageattention` 패키지에 가변 길이 진입점이 있으면 새 노드는 이를 기본으로
선택하며, 그렇지 않으면 `sdpa`를 사용합니다. `CACHE MODEL`을 켤 때는
OFFLOAD 장치를 `none`이 아닌 값으로 선택해야 합니다. `BLOCKS TO SWAP`의
기본값은 32입니다.

최신 ComfyUI V3 스키마를 쓰는 외부 확장의 콤보 옵션도 읽으므로, 설치된
확장이 제공하는 `sdpa`, FlashAttention, SageAttention2/3 선택지를 그대로
표시합니다.

## 배율과 크기 제한

- `2×`, `4×`: 고정 배율
- `CUSTOM`: 1.0~8.0 배율
- `MAX EDGE`: 결과 이미지의 긴 변 최대값이며 기본값은 4096입니다.
- `MAX EDGE = 0`: 긴 변 제한을 사용하지 않습니다.

요청한 배율이 `MAX EDGE`를 넘으면 종횡비를 유지한 채 실제 배율을 낮춥니다.
실행 후 패널에 입력 크기, 목표 크기, 요청 배율과 실제 배율, 사용한 백엔드가
표시됩니다.

## 타일과 색상 보정

- `TILE SIZE`: 기본 1024
- `TILE OVERLAP`: 기본 128이며 TILE SIZE보다 작아야 합니다.
- `COLOR CORRECTION`: `lab`, `wavelet`, `adain`, `none`

작은 타일은 VRAM 사용량을 줄일 수 있지만 VAE 호출 횟수를 크게 늘려 처리 시간이
길어질 수 있습니다. 1024/128을 속도 우선 기본값으로 사용하고, VRAM이 부족할
때만 512/128로 낮추는 것을 권장합니다.

## 복사와 서브그래프

패널 설정은 복사 상태 `awiw_upscale_studio_state` 버전 3으로 저장되며,
현재 버전 3 상태만 복원합니다.
AWIW 서브그래프 브리지는 핵심 모드 값을 전달하고, Wireless AutoLink는 이미지
소스 후보를 노드 패널에 제공하며 미연결 `seed` 입력에는 하나뿐인 Seed Memory를
자동 연결할 수 있습니다.

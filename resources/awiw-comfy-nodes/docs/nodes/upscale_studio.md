# Upscale Image

그림이나 여러 장의 그림(IMAGE 배치)을 키우는 노드입니다. 영상은 [Upscale Video](video_upscale.md)를 사용합니다.
노드 번호는 `Anythingwhatiwant_UpscaleStudio` 그대로입니다. 모델·노드·SDK를 자동으로 내려받지 않습니다.

## 엔진 선택

- **seedvr2** (처음 값): 내장 SeedVR2 모델·VAE로 세부를 되살립니다.
- **upscale-model**: `upscale_models` 폴더의 모델(UltraSharp 등)로 키운 뒤 고른 크기로 맞춥니다.
- **rtx-vsr**: 별도로 설치된 공식 [ComfyUI Nvidia VFX Nodes](https://github.com/Comfy-Org/ComfyUI_Nvidia_VFX_Nodes)의
  `RTXVideoSuperResolution`에 맡깁니다. 확장이나 지원 GPU가 없으면 안내하고 멈춥니다. 다른 엔진으로 조용히 바꾸지 않습니다.

엔진을 바꾸면 그 엔진이 쓰는 줄만 보입니다. 숨은 값은 남아 있어 돌아오면 그대로입니다.

RTX는 `ULTRA` 또는 깨끗한 원본용 `HIGHBITRATE_ULTRA`와 강도 0~1을 선택합니다. 8-bit RGB를 사용합니다.
배율은 1~4배, 출력 크기는 각 변 8~8192픽셀의 8배수여야 하며 맞지 않는 크기를 임의로 반올림하지 않습니다.

SDK는 이 AWIW 노드팩에 포함하지 않습니다. 확장의 설치·라이선스·GPU 요구사항은 공식 프로젝트의
안내를 따르며, AWIW는 이미 실행 중인 환경에 등록된 노드의 스키마와 선택지만 확인합니다.

## 빠른 사용법

1. `image`에 이미지 또는 IMAGE 배치를 연결하거나 입력을 오른쪽 클릭해 고릅니다.
2. 엔진을 고르고 그 모델을 선택합니다.
3. `2×`, `4×`, `Custom` 중 배율을 고르고 최대 긴 변 크기를 지정합니다.
4. 필요하면 샘플링, VAE 타일, 색상 보정과 로컬 시드를 조정합니다.

명시적인 이미지 연결이 우선합니다. 미연결 상태에서는 저장된 수동 IMAGE 출력,
유일한 VAE Decode Studio 출력 순서로 소스를 찾습니다.
후보가 여러 개이면 정확한 노드와 출력 슬롯을 선택합니다. 미연결 `seed`는 유일한
Seed Memory를 무선 연결할 수 있으며, 명시적인 시드 연결이 항상 우선합니다.

## 내장 실행

`UNETLoader → ImageScaleBy → SeedVR2Preprocess → VAEEncode → SeedVR2Conditioning → KSampler → VAEDecode → SeedVR2PostProcessing`

신규 노드는 `vae tile size = 0`인 Auto 모드입니다. 내장 VAE의 메모리 관리와 OOM 재시도를
사용합니다. ComfyUI 0.38의 SeedVR2 Decode는 여유 메모리가 부족하면 먼저 타일 처리로
전환하고 크기를 판단합니다. Encode는 일반 실행 후 OOM일 때 내장 타일 처리로 재시도합니다.
수동 타일 크기를 지정하면 기존 `VAEEncodeTiled / VAEDecodeTiled` 경로를 사용합니다.

- 모델: 등록된 `diffusion_models` 목록에서 이름에 `seedvr`가 포함된 비-GGUF 파일.
- VAE: 등록된 `vae` 목록에서 `seedvr` 또는 `ema_vae` 이름의 비-GGUF 파일.
- 기본 추론: 1 step, CFG 1, Euler, Simple. One-step 증류 모델의 정상 레시피입니다.
- IMAGE 배치는 한 장씩 독립 처리한 뒤 원래 순서와 개수로 다시 결합합니다.
- Attention과 메모리 정책은 ComfyUI 실행 설정을 따릅니다.
- 실제 safetensors 헤더와 GPU·로더의 FP8 지원이 확인된 경우에만 로컬 FP8 로딩을
  선택합니다. 명시적 모델 정밀도 정책이나 지원되지 않는 환경에서는 `default`를 유지합니다.
- 대형 모델의 첫 로딩은 저장 장치에 따라 오래 걸릴 수 있습니다.

## 배율, 타일, 시드

- `Custom`: 1.0~8.0배. `longest edge` 기본값 4096, 0은 제한 없음.
- 최대 긴 변 제한을 넘으면 종횡비를 유지하며 실제 배율을 낮춥니다.
- `vae tile size` 기본값 0(Auto), 64 이상은 수동 타일. 기존 워크플로의 1024 등 양수 값은 유지합니다.
- `tile overlap` 기본값 128. 수동 타일보다 작아야 하며 Auto에서는 숨습니다.
- 작은 VAE 타일은 메모리를 줄일 수 있지만 호출 횟수와 시간이 늘어납니다.
- SeedVR2가 최종 너비·높이를 짝수로 자르며, 결과 정보에도 이 실제 크기를 표시합니다.
- Auto와 수동 타일은 처리 방식이 달라 결과 픽셀이 같다고 보장하지 않습니다.
- 색상 보정: `lab`, `wavelet`, `adain`, `none`.
- `seed` 연결값이 있으면 이를 사용하고, 없으면 `seed_value`를 사용합니다.
  공개 시드의 전체 uint64 범위를 보존합니다.

## 이전 워크플로

0.1.2부터 외부 백엔드 선택과 관련 7개 설정을 제거했습니다. 기존 AUTO/CORE의
21개 저장 값은 이름에 맞춰 13개 내장 설정으로 옮기며 배율·타일·시드·연결은 보존합니다.
기존 EXTERNAL 워크플로는 두 내장 모델을 직접 다시 선택해야 실행할 수 있습니다.
제거된 외부 설정은 참고용 워크플로 속성으로 보관하며 실행에는 사용하지 않습니다.
알 수 없는 저장 순서나 제거된 설정에 연결된 선은 추측 변환하지 않고 오류로 안내합니다.

설정은 표준 `widgets_values`로 저장됩니다. 이미지 소스의 정확한 선택과 무선 연결
상태는 해당 프런트엔드 속성을 따릅니다.
기존 이미지 워크플로의 입력·첫 번째 출력 슬롯과 저장된 13개 설정 순서는 보존합니다.
엔진·RTX 품질·강도와 업스케일 모델은 그 뒤에 추가된 값입니다. 엔진 선택이 없던 워크플로는 SeedVR2를 사용합니다.
0.1.18에서 영상 입력·출력과 영상 프레임 설정을 Upscale Video로 옮겼습니다. 이미지 워크플로는 그대로 열리고,
영상이 연결된 워크플로는 선이 남은 채 옮길 곳을 노드에 알려 줍니다.

실행이 끝까지 성공한 뒤에만 노드에 `1024 × 1024 → 4096 × 4096`처럼 만든 크기가 보이며, 설정을 바꾸면 사라집니다.

# Upscale Studio

이미지·IMAGE 배치 또는 영상을 확대하는 AWIW 노드입니다. 기본 엔진은 설치된 ComfyUI 내장
SeedVR2이며, 선택적으로 공식 NVIDIA RTX VSR 노드를 사용할 수 있습니다. 외부 SeedVR2 확장을
호출하거나 모델·노드·SDK를 자동 다운로드하지 않습니다.

## 엔진 선택

- **seedvr2**: 기존 모델·VAE·샘플링·색상 보정·시간축 설정을 사용합니다. 이전 워크플로의 기본값입니다.
- **rtx-vsr**: 별도로 설치된 공식 [ComfyUI Nvidia VFX Nodes](https://github.com/Comfy-Org/ComfyUI_Nvidia_VFX_Nodes)의
  `RTXVideoSuperResolution`에 위임합니다. SeedVR2 모델·VAE·시드·타일·시간축 구간 설정은 사용하지 않으며 화면에서 비활성화됩니다.
  RTX 확장이 없거나 SDK·지원 GPU 준비가 부족하면 안내하고 중단합니다. SeedVR2로 조용히 대체하지 않습니다.

RTX는 `ULTRA` 또는 깨끗한 원본용 `HIGHBITRATE_ULTRA`와 강도 0~1을 선택합니다. 현재 연결은
8-bit RGB를 명시적으로 사용하며 HDR 변환이나 프레임 보간은 포함하지 않습니다. 유효 배율은 1~4배,
출력 크기는 각 변 8~8192픽셀의 8배수여야 합니다. 맞지 않는 크기를 임의 반올림하거나 후처리로
다시 리사이즈하지 않습니다. 영상은 기존 VIDEO 출력으로 원본 FPS와 오디오를 함께 전달합니다.

SDK는 이 AWIW 노드팩에 포함하지 않습니다. 확장의 설치·라이선스·GPU 요구사항은 공식 프로젝트의
안내를 따르며, AWIW는 이미 실행 중인 환경에 등록된 노드의 스키마와 선택지만 확인합니다.

## 빠른 사용법

1. `image`에 이미지 또는 IMAGE 배치를 연결하거나 패널의 이미지 소스를 선택합니다.
2. `CORE MODEL`과 `CORE VAE`에 설치된 내장 SeedVR2 파일을 선택합니다.
3. `2×`, `4×`, `CUSTOM` 중 배율을 고르고 최대 긴 변 크기를 지정합니다.
4. 필요하면 샘플링, VAE 타일, 색상 보정과 로컬 시드를 조정합니다.

영상은 `Load Video` 등의 **VIDEO 출력**을 새 `video` 입력에 연결합니다. 이미지와 영상은
동시에 연결하지 않습니다. 영상 연결이 있으면 주변 이미지 노드의 무선 자동 연결은 사용하지 않습니다.
업스케일한 영상은 두 번째 `video` 출력에서 `Save Video` 등에 연결합니다. 원래 FPS와 오디오를
유지하며, 첫 번째 `image` 출력은 업스케일된 프레임을 제공합니다. 입력 파일을 덮어쓰지 않습니다.

`Video chunk frames` 기본값 **0 = 전체 영상**은 시간축을 나누지 않고 전체 영상을 함께 샘플링합니다.
메모리를 줄여야 할 때만 5, 9, 13 … 129의 수동 구간을 선택합니다. 이때 인접 구간은 SeedVR2의
시간축 latent overlap/merge로 결합합니다. 오디오를 새로 생성하거나 영상 전환을 편집하는 기능은 아닙니다.

영상의 공식 워크플로 기준 시작 설정은 **VAE tile size 512, overlap 128, color correction none**입니다.
이미지와 영상이 같은 설정을 공유하므로 VIDEO를 연결했다고 기존 값이 자동으로 덮어써지지 않습니다.
직접 노드를 사용할 때는 원하는 영상 설정을 명시적으로 고릅니다. 이미지의 기본 Auto 타일·LAB 설정은 유지합니다.

명시적인 이미지 연결이 우선합니다. 미연결 상태에서는 저장된 수동 IMAGE 출력,
유일한 Image Refiner 출력, 유일한 VAE Decode Studio 출력 순서로 소스를 찾습니다.
후보가 여러 개이면 정확한 노드와 출력 슬롯을 선택합니다. 미연결 `seed`는 유일한
Seed Memory를 무선 연결할 수 있으며, 명시적인 시드 연결이 항상 우선합니다.

## 내장 실행

`UNETLoader → ImageScaleBy → SeedVR2Preprocess → VAEEncode → SeedVR2Conditioning → KSampler → VAEDecode → SeedVR2PostProcessing`

신규 노드는 `VAE TILE SIZE = 0`인 Auto 모드입니다. 내장 VAE의 메모리 관리와 OOM 재시도를
사용합니다. ComfyUI 0.38의 SeedVR2 Decode는 여유 메모리가 부족하면 먼저 타일 처리로
전환하고 크기를 판단합니다. Encode는 일반 실행 후 OOM일 때 내장 타일 처리로 재시도합니다.
수동 타일 크기를 지정하면 기존 `VAEEncodeTiled / VAEDecodeTiled` 경로를 사용합니다.

- 모델: 등록된 `diffusion_models` 목록에서 이름에 `seedvr`가 포함된 비-GGUF 파일.
- VAE: 등록된 `vae` 목록에서 `seedvr` 또는 `ema_vae` 이름의 비-GGUF 파일.
- 기본 추론: 1 step, CFG 1, Euler, Simple. One-step 증류 모델의 정상 레시피입니다.
- IMAGE 배치는 한 장씩 독립 처리한 뒤 원래 순서와 개수로 다시 결합합니다.
- VIDEO는 기본적으로 전체 연속 프레임을 함께 처리합니다. 수동 구간을 선택했을 때만
  `SeedVR2TemporalChunk → SeedVR2Conditioning / KSampler → SeedVR2TemporalMerge` 경로를 사용합니다.
  VAE 인코딩·디코딩에는 내장 메모리 관리가 계속 적용됩니다.
- 영상 입력에는 ComfyUI 기본 `CreateVideo`가 필요합니다. `SeedVR2TemporalChunk`·`SeedVR2TemporalMerge`는 수동 구간에서만 필요합니다.
- Attention과 메모리 정책은 ComfyUI 실행 설정을 따릅니다.
- 실제 safetensors 헤더와 GPU·로더의 FP8 지원이 확인된 경우에만 로컬 FP8 로딩을
  선택합니다. 명시적 모델 정밀도 정책이나 지원되지 않는 환경에서는 `default`를 유지합니다.
- 대형 모델의 첫 로딩은 저장 장치에 따라 오래 걸릴 수 있습니다.

## 배율, 타일, 시드

- `CUSTOM`: 1.0~8.0배. `MAX EDGE` 기본값 4096, 0은 제한 없음.
- 최대 긴 변 제한을 넘으면 종횡비를 유지하며 실제 배율을 낮춥니다.
- `VAE TILE SIZE` 기본값 0(Auto), 64 이상은 수동 타일. 기존 워크플로의 1024 등 양수 값은 유지합니다.
- `TILE OVERLAP` 기본값 128. 수동 타일보다 작아야 하며 Auto에서는 비활성화됩니다.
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
영상 프레임 설정의 기본값은 0(전체 영상)이며 기존에 저장된 9 등의 명시적인 수동 값은 보존합니다.
엔진·RTX 품질·강도는 기존 14개 위젯 뒤에 추가됩니다. 기존 13·14개 및 더 오래된 21개 설정 형식의
값과 연결은 유지하며 엔진 선택이 없던 워크플로는 SeedVR2를 사용합니다.

확장 그래프를 준비한 단계에서는 실행 중으로 표시합니다. 해당 생성의 성공 신호를
받은 후에만 DONE과 마지막 시드를 표시하며, 내부 실행 실패·중단은 별도로 안내합니다.

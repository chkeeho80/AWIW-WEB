# Upscale Video

영상을 2배·4K·4배로 키우는 노드입니다. 소리와 프레임 속도는 그대로 두고, 화면을 잘라내지 않습니다.
모델·노드·SDK를 자동으로 내려받지 않습니다. 노드 번호는 RTX만 있던 때의
`Anythingwhatiwant_RTXVideoUpscale` 그대로입니다.

`Load Video → Upscale Video → Save Video`로 연결합니다. 영상 입력은 저절로 이어지지 않습니다.

## 방식과 크기

| 방식 | 크기 | 필요한 것 |
| --- | --- | --- |
| RelayVSR (처음 값) | 2×, 4K, 4× | `relayvsr_x2_*`·`relayvsr_x4_*` 모델과 `relayvsr_flash_vae_x2_*`·`x4_*` VAE |
| RTX | 2×, 4K, Custom | 공식 [ComfyUI Nvidia VFX Nodes](https://github.com/Comfy-Org/ComfyUI_Nvidia_VFX_Nodes)와 지원 GPU |
| SeedVR2 | 2× | 내장 SeedVR2 모델과 VAE |

- 4K는 가로 영상 3840 × 2160, 세로 영상 2160 × 3840, 정사각형 3840 × 3840입니다. 비율이 다르면 검은 여백을 둡니다.
- RelayVSR의 모델 파일은 크기에 맞춰 노드가 고릅니다. 키우는 정도에 닿는 가장 작은 모델을 쓰고, 넘치면 줄여서 맞춥니다.
  2× 모델이 없으면 4× 모델로 두 배를 만듭니다. 쓴 파일은 실행 상태에 남습니다.
- RTX의 Custom은 한 변 4096까지이며 8의 배수로 적습니다.

## 설정

- `detail` (RelayVSR): 모델이 그린 세부를 얼마나 남길지 정합니다. 처음 값 0.6. 높으면 피부가 울퉁불퉁해질 수 있습니다.
- `quality`·`strength` (RTX): `ULTRA` 또는 깨끗한 원본용 `HIGHBITRATE_ULTRA`, 세기 0~1.
- SeedVR2의 색 보정·타일·한 번에 다룰 장수·시드는 고급 입력에 있습니다. 장수 0은 영상 전체를 함께 처리합니다.

## 한계

- RelayVSR과 RTX는 영상을 나누어 읽고 바로 저장하므로 길이 때문에 메모리가 차지 않습니다. SeedVR2는 전체를 메모리에 둡니다.
- RelayVSR은 기준 그림을 15장마다 하나씩 큰 모델로 그리고 사이를 잇습니다. 나누는 자리는 기준 그림에 맞춰 이음매를 만들지 않습니다.
- 원본은 4메가픽셀, 1~60fps, 한 시간, 2GB까지입니다. 결과는 H.264이며 임시 폴더에 4GB까지 씁니다.
- 자르기·회전·HDR 변환·가변 프레임 정리는 먼저 저장한 뒤 연결합니다. 맞지 않으면 다른 구간을 처리하지 않고 이유를 말합니다.
- 소리는 가능하면 다시 압축하지 않고 옮깁니다. MP4에 담을 수 없는 형식만 AAC로 바꿉니다.

## 이전 워크플로

RTX Video Upscale로 저장한 워크플로는 RTX와 Custom 크기로 열리며 값이 그대로입니다.
Upscale Studio에 영상을 연결했던 워크플로는 영상 선을 이 노드로 옮겨야 합니다.

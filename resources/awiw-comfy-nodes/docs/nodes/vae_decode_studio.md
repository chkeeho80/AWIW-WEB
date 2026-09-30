# VAE Decode Studio

`LATENT`를 연결된 VAE로 `IMAGE`로 바꾸는 컴팩트 디코더입니다. 출력은 기존과
같이 `image` 하나뿐이며, 기본 `AUTO` 모드는 ComfyUI 기본 `VAE Decode`와
동일한 경로를 사용합니다.

## 사용법

1. Sampler Studio가 하나뿐이면 `latent`가 `samples`에 무선으로 자동 연결됩니다.
   일반 샘플러를 쓰거나 계보를 선으로 보고 싶다면 직접 연결하면 그 선이 우선합니다.
2. Model Studio나 다른 로더의 `vae`를 연결합니다.
3. `image`를 미리보기, 후처리 또는 Generation Archive에 연결합니다.

실행 후 패널에는 사용한 모드와 실제 출력 해상도, 이미지 수가 작게 표시됩니다.
`DRAW WIRE`는 자동 연결에 필요한 버튼이 아니라, 유일한 Sampler Studio에서
눈에 보이는 실제 선을 선택적으로 그려 주는 보조 버튼입니다. Sampler Studio가
둘 이상이면 노드 우클릭의 AWIW 공급자 선택으로 하나를 고르거나 직접 선을 연결합니다.

## Decode mode

- **AUTO** — 평소에 사용하는 기본값입니다. ComfyUI VAE의 메모리 관리와
  인식 가능한 OOM 발생 시의 자동 tiled fallback을 그대로 사용합니다.
- **TILED** — 큰 이미지나 비디오에서 실패할 가능성이 높다는 것을 미리 알 때
  첫 일반 디코드 시도 없이 ComfyUI의 tiled decode를 바로 사용합니다.

`TILED`의 `tile size`와 `overlap`은 ComfyUI 기본 `VAE Decode (Tiled)`와 같은
범위와 변환 규칙을 따릅니다. `Video settings`의 temporal size/overlap은 비디오
VAE에서만 사용됩니다. 일반 이미지에서는 신경 쓰지 않아도 됩니다.

일반 이미지 배치뿐 아니라 nested latent의 첫 텐서 선택과 5차원 디코드 결과의
이미지 배치 병합도 지원합니다.

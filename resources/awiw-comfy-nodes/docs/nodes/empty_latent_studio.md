# Empty Latent Studio

이미지 생성 모델에서 사용할 빈 LATENT를 한 노드에서 만듭니다. 기본
`auto` 모드는 ComfyUI의 일반 Empty Latent 계약을 출력하므로 코어
KSampler와 코어 custom sampler가 실제 MODEL의 latent 형식에 맞게 채널 수,
공간 압축 비율과 필요한 단일 프레임 축을 조정할 수 있습니다.

이 노드는 일반 empty latent를 요청하고, 연결된 코어
샘플러가 실행할 때 실제 모델 형식을 결정합니다. 수동 모델군도 요청 형상을
명시하는 기능이며 뒤쪽 샘플러가 다시 적응시킬 수 있습니다.

## 사용법

1. `latent`는 선이 없어도 Sampler Studio가 가져갑니다. 다른 샘플러에는 직접 연결합니다.
2. width, height, batch_size를 정합니다. 다른 노드가 크기를 주면 width와 height 줄은 숨습니다.
3. mode는 `auto`로 둡니다. 자동 적응을 지원하지 않는 샘플러에서만 `manual`로 바꾸고 family를 고릅니다.

지원하는 수동 이미지 모델군은 다음과 같습니다.

- Standard SD 1 / 2 / XL
- SD3 / Flux.1
- Flux.2
- Krea2 / Qwen / Wan Image
- Hunyuan Image 2.1
- RGB Pixel Space

Stable Cascade처럼 두 latent 출력을 요구하는 구조, layered Qwen, 비디오,
오디오와 3D 모델은 이 이미지 전용 노드의 범위에 포함하지 않습니다.

## Resolution Studio 연동

Resolution Studio가 하나 있으면 선 없이 그 크기를 씁니다. 입력 이름 옆에 `width · Resolution Studio`처럼
어디에서 오는지 보입니다. 여럿이면 입력을 오른쪽 클릭해 고르고, 선을 연결하면 그 선이 언제나 우선합니다.

## 참고

- 해상도 우선순위는 축마다 `선 → 선 없는 연결 → 노드에 적은 값`입니다.
- 수동값은 연결이 사라졌을 때 사용할 fallback으로 계속 저장됩니다.
- 임의의 홀수 해상도는 모델군의 공간 압축 비율에 따라 latent tensor에서
  내림 처리될 수 있으므로 보통 8, 16 또는 해당 모델군의 배수 정렬을 권장합니다.

# Empty Latent Studio

이미지 생성 모델에서 사용할 빈 LATENT를 한 노드에서 만듭니다. 기본
`SAMPLER AUTO` 모드는 ComfyUI의 일반 Empty Latent 계약을 출력하므로 코어
KSampler와 코어 custom sampler가 실제 MODEL의 latent 형식에 맞게 채널 수,
공간 압축 비율과 필요한 단일 프레임 축을 조정할 수 있습니다.

노드의 `MODEL ADAPTIVE` 안내는 최종 latent 형식을 이 노드가 모델에서 직접
감지했다는 뜻이 아닙니다. 이 노드는 일반 empty latent를 요청하고, 연결된 코어
샘플러가 실행할 때 실제 모델 형식을 결정합니다. 수동 모델군도 요청 형상을
명시하는 기능이며 뒤쪽 샘플러가 다시 적응시킬 수 있습니다.

## 사용법

1. `Empty Latent Studio`의 `latent`를 샘플러의 latent 입력에 연결합니다.
2. Width, Height와 Batch를 입력합니다.
3. 일반적인 ComfyUI 샘플러에서는 `SAMPLER AUTO`를 그대로 사용합니다.
4. 자동 적응을 지원하지 않는 서드파티 샘플러에서는 `MANUAL FAMILY`를 열고
   실제 이미지 모델군을 선택합니다.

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

`configure`를 열면 현재와 같은 그래프 범위에 있는 Resolution Studio를
검색합니다. 다른 서브그래프나 다른 워크플로 탭의 Resolution Studio는 자동으로
가져오지 않습니다.

`WIRELESS`를 켜면 선택한 Resolution Studio의 현재 출력 width와 height를
보이지 않는 동기화 값으로 따라갑니다. 캔버스에는 선이 생기지 않습니다. 같은
범위에 Resolution Studio가 없으면 이 옵션은 비활성화되고 기존 수동 Width와
Height가 사용됩니다. 하나만 있으면 자동으로 선택하며, 여러 개라면 목록의 제목과
노드 번호로 원하는 대상을 고릅니다. 선택한 노드가 삭제되거나 더는 유효하지 않으면
오래된 해상도를 계속 사용하지 않고 WIRELESS를 해제해 수동값으로 돌아갑니다.

`WIRELESS`를 끄면 기존 링크 방식도 그대로 사용할 수 있습니다. 하나를 선택하고
`BIND`를 누르면 그 노드의 width와 height 출력을 이 노드의 실제 입력 소켓에
연결합니다. 실제 ComfyUI 링크를 사용하므로 실행 순서와 캐시는 ComfyUI 기본
규칙대로 처리합니다.

`CLEAR`는 두 입력 링크를 해제하며, 이후에는 노드에 저장된 수동 Width와
Height가 다시 사용됩니다. WIRELESS와 실제 링크는 동시에 켜지지 않으며, 임의의
외부 width/height 링크가 있다면 먼저 직접 정리해야 합니다.

WIRELESS 동기화는 ComfyUI 브라우저 UI에서 두 노드의 변경 이벤트를 받아 실행
입력에 저장합니다. 브라우저 없이 API나 headless 방식으로 저장된 prompt를 직접
실행하면 그래프를 새로 탐색하지 않으므로, 파일에 마지막으로 저장된 동기화 수치를
사용합니다. 그런 자동화에서는 실제 width/height 링크나 명시적인 입력값이 가장
확실합니다.

노드를 복사해 붙여넣으면 ComfyUI가 문자열로 저장된 원본 노드 번호까지 새 번호로
바꿔 줄 수 없으므로 WIRELESS는 안전하게 꺼집니다. 붙여넣은 노드에서 Resolution
Studio를 다시 선택한 뒤 `FOLLOW WITHOUT WIRES`를 켜면 됩니다.

## 참고

- 해상도 우선순위는 축마다 `실제 입력 링크 → 유효한 WIRELESS 값 → 수동값`입니다.
- 수동값은 링크나 WIRELESS가 사라졌을 때 사용할 fallback으로 계속 저장됩니다.
- 임의의 홀수 해상도는 모델군의 공간 압축 비율에 따라 latent tensor에서
  내림 처리될 수 있으므로 보통 8, 16 또는 해당 모델군의 배수 정렬을 권장합니다.
